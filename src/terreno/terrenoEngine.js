import * as THREE from 'three';
import {
  TERRENO_WORLD,
  TERRENO_LANDMARKS,
  WORLD_STOCK_LOCATIONS,
  ATMOSPHERE_PRESETS,
  evalMainRiver,
} from './terrenoConfig.js';
import { buildTerrenoGeomorphology } from './terrenoGeomorphology.js';
import {
  createSharedAtmosphereUniforms,
  applyAtmospherePresetToUniforms,
} from './terrenoAtmosphereGlsl.js';
import { createTerrenoClipmap } from './terrenoClipmap.js';
import { createTerrenoBridges } from './terrenoBridges.js';
import { createTerrenoWater } from './terrenoWater.js';
import { createTerrenoForest } from './terrenoForest.js';
import { createTerrenoNaturalLocations } from './terrenoNaturalLocations.js';
import { createTerrenoSubterranean } from './terrenoSubterranean.js';
import { createTerrenoMap3D } from './terrenoMap3d.js';
import { createTerrenoStorm } from './terrenoStorm.js';
import { createTerrenoAutopilot } from './terrenoAutopilot.js';
import { createTerrenoWeatherClouds } from './terrenoWeatherClouds.js';
import { createTerrenoEcosystems } from './terrenoEcosystems.js';
import { createRealEngine } from '../physics/realEngine.js';
import { isDevLiteActive } from '../devLiteMode.js';

/**
 * TERRENO 10.0 & REAL ENGINE 1.0 — Unified 150 km × 200 km (30,000 km²) Roadless Earth & Subterranean Engine
 *
 *   • 230 Natural Earth & Subterranean Geological Processes (1,900+ multi-occurrence features, 24 named biomes)
 *   • Surface Relief: -800 m .. +1,500 m ASL (2,300 m relief) + Subterranean World: -801 m .. -1,900 m ASL
 *   • Truly Floating 5-Layer 3D Volumetric Clouds + Real 13-Mode Dynamic Meteorological Weather System
 *   • 100 Living River (20), Lake (16) & 24-Biome Specialist (64) Ecosystem Entities in 4 GPU Super-Batches
 *   • Ultra-Lightweight Strict 6 m × 6 m × 6 m Dynamic Animation Bubble (excluding Elevators & Autopilot)
 *   • Coupled High-Precision 2D/3D Map Autopilot Trajectory Prediction & 30 m Driver-Separation Emergency Pickup
 */
export function createTerrenoEngine(scene, initialTodId = 'day', renderer = null, prebakedGeomorph = null) {
  const root = new THREE.Group();
  root.name = 'TERRENO_WORLD_150x200km';
  let devLite = isDevLiteActive();

  // 1. Use pre-baked Worker / IndexedDB / Lite geomorphology when provided (0ms main-thread stall!)
  const geomorph = prebakedGeomorph || buildTerrenoGeomorphology();
  if (renderer && renderer.extensions && renderer.extensions.has('OES_texture_float_linear')) {
    geomorph.geoTexture.minFilter = THREE.LinearFilter;
    geomorph.geoTexture.magFilter = THREE.LinearFilter;
    geomorph.geoTexture.needsUpdate = true;
    geomorph.hasFloatLinear = true;
  } else {
    geomorph.hasFloatLinear = false;
  }

  // 2. Register natural shallow cobble river fords (0 artificial bridges!)
  const bridges = createTerrenoBridges(geomorph);

  // 3. Initialize REAL ENGINE 1.0 physical law field & toroidal spring-damped foliage trail!
  const realEngine = createRealEngine();

  let currentTodId = ATMOSPHERE_PRESETS[initialTodId] ? initialTodId : 'day';
  const atmoUniforms = createSharedAtmosphereUniforms(currentTodId, geomorph);

  const clipmap = createTerrenoClipmap(geomorph, atmoUniforms, realEngine.uniforms);
  const water = createTerrenoWater(geomorph, atmoUniforms, clipmap.gravelUniform);
  const naturalLocations = createTerrenoNaturalLocations(geomorph, atmoUniforms);
  const forest = createTerrenoForest(geomorph, atmoUniforms, realEngine, clipmap.rockUniform);
  const ecosystems = createTerrenoEcosystems(geomorph, atmoUniforms, clipmap.rockUniform);
  const subterranean = createTerrenoSubterranean(geomorph, atmoUniforms);
  const storm = createTerrenoStorm(geomorph, water, atmoUniforms);
  const weather = createTerrenoWeatherClouds(geomorph, atmoUniforms, storm);
  const autopilot = createTerrenoAutopilot(geomorph, storm);

  root.add(clipmap.group);
  root.add(bridges.group);
  root.add(water.group);
  root.add(naturalLocations.group);
  root.add(forest.group);
  root.add(ecosystems.group);
  root.add(subterranean.group);
  root.add(storm.group);
  root.add(weather.group);
  scene.add(root);

  root.updateMatrixWorld(true);
  clipmap.group.matrixWorldAutoUpdate = false;
  water.group.matrixWorldAutoUpdate = false;
  forest.group.matrixWorldAutoUpdate = false;
  bridges.group.matrixWorldAutoUpdate = false;

  const initPos = new THREE.Vector3(TERRENO_WORLD.compoundCenterX, 1.5, TERRENO_WORLD.compoundCenterZ);
  clipmap.update(initPos);
  if (devLite) {
    // DEV HYPER-LITE cold boot: skip all forest/ecosystem/cloud/subterranean/natural-prop CPU builds!
    forest.group.visible = false;
    ecosystems.group.visible = false;
    water.group.visible = false;
    naturalLocations.group.visible = false;
    subterranean.group.visible = false;
    weather.group.visible = false;
    storm.group.visible = false;
  } else {
    const initBudget = { deadline: Infinity, committedLayer: false, velX: 0, velZ: 0, forceSync: true };
    naturalLocations.update(initPos, true);
    forest.update(initPos, initBudget);
    ecosystems.update(initPos, initBudget);
    subterranean.update(initPos);
    weather.update(initPos, 0.016, 0.0);
  }

  // Bridge thunder callbacks registered on storm to weather's natural thunderstorm bolts as well
  if (storm && typeof storm.setThunderCallback === 'function' && weather && typeof weather.setThunderCallback === 'function') {
    const origStormThunder = storm.setThunderCallback.bind(storm);
    storm.setThunderCallback = (cb) => {
      origStormThunder(cb);
      weather.setThunderCallback(cb);
    };
  }

  let map2dInstance = null;
  let map2dLoadingPromise = null;
  let map3dInstance = null;
  let prevElapsed = 0;
  let prevCamX = initPos.x;
  let prevCamZ = initPos.z;
  let smoothVelX = 0;
  let smoothVelZ = 0;
  const _frameBudget = { deadline: 0, committedLayer: false, velX: 0, velZ: 0, forceSync: false };

  function setTimeOfDay(presetId) {
    if (!ATMOSPHERE_PRESETS[presetId]) return ATMOSPHERE_PRESETS[currentTodId];
    currentTodId = presetId;
    const p = applyAtmospherePresetToUniforms(atmoUniforms, presetId);
    if (storm && storm.captureBaseAtmosphere) storm.captureBaseAtmosphere();
    if (weather && weather.captureBaseAtmosphere) weather.captureBaseAtmosphere();
    // Immediately re-apply current weather + storm atmosphere overlay onto new time-of-day base
    if (weather && weather.applyAtmosphereNow) weather.applyAtmosphereNow();
    return p;
  }

  function cycleTimeOfDay() {
    return ATMOSPHERE_PRESETS[currentTodId];
  }

  function getTimeOfDay() {
    return ATMOSPHERE_PRESETS[currentTodId];
  }

  function setVisible(visible) {
    root.visible = !!visible;
  }

  function setSurfaceSuper(enabled, maxAniso = 8) {
    if (clipmap.setSurfaceSuper) clipmap.setSurfaceSuper(enabled, maxAniso);
    if (forest.setSurfaceSuper) forest.setSurfaceSuper(enabled, maxAniso);
  }

  function setDevLite(enabled) {
    devLite = Boolean(enabled);
    if (clipmap.setDevLite) clipmap.setDevLite(devLite);
    if (forest.setDevLite) forest.setDevLite(devLite);
    if (devLite) {
      forest.group.visible = false;
      ecosystems.group.visible = false;
      water.group.visible = false;
      naturalLocations.group.visible = false;
      subterranean.group.visible = false;
      weather.group.visible = false;
      storm.group.visible = false;
    } else {
      forest.group.visible = true;
      ecosystems.group.visible = true;
      water.group.visible = true;
      naturalLocations.group.visible = true;
      subterranean.group.visible = true;
      weather.group.visible = true;
    }
  }

  function getWarmupObjects() {
    if (devLite) return [clipmap.group.children[0]].filter(Boolean);
    const objs = [];
    if (forest.getWarmupMeshes) objs.push(...forest.getWarmupMeshes());
    if (ecosystems.getWarmupMeshes) objs.push(...ecosystems.getWarmupMeshes());
    if (naturalLocations.getWarmupMeshes) objs.push(...naturalLocations.getWarmupMeshes());
    if (subterranean.getWarmupMeshes) objs.push(...subterranean.getWarmupMeshes());
    const extraGroups = [clipmap.group, water.group, storm.group, weather.group];
    for (let i = 0; i < extraGroups.length; i++) {
      const g = extraGroups[i];
      if (!g) continue;
      g.traverse((o) => {
        if (o.isMesh || o.isPoints || o.isLine || o.isSprite) objs.push(o);
      });
    }
    return objs;
  }

  let terrenoFrameCount = 0;
  let weatherDtAccum = 0.0;
  let weatherDirtyImmediate = true;

  function markWeatherDirty() {
    weatherDirtyImmediate = true;
  }

  function update(cameraPos, elapsed, flashlightState = null, realPhysState = null, opts = null) {
    // Strictly monotonic elapsed time: prevents rewinding or phantom drift when elapsed <= prevElapsed!
    const safeElapsed = (Number.isFinite(elapsed) && elapsed >= prevElapsed) ? elapsed : prevElapsed;
    const dt = safeElapsed > prevElapsed ? Math.min(0.05, safeElapsed - prevElapsed) : 0.0;
    prevElapsed = safeElapsed;
    atmoUniforms.uTime.value = safeElapsed;
    terrenoFrameCount++;
    const forceSync = Boolean(opts && opts.forceSync);
    const isTenthFrame = forceSync || terrenoFrameCount === 1 || (terrenoFrameCount % 10 === 0);

    // DEV HYPER-LITE FAST PATH: skip realEngine foliage physics, water, storm, 3D clouds, ecosystems, forest & subterranean!
    if (devLite) {
      atmoUniforms.uFlashIntensity.value = 0.0;
      if (!root.visible) return;
      clipmap.group.visible = true;
      forest.group.visible = false;
      ecosystems.group.visible = false;
      water.group.visible = false;
      naturalLocations.group.visible = false;
      subterranean.group.visible = false;
      weather.group.visible = false;
      storm.group.visible = false;
      if (isTenthFrame && cameraPos && Number.isFinite(cameraPos.x) && Number.isFinite(cameraPos.z)) {
        clipmap.update(cameraPos);
      }
      return;
    }

    // Update strict 6m × 6m × 6m Player Dynamic Animation Bubble center every frame with finite guards!
    if (
      realPhysState
      && Number.isFinite(realPhysState.playerX)
      && Number.isFinite(realPhysState.playerY)
      && Number.isFinite(realPhysState.playerZ)
    ) {
      atmoUniforms.uPlayerBubbleCenter.value.set(
        realPhysState.playerX,
        realPhysState.playerY + 1.0,
        realPhysState.playerZ,
      );
    } else if (
      cameraPos
      && Number.isFinite(cameraPos.x)
      && Number.isFinite(cameraPos.y)
      && Number.isFinite(cameraPos.z)
    ) {
      atmoUniforms.uPlayerBubbleCenter.value.copy(cameraPos);
    }

    if (flashlightState && flashlightState.enabled) {
      atmoUniforms.uFlashPos.value.copy(flashlightState.position);
      atmoUniforms.uFlashDir.value.copy(flashlightState.direction);
      atmoUniforms.uFlashIntensity.value = flashlightState.intensity ?? 4.2;
    } else {
      atmoUniforms.uFlashIntensity.value = 0.0;
    }

    if (realPhysState && dt > 0.0) {
      realEngine.update(dt, realPhysState);
    }

    // Smooth monotonic river shader phase every frame (tiny scalar update)
    if (water && water.update) water.update(dt);

    // STRICT 10-FRAME CADENCE for Clouds / Atmosphere / Storm CPU updates (with exact accumulated dt!)
    weatherDtAccum += dt;
    if (isTenthFrame || weatherDirtyImmediate) {
      const stepWeatherDt = Math.min(0.45, Math.max(dt, weatherDtAccum));
      weatherDtAccum = 0.0;
      weatherDirtyImmediate = false;
      const freezingLocalY = weather && weather.getFreezingLocalY ? weather.getFreezingLocalY() : 1e6;
      storm.update(cameraPos, stepWeatherDt, safeElapsed, freezingLocalY);
      weather.update(cameraPos, stepWeatherDt, safeElapsed);
    }

    if (!root.visible) return;

    // Track smoothed horizontal travel velocity for predictive ahead tile prefetching
    if (cameraPos && Number.isFinite(cameraPos.x) && Number.isFinite(cameraPos.z)) {
      const dx = cameraPos.x - prevCamX;
      const dz = cameraPos.z - prevCamZ;
      prevCamX = cameraPos.x;
      prevCamZ = cameraPos.z;
      const stepD = Math.hypot(dx, dz);
      if (realPhysState && (Math.abs(realPhysState.playerVx || 0) > 0.2 || Math.abs(realPhysState.playerVz || 0) > 0.2)) {
        smoothVelX = smoothVelX * 0.7 + (realPhysState.playerVx || 0) * 0.3;
        smoothVelZ = smoothVelZ * 0.7 + (realPhysState.playerVz || 0) * 0.3;
      } else if (dt > 0.001 && stepD > 0.005 && stepD < 120.0) {
        const ivx = dx / dt;
        const ivz = dz / dt;
        smoothVelX = smoothVelX * 0.72 + ivx * 0.28;
        smoothVelZ = smoothVelZ * 0.72 + ivz * 0.28;
      } else if (stepD < 0.002) {
        smoothVelX *= 0.85;
        smoothVelZ *= 0.85;
      }
    }

    // Deep subterranean optimization: when underground inside natural caverns, hide surface clipmap/forest/clouds/storm!
    const deepSub = subterranean.isDeepUnderground && subterranean.isDeepUnderground(cameraPos);
    clipmap.group.visible = !deepSub;
    forest.group.visible = !deepSub;
    ecosystems.group.visible = !deepSub;
    water.group.visible = !deepSub;
    naturalLocations.group.visible = !deepSub;
    weather.group.visible = !deepSub;
    if (deepSub) storm.group.visible = false;

    // STRICT 10-FRAME CADENCE for Far-Field Terrain / Forest / Ecosystems / Subterranean streaming!
    // (Also snap near clipmap every 2 frames when flying/driving > 60 m/s so terrain never pops at high speed!)
    const highSpeed = Math.hypot(smoothVelX, smoothVelZ) > 60.0;
    if (!deepSub) {
      if (isTenthFrame || (highSpeed && (terrenoFrameCount & 1) === 0)) {
        clipmap.update(cameraPos);
      }
      if (isTenthFrame) {
        _frameBudget.deadline = forceSync ? Infinity : (performance.now() + 2.0);
        _frameBudget.committedLayer = false;
        _frameBudget.velX = smoothVelX;
        _frameBudget.velZ = smoothVelZ;
        _frameBudget.forceSync = forceSync;

        naturalLocations.update(cameraPos, forceSync);
        forest.update(cameraPos, _frameBudget);
        ecosystems.update(cameraPos, _frameBudget);
      }
    }
    if (isTenthFrame) {
      subterranean.update(cameraPos);
    }
  }

  function getHeightAtWithLandslides(wx, wz) {
    const h = geomorph.getHeightAt(wx, wz);
    return storm.hasActiveLandslides() ? (h + storm.getLandslideHeightAddAt(wx, wz)) : h;
  }

  function getLocalCollidersWithLandslides() {
    const base = forest.getLocalColliders();
    if (!storm.hasActiveLandslides()) return base;
    const lsCols = storm.getActiveLandslideColliders();
    if (!lsCols || lsCols.length === 0) return base;
    return base.concat(lsCols);
  }

  function getCollidersNearWithLandslides(wx, wz) {
    const base = forest.getCollidersNear(wx, wz);
    if (!storm.hasActiveLandslides()) return base;
    const lsCols = storm.getActiveLandslideColliders();
    if (!lsCols || lsCols.length === 0) return base;
    return base.concat(lsCols);
  }

  async function getOrCreateMap2DAsync(callbacks) {
    if (map2dInstance) return map2dInstance;
    if (!map2dLoadingPromise) {
      map2dLoadingPromise = import('./terrenoMap2d.js').then(({ createTerrenoMap2D }) => {
        map2dInstance = createTerrenoMap2D(geomorph, callbacks, renderer, forest, ecosystems, weather);
        return map2dInstance;
      });
    }
    return map2dLoadingPromise;
  }

  function getOrCreateMap2D(callbacks) {
    // Sync accessor returns already-loaded map instance (or triggers dynamic import in background)
    if (!map2dInstance) {
      getOrCreateMap2DAsync(callbacks).catch(() => {});
    }
    return map2dInstance;
  }

  function getOrCreateMap3D() {
    if (!map3dInstance) {
      map3dInstance = createTerrenoMap3D(geomorph);
    }
    return map3dInstance;
  }

  function dispose() {
    clipmap.dispose?.();
    water.dispose?.();
    naturalLocations.dispose?.();
    forest.dispose?.();
    ecosystems.dispose?.();
    subterranean.dispose?.();
    storm.dispose?.();
    weather.dispose?.();
    realEngine.dispose?.();
    geomorph.dispose?.();
    map2dInstance?.dispose?.();
    map2dInstance = null;
    map3dInstance?.dispose?.();
    map3dInstance = null;
    scene.remove(root);
    root.clear();
  }

  function getStats() {
    const fStats = forest.getStats();
    return {
      worldWidthM: TERRENO_WORLD.width,
      worldDepthM: TERRENO_WORLD.depth,
      areaKm2: (TERRENO_WORLD.width * TERRENO_WORLD.depth) / 1e6,
      atlasW: geomorph.W,
      atlasH: geomorph.H,
      bakeMs: Math.round(geomorph.bakeMs * 10) / 10,
      minElevationASL: Math.round(TERRENO_WORLD.baseElevationASL + geomorph.minElev),
      maxElevationASL: Math.round(TERRENO_WORLD.baseElevationASL + geomorph.maxElev),
      subterraneanTopASL: TERRENO_WORLD.subterraneanTopASL,
      subterraneanMinASL: TERRENO_WORLD.maxSubterraneanDepthM,
      maxCliffDeg: geomorph.maxCliffDeg || 85,
      roadCount: 0,
      clipmapRings: clipmap.rings.length,
      bridgeCount: bridges.bridges.length,
      fordCount: bridges.fords?.length || 0,
      landformCount: naturalLocations.locations.length,
      naturalLocations: naturalLocations.getStats(),
      geology: {
        totalProcesses: geomorph.landforms.length,
        activeProcessCount: geomorph.geologyState?.activeProcessCount || 0,
        multiOccurrenceFeatures: geomorph.emergentFeatures?.length || 0,
        curatedWorldLocations: WORLD_STOCK_LOCATIONS.length,
      },
      subterranean: subterranean.getStats ? subterranean.getStats() : null,
      weather: weather.getState(0),
      ecosystems: ecosystems.getStats(),
      animBubbleSizeM: 6.0,
      realEngineActiveTrailCells: realEngine.getActiveTrailCells(),
      timeOfDay: currentTodId,
      stormIntensity: Math.round(storm.getIntensity() * 100) / 100,
      floodRiseM: Math.round(storm.getFloodRise() * 100) / 100,
      forest: fStats,
      localColliderCount: getLocalCollidersWithLandslides().length,
    };
  }

  return {
    root,
    world: TERRENO_WORLD,
    landmarks: TERRENO_LANDMARKS,
    worldStockLocations: WORLD_STOCK_LOCATIONS,
    landforms: naturalLocations.locations,
    emergentFeatures: geomorph.emergentFeatures,
    geologyState: geomorph.geologyState,
    presets: ATMOSPHERE_PRESETS,
    geomorph,
    bridges,
    naturalLocations,
    subterranean,
    realEngine,
    atmoUniforms,
    clipmap,
    water,
    forest,
    ecosystems,
    weather,
    storm,
    autopilot,
    evalMainRiver,
    queryBridgeAt: bridges.queryBridgeAt,
    queryLandformAt: geomorph.queryLandformAt,
    getClosestWaterfallDist: geomorph.getClosestWaterfallDist,
    getHeightAt: getHeightAtWithLandslides,
    getRawHeightAt: geomorph.getTerrainHeightAt,
    getTerrainHeightAt: geomorph.getTerrainHeightAt,
    getNormalAt: geomorph.getNormalAt,
    getMacroNormalAt: geomorph.getMacroNormalAt,
    getSoilEcoAt: geomorph.getSoilEcoAt,
    sampleGeoBilinear: geomorph.sampleGeoBilinear,
    getBiomeInfoAt: geomorph.getBiomeInfoAt,
    getActiveEcosystemAt: ecosystems.getActiveEcosystemAt,
    setWeather: (...args) => { markWeatherDirty(); return weather.setWeather(...args); },
    cycleWeather: (...args) => { markWeatherDirty(); return weather.cycleWeather(...args); },
    markWeatherDirty,
    getWeatherState: weather.getState,
    getLocalColliders: getLocalCollidersWithLandslides,
    getCollidersNear: getCollidersNearWithLandslides,
    ensureCollidersAt: forest.ensureCollidersAt,
    setSurfaceSuper,
    setDevLite,
    setTimeOfDay,
    cycleTimeOfDay,
    getTimeOfDay,
    setVisible,
    getWarmupObjects,
    update,
    dispose,
    getOrCreateMap2D,
    getOrCreateMap2DAsync,
    getOrCreateMap3D,
    getStats,
  };
}
