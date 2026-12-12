import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applyFleetFinish, createWheelSet } from './vehicleExterior.js';
import { CAMPER, CAMPER_1F, CAMPER_2F } from './camperData.js';
import { makeSurfaceMat, makeFrontMat } from './textures.js';
import { batchStaticGroups } from './mobileBatcher.js';
import { attachVehicleJetEngines } from './buildVehicleJets.js';

/**
 * Builds the Movable Giant Overland Expedition Camper ("CAMPER-75"):
 * - Exact outer dimensions: W 2.70 m × L 7.50 m × H 3.40 m (Ground Y=-0.26 -> Roof Y=+3.14)
 * - 1F High Ceiling: CH 3.02 m soaring skylight atrium + CH 1.98 m under lofts
 * - Exact 460 mm ultra-tight corridor + 14 distinct 1F rooms + 2 expansive 2F Loft rooms
 * - Internally UV-baked static-batched inside a single movable THREE.Group (camperRoot)
 *   so driving all 14 rooms + 2 lofts costs zero extra draw calls on POCO F7!
 */
export function buildCamper3D(ctx) {
  const {
    scene,
    exteriorGroup,
    mat,
    addBox,
    interactiveDoors,
    interactiveProps,
    interiorLights,
  } = ctx;

  const camperRoot = new THREE.Group();
  camperRoot.name = 'MovableGiantCamper';
  camperRoot.position.set(CAMPER.initialPose.cx, 0, CAMPER.initialPose.cz);
  camperRoot.rotation.y = CAMPER.initialPose.yaw;
  scene.add(camperRoot);

  // Parking concrete/gravel pad beside Main Tower (World X=6.0..9.6, Z=1.6..10.2)
  addBox(exteriorGroup, 3.80, 0.08, 8.60, makeSurfaceMat('paver_granite_grid', 3.8, 8.6), 7.80, -0.30, 5.85, false);
  // Connecting walkway from Main East side / North path to Camper West entry steps
  addBox(exteriorGroup, 1.45, 0.08, 2.20, makeSurfaceMat('paver_granite_grid', 1.45, 2.20), 5.65, -0.30, 4.45, false);

  const camperStatic = new THREE.Group();
  const camperDynamic = new THREE.Group();
  camperRoot.add(camperDynamic);

  const rx = (lx) => lx - CAMPER.width / 2;   // -1.35 .. +1.35
  const rz = (lz) => lz - CAMPER.length / 2;  // -3.75 .. +3.75
  const y1 = CAMPER.floor1WorldY;             // +0.04
  const y2 = CAMPER.loft2WorldY;              // +2.08
  const yGround = CAMPER.groundY;             // -0.26

  const localCollidersByLevel = { 1: [], 2: [] };
  const addLocalCollider = (level, minX, minZ, maxX, maxZ) => {
    localCollidersByLevel[level].push({ minX, minZ, maxX, maxZ });
  };

  function addCBox(parent, w, h, d, material, lx, y, lz, castShadow = true, radius = 0) {
    const geometry = radius ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geometry, material);
    m.position.set(rx(lx), y, rz(lz));
    m.castShadow = castShadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function addCWallBox(w, h, d, lx, y, lz, frontTex, backTex, axis) {
    const faceA = makeSurfaceMat(frontTex, axis === 'h' ? w : d, h);
    const faceB = makeSurfaceMat(backTex, axis === 'h' ? w : d, h);
    const cap = mat.wallCutCap;
    const mats = axis === 'h'
      ? [cap, cap, cap, cap, faceB, faceA]
      : [faceB, faceA, cap, cap, cap, cap];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    m.position.set(rx(lx), y, rz(lz));
    m.castShadow = true;
    m.receiveShadow = true;
    camperStatic.add(m);
    return m;
  }

  function addCWindowFrame(op, wall, baseY) {
    const isH = wall.axis === 'h';
    const thick = isH ? wall.z2 - wall.z1 : wall.x2 - wall.x1;
    const midOrtho = isH ? (wall.z1 + wall.z2) / 2 : (wall.x1 + wall.x2) / 2;
    const opMid = op.pos + op.width / 2;
    const cy = baseY + (op.sill || 0) + op.height / 2;
    const frameW = 0.032;
    const glassMat = op.type === 'window_frosted' ? mat.glassFrosted : mat.glassClear;
    if (isH) {
      addCBox(camperStatic, op.width, frameW, thick + 0.014, mat.darkIron, opMid, baseY + op.sill + frameW / 2, midOrtho, false);
      addCBox(camperStatic, op.width, frameW, thick + 0.014, mat.darkIron, opMid, baseY + op.sill + op.height - frameW / 2, midOrtho, false);
      addCBox(camperStatic, frameW, Math.max(0.02, op.height - frameW * 2), thick + 0.014, mat.darkIron, op.pos + frameW / 2, cy, midOrtho, false);
      addCBox(camperStatic, frameW, Math.max(0.02, op.height - frameW * 2), thick + 0.014, mat.darkIron, op.pos + op.width - frameW / 2, cy, midOrtho, false);
      addCBox(camperStatic, op.width - frameW * 2, op.height - frameW * 2, 0.014, glassMat, opMid, cy, midOrtho, false);
    } else {
      addCBox(camperStatic, thick + 0.014, frameW, op.width, mat.darkIron, midOrtho, baseY + op.sill + frameW / 2, opMid, false);
      addCBox(camperStatic, thick + 0.014, frameW, op.width, mat.darkIron, midOrtho, baseY + op.sill + op.height - frameW / 2, opMid, false);
      addCBox(camperStatic, thick + 0.014, Math.max(0.02, op.height - frameW * 2), frameW, mat.darkIron, midOrtho, cy, op.pos + frameW / 2, false);
      addCBox(camperStatic, thick + 0.014, Math.max(0.02, op.height - frameW * 2), frameW, mat.darkIron, midOrtho, cy, op.pos + op.width - frameW / 2, false);
      addCBox(camperStatic, 0.014, op.height - frameW * 2, op.width - frameW * 2, glassMat, midOrtho, cy, opMid, false);
    }
  }

  function addCamperDoor(level, op, wall, baseY) {
    const isH = wall.axis === 'h';
    const thick = isH ? wall.z2 - wall.z1 : wall.x2 - wall.x1;
    const midOrtho = isH ? (wall.z1 + wall.z2) / 2 : (wall.x1 + wall.x2) / 2;
    const sillY = baseY + (op.sill || 0);
    const doorH = op.height;
    const doorW = op.width;
    const leafT = 0.032;

    // Trim frame (jambs stop cleanly below header — zero corner Z-fighting!)
    const jambH = Math.max(0.04, doorH - 0.03);
    if (isH) {
      addCBox(camperStatic, 0.03, jambH, thick + 0.012, mat.darkIron, op.pos + 0.015, sillY + jambH / 2, midOrtho, false);
      addCBox(camperStatic, 0.03, jambH, thick + 0.012, mat.darkIron, op.pos + doorW - 0.015, sillY + jambH / 2, midOrtho, false);
      addCBox(camperStatic, doorW, 0.03, thick + 0.012, mat.darkIron, op.pos + doorW / 2, sillY + doorH - 0.015, midOrtho, false);
    } else {
      addCBox(camperStatic, thick + 0.012, jambH, 0.03, mat.darkIron, midOrtho, sillY + jambH / 2, op.pos + 0.015, false);
      addCBox(camperStatic, thick + 0.012, jambH, 0.03, mat.darkIron, midOrtho, sillY + jambH / 2, op.pos + doorW - 0.015, false);
      addCBox(camperStatic, thick + 0.012, 0.03, doorW, mat.darkIron, midOrtho, sillY + doorH - 0.015, op.pos + doorW / 2, false);
    }

    const leafMat = makeFrontMat(op.tex || 'door_oak', { roughness: 0.45 });
    const pivot = new THREE.Group();
    let leafMesh;

    if (op.type === 'door_swing') {
      const hingeAtStart = op.hinge !== 'right';
      const hx = isH ? (hingeAtStart ? op.pos : op.pos + doorW) : midOrtho;
      const hz = isH ? midOrtho : (hingeAtStart ? op.pos : op.pos + doorW);
      pivot.position.set(rx(hx), sillY, rz(hz));

      const geo = isH ? new THREE.BoxGeometry(doorW - 0.02, doorH - 0.02, leafT) : new THREE.BoxGeometry(leafT, doorH - 0.02, doorW - 0.02);
      leafMesh = new THREE.Mesh(geo, leafMat);
      const off = (hingeAtStart ? 1 : -1) * (doorW / 2);
      leafMesh.position.set(isH ? off : 0, doorH / 2, isH ? 0 : off);
      leafMesh.castShadow = true;
      leafMesh.userData.doorId = op.id;
      pivot.add(leafMesh);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.055), mat.chrome);
      handle.position.set(isH ? (hingeAtStart ? doorW - 0.09 : -doorW + 0.09) : 0, 0.96, isH ? 0 : (hingeAtStart ? doorW - 0.09 : -doorW + 0.09));
      pivot.add(handle);
      camperDynamic.add(pivot);

      const dir = op.swingDir || 1;
      const openAngle = isH
        ? (hingeAtStart ? -dir * Math.PI * 0.50 : dir * Math.PI * 0.50)
        : (hingeAtStart ? dir * Math.PI * 0.50 : -dir * Math.PI * 0.50);

      interactiveDoors.push({
        id: op.id,
        floor: level,
        building: 'camper',
        isCamper: true,
        label: op.label,
        kind: 'swing',
        pivot,
        mesh: leafMesh,
        openAngle,
        progress: 0,
        isOpen: false,
        collider: isH
          ? { minX: op.pos, minZ: wall.z1 - 0.03, maxX: op.pos + doorW, maxZ: wall.z2 + 0.03 }
          : { minX: wall.x1 - 0.03, minZ: op.pos, maxX: wall.x2 + 0.03, maxZ: op.pos + doorW },
      });
    } else {
      const cx = isH ? op.pos + doorW / 2 : midOrtho;
      const cz = isH ? midOrtho : op.pos + doorW / 2;
      pivot.position.set(rx(cx), sillY + doorH / 2, rz(cz));
      const geo = isH ? new THREE.BoxGeometry(doorW - 0.015, doorH - 0.02, leafT) : new THREE.BoxGeometry(leafT, doorH - 0.02, doorW - 0.015);
      leafMesh = new THREE.Mesh(geo, leafMat);
      leafMesh.castShadow = false;
      leafMesh.userData.doorId = op.id;
      pivot.add(leafMesh);
      camperDynamic.add(pivot);

      interactiveDoors.push({
        id: op.id,
        floor: level,
        building: 'camper',
        isCamper: true,
        label: op.label,
        kind: 'pocket',
        axis: isH ? 'x' : 'z',
        pivot,
        mesh: leafMesh,
        closedPos: pivot.position.clone(),
        slideDelta: (op.slideDir || 1) * (doorW - 0.05),
        progress: 0,
        isOpen: false,
        collider: isH
          ? { minX: op.pos, minZ: wall.z1 - 0.02, maxX: op.pos + doorW, maxZ: wall.z2 + 0.02 }
          : { minX: wall.x1 - 0.02, minZ: op.pos, maxX: wall.x2 + 0.02, maxZ: op.pos + doorW },
      });
    }
  }

  // =========================================================================
  // 1. EXPEDITION CHASSIS, 6-WHEEL ROTATING TIRES, BUMPERS & ROOF SOLAR RACK
  // =========================================================================
  const armorDarkMat = new THREE.MeshStandardMaterial({ color: 0x2a312c, roughness: 0.56, metalness: 0.34 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.92, metalness: 0.04 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x5c646d, roughness: 0.34, metalness: 0.72 });
  const solarMat = new THREE.MeshStandardMaterial({ color: 0x15253a, roughness: 0.22, metalness: 0.65 });
  const amberMat = new THREE.MeshStandardMaterial({ color: 0xffb84d, emissive: new THREE.Color(0xff9422), emissiveIntensity: 2.2, roughness: 0.25 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xd92b2b, emissive: new THREE.Color(0xc41818), emissiveIntensity: 1.8, roughness: 0.28 });
  const headLensMat = new THREE.MeshStandardMaterial({ color: 0xf4f9ff, emissive: new THREE.Color(0xdbeeff), emissiveIntensity: 0.38, roughness: 0.15 });

  // Heavy steel chassis frame rails + underbody water/fuel tanks (strictly below 1F finished floor!)
  addCBox(camperStatic, 2.46, 0.16, 7.30, armorDarkMat, 1.35, y1 - 0.10, 3.75, true);
  // Lower rock-slider armored skirt bands strictly outside exterior wall skins (0 wall intersection!)
  addCBox(camperStatic, 0.06, 0.22, 2.40, armorDarkMat, -0.036, y1 + 0.01, 3.35, true);
  addCBox(camperStatic, 0.06, 0.22, 2.40, armorDarkMat, 2.736, y1 + 0.01, 3.35, true);

  // Heavy Steel Expedition Front Bull-Bar Bumper & Rear Spare Tire Carrier (clean 6mm standoff!)
  addCBox(camperStatic, 2.74, 0.34, 0.16, armorDarkMat, 1.35, y1 + 0.16, -0.088, true, 0.056);
  addCBox(camperStatic, 2.24, 0.06, 0.06, mat.darkIron, 1.35, y1 + 0.62, -0.15, false);
  addCBox(camperStatic, 0.06, 0.38, 0.06, mat.darkIron, 0.55, y1 + 0.40, -0.15, false);
  addCBox(camperStatic, 0.06, 0.38, 0.06, mat.darkIron, 2.15, y1 + 0.40, -0.15, false);
  addCBox(camperStatic, 2.74, 0.28, 0.14, armorDarkMat, 1.35, y1 + 0.12, 7.578, true, 0.046);

  // Exterior Headlights (front), Brake Taillights (rear), Roof Amber Expedition Marker Bar (clean 6mm standoff!)
  [0.34, 2.36].forEach((hx) => {
    addCBox(camperStatic, 0.37, 0.21, 0.064, armorDarkMat, hx, y1 + 0.476, -0.036, false, 0.027);
    for (const dx of [-0.075, 0.075]) {
      addCBox(camperStatic, 0.126, 0.082, 0.038, headLensMat, hx + dx, y1 + 0.46, -0.074, false, 0.019);
    }
    addCBox(camperStatic, 0.29, 0.018, 0.012, amberMat, hx, y1 + 0.538, -0.071, false);
    addCBox(camperStatic, 0.32, 0.14, 0.04, tailMat, hx, y1 + 0.48, 7.528, false);
    addCBox(camperStatic, 0.12, 0.08, 0.04, amberMat, hx, y2 + 0.96, -0.028, false);
  });
  addCBox(camperStatic, 0.95, 0.07, 0.07, headLensMat, 1.35, y2 + 1.02, -0.042, false); // Roof LED light bar

  // Inset radiator and louvres behind the existing front guard.
  addCBox(camperStatic, 1.45, 0.43, 0.045, tireMat, 1.35, y1 + 0.56, -0.026, false, 0.022);
  for (let i = 0; i < 6; i++) {
    addCBox(camperStatic, 1.36, 0.026, 0.03, rimMat, 1.35, y1 + 0.39 + i * 0.065, -0.055, false);
  }
  addCBox(camperStatic, 2.56, 0.075, 0.19, armorDarkMat, 1.35, y1 + 1.968, -0.072, true, 0.031);

  // Keep the sill trim clear of the entrance and the lowest windows.
  for (const side of [-1, 1]) {
    const x = 1.35 + side * 1.362;
    const sections = side < 0 ? [[0.06, 2.18], [2.80, 7.44]] : [[0.06, 7.44]];
    for (const [start, end] of sections) {
      addCBox(camperStatic, 0.016, 0.096, end - start, solarMat, x, y1 + 0.746, (start + end) / 2, false);
      addCBox(camperStatic, 0.018, 0.021, end - start, rimMat, x, y1 + 0.826, (start + end) / 2, false);
    }
    // Vented equipment hatch between the axles.
    addCBox(camperStatic, 0.03, 0.41, 1.26, armorDarkMat, x, y1 + 0.37, 3.65, false, 0.014);
    for (let i = 0; i < 5; i++) {
      addCBox(camperStatic, 0.022, 0.024, 0.56, rimMat, x + side * 0.017, y1 + 0.26 + i * 0.054, 3.47, false);
    }
    addCBox(camperStatic, 0.024, 0.047, 0.16, rimMat, x + side * 0.018, y1 + 0.42, 4.04, false);
  }

  // Side Mirrors (Left & Right at front cab)
  [-0.18, 2.88].forEach((mx) => {
    addCBox(camperStatic, 0.06, 0.28, 0.12, armorDarkMat, mx, y1 + 1.38, 0.35, false, 0.028);
    addCBox(camperStatic, 0.20, 0.03, 0.03, mat.darkIron, mx > 1 ? 2.81 : -0.11, y1 + 1.38, 0.35, false);
  });

  // Fold-Down Galvanized Steel Entry Steps outside DC-1 (West side vx=-0.34..0.00, vz=2.20..2.78)
  const grateMat = makeSurfaceMat('metal_grate', 0.6, 0.35);
  addCBox(camperStatic, 0.32, 0.035, 0.58, grateMat, -0.17, y1 - 0.14, 2.49, false);
  addCBox(camperStatic, 0.18, 0.035, 0.58, grateMat, -0.10, y1 - 0.03, 2.49, false);

  // Matte-Black Armored Wheel-Well Arches & Fender Flares (strictly exterior of wall skins — 0 Z-fighting!)
  const archBackMat = new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.95, metalness: 0.05 });
  const buildFenderArch = (lxSide, zCenter, spanZ) => {
    const sign = lxSide < 1 ? -1 : 1;
    const wallX = lxSide < 1 ? -0.026 : 2.726;
    const flareX = lxSide < 1 ? -0.095 : 2.795;
    addCBox(camperStatic, 0.036, 0.62, spanZ, archBackMat, wallX, y1 + 0.27, zCenter, false);
    addCBox(camperStatic, 0.18, 0.065, spanZ + 0.14, armorDarkMat, flareX, y1 + 0.60, zCenter, true, 0.03);
    addCBox(camperStatic, 0.17, 0.53, 0.06, armorDarkMat, flareX, y1 + 0.29, zCenter - spanZ / 2 - 0.04, false);
    addCBox(camperStatic, 0.17, 0.53, 0.06, armorDarkMat, flareX, y1 + 0.29, zCenter + spanZ / 2 + 0.04, false);
    addCBox(camperStatic, 0.03, 0.04, 0.10, amberMat, flareX + sign * 0.102, y1 + 0.60, zCenter, false);
  };
  [0, 2.70].forEach((side) => {
    buildFenderArch(side, CAMPER.axlesZ[0], 1.00);
    buildFenderArch(side, (CAMPER.axlesZ[1] + CAMPER.axlesZ[2]) / 2, 2.02);
  });

  // 6 Rotating Off-Road Expedition Tires (staggered lug width — zero cross-bar Z-fighting!)
  const wheelMeshes = [];
  const frontSteerPivots = [];
  const tireW = 0.24;
  applyFleetFinish(scene, armorDarkMat, rimMat, solarMat);
  const makeWheel = createWheelSet(CAMPER.wheelRadius, tireW, tireMat, rimMat, 6);

  CAMPER.axlesZ.forEach((az, axleIdx) => {
    [-0.105, 2.805].forEach((wx) => {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(rx(wx), yGround + CAMPER.wheelRadius, rz(az));
      const spinGroup = new THREE.Group();
      spinGroup.add(makeWheel(wx < 0 ? -1 : 1));
      steerPivot.add(spinGroup);
      camperDynamic.add(steerPivot);
      wheelMeshes.push(spinGroup);
      if (axleIdx === 0) frontSteerPivots.push(steerPivot);
    });
  });

  // Mounted Rear Spare Expedition Wheel on back bumper (dedicated cloned geometry for static batching)
  const spareTire = makeWheel(1);
  spareTire.rotation.y = 0;
  spareTire.position.set(rx(0.68), y1 + 0.85, rz(7.64));
  camperStatic.add(spareTire);

  // =========================================================================
  // 2. FLOORS, 2F LOFT DECKS, SOARING CH 3.02m SKYLIGHT ROOF & SOLAR PANELS
  // =========================================================================
  // 1F Room-Specific Finished Floor Panels (cleanly inset 5mm inside walls — ZERO floor/wall Z-fighting!)
  for (const r of CAMPER_1F.rooms) {
    const fMat = makeSurfaceMat(r.floorTex, r.w, r.d);
    const hF = r.fl === 'C1FL-20' ? 0.008 : 0.014;
    const yOff = r.fl === 'C1FL-20' ? 0.005 : 0.010;
    addCBox(camperStatic, Math.max(0.05, r.w - 0.010), hF, Math.max(0.05, r.d - 0.010), fMat, r.x + r.w / 2, y1 + yOff, r.z + r.d / 2, false);
  }
  // 2F Loft Structural Honeycomb Decks (cleanly inset 6mm from walls & separated at joints!)
  const deckMat = makeSurfaceMat('wood_walnut_floor', 2.5, 2.2);
  addCBox(camperStatic, 2.54, 0.056, 2.08, deckMat, 1.35, y2 - 0.032, 1.12, true);
  addCBox(camperStatic, 0.98, 0.056, 3.06, deckMat, 0.57, y2 - 0.032, 3.71, true);
  addCBox(camperStatic, 2.54, 0.056, 1.27, deckMat, 1.35, y2 - 0.032, 5.895, true);
  addCBox(camperStatic, 0.98, 0.056, 0.40, deckMat, 0.57, y2 - 0.032, 6.75, true);
  addCBox(camperStatic, 0.98, 0.056, 0.40, deckMat, 2.13, y2 - 0.032, 6.75, true);
  addCBox(camperStatic, 2.54, 0.056, 0.45, deckMat, 1.35, y2 - 0.032, 7.195, true);

  // 2F Loft Finish Carpets / Tatami (cleanly seated 5mm above deck top y2)
  addCBox(camperStatic, 2.50, 0.012, 2.04, makeSurfaceMat('carpet_beige', 2.50, 2.04), 1.35, y2 + 0.011, 1.12, false);
  addCBox(camperStatic, 2.50, 0.012, 1.22, makeSurfaceMat('tatami_ryukyu', 2.50, 1.22), 1.35, y2 + 0.011, 5.895, false);

  // Full-Length Insulated Aluminum Roof Shell (Y = +3.06 .. +3.14 -> cleanly separated panels!)
  const roofExtMat = makeSurfaceMat('slate_charcoal', 2.7, 7.5);
  const roofIntMat = makeSurfaceMat('plywood_attic', 2.6, 7.4);
  const yRoof = y2 + CAMPER.loftClearH; // +3.06m (Roof top at +3.14m!)
  addCBox(camperStatic, 2.74, 0.076, 0.89, roofExtMat, 1.35, yRoof + 0.044, 0.45, true);
  addCBox(camperStatic, 2.74, 0.076, 0.99, roofExtMat, 1.35, yRoof + 0.044, 2.30, true);
  addCBox(camperStatic, 2.74, 0.076, 2.74, roofExtMat, 1.35, yRoof + 0.044, 6.125, true);
  [0.36, 2.34].forEach((sx) => {
    addCBox(camperStatic, 0.72, 0.076, 0.89, roofExtMat, sx, yRoof + 0.044, 1.35, true);
    addCBox(camperStatic, 0.72, 0.076, 1.94, roofExtMat, sx, yRoof + 0.044, 3.775, true);
  });
  addCBox(camperStatic, 1.24, 0.024, 0.88, mat.glassClear, 1.35, yRoof + 0.052, 1.35, false);
  addCBox(camperStatic, 1.24, 0.024, 1.93, mat.glassClear, 1.35, yRoof + 0.052, 3.775, false);
  addCBox(camperStatic, 2.54, 0.014, 2.66, roofIntMat, 1.35, yRoof - 0.012, 6.08, false);
  for (let ribZ = 2.40; ribZ <= 5.00; ribZ += 0.52) {
    addCBox(camperStatic, 2.54, 0.046, 0.055, mat.walnut, 1.35, yRoof - 0.032, ribZ, false);
  }
  addCBox(camperStatic, 1.85, 0.035, 1.95, solarMat, 1.35, yRoof + 0.106, 6.05, false);
  [0.10, 2.60].forEach((rxBar) => {
    addCBox(camperStatic, 0.04, 0.08, 7.20, mat.darkIron, rxBar, yRoof + 0.128, 3.75, false);
  });

  // =========================================================================
  // 3. BUILD ALL 1F WALLS (14 ROOMS + 560mm CORRIDOR) & 2F LOFT WALLS/RAILINGS
  // =========================================================================
  function buildCamperWalls(floorDef, level) {
    const baseY = floorDef.baseY;
    for (const wall of floorDef.walls) {
      if (wall.kind === 'railing') {
        const isH = wall.axis === 'h';
        const len = isH ? wall.x2 - wall.x1 : wall.z2 - wall.z1;
        const cx = (wall.x1 + wall.x2) / 2;
        const cz = (wall.z1 + wall.z2) / 2;
        const railH = 0.54;
        if (isH) {
          addCBox(camperStatic, len, 0.035, 0.035, mat.darkIron, cx, baseY + railH, cz, false);
          addCBox(camperStatic, len, 0.03, 0.04, mat.oak, cx, baseY + railH + 0.033, cz, false);
          addCBox(camperStatic, len, railH - 0.06, 0.015, mat.glassClear, cx, baseY + railH / 2, cz, false);
        } else {
          addCBox(camperStatic, 0.035, 0.035, len, mat.darkIron, cx, baseY + railH, cz, false);
          addCBox(camperStatic, 0.04, 0.03, len, mat.oak, cx, baseY + railH + 0.033, cz, false);
          addCBox(camperStatic, 0.015, railH - 0.06, len, mat.glassClear, cx, baseY + railH / 2, cz, false);
        }
        addLocalCollider(level, wall.x1 - 0.02, wall.z1 - 0.02, wall.x2 + 0.02, wall.z2 + 0.02);
        continue;
      }

      const isH = wall.axis === 'h';
      const wallH = wall.wallH || (level === 1 && wall.kind === 'ext' ? CAMPER.loft2LocalY : floorDef.ceilingH);
      const start = isH ? wall.x1 : wall.z1;
      const end = isH ? wall.x2 : wall.z2;
      const thick = isH ? wall.z2 - wall.z1 : wall.x2 - wall.x1;
      const centerOrtho = isH ? (wall.z1 + wall.z2) / 2 : (wall.x1 + wall.x2) / 2;
      const isFarExt = wall.kind === 'ext' && (isH ? wall.z1 > 3.0 : wall.x1 > 1.35);
      const frontTex = isFarExt ? wall.intTex : (wall.extTex || wall.texA);
      const backTex = isFarExt ? wall.extTex : (wall.intTex || wall.texB);
      const ops = [...(wall.openings || [])].sort((a, b) => a.pos - b.pos);

      let cursor = start;
      for (const op of ops) {
        if (op.pos > cursor + 0.004) {
          const seg = op.pos - cursor;
          const mid = cursor + seg / 2;
          if (isH) {
            addCWallBox(seg, wallH, thick, mid, baseY + wallH / 2, centerOrtho, frontTex, backTex, 'h');
            addLocalCollider(level, cursor, wall.z1, op.pos, wall.z2);
          } else {
            addCWallBox(thick, wallH, seg, centerOrtho, baseY + wallH / 2, mid, frontTex, backTex, 'v');
            addLocalCollider(level, wall.x1, cursor, wall.x2, op.pos);
          }
        }
        const opMid = op.pos + op.width / 2;
        const rawSill = op.sill || 0;
        const opSill = Math.max(0, rawSill);
        const opTop = rawSill + op.height;
        if (opSill > 0.02) {
          if (isH) {
            addCWallBox(op.width, opSill, thick, opMid, baseY + opSill / 2, centerOrtho, frontTex, backTex, 'h');
            addLocalCollider(level, op.pos, wall.z1, op.pos + op.width, wall.z2);
          } else {
            addCWallBox(thick, opSill, op.width, centerOrtho, baseY + opSill / 2, opMid, frontTex, backTex, 'v');
            addLocalCollider(level, wall.x1, op.pos, wall.x2, op.pos + op.width);
          }
        } else if (!op.type.startsWith('door')) {
          if (isH) addLocalCollider(level, op.pos, wall.z1, op.pos + op.width, wall.z2);
          else addLocalCollider(level, wall.x1, op.pos, wall.x2, op.pos + op.width);
        }
        if (opTop < wallH - 0.01) {
          const headH = wallH - opTop;
          if (isH) addCWallBox(op.width, headH, thick, opMid, baseY + opTop + headH / 2, centerOrtho, frontTex, backTex, 'h');
          else addCWallBox(thick, headH, op.width, centerOrtho, baseY + opTop + headH / 2, opMid, frontTex, backTex, 'v');
        }
        if (op.type.startsWith('door')) addCamperDoor(level, op, wall, baseY);
        else addCWindowFrame(op, wall, baseY);
        cursor = op.pos + op.width;
      }
      if (end > cursor + 0.004) {
        const seg = end - cursor;
        const mid = cursor + seg / 2;
        if (isH) {
          addCWallBox(seg, wallH, thick, mid, baseY + wallH / 2, centerOrtho, frontTex, backTex, 'h');
          addLocalCollider(level, cursor, wall.z1, end, wall.z2);
        } else {
          addCWallBox(thick, wallH, seg, centerOrtho, baseY + wallH / 2, mid, frontTex, backTex, 'v');
          addLocalCollider(level, wall.x1, cursor, wall.x2, end);
        }
      }
    }
  }

  buildCamperWalls(CAMPER_1F, 1);
  buildCamperWalls(CAMPER_2F, 2);

  // Exterior Armored Upper Fascia Band (6mm outward standoff — zero exterior wall Z-fighting!)
  addCBox(camperStatic, 2.78, 0.08, 0.036, armorDarkMat, 1.35, y2 - 0.02, -0.026, false);
  addCBox(camperStatic, 2.78, 0.08, 0.036, armorDarkMat, 1.35, y2 - 0.02, 7.526, false);
  addCBox(camperStatic, 0.036, 0.08, 7.47, armorDarkMat, -0.026, y2 - 0.02, 3.75, false);
  addCBox(camperStatic, 0.036, 0.08, 7.47, armorDarkMat, 2.726, y2 - 0.02, 3.75, false);

  // =========================================================================
  // 4. REAR LOFT SHIP'S LADDER / STAIR (STC1: 1F Y=0.04 -> 2F Y=2.08)
  // =========================================================================
  const st = CAMPER.stairLocal; // vx=1.12..1.58, vz=6.66 -> 6.96
  const stRise = (y2 - y1) / st.treads;
  const stRun = (st.topZ - st.bottomZ) / st.treads;
  const stW = st.maxX - st.minX - 0.04;
  const stCX = (st.minX + st.maxX) / 2;
  for (let i = 0; i < st.treads; i++) {
    const ty = y1 + (i + 0.5) * stRise;
    const tz = st.bottomZ + (i + 0.5) * stRun;
    addCBox(camperStatic, stW, 0.032, 0.14, mat.oak, stCX, ty, tz, false);
  }
  const stSlopeLen = Math.hypot(st.topZ - st.bottomZ, y2 - y1);
  const stAngle = Math.atan2(y2 - y1, st.topZ - st.bottomZ);
  [st.minX + 0.025, st.maxX - 0.025].forEach((sx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.08, stSlopeLen), mat.darkIron);
    rail.position.set(rx(sx), (y1 + y2) / 2, rz((st.bottomZ + st.topZ) / 2));
    rail.rotation.x = -stAngle;
    camperStatic.add(rail);
  });

  // =========================================================================
  // 5. DETAILED 14-ROOM 1F + 2-LOFT 2F INTERIOR FURNISHINGS & INTERACTIVE CAB
  // =========================================================================
  const dashMat = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.62, metalness: 0.25 });
  const screenGlowMat = new THREE.MeshStandardMaterial({ color: 0x0d2638, emissive: new THREE.Color(0x134d70), emissiveIntensity: 0.72, roughness: 0.18 });
  const greenLedMat = new THREE.MeshStandardMaterial({ color: 0x269e5c, emissive: new THREE.Color(0x187d45), emissiveIntensity: 0.95, roughness: 0.25 });
  const redAlertMat = new THREE.MeshStandardMaterial({ color: 0xd94426, emissive: new THREE.Color(0xc22b0e), emissiveIntensity: 1.35, roughness: 0.25 });
  const denimMat = makeSurfaceMat('fabric_denim', 0.6, 0.6);
  const crateMat = makeSurfaceMat('crate_wood', 0.45, 0.45);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.48, metalness: 0.62 });

  // --- C01: Cockpit (運転室) + Interactive Steering Wheel! ---
  addCBox(camperStatic, 2.48, 0.84, 0.36, dashMat, 1.35, y1 + 0.43, 0.26, true);
  addCBox(camperStatic, 0.56, 0.12, 0.04, screenGlowMat, 0.72, y1 + 0.92, 0.37, false); // Low-profile cluster
  addCBox(camperStatic, 0.42, 0.18, 0.04, screenGlowMat, 1.35, y1 + 0.93, 0.35, false); // Center GPS nav display
  addLocalCollider(1, 0.07, 0.07, 2.63, 0.46);
  // Captain's Driver Seat (left) & Co-Pilot Seat (right)
  [0.72, 1.98].forEach((sx) => {
    addCBox(camperStatic, 0.52, 0.42, 0.46, denimMat, sx, y1 + 0.22, 0.80, true);
    addCBox(camperStatic, 0.50, 0.56, 0.10, denimMat, sx, y1 + 0.68, 1.01, true);
  });
  // Interactive Steering Wheel Pivot (rotates visually when steering + [E] enters Driving Mode!)
  const steerWheelGroup = new THREE.Group();
  steerWheelGroup.position.set(rx(0.72), y1 + 0.94, rz(0.51));
  steerWheelGroup.rotation.x = 0.48;
  const wheelTorus = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 18), dashMat);
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10), mat.chrome);
  wheelHub.rotation.x = Math.PI / 2;
  const wheelSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.028, 0.024), mat.darkIron);
  const driveHitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.52, 0.48),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false }),
  );
  driveHitMesh.userData.propId = 'camper_drive';
  steerWheelGroup.add(wheelTorus, wheelHub, wheelSpoke, driveHitMesh);
  camperDynamic.add(steerWheelGroup);

  // --- C02: Seating Lounge (座席室) ---
  addCBox(camperStatic, 0.42, 0.42, 0.80, denimMat, 0.30, y1 + 0.22, 1.69, true);
  addCBox(camperStatic, 0.10, 0.54, 0.80, denimMat, 0.13, y1 + 0.63, 1.69, false);
  addCBox(camperStatic, 0.32, 0.035, 0.56, mat.oak, 0.66, y1 + 0.66, 1.69, false);
  addLocalCollider(1, 0.08, 1.28, 0.52, 2.10);

  // --- C03: Galley Kitchen (キッチン) ---
  addCBox(camperStatic, 0.40, 0.82, 0.76, mat.oak, 0.28, y1 + 0.42, 3.25, true);
  addCBox(camperStatic, 0.34, 0.024, 0.32, mat.stainless, 0.28, y1 + 0.844, 3.06, false); // Sink
  addCBox(camperStatic, 0.30, 0.024, 0.28, dashMat, 0.28, y1 + 0.844, 3.44, false); // 2-burner IH
  addCBox(camperStatic, 0.30, 0.42, 0.76, mat.oakLight, 0.23, y1 + 1.68, 3.25, false); // Overhead cabinet
  addLocalCollider(1, 0.08, 2.86, 0.49, 3.64);

  // --- C04: Deep Soaking Bath (お風呂) ---
  addCBox(camperStatic, 0.48, 0.52, 0.76, mat.ceramic, 0.32, y1 + 0.27, 4.09, true);
  addCBox(camperStatic, 0.38, 0.024, 0.66, mat.water, 0.32, y1 + 0.544, 4.09, false); // Warm bath water!
  addCBox(camperStatic, 0.08, 0.08, 0.08, mat.chrome, 0.14, y1 + 0.68, 4.09, false);
  addLocalCollider(1, 0.08, 3.70, 0.56, 4.48);

  // --- C05: Independent Rain Shower (シャワー) ---
  addCBox(camperStatic, 0.24, 0.02, 0.24, mat.chrome, 0.38, y1 + 1.88, 4.89, false); // Overhead rain head
  addCBox(camperStatic, 0.04, 1.86, 0.04, mat.chrome, 0.12, y1 + 0.94, 4.89, false); // Shower riser pipe
  addCBox(camperStatic, 0.28, 0.008, 0.28, grateMat, 0.42, y1 + 0.011, 4.89, false); // Raised drain grate (above tile!)

  // --- C06: Marine RV Toilet (トイレ) ---
  addCBox(camperStatic, 0.38, 0.40, 0.46, mat.ceramic, 0.30, y1 + 0.21, 5.66, true);
  addCBox(camperStatic, 0.16, 0.72, 0.34, mat.ceramic, 0.16, y1 + 0.37, 5.66, false);
  addCBox(camperStatic, 0.22, 0.10, 0.30, mat.ceramic, 0.20, y1 + 0.82, 5.92, false); // Mini sink
  addLocalCollider(1, 0.08, 5.42, 0.50, 5.90);

  // --- C10: Armored Panic Shelter (シェルター室) ---
  const armorPlateMat = makeSurfaceMat('concrete_pcon', 1.2, 1.9, { color: 0x828c96, roughness: 0.62, metalness: 0.45 });
  addCBox(camperStatic, 0.025, 1.94, 1.30, armorPlateMat, 0.088, y1 + 0.99, 6.75, false);
  addCBox(camperStatic, 0.92, 1.94, 0.025, armorPlateMat, 0.565, y1 + 0.99, 7.41, false);
  addCBox(camperStatic, 0.42, 0.44, 0.72, steelMat, 0.31, y1 + 0.23, 7.02, true);
  addCBox(camperStatic, 0.32, 0.52, 0.42, crateMat, 0.29, y1 + 0.71, 7.15, false);
  addCBox(camperStatic, 0.24, 0.32, 0.16, mat.darkIron, 0.58, y1 + 1.56, 7.31, false);
  addCBox(camperStatic, 0.12, 0.08, 0.08, redAlertMat, 0.58, y1 + 1.86, 7.35, false);
  addLocalCollider(1, 0.08, 6.66, 0.54, 7.40);

  // --- C11: Comms & Satellite Ops (その他① 通信・ナビ制御室) ---
  addCBox(camperStatic, 0.38, 0.74, 0.74, dashMat, 2.42, y1 + 0.38, 1.65, true);
  addCBox(camperStatic, 0.04, 0.32, 0.58, screenGlowMat, 2.58, y1 + 1.12, 1.65, false);
  addCBox(camperStatic, 0.24, 0.16, 0.36, steelMat, 2.44, y1 + 0.83, 1.48, false);
  addLocalCollider(1, 2.22, 1.27, 2.62, 2.03);

  // --- C08: Walk-In Closet (クローゼット — mirror flush on North partition inside C08, strictly clear of WC_ED1 at Z=2.05..2.09!) ---
  addCBox(camperStatic, 0.36, 1.72, 0.72, makeFrontMat('folded_clothes'), 2.43, y1 + 0.87, 2.47, true);
  addCBox(camperStatic, 0.46, 1.48, 0.025, mat.mirror, 1.94, y1 + 0.96, 2.115, false);
  addLocalCollider(1, 2.23, 2.10, 2.62, 2.84);

  // --- C09: Gear & Supply Storage (保管室) ---
  addCBox(camperStatic, 0.36, 1.68, 0.74, steelMat, 2.43, y1 + 0.85, 3.29, true);
  addCBox(camperStatic, 0.28, 0.28, 0.32, crateMat, 2.38, y1 + 0.48, 3.12, false);
  addCBox(camperStatic, 0.28, 0.28, 0.32, crateMat, 2.38, y1 + 1.12, 3.45, false);
  addLocalCollider(1, 2.23, 2.90, 2.62, 3.68);

  // --- C12: Laundry & Drying Room (その他② ランドリー乾燥室) ---
  addCBox(camperStatic, 0.42, 0.88, 0.56, mat.whiteMatte, 2.40, y1 + 0.45, 4.11, true);
  addCBox(camperStatic, 0.04, 0.34, 0.34, mat.darkIron, 2.17, y1 + 0.49, 4.11, false);
  addCBox(camperStatic, 0.36, 0.04, 0.70, mat.oak, 2.43, y1 + 0.92, 4.11, false);
  addLocalCollider(1, 2.17, 3.76, 2.62, 4.46);

  // --- C13: Power & Battery Vault (その他③ 発電・蓄電池室) ---
  addCBox(camperStatic, 0.38, 1.38, 0.66, steelMat, 2.42, y1 + 0.70, 4.89, true);
  addCBox(camperStatic, 0.04, 0.14, 0.34, greenLedMat, 2.21, y1 + 1.18, 4.89, false);
  addLocalCollider(1, 2.22, 4.55, 2.62, 5.23);

  // --- C14: Medical & Field Repair (その他④ 応急・工作整備室) ---
  addCBox(camperStatic, 0.38, 0.78, 0.70, mat.oak, 2.42, y1 + 0.40, 5.66, true);
  addCBox(camperStatic, 0.03, 0.56, 0.64, makeSurfaceMat('pegboard_wood', 0.64, 0.56), 2.60, y1 + 1.24, 5.66, false);
  addCBox(camperStatic, 0.24, 0.30, 0.28, mat.whiteMatte, 2.46, y1 + 1.56, 5.44, false);
  // Staggered red medical cross (4mm X offset — zero center Z-fighting!)
  addCBox(camperStatic, 0.022, 0.12, 0.04, redAlertMat, 2.326, y1 + 1.56, 5.44, false);
  addCBox(camperStatic, 0.026, 0.04, 0.12, redAlertMat, 2.324, y1 + 1.56, 5.44, false);
  addLocalCollider(1, 2.22, 5.31, 2.62, 6.02);

  // --- C07: 1F Cabin Bedroom (寝室) ---
  const quiltMat = makeSurfaceMat('fabric_floral_quilt', 0.9, 0.8);
  addCBox(camperStatic, 0.94, 0.36, 0.68, mat.oak, 2.12, y1 + 0.18, 7.06, true); // Built-in cabin bed frame
  addCBox(camperStatic, 0.90, 0.14, 0.64, quiltMat, 2.12, y1 + 0.42, 7.06, false); // Mattress & quilt
  addCBox(camperStatic, 0.24, 0.10, 0.46, mat.whiteMatte, 2.44, y1 + 0.52, 7.06, false); // Pillow
  addLocalCollider(1, 1.64, 6.70, 2.62, 7.42);

  // --- 2F LOFT ROOM 1 (CL01 前方スカイ寝台ロフト) ---
  addCBox(camperStatic, 1.52, 0.14, 1.72, quiltMat, 1.82, y2 + 0.07, 1.04, false); // King sky-bunk mattress (walk/crawl right onto it!)
  addCBox(camperStatic, 0.42, 0.10, 0.26, mat.whiteMatte, 1.52, y2 + 0.18, 0.32, false);
  addCBox(camperStatic, 0.42, 0.10, 0.26, mat.whiteMatte, 2.12, y2 + 0.18, 0.32, false);
  addCBox(camperStatic, 0.38, 0.34, 0.52, crateMat, 0.32, y2 + 0.17, 0.42, false); // Bedside gear crate
  addLocalCollider(2, 0.08, 0.08, 0.54, 0.72);

  // --- 2F LOFT ROOM 2 (CL02 後方展望＆収納ロフト) ---
  // Repositioned so the West corridor to CL00 Skybridge (X=0.07..1.01) is 100% open & East lounge has >=0.47m clearance!
  addCBox(camperStatic, 0.56, 0.24, 0.42, mat.walnut, 2.18, y2 + 0.12, 5.72, true); // Low loft lounge table
  addCBox(camperStatic, 0.44, 0.06, 0.44, makeFrontMat('zabuton_red'), 1.82, y2 + 0.04, 6.18, false);
  addCBox(camperStatic, 0.44, 0.42, 0.46, crateMat, 2.38, y2 + 0.21, 6.62, true); // Expedition cargo bin (East-Rear)
  addCBox(camperStatic, 0.44, 0.38, 0.46, crateMat, 2.38, y2 + 0.19, 7.14, true);
  addLocalCollider(2, 1.88, 5.49, 2.48, 5.95);
  addLocalCollider(2, 2.16, 6.36, 2.62, 7.40);

  // =========================================================================
  // 6. CAMPER LIGHTING (building='camper', <= 5 active lights + Twin Headlights!)
  // =========================================================================
  function addCamperLight(name, level, zone, color, intensity, distance, lx, y, lz) {
    const l = new THREE.PointLight(color, 0, distance, 1.45);
    l.position.set(rx(lx), y, rz(lz));
    l.visible = false;
    l.userData.building = 'camper';
    camperRoot.add(l);
    interiorLights.push({ name, floor: level, zone, light: l, baseInt: intensity });
    return l;
  }

  // 1F Lights (4 balanced lights covering Cockpit, High-Ceiling Atrium, Rear Cabins, and Porch Step!)
  addCamperLight('Camper_1F_Cockpit', 1, 'north', 0xc9e2ff, 1.55, 5.2, 1.35, y1 + 1.82, 0.75);
  addCamperLight('Camper_1F_Atrium',  1, 'mid',   0xffcf94, 2.35, 7.6, 1.35, yRoof - 0.18, 3.60);
  addCamperLight('Camper_1F_Rear',    1, 'south', 0xffbc75, 1.75, 5.8, 1.35, y1 + 1.82, 6.35);
  addCamperLight('Camper_Ext_Step',   1, 'exterior', 0xffbe72, 1.35, 5.2, -0.45, y1 + 1.75, 2.49);
  // 2F Loft Lights (2 warm loft lights + Atrium bleed)
  addCamperLight('Camper_2F_Front',   2, 'north', 0xffc888, 1.85, 5.6, 1.35, y2 + 0.84, 1.15);
  addCamperLight('Camper_2F_Rear',    2, 'south', 0xffb86c, 1.85, 5.6, 1.35, y2 + 0.84, 6.10);

  // Twin High-Beam LED Driving Headlights (mounted to camperRoot, aimed forward along -Z!)
  const headlights = [];
  [0.45, 2.25].forEach((hx) => {
    const spot = new THREE.SpotLight(0xeef6ff, 0.0, 34.0, Math.PI * 0.24, 0.45, 1.25);
    spot.position.set(rx(hx), y1 + 0.56, rz(-0.12));
    const target = new THREE.Object3D();
    target.position.set(rx(hx), yGround - 0.4, rz(-18.0));
    camperRoot.add(spot, target);
    spot.target = target;
    headlights.push(spot);
  });

  // =========================================================================
  // 6b. QUAD VECTORED VTOL/AFTERBURNER JET ENGINES (4基 — CAMPER-75)
  // =========================================================================
  const jetSys = attachVehicleJetEngines(
    camperDynamic,
    [
      { x: rx(-0.26), y: yRoof - 0.24, z: rz(2.35), pylonX: 0.26 },
      { x: rx(2.96),  y: yRoof - 0.24, z: rz(2.35), pylonX: -0.26 },
      { x: rx(-0.26), y: yRoof - 0.24, z: rz(5.90), pylonX: 0.26 },
      { x: rx(2.96),  y: yRoof - 0.24, z: rz(5.90), pylonX: -0.26 },
    ],
    { name: 'CamperJetRig_4x', radius: 0.22, length: 1.32, accentColor: 0x38bdf8, lightRange: 18.0 },
  );

  // =========================================================================
  // 7. INTERNAL UV-BAKED STATIC BATCHING INSIDE MOVABLE CAMPER ROOT
  // =========================================================================
  const { batchedGroup: camperBatched, stats: camperBatchStats } = batchStaticGroups([camperStatic]);
  camperRoot.add(camperBatched);

  // Interactive Driving Seat Controller Prop
  const driveProp = {
    id: 'camper_drive',
    floor: 1,
    building: 'camper',
    mesh: driveHitMesh,
    isOn: false,
    getLabel() {
      return this.isOn ? 'キャンピングカーを停車して降りる' : '運転席に乗る（キャンピングカーを動かす）';
    },
    toggle() {
      // Handled directly by scene3d.js toggleCamperDrive()!
    },
  };
  interactiveProps.push(driveProp);

  return {
    root: camperRoot,
    pose: { cx: CAMPER.initialPose.cx, cz: CAMPER.initialPose.cz, yaw: CAMPER.initialPose.yaw },
    speed: 0,
    steerAngle: 0,
    headlightsOn: false,
    headlights,
    wheelMeshes,
    frontSteerPivots,
    steerWheelGroup,
    driveProp,
    localCollidersByLevel,
    jetCount: jetSys.jetCount,
    jetRig: jetSys.jetRig,
    jetPods: jetSys.jetPods,
    updateJetVisuals: jetSys.updateJetVisuals,
    batchStats: camperBatchStats,
  };
}
