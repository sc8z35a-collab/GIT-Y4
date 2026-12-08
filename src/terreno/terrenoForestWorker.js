/**
 * TERRENO 10.0 — Off-Thread Forest Mid-Canopy Tile Baking Web Worker.
 * Computes 160m × 160m plush multi-crown canopy tiles off the main thread using a compact
 * 512×512 terrain snapshot and returns packed Float32Arrays via zero-copy Transferables.
 */

import { TERRENO_WORLD, SUBTERRANEAN_PORTALS, evalMainRiver } from './terrenoConfig.js';
import { isInsideVillageClearing } from '../villageData.js';
import { ALL_TREE_SPECIES_28, pickPhytosociologicalSpecies } from './terrenoForestSpeciesV4.js';

const MID_TILE_SIZE = 160.0;
const sr = TERRENO_WORLD.southRect;

let W = 0, H = 0, ecoW = 0, ecoH = 0;
let heights = null;
let slopeArr = null;
let soilEcoRGBA = null;
let basinWaterY = null;
let scaleX = 0, scaleZ = 0, ecoScaleX = 0, ecoScaleZ = 0;

function makeTileRng(tx, tz, salt) {
  let h = Math.imul(tx, 374761393) ^ Math.imul(tz, 668265263) ^ Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  let s = (h ^ (h >>> 16)) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296.0;
  };
}

function isInsideCompoundClearing(x, z, extraMargin = 0.0) {
  if (x > -9.2 - extraMargin && x < 23.2 + extraMargin && z > -7.2 - extraMargin && z < 15.8 + extraMargin) return true;
  if (isInsideVillageClearing(x, z, extraMargin)) return true;
  return false;
}

function isInsideSouthRect(wx, wz, pad = 0.0) {
  return wx >= sr.minX - pad && wx <= sr.maxX + pad && wz >= sr.minZ - pad && wz <= sr.maxZ + pad;
}

function isInsideSubPortal(wx, wz, pad = 8.0) {
  for (let i = 0; i < SUBTERRANEAN_PORTALS.length; i++) {
    const p = SUBTERRANEAN_PORTALS[i];
    const r = (p.radius || 18.0) + pad;
    const dx = wx - p.x;
    const dz = wz - p.z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

function sampleHeightAndSlope(wx, wz) {
  let u = (wx - TERRENO_WORLD.minX) * scaleX;
  let v = (wz - TERRENO_WORLD.minZ) * scaleZ;
  if (u < 0) u = 0; else if (u > W - 1.0001) u = W - 1.0001;
  if (v < 0) v = 0; else if (v > H - 1.0001) v = H - 1.0001;
  const x0 = u | 0, z0 = v | 0;
  const fx = u - x0, fz = v - z0;
  const i00 = z0 * W + x0;
  const i01 = i00 + W;
  const omx = 1 - fx, omz = 1 - fz;
  const y = (heights[i00] * omx + heights[i00 + 1] * fx) * omz + (heights[i01] * omx + heights[i01 + 1] * fx) * fz;
  const sl = (slopeArr[i00] * omx + slopeArr[i00 + 1] * fx) * omz + (slopeArr[i01] * omx + slopeArr[i01 + 1] * fx) * fz;
  const wy = basinWaterY[i00];
  return { y, sl, submerged: wy > -1e5 && heights[i00] < wy + 0.65 };
}

function sampleSoilEco(wx, wz) {
  let ix = ((wx - TERRENO_WORLD.minX) * ecoScaleX + 0.5) | 0;
  let iz = ((wz - TERRENO_WORLD.minZ) * ecoScaleZ + 0.5) | 0;
  if (ix < 0) ix = 0; else if (ix >= ecoW) ix = ecoW - 1;
  if (iz < 0) iz = 0; else if (iz >= ecoH) iz = ecoH - 1;
  const o4 = (iz * ecoW + ix) << 2;
  return {
    soilDepth: soilEcoRGBA[o4] * (1 / 255),
    temp: soilEcoRGBA[o4 + 1] * (1 / 255),
    moisture: soilEcoRGBA[o4 + 2] * (1 / 255),
    stand: soilEcoRGBA[o4 + 3] * (1 / 255),
  };
}

function bakeMidTile(mx, mz) {
  const tileX0 = mx * MID_TILE_SIZE;
  const tileZ0 = mz * MID_TILE_SIZE;
  if (
    tileX0 + MID_TILE_SIZE < TERRENO_WORLD.minX || tileX0 > TERRENO_WORLD.maxX ||
    tileZ0 + MID_TILE_SIZE < TERRENO_WORLD.minZ || tileZ0 > TERRENO_WORLD.maxZ
  ) {
    return { count: 0, mat: new Float32Array(0), col: new Float32Array(0), uv: new Float32Array(0), meta: new Float32Array(0) };
  }

  const mat = [];
  const col = [];
  const uv = [];
  const meta = [];
  let count = 0;

  const rng = makeTileRng(mx, mz, 4461);
  for (let k = 0; k < 14; k++) {
    const wx = tileX0 + rng() * MID_TILE_SIZE;
    const wz = tileZ0 + rng() * MID_TILE_SIZE;
    if (wx < TERRENO_WORLD.minX + 16 || wx > TERRENO_WORLD.maxX - 16 || wz < TERRENO_WORLD.minZ + 16 || wz > TERRENO_WORLD.maxZ - 16) continue;
    if (isInsideCompoundClearing(wx, wz, 4.0) || isInsideSouthRect(wx, wz, 6.0) || isInsideSubPortal(wx, wz, 16.0)) continue;

    const eco = sampleSoilEco(wx, wz);
    if (eco.soilDepth < 0.23) continue;

    const rv = evalMainRiver(wz);
    if (Math.abs(wx - rv.x) < rv.halfWidth * 1.45 + 6.0) continue;

    const hs = sampleHeightAndSlope(wx, wz);
    if (hs.submerged || hs.sl > 0.62) continue;

    const elevASL = TERRENO_WORLD.baseElevationASL + hs.y;
    if (elevASL > 2520 || elevASL < -1250) continue;

    const spIdx = pickPhytosociologicalSpecies(wx, wz, elevASL, hs.sl, false, eco, null, rng());
    if (spIdx < 0) continue;
    const spec = ALL_TREE_SPECIES_28[spIdx];

    const alpineShrink = elevASL > 2020 ? Math.max(0.42, 1.0 - (elevASL - 2020) / 560.0) : 1.0;
    const h = (24.0 + rng() * 20.0) * alpineShrink;
    const wS = (38.0 + rng() * 30.0) * alpineShrink;
    const yBase = hs.y - Math.max(3.5, hs.sl * wS * 0.42);
    const yaw = rng() * Math.PI * 2;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);

    // Column-major TRS matrix matching Three.js Object3D.compose(pos, rotY(yaw), scale(wS, h, wS))
    mat.push(
      cy * wS, 0, -sy * wS, 0,
      0, h, 0, 0,
      sy * wS, 0, cy * wS, 0,
      wx, yBase, wz, 1,
    );

    const fc = spec.colorFn(rng());
    col.push(fc[0], fc[1], fc[2]);
    uv.push(spec.uv[0], spec.uv[1], spec.uv[2] - spec.uv[0], spec.uv[3] - spec.uv[1]);
    meta.push(1.0, 0.0, 0.60, 0.0);
    count++;
  }

  return {
    count,
    mat: new Float32Array(mat),
    col: new Float32Array(col),
    uv: new Float32Array(uv),
    meta: new Float32Array(meta),
  };
}

self.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg) return;
  if (msg.type === 'init') {
    W = msg.W;
    H = msg.H;
    ecoW = msg.ecoW;
    ecoH = msg.ecoH;
    heights = msg.heights;
    slopeArr = msg.slopeArr;
    soilEcoRGBA = msg.soilEcoRGBA;
    basinWaterY = msg.basinWaterY;
    scaleX = (W - 1) / TERRENO_WORLD.width;
    scaleZ = (H - 1) / TERRENO_WORLD.depth;
    ecoScaleX = (ecoW - 1) / TERRENO_WORLD.width;
    ecoScaleZ = (ecoH - 1) / TERRENO_WORLD.depth;
    self.postMessage({ type: 'ready' });
    return;
  }
  if (msg.type === 'bakeMidBatch' && heights) {
    const tiles = msg.tiles || [];
    const results = [];
    const transfers = [];
    for (let i = 0; i < tiles.length; i++) {
      const [mx, mz] = tiles[i];
      const pack = bakeMidTile(mx, mz);
      results.push({ key: `${mx},${mz}`, pack });
      if (pack.mat.buffer.byteLength > 0) transfers.push(pack.mat.buffer);
      if (pack.col.buffer.byteLength > 0) transfers.push(pack.col.buffer);
      if (pack.uv.buffer.byteLength > 0) transfers.push(pack.uv.buffer);
      if (pack.meta.buffer.byteLength > 0) transfers.push(pack.meta.buffer);
    }
    self.postMessage({ type: 'midBatchDone', results }, transfers);
  }
};
