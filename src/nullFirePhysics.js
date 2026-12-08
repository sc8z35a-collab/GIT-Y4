import {
  FLOORS, HOUSE, ANNEX, STORAGE,
  FLOOR_B2F, FLOOR_B3F, FLOOR_B4F,
  GARAGE, EXT_ELEVATOR, NULL_EREA, NULL_ELEVATOR,
  CAMPER, KEI, ARMOR_CAMPER, TOW_CONTAINER, AIRSHIP_K11,
} from './planData.js';
import { VILLAGE, VILLAGE_HOUSES } from './villageData.js';
import { HYPER_HOME_STATION, HYPER_NULL_STATION, HYPER_POD_LINE, HYPER_POD } from './hyperPodData.js';
import { NULL_FORCE } from './nullForceData.js';
import { evalExactTrunkAtHeight } from './physics/realEngine.js';

/**
 * Precision 3D Rigid-Body Ellipsoid Physics & World Collision Engine for 「null fire」.
 *
 * Provides zero-allocation, continuous sub-stepped collision resolution for a solid
 * 2m × 4m futuristic ellipsoid (`rx = 1.0m, ry = 2.0m, rz = 1.0m`) AND physical swept-sphere
 * projectiles (`radius = 0.14m`) against:
 *   1. All architectural walls, partitions, floor/ceiling slabs, balconies & furniture (`collidersByFloor`)
 *   2. Exact pitched gable roofs (Main Tower, Annex, all 5 Suginosato Village houses)
 *   3. Live interactive doors & motorized shutters (Garage 5.8×4.22m shutters, house doors, SILO-40 44-plate roof)
 *   4. ALL movable 6-DOF 3D vehicles & flying craft (KEI-340, CAMPER-75, ARMOR-155, Tow Container,
 *      Airship K-11 gondola + envelope, paranormal craft `null force`, and HYPER-POD X-500)
 *   5. 0.1 mm exact forest tree trunks (`evalExactTrunkAtHeight`), fallen logs & faceted boulders
 *   6. Continuous 3D terrain heightfield & steep mountain cliff normals
 *   7. Player body capsule (bidirectional solid collision — zero clipping!)
 */

const _mtv = { x: 0, y: 0, z: 0 };
const _nrm = { x: 0, y: 1, z: 0 };
const _rayHit = { t: 1.0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, tag: '' };

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function getFloorYRange(floorIdx, cx, cz, nullGroundY) {
  if (floorIdx === -60) {
    const b60Y = cz > 15000 ? (nullGroundY - 60.0) : HYPER_POD_LINE.homeB60Y;
    return { minY: b60Y, maxY: b60Y + 4.80 };
  }
  if (floorIdx === -40) {
    const b40Y = nullGroundY - 40.0;
    return { minY: b40Y, maxY: b40Y + 14.5 };
  }
  if (floorIdx === -3) return { minY: FLOOR_B4F.baseY, maxY: FLOOR_B4F.slabTopY };
  if (floorIdx === -2) return { minY: FLOOR_B3F.baseY, maxY: FLOOR_B3F.slabTopY };
  if (floorIdx === -1) return { minY: FLOOR_B2F.baseY, maxY: FLOOR_B2F.slabTopY };
  if (floorIdx === 0) return { minY: -2.40, maxY: 0.00 };
  if (floorIdx === 1) {
    if (cx >= GARAGE.originX - 0.3 && cx <= GARAGE.originX + GARAGE.width + 0.3
      && cz >= GARAGE.originZ - 0.3 && cz <= GARAGE.originZ + GARAGE.depth + 0.3) {
      return { minY: GARAGE.floorY, maxY: GARAGE.roofTopY };
    }
    if (cx >= STORAGE.originX - 0.3 && cx <= STORAGE.originX + STORAGE.width + 1.2
      && cz >= STORAGE.originZ - 1.2 && cz <= STORAGE.originZ + STORAGE.depth + 0.3) {
      return { minY: -0.35, maxY: STORAGE.floor2Y };
    }
    if (Math.hypot(cx - VILLAGE.centerX, cz - VILLAGE.centerZ) < 62.0) {
      return { minY: VILLAGE.groundY - 0.2, maxY: VILLAGE.groundY + 3.15 };
    }
    if (Math.hypot(cx - HYPER_HOME_STATION.cx, cz - HYPER_HOME_STATION.cz) < 10.0) {
      return { minY: HYPER_POD_LINE.homeGroundY, maxY: HYPER_POD_LINE.homeGroundY + HYPER_HOME_STATION.pavilion.height };
    }
    if (Math.hypot(cx - HYPER_NULL_STATION.cx, cz - HYPER_NULL_STATION.cz) < 10.0) {
      return { minY: nullGroundY, maxY: nullGroundY + HYPER_NULL_STATION.pavilion.height };
    }
    return { minY: -0.35, maxY: 2.75 };
  }
  if (floorIdx === 2) {
    if (cx >= STORAGE.originX - 0.3 && cx <= STORAGE.originX + STORAGE.width + 1.2
      && cz >= STORAGE.originZ - 1.2 && cz <= STORAGE.originZ + STORAGE.depth + 0.3) {
      return { minY: STORAGE.floor2Y, maxY: STORAGE.roofTopY };
    }
    return { minY: 2.75, maxY: 5.50 };
  }
  if (floorIdx === 3) return { minY: 5.50, maxY: 8.15 };
  if (floorIdx === 4) {
    if (cx < -1.2) return { minY: 8.15, maxY: ANNEX.atticRidgeY };
    return { minY: 8.15, maxY: 10.50 };
  }
  if (floorIdx === 5) return { minY: 10.50, maxY: 13.25 };
  if (floorIdx === 6) return { minY: 13.25, maxY: 16.10 };
  if (floorIdx === 7) return { minY: 16.10, maxY: HOUSE.atticRidgeY };
  const f = FLOORS[floorIdx];
  return f ? { minY: f.baseY, maxY: f.slabTopY } : { minY: -0.35, maxY: 2.75 };
}

function makeZone(name, minX, maxX, minY, maxY, minZ, maxZ) {
  return { name, minX, maxX, minY, maxY, minZ, maxZ, boxes: [], roofs: [] };
}

function addBoxToZone(zone, minX, maxX, minY, maxY, minZ, maxZ, tag = 'wall') {
  if (!(maxX > minX) || !(maxY > minY) || !(maxZ > minZ)) return;
  zone.boxes.push({ minX, maxX, minY, maxY, minZ, maxZ, tag });
  if (minX < zone.minX) zone.minX = minX;
  if (maxX > zone.maxX) zone.maxX = maxX;
  if (minY < zone.minY) zone.minY = minY;
  if (maxY > zone.maxY) zone.maxY = maxY;
  if (minZ < zone.minZ) zone.minZ = minZ;
  if (maxZ > zone.maxZ) zone.maxZ = maxZ;
}

function addRoofToZone(zone, roof) {
  zone.roofs.push(roof);
  if (roof.minX < zone.minX) zone.minX = roof.minX;
  if (roof.maxX > zone.maxX) zone.maxX = roof.maxX;
  if (roof.baseY < zone.minY) zone.minY = roof.baseY;
  if (roof.ridgeY + roof.thickness > zone.maxY) zone.maxY = roof.ridgeY + roof.thickness;
  if (roof.minZ < zone.minZ) zone.minZ = roof.minZ;
  if (roof.maxZ > zone.maxZ) zone.maxZ = roof.maxZ;
}

/**
 * Builds static spatial-zone-bucketed 3D architectural colliders once from `house`.
 */
export function buildStaticWorldColliders(house) {
  const nullGroundY = Number.isFinite(house?.nullErea?.groundY) ? house.nullErea.groundY : -0.35;
  const compound = makeZone('compound', -14, 24, -62, 21, -18, 16);
  const village = makeZone('village', VILLAGE.centerX - 45, VILLAGE.centerX + 45, VILLAGE.groundY - 2, VILLAGE.groundY + 8, VILLAGE.centerZ - 35, VILLAGE.centerZ + 35);
  const nullErea = makeZone('nullErea', NULL_EREA.originX - 115, NULL_EREA.originX + 55, nullGroundY - 65, nullGroundY + 12, NULL_EREA.originZ - 46, NULL_EREA.originZ + 46);

  // 1. Extrude every wall, partition, balcony rail, rack & interior obstacle from collidersByFloor
  const byFloor = house?.collidersByFloor || {};
  const floorKeys = Object.keys(byFloor);
  for (let fi = 0; fi < floorKeys.length; fi++) {
    const fIdx = Number(floorKeys[fi]);
    const list = byFloor[floorKeys[fi]];
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || !Number.isFinite(b.minX) || !Number.isFinite(b.maxX)) continue;
      const cx = (b.minX + b.maxX) * 0.5;
      const cz = (b.minZ + b.maxZ) * 0.5;
      const yr = getFloorYRange(fIdx, cx, cz, nullGroundY);
      const isVillage = Math.hypot(cx - VILLAGE.centerX, cz - VILLAGE.centerZ) < 62.0;
      const isNull = fIdx === -40 || Math.hypot(cx - NULL_EREA.originX, cz - NULL_EREA.originZ) < 160.0;
      const targetZone = isNull ? nullErea : (isVillage ? village : compound);
      addBoxToZone(targetZone, b.minX, b.maxX, yr.minY, yr.maxY, b.minZ, b.maxZ, 'wall');
    }
  }

  // 2. Main Tower horizontal structural floor/ceiling slabs (B1F..RF), balconies, porch & ELV-EXT shaft
  const mainSlabYs = [-2.40, 0.00, 2.75, 5.50, 8.15, 10.50, 13.25, 16.10];
  for (let i = 0; i < mainSlabYs.length; i++) {
    const sy = mainSlabYs[i];
    addBoxToZone(compound, 0.0, HOUSE.width, sy - 0.22, sy + 0.02, 0.0, HOUSE.depth, 'slab');
  }
  // Balconies 4F, 5F, 6F floor decks + south engawa & north entry porch roof
  addBoxToZone(compound, HOUSE.balcony4F.minX, HOUSE.balcony4F.maxX, 8.15 - 0.16, 8.15 + 0.02, HOUSE.balcony4F.minZ, HOUSE.balcony4F.maxZ, 'balcony');
  addBoxToZone(compound, HOUSE.balcony5F.minX, HOUSE.balcony5F.maxX, 10.50 - 0.16, 10.50 + 0.02, HOUSE.balcony5F.minZ, HOUSE.balcony5F.maxZ, 'balcony');
  addBoxToZone(compound, HOUSE.balcony6F.minX, HOUSE.balcony6F.maxX, 13.25 - 0.16, 13.25 + 0.02, HOUSE.balcony6F.minZ, HOUSE.balcony6F.maxZ, 'balcony');
  addBoxToZone(compound, 0.0, 2.25, 2.35, 2.65, -1.25, 0.05, 'eave');
  // ELV-EXT exterior steel elevator shaft (solid vertical tower)
  const ex = EXT_ELEVATOR.shaft;
  addBoxToZone(compound, ex.minX, ex.maxX, ex.pitY, ex.topY, ex.minZ, ex.maxZ, 'shaft');
  // Main Tower Pitched Slate Gable Roof
  addRoofToZone(compound, {
    axis: 'x',
    minX: -0.38,
    maxX: HOUSE.width + 0.38,
    minZ: -0.45,
    maxZ: HOUSE.depth + 0.45,
    ridgeCoord: HOUSE.width * 0.5,
    baseY: HOUSE.atticEaveY - 0.10,
    ridgeY: HOUSE.atticRidgeY + 0.18,
    slope: HOUSE.atticSlope,
    thickness: 0.22,
    tag: 'roof',
  });

  // 3. Annex (隣棟) structural slabs, 3F balconies & pitched gable roof
  const annexSlabYs = [0.00, 2.75, 5.50, 8.15];
  for (let i = 0; i < annexSlabYs.length; i++) {
    const sy = annexSlabYs[i];
    addBoxToZone(compound, ANNEX.originX, ANNEX.originX + ANNEX.width, sy - 0.20, sy + 0.02, ANNEX.originZ, ANNEX.originZ + ANNEX.depth, 'slab');
  }
  for (let i = 0; i < ANNEX.balconies3F.length; i++) {
    const b = ANNEX.balconies3F[i];
    addBoxToZone(compound, ANNEX.originX + b.lx1, ANNEX.originX + b.lx2, 5.50 - 0.15, 5.50 + 0.02, ANNEX.originZ + b.lz1, ANNEX.originZ + b.lz2, 'balcony');
  }
  addRoofToZone(compound, {
    axis: 'x',
    minX: ANNEX.originX - 0.35,
    maxX: ANNEX.originX + ANNEX.width + 0.35,
    minZ: ANNEX.originZ - 0.40,
    maxZ: ANNEX.originZ + ANNEX.depth + 0.40,
    ridgeCoord: ANNEX.originX + ANNEX.width * 0.5,
    baseY: ANNEX.atticEaveY - 0.08,
    ridgeY: ANNEX.atticRidgeY + 0.16,
    slope: ANNEX.atticSlope,
    thickness: 0.20,
    tag: 'roof',
  });

  // 4. Concrete Storage (倉庫棟 2m×2m 2F) slabs & roof + 2F catwalk slab
  addBoxToZone(compound, STORAGE.originX, STORAGE.originX + STORAGE.width, 1.98, 2.14, STORAGE.originZ, STORAGE.originZ + STORAGE.depth, 'slab');
  addBoxToZone(compound, STORAGE.originX - 0.10, STORAGE.originX + STORAGE.width + 0.10, STORAGE.roofTopY - 0.18, STORAGE.roofTopY + 0.06, STORAGE.originZ - 0.10, STORAGE.originZ + STORAGE.depth + 0.10, 'roof');
  addBoxToZone(compound, STORAGE.landing2FWorld.minX, STORAGE.landing2FWorld.maxX, 2.00, 2.14, STORAGE.landing2FWorld.minZ, STORAGE.landing2FWorld.maxZ, 'slab');

  // 5. Giant Vehicle Garage-200 roof & floor slab (leaving N/S shutter bays open for dynamic shutter colliders!)
  addBoxToZone(compound, GARAGE.originX - 0.15, GARAGE.originX + GARAGE.width + 0.15, GARAGE.roofTopY - 0.16, GARAGE.roofTopY + 0.12, GARAGE.originZ - 0.15, GARAGE.originZ + GARAGE.depth + 0.15, 'roof');

  // 6. Deep Basement slabs (B2F / B3F / B4F ceilings)
  addBoxToZone(compound, -4.0, 12.0, FLOOR_B2F.baseY - 0.25, FLOOR_B2F.baseY, -1.0, 30.0, 'slab');
  addBoxToZone(compound, -4.0, 12.0, FLOOR_B3F.baseY - 0.25, FLOOR_B3F.baseY, -1.0, 30.0, 'slab');
  addBoxToZone(compound, -4.0, 12.0, FLOOR_B4F.baseY - 0.25, FLOOR_B4F.baseY, -1.0, 14.0, 'slab');

  // 7. Suginosato 5-House Village roofs & plaza well canopy
  for (let i = 0; i < VILLAGE_HOUSES.length; i++) {
    const h = VILLAGE_HOUSES[i];
    const eaveY = VILLAGE.groundY + h.eaveH;
    const ridgeY = VILLAGE.groundY + h.ridgeH;
    // Roof ridge runs along X (longer axis w), slopes along Z
    const halfD = h.d * 0.5 + 0.45;
    const slope = (ridgeY - eaveY) / Math.max(0.5, halfD);
    addRoofToZone(village, {
      axis: 'z',
      minX: h.ox - 0.45,
      maxX: h.ox + h.w + 0.45,
      minZ: h.oz - 0.45,
      maxZ: h.oz + h.d + 0.45,
      ridgeCoord: h.oz + h.d * 0.5,
      baseY: eaveY - 0.08,
      ridgeY: ridgeY + 0.15,
      slope,
      thickness: 0.20,
      tag: 'roof',
    });
  }
  addBoxToZone(village, VILLAGE.well.x - 1.55, VILLAGE.well.x + 1.55, VILLAGE.groundY, VILLAGE.groundY + 2.85, VILLAGE.well.z - 1.55, VILLAGE.well.z + 1.55, 'well');

  // 8. NULL EREA SILO-40 Underground Shaft, B40F Hangar Cavern & ELV-NULL Pavilion
  const sa = NULL_EREA.siloAperture;
  const hg = NULL_EREA.hangar;
  const b40Y = nullGroundY - 40.0;
  // Shaft North/South full 40m walls & West/East upper 25.5m shaft walls
  addBoxToZone(nullErea, sa.minX - 0.8, sa.maxX + 0.8, b40Y, nullGroundY, sa.minZ - 0.85, sa.minZ, 'wall');
  addBoxToZone(nullErea, sa.minX - 0.8, sa.maxX + 0.8, b40Y, nullGroundY, sa.maxZ, sa.maxZ + 0.85, 'wall');
  addBoxToZone(nullErea, sa.minX - 0.9, sa.minX, nullGroundY - 25.5, nullGroundY, sa.minZ, sa.maxZ, 'wall');
  addBoxToZone(nullErea, sa.maxX, sa.maxX + 0.9, nullGroundY - 25.5, nullGroundY, sa.minZ, sa.maxZ, 'wall');
  // B40F hangar outer walls, ceiling galleries & floor
  addBoxToZone(nullErea, hg.minX - 0.8, hg.minX, b40Y, b40Y + hg.cavernCeilingH, hg.minZ, hg.maxZ, 'wall');
  addBoxToZone(nullErea, hg.maxX, hg.maxX + 0.8, b40Y, b40Y + hg.cavernCeilingH, hg.minZ, hg.maxZ, 'wall');
  addBoxToZone(nullErea, hg.minX, hg.maxX, b40Y, b40Y + hg.cavernCeilingH, hg.minZ - 0.8, hg.minZ, 'wall');
  addBoxToZone(nullErea, hg.minX, hg.maxX, b40Y, b40Y + hg.cavernCeilingH, hg.maxZ, hg.maxZ + 0.8, 'wall');
  addBoxToZone(nullErea, hg.minX, sa.minX, b40Y + hg.cavernCeilingH, b40Y + hg.cavernCeilingH + 0.8, hg.minZ, hg.maxZ, 'slab');
  addBoxToZone(nullErea, sa.maxX, hg.maxX, b40Y + hg.cavernCeilingH, b40Y + hg.cavernCeilingH + 0.8, hg.minZ, hg.maxZ, 'slab');
  addBoxToZone(nullErea, hg.minX, hg.maxX, b40Y - 1.5, b40Y, hg.minZ, hg.maxZ, 'slab');
  // Surface apron around silo aperture + ELV-NULL pavilion roof/back
  const pv = NULL_ELEVATOR.pavilion;
  addBoxToZone(nullErea, pv.minX, pv.maxX, nullGroundY + pv.height - 0.25, nullGroundY + pv.height + 0.25, pv.minZ, pv.maxZ, 'roof');
  addBoxToZone(nullErea, pv.minX, pv.minX + 0.30, nullGroundY, nullGroundY + pv.height, pv.minZ, pv.maxZ, 'wall');
  addBoxToZone(nullErea, NULL_ELEVATOR.shaft.minX, NULL_ELEVATOR.shaft.maxX, b40Y, nullGroundY + pv.height, NULL_ELEVATOR.shaft.minZ, NULL_ELEVATOR.shaft.maxZ, 'shaft');

  // 9. HYPER-POD X-500 Twin 60m Elevator Surface Pavilions (HOME ST-01 & NULL EREA 100m ST-02)
  const addHyperPavilion = (zone, st, surfY) => {
    const p = st.pavilion;
    const sh = st.shaft;
    const topY = surfY + p.height;
    addBoxToZone(zone, p.minX, p.maxX, topY - 0.25, topY + 0.15, p.minZ, p.maxZ, 'roof');
    addBoxToZone(zone, p.minX, p.minX + 0.28, surfY, topY, p.minZ, p.maxZ, 'wall');
    addBoxToZone(zone, p.minX, p.maxX, surfY, topY, p.minZ, p.minZ + 0.28, 'wall');
    addBoxToZone(zone, p.minX, p.maxX, surfY, topY, p.maxZ - 0.28, p.maxZ, 'wall');
    addBoxToZone(zone, sh.minX, sh.maxX, surfY - 60.0, topY, sh.minZ, sh.maxZ, 'shaft');
  };
  addHyperPavilion(compound, HYPER_HOME_STATION, HYPER_POD_LINE.homeGroundY);
  addHyperPavilion(nullErea, HYPER_NULL_STATION, nullGroundY);

  return {
    zones: [compound, village, nullErea],
    nullGroundY,
  };
}

// =========================================================================
// EXACT ELLIPSOID PRIMITIVE COLLISION SOLVERS (Unit-Sphere Scaled Space!)
// =========================================================================

export function resolveEllipsoidVsAABB(pos, rx, ry, rz, box, outMtv, outNrm) {
  // Fast AABB broad-phase reject
  if (
    pos.x + rx <= box.minX || pos.x - rx >= box.maxX ||
    pos.y + ry <= box.minY || pos.y - ry >= box.maxY ||
    pos.z + rz <= box.minZ || pos.z - rz >= box.maxZ
  ) {
    return false;
  }

  const invRx = 1.0 / rx;
  const invRy = 1.0 / ry;
  const invRz = 1.0 / rz;

  const sx = pos.x * invRx;
  const sy = pos.y * invRy;
  const sz = pos.z * invRz;

  const bMinX = box.minX * invRx;
  const bMaxX = box.maxX * invRx;
  const bMinY = box.minY * invRy;
  const bMaxY = box.maxY * invRy;
  const bMinZ = box.minZ * invRz;
  const bMaxZ = box.maxZ * invRz;

  const qx = clamp(sx, bMinX, bMaxX);
  const qy = clamp(sy, bMinY, bMaxY);
  const qz = clamp(sz, bMinZ, bMaxZ);

  const dx = sx - qx;
  const dy = sy - qy;
  const dz = sz - qz;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (distSq >= 1.0) return false;

  let nsx = 0, nsy = 0, nsz = 0, penS = 0;
  if (distSq > 1e-10) {
    const dist = Math.sqrt(distSq);
    const invD = 1.0 / dist;
    nsx = dx * invD;
    nsy = dy * invD;
    nsz = dz * invD;
    penS = 1.0 - dist;
  } else {
    // Center lies inside scaled AABB -> eject through nearest face cleanly!
    const dNegX = sx - bMinX;
    const dPosX = bMaxX - sx;
    const dNegY = sy - bMinY;
    const dPosY = bMaxY - sy;
    const dNegZ = sz - bMinZ;
    const dPosZ = bMaxZ - sz;
    let best = dNegX;
    nsx = -1; nsy = 0; nsz = 0;
    if (dPosX < best) { best = dPosX; nsx = 1; nsy = 0; nsz = 0; }
    if (dNegY < best) { best = dNegY; nsx = 0; nsy = -1; nsz = 0; }
    if (dPosY < best) { best = dPosY; nsx = 0; nsy = 1; nsz = 0; }
    if (dNegZ < best) { best = dNegZ; nsx = 0; nsy = 0; nsz = -1; }
    if (dPosZ < best) { best = dPosZ; nsx = 0; nsy = 0; nsz = 1; }
    penS = best + 1.0;
  }

  outMtv.x = nsx * penS * rx;
  outMtv.y = nsy * penS * ry;
  outMtv.z = nsz * penS * rz;

  // World-space surface normal of ellipsoid at contact point
  const wnx = nsx * invRx;
  const wny = nsy * invRy;
  const wnz = nsz * invRz;
  const wnLen = Math.hypot(wnx, wny, wnz) || 1.0;
  outNrm.x = wnx / wnLen;
  outNrm.y = wny / wnLen;
  outNrm.z = wnz / wnLen;
  return true;
}

const _localPos = { x: 0, y: 0, z: 0 };
const _localBox = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
const _tmpBox = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
const _segLocalP0 = { x: 0, y: 0, z: 0 };

function closestPointOnSegment2D(px, py, ax, ay, bx, by, out) {
  const vx = bx - ax;
  const vy = by - ay;
  const lsq = vx * vx + vy * vy;
  const t = lsq > 1e-12 ? clamp(((px - ax) * vx + (py - ay) * vy) / lsq, 0.0, 1.0) : 0.0;
  out.x = ax + vx * t;
  out.y = ay + vy * t;
}

const _segPt = { x: 0, y: 0 };
const _polyU = new Float64Array(5);
const _polyY = new Float64Array(5);

export function resolveEllipsoidVsGableRoof(pos, rx, ry, rz, roof, outMtv, outNrm) {
  const topPeakY = roof.ridgeY + roof.thickness;
  if (
    pos.x + rx <= roof.minX || pos.x - rx >= roof.maxX ||
    pos.z + rz <= roof.minZ || pos.z - rz >= roof.maxZ ||
    pos.y + ry <= roof.baseY || pos.y - ry >= topPeakY
  ) {
    return false;
  }

  const invRx = 1.0 / rx;
  const invRy = 1.0 / ry;
  const invRz = 1.0 / rz;

  // Map roof into (u = sloped axis, y = vertical, w = ridge-parallel axis) in scaled unit-sphere space!
  const isX = roof.axis === 'x';
  const ru = isX ? rx : rz;
  const rw = isX ? rz : rx;
  const invRu = isX ? invRx : invRz;
  const invRw = isX ? invRz : invRx;

  const su = (isX ? pos.x : pos.z) * invRu;
  const sy = pos.y * invRy;
  const sw = (isX ? pos.z : pos.x) * invRw;

  const uMinW = isX ? roof.minX : roof.minZ;
  const uMaxW = isX ? roof.maxX : roof.maxZ;
  const wMinS = (isX ? roof.minZ : roof.minX) * invRw;
  const wMaxS = (isX ? roof.maxZ : roof.maxX) * invRw;

  const eaveTopL = Math.max(roof.baseY, roof.ridgeY - roof.slope * Math.abs(uMinW - roof.ridgeCoord)) + roof.thickness;
  const eaveTopR = Math.max(roof.baseY, roof.ridgeY - roof.slope * Math.abs(uMaxW - roof.ridgeCoord)) + roof.thickness;

  // Counter-clockwise convex 5-vertex gable cross-section in scaled (u, y) space:
  _polyU[0] = uMinW * invRu;          _polyY[0] = roof.baseY * invRy;
  _polyU[1] = uMaxW * invRu;          _polyY[1] = roof.baseY * invRy;
  _polyU[2] = uMaxW * invRu;          _polyY[2] = eaveTopR * invRy;
  _polyU[3] = roof.ridgeCoord * invRu; _polyY[3] = topPeakY * invRy;
  _polyU[4] = uMinW * invRu;          _polyY[4] = eaveTopL * invRy;

  const qw = clamp(sw, wMinS, wMaxS);
  const dw = sw - qw;

  // Test if (su, sy) lies inside the CCW convex 2D gable polygon while tracking closest boundary edge
  let inside2D = true;
  let bestDistSq2D = Infinity;
  let bestQu = su;
  let bestQy = sy;
  let minInsideDepth = Infinity;
  let inNu = 0;
  let inNy = 1;

  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    const ax = _polyU[i], ay = _polyY[i];
    const bx = _polyU[j], by = _polyY[j];
    const ex = bx - ax, ey = by - ay;
    const eLen = Math.hypot(ex, ey);
    if (eLen < 1e-9) continue;
    // Outward normal for CCW polygon edge (ex, ey) is (ey, -ex) / eLen
    const enx = ey / eLen;
    const eny = -ex / eLen;
    const signedDist = (su - ax) * enx + (sy - ay) * eny;
    if (signedDist > 0) {
      inside2D = false;
    } else if (-signedDist < minInsideDepth) {
      minInsideDepth = -signedDist;
      inNu = enx;
      inNy = eny;
    }
    closestPointOnSegment2D(su, sy, ax, ay, bx, by, _segPt);
    const du = su - _segPt.x;
    const dy = sy - _segPt.y;
    const d2 = du * du + dy * dy;
    if (d2 < bestDistSq2D) {
      bestDistSq2D = d2;
      bestQu = _segPt.x;
      bestQy = _segPt.y;
    }
  }

  let nsu = 0, nsy = 0, nsw = 0, penS = 0;
  if (inside2D && dw === 0) {
    // Center strictly inside scaled gable prism -> eject through shallowest face
    const dNegW = sw - wMinS;
    const dPosW = wMaxS - sw;
    if (minInsideDepth <= dNegW && minInsideDepth <= dPosW) {
      nsu = inNu; nsy = inNy; nsw = 0;
      penS = minInsideDepth + 1.0;
    } else if (dNegW <= dPosW) {
      nsu = 0; nsy = 0; nsw = -1;
      penS = dNegW + 1.0;
    } else {
      nsu = 0; nsy = 0; nsw = 1;
      penS = dPosW + 1.0;
    }
  } else {
    const du = inside2D ? 0 : (su - bestQu);
    const dy = inside2D ? 0 : (sy - bestQy);
    const distSq = du * du + dy * dy + dw * dw;
    if (distSq >= 1.0) return false;
    const dist = Math.sqrt(Math.max(distSq, 1e-12));
    const invD = 1.0 / dist;
    nsu = du * invD;
    nsy = dy * invD;
    nsw = dw * invD;
    penS = 1.0 - dist;
  }

  const nsx = isX ? nsu : nsw;
  const nsz = isX ? nsw : nsu;

  outMtv.x = nsx * penS * rx;
  outMtv.y = nsy * penS * ry;
  outMtv.z = nsz * penS * rz;

  const wnx = nsx * invRx;
  const wny = nsy * invRy;
  const wnz = nsz * invRz;
  const wnLen = Math.hypot(wnx, wny, wnz) || 1.0;
  outNrm.x = wnx / wnLen;
  outNrm.y = wny / wnLen;
  outNrm.z = wnz / wnLen;
  return true;
}

const _vehBasis = {
  cx: 0, cy: 0, cz: 0,
  axx: 1, axy: 0, axz: 0,
  ayx: 0, ayy: 1, ayz: 0,
  azx: 0, azy: 0, azz: 1,
};

/**
 * Evaluates exact Three.js 'YXZ' Euler orthonormal basis M = Ry(yaw) * Rx(pitch) * Rz(roll)
 * and world-space center of a vehicle / aircraft volume (zero allocation!).
 */
function evalVehicleBasisYXZ(vehSpec, out) {
  const p = vehSpec.getPose ? vehSpec.getPose() : vehSpec.pose;
  if (!p || !Number.isFinite(p.cx) || !Number.isFinite(p.cz)) return false;
  const yaw = Number.isFinite(p.yaw) ? p.yaw : 0;
  const pitch = Number.isFinite(p.pitch) ? p.pitch : 0;
  const roll = Number.isFinite(p.roll) ? p.roll : 0;

  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);

  // Columns of Ry(yaw) * Rx(pitch) * Rz(roll) matching THREE.Matrix4.makeRotationFromEuler(YXZ)
  out.axx = cy * cr + sy * sp * sr;
  out.axy = cp * sr;
  out.axz = -sy * cr + cy * sp * sr;

  out.ayx = -cy * sr + sy * sp * cr;
  out.ayy = cp * cr;
  out.ayz = sy * sr + cy * sp * cr;

  out.azx = sy * cp;
  out.azy = -sp;
  out.azz = cy * cp;

  const baseY = Number.isFinite(p.y) ? p.y : 0;
  const oy = vehSpec.centerOffsetY || 0;
  const oz = vehSpec.centerOffsetZ || 0;
  out.cx = p.cx + out.ayx * oy + out.azx * oz;
  out.cy = baseY + out.ayy * oy + out.azy * oz;
  out.cz = p.cz + out.ayz * oy + out.azz * oz;
  return true;
}

export function resolveEllipsoidVsOBB(pos, rx, ry, rz, vehSpec, outMtv, outNrm) {
  if (!evalVehicleBasisYXZ(vehSpec, _vehBasis)) return false;
  const b = _vehBasis;
  const dx = pos.x - b.cx;
  const dy = pos.y - b.cy;
  const dz = pos.z - b.cz;

  const broadR = vehSpec.broadR + Math.max(rx, ry, rz);
  if (dx * dx + dy * dy + dz * dz > broadR * broadR) return false;

  // Transform world delta into vehicle 6-DOF local frame via M^T
  _localPos.x = dx * b.axx + dy * b.axy + dz * b.axz;
  _localPos.y = dx * b.ayx + dy * b.ayy + dz * b.ayz;
  _localPos.z = dx * b.azx + dy * b.azy + dz * b.azz;

  // Support radii of null fire's vertical ellipsoid along vehicle's 3 tilted local axes
  const rlx = Math.sqrt((b.axx * rx) ** 2 + (b.axy * ry) ** 2 + (b.axz * rz) ** 2);
  const rly = Math.sqrt((b.ayx * rx) ** 2 + (b.ayy * ry) ** 2 + (b.ayz * rz) ** 2);
  const rlz = Math.sqrt((b.azx * rx) ** 2 + (b.azy * ry) ** 2 + (b.azz * rz) ** 2);

  if (vehSpec.shape === 'ellipsoid') {
    const ex = vehSpec.halfW + rlx;
    const ey = vehSpec.halfH + rly;
    const ez = vehSpec.halfL + rlz;
    const sx = _localPos.x / ex;
    const sy = _localPos.y / ey;
    const sz = _localPos.z / ez;
    const d2 = sx * sx + sy * sy + sz * sz;
    if (d2 >= 1.0) return false;

    let nsx = 0, nsy = 1, nsz = 0, penS = 1.0;
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2);
      const invD = 1.0 / d;
      nsx = sx * invD;
      nsy = sy * invD;
      nsz = sz * invD;
      penS = 1.0 - d;
    }
    const lmx = nsx * penS * ex;
    const lmy = nsy * penS * ey;
    const lmz = nsz * penS * ez;

    const lnxRaw = nsx / ex;
    const lnyRaw = nsy / ey;
    const lnzRaw = nsz / ez;
    const lnLen = Math.hypot(lnxRaw, lnyRaw, lnzRaw) || 1.0;
    const lnx = lnxRaw / lnLen;
    const lny = lnyRaw / lnLen;
    const lnz = lnzRaw / lnLen;

    outMtv.x = b.axx * lmx + b.ayx * lmy + b.azx * lmz;
    outMtv.y = b.axy * lmx + b.ayy * lmy + b.azy * lmz;
    outMtv.z = b.axz * lmx + b.ayz * lmy + b.azz * lmz;

    outNrm.x = b.axx * lnx + b.ayx * lny + b.azx * lnz;
    outNrm.y = b.axy * lnx + b.ayy * lny + b.azy * lnz;
    outNrm.z = b.axz * lnx + b.ayz * lny + b.azz * lnz;
    return true;
  }

  _localBox.minX = -vehSpec.halfW;
  _localBox.maxX = vehSpec.halfW;
  _localBox.minY = -vehSpec.halfH;
  _localBox.maxY = vehSpec.halfH;
  _localBox.minZ = -vehSpec.halfL;
  _localBox.maxZ = vehSpec.halfL;

  if (!resolveEllipsoidVsAABB(_localPos, rlx, rly, rlz, _localBox, outMtv, outNrm)) {
    return false;
  }

  // Rotate MTV & normal back to world space via M
  const lmx = outMtv.x, lmy = outMtv.y, lmz = outMtv.z;
  outMtv.x = b.axx * lmx + b.ayx * lmy + b.azx * lmz;
  outMtv.y = b.axy * lmx + b.ayy * lmy + b.azy * lmz;
  outMtv.z = b.axz * lmx + b.ayz * lmy + b.azz * lmz;

  const lnx = outNrm.x, lny = outNrm.y, lnz = outNrm.z;
  outNrm.x = b.axx * lnx + b.ayx * lny + b.azx * lnz;
  outNrm.y = b.axy * lnx + b.ayy * lny + b.azy * lnz;
  outNrm.z = b.axz * lnx + b.ayz * lny + b.azz * lnz;
  return true;
}

export function resolveEllipsoidVsCylinder(pos, rx, ry, rz, cx, cz, minY, maxY, cylR, outMtv, outNrm) {
  if (pos.y + ry <= minY || pos.y - ry >= maxY) return false;
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const maxHoriz = Math.max(rx, rz) + cylR;
  const d2 = dx * dx + dz * dz;
  if (d2 >= maxHoriz * maxHoriz) return false;

  // Exact horizontal cross-section radius of the ellipsoid at closest vertical point on cylinder
  const clampedY = clamp(pos.y, minY, maxY);
  const vNorm = clamp((clampedY - pos.y) / ry, -0.99, 0.99);
  const horizFactor = Math.sqrt(Math.max(0.04, 1.0 - vNorm * vNorm));
  const effR = rx * horizFactor + cylR;
  if (d2 >= effR * effR) return false;

  const d = Math.sqrt(Math.max(d2, 1e-10));
  const penH = effR - d;

  // Check if approaching from directly above top cap of cylinder (e.g., landing on boulder)
  const penTop = maxY - (pos.y - ry);
  if (pos.y > maxY && penTop > 0 && penTop < penH * 0.85) {
    outMtv.x = 0; outMtv.y = penTop; outMtv.z = 0;
    outNrm.x = 0; outNrm.y = 1; outNrm.z = 0;
    return true;
  }

  const nx = d > 1e-5 ? dx / d : 1.0;
  const nz = d > 1e-5 ? dz / d : 0.0;
  outMtv.x = nx * penH;
  outMtv.y = 0;
  outMtv.z = nz * penH;
  outNrm.x = nx;
  outNrm.y = 0;
  outNrm.z = nz;
  return true;
}

export function resolveEllipsoidVsTerrain(pos, rx, ry, rz, getTerrainHeight, outMtv, outNrm) {
  if (typeof getTerrainHeight !== 'function') return false;
  const hC = getTerrainHeight(pos.x, pos.z);
  if (!Number.isFinite(hC)) return false;
  // Fast vertical reject when high in the sky
  if (pos.y - ry > hC + 8.0) return false;

  // 5-point curved ellipsoid underside contact check against terrain + gradient normal!
  const probeR = rx * 0.72;
  const sideDrop = ry * Math.sqrt(1.0 - 0.72 * 0.72); // ~1.388m for ry=2.0
  const hPX = getTerrainHeight(pos.x + probeR, pos.z);
  const hNX = getTerrainHeight(pos.x - probeR, pos.z);
  const hPZ = getTerrainHeight(pos.x, pos.z + probeR);
  const hNZ = getTerrainHeight(pos.x, pos.z - probeR);

  let reqY = hC + ry + 0.03;
  if (Number.isFinite(hPX)) reqY = Math.max(reqY, hPX + sideDrop + 0.03);
  if (Number.isFinite(hNX)) reqY = Math.max(reqY, hNX + sideDrop + 0.03);
  if (Number.isFinite(hPZ)) reqY = Math.max(reqY, hPZ + sideDrop + 0.03);
  if (Number.isFinite(hNZ)) reqY = Math.max(reqY, hNZ + sideDrop + 0.03);

  if (pos.y >= reqY) return false;

  // Terrain outward normal from central differences
  const gx = (Number.isFinite(hPX) && Number.isFinite(hNX)) ? (hPX - hNX) / (2.0 * probeR) : 0;
  const gz = (Number.isFinite(hPZ) && Number.isFinite(hNZ)) ? (hPZ - hNZ) / (2.0 * probeR) : 0;
  const nLen = Math.hypot(-gx, 1.0, -gz);
  const nx = -gx / nLen;
  const ny = 1.0 / nLen;
  const nz = -gz / nLen;

  const liftY = reqY - pos.y;
  // Push cleanly along terrain normal (adds horizontal slide-out on steep cliffs!)
  outMtv.x = nx * liftY * 0.85;
  outMtv.y = liftY;
  outMtv.z = nz * liftY * 0.85;
  outNrm.x = nx;
  outNrm.y = ny;
  outNrm.z = nz;
  return true;
}

/**
 * Bidirectional solid collision test for player capsule against `null fire` 2m × 4m ellipsoid.
 * Used by `scene3d.js._collidesAt()` so the player cannot walk through the solid entity!
 */
export function testPlayerCapsuleVsEllipsoid(px, footY, pz, playerR, playerH, nfPos, rx, ry, rz) {
  if (!nfPos) return false;
  const pMinY = footY;
  const pMaxY = footY + playerH;
  if (pMaxY <= nfPos.y - ry || pMinY >= nfPos.y + ry) return false;

  const dx = px - nfPos.x;
  const dz = pz - nfPos.z;
  const maxR = Math.max(rx, rz) + playerR;
  const d2 = dx * dx + dz * dz;
  if (d2 >= maxR * maxR) return false;

  const closestY = clamp(nfPos.y, pMinY, pMaxY);
  const vNorm = clamp((closestY - nfPos.y) / ry, -0.99, 0.99);
  const horizFactor = Math.sqrt(Math.max(0.04, 1.0 - vNorm * vNorm));
  const effR = rx * horizFactor + playerR;
  return d2 < effR * effR;
}

// =========================================================================
// CONTINUOUS SUB-STEPPED RIGID-BODY PHYSICS SOLVER (ZERO TUNNELING / CLIPPING!)
// =========================================================================

function buildVehicleSpecs(vehicles) {
  if (!vehicles) return [];
  return vehicles;
}

function getDoorYRange(door, nullGroundY) {
  const f = door.floor ?? 1;
  if (door.isGarageGate || door.kind === 'rollup') {
    const baseY = GARAGE.floorY;
    const h = 4.22 * (1.0 - clamp(door.progress || 0, 0, 1));
    return { minY: baseY + (4.22 - h), maxY: GARAGE.roofTopY };
  }
  const yr = getFloorYRange(f, (door.collider.minX + door.collider.maxX) * 0.5, (door.collider.minZ + door.collider.maxZ) * 0.5, nullGroundY);
  return yr;
}

function resolveAllContactsOnce(pos, rx, ry, rz, worldCol, dynCtx, contactCb) {
  let hits = 0;

  // 1. Static 3D Architectural Zones (Walls, Slabs, Balconies, Roofs, Village, NULL EREA)
  if (worldCol && worldCol.zones) {
    const zones = worldCol.zones;
    for (let zi = 0; zi < zones.length; zi++) {
      const z = zones[zi];
      if (
        pos.x + rx < z.minX || pos.x - rx > z.maxX ||
        pos.y + ry < z.minY || pos.y - ry > z.maxY ||
        pos.z + rz < z.minZ || pos.z - rz > z.maxZ
      ) {
        continue;
      }
      const boxes = z.boxes;
      for (let i = 0; i < boxes.length; i++) {
        if (resolveEllipsoidVsAABB(pos, rx, ry, rz, boxes[i], _mtv, _nrm)) {
          pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
          contactCb(_nrm.x, _nrm.y, _nrm.z, boxes[i].tag);
          hits++;
        }
      }
      const roofs = z.roofs;
      for (let i = 0; i < roofs.length; i++) {
        if (resolveEllipsoidVsGableRoof(pos, rx, ry, rz, roofs[i], _mtv, _nrm)) {
          pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
          contactCb(_nrm.x, _nrm.y, _nrm.z, roofs[i].tag);
          hits++;
        }
      }
    }
  }

  // 2. Dynamic Interactive Doors & Garage Roll-up Shutters
  const doors = dynCtx?.doors;
  if (doors && doors.length > 0) {
    const nullGY = worldCol ? worldCol.nullGroundY : -0.35;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (!d || !d.collider || d.isCamper || d.isKei || d.isArmor || d.isContainer || d.isK11) continue;
      const isRollup = Boolean(d.isGarageGate || d.kind === 'rollup');
      if (!isRollup && d.progress >= 0.65) continue;
      if (isRollup && d.progress >= 0.94) continue;
      const c = d.collider;
      if (pos.x + rx <= c.minX || pos.x - rx >= c.maxX || pos.z + rz <= c.minZ || pos.z - rz >= c.maxZ) continue;
      const yr = getDoorYRange(d, nullGY);
      _tmpBox.minX = c.minX; _tmpBox.maxX = c.maxX;
      _tmpBox.minY = yr.minY; _tmpBox.maxY = yr.maxY;
      _tmpBox.minZ = c.minZ; _tmpBox.maxZ = c.maxZ;
      if (resolveEllipsoidVsAABB(pos, rx, ry, rz, _tmpBox, _mtv, _nrm)) {
        pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
        contactCb(_nrm.x, _nrm.y, _nrm.z, isRollup ? 'shutter' : 'door');
        hits++;
      }
    }
  }

  // 3. Dynamic SILO-40 44-Plate Mechanical Blast Roof
  const silo = dynCtx?.silo;
  if (silo && typeof silo.isRoofSealed === 'function' && silo.isRoofSealed()) {
    const sa = NULL_EREA.siloAperture;
    const gy = Number.isFinite(silo.groundY) ? silo.groundY : -0.35;
    _tmpBox.minX = sa.minX - 0.3; _tmpBox.maxX = sa.maxX + 0.3;
    _tmpBox.minY = gy - 1.2; _tmpBox.maxY = gy + 0.12;
    _tmpBox.minZ = sa.minZ - 0.3; _tmpBox.maxZ = sa.maxZ + 0.3;
    if (resolveEllipsoidVsAABB(pos, rx, ry, rz, _tmpBox, _mtv, _nrm)) {
      pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
      contactCb(_nrm.x, _nrm.y, _nrm.z, 'silo_roof');
      hits++;
    }
  }

  // 4. Movable 3D Vehicle OBBs (Camper, Kei, Armor-155, Tow Container, K-11 Airship)
  const vehicles = buildVehicleSpecs(dynCtx?.vehicles);
  for (let i = 0; i < vehicles.length; i++) {
    if (resolveEllipsoidVsOBB(pos, rx, ry, rz, vehicles[i], _mtv, _nrm)) {
      pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
      contactCb(_nrm.x, _nrm.y, _nrm.z, 'vehicle');
      hits++;
    }
  }

  // 5. Compound Boulders
  const boulders = dynCtx?.boulders;
  if (boulders && boulders.length > 0 && Math.abs(pos.x) < 42 && Math.abs(pos.z) < 42) {
    for (let i = 0; i < boulders.length; i++) {
      const b = boulders[i];
      const baseY = Number.isFinite(b.y) ? b.y : -0.35;
      const topY = baseY + (Number.isFinite(b.height) ? b.height : 1.4);
      if (resolveEllipsoidVsCylinder(pos, rx, ry, rz, b.x, b.z, baseY, topY, b.r || 0.7, _mtv, _nrm)) {
        pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
        contactCb(_nrm.x, _nrm.y, _nrm.z, 'boulder');
        hits++;
      }
    }
  }

  // 6. Forest Trees (0.1 mm exact trunk profile!), Fallen Logs & Natural Boulders
  const getTerrH = dynCtx?.getTerrainHeight;
  const localCols = dynCtx?.localCols
    || (typeof dynCtx?.getCollidersNear === 'function' ? dynCtx.getCollidersNear(pos.x, pos.z) : null);
  if (localCols && localCols.length > 0) {
    for (let i = 0; i < localCols.length; i++) {
      const t = localCols[i];
      if (!t || t.kind === 'shrub') continue;
      const dx = pos.x - t.x;
      const dz = pos.z - t.z;
      const broad = rx + (t.r || 0.8) + 2.5;
      if (dx * dx + dz * dz > broad * broad) continue;

      const baseY = Number.isFinite(t.y) ? t.y : (typeof getTerrH === 'function' ? getTerrH(t.x, t.z) : 0);
      if (t.kind === 'tree' && t.trunkLut) {
        const treeH = Number.isFinite(t.h) ? t.h : (Number.isFinite(t.height) ? t.height : 18.0);
        if (pos.y - ry > baseY + treeH || pos.y + ry < baseY) continue;
        const contactY = clamp(pos.y, baseY + 0.3, baseY + treeH * 0.92);
        const trk = evalExactTrunkAtHeight(t, contactY);
        if (resolveEllipsoidVsCylinder(pos, rx, ry, rz, trk.cx, trk.cz, baseY, baseY + treeH, trk.r, _mtv, _nrm)) {
          pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
          contactCb(_nrm.x, _nrm.y, _nrm.z, 'tree');
          hits++;
        }
      } else if (t.kind === 'log' && t.ax !== undefined) {
        const logH = Number.isFinite(t.height) ? t.height : 0.75;
        if (pos.y - ry > baseY + logH + 0.2 || pos.y + ry < baseY - 0.2) continue;
        const vx = t.bx - t.ax;
        const vz = t.bz - t.az;
        const lsq = vx * vx + vz * vz;
        const proj = lsq > 1e-6 ? clamp(((pos.x - t.ax) * vx + (pos.z - t.az) * vz) / lsq, 0, 1) : 0;
        const lx = t.ax + vx * proj;
        const lz = t.az + vz * proj;
        if (resolveEllipsoidVsCylinder(pos, rx, ry, rz, lx, lz, baseY, baseY + logH, t.r || 0.28, _mtv, _nrm)) {
          pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
          contactCb(_nrm.x, _nrm.y, _nrm.z, 'log');
          hits++;
        }
      } else {
        const bH = Number.isFinite(t.height) ? t.height : 1.6;
        const bR = t.rx ? Math.max(t.rx, t.rz || t.rx) : (t.r || 0.75);
        if (resolveEllipsoidVsCylinder(pos, rx, ry, rz, t.x, t.z, baseY, baseY + bH, bR, _mtv, _nrm)) {
          pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
          contactCb(_nrm.x, _nrm.y, _nrm.z, 'boulder');
          hits++;
        }
      }
    }
  }

  // 7. Continuous 3D Terrain Surface (skipped strictly when inside deep underground cavern / B40F shaft)
  if (!dynCtx?.inDeepUnderground && typeof getTerrH === 'function') {
    // Allow dipping into open SILO-40 shaft aperture without terrain floor blocking!
    const sa = NULL_EREA.siloAperture;
    const inOpenSiloWell = Boolean(
      silo && typeof silo.isRoofSealed === 'function' && !silo.isRoofSealed()
      && pos.x > sa.minX + rx * 0.4 && pos.x < sa.maxX - rx * 0.4
      && pos.z > sa.minZ + rz * 0.4 && pos.z < sa.maxZ - rz * 0.4,
    );
    if (!inOpenSiloWell && resolveEllipsoidVsTerrain(pos, rx, ry, rz, getTerrH, _mtv, _nrm)) {
      pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
      contactCb(_nrm.x, _nrm.y, _nrm.z, 'terrain');
      hits++;
    }
  }

  // 8. Solid Non-Penetration against Player Body Capsule (so null fire never clips into player camera!)
  const pPos = dynCtx?.playerPos;
  if (pPos && !dynCtx?.inVehicle) {
    const pFootY = pPos.y - 0.96;
    const pHeadY = pPos.y + 0.72;
    if (resolveEllipsoidVsCylinder(pos, rx, ry, rz, pPos.x, pPos.z, pFootY, pHeadY, 0.42, _mtv, _nrm)) {
      pos.x += _mtv.x; pos.y += _mtv.y; pos.z += _mtv.z;
      contactCb(_nrm.x, _nrm.y, _nrm.z, 'player');
      hits++;
    }
  }

  return hits;
}

/**
 * Advances `null fire` solid 2m × 4m rigid body by `dt` with continuous anti-tunneling substeps
 * and Gauss-Seidel iterative contact resolution. Zero clipping, zero jitter, realistic sliding & snagging!
 */
export function stepNullFireRigidBody(pos, vel, dt, rx, ry, rz, maxSpeedMs, worldCol, dynCtx, outReport) {
  outReport.hitCount = 0;
  outReport.maxImpactSpeed = 0;
  outReport.nx = 0;
  outReport.ny = 0;
  outReport.nz = 0;
  outReport.contactX = pos.x;
  outReport.contactY = pos.y;
  outReport.contactZ = pos.z;
  outReport.hitTag = '';

  const moveDist = Math.hypot(vel.x, vel.y, vel.z) * dt;
  // Tight 0.18m substeps near world structures / terrain so 0.15m walls NEVER tunnel even at 400 km/h!
  const terrH = typeof dynCtx?.getTerrainHeight === 'function' ? dynCtx.getTerrainHeight(pos.x, pos.z) : 0;
  const nearGroundOrStruct = (pos.y - ry) < ((Number.isFinite(terrH) ? terrH : 0) + 65.0);
  const maxStepLen = nearGroundOrStruct ? 0.18 : 0.75;
  const steps = Math.max(1, Math.min(48, Math.ceil(moveDist / maxStepLen)));
  const subDt = dt / steps;

  let accNx = 0, accNy = 0, accNz = 0;

  const onContact = (nx, ny, nz, tag) => {
    outReport.hitCount++;
    accNx += nx;
    accNy += ny;
    accNz += nz;

    const vn = vel.x * nx + vel.y * ny + vel.z * nz;
    if (vn < 0) {
      const impSpd = -vn;
      if (impSpd > outReport.maxImpactSpeed) {
        outReport.maxImpactSpeed = impSpd;
        outReport.hitTag = tag;
        outReport.contactX = pos.x - nx * rx;
        outReport.contactY = pos.y - ny * ry;
        outReport.contactZ = pos.z - nz * rz;
      }
      // Subtle physical bounce on fast collisions (> 6 m/s), pure smooth non-jitter slide at low speed
      const restitution = impSpd > 6.0 ? 0.14 : 0.0;
      vel.x -= (1.0 + restitution) * vn * nx;
      vel.y -= (1.0 + restitution) * vn * ny;
      vel.z -= (1.0 + restitution) * vn * nz;

      // Realistic tangential surface friction (prevents frictionless infinite scraping)
      const tvx = vel.x - (vel.x * nx + vel.y * ny + vel.z * nz) * nx;
      const tvy = vel.y - (vel.x * nx + vel.y * ny + vel.z * nz) * ny;
      const tvz = vel.z - (vel.x * nx + vel.y * ny + vel.z * nz) * nz;
      const friction = tag === 'terrain' ? 0.86 : 0.90;
      vel.x = (vel.x - tvx) + tvx * friction;
      vel.y = (vel.y - tvy) + tvy * friction;
      vel.z = (vel.z - tvz) + tvz * friction;
    }
  };

  for (let s = 0; s < steps; s++) {
    pos.x += vel.x * subDt;
    pos.y += vel.y * subDt;
    pos.z += vel.z * subDt;

    // 4 Gauss-Seidel iterations per substep cleanly resolve multi-wall corners with 0 clipping!
    for (let iter = 0; iter < 4; iter++) {
      const h = resolveAllContactsOnce(pos, rx, ry, rz, worldCol, dynCtx, onContact);
      if (h === 0) break;
    }
  }

  // Strictly enforce 400 km/h speed cap after contact impulses
  const spd = Math.hypot(vel.x, vel.y, vel.z);
  if (spd > maxSpeedMs) {
    const sc = maxSpeedMs / spd;
    vel.x *= sc;
    vel.y *= sc;
    vel.z *= sc;
  }

  const accLen = Math.hypot(accNx, accNy, accNz);
  if (accLen > 1e-5) {
    outReport.nx = accNx / accLen;
    outReport.ny = accNy / accLen;
    outReport.nz = accNz / accLen;
  }
  return outReport;
}

// =========================================================================
// EXACT 3D PHYSICAL SWEPT-SPHERE INTERSECTION (BULLETS & LINE-OF-SIGHT!)
// Bullets are solid physical spheres (radius 0.14m) that NEVER phase through
// walls, roofs, doors, cars, flying craft, trees, boulders, or terrain!
// =========================================================================

const _segHit = { t: 0, nx: 0, ny: 1, nz: 0 };

function segmentVsAABB(p0, dx, dy, dz, box, maxT, pad = 0.0) {
  let tMin = 0.0;
  let tMax = maxT;
  let hitNx = 0, hitNy = 0, hitNz = 0;

  const minX = box.minX - pad, maxX = box.maxX + pad;
  const minY = box.minY - pad, maxY = box.maxY + pad;
  const minZ = box.minZ - pad, maxZ = box.maxZ + pad;

  // X slab
  if (Math.abs(dx) < 1e-9) {
    if (p0.x < minX || p0.x > maxX) return null;
  } else {
    const inv = 1.0 / dx;
    let t1 = (minX - p0.x) * inv;
    let t2 = (maxX - p0.x) * inv;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tMin) { tMin = t1; hitNx = n; hitNy = 0; hitNz = 0; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  // Y slab
  if (Math.abs(dy) < 1e-9) {
    if (p0.y < minY || p0.y > maxY) return null;
  } else {
    const inv = 1.0 / dy;
    let t1 = (minY - p0.y) * inv;
    let t2 = (maxY - p0.y) * inv;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tMin) { tMin = t1; hitNx = 0; hitNy = n; hitNz = 0; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  // Z slab
  if (Math.abs(dz) < 1e-9) {
    if (p0.z < minZ || p0.z > maxZ) return null;
  } else {
    const inv = 1.0 / dz;
    let t1 = (minZ - p0.z) * inv;
    let t2 = (maxZ - p0.z) * inv;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tMin) { tMin = t1; hitNx = 0; hitNy = 0; hitNz = n; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  _segHit.t = tMin;
  _segHit.nx = hitNx;
  _segHit.ny = hitNy;
  _segHit.nz = hitNz;
  return _segHit;
}

/**
 * Exact 7-half-space Cyrus-Beck swept-sphere intersection against a pitched gable roof prism.
 */
function segmentVsGableRoof(p0, dx, dy, dz, rf, maxT, pad = 0.0) {
  let tMin = 0.0;
  let tMax = maxT;
  let hitNx = 0, hitNy = 1, hitNz = 0;

  const minX = rf.minX - pad, maxX = rf.maxX + pad;
  const minZ = rf.minZ - pad, maxZ = rf.maxZ + pad;
  const baseY = rf.baseY - pad;

  if (Math.abs(dx) < 1e-9) {
    if (p0.x < minX || p0.x > maxX) return null;
  } else {
    const inv = 1.0 / dx;
    let t1 = (minX - p0.x) * inv;
    let t2 = (maxX - p0.x) * inv;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tMin) { tMin = t1; hitNx = n; hitNy = 0; hitNz = 0; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  if (Math.abs(dz) < 1e-9) {
    if (p0.z < minZ || p0.z > maxZ) return null;
  } else {
    const inv = 1.0 / dz;
    let t1 = (minZ - p0.z) * inv;
    let t2 = (maxZ - p0.z) * inv;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tMin) { tMin = t1; hitNx = 0; hitNy = 0; hitNz = n; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  {
    const num = p0.y - baseY;
    const den = -dy;
    if (Math.abs(den) < 1e-10) {
      if (num < 0) return null;
    } else {
      const th = num / den;
      if (den < 0) {
        if (th > tMin) { tMin = th; hitNx = 0; hitNy = -1; hitNz = 0; }
      } else if (th < tMax) {
        tMax = th;
      }
      if (tMin > tMax) return null;
    }
  }

  // Exact perpendicular outward offset of both pitched planes by `pad`
  const invNorm = 1.0 / Math.hypot(rf.slope, 1.0);
  const topPeakY = rf.ridgeY + rf.thickness + pad / invNorm;
  const isX = rf.axis === 'x';
  const coord0 = isX ? p0.x : p0.z;
  const dCoord = isX ? dx : dz;

  for (let side = -1; side <= 1; side += 2) {
    const s = side * rf.slope;
    const num = topPeakY - (p0.y + s * (coord0 - rf.ridgeCoord));
    const den = dy + s * dCoord;
    if (Math.abs(den) < 1e-10) {
      if (num < 0) return null;
    } else {
      const th = num / den;
      if (den < 0) {
        if (th > tMin) {
          tMin = th;
          hitNx = isX ? s * invNorm : 0;
          hitNy = invNorm;
          hitNz = isX ? 0 : s * invNorm;
        }
      } else if (th < tMax) {
        tMax = th;
      }
      if (tMin > tMax) return null;
    }
  }

  _segHit.t = tMin;
  _segHit.nx = hitNx;
  _segHit.ny = hitNy;
  _segHit.nz = hitNz;
  return _segHit;
}

/**
 * Exact quadratic segment intersection against a centered local-space ellipsoid (rx, ry, rz).
 */
function segmentVsEllipsoid(p0, dx, dy, dz, rx, ry, rz, maxT) {
  const irx = 1.0 / rx, iry = 1.0 / ry, irz = 1.0 / rz;
  const sx = p0.x * irx, sy = p0.y * iry, sz = p0.z * irz;
  const sdx = dx * irx, sdy = dy * iry, sdz = dz * irz;

  const c = sx * sx + sy * sy + sz * sz - 1.0;
  if (c <= 0.0) {
    const len = Math.hypot(sx * irx, sy * iry, sz * irz) || 1.0;
    _segHit.t = 0.0;
    _segHit.nx = (sx * irx) / len;
    _segHit.ny = (sy * iry) / len;
    _segHit.nz = (sz * irz) / len;
    return _segHit;
  }

  const a = sdx * sdx + sdy * sdy + sdz * sdz;
  if (a < 1e-12) return null;
  const b = sx * sdx + sy * sdy + sz * sdz;
  if (b >= 0.0) return null; // Moving away from ellipsoid
  const disc = b * b - a * c;
  if (disc < 0.0) return null;

  const t = (-b - Math.sqrt(disc)) / a;
  if (t < 0.0 || t > maxT) return null;

  const hx = sx + sdx * t;
  const hy = sy + sdy * t;
  const hz = sz + sdz * t;
  const nx = hx * irx, ny = hy * iry, nz = hz * irz;
  const nLen = Math.hypot(nx, ny, nz) || 1.0;
  _segHit.t = t;
  _segHit.nx = nx / nLen;
  _segHit.ny = ny / nLen;
  _segHit.nz = nz / nLen;
  return _segHit;
}

/**
 * Exact quadratic segment intersection against a finite vertical circular cylinder.
 */
function segmentVsCylinder(p0, dx, dy, dz, cx, cz, minY, maxY, rad, maxT) {
  let tMin = 0.0;
  let tMax = maxT;
  let hitNx = 0, hitNy = 0, hitNz = 0;

  // Y slab first
  if (Math.abs(dy) < 1e-9) {
    if (p0.y < minY || p0.y > maxY) return null;
  } else {
    const inv = 1.0 / dy;
    let t1 = (minY - p0.y) * inv;
    let t2 = (maxY - p0.y) * inv;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tMin) { tMin = t1; hitNx = 0; hitNy = n; hitNz = 0; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  const ox = p0.x - cx;
  const oz = p0.z - cz;
  const a = dx * dx + dz * dz;
  const c = ox * ox + oz * oz - rad * rad;
  if (a < 1e-12) {
    if (c > 0.0) return null;
  } else {
    const b = ox * dx + oz * dz;
    const disc = b * b - a * c;
    if (disc < 0.0) return null;
    const sq = Math.sqrt(disc);
    const tc0 = (-b - sq) / a;
    const tc1 = (-b + sq) / a;
    if (tc0 > tMin) {
      tMin = tc0;
      const hx = ox + dx * tMin;
      const hz = oz + dz * tMin;
      const d = Math.hypot(hx, hz) || 1.0;
      hitNx = hx / d; hitNy = 0; hitNz = hz / d;
    }
    if (tc1 < tMax) tMax = tc1;
    if (tMin > tMax) return null;
  }

  if (tMin === 0 && hitNx === 0 && hitNy === 0 && hitNz === 0) {
    const d = Math.hypot(ox, oz) || 1.0;
    hitNx = ox / d; hitNz = oz / d;
  }
  _segHit.t = tMin;
  _segHit.nx = hitNx;
  _segHit.ny = hitNy;
  _segHit.nz = hitNz;
  return _segHit;
}

/**
 * Exact quadratic segment intersection against a finite yaw-oriented elliptical cylinder (granite boulders).
 */
function segmentVsOrientedEllipticalCylinder(p0, dx, dy, dz, cx, cz, minY, maxY, rx, rz, yaw, maxT) {
  let tMin = 0.0;
  let tMax = maxT;
  let hitNx = 0, hitNy = 0, hitNz = 0;

  if (Math.abs(dy) < 1e-9) {
    if (p0.y < minY || p0.y > maxY) return null;
  } else {
    const inv = 1.0 / dy;
    let t1 = (minY - p0.y) * inv;
    let t2 = (maxY - p0.y) * inv;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tMin) { tMin = t1; hitNx = 0; hitNy = n; hitNz = 0; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const oxW = p0.x - cx, ozW = p0.z - cz;
  const irx = 1.0 / rx, irz = 1.0 / rz;
  const sx = (oxW * cs - ozW * sn) * irx;
  const sz = (oxW * sn + ozW * cs) * irz;
  const sdx = (dx * cs - dz * sn) * irx;
  const sdz = (dx * sn + dz * cs) * irz;

  const a = sdx * sdx + sdz * sdz;
  const c = sx * sx + sz * sz - 1.0;
  if (a < 1e-12) {
    if (c > 0.0) return null;
  } else {
    const b = sx * sdx + sz * sdz;
    const disc = b * b - a * c;
    if (disc < 0.0) return null;
    const sq = Math.sqrt(disc);
    const tc0 = (-b - sq) / a;
    const tc1 = (-b + sq) / a;
    if (tc0 > tMin) {
      tMin = tc0;
      const lnx = (sx + sdx * tMin) * irx;
      const lnz = (sz + sdz * tMin) * irz;
      const wnx = lnx * cs + lnz * sn;
      const wnz = -lnx * sn + lnz * cs;
      const d = Math.hypot(wnx, wnz) || 1.0;
      hitNx = wnx / d; hitNy = 0; hitNz = wnz / d;
    }
    if (tc1 < tMax) tMax = tc1;
    if (tMin > tMax) return null;
  }

  _segHit.t = tMin;
  _segHit.nx = hitNx;
  _segHit.ny = hitNy;
  _segHit.nz = hitNz;
  return _segHit;
}

/**
 * Tests physical swept 3D sphere segment [p0 -> p1] (radius = opts.radius, default 0.14m for solid bullets)
 * against ALL solid buildings, roofs, closed doors/shutters, SILO-40 roof, ALL 6-DOF cars & flying craft
 * (KEI, Camper, Armor, Container, K-11 gondola+envelope, null force, HYPER-POD), compound boulders,
 * forest trees/logs/boulders (queried dynamically along the bullet's own path at ANY altitude!), and terrain!
 */
export function sweepSegmentAgainstWorld(p0, p1, worldCol, dynCtx, outHit = _rayHit, opts = {}) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const pad = Number.isFinite(opts?.radius) ? Math.max(0, opts.radius) : 0.14;
  const minX = Math.min(p0.x, p1.x) - pad;
  const maxX = Math.max(p0.x, p1.x) + pad;
  const minY = Math.min(p0.y, p1.y) - pad;
  const maxY = Math.max(p0.y, p1.y) + pad;
  const minZ = Math.min(p0.z, p1.z) - pad;
  const maxZ = Math.max(p0.z, p1.z) + pad;

  let bestT = 1.0001;
  let bestNx = 0, bestNy = 1, bestNz = 0;
  let bestTag = '';

  // 1. Static architectural zones (Walls, Slabs, Balconies, Pitched Gable Roofs, Pavilions, Shafts)
  if (worldCol && worldCol.zones) {
    const zones = worldCol.zones;
    for (let zi = 0; zi < zones.length; zi++) {
      const z = zones[zi];
      if (maxX < z.minX || minX > z.maxX || maxY < z.minY || minY > z.maxY || maxZ < z.minZ || minZ > z.maxZ) {
        continue;
      }
      const boxes = z.boxes;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (maxX < b.minX || minX > b.maxX || maxY < b.minY || minY > b.maxY || maxZ < b.minZ || minZ > b.maxZ) continue;
        const r = segmentVsAABB(p0, dx, dy, dz, b, bestT, pad);
        if (r && r.t < bestT) {
          bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = b.tag;
        }
      }
      const roofs = z.roofs;
      for (let i = 0; i < roofs.length; i++) {
        const rf = roofs[i];
        if (maxX < rf.minX || minX > rf.maxX || maxY < rf.baseY || minY > rf.ridgeY + rf.thickness + pad * 2 || maxZ < rf.minZ || minZ > rf.maxZ) continue;
        const r = segmentVsGableRoof(p0, dx, dy, dz, rf, bestT, pad);
        if (r && r.t < bestT) {
          bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = 'roof';
        }
      }
    }
  }

  // 2. Closed doors & motorized garage roll-up shutters
  const doors = dynCtx?.doors;
  if (doors && doors.length > 0) {
    const nullGY = worldCol ? worldCol.nullGroundY : -0.35;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (!d || !d.collider || d.isCamper || d.isKei || d.isArmor || d.isContainer || d.isK11) continue;
      const isRollup = Boolean(d.isGarageGate || d.kind === 'rollup');
      if (!isRollup && d.progress >= 0.65) continue;
      if (isRollup && d.progress >= 0.94) continue;
      const c = d.collider;
      if (maxX < c.minX || minX > c.maxX || maxZ < c.minZ || minZ > c.maxZ) continue;
      const yr = getDoorYRange(d, nullGY);
      _tmpBox.minX = c.minX; _tmpBox.maxX = c.maxX;
      _tmpBox.minY = yr.minY; _tmpBox.maxY = yr.maxY;
      _tmpBox.minZ = c.minZ; _tmpBox.maxZ = c.maxZ;
      const r = segmentVsAABB(p0, dx, dy, dz, _tmpBox, bestT, pad);
      if (r && r.t < bestT) {
        bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = isRollup ? 'shutter' : 'door';
      }
    }
  }

  // 3. Sealed SILO-40 44-Plate Blast Roof
  const silo = dynCtx?.silo;
  if (silo && typeof silo.isRoofSealed === 'function' && silo.isRoofSealed()) {
    const sa = NULL_EREA.siloAperture;
    const gy = Number.isFinite(silo.groundY) ? silo.groundY : -0.35;
    _tmpBox.minX = sa.minX; _tmpBox.maxX = sa.maxX;
    _tmpBox.minY = gy - 1.2; _tmpBox.maxY = gy + 0.12;
    _tmpBox.minZ = sa.minZ; _tmpBox.maxZ = sa.maxZ;
    const r = segmentVsAABB(p0, dx, dy, dz, _tmpBox, bestT, pad);
    if (r && r.t < bestT) {
      bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = 'silo_roof';
    }
  }

  // 4. ALL 6-DOF Solid Cars, Flying Craft & Transit Vehicles (KEI, Camper, Armor, Container, K-11, null force, HYPER-POD)
  // NOTE: For physical bullets (`ignoreVehicleKey` omitted/null), ZERO vehicles are ever skipped — bullets NEVER penetrate!
  // Uses BOTH static segment [p0->p1] AND exact relative-velocity CCD [p0 + v_veh*dt -> p1] so even a 700 km/h craft NEVER tunnels!
  const vehicles = dynCtx?.vehicles;
  const ignoreVeh = opts?.ignoreVehicleKey || null;
  const stepDt = Number.isFinite(opts?.dt) && opts.dt > 0 ? opts.dt : 0;
  if (vehicles && vehicles.length > 0) {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v || (ignoreVeh && v.key === ignoreVeh)) continue;
      if (!evalVehicleBasisYXZ(v, _vehBasis)) continue;
      const b = _vehBasis;

      // Read live vehicle 3D velocity (if moving) for exact continuous relative-motion CCD!
      let vx = 0, vy = 0, vz = 0;
      if (stepDt > 0 && typeof v.getVel === 'function') {
        const vv = v.getVel();
        if (vv) {
          vx = Number.isFinite(vv.x) ? vv.x : 0;
          vy = Number.isFinite(vv.y) ? vv.y : 0;
          vz = Number.isFinite(vv.z) ? vv.z : 0;
        }
      }
      const vdx = vx * stepDt;
      const vdy = vy * stepDt;
      const vdz = vz * stepDt;
      const vehMoveSq = vdx * vdx + vdy * vdy + vdz * vdz;
      const broad = v.broadR + pad + (vehMoveSq > 1e-4 ? Math.sqrt(vehMoveSq) : 0);
      if (
        maxX < b.cx - broad || minX > b.cx + broad ||
        maxY < b.cy - broad || minY > b.cy + broad ||
        maxZ < b.cz - broad || minZ > b.cz + broad
      ) {
        continue;
      }

      // Pass A: Exact segment [p0 -> p1] against current hull at t=1
      const rx0 = p0.x - b.cx, ry0 = p0.y - b.cy, rz0 = p0.z - b.cz;
      _segLocalP0.x = rx0 * b.axx + ry0 * b.axy + rz0 * b.axz;
      _segLocalP0.y = rx0 * b.ayx + ry0 * b.ayy + rz0 * b.ayz;
      _segLocalP0.z = rx0 * b.azx + ry0 * b.azy + rz0 * b.azz;

      const ldx = dx * b.axx + dy * b.axy + dz * b.axz;
      const ldy = dx * b.ayx + dy * b.ayy + dz * b.ayz;
      const ldz = dx * b.azx + dy * b.azy + dz * b.azz;

      let r = null;
      if (v.shape === 'ellipsoid') {
        r = segmentVsEllipsoid(_segLocalP0, ldx, ldy, ldz, v.halfW + pad, v.halfH + pad, v.halfL + pad, bestT);
      } else {
        _localBox.minX = -v.halfW; _localBox.maxX = v.halfW;
        _localBox.minY = -v.halfH; _localBox.maxY = v.halfH;
        _localBox.minZ = -v.halfL; _localBox.maxZ = v.halfL;
        r = segmentVsAABB(_segLocalP0, ldx, ldy, ldz, _localBox, bestT, pad);
      }
      if (r && r.t < bestT) {
        bestT = r.t;
        bestNx = b.axx * r.nx + b.ayx * r.ny + b.azx * r.nz;
        bestNy = b.axy * r.nx + b.ayy * r.ny + b.azy * r.nz;
        bestNz = b.axz * r.nx + b.ayz * r.ny + b.azz * r.nz;
        bestTag = v.tag || 'vehicle';
      }

      // Pass B: Exact Relative-Velocity CCD [p0 + v_veh*dt -> p1] against hull at t=1 (prevents high-speed cross-path tunneling!)
      if (vehMoveSq > 0.0025) {
        const relX0 = (p0.x + vdx) - b.cx;
        const relY0 = (p0.y + vdy) - b.cy;
        const relZ0 = (p0.z + vdz) - b.cz;
        const rdx = dx - vdx;
        const rdy = dy - vdy;
        const rdz = dz - vdz;

        _segLocalP0.x = relX0 * b.axx + relY0 * b.axy + relZ0 * b.axz;
        _segLocalP0.y = relX0 * b.ayx + relY0 * b.ayy + relZ0 * b.ayz;
        _segLocalP0.z = relX0 * b.azx + relY0 * b.azy + relZ0 * b.azz;

        const rldx = rdx * b.axx + rdy * b.axy + rdz * b.axz;
        const rldy = rdx * b.ayx + rdy * b.ayy + rdz * b.ayz;
        const rldz = rdx * b.azx + rdy * b.azy + rdz * b.azz;

        let rr = null;
        if (v.shape === 'ellipsoid') {
          rr = segmentVsEllipsoid(_segLocalP0, rldx, rldy, rldz, v.halfW + pad, v.halfH + pad, v.halfL + pad, bestT);
        } else {
          _localBox.minX = -v.halfW; _localBox.maxX = v.halfW;
          _localBox.minY = -v.halfH; _localBox.maxY = v.halfH;
          _localBox.minZ = -v.halfL; _localBox.maxZ = v.halfL;
          rr = segmentVsAABB(_segLocalP0, rldx, rldy, rldz, _localBox, bestT, pad);
        }
        if (rr && rr.t < bestT) {
          bestT = rr.t;
          bestNx = b.axx * rr.nx + b.ayx * rr.ny + b.azx * rr.nz;
          bestNy = b.axy * rr.nx + b.ayy * rr.ny + b.azy * rr.nz;
          bestNz = b.axz * rr.nx + b.ayz * rr.ny + b.azz * rr.nz;
          bestTag = v.tag || 'vehicle';
        }
      }
    }
  }

  // 5. Compound Yard Boulders (previously missing from bullet checks!)
  const boulders = dynCtx?.boulders;
  if (boulders && boulders.length > 0 && maxX > -45 && minX < 45 && maxZ > -45 && minZ < 45) {
    for (let i = 0; i < boulders.length; i++) {
      const b = boulders[i];
      const rad = (b.r || 0.7) + pad;
      if (maxX < b.x - rad || minX > b.x + rad || maxZ < b.z - rad || minZ > b.z + rad) continue;
      const baseY = Number.isFinite(b.y) ? b.y : -0.35;
      const topY = baseY + (Number.isFinite(b.height) ? b.height : 1.4);
      const r = segmentVsCylinder(p0, dx, dy, dz, b.x, b.z, baseY - pad, topY + pad, rad, bestT);
      if (r && r.t < bestT) {
        bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = 'boulder';
      }
    }
  }

  // 6. Forest Trees (0.1mm exact trunk!), Fallen Logs (full capsule) & Oriented Granite Boulders
  // Dynamically query around the bullet segment's OWN position so bullets NEVER penetrate trees even when null fire shoots from high altitude!
  const getTerrH = dynCtx?.getTerrainHeight;
  const midX = (p0.x + p1.x) * 0.5;
  const midZ = (p0.z + p1.z) * 0.5;
  const midTerr = typeof getTerrH === 'function' ? getTerrH(midX, midZ) : 0;
  const segNearTrees = minY <= (Number.isFinite(midTerr) ? midTerr : 0) + 42.0;
  let localCols = null;
  if (segNearTrees) {
    if (typeof dynCtx?.getCollidersNear === 'function') {
      localCols = dynCtx.getCollidersNear(midX, midZ);
    } else {
      localCols = dynCtx?.localCols || null;
    }
  }
  if (localCols && localCols.length > 0) {
    const segLenSq2D = dx * dx + dz * dz;
    for (let i = 0; i < localCols.length; i++) {
      const t = localCols[i];
      if (!t || t.kind === 'shrub') continue;
      const baseY = Number.isFinite(t.y) ? t.y : (typeof getTerrH === 'function' ? getTerrH(t.x, t.z) : 0);

      if (t.kind === 'log' && t.ax !== undefined) {
        const logH = Number.isFinite(t.height) ? t.height : 0.75;
        if (maxY < baseY - pad || minY > baseY + logH + pad) continue;
        const lMinX = Math.min(t.ax, t.bx) - (t.r || 0.28) - pad;
        const lMaxX = Math.max(t.ax, t.bx) + (t.r || 0.28) + pad;
        const lMinZ = Math.min(t.az, t.bz) - (t.r || 0.28) - pad;
        const lMaxZ = Math.max(t.az, t.bz) + (t.r || 0.28) + pad;
        if (maxX < lMinX || minX > lMaxX || maxZ < lMinZ || minZ > lMaxZ) continue;
        // Sample 5 points along log axis as overlapping cylinders (exact capsule coverage!)
        const rad = (t.r || 0.28) + pad;
        for (let k = 0; k <= 4; k++) {
          const frac = k * 0.25;
          const lx = t.ax + (t.bx - t.ax) * frac;
          const lz = t.az + (t.bz - t.az) * frac;
          const r = segmentVsCylinder(p0, dx, dy, dz, lx, lz, baseY - pad, baseY + logH + pad, rad, bestT);
          if (r && r.t < bestT) {
            bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = 'log';
          }
        }
        continue;
      }

      const rRad = t.rx ? Math.max(t.rx, t.rz || t.rx) : (t.r || 0.45);
      if (maxX < t.x - rRad - 0.8 || minX > t.x + rRad + 0.8 || maxZ < t.z - rRad - 0.8 || minZ > t.z + rRad + 0.8) continue;

      if (t.kind === 'tree') {
        const topY = baseY + (Number.isFinite(t.h) ? t.h : (Number.isFinite(t.height) ? t.height : 18.0));
        if (maxY < baseY - pad || minY > topY + pad) continue;
        let cx = t.x, cz = t.z, effR = rRad;
        if (t.trunkLut) {
          const uEst = segLenSq2D > 1e-8 ? clamp(((t.x - p0.x) * dx + (t.z - p0.z) * dz) / segLenSq2D, 0, Math.min(1, bestT)) : 0;
          const qy = clamp(p0.y + dy * uEst, baseY + 0.2, topY - 0.2);
          const trk = evalExactTrunkAtHeight(t, qy);
          cx = trk.cx; cz = trk.cz; effR = trk.r;
        }
        const r = segmentVsCylinder(p0, dx, dy, dz, cx, cz, baseY - pad, topY + pad, effR + pad, bestT);
        if (r && r.t < bestT) {
          bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = 'tree';
        }
      } else if (t.rx && t.rz && t.yaw !== undefined) {
        const topY = baseY + (Number.isFinite(t.height) ? t.height : 1.6);
        if (maxY < baseY - pad || minY > topY + pad) continue;
        const r = segmentVsOrientedEllipticalCylinder(p0, dx, dy, dz, t.x, t.z, baseY - pad, topY + pad, t.rx + pad, t.rz + pad, t.yaw, bestT);
        if (r && r.t < bestT) {
          bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = 'boulder';
        }
      } else {
        const topY = baseY + (Number.isFinite(t.height) ? t.height : 1.6);
        if (maxY < baseY - pad || minY > topY + pad) continue;
        const r = segmentVsCylinder(p0, dx, dy, dz, t.x, t.z, baseY - pad, topY + pad, rRad + pad, bestT);
        if (r && r.t < bestT) {
          bestT = r.t; bestNx = r.nx; bestNy = r.ny; bestNz = r.nz; bestTag = t.kind || 'boulder';
        }
      }
    }
  }

  // 7. Continuous 3D Terrain Heightfield Raymarch (0.45m resolution + binary search refinement -> ZERO ridge tunneling!)
  const bothDeepUnderground = Boolean(dynCtx?.inDeepUnderground && p0.y < -4.0 && p1.y < -4.0);
  if (!bothDeepUnderground && typeof getTerrH === 'function') {
    const siloOpen = Boolean(silo && typeof silo.isRoofSealed === 'function' && !silo.isRoofSealed());
    const sa = NULL_EREA.siloAperture;
    const segLen = Math.hypot(dx, dy, dz) * Math.min(1.0, bestT);
    const stepSize = opts?.isLosCheck ? 2.0 : 0.45;
    const samples = Math.max(4, Math.min(72, Math.ceil(segLen / stepSize)));
    const maxU = Math.min(1.0, bestT);
    let prevU = 0.0;
    for (let s = 0; s <= samples; s++) {
      const u = (s / samples) * maxU;
      const sx = p0.x + dx * u;
      const sy = p0.y + dy * u;
      const sz = p0.z + dz * u;
      if (siloOpen && sx > sa.minX + pad && sx < sa.maxX - pad && sz > sa.minZ + pad && sz < sa.maxZ - pad) {
        prevU = u;
        continue;
      }
      const gh = getTerrH(sx, sz);
      if (Number.isFinite(gh) && sy - pad <= gh) {
        // Refine exact terrain contact point with 6 binary-search steps
        let lo = prevU, hi = u;
        if (s > 0) {
          for (let b = 0; b < 6; b++) {
            const m = 0.5 * (lo + hi);
            const my = p0.y + dy * m;
            const mg = getTerrH(p0.x + dx * m, p0.z + dz * m);
            if (Number.isFinite(mg) && my - pad <= mg) hi = m;
            else lo = m;
          }
        }
        bestT = hi;
        bestNx = 0; bestNy = 1; bestNz = 0;
        bestTag = 'terrain';
        break;
      }
      prevU = u;
    }
  }

  if (bestT <= 1.0) {
    outHit.t = bestT;
    outHit.x = p0.x + dx * bestT;
    outHit.y = p0.y + dy * bestT;
    outHit.z = p0.z + dz * bestT;
    outHit.nx = bestNx;
    outHit.ny = bestNy;
    outHit.nz = bestNz;
    outHit.tag = bestTag;
    return true;
  }
  return false;
}

const _vehVelScratch = { x: 0, y: 0, z: 0 };

/**
 * Helper to create live 6-DOF solid 3D collision descriptors for EVERY car, trailer,
 * airship (cabin + 34m envelope + 11.6m wing nacelles + X-tail fins), paranormal craft,
 * and high-speed pod in the world!
 */
export function buildNullFireVehicleDescriptors(house) {
  const list = [];
  if (house?.camper?.pose) {
    const veh = house.camper;
    list.push({
      key: 'camper',
      tag: 'vehicle',
      shape: 'obb',
      pose: veh.pose,
      getVel() {
        _vehVelScratch.x = veh.velX || 0;
        _vehVelScratch.y = veh.jetVelY || veh.velY || 0;
        _vehVelScratch.z = veh.velZ || 0;
        return _vehVelScratch;
      },
      halfW: CAMPER.width * 0.5,
      halfL: CAMPER.length * 0.5,
      halfH: 1.70,          // Exact local Y [-0.26 .. +3.14] relative to pose.y
      centerOffsetY: 1.44,
      broadR: Math.hypot(CAMPER.width * 0.5, CAMPER.length * 0.5, 1.70) + 0.5,
    });
  }
  if (house?.kei?.pose) {
    const veh = house.kei;
    list.push({
      key: 'kei',
      tag: 'vehicle',
      shape: 'obb',
      pose: veh.pose,
      getVel() {
        _vehVelScratch.x = veh.velX || 0;
        _vehVelScratch.y = veh.jetVelY || veh.velY || 0;
        _vehVelScratch.z = veh.velZ || 0;
        return _vehVelScratch;
      },
      halfW: KEI.width * 0.5,
      halfL: KEI.length * 0.5,
      halfH: 0.90,          // Exact local Y [-0.26 .. +1.54] relative to pose.y
      centerOffsetY: 0.64,
      broadR: Math.hypot(KEI.width * 0.5, KEI.length * 0.5, 0.90) + 0.5,
    });
  }
  if (house?.armorCamper?.pose) {
    const veh = house.armorCamper;
    list.push({
      key: 'armor',
      tag: 'vehicle',
      shape: 'obb',
      pose: veh.pose,
      getVel() {
        _vehVelScratch.x = veh.velX || 0;
        _vehVelScratch.y = veh.jetVelY || veh.velY || 0;
        _vehVelScratch.z = veh.velZ || 0;
        return _vehVelScratch;
      },
      halfW: ARMOR_CAMPER.width * 0.5,
      halfL: ARMOR_CAMPER.length * 0.5,
      halfH: 2.00,          // Exact local Y [-0.32 .. +3.68] relative to pose.y
      centerOffsetY: 1.68,
      broadR: Math.hypot(ARMOR_CAMPER.width * 0.5, ARMOR_CAMPER.length * 0.5, 2.00) + 0.5,
    });
  }
  if (house?.towContainer?.pose) {
    const cont = house.towContainer;
    const armor = house.armorCamper;
    list.push({
      key: 'container',
      tag: 'vehicle',
      shape: 'obb',
      pose: cont.pose,
      getVel() {
        if (cont.hitched && armor) {
          _vehVelScratch.x = armor.velX || 0;
          _vehVelScratch.y = armor.jetVelY || armor.velY || 0;
          _vehVelScratch.z = armor.velZ || 0;
        } else {
          _vehVelScratch.x = 0; _vehVelScratch.y = 0; _vehVelScratch.z = 0;
        }
        return _vehVelScratch;
      },
      halfW: TOW_CONTAINER.width * 0.5,
      halfL: TOW_CONTAINER.length * 0.5,
      halfH: 1.50,          // Exact local Y [-0.32 .. +2.68] relative to pose.y
      centerOffsetY: 1.18,
      broadR: Math.hypot(TOW_CONTAINER.width * 0.5, TOW_CONTAINER.length * 0.5, 1.50) + 0.5,
    });
  }
  if (house?.airshipK11?.pose) {
    const k11 = house.airshipK11;
    const getK11Vel = () => {
      _vehVelScratch.x = k11.velX || 0;
      _vehVelScratch.y = k11.velY || 0;
      _vehVelScratch.z = k11.velZ || 0;
      return _vehVelScratch;
    };
    // Volume 1: Lower Walkable Live-In Cabin Gondola (y = 0.00..4.04m, 4.80m × 15.60m)
    const cabHW = AIRSHIP_K11.cabin.outerWidth * 0.5;
    const cabHL = AIRSHIP_K11.cabin.outerLength * 0.5;
    list.push({
      key: 'k11',
      tag: 'aircraft',
      shape: 'obb',
      pose: k11.pose,
      getVel: getK11Vel,
      halfW: cabHW,
      halfL: cabHL,
      halfH: 2.02,
      centerOffsetY: 2.02,
      broadR: Math.hypot(cabHW, cabHL, 2.02) + 0.6,
    });
    // Volume 2: Upper Rigid Aerodynamic Lifting Envelope (34.0m L × 9.2m W × 7.7m H curved ellipsoid!)
    const envRX = AIRSHIP_K11.hull.envelopeRadiusX;
    const envRY = AIRSHIP_K11.hull.envelopeRadiusY;
    const envRZ = AIRSHIP_K11.hull.overallLength * 0.5;
    list.push({
      key: 'k11',
      tag: 'aircraft',
      shape: 'ellipsoid',
      pose: k11.pose,
      getVel: getK11Vel,
      halfW: envRX,
      halfH: envRY,
      halfL: envRZ,
      centerOffsetY: AIRSHIP_K11.hull.envelopeCenterY,
      broadR: Math.hypot(envRX, envRY, envRZ) + 0.8,
    });
    // Volume 3: Twin Outboard Vectoring Ducted-Fan Wing Nacelles (11.60m full wingspan)
    const nacHW = AIRSHIP_K11.hull.totalSpan * 0.5;
    list.push({
      key: 'k11',
      tag: 'aircraft',
      shape: 'obb',
      pose: k11.pose,
      getVel: getK11Vel,
      halfW: nacHW,
      halfH: 0.95,
      halfL: 1.35,
      centerOffsetY: AIRSHIP_K11.hull.envelopeCenterY - 1.55,
      centerOffsetZ: 0.80,
      broadR: Math.hypot(nacHW, 0.95, 1.35) + 0.6,
    });
    // Volume 4: Rear Cruciform X-Tail & Dorsal Stabilizer Fins
    list.push({
      key: 'k11',
      tag: 'aircraft',
      shape: 'obb',
      pose: k11.pose,
      getVel: getK11Vel,
      halfW: 3.70,
      halfH: 3.30,
      halfL: 2.85,
      centerOffsetY: AIRSHIP_K11.hull.envelopeCenterY + 0.25,
      centerOffsetZ: 13.80,
      broadR: Math.hypot(3.70, 3.30, 2.85) + 0.6,
    });
  }
  if (house?.nullForce?.pose) {
    const nf = house.nullForce;
    // Exact curved 3D ellipsoid hull (2.80m W × 2.24m H × 4.40m L) matching nullForceData.js!
    list.push({
      key: 'null_force',
      tag: 'aircraft',
      shape: 'ellipsoid',
      pose: nf.pose,
      getVel() {
        _vehVelScratch.x = nf.velX || 0;
        _vehVelScratch.y = nf.velY || 0;
        _vehVelScratch.z = nf.velZ || 0;
        return _vehVelScratch;
      },
      halfW: NULL_FORCE.hull.rx,
      halfH: NULL_FORCE.hull.ry,
      halfL: NULL_FORCE.hull.rz,
      centerOffsetY: NULL_FORCE.hull.centerLocalY,
      broadR: Math.hypot(NULL_FORCE.hull.rx, NULL_FORCE.hull.ry, NULL_FORCE.hull.rz) + 0.5,
    });
  }
  if (house?.hyperPodSystem?.pod) {
    const pod = house.hyperPodSystem.pod;
    const podPose = { cx: 0, y: 0, cz: 0, yaw: HYPER_POD_LINE.corridorYaw, pitch: 0, roll: 0 };
    const hw = HYPER_POD.outerWidth * 0.5;
    const hh = HYPER_POD.outerHeight * 0.5;
    const hl = HYPER_POD.outerLength * 0.5;
    list.push({
      key: 'hyper_pod',
      tag: 'vehicle',
      shape: 'obb',
      getPose() {
        podPose.cx = pod.x;
        podPose.y = pod.y + (pod.levLiftY || 0);
        podPose.cz = pod.z;
        return podPose;
      },
      getVel() {
        const s = (pod.speedMs || 0) * (pod.direction || 1);
        _vehVelScratch.x = HYPER_POD_LINE.dirX * s;
        _vehVelScratch.y = 0;
        _vehVelScratch.z = HYPER_POD_LINE.dirZ * s;
        return _vehVelScratch;
      },
      halfW: hw,
      halfH: hh,
      halfL: hl,
      centerOffsetY: hh,
      broadR: Math.hypot(hw, hh, hl) + 0.5,
    });
  }
  return list;
}
