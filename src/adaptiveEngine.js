/**
 * INNOVATIONS 2 & 5: POCO F7 (Adreno 825 / 120Hz) Dynamic Resolution Scaler (DRS),
 * Demand-Driven Shadow Scheduler, and 6-Level Spatial Portal Light-Budget Culler (B1F..RF).
 */

import { VILLAGE } from './villageData.js';
import { NULL_EREA, NULL_ELEVATOR } from './airshipData.js';
import { HYPER_HOME_STATION, HYPER_NULL_STATION } from './hyperPodData.js';

const DRS_STEPS = [0.85, 1.0, 1.25, 1.5, 1.75, 2.0];

export class AdaptiveMobileEngine {
  constructor(renderer, postfx, house) {
    this.renderer = renderer;
    this.postfx = postfx;
    this.house = house;

    this.surfaceSuper = false;
    this.baseMaxPR = Math.min(window.devicePixelRatio || 1, 2.0);
    this.maxPR = this.baseMaxPR;
    this.stepIdx = this._findStepForPR(Math.min(this.maxPR, 1.5));

    this.emaFrameMs = 8.33;
    this.detectedHz = 120;
    this.targetFrameMs = 8.8;
    this.sampleCount = 0;
    this.steadySamples = 0;
    this.fastFrameStreak = 0;
    this.cooldownFrames = 0;
    this.shadowUpdatesThisSec = 0;
    this.shadowSecTimer = 0;
    this.lastShadowRate = 0;

    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this._applyPixelRatio();
  }

  _findStepForPR(targetPR) {
    const idx = DRS_STEPS.findIndex((s) => s >= targetPR);
    return idx >= 0 ? idx : DRS_STEPS.length - 1;
  }

  setSurfaceSuper(enabled) {
    this.surfaceSuper = Boolean(enabled);
    const nativeDpr = window.devicePixelRatio || 1;
    this.baseMaxPR = Math.min(nativeDpr, 2.0);
    this.maxPR = this.surfaceSuper
      ? Math.min(Math.max(nativeDpr, 1.1) * 1.1, 2.4)
      : this.baseMaxPR;
    if (this.surfaceSuper) {
      this.stepIdx = DRS_STEPS.length - 1;
    } else {
      // Restore stepIdx cleanly to fit baseMaxPR instead of staying pinned at 2.0
      this.stepIdx = this._findStepForPR(Math.min(this.baseMaxPR, 1.5));
    }
    this._applyPixelRatio();
    if (this.postfx && this.postfx.setSurfaceSuper) {
      this.postfx.setSurfaceSuper(this.surfaceSuper);
    }
    this.markShadowsDirty();
  }

  _applyPixelRatio() {
    const baseScale = DRS_STEPS[this.stepIdx];
    const targetPR = this.surfaceSuper ? Math.min(baseScale * 1.1, this.maxPR) : Math.min(baseScale, this.maxPR);
    this.renderer.setPixelRatio(targetPR);
    if (this.postfx) this.postfx.resize();
  }

  markShadowsDirty() {
    this.renderer.shadowMap.needsUpdate = true;
    this.shadowUpdatesThisSec++;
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
      if (this._isPropLightForcedOff(entry.name, propStates)) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }
      const b = entry.light.userData?.building
        || (entry.zone === 'garage' || entry.zone === 'armor' || entry.zone === 'ext_elv' || entry.zone === 'null_hangar' || entry.zone === 'null_elv' || entry.zone === 'k11' || entry.zone === 'hyper_station' || entry.zone === 'hyper_elv' || entry.zone === 'hyper_pod' ? entry.zone : 'main');
      if (b === 'hyper_pod') {
        const activeHP = activeBuilding === 'hyper_pod' || floorIdx === -60;
        entry.light.intensity = activeHP ? entry.baseInt : 0;
        entry.light.visible = activeHP;
        continue;
      }
      if (b === 'hyper_station') {
        const isHomeLight = entry.name.includes('hyper_home');
        const st = isHomeLight ? HYPER_HOME_STATION : HYPER_NULL_STATION;
        const activeHS = floorIdx === -60 && Math.hypot(playerX - st.cx, playerZ - st.cz) < 42.0;
        entry.light.intensity = activeHS ? entry.baseInt : 0;
        entry.light.visible = activeHS;
        continue;
      }
      if (b === 'hyper_elv') {
        const isHomeLight = entry.name.includes('hyper_home');
        const st = isHomeLight ? HYPER_HOME_STATION : HYPER_NULL_STATION;
        const activeHE = Math.hypot(playerX - st.cx, playerZ - st.cz) < 18.0;
        entry.light.intensity = activeHE ? entry.baseInt : 0;
        entry.light.visible = activeHE;
        continue;
      }
      if (b === 'null_hangar') {
        const nearNull = Math.hypot(playerX - NULL_EREA.originX, playerZ - NULL_EREA.originZ) < 95.0;
        const activeNH = nearNull && (floorIdx === -40 || activeBuilding === 'null_hangar' || activeBuilding === 'k11');
        entry.light.intensity = activeNH ? entry.baseInt : 0;
        entry.light.visible = activeNH;
        continue;
      }
      if (b === 'null_elv') {
        const nearNullElv = inNullElevator || Math.hypot(playerX - nullShaftX, playerZ - nullShaftZ) < 14.0;
        entry.light.intensity = nearNullElv ? entry.baseInt : 0;
        entry.light.visible = nearNullElv;
        continue;
      }
      if (b === 'k11') {
        const activeK11 = activeBuilding === 'k11';
        entry.light.intensity = activeK11 ? entry.baseInt : 0;
        entry.light.visible = activeK11;
        continue;
      }
      if (b === 'armor') {
        const activeArmor = activeBuilding === 'armor';
        entry.light.intensity = activeArmor ? entry.baseInt : 0;
        entry.light.visible = activeArmor;
        continue;
      }
      if (b === 'village') {
        const activeV = Boolean(villageNearSet && villageNearSet.has(entry.name));
        entry.light.intensity = activeV ? entry.baseInt : 0;
        entry.light.visible = activeV;
        continue;
      }
      if (b === 'elevator') {
        const activeElv = inElevator || (activeBuilding === 'main' && floorIdx <= 1 && (floorIdx === elvStop));
        entry.light.intensity = activeElv ? entry.baseInt : 0;
        entry.light.visible = activeElv;
        continue;
      }
      if (b === 'ext_elv') {
        const activeExtElv = inExtElevator || (floorIdx === 1 && activeBuilding === 'courtyard') || floorIdx === 7;
        entry.light.intensity = activeExtElv ? entry.baseInt : 0;
        entry.light.visible = activeExtElv;
        continue;
      }
      if (inElevator) {
        const activeNear = b === 'main' && entry.floor === floorIdx && (entry.zone === 'north' || entry.zone === 'elv' || entry.zone === 'studio' || entry.zone === 'living');
        entry.light.intensity = activeNear ? entry.baseInt * 0.9 : 0;
        entry.light.visible = activeNear;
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
      entry.light.visible = active;
    }
  }

  update(dtMs, dtSec, context = {}) {
    const safeDtMs = Number.isFinite(dtMs) ? Math.max(1.0, Math.min(50, dtMs)) : 16.67;
    const safeDtSec = Number.isFinite(dtSec) ? Math.max(0.0, Math.min(0.1, dtSec)) : (safeDtMs * 0.001);
    if (!Number.isFinite(this.emaFrameMs)) this.emaFrameMs = 16.67;

    this.sampleCount++;
    // Exclude initial shader-compile hitch frames (>40ms) from EMA & refresh-rate classification
    if (safeDtMs < 40.0 || this.steadySamples >= 45) {
      this.emaFrameMs = this.emaFrameMs * 0.92 + safeDtMs * 0.08;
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
    } else if (this.steadySamples > 60) {
      const nextStepScale = this.stepIdx < DRS_STEPS.length - 1
        ? DRS_STEPS[this.stepIdx + 1] * (this.surfaceSuper ? 1.1 : 1.0)
        : Infinity;
      const curEffectivePR = Math.min(DRS_STEPS[this.stepIdx] * (this.surfaceSuper ? 1.1 : 1.0), this.maxPR);
      if (this.emaFrameMs > this.targetFrameMs * 1.18 && this.stepIdx > 0) {
        this.stepIdx--;
        this._applyPixelRatio();
        this.cooldownFrames = 55;
      } else if (
        this.emaFrameMs < this.targetFrameMs * 0.72 &&
        this.stepIdx < DRS_STEPS.length - 1 &&
        Math.min(nextStepScale, this.maxPR) > curEffectivePR + 0.01
      ) {
        this.stepIdx++;
        this._applyPixelRatio();
        this.cooldownFrames = 90;
      }
    }

    if (context.anyDoorAnimating || (context.flashlightOn && context.cameraMoved)) {
      this.markShadowsDirty();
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
   * Strictly keeps <= 6–7 interior point lights active on the GPU at any instant on POCO F7!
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
      if (entry.name === 'Tatami_Lantern' && !safeProps.lantern_1f) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }
      if (entry.name === 'Study_Desk' && !safeProps.lamp_study) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }
      if (entry.name === '5F_Studio_Drafting' && safeProps.lamp_5f_drafting === false) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }
      if (entry.name === '5F_Conservatory_Lamp' && safeProps.lamp_5f_conservatory === false) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }
      if (entry.name === '6F_Hearth_Fire' && safeProps.fireplace_6f === false) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }
      if (entry.name === 'Attic_Lantern' && !safeProps.lantern_attic) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }
      if (entry.name === 'Annex_Cafe_Lamp' && safeProps.lamp_annex_cafe === false) {
        entry.light.intensity = 0;
        entry.light.visible = false;
        continue;
      }

      const b = entry.light.userData?.building
        || (entry.zone === 'garage' || entry.zone === 'armor' || entry.zone === 'ext_elv' || entry.zone === 'null_hangar' || entry.zone === 'null_elv' || entry.zone === 'k11' || entry.zone === 'hyper_station' || entry.zone === 'hyper_elv' || entry.zone === 'hyper_pod' ? entry.zone : 'main');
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
      entry.light.visible = entry.light.intensity > 0.025;
    }
  }

  getTelemetry() {
    const info = this.renderer.info;
    const activeLights = this.house.interiorLights.filter((l) => l.light.visible).length;
    const safeEma = Number.isFinite(this.emaFrameMs) ? Math.max(1, this.emaFrameMs) : 16.67;
    return {
      fps: Math.round(1000 / safeEma),
      frameMs: safeEma.toFixed(1),
      targetHz: this.detectedHz,
      scale: this.renderer.getPixelRatio().toFixed(2),
      surfaceSuper: this.surfaceSuper,
      drawCalls: (this.postfx && this.postfx.lastMainCalls) ? this.postfx.lastMainCalls : info.render.calls,
      triangles: (this.postfx && this.postfx.lastMainTris) ? this.postfx.lastMainTris : info.render.triangles,
      activeLights,
      shadowRate: this.lastShadowRate,
    };
  }
}
