/**
 * INNOVATIONS 2 & 5: POCO F7 (Adreno 825 / 120Hz) Dynamic Resolution Scaler (DRS),
 * Demand-Driven Shadow Scheduler, and Fixed-Size GPU Light Pool (Zero Shader Recompiles!).
 */

import * as THREE from 'three';
import { VILLAGE } from './villageData.js';
import { NULL_EREA, NULL_ELEVATOR } from './airshipData.js';
import { isDevLiteActive } from './devLiteMode.js';
import { HYPER_HOME_STATION, HYPER_NULL_STATION } from './hyperPodData.js';

const DRS_STEPS = [0.85, 1.0, 1.25, 1.5, 1.75, 2.0];
const DEV_LITE_PIXEL_RATIO = 0.36;
const POINT_LIGHT_POOL_SIZE = 8;
const SPOT_LIGHT_POOL_SIZE = 2;
const SHADOW_CADENCE_FRAMES = 10;
const RES_STORAGE_KEY = 'terreno_resolution_preset_v1';
const RES_SHORT_SIDE_PX = { SD: 540, HD: 720, FHD: 1080 };

function normalizeResPreset(val) {
  const s = String(val || 'SD').toUpperCase();
  return (s === 'SD' || s === 'HD' || s === 'FHD') ? s : 'SD';
}

function loadSavedResPreset() {
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(RES_STORAGE_KEY);
      if (v) return normalizeResPreset(v);
    }
  } catch { /* ignore */ }
  return 'SD';
}

const _tmpWorldPos = new THREE.Vector3();
const _tmpTargetPos = new THREE.Vector3();

function getLightWorldPos(obj, out) {
  if (!obj) return out.set(0, 0, 0);
  if (obj.parent) {
    return out.copy(obj.position).applyMatrix4(obj.parent.matrixWorld);
  }
  return out.copy(obj.position);
}

export class AdaptiveMobileEngine {
  constructor(renderer, postfx, house, scene = null) {
    this.renderer = renderer;
    this.postfx = postfx;
    this.house = house;
    this.scene = scene || house?.root?.parent || null;

    this.devLite = isDevLiteActive();
    this.surfaceSuper = false;
    this.resolutionPreset = loadSavedResPreset(); // 'SD' (540p + Interp ON) | 'HD' (720p) | 'FHD' (1080p)
    this.baseMaxPR = Math.min(window.devicePixelRatio || 1, 2.0);
    this.maxPR = this.baseMaxPR;
    this.stepIdx = this._findStepForPR(Math.min(this.maxPR, 1.5));
    this._appliedPR = -1;

    this.emaFrameMs = 16.67;
    this.detectedHz = 120;
    this.targetFrameMs = 8.8;
    this.sampleCount = 0;
    this.steadySamples = 0;
    this.fastFrameStreak = 0;
    this.cooldownFrames = 0;
    this.shadowFrameCounter = 0;
    this.shadowDirtyPending = true;
    this.shadowUpdatesThisSec = 0;
    this.shadowSecTimer = 0;
    this.lastShadowRate = 0;
    this.activePointLightCount = 0;
    this.interpTelemetry = { active: false, simHz: 30, ratio: 1.0, phaseSplit: false };

    this.pointPool = [];
    this.spotPool = [];
    this.virtualHeadlights = [];
    this._pointCandidates = [];
    this._poolSet = new Set();
    this._initFixedLightPools();

    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.enabled = !this.devLite;
    this.renderer.shadowMap.needsUpdate = !this.devLite;
    this._applyPixelRatio();
  }

  /**
   * Lock NUM_POINT_LIGHTS (8) and NUM_SPOT_LIGHTS (2 vehicle + 1 camera flashlight = 3)
   * permanently constant across the entire session so walking, turning, or entering
   * buildings/villages/basements NEVER triggers Three.js shader recompilation stalls!
   */
  _initFixedLightPools() {
    if (!this.scene) return;
    const poolSet = this._poolSet;
    poolSet.clear();

    for (let i = 0; i < POINT_LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xffffff, 0.0, 12.0, 1.7);
      pl.name = `GPU_PointLightPool_${i}`;
      pl.castShadow = false;
      pl.visible = !this.devLite;
      pl.position.set(0, -9999, 0);
      this.scene.add(pl);
      pl.updateMatrixWorld();
      this.pointPool.push(pl);
      poolSet.add(pl);
    }

    for (let i = 0; i < SPOT_LIGHT_POOL_SIZE; i++) {
      const sp = new THREE.SpotLight(0xfff5e0, 0.0, 48.0, Math.PI * 0.26, 0.48, 1.25);
      sp.name = `GPU_SpotLightPool_${i}`;
      sp.castShadow = false;
      sp.visible = !this.devLite;
      sp.position.set(0, -9999, 0);
      const tgt = new THREE.Object3D();
      tgt.name = `GPU_SpotLightPoolTarget_${i}`;
      tgt.position.set(0, -10000, -1);
      sp.target = tgt;
      this.scene.add(sp);
      this.scene.add(tgt);
      sp.updateMatrixWorld();
      tgt.updateMatrixWorld();
      this.spotPool.push(sp);
      poolSet.add(sp);
    }

    // Collect all vehicle headlight SpotLights as virtual light sources
    const vehicles = [
      this.house?.camper,
      this.house?.kei,
      this.house?.armorCamper,
      this.house?.airshipK11,
    ];
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      if (!v || !Array.isArray(v.headlights)) continue;
      for (let hi = 0; hi < v.headlights.length; hi++) {
        const spot = v.headlights[hi];
        if (!spot) continue;
        spot.visible = false;
        this.virtualHeadlights.push({ spot, vehicle: v });
      }
    }

    // Hide all original PointLights (interiorLights + exteriorFillLights) so Three.js only counts the fixed pool!
    for (const entry of this.house?.interiorLights || []) {
      entry._poolActive = entry.light.intensity > 0.025;
      entry.light.visible = false;
    }
    for (const entry of this.house?.exteriorFillLights || []) {
      if (entry && entry.light) entry.light.visible = false;
    }

    // Safety sweep: ensure no stray non-pool PointLight or non-flashlight SpotLight remains visible
    this.scene.traverse((obj) => {
      if (poolSet.has(obj)) return;
      if (obj.isPointLight) {
        obj.visible = false;
      } else if (obj.isSpotLight && !obj.castShadow && !obj.userData?.isPlayerFlashlight) {
        obj.visible = false;
      }
    });

    if (!this.devLite) {
      this._syncGpuLightPools(1.6, 5.8);
    }
  }

  registerLazyZoneLights(zoneRoot, vehicle = null) {
    if (vehicle && Array.isArray(vehicle.headlights)) {
      for (let hi = 0; hi < vehicle.headlights.length; hi++) {
        const spot = vehicle.headlights[hi];
        if (!spot) continue;
        spot.visible = false;
        if (!this.virtualHeadlights.some((vh) => vh.spot === spot)) {
          this.virtualHeadlights.push({ spot, vehicle });
        }
      }
    }
    if (zoneRoot && typeof zoneRoot.traverse === 'function') {
      zoneRoot.traverse((obj) => {
        if (this._poolSet.has(obj)) return;
        if (obj.isPointLight) {
          obj.visible = false;
        } else if (obj.isSpotLight && !obj.castShadow && !obj.userData?.isPlayerFlashlight) {
          obj.visible = false;
        }
      });
    }
    for (const entry of this.house?.interiorLights || []) {
      if (entry && entry.light) entry.light.visible = false;
    }
  }

  _syncGpuLightPools(playerX = 1.6, playerZ = 5.8) {
    if (this.pointPool.length === 0) return;

    const cands = this._pointCandidates;
    cands.length = 0;

    const interiors = this.house?.interiorLights || [];
    for (let i = 0; i < interiors.length; i++) {
      const entry = interiors[i];
      const inten = entry.light.intensity;
      entry.light.visible = false;
      entry._poolActive = inten > 0.025;
      if (inten <= 0.02) continue;
      getLightWorldPos(entry.light, _tmpWorldPos);
      const dx = _tmpWorldPos.x - playerX;
      const dz = _tmpWorldPos.z - playerZ;
      const d2 = dx * dx + dz * dz;
      cands.push({
        light: entry.light,
        wx: _tmpWorldPos.x,
        wy: _tmpWorldPos.y,
        wz: _tmpWorldPos.z,
        score: d2 / Math.max(0.2, inten),
      });
    }

    const fills = this.house?.exteriorFillLights || [];
    for (let i = 0; i < fills.length; i++) {
      const entry = fills[i];
      if (!entry || !entry.light) continue;
      entry.light.visible = false;
      const inten = entry.light.intensity;
      if (inten <= 0.02) continue;
      getLightWorldPos(entry.light, _tmpWorldPos);
      const dx = _tmpWorldPos.x - playerX;
      const dz = _tmpWorldPos.z - playerZ;
      const d2 = dx * dx + dz * dz;
      if (d2 > 4225.0) continue; // > 65m away
      cands.push({
        light: entry.light,
        wx: _tmpWorldPos.x,
        wy: _tmpWorldPos.y,
        wz: _tmpWorldPos.z,
        score: (d2 + 12.0) / Math.max(0.2, inten),
      });
    }

    if (cands.length > POINT_LIGHT_POOL_SIZE) {
      cands.sort((a, b) => a.score - b.score);
    }

    const activeCount = Math.min(POINT_LIGHT_POOL_SIZE, cands.length);
    this.activePointLightCount = activeCount;
    for (let i = 0; i < POINT_LIGHT_POOL_SIZE; i++) {
      const slot = this.pointPool[i];
      slot.visible = true;
      if (i < activeCount) {
        const src = cands[i];
        const l = src.light;
        slot.position.set(src.wx, src.wy, src.wz);
        slot.color.copy(l.color);
        slot.intensity = l.intensity;
        slot.distance = l.distance;
        slot.decay = l.decay;
        slot.updateMatrixWorld();
      } else {
        if (slot.intensity !== 0) {
          slot.intensity = 0;
        }
      }
    }

    // Sync active vehicle headlights into the fixed 2-slot SpotLight pool
    let spotUsed = 0;
    for (let i = 0; i < this.virtualHeadlights.length && spotUsed < SPOT_LIGHT_POOL_SIZE; i++) {
      const vh = this.virtualHeadlights[i];
      const src = vh.spot;
      src.visible = false;
      if (!vh.vehicle?.headlightsOn || src.intensity <= 0.01) continue;
      getLightWorldPos(src, _tmpWorldPos);
      const dx = _tmpWorldPos.x - playerX;
      const dz = _tmpWorldPos.z - playerZ;
      if (dx * dx + dz * dz > 160000.0) continue; // > 400m away

      const slot = this.spotPool[spotUsed++];
      slot.visible = true;
      slot.position.copy(_tmpWorldPos);
      if (src.target) {
        getLightWorldPos(src.target, _tmpTargetPos);
        slot.target.position.copy(_tmpTargetPos);
        slot.target.updateMatrixWorld();
      }
      slot.color.copy(src.color);
      slot.intensity = src.intensity;
      slot.distance = src.distance;
      slot.angle = src.angle;
      slot.penumbra = src.penumbra;
      slot.decay = src.decay;
      slot.updateMatrixWorld();
    }
    for (let i = spotUsed; i < SPOT_LIGHT_POOL_SIZE; i++) {
      const slot = this.spotPool[i];
      slot.visible = true;
      if (slot.intensity !== 0) slot.intensity = 0;
    }
  }

  _findStepForPR(targetPR) {
    const idx = DRS_STEPS.findIndex((s) => s >= targetPR);
    return idx >= 0 ? idx : DRS_STEPS.length - 1;
  }

  setSurfaceSuper(enabled) {
    this.surfaceSuper = Boolean(enabled);
    if (this.devLite) return;
    const nativeDpr = window.devicePixelRatio || 1;
    this.baseMaxPR = Math.min(nativeDpr, 2.0);
    this.maxPR = this.surfaceSuper
      ? Math.min(Math.max(nativeDpr, 1.1) * 1.1, 2.4)
      : this.baseMaxPR;
    if (this.surfaceSuper) {
      this.stepIdx = DRS_STEPS.length - 1;
    } else {
      this.stepIdx = this._findStepForPR(Math.min(this.baseMaxPR, 1.5));
    }
    // Faster PCFShadowMap by default (~40% faster shadow sampling); PCFSoftShadowMap in SM1.1S
    const targetShadowType = this.surfaceSuper ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (this.renderer.shadowMap.type !== targetShadowType) {
      this.renderer.shadowMap.type = targetShadowType;
    }
    this._applyPixelRatio();
    if (this.postfx && this.postfx.setSurfaceSuper) {
      this.postfx.setSurfaceSuper(this.surfaceSuper);
    }
    this.markShadowsDirty();
  }

  setDevLite(enabled) {
    const next = Boolean(enabled);
    this.devLite = next;
    this.renderer.shadowMap.enabled = !next;
    this.renderer.shadowMap.needsUpdate = !next;
    for (let i = 0; i < this.pointPool.length; i++) {
      this.pointPool[i].visible = !next;
      if (next) this.pointPool[i].intensity = 0;
    }
    for (let i = 0; i < this.spotPool.length; i++) {
      this.spotPool[i].visible = !next;
      if (next) this.spotPool[i].intensity = 0;
    }
    if (next) {
      this.activePointLightCount = 0;
      if (this.postfx && this.postfx.setSurfaceSuper) this.postfx.setSurfaceSuper(false);
    } else if (this.surfaceSuper && this.postfx && this.postfx.setSurfaceSuper) {
      this.postfx.setSurfaceSuper(true);
    }
    this._appliedPR = -1;
    this._applyPixelRatio();
    if (!next) this.markShadowsDirty();
  }

  getResolutionPreset() {
    return this.resolutionPreset;
  }

  setResolutionPreset(preset, persist = true) {
    const next = normalizeResPreset(preset);
    this.resolutionPreset = next;
    if (persist) {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(RES_STORAGE_KEY, next);
      } catch { /* ignore */ }
    }
    this._appliedPR = -1;
    this._applyPixelRatio();
    this.markShadowsDirty(true);
    return next;
  }

  setCloudUltraMode(enabled) {
    this.cloudUltraMode = Boolean(enabled);
    if (this.cloudUltraMode) {
      this.resolutionPreset = 'FHD';
      this.surfaceSuper = true;
      if (this.postfx && this.postfx.setSurfaceSuper) this.postfx.setSurfaceSuper(true);
    }
    this._appliedPR = -1;
    this._applyPixelRatio();
    this.markShadowsDirty(true);
    return this.cloudUltraMode;
  }

  isFrameInterpActive() {
    return !this.cloudUltraMode && this.resolutionPreset === 'SD' && !this.devLite;
  }

  onViewportResize() {
    this._appliedPR = -1;
    this._applyPixelRatio();
  }

  setInterpTelemetry(info) {
    if (!info) return;
    this.interpTelemetry.active = Boolean(info.active);
    this.interpTelemetry.simHz = Number(info.simHz || 30);
    this.interpTelemetry.ratio = Number(info.ratio || 1.0);
    this.interpTelemetry.phaseSplit = Boolean(info.phaseSplit);
  }

  _computePresetPixelRatio() {
    if (this.cloudUltraMode) return 1.0;
    const dom = this.renderer?.domElement;
    const cssW = Math.max(1, dom?.clientWidth || window.innerWidth || 960);
    const cssH = Math.max(1, dom?.clientHeight || window.innerHeight || 540);
    const shortSide = Math.max(1, Math.min(cssW, cssH));
    const targetShort = RES_SHORT_SIDE_PX[this.resolutionPreset] || 540;
    const nativeDpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
    const maxAllowed = Math.max(nativeDpr, 1.0) * (this.surfaceSuper ? 1.1 : 1.0);
    // Exact aspect-preserving pixel ratio for SD (540p) / HD (720p) / FHD (1080p)
    return Math.max(0.42, Math.min(maxAllowed, targetShort / shortSide));
  }

  _applyPixelRatio() {
    let targetPR;
    if (this.devLite) {
      targetPR = DEV_LITE_PIXEL_RATIO;
    } else if (this.cloudUltraMode) {
      targetPR = 1.0;
    } else {
      const presetPR = this._computePresetPixelRatio();
      if (this.resolutionPreset === 'SD') {
        // Lock crisp exact SD (540p) so frame interpolation runs at maximum smoothness with zero resolution wobble!
        targetPR = presetPR;
      } else {
        // Honor exact HD (720p) / FHD (1080p) preset (with optional SM1.1S +10% supersample, capped to native DPR)
        const nativeDpr = (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1;
        const capPR = Math.max(nativeDpr, 1.0) * (this.surfaceSuper ? 1.1 : 1.0);
        targetPR = Math.min(capPR, this.surfaceSuper ? presetPR * 1.1 : presetPR);
      }
    }
    if (Math.abs(targetPR - this._appliedPR) < 0.012) return;
    this._appliedPR = targetPR;
    this.renderer.setPixelRatio(targetPR);
    if (this.postfx) this.postfx.resize();
  }

  markShadowsDirty(forceImmediate = false) {
    if (this.devLite || !this.renderer.shadowMap.enabled) return;
    this.shadowDirtyPending = true;
    if (forceImmediate) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirtyPending = false;
      this.shadowUpdatesThisSec++;
    }
  }

  _isPropLightForcedOff(entryName, propStates) {
    if (!propStates) return false;
    if (entryName === 'Tatami_Lantern' && propStates.lantern_1f === false) return true;
    if (entryName === 'Study_Desk' && propStates.lamp_study === false) return true;
    if (entryName === '5F_Studio_Drafting' && propStates.lamp_5f_drafting === false) return true;
    if (entryName === '5F_Conservatory_Lamp' && propStates.lamp_5f_conservatory === false) return true;
    if (entryName === '6F_Hearth_Fire' && propStates.fireplace_6f === false) return true;
    if (entryName === 'Attic_Lantern' && propStates.lantern_attic === false) return true;
    if (entryName === 'Annex_Cafe_Lamp' && propStates.lamp_annex_cafe === false) return true;
    return false;
  }

  _getNearestB3LightSet(px, pz, maxCount = 5) {
    const b3Lights = [];
    for (const entry of this.house.interiorLights) {
      const b = entry.light.userData?.building || 'main';
      if (b === 'main' && entry.floor === -2) {
        const dx = entry.light.position.x - px;
        const dz = entry.light.position.z - pz;
        b3Lights.push({ name: entry.name, d2: dx * dx + dz * dz });
      }
    }
    b3Lights.sort((a, b) => a.d2 - b.d2);
    return new Set(b3Lights.slice(0, maxCount).map((e) => e.name));
  }

  _getNearestVillageLightSet(px, pz, maxCount = 5) {
    const vLights = [];
    for (const entry of this.house.interiorLights) {
      if ((entry.light.userData?.building || 'main') === 'village') {
        const dx = entry.light.position.x - px;
        const dz = entry.light.position.z - pz;
        vLights.push({ name: entry.name, d2: dx * dx + dz * dz });
      }
    }
    vLights.sort((a, b) => a.d2 - b.d2);
    return new Set(vLights.slice(0, maxCount).map((e) => e.name));
  }

  snapFloorLights(floorIdx, activeBuilding = 'main', inElevator = false, playerX = 1.6, playerZ = 5.8, inExtElevator = false, inNullElevator = false, propStates = null) {
    const elvStop = this.house.elevator ? this.house.elevator.currentStopFloor : -2;
    const nearCompound = Math.hypot(playerX - 1.5, playerZ - 4.5) < 85.0;
    const nearVillage = floorIdx === 1 && !inElevator && Math.hypot(playerX - VILLAGE.centerX, playerZ - VILLAGE.centerZ) < 95.0;
    const b3NearSet = (floorIdx === -2 && activeBuilding === 'main' && !inElevator)
      ? this._getNearestB3LightSet(playerX, playerZ, 5)
      : null;
    const villageNearSet = nearVillage ? this._getNearestVillageLightSet(playerX, playerZ, 5) : null;
    const nullShaftX = NULL_ELEVATOR?.shaft?.cx ?? -25.0;
    const nullShaftZ = NULL_ELEVATOR?.shaft?.cz ?? NULL_EREA.originZ;
    for (const entry of this.house.interiorLights) {
      entry.light.visible = false;
      if (this._isPropLightForcedOff(entry.name, propStates)) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }
      const b = entry.light.userData?.building
        || (entry.zone === 'garage' || entry.zone === 'armor' || entry.zone === 'ext_elv' || entry.zone === 'null_hangar' || entry.zone === 'null_elv' || entry.zone === 'k11' || entry.zone === 'null_force' || entry.zone === 'hyper_station' || entry.zone === 'hyper_elv' || entry.zone === 'hyper_pod' ? entry.zone : 'main');
      if (b === 'hyper_pod') {
        const activeHP = activeBuilding === 'hyper_pod' || floorIdx === -60;
        entry.light.intensity = activeHP ? entry.baseInt : 0;
        entry._poolActive = activeHP;
        continue;
      }
      if (b === 'hyper_station') {
        const isHomeLight = entry.name.includes('hyper_home');
        const st = isHomeLight ? HYPER_HOME_STATION : HYPER_NULL_STATION;
        const activeHS = floorIdx === -60 && Math.hypot(playerX - st.cx, playerZ - st.cz) < 42.0;
        entry.light.intensity = activeHS ? entry.baseInt : 0;
        entry._poolActive = activeHS;
        continue;
      }
      if (b === 'hyper_elv') {
        const isHomeLight = entry.name.includes('hyper_home');
        const st = isHomeLight ? HYPER_HOME_STATION : HYPER_NULL_STATION;
        const activeHE = Math.hypot(playerX - st.cx, playerZ - st.cz) < 18.0;
        entry.light.intensity = activeHE ? entry.baseInt : 0;
        entry._poolActive = activeHE;
        continue;
      }
      if (b === 'null_hangar') {
        const nearNull = Math.hypot(playerX - NULL_EREA.originX, playerZ - NULL_EREA.originZ) < 95.0;
        const activeNH = nearNull && (floorIdx === -40 || activeBuilding === 'null_hangar' || activeBuilding === 'k11');
        entry.light.intensity = activeNH ? entry.baseInt : 0;
        entry._poolActive = activeNH;
        continue;
      }
      if (b === 'null_elv') {
        const nearNullElv = inNullElevator || Math.hypot(playerX - nullShaftX, playerZ - nullShaftZ) < 14.0;
        entry.light.intensity = nearNullElv ? entry.baseInt : 0;
        entry._poolActive = nearNullElv;
        continue;
      }
      if (b === 'k11') {
        const activeK11 = activeBuilding === 'k11';
        entry.light.intensity = activeK11 ? entry.baseInt : 0;
        entry._poolActive = activeK11;
        continue;
      }
      if (b === 'null_force') {
        const nfp = this.house.nullForce?.pose;
        const nearNf = nfp && Math.hypot(playerX - nfp.cx, playerZ - nfp.cz) < 14.0;
        const activeNf = activeBuilding === 'null_force' || nearNf;
        entry.light.intensity = activeBuilding === 'null_force' ? entry.baseInt : (nearNf ? entry.baseInt * 0.55 : 0);
        entry._poolActive = activeNf;
        continue;
      }
      if (b === 'armor') {
        const activeArmor = activeBuilding === 'armor';
        entry.light.intensity = activeArmor ? entry.baseInt : 0;
        entry._poolActive = activeArmor;
        continue;
      }
      if (b === 'village') {
        const activeV = Boolean(villageNearSet && villageNearSet.has(entry.name));
        entry.light.intensity = activeV ? entry.baseInt : 0;
        entry._poolActive = activeV;
        continue;
      }
      if (b === 'elevator') {
        const activeElv = inElevator || (activeBuilding === 'main' && floorIdx <= 1 && (floorIdx === elvStop));
        entry.light.intensity = activeElv ? entry.baseInt : 0;
        entry._poolActive = activeElv;
        continue;
      }
      if (b === 'ext_elv') {
        const activeExtElv = inExtElevator || (floorIdx === 1 && activeBuilding === 'courtyard') || floorIdx === 7;
        entry.light.intensity = activeExtElv ? entry.baseInt : 0;
        entry._poolActive = activeExtElv;
        continue;
      }
      if (inElevator) {
        const activeNear = b === 'main' && entry.floor === floorIdx && (entry.zone === 'north' || entry.zone === 'elv' || entry.zone === 'studio' || entry.zone === 'living');
        entry.light.intensity = activeNear ? entry.baseInt * 0.9 : 0;
        entry._poolActive = activeNear;
        continue;
      }
      const sameBuilding = (b === 'both' && nearCompound)
        || b === activeBuilding
        || (activeBuilding === 'garage' && b === 'garage')
        || (activeBuilding === 'container' && b === 'garage')
        || (activeBuilding === 'courtyard' && nearCompound && (b === 'both' || entry.zone === 'exterior' || entry.zone === 'courtyard' || b === 'garage'));
      let active = entry.floor === floorIdx && sameBuilding;
      if (active && b3NearSet && b === 'main' && entry.floor === -2) {
        active = b3NearSet.has(entry.name);
      }
      entry.light.intensity = active ? entry.baseInt : 0;
      entry._poolActive = active;
    }
    if (!this.devLite) {
      this._syncGpuLightPools(playerX, playerZ);
    }
  }

  update(dtMs, dtSec, context = {}) {
    const safeDtMs = Number.isFinite(dtMs) ? Math.max(1.0, Math.min(50, dtMs)) : 16.67;
    const safeDtSec = Number.isFinite(dtSec) ? Math.max(0.0, Math.min(0.1, dtSec)) : (safeDtMs * 0.001);
    if (!Number.isFinite(this.emaFrameMs)) this.emaFrameMs = 16.67;

    if (this.devLite) {
      this.emaFrameMs = this.emaFrameMs * 0.85 + safeDtMs * 0.15;
      this.lastShadowRate = 0;
      this.activePointLightCount = 0;
      return;
    }

    this.sampleCount++;
    // Exclude one-off hitch spikes (>34ms) from corrupting EMA & causing DRS resize feedback stutters
    if (safeDtMs < 34.0) {
      this.emaFrameMs = this.emaFrameMs * 0.92 + safeDtMs * 0.08;
      this.steadySamples++;
    } else if (this.steadySamples >= 45) {
      const clampedSpike = Math.min(28.0, this.emaFrameMs * 1.12 + 2.0);
      this.emaFrameMs = this.emaFrameMs * 0.96 + clampedSpike * 0.04;
      this.steadySamples++;
    }

    if (this.steadySamples === 45) {
      if (this.emaFrameMs > 13.5) {
        this.detectedHz = 60;
        this.targetFrameMs = 16.2;
      } else {
        this.detectedHz = 120;
        this.targetFrameMs = 8.6;
      }
    } else if (this.steadySamples > 45 && this.detectedHz === 60) {
      // Allow recovering to 120Hz if warmup hitches initially misclassified a 120Hz panel
      if (safeDtMs < 10.5) {
        this.fastFrameStreak++;
        if (this.fastFrameStreak >= 30) {
          this.detectedHz = 120;
          this.targetFrameMs = 8.6;
          this.fastFrameStreak = 0;
        }
      } else {
        this.fastFrameStreak = 0;
      }
    }

    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
    } else if (this.steadySamples > 60 && !context.warmupBusy) {
      const nextStepScale = this.stepIdx < DRS_STEPS.length - 1
        ? DRS_STEPS[this.stepIdx + 1] * (this.surfaceSuper ? 1.1 : 1.0)
        : Infinity;
      const curEffectivePR = Math.min(DRS_STEPS[this.stepIdx] * (this.surfaceSuper ? 1.1 : 1.0), this.maxPR);
      if (this.emaFrameMs > this.targetFrameMs * 1.18 && this.stepIdx > 0) {
        this.stepIdx--;
        this._applyPixelRatio();
        this.cooldownFrames = 75;
      } else if (
        this.emaFrameMs < this.targetFrameMs * 0.72 &&
        this.stepIdx < DRS_STEPS.length - 1 &&
        Math.min(nextStepScale, this.maxPR) > curEffectivePR + 0.01
      ) {
        this.stepIdx++;
        this._applyPixelRatio();
        this.cooldownFrames = 110;
      }
    }

    if (context.anyDoorAnimating || (context.flashlightOn && context.cameraMoved) || context.cameraMoved) {
      this.shadowDirtyPending = true;
    }

    // STRICT 10-FRAME SHADOW MAP CADENCE on Mobile (or EVERY-FRAME 60Hz on NVIDIA T4 Cloud GPU!)
    this.shadowFrameCounter++;
    const shadowCadence = this.cloudUltraMode ? 1 : SHADOW_CADENCE_FRAMES;
    if (this.shadowFrameCounter === 1 || (this.shadowFrameCounter % shadowCadence) === 0) {
      if (this.shadowDirtyPending && this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowDirtyPending = false;
        this.shadowUpdatesThisSec++;
      }
    }

    this.shadowSecTimer += safeDtSec;
    if (this.shadowSecTimer >= 1.0) {
      this.lastShadowRate = this.shadowUpdatesThisSec;
      this.shadowUpdatesThisSec = 0;
      this.shadowSecTimer = 0;
    }

    this._updateFloorSpatialLightBudget(safeDtSec, context);
  }

  /**
   * Multi-Unit + 11-Level Main Tower (B4F..6F+RF) Spatial Portal Light Culler:
   * Computes virtual light intensities and mirrors the top <= 8 lights into the fixed GPU pool
   * so NUM_POINT_LIGHTS & NUM_SPOT_LIGHTS remain permanently constant (0 shader recompiles!).
   */
  _updateFloorSpatialLightBudget(dtSec, {
    currentFloor = 1,
    activeFlight = null,
    activeBuilding = 'main',
    inElevator = false,
    inExtElevator = false,
    inNullElevator = false,
    doorOpenMap = {},
    propStates = {},
    playerX = 1.6,
    playerZ = 5.8,
  } = {}) {
    const safeProps = propStates || {};
    const safeDoors = doorOpenMap || {};
    const elv = this.house.elevator;
    const elvStop = elv ? elv.currentStopFloor : -2;
    const elvOpenHere = Boolean(elv && elv.currentStopFloor === currentFloor && elv.doorProgress > 0.15);
    const nearCompound = Math.hypot(playerX - 1.5, playerZ - 4.5) < 85.0;
    const nearVillage = currentFloor === 1 && !inElevator && Math.hypot(playerX - VILLAGE.centerX, playerZ - VILLAGE.centerZ) < 95.0;
    const b3NearSet = (currentFloor === -2 && activeBuilding === 'main' && !inElevator)
      ? this._getNearestB3LightSet(playerX, playerZ, 5)
      : null;
    const villageNearSet = nearVillage ? this._getNearestVillageLightSet(playerX, playerZ, 5) : null;
    const nullShaftX = NULL_ELEVATOR?.shaft?.cx ?? -25.0;
    const nullShaftZ = NULL_ELEVATOR?.shaft?.cz ?? NULL_EREA.originZ;
    const blend = Math.max(0, Math.min(1, dtSec * 7.0));

    for (const entry of this.house.interiorLights) {
      entry.light.visible = false;
      if (entry.name === 'Tatami_Lantern' && !safeProps.lantern_1f) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }
      if (entry.name === 'Study_Desk' && !safeProps.lamp_study) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }
      if (entry.name === '5F_Studio_Drafting' && safeProps.lamp_5f_drafting === false) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }
      if (entry.name === '5F_Conservatory_Lamp' && safeProps.lamp_5f_conservatory === false) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }
      if (entry.name === '6F_Hearth_Fire' && safeProps.fireplace_6f === false) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }
      if (entry.name === 'Attic_Lantern' && !safeProps.lantern_attic) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }
      if (entry.name === 'Annex_Cafe_Lamp' && safeProps.lamp_annex_cafe === false) {
        entry.light.intensity = 0;
        entry._poolActive = false;
        continue;
      }

      const b = entry.light.userData?.building
        || (entry.zone === 'garage' || entry.zone === 'armor' || entry.zone === 'ext_elv' || entry.zone === 'null_hangar' || entry.zone === 'null_elv' || entry.zone === 'k11' || entry.zone === 'null_force' || entry.zone === 'hyper_station' || entry.zone === 'hyper_elv' || entry.zone === 'hyper_pod' ? entry.zone : 'main');
      let weight = 0.0;

      if (b === 'hyper_pod') {
        const pod = this.house.hyperPodSystem?.pod;
        const nearPod = pod && Math.hypot(playerX - pod.x, playerZ - pod.z) < 22.0;
        if (activeBuilding === 'hyper_pod' || (currentFloor === -60 && nearPod)) weight = 1.0;
      } else if (b === 'hyper_station') {
        const isHomeLight = entry.name.includes('hyper_home');
        const st = isHomeLight ? HYPER_HOME_STATION : HYPER_NULL_STATION;
        if (currentFloor === -60 && Math.hypot(playerX - st.cx, playerZ - st.cz) < 42.0) weight = 1.0;
      } else if (b === 'hyper_elv') {
        const isHomeLight = entry.name.includes('hyper_home');
        const st = isHomeLight ? HYPER_HOME_STATION : HYPER_NULL_STATION;
        const dElv = Math.hypot(playerX - st.cx, playerZ - st.cz);
        if (dElv < 16.0 && (entry.floor === 1 ? currentFloor === 1 || dElv < 5.0 : true)) weight = 1.0;
      } else if (b === 'null_hangar') {
        const nearNull = Math.hypot(playerX - NULL_EREA.originX, playerZ - NULL_EREA.originZ) < 95.0;
        if (nearNull && (currentFloor === -40 || activeBuilding === 'null_hangar')) weight = 1.0;
        else if (nearNull && activeBuilding === 'k11') weight = 0.85;
        else if (nearNull && this.house.nullErea && !this.house.nullErea.silo.isRoofSealed()) weight = 0.72;
      } else if (b === 'null_elv') {
        if (inNullElevator || Math.hypot(playerX - nullShaftX, playerZ - nullShaftZ) < 14.0) weight = 1.0;
      } else if (b === 'k11') {
        const kp = this.house.airshipK11?.pose;
        const nearK11 = kp && Math.hypot(playerX - kp.cx, playerZ - kp.cz) < 24.0;
        if (activeBuilding === 'k11') weight = 1.0;
        else if (nearK11) weight = 0.65;
      } else if (b === 'null_force') {
        const nfp = this.house.nullForce?.pose;
        const nearNf = nfp && Math.hypot(playerX - nfp.cx, playerZ - nfp.cz) < 14.0;
        if (activeBuilding === 'null_force') weight = 1.0;
        else if (nearNf) weight = 0.55;
      } else if (b === 'village') {
        if (villageNearSet && villageNearSet.has(entry.name)) {
          weight = 1.0;
        }
      } else if (b === 'elevator') {
        // Elevator cab interior LED ceiling light: glows whenever player is inside cab OR doors are open on player's floor!
        if (inElevator) weight = 1.0;
        else if (activeBuilding === 'main' && currentFloor <= 1 && (elvOpenHere || currentFloor === elvStop)) weight = 0.85;
      } else if (b === 'ext_elv') {
        if (inExtElevator) weight = 1.0;
        else if (currentFloor === 7 || (currentFloor === 1 && playerX > -4.5 && playerX < 1.5 && playerZ > -1.5 && playerZ < 4.5)) weight = 0.85;
      } else if (b === 'armor') {
        if (activeBuilding === 'armor') weight = 1.0;
      } else if (b === 'garage') {
        if (activeBuilding === 'garage' || activeBuilding === 'container') weight = 1.0;
        else if (activeBuilding === 'courtyard' && currentFloor === 1 && playerX > 6.5 && playerX < 25.0 && playerZ > -14.0 && playerZ < 18.0) {
          weight = (safeDoors['DG-N'] || safeDoors['DG-S'] || safeDoors['DG-W']) ? 0.90 : 0.45;
        }
      } else if (inElevator) {
        if (b === 'main' && entry.floor === currentFloor && (entry.zone === 'north' || entry.zone === 'elv' || entry.zone === 'studio' || entry.zone === 'living')) {
          weight = elvOpenHere ? 0.95 : 0.35;
        }
      } else if (b === 'both') {
        weight = nearCompound ? (currentFloor === 1 ? 1.0 : (currentFloor === 2 ? 0.35 : 0.0)) : 0.0;
      } else if (activeBuilding === 'courtyard') {
        const keiDoorOpen = Boolean(safeDoors['DK-L'] || safeDoors['DK-R'] || safeDoors['DK-D']);
        if (b === 'kei' && keiDoorOpen) {
          weight = 0.90; // Authentic automatic dome light when opening Kei-Van cargo doors!
        } else if (nearCompound && entry.floor === 1 && entry.zone === 'exterior') {
          weight = 1.0;
        } else if (nearCompound && !keiDoorOpen && entry.floor === 1 && b === 'main' && entry.zone === 'ldk') {
          weight = 0.42;
        }
      } else if (b === activeBuilding) {
        if (entry.floor === currentFloor) {
          if (b3NearSet && b === 'main' && entry.floor === -2) {
            weight = b3NearSet.has(entry.name) ? 1.0 : 0.0;
          } else {
            weight = 1.0;
          }
        } else if (b === 'camper' && entry.zone === 'mid') {
          weight = 0.72;
        } else if (b === 'camper' && currentFloor === 1 && entry.floor === 2) {
          weight = 0.30;
        } else if (activeFlight === 'st_b2' && (entry.floor === 0 || entry.floor === -1)) {
          weight = entry.zone === 'studio' || entry.zone === 'north' || entry.zone === 'south' ? 0.72 : 0.25;
        } else if (activeFlight === 'st_b3' && (entry.floor === -1 || entry.floor === -2)) {
          weight = entry.zone === 'studio' || entry.zone === 'bedroom' || entry.zone === 'living' ? 0.72 : 0.25;
        } else if (typeof activeFlight === 'number' && (entry.floor === activeFlight || entry.floor === activeFlight + 1)) {
          weight = entry.zone === 'north' || entry.zone === 'ldk' || entry.zone === 'main' || entry.zone === 'sanctuary' || entry.zone === 'south' || entry.zone === 'exterior' ? 0.65 : 0.12;
        } else if (currentFloor > 0 && entry.floor > 0 && Math.abs(entry.floor - currentFloor) === 1 && entry.zone === 'north') {
          weight = 0.20;
        }
      } else if (nearCompound && currentFloor === 1 && entry.floor === 1 && entry.zone === 'exterior' && b !== 'storage' && b !== 'camper' && b !== 'kei') {
        weight = 0.55;
      }

      const targetInt = entry.baseInt * weight;
      entry.light.intensity += (targetInt - entry.light.intensity) * blend;
      if (entry.light.intensity < 0.002 && targetInt === 0) entry.light.intensity = 0;
      entry._poolActive = entry.light.intensity > 0.025;
    }

    this._syncGpuLightPools(playerX, playerZ);
  }

  dispose() {
    if (this.scene) {
      for (let i = 0; i < this.pointPool.length; i++) {
        this.scene.remove(this.pointPool[i]);
      }
      for (let i = 0; i < this.spotPool.length; i++) {
        const sp = this.spotPool[i];
        if (sp.target) this.scene.remove(sp.target);
        this.scene.remove(sp);
      }
    }
    this.pointPool.length = 0;
    this.spotPool.length = 0;
    this.virtualHeadlights.length = 0;
  }

  getTelemetry() {
    const info = this.renderer.info;
    const safeEma = Number.isFinite(this.emaFrameMs) ? Math.max(1, this.emaFrameMs) : 16.67;
    const dom = this.renderer.domElement;
    const drawPixels = dom ? (dom.width * dom.height) : 0;
    return {
      fps: Math.round(1000 / safeEma),
      frameMs: safeEma.toFixed(1),
      targetHz: this.detectedHz,
      scale: this.renderer.getPixelRatio().toFixed(2),
      resolutionPreset: this.resolutionPreset,
      frameInterp: this.isFrameInterpActive(),
      simHz: Math.round(this.interpTelemetry.simHz || 30),
      interpRatio: Number((this.interpTelemetry.ratio || 1.0).toFixed(2)),
      surfaceSuper: this.surfaceSuper,
      devLite: this.devLite,
      drawCalls: (this.postfx && this.postfx.lastMainCalls) ? this.postfx.lastMainCalls : info.render.calls,
      triangles: (this.postfx && this.postfx.lastMainTris) ? this.postfx.lastMainTris : info.render.triangles,
      drawPixels,
      activeLights: this.activePointLightCount,
      shadowRate: this.lastShadowRate,
    };
  }
}
