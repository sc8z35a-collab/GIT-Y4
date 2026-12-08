/**
 * TERRENO 9.5 — Unified Continuous Geomorphology Facade (230 Natural Earth & Subterranean Processes + 50 Curated World Stocked Locations)
 */

import {
  GEOLOGY_PROCESS_CATALOG_230,
  GEOLOGY_PROCESS_CATALOG_210,
  GEOLOGY_PROCESS_CATALOG_160,
  GEOLOGY_PROCESS_CATALOG_100,
  GEOLOGY_PROCESS_CATALOG_62,
  GEOLOGY_BY_INDEX,
  GEOLOGY_BY_ID,
  WORLD_STOCK_LOCATIONS,
  evalGeologicalProvinces,
  runContinuousGeologyEngine,
  finalizeEmergentWaterBasins,
} from './terrenoGeologyEngine.js';

export const ALL_LANDFORMS_230 = GEOLOGY_PROCESS_CATALOG_230;
export const ALL_LANDFORMS_210 = GEOLOGY_PROCESS_CATALOG_230;
export const ALL_LANDFORMS_160 = GEOLOGY_PROCESS_CATALOG_230;
export const ALL_LANDFORMS_100 = GEOLOGY_PROCESS_CATALOG_230;
export const ALL_LANDFORMS_62 = GEOLOGY_PROCESS_CATALOG_230;
export const LEGACY_LANDFORMS_22 = GEOLOGY_PROCESS_CATALOG_230.filter(
  (g) => !g.isNewV5 && !g.isNewV6 && !g.isNewV7 && !g.isNewV8 && !g.isNewV9,
);
export const NEW_LANDFORMS_40 = GEOLOGY_PROCESS_CATALOG_230.filter((g) => g.isNewV5);
export const NEW_LANDFORMS_V6_38 = GEOLOGY_PROCESS_CATALOG_230.filter((g) => g.isNewV6);
export const NEW_LANDFORMS_V7_60 = GEOLOGY_PROCESS_CATALOG_230.filter((g) => g.isNewV7);
export const NEW_LANDFORMS_V8_50 = GEOLOGY_PROCESS_CATALOG_230.filter((g) => g.isNewV8);
export const NEW_LANDFORMS_V9_20 = GEOLOGY_PROCESS_CATALOG_230.filter((g) => g.isNewV9);
export const MAJOR_LANDFORMS_22 = LEGACY_LANDFORMS_22;

export {
  GEOLOGY_PROCESS_CATALOG_230,
  GEOLOGY_PROCESS_CATALOG_210,
  GEOLOGY_PROCESS_CATALOG_160,
  GEOLOGY_PROCESS_CATALOG_100,
  GEOLOGY_PROCESS_CATALOG_62,
  GEOLOGY_BY_INDEX,
  GEOLOGY_BY_ID,
  WORLD_STOCK_LOCATIONS,
  evalGeologicalProvinces,
  runContinuousGeologyEngine,
  finalizeEmergentWaterBasins,
};

let activeGeology = null;
let surfaceFeaturesByKind = null;
let surfaceSpatialGrid = null;
let surfaceWaterfalls = null;
const LANDFORM_GRID_CELL = 2000.0;

function rebuildLandformIndices(geoState) {
  surfaceFeaturesByKind = null;
  surfaceSpatialGrid = null;
  surfaceWaterfalls = null;
  if (!geoState || !Array.isArray(geoState.features)) return;

  const byKind = new Map();
  const grid = new Map();
  const waterfalls = [];
  const feats = geoState.features;

  for (let i = 0; i < feats.length; i++) {
    const f = feats[i];
    if (!f || f.isSubterranean) continue;

    let kList = byKind.get(f.kindIndex);
    if (!kList) {
      kList = [];
      byKind.set(f.kindIndex, kList);
    }
    kList.push(f);

    if (f.hasWaterfall) waterfalls.push(f);

    const rad = Math.max(0.0, Number.isFinite(f.radius) ? f.radius : 0.0);
    const gx0 = Math.floor((f.x - rad) / LANDFORM_GRID_CELL);
    const gx1 = Math.floor((f.x + rad) / LANDFORM_GRID_CELL);
    const gz0 = Math.floor((f.z - rad) / LANDFORM_GRID_CELL);
    const gz1 = Math.floor((f.z + rad) / LANDFORM_GRID_CELL);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const key = (gx + 32768) * 65536 + (gz + 32768);
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(f);
      }
    }
  }

  surfaceFeaturesByKind = byKind;
  surfaceSpatialGrid = grid;
  surfaceWaterfalls = waterfalls;
}

export function setActiveGeologyEngineState(geoState) {
  activeGeology = geoState;
  rebuildLandformIndices(geoState);
}

export function getActiveGeologyEngineState() {
  return activeGeology;
}

export function queryLandformAt(wx, wz, extraMargin = 0) {
  if (!activeGeology || !Number.isFinite(wx) || !Number.isFinite(wz)) return null;
  const { features, dominantKindId, W, H, minX, minZ, worldW, worldD } = activeGeology;
  const margin = Number.isFinite(extraMargin) && extraMargin > 0 ? extraMargin : 0;

  // Reject queries outside the world bounds instead of silently clamping to perimeter landforms
  if (wx < minX - margin || wx > minX + worldW + margin || wz < minZ - margin || wz > minZ + worldD + margin) {
    return null;
  }

  const inWorld = wx >= minX && wx <= minX + worldW && wz >= minZ && wz <= minZ + worldD;
  if (inWorld) {
    const fx = ((wx - minX) / worldW) * (W - 1);
    const fz = ((wz - minZ) / worldD) * (H - 1);
    const ix = Math.max(0, Math.min(W - 1, Math.round(fx)));
    const iz = Math.max(0, Math.min(H - 1, Math.round(fz)));
    const kindIdx = dominantKindId[iz * W + ix];
    if (kindIdx > 0) {
      const meta = GEOLOGY_BY_INDEX.get(kindIdx);
      if (meta) {
        let bestDist = Infinity;
        let bestFeat = null;
        const kindList = surfaceFeaturesByKind ? surfaceFeaturesByKind.get(kindIdx) : null;
        if (kindList) {
          for (let i = 0; i < kindList.length; i++) {
            const f = kindList[i];
            const d = Math.hypot(wx - f.x, wz - f.z);
            if (d < bestDist) {
              bestDist = d;
              bestFeat = f;
            }
          }
        } else if (features) {
          for (let i = 0; i < features.length; i++) {
            const f = features[i];
            if (f.isSubterranean || f.kindIndex !== kindIdx) continue;
            const d = Math.hypot(wx - f.x, wz - f.z);
            if (d < bestDist) {
              bestDist = d;
              bestFeat = f;
            }
          }
        }
        return {
          landform: bestFeat || { ...meta, x: wx, z: wz, radius: 420 },
          dist: Number.isFinite(bestDist) ? bestDist : 0,
        };
      }
    }
  }

  if (margin > 0 && features) {
    let best = null;
    let bestDist = Infinity;
    if (surfaceSpatialGrid) {
      const cellSpan = Math.ceil(margin / LANDFORM_GRID_CELL);
      const gxC = Math.floor(wx / LANDFORM_GRID_CELL);
      const gzC = Math.floor(wz / LANDFORM_GRID_CELL);
      for (let gz = gzC - cellSpan; gz <= gzC + cellSpan; gz++) {
        for (let gx = gxC - cellSpan; gx <= gxC + cellSpan; gx++) {
          const bucket = surfaceSpatialGrid.get((gx + 32768) * 65536 + (gz + 32768));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const f = bucket[i];
            const r = f.radius + margin;
            const dx = wx - f.x;
            const dz = wz - f.z;
            if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
            const d = Math.hypot(dx, dz);
            if (d <= r && d < bestDist) {
              bestDist = d;
              best = f;
            }
          }
        }
      }
    } else {
      for (let i = 0; i < features.length; i++) {
        const f = features[i];
        if (f.isSubterranean) continue;
        const r = f.radius + margin;
        const dx = wx - f.x;
        const dz = wz - f.z;
        if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
        const d = Math.hypot(dx, dz);
        if (d <= r && d < bestDist) {
          bestDist = d;
          best = f;
        }
      }
    }
    if (best) return { landform: best, dist: bestDist };
  }
  return null;
}

export function isInsideLandformTreeExclusion() {
  return null;
}

export function getClosestWaterfallDist(wx, wz) {
  if (!activeGeology || !Number.isFinite(wx) || !Number.isFinite(wz)) return 9999;
  const wfList = surfaceWaterfalls || activeGeology.features;
  if (!wfList) return 9999;
  let best = 9999;
  for (let i = 0; i < wfList.length; i++) {
    const f = wfList[i];
    if (!f.hasWaterfall || f.isSubterranean) continue;
    const d = Math.hypot(wx - f.x, wz - f.z);
    if (d < best) best = d;
  }
  return best;
}
