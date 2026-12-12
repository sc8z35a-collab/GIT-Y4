import * as THREE from 'three';
import { updateVehicleReflections } from './vehicleExterior.js';
import { buildHouse3D } from './buildHouse3d.js';
import { createVolumetricAtmosphere } from './volumetricAtmosphere.js';
import { SinglePassPostFX } from './postfx.js';
import { AdaptiveMobileEngine } from './adaptiveEngine.js';
import { SpatialForestAudio } from './audioEngine.js';
import {
  initTextureLoader,
  setTexturesDevLiteMode,
  flushTextureUploadQueue,
  prioritizeTexturesForObject,
  registerStaticTextureForPreload,
  getTextureQueueStats,
} from './textures.js';
import {
  isDevLiteActive,
  setDevLiteActive,
  DevLiteMaterialSwapper,
} from './devLiteMode.js';
import {
  FLOORS, HOUSE, ANNEX, ANNEX_FLOORS, getAnnexAtticCeilingY,
  STORAGE, STORAGE_FLOORS, CAMPER, CAMPER_SHEETS, KEI, KEI_PLAN, SHEET_OFFSETS, getAtticCeilingY,
  ELEVATOR, STAIR_B1_B2, STAIR_B2_B3, FLOOR_B2F, FLOOR_B3F, FLOOR_B4F, getFloorByPhysicalIndex,
  GARAGE, GARAGE_PLAN, ARMOR_CAMPER, ARMOR_CAMPER_PLAN, TOW_CONTAINER, TOW_CONTAINER_PLAN, EXT_ELEVATOR,
  NULL_EREA, NULL_ELEVATOR, NULL_HANGAR_PLAN, AIRSHIP_K11, AIRSHIP_K11_PLAN,
} from './planData.js';
import { TERRENO_WORLD, TERRENO_LANDMARKS, evalMainRiver, evalRegionWeights } from './terreno/terrenoConfig.js';
import { evalClosestTributary } from './terreno/terrenoGeomorphology.js';
import { AUTOPILOT_WAYPOINTS } from './terreno/terrenoAutopilot.js';
import {
  VILLAGE, VILLAGE_VEHICLE_OBSTACLES, isInsideVillagePaving, queryVillageHouseAt, isInVillagePrecinct,
} from './villageData.js';
import {
  vehicleLocalToWorld3D,
  worldToVehicleLocal3D,
  evalTiltedCabinFloorY,
  evalCharacterSlopePhysics,
  evalExactTrunkAtHeight,
} from './physics/realEngine.js';
import { NULL_FORCE, buildNullForceScenicLocations } from './nullForceData.js';
import {
  HYPER_ELEVATOR_SPEC,
  HYPER_HOME_STATION,
  HYPER_NULL_STATION,
  HYPER_POD_LINE,
  HYPER_POD,
  getHyperSectorLabelJp,
} from './hyperPodData.js';
import { createBioWalkerNpcSystem } from './npc/bioWalkerSim.js';
import { createCrowd300System } from './npc/crowd300System.js';
import { createWildlife2500System } from './npc/wildlife2500System.js';
import { createPartnerApexSystem } from './npc/partnerApexSystem.js';
import { createRemoteAiBridge } from './npc/remoteAiBridge.js';
import { createRenoLegionSystem } from './npc/renoLegionSystem.js';
import { createColabOvermindSystem } from './npc/colabOvermindSystem.js';
import { createColabWildlifeSystem } from './npc/colabWildlifeSystem.js';
import { createColabVehiclesSystem } from './npc/colabVehiclesSystem.js';
import { createColabLlmBrainSystem, parseJapaneseNpcDirective } from './npc/colabLlmBrainSystem.js';
import { createAeroHunterPolicy, scanTerrainRadar24 } from './terreno/neuralAeroHunterPolicy.js';
import { NullFireEntity, NULL_FIRE_CONFIG } from './nullFireEntity.js';
import {
  buildStaticWorldColliders,
  buildNullFireVehicleDescriptors,
  testPlayerCapsuleVsEllipsoid,
} from './nullFirePhysics.js';

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _input = new THREE.Vector3();
const _zero = new THREE.Vector3(0, 0, 0);
const _lookDir = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _flashWorldPos = new THREE.Vector3();
const _flashWorldDir = new THREE.Vector3();
const _tmpWorldPos = new THREE.Vector3();
const _EMPTY_CHILDREN = [];
const _TEX_MAT_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'aoMap', 'lightMap'];

function _fnv1aHash(str) {
  if (!str) return 0;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function _makeShaderWarmupSig(obj, mat) {
  if (!mat) return null;
  const geo = obj.geometry;
  const hasUv = Boolean(geo?.attributes?.uv);
  const hasCol = Boolean(geo?.attributes?.color);
  const hasNrm = Boolean(geo?.attributes?.normal);
  const hasTan = Boolean(geo?.attributes?.tangent);
  const customKey = typeof mat.customProgramCacheKey === 'function' ? mat.customProgramCacheKey() : '';
  const obcHash = mat.onBeforeCompile ? _fnv1aHash(mat.onBeforeCompile.toString()) : 0;
  if (mat.isShaderMaterial || mat.isRawShaderMaterial) {
    return [
      'SHD',
      mat.type,
      _fnv1aHash(mat.vertexShader || ''),
      _fnv1aHash(mat.fragmentShader || ''),
      mat.side,
      mat.transparent ? 1 : 0,
      mat.fog ? 1 : 0,
      mat.toneMapped === false ? 0 : 1,
      obj.isInstancedMesh ? 1 : 0,
      obj.isPoints ? 1 : 0,
      obj.isLine ? 1 : 0,
      customKey,
    ].join('|');
  }
  return [
    mat.type,
    mat.side,
    mat.transparent ? 1 : 0,
    mat.alphaTest > 0 ? 1 : 0,
    mat.flatShading ? 1 : 0,
    mat.vertexColors ? 1 : 0,
    mat.fog ? 1 : 0,
    mat.toneMapped === false ? 0 : 1,
    mat.dithering ? 1 : 0,
    mat.map ? 1 : 0,
    mat.normalMap ? 1 : 0,
    mat.roughnessMap ? 1 : 0,
    mat.metalnessMap ? 1 : 0,
    mat.emissiveMap ? 1 : 0,
    mat.alphaMap ? 1 : 0,
    mat.bumpMap ? 1 : 0,
    mat.aoMap ? 1 : 0,
    mat.lightMap ? 1 : 0,
    mat.envMap ? 1 : 0,
    mat.clearcoat > 0 ? 1 : 0,
    mat.transmission > 0 ? 1 : 0,
    mat.sheen > 0 ? 1 : 0,
    mat.iridescence > 0 ? 1 : 0,
    mat.sizeAttenuation === false ? 0 : 1,
    mat.depthWrite ? 1 : 0,
    mat.blending,
    obj.isInstancedMesh ? 1 : 0,
    obj.instanceColor ? 1 : 0,
    obj.receiveShadow ? 1 : 0,
    obj.castShadow ? 1 : 0,
    obj.isPoints ? 1 : 0,
    obj.isLine ? 1 : 0,
    obj.isSprite ? 1 : 0,
    hasUv ? 1 : 0,
    hasCol ? 1 : 0,
    hasNrm ? 1 : 0,
    hasTan ? 1 : 0,
    customKey,
    obcHash,
  ].join('|');
}

function _wrapAnglePi(angle) {
  if (!Number.isFinite(angle)) return 0;
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function _evalRiverChannelDepth(wx, wz, terrY, widthScale = 1.15) {
  if (!Number.isFinite(wx) || !Number.isFinite(wz) || !Number.isFinite(terrY)) return 0;
  const rv = evalMainRiver(wz);
  if (!rv || !Number.isFinite(rv.x) || !Number.isFinite(rv.waterY)) return 0;
  const halfW = (Number.isFinite(rv.halfWidth) ? rv.halfWidth : 12.0) * widthScale;
  if (Math.abs(wx - rv.x) > halfW) return 0;
  return Math.max(0, rv.waterY - terrY);
}

// Exact Ground-Level Static Building World AABBs for Movable Vehicles (ZERO invisible air under high balconies!)
const STATIC_VEHICLE_OBSTACLES = [
  { minX: 0.00, maxX: 5.02, minZ: 0.00, maxZ: 10.02 },    // Main Tower ground walls
  { minX: -1.58, maxX: 0.02, minZ: 0.32, maxZ: 1.88 },    // Exterior Attic Express Elevator (ELV-EXT) steel shaft
  { minX: 0.00, maxX: 2.22, minZ: -1.25, maxZ: 0.02 },    // Main Tower north entry porch
  { minX: 0.02, maxX: 4.98, minZ: 10.00, maxZ: 11.35 },   // Main Tower south engawa deck
  { minX: 5.00, maxX: 5.38, minZ: 2.24, maxZ: 3.06 },     // East outdoor AC condenser only
  { minX: -7.62, maxX: -2.58, minZ: 0.98, maxZ: 9.02 },   // Neighbor Annex exact ground footprint (excludes high 3F balconies!)
  { minX: -4.75, maxX: -2.58, minZ: 0.15, maxZ: 1.00 },   // Neighbor Annex north entry step
  { minX: 6.58, maxX: 9.42, minZ: -1.22, maxZ: 0.84 },    // Concrete Warehouse + exterior stair ground footprint
  {
    minX: HYPER_HOME_STATION.pavilion.minX - 0.1,
    maxX: HYPER_HOME_STATION.pavilion.maxX + 0.1,
    minZ: HYPER_HOME_STATION.pavilion.minZ - 0.1,
    maxZ: HYPER_HOME_STATION.pavilion.maxZ + 0.1,
  },
  {
    minX: HYPER_NULL_STATION.pavilion.minX - 0.1,
    maxX: HYPER_NULL_STATION.pavilion.maxX + 0.1,
    minZ: HYPER_NULL_STATION.pavilion.minZ - 0.1,
    maxZ: HYPER_NULL_STATION.pavilion.maxZ + 0.1,
  },
];
const LANTERN_OBSTACLES = [
  { x: -2.25, z: 0.25, r: 0.30 },
  { x: -2.25, z: 5.10, r: 0.30 },
];

export class FirstPersonHouseExplorer {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    // Multi-Unit Forest Compound + Deep Basement Expansion + Giant Garage + Armor Camper + NULL EREA Silo-40 & Airship K-11:
    this.currentFloor = HOUSE.spawnFloor; // 1 (1F LDK)
    this.activeFlight = null;
    this.activeBuilding = 'main'; // 'main' | 'annex' | 'storage' | 'camper' | 'kei' | 'garage' | 'armor' | 'container' | 'null_hangar' | 'k11' | 'courtyard'
    this.activeStairBuilding = 'main'; // 'main' | 'annex' | 'storage' | 'camper'
    this.inElevator = false;
    this.nearElevator = false;
    this.inExtElevator = false;
    this.nearExtElevator = false;
    this.inNullElevator = false;
    this.nearNullElevator = false;
    this.onNullLift = false;
    this.inHyperHomeElv = false;
    this.nearHyperHomeElv = false;
    this.inHyperNullElv = false;
    this.nearHyperNullElv = false;
    this.inHyperPod = false;
    this._lastSyncedPodX = null;
    this._lastSyncedPodZ = null;
    this._lastHyperPodHudSig = '';
    this.lastElvHudSig = '';
    this.playerPos = new THREE.Vector3(1.62, 0.0, 6.25);
    this.playerVel = new THREE.Vector3();
    this.floorY = 0.0;
    this.eyeHeight = 1.56;
    this.targetEyeHeight = 1.56;
    this.crouching = false;
    this.playerRadius = 0.20;

    // Natural terrain auto-jump & steep-cliff slip physics
    this.jumpOffset = 0.0;
    this.jumpVelY = 0.0;
    this.autoJumpCooldown = 0.0;
    this.autoDoorsReadyTimer = 0.55;

    this.drivingVehicle = null; // null | 'camper' | 'kei' | 'armor' | 'k11' | 'null_force'
    this.driveCamMode = 'cockpit'; // 'cockpit' | 'hood' | 'chase'
    this.k11ClimbInput = 0; // -1 descend, 0 hold, +1 climb (touch HUD buttons)
    this.vehJetClimbInput = 0; // -1 descend, 0 hold, +1 climb (ground-vehicle jet flight touch HUD)
    this.nfClimbInput = 0; // -1 descend, 0 hold, +1 climb (null force free flight touch HUD)
    this.bumpCooldown = 0;
    this.vehicleBlockedTimer = 0;

    // Autonomous Navigation State (KEI-340, CAMPER-75, ARMOR-155, & Flagship Airship K-11!)
    this.autopilotRoutes = { kei: null, camper: null, armor: null, k11: null };
    this.selectedAutopilotVehicle = 'camper';
    this.jetFlightPermitted = false;
    this.stormEnabled = false;

    this.cameraSensitivity = 1.0;
    this.surfaceSuper = false;

    this.yaw = Math.PI - 0.24;
    this.pitch = -0.04;
    this.prevCamX = 0;
    this.prevCamZ = 0;
    this.prevYaw = 0;
    this.prevPitch = 0;

    this.bobPhase = 0;
    this.bobAmount = 0;
    this.prevBobSin = 0;

    this.keys = new Set();
    this.virtualMove = { x: 0, z: 0, sprint: false };
    this.isLocked = false;
    this.isDragging = false;
    this.dragMoved = 0;
    this.lastMouse = { x: 0, y: 0 };

    this.flashlightOn = false;
    this.mapOpen = false;
    this.mapMode = '2d'; // '2d' | '3d'
    this.map3d = null;
    this.telemetryTimer = 0.25;
    this._prevLightning = 0;
    this._prevBridgeJointTime = 0;
    this._prevSuspHitTime = 0;
    this._prevLandslideRumbleTime = 0;
    this._prevK11Airborne = false;
    this._prevWeatherLightning = 0;
    this._prevRiderAutoEngine = false;
    this._baseNorthMoonIntensity = 0.45;
    this._deepDynamicGroup = null;
    this.disposed = false;
    this._contextLost = false;
    this._boundListeners = [];

    this.devLiteMode = isDevLiteActive();
    this._devLiteSwapper = new DevLiteMaterialSwapper();
    this._lastRaycastTs = 0;
    this._cachedAim = null;
    this._lastRenderTs = 0;
    this._lastCullTs = 0;
    this._lastCullFloor = null;
    this._lastCullBldg = null;
    this._forceDevLiteRender = true;
    this._propById = new Map();
    this._doorById = new Map();
    this._baseHemiIntensity = 0.22;

    // Paranormal Entity 「null fire」 & Player 2-Hit Lethality State
    this.playerDead = false;
    this.playerDeathAnim = 0.0;
    this.nullFireCamShake = 0.0;
    this._nullFirePlayerPos = { x: 0, y: 0, z: 0 };
    this._nullFirePlayerVel = { x: 0, y: 0, z: 0 };

    this._initRenderer();
    this._initScene();
    this._initDarkForestLighting();

    this.house = buildHouse3D(this.scene, this.renderer, this.callbacks.prebakedGeomorph || null);
    this.terreno = this.house.terreno;
    this._rebuildInteractableMaps();
    this.atmosphere = this.devLiteMode ? null : createVolumetricAtmosphere(this.scene);
    this._initFlashlight();
    this.postfx = new SinglePassPostFX(this.renderer);
    this.adaptive = new AdaptiveMobileEngine(this.renderer, this.postfx, this.house, this.scene);
    this.audio = new SpatialForestAudio();
    if (this.devLiteMode && this.audio.setDevLiteMode) {
      this.audio.setDevLiteMode(true);
    }

    this.nullFire = new NullFireEntity(this.scene);
    // Route null fire crimson light through AdaptiveMobileEngine's fixed GPU PointLight pool (zero shader recompiles!)
    if (this.house && Array.isArray(this.house.exteriorFillLights) && this.nullFire.glowLight) {
      this.nullFire.glowLight.visible = false;
      this.house.exteriorFillLights.push({ name: 'null_fire_glow', light: this.nullFire.glowLight });
    }
    this.nullFireWorldColliders = buildStaticWorldColliders(this.house);
    this.nullFireVehicleDescs = buildNullFireVehicleDescriptors(this.house);
    this._nullFireDynCtx = {
      doors: null,
      vehicles: this.nullFireVehicleDescs,
      boulders: null,
      localCols: null,
      getCollidersNear: null,
      silo: null,
      getTerrainHeight: null,
      playerPos: null,
      inVehicle: false,
      inDeepUnderground: false,
    };

    // BIO-WALKER v1.1 "APEX-BIPED G4 PRO": 3 simultaneous 28-DOF articulated biomechanical walking NPCs
    this.npcSystem = createBioWalkerNpcSystem(this.scene, this.terreno, {
      onFootstep: (npc, nx, nz, intensity, dist) => {
        if (!this.audio || this.audio.muted || this.devLiteMode || dist > 16.0) return;
        if (npc.floor !== this.currentFloor && !(this.currentFloor === 1 && npc.floor === 1)) return;
        const dx = nx - this.playerPos.x;
        const dz = nz - this.playerPos.z;
        const rx = Math.cos(this.yaw);
        const rz = -Math.sin(this.yaw);
        const pan = Math.max(-0.85, Math.min(0.85, (dx * rx + dz * rz) / Math.max(2.5, dist)));
        const atten = Math.max(0.06, Math.pow(1.0 - dist / 16.5, 1.5)) * (0.42 + 0.35 * intensity);
        this.audio.playFootstep(npc.floor === -60 ? 'tile' : 'gravel', { gainScale: atten, pan });
      },
      onShoulderBump: (_npc, amp, dist) => {
        if (!this.audio || this.audio.muted || this.devLiteMode || dist > 4.0) return;
        if (typeof this.audio.playCrouchRustle === 'function') this.audio.playCrouchRustle();
        else this.audio.playFootstep('grass', { gainScale: Math.min(0.9, 0.45 * amp) });
      },
      onVehicleHit: (_npc, spd, dist) => {
        if (!this.audio || this.audio.muted || this.devLiteMode || dist > 24.0) return;
        if (typeof this.audio.playVehicleCollision === 'function') {
          this.audio.playVehicleCollision(Math.min(0.85, 0.25 + spd * 0.04));
        }
      },
    });
    this._npcWorldCtx = {
      playerX: 0,
      playerY: 0,
      playerZ: 0,
      playerInHomeElv: false,
      playerInNullElv: false,
      playerInPod: false,
      hyperPodSystem: this.house.hyperPodSystem || null,
      nullFire: { active: false, x: 0, y: 0, z: 0, vx: 0, vz: 0, speedMs: 0 },
      obstacles: [
        { kind: 'player', x: 0, z: 0, radius: 0.52, speed: 0 },
        { kind: 'vehicle', x: 0, z: 0, radius: 2.8, speed: 0 },
        { kind: 'vehicle', x: 0, z: 0, radius: 3.4, speed: 0 },
        { kind: 'vehicle', x: 0, z: 0, radius: 2.6, speed: 0 },
        { kind: 'vehicle', x: 0, z: 0, radius: 1.9, speed: 0 },
      ],
      playerFloor: 1,
      canRequestVehicleTrip: false,
    };

    // AERO-HUNTER 3D v1.0 ("TRILLIUM-3D") — Unified 3D Flight & Hunter Neural Brain (null force / K-11 / null fire)
    this.aeroHunterPolicy = createAeroHunterPolicy();
    this._aerialRadar24 = new Float32Array(24);
    this._aerialColSoundCd = 0;

    // BIO-WALKER CROWD-300 + CITIZEN-MIND v1.0 — 297 GPU-Instanced Living Citizens (+3 Heroes = 300 Total NPCs!)
    this.crowd300 = createCrowd300System(this.scene, this.terreno, {
      onShoulderBump: (_c, amp, dist) => {
        if (!this.audio || this.audio.muted || this.devLiteMode || dist > 4.0) return;
        if (typeof this.audio.playCrouchRustle === 'function') this.audio.playCrouchRustle();
      },
      onVehicleHit: (_c, spd, dist) => {
        if (!this.audio || this.audio.muted || this.devLiteMode || dist > 22.0) return;
        if (typeof this.audio.playVehicleCollision === 'function') {
          this.audio.playVehicleCollision(Math.min(0.75, 0.20 + spd * 0.035));
        }
      },
      onCabinReaction: (_c, mood, lineJp) => {
        if (mood === 'FALLEN') {
          this._notifyStatus(lineJp, 'warn');
          if (this.audio && !this.audio.muted && !this.devLiteMode && typeof this.audio.playCrouchRustle === 'function') this.audio.playCrouchRustle();
        } else if (mood === 'LURCH' || mood === 'STORM_SCARED') {
          this._notifyStatus(lineJp, 'info');
        }
      },
      onRequestVehicleTrip: (citizen, destHub) => {
        if (this.devLiteMode) return false;
        // Only borrow an idle parked KEI-340 or CAMPER-75 when player is not using it or near its driver seat!
        const candidates = ['kei', 'camper'];
        for (let ci = 0; ci < candidates.length; ci++) {
          const vk = candidates[ci];
          if (this.drivingVehicle === vk || this.autopilotRoutes[vk]) continue;
          const veh = vk === 'kei' ? this.house.kei : this.house.camper;
          if (!veh || !veh.pose) continue;
          const distPlayer = Math.hypot(veh.pose.cx - this.playerPos.x, veh.pose.cz - this.playerPos.z);
          if (distPlayer < 8.5) continue;
          if (typeof this.setAutopilotDestination === 'function') {
            this.setAutopilotDestination(vk, destHub.x, destHub.z, `NPC交易便(${citizen.roleJp}→${destHub.nameJp})`);
            return true;
          }
        }
        return false;
      },
    });
    this.npcChauffeur = {
      active: false,
      vehicleKey: null,
      driverIdx: -1,
      quirk: null,
      destNameJp: '',
      dwellTimer: 0,
    };
    this._vehKinPrev = { vx: 0, vy: 0, vz: 0, yaw: 0, key: null };
    this._lastElapsedSec = 0;

    // WILD-ECOSYSTEM 4500 + WILD-MIND v1.0 — 4,500 SoA Living Animals (10 Draw Calls, < 1ms CPU!)
    this.wildlife2500 = createWildlife2500System(this.scene, this.terreno);

    // CPU #1 Cloud Partner & LAN Offload Bridge (Colab Pro High-RAM CPU #1 24B MoE + Qwen2.5 LLM, or moto g52j LAN)
    this.remoteAiBridge = createRemoteAiBridge({
      onStatusChange: (status) => {
        if (this.callbacks.onRemoteAiStatusChange) this.callbacks.onRemoteAiStatusChange(status);
      },
      onPartnerLlmSpeech: (msg) => {
        if (this.partnerApex?.receiveLlmDirective) this.partnerApex.receiveLlmDirective(msg);
      },
    });

    // Sole Main Partner ("アイラ・GOD") — Pure 60-120 FPS Renderer in Zero-AI Mode (0.00 ms AI on POCO F7!)
    this.partnerApex = createPartnerApexSystem(this.scene, this.terreno, {
      onPartnerShotNullFire: () => {
        if (this.audio && !this.audio.muted && !this.devLiteMode && typeof this.audio.playClick === 'function') {
          this.audio.playClick(true, 'flashlight');
        }
      },
      onPartnerSpeech: (lineJp) => {
        if (this.callbacks.onPartnerSpeech) this.callbacks.onPartnerSpeech(lineJp);
      },
    });

    // Optional LAN Phone Node (OPPO Reno5 A -> +300 Extra Elite Citizens)
    this.renoLegion = createRenoLegionSystem(this.scene, this.terreno, (status) => {
      if (this.callbacks.onRenoLegionStatusChange) this.callbacks.onRenoLegionStatusChange(status);
    });

    // CPU #2 Cloud Offload (Colab Pro High-RAM CPU #2 -> 1,500 Human Civilization + 24B-30B Overmind!)
    this.colabOvermind = createColabOvermindSystem(this.scene, this.terreno, {
      onStatusChange: (status) => {
        if (this.callbacks.onColabOvermindStatusChange) this.callbacks.onColabOvermindStatusChange(status);
      },
      onOvermindEvent: (ev) => {
        if (ev?.textJp) this._notifyStatus(`${ev.titleJp}: ${ev.textJp}`, ev.tone || 'info');
      },
    });

    // CPU #3 Cloud Offload (Colab Pro High-RAM CPU #3 -> 4,500-6,000 Wild Animals + 24B-30B Eco-Apex!)
    this.colabWildlife = createColabWildlifeSystem(this.scene, this.terreno, {
      onStatusChange: (status) => {
        if (this.callbacks.onColabWildlifeStatusChange) this.callbacks.onColabWildlifeStatusChange(status);
      },
      onWildlifeEvent: (ev) => {
        if (ev?.textJp) this._notifyStatus(`🐾 ${ev.textJp}`, 'info');
      },
    });

    // CPU #4 Cloud Offload (Colab Pro High-RAM CPU #4 -> 128 Vehicles + 48 Armed Airships + Autopilot/Null-Fire 24B-30B!)
    this.colabVehicles = createColabVehiclesSystem(this.scene, this.terreno, {
      onStatusChange: (status) => {
        if (this.callbacks.onColabVehiclesStatusChange) this.callbacks.onColabVehiclesStatusChange(status);
      },
      onVehicleEvent: (ev) => {
        if (ev?.textJp) this._notifyStatus(`✈️ ${ev.textJp}`, ev.tone || 'info');
      },
    });

    // CPU #5 Cloud Offload (Colab Pro High-RAM CPU #5 -> Dedicated 51 GB Qwen2.5-14B / 32B Japanese Natural-Language NPC Commander!)
    this.colabLlmBrain = createColabLlmBrainSystem({
      onStatusChange: (status) => {
        if (this.callbacks.onColabLlmBrainStatusChange) this.callbacks.onColabLlmBrainStatusChange(status);
      },
      onDirective: (dir) => {
        this.applyNaturalNpcDirective(dir);
      },
    });

    // 4-Machine Cloud Pure-Renderer Mode (POCO F7 runs ZERO local NPC / Animal / Vehicle-AI processing!)
    let savedZeroAi = true;
    try {
      const rawZ = typeof localStorage !== 'undefined' ? localStorage.getItem('terreno_poco_zero_ai_mode_v1') : null;
      if (rawZ === '0') savedZeroAi = false;
    } catch (_) {}
    this.pocoZeroAiMode = savedZeroAi;
    this._syncPocoZeroAiState();

    // Sync ULTRA-MAX AI caps strictly with SD Frame-Interpolation mode (100% 30FPS AI budget!)
    const initialUltraMax = Boolean(this.adaptive && this.adaptive.isFrameInterpActive());
    if (this.crowd300?.setPerformanceProfile) this.crowd300.setPerformanceProfile({ ultraMax: initialUltraMax });
    if (this.wildlife2500?.setPerformanceProfile) this.wildlife2500.setPerformanceProfile({ ultraMax: initialUltraMax });

    // SD-Only Phase-Split Zero-Degradation Frame Interpolation State (staggered Phase A / Phase B!)
    this._aiInterp = {
      simInterval: 1 / 25, // 25 Hz adaptive (20..30 Hz) -> uses 100% 30FPS AI budget while rendering 40..120 FPS uncapped!
      crowdAccum: 1 / 25,
      wildAccum: 0.5 / 25,
      emaRawDtMs: 16.67,
    };
    this._loopFrameCounter = 0;
    this._forceMapPoseSync = true;
    this._lastPoseFloor = this.currentFloor;
    this._lastPoseBuilding = this.activeBuilding;

    this.house.onZoneLoaded = (zoneKey, built) => {
      this._rebuildInteractableMaps();
      if (zoneKey === 'deepBasement' && built?.root) {
        this._freezeSubtreeMatrices(built.root);
        this.adaptive.registerLazyZoneLights(built.root);
        if (this.devLiteMode) this._devLiteSwapper.applyToSubtree(built.root, true);
        else prioritizeTexturesForObject(built.root, 120);
      } else if (zoneKey === 'village' && built?.root) {
        this._freezeSubtreeMatrices(built.root);
        this.adaptive.registerLazyZoneLights(built.root);
        if (this.devLiteMode) this._devLiteSwapper.applyToSubtree(built.root, true);
        else prioritizeTexturesForObject(built.root, 120);
      } else if (zoneKey === 'nullErea' && built) {
        if (built.nullErea?.root) {
          this._freezeSubtreeMatrices(built.nullErea.root);
          this.adaptive.registerLazyZoneLights(built.nullErea.root);
          if (this.devLiteMode) this._devLiteSwapper.applyToSubtree(built.nullErea.root, true);
          else prioritizeTexturesForObject(built.nullErea.root, 120);
        }
        if (built.airshipK11?.root) {
          this.adaptive.registerLazyZoneLights(built.airshipK11.root, built.airshipK11);
          if (this.devLiteMode) this._devLiteSwapper.applyToSubtree(built.airshipK11.root, true);
          else prioritizeTexturesForObject(built.airshipK11.root, 115);
        }
        if (this.currentFloor === -40 && built.nullErea) {
          this.floorY = built.nullErea.b40Y;
          this._updateCameraTransform(0);
        }
      }
      this.nullFireWorldColliders = buildStaticWorldColliders(this.house);
      this.nullFireVehicleDescs = buildNullFireVehicleDescriptors(this.house);
      if (this._nullFireDynCtx) this._nullFireDynCtx.vehicles = this.nullFireVehicleDescs;
      this._forceDevLiteRender = true;
      this._updateSpatialZoneCulling();
    };

    if (this.terreno && this.terreno.storm) {
      this.terreno.storm.setThunderCallback((distM) => this.audio.playThunder(distM));
    }

    // Snap initial terrain poses for ARMOR-155 & CON-24 cleanly onto level garage slab
    this._applyVehicleTerrainPose(this.house.armorCamper, 'armor');
    this._applyVehicleTerrainPose(this.house.towContainer, 'container');

    // Locked daylight countryside atmosphere
    this.currentTodId = 'day';
    this.lastNear = 0.16;
    this.lastFar = 140000;
    this._lastShadowTargetX = 0.5;
    this._lastShadowTargetZ = 4.5;
    this._lastShadowMoveTime = 0;
    this._applyTimeOfDayLighting(this.terreno.getTimeOfDay());

    this._initEvents();
    this._syncCameraFrustum();
    this._updateCameraTransform(0);
    this._freezeStaticBuildingMatrices();
    if (this.devLiteMode) {
      this._applyDevLiteVisualState(true);
    }
    this._updateSpatialZoneCulling();
    this._initGpuPrewarmer();
    this.adaptive.markShadowsDirty();
    this._startLoop();
  }

  _rebuildInteractableMaps() {
    this._propById.clear();
    for (const p of this.house?.interactiveProps || []) {
      if (p && p.id) this._propById.set(p.id, p);
    }
    this._doorById.clear();
    for (const d of this.house?.interactiveDoors || []) {
      if (d && d.id) this._doorById.set(d.id, d);
    }
  }

  _freezeSubtreeMatrices(root) {
    if (!root) return;
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      if (!obj.isMesh || obj.userData.doorId || obj.userData.propId || obj.userData.noBatch) return;
      if (obj.parent && (obj.parent.userData?.doorId || obj.parent.name?.includes('Cab'))) return;
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    });
  }

  ensureZoneLoaded(zoneKey) {
    if (!this.house || typeof this.house.ensureZoneLoaded !== 'function') {
      return Promise.resolve(null);
    }
    return this.house.ensureZoneLoaded(zoneKey);
  }

  captureScreenshotDataURL() {
    if (!this.renderer || !this.scene || !this.camera) return '';
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
      logarithmicDepthBuffer: false,
      reverseDepthBuffer: true,
    });
    // Unlock parallel KHR_parallel_shader_compile (eliminates synchronous getProgramInfoLog boot stalls!)
    this.renderer.debug.checkShaderErrors = false;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 1);
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.devLiteMode;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);
    initTextureLoader(this.renderer);

    const onContextLost = (e) => {
      e.preventDefault();
      this._contextLost = true;
    };
    const onContextRestored = () => {
      this._contextLost = false;
      this.resize();
      if (this.adaptive) this.adaptive.markShadowsDirty();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);
    this._boundListeners.push(
      [this.renderer.domElement, 'webglcontextlost', onContextLost],
      [this.renderer.domElement, 'webglcontextrestored', onContextRestored],
    );
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07111e);
    this.scene.fog = new THREE.FogExp2(0x0a1728, 0.00018);
    // Avoid Three.js internal 48-pass PMREMGenerator & USE_ENVMAP shader bloat across 600+ PBR materials
    this.scene.environment = null;

    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 1);
    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.16, 140000);
    this.scene.add(this.camera);
  }

  _initDarkForestLighting() {
    this.hemiLight = new THREE.HemisphereLight(0x2b4566, 0x090807, 0.22);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight(0x7ea8d8, 1.48);
    this.moonLight.position.set(-10.0, 29.0, 28.0);
    this.moonLight.target.position.set(0.5, 7.5, 4.5);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(512, 512);
    this.moonLight.shadow.camera.near = 2;
    this.moonLight.shadow.camera.far = 96;
    this.moonLight.shadow.camera.left = -26;
    this.moonLight.shadow.camera.right = 26;
    this.moonLight.shadow.camera.top = 26;
    this.moonLight.shadow.camera.bottom = -20;
    this.moonLight.shadow.bias = -0.0007;
    this.moonLight.shadow.normalBias = 0.03;
    this.scene.add(this.moonLight);
    this.scene.add(this.moonLight.target);

    this.northMoon = new THREE.DirectionalLight(0x52759e, 0.62);
    this.northMoon.position.set(6.5, 24.0, -17.0);
    this.scene.add(this.northMoon);
  }

  _applyTimeOfDayLighting(preset) {
    if (!preset) return;
    this.currentTodId = preset.id;
    const isNight = preset.id === 'night';
    const isDay = preset.id === 'day';

    this.hemiLight.color.setHex(preset.hemiSky);
    this.hemiLight.groundColor.setHex(preset.hemiGround);
    this._baseHemiIntensity = isNight ? 0.20 : preset.hemiIntensity;
    this.hemiLight.intensity = this.devLiteMode ? 1.65 : this._baseHemiIntensity;

    if (Array.isArray(preset.sunColor) && preset.sunColor.length >= 3) {
      this.moonLight.color.setRGB(preset.sunColor[0], preset.sunColor[1], preset.sunColor[2]);
    }
    this.moonLight.intensity = preset.sunIntensity;
    this._baseNorthMoonIntensity = isNight ? 0.62 : (isDay ? 0.45 : 0.32);
    if (this.northMoon) {
      this.northMoon.intensity = this._baseNorthMoonIntensity;
      this.northMoon.color.setHex(preset.hemiSky);
    }

    if (this.scene.background && Array.isArray(preset.skyHorizon) && preset.skyHorizon.length >= 3) {
      this.scene.background.setRGB(preset.skyHorizon[0], preset.skyHorizon[1], preset.skyHorizon[2]);
    }
    if (this.scene.fog && Array.isArray(preset.aerialFogColor) && preset.aerialFogColor.length >= 3) {
      this.scene.fog.color.setRGB(preset.aerialFogColor[0], preset.aerialFogColor[1], preset.aerialFogColor[2]);
    }
    this.scene.environmentIntensity = isNight ? 0.042 : (isDay ? 0.14 : 0.085);
    updateVehicleReflections(this.scene);

    if (this.atmosphere && this.atmosphere.setAtmospherePreset) {
      this.atmosphere.setAtmospherePreset(preset);
    }
    if (this.house.fireflies) {
      this.house.fireflies.visible = !isDay;
    }
    if (this.house.exteriorFillLights) {
      const fillScale = isNight ? 1.0 : (isDay ? 0.0 : 0.35);
      this.house.exteriorFillLights.forEach(({ light, baseIntensity }) => {
        light.intensity = baseIntensity * fillScale;
      });
    }
    if (this.adaptive) this.adaptive.markShadowsDirty();
    if (this.callbacks.onTimeOfDayChange) this.callbacks.onTimeOfDayChange(preset);
  }

  setTimeOfDay() {
    // Time of day is permanently locked (時間帯変更不可)
    return this.terreno ? this.terreno.getTimeOfDay() : null;
  }

  cycleTimeOfDay() {
    return this.terreno ? this.terreno.getTimeOfDay() : null;
  }

  getTimeOfDay() {
    return this.terreno ? this.terreno.getTimeOfDay() : null;
  }

  setCameraSensitivity(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return this.cameraSensitivity;
    this.cameraSensitivity = Math.max(0.2, Math.min(3.0, Math.round(num * 10) / 10));
    return this.cameraSensitivity;
  }

  setSurfaceSuper(enabled) {
    this.surfaceSuper = Boolean(enabled);
    const maxAniso = this.renderer?.capabilities?.getMaxAnisotropy ? this.renderer.capabilities.getMaxAnisotropy() : 8;

    if (this.adaptive && this.adaptive.setSurfaceSuper) {
      this.adaptive.setSurfaceSuper(this.surfaceSuper);
    }
    if (this.terreno && this.terreno.setSurfaceSuper) {
      this.terreno.setSurfaceSuper(this.surfaceSuper, maxAniso);
    }
    if (this.callbacks.onSurfaceSuperChange) this.callbacks.onSurfaceSuperChange(this.surfaceSuper);
    return this.surfaceSuper;
  }

  _applyDevLiteVisualState(on) {
    if (this.hemiLight) {
      this.hemiLight.intensity = on ? 1.65 : this._baseHemiIntensity;
    }
    if (this.moonLight) {
      this.moonLight.castShadow = !on;
    }
    if (this.northMoon) {
      this.northMoon.visible = !on;
    }
    if (this.flashlight) {
      this.flashlight.visible = !on || Boolean(this.flashlightOn);
      this.flashlight.castShadow = Boolean(this.flashlightOn) && !on;
    }
    if (this.atmosphere?.group) {
      this.atmosphere.group.visible = !on;
    }
    if (this.house?.fireflies) {
      this.house.fireflies.visible = !on && this.currentTodId !== 'day';
    }
    if (this.npcSystem && Array.isArray(this.npcSystem.npcs)) {
      const showLocalNpc = !on && !this.pocoZeroAiMode;
      for (const npc of this.npcSystem.npcs) {
        if (npc?.rig?.root) npc.rig.root.visible = showLocalNpc;
      }
    }
    if (this.crowd300?.root) {
      this.crowd300.root.visible = !on && !this.pocoZeroAiMode;
    }
    if (this.wildlife2500?.root) {
      this.wildlife2500.root.visible = !on && !this.pocoZeroAiMode;
    }
    if (this.partnerApex?.root) {
      this.partnerApex.root.visible = !on;
    }
    if (this.renoLegion?.root && on) {
      this.renoLegion.root.visible = false;
    }
    if (this.colabOvermind?.root && on) {
      this.colabOvermind.root.visible = false;
    }
    if (this.colabWildlife?.root && on) {
      this.colabWildlife.root.visible = false;
    }
    if (this.colabVehicles?.root && on) {
      this.colabVehicles.root.visible = false;
    }
    if (on && this.nullFire?.isActive && this.nullFire.isActive()) {
      this.nullFire.dismiss(false);
    }
    if (this._devLiteSwapper) {
      this._devLiteSwapper.applyToSubtree(this.scene, on);
    }
  }

  setDevLiteMode(enabled, persist = true) {
    const on = Boolean(enabled);
    setDevLiteActive(on, persist);
    this.devLiteMode = on;
    setTexturesDevLiteMode(on);
    if (this.adaptive && this.adaptive.setDevLite) {
      this.adaptive.setDevLite(on);
    }
    const ultraMax = Boolean(this.adaptive && this.adaptive.isFrameInterpActive());
    if (this.crowd300?.setPerformanceProfile) this.crowd300.setPerformanceProfile({ ultraMax });
    if (this.wildlife2500?.setPerformanceProfile) this.wildlife2500.setPerformanceProfile({ ultraMax });
    if (this.terreno && this.terreno.setDevLite) {
      this.terreno.setDevLite(on);
    }
    if (this.audio && this.audio.setDevLiteMode) {
      this.audio.setDevLiteMode(on);
    }
    if (!on && !this.atmosphere) {
      this.atmosphere = createVolumetricAtmosphere(this.scene);
      if (this.atmosphere?.setAtmospherePreset && this.terreno) {
        this.atmosphere.setAtmospherePreset(this.terreno.getTimeOfDay());
      }
    }
    this._applyDevLiteVisualState(on);
    this._syncCameraFrustum();
    this._updateSpatialZoneCulling();
    if (!on && this.terreno) {
      this.terreno.update(this.camera.position, 0, null, null, { forceSync: false });
      this._initGpuPrewarmer();
    }
    this._forceDevLiteRender = true;
    if (this.callbacks.onDevLiteChange) this.callbacks.onDevLiteChange(on);
    return on;
  }

  _syncCameraFrustum() {
    const siloRoofOpen = this.currentFloor === -40
      && Boolean(this.house?.nullErea?.silo && !this.house.nullErea.silo.isRoofSealed());
    const underground = this.currentFloor <= 0 && !siloRoofOpen;
    const outdoors = this.currentFloor === 1 && this.activeBuilding === 'courtyard' && !this.drivingVehicle;
    const hasRevZ = Boolean(this.renderer?.capabilities?.reverseDepthBuffer);
    const inNullForce = this.drivingVehicle === 'null_force';
    const targetNear = this.currentFloor <= 0 ? 0.08 : (inNullForce ? 0.10 : (outdoors ? (hasRevZ ? 0.22 : 0.34) : 0.16));
    const targetFar = this.devLiteMode
      ? (this.currentFloor === -60 ? 220 : (underground ? 85 : 1800))
      : (this.currentFloor === -60 ? 280 : (underground ? 140 : 140000));
    const podSpeedKmh = (this.inHyperPod && this.house?.hyperPodSystem?.pod)
      ? (this.house.hyperPodSystem.pod.speedKmh || 0)
      : 0;
    const podFovBoost = podSpeedKmh > 1 ? Math.min(18.0, (podSpeedKmh / HYPER_POD.maxSpeedKmh) * 18.0) : 0;
    let targetFov = this.drivingVehicle
      ? (this.driveCamMode === 'chase' ? 68 : 74)
      : (64 + podFovBoost);
    if (inNullForce && this.house?.nullForce) {
      const spdNorm = Math.max(0, Math.min(1, (this.house.nullForce.horizSpeedKmh || 0) / NULL_FORCE.flight.maxCruiseSpeedKmh));
      targetFov += Math.pow(spdNorm, 1.25) * (this.driveCamMode === 'chase' ? 7.5 : 11.5);
    }
    if (this.terreno) {
      this.terreno.setVisible(!underground);
    }
    if (targetNear !== this.lastNear || targetFar !== this.lastFar || Math.abs(this.camera.fov - targetFov) > 0.08) {
      this.lastNear = targetNear;
      this.lastFar = targetFar;
      this.camera.near = targetNear;
      this.camera.far = targetFar;
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  teleportToWorld(x, z, yaw = null, pitch = -0.06) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (this.drivingVehicle) this.toggleVehicleDrive(this.drivingVehicle, false);
    this.cancelAutopilot();
    this.inElevator = false;
    this.inExtElevator = false;
    this.inNullElevator = false;
    this.onNullLift = false;
    this.inHyperHomeElv = false;
    this.inHyperNullElv = false;
    this.inHyperPod = false;
    this._lastSyncedPodX = null;
    this._lastSyncedPodZ = null;
    this.activeFlight = null;
    this.currentFloor = 1;
    this.playerVel.set(0, 0, 0);
    this.jumpOffset = 0;
    this.jumpVelY = 0;
    const cx = Math.max(TERRENO_WORLD.playMinX, Math.min(TERRENO_WORLD.playMaxX, x));
    const cz = Math.max(TERRENO_WORLD.playMinZ, Math.min(TERRENO_WORLD.playMaxZ, z));
    const safeYaw = (yaw !== null && Number.isFinite(yaw)) ? yaw : this.yaw;
    const safePitch = Number.isFinite(pitch) ? Math.max(-1.22, Math.min(1.18, pitch)) : -0.06;
    this.setPose(cx, cz, safeYaw, safePitch, 1);
    if (this.terreno) {
      this._syncCameraFrustum();
      this.terreno.update(this.camera.position, 0, null, null, { forceSync: true });
    }
    this._prioritizeNearbyZones();
    this._lastShadowTargetX = Number.NaN;
    this._lastShadowTargetZ = Number.NaN;
    this._forceDevLiteRender = true;
    this._forceMapPoseSync = true;
    if (this.adaptive) this.adaptive.markShadowsDirty(true);
  }

  teleportToLandmark(id) {
    const lm = TERRENO_LANDMARKS.find((item) => item.id === id);
    if (!lm) return false;
    this.teleportToWorld(lm.x, lm.z, lm.yaw, lm.pitch);
    return true;
  }

  _initFlashlight() {
    this.flashlight = new THREE.SpotLight(0xfff0d4, 0.0, 22.0, Math.PI * 0.22, 0.54, 1.40);
    // Keep castShadow FALSE when flashlight is OFF -> eliminates idle 1024x1024 shadow render pass!
    this.flashlight.userData.isPlayerFlashlight = true;
    this.flashlight.visible = !this.devLiteMode;
    this.flashlight.castShadow = false;
    this.flashlight.shadow.mapSize.set(1024, 1024);
    this.flashlight.shadow.bias = -0.0006;
    this.flashlight.position.set(0.16, -0.14, -0.10);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0.0, -0.08, -6.0);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;
  }

  setVirtualMove(nx, nz, sprint = false) {
    const safeX = Number.isFinite(nx) ? Math.max(-1, Math.min(1, nx)) : 0;
    const safeZ = Number.isFinite(nz) ? Math.max(-1, Math.min(1, nz)) : 0;
    this.virtualMove.x = safeX;
    this.virtualMove.z = safeZ;
    this.virtualMove.sprint = Boolean(sprint);
    if ((Math.abs(safeX) > 0.1 || Math.abs(safeZ) > 0.1) && !this.audio.enabled) {
      this.audio.init();
    }
  }

  applyTouchLook(dx, dy) {
    if (this.playerDead) return;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const s = this.cameraSensitivity;
    const cdx = Math.max(-240, Math.min(240, dx));
    const cdy = Math.max(-240, Math.min(240, dy));
    this.yaw = _wrapAnglePi(this.yaw - cdx * 0.0048 * s);
    this.pitch = Math.max(-1.22, Math.min(1.46, this.pitch - cdy * 0.0040 * s));
  }

  toggleFlashlight(force = null) {
    this.audio.init();
    this.flashlightOn = force !== null ? force : !this.flashlightOn;
    this.flashlight.intensity = this.flashlightOn ? 6.8 : 0.0;
    this.flashlight.visible = !this.devLiteMode || this.flashlightOn;
    this.flashlight.castShadow = this.flashlightOn && !this.devLiteMode;
    this._forceDevLiteRender = true;
    this.adaptive.markShadowsDirty();
    this.audio.playClick(this.flashlightOn, 'flashlight');
    if (navigator.vibrate) navigator.vibrate(10);
    if (this.callbacks.onFlashlightChange) this.callbacks.onFlashlightChange(this.flashlightOn);
  }

  toggleCrouch() {
    if (this.playerDead) return;
    this.audio.init();
    this.crouching = !this.crouching;
    this.targetEyeHeight = this.crouching ? 1.04 : 1.56;
    this.audio.playCrouch(this.crouching);
    if (navigator.vibrate) navigator.vibrate(6);
    if (this.callbacks.onCrouchChange) this.callbacks.onCrouchChange(this.crouching);
  }

  toggleAudio() {
    const active = this.audio.toggleMute();
    if (this.callbacks.onAudioChange) this.callbacks.onAudioChange(active);
    return active;
  }

  interact() {
    if (this.playerDead) return false;
    this._forceDevLiteRender = true;
    this.audio.init();
    if (this.drivingVehicle) {
      this.toggleVehicleDrive(this.drivingVehicle, false);
      return true;
    }
    if (this._interactAimed()) return true;
    if (this.inHyperPod && this.house?.hyperPodSystem?.pod) {
      const pod = this.house.hyperPodSystem.pod;
      if (pod.isMoving()) return this.skipHyperPodApproach();
      if (pod.phase === 'DOCKED_HOME' || pod.phase === 'DOCKED_NULL') return this.launchHyperPod();
    }
    return false;
  }

  interactAtScreenPoint(clientX, clientY) {
    if (this.playerDead) return false;
    this._forceDevLiteRender = true;
    this.audio.init();
    if (this.drivingVehicle) return false;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      const hit = this._raycastInteractable(ndc, true);
      if (hit) return this._triggerInteractHit(hit);
    }
    return this._interactAimed();
  }

  _getNullFirePlayerKinematics() {
    const pos = this._nullFirePlayerPos;
    const vel = this._nullFirePlayerVel;
    pos.x = this.playerPos.x;
    pos.y = (this.floorY || 0) + (this.jumpOffset || 0) + (this.eyeHeight || 1.56) * 0.62;
    pos.z = this.playerPos.z;

    // Exact physical human body hit radius — strictly contained INSIDE every car & aircraft hull so bullets NEVER bypass vehicle armor!
    let hitRadius = 0.48;
    if (this.inHyperPod && this.house?.hyperPodSystem?.pod) {
      const pod = this.house.hyperPodSystem.pod;
      const spd = (pod.speedMs || 0) * (pod.direction || 1);
      vel.x = HYPER_POD_LINE.dirX * spd;
      vel.y = 0;
      vel.z = HYPER_POD_LINE.dirZ * spd;
      hitRadius = 0.42;
    } else if (this.drivingVehicle === 'k11' && this.house.airshipK11) {
      const k = this.house.airshipK11;
      vel.x = k.velX || 0;
      vel.y = k.velY || 0;
      vel.z = k.velZ || 0;
      hitRadius = 0.42;
    } else if (this.drivingVehicle) {
      const v = this._getVehicleObj(this.drivingVehicle);
      vel.x = v?.velX || 0;
      vel.y = v?.jetVelY || v?.velY || 0;
      vel.z = v?.velZ || 0;
      hitRadius = 0.42;
    } else if (this.activeBuilding === 'k11' && this.house.airshipK11) {
      const k = this.house.airshipK11;
      vel.x = (k.velX || 0) + this.playerVel.x;
      vel.y = k.velY || 0;
      vel.z = (k.velZ || 0) + this.playerVel.z;
      hitRadius = 0.45;
    } else {
      vel.x = this.playerVel.x || 0;
      vel.y = this.jumpVelY || 0;
      vel.z = this.playerVel.z || 0;
    }
    return { pos, vel, hitRadius };
  }

  _onNullFireManifested(st) {
    if (this.audio && typeof this.audio.playNullFireSpawn === 'function') {
      this.audio.playNullFireSpawn();
    }
    const altM = Math.round(st?.altAbovePlayerM ?? NULL_FIRE_CONFIG.spawnAltitudeM);
    this._notifyStatus(`警告：超常物体「null fire」が上空 ${altM.toLocaleString()}m に突如出現！`, 'warn');
    if (navigator.vibrate) navigator.vibrate([65, 45, 95]);
    if (this.callbacks.onNullFireSpawn) this.callbacks.onNullFireSpawn(st);
  }

  spawnNullFire(opts = {}) {
    if (!this.nullFire || this.playerDead) return false;
    this.nullFire.setEnabled(true);
    const { pos } = this._getNullFirePlayerKinematics();
    const getTerrainH = this.terreno ? (x, z) => this.terreno.getHeightAt(x, z) : null;
    let forwardX = null;
    let forwardZ = null;
    if (this.camera) {
      this.camera.updateMatrixWorld();
      this.camera.getWorldDirection(_lookDir);
      forwardX = _lookDir.x;
      forwardZ = _lookDir.z;
    }
    const ok = this.nullFire.spawn(pos, getTerrainH, {
      playerYaw: this.yaw,
      forwardX,
      forwardZ,
      camera: this.camera,
      ...opts,
    });
    if (ok) {
      const st = this.getNullFireState();
      this._onNullFireManifested(st);
      if (this.callbacks.onNullFireUpdate) this.callbacks.onNullFireUpdate(st);
    }
    return ok;
  }

  dismissNullFire(reschedule = true) {
    if (!this.nullFire) return;
    this.nullFire.dismiss(reschedule);
    if (this.audio && typeof this.audio.updateNullFireDrone === 'function') {
      this.audio.updateNullFireDrone(false, 3000, 0, 0);
    }
    if (this.callbacks.onNullFireUpdate) this.callbacks.onNullFireUpdate(this.getNullFireState());
  }

  setNullFireEnabled(enabled) {
    if (!this.nullFire) return false;
    const next = this.nullFire.setEnabled(enabled);
    if (!next && this.audio && typeof this.audio.updateNullFireDrone === 'function') {
      this.audio.updateNullFireDrone(false, 3000, 0, 0);
    }
    if (this.callbacks.onNullFireEnabledChange) this.callbacks.onNullFireEnabledChange(next);
    if (this.callbacks.onNullFireUpdate) this.callbacks.onNullFireUpdate(this.getNullFireState());
    return next;
  }

  getNullFireState() {
    if (!this.nullFire) return null;
    const st = this.nullFire.getState();
    st.playerDead = this.playerDead;
    return st;
  }

  respawnPlayer() {
    if (this.drivingVehicle === 'k11') {
      this.toggleK11Pilot(false);
    } else if (this.drivingVehicle === 'null_force') {
      this.toggleNullForce(false, { forceInstant: true });
    } else if (this.drivingVehicle) {
      this.toggleVehicleDrive(this.drivingVehicle, false);
    }
    this.cancelAutopilot();
    this.playerDead = false;
    this.playerDeathAnim = 0.0;
    this.nullFireCamShake = 0.0;
    this.keys.clear();
    this.virtualMove.x = 0;
    this.virtualMove.z = 0;
    this.virtualMove.sprint = false;
    this.k11ClimbInput = 0;
    this.vehJetClimbInput = 0;
    this.nfClimbInput = 0;
    this.inElevator = false;
    this.inExtElevator = false;
    this.inNullElevator = false;
    this.onNullLift = false;
    this.activeFlight = null;
    this.crouching = false;

    // Return safely to NARROW-50 1F home base
    this.setPose(1.62, 6.25, Math.PI - 0.24, -0.04, HOUSE.spawnFloor);

    // Vanish null fire & schedule a fresh sudden appearance ("死んでも突如現れることがある")
    if (this.nullFire) {
      this.nullFire.onPlayerRespawn();
    }
    if (this.audio && typeof this.audio.updateNullFireDrone === 'function') {
      this.audio.updateNullFireDrone(false, 3000, 0, 0);
    }
    this._notifyStatus('復活しました（超常物体「null fire」は再び上空3,000mに突如現れることがあります）', 'info');
    if (this.callbacks.onPlayerRespawn) this.callbacks.onPlayerRespawn(this.getNullFireState());
    if (this.callbacks.onNullFireUpdate) this.callbacks.onNullFireUpdate(this.getNullFireState());
    return true;
  }

  worldToCamperLocal(wx, wz) {
    const cp = this.house.camper.pose;
    const dx = wx - cp.cx;
    const dz = wz - cp.cz;
    const c = Math.cos(cp.yaw);
    const s = Math.sin(cp.yaw);
    return {
      lx: dx * c - dz * s + CAMPER.width * 0.5,
      lz: dx * s + dz * c + CAMPER.length * 0.5,
    };
  }

  camperLocalToWorld(lx, lz) {
    const cp = this.house.camper.pose;
    const rx = lx - CAMPER.width * 0.5;
    const rz = lz - CAMPER.length * 0.5;
    const c = Math.cos(cp.yaw);
    const s = Math.sin(cp.yaw);
    return {
      x: cp.cx + rx * c + rz * s,
      z: cp.cz - rx * s + rz * c,
    };
  }

  worldToKeiLocal(wx, wz) {
    const kp = this.house.kei.pose;
    const dx = wx - kp.cx;
    const dz = wz - kp.cz;
    const c = Math.cos(kp.yaw);
    const s = Math.sin(kp.yaw);
    return {
      lx: dx * c - dz * s + KEI.width * 0.5,
      lz: dx * s + dz * c + KEI.length * 0.5,
    };
  }

  keiLocalToWorld(lx, lz) {
    const kp = this.house.kei.pose;
    const rx = lx - KEI.width * 0.5;
    const rz = lz - KEI.length * 0.5;
    const c = Math.cos(kp.yaw);
    const s = Math.sin(kp.yaw);
    return {
      x: kp.cx + rx * c + rz * s,
      z: kp.cz - rx * s + rz * c,
    };
  }

  worldToArmorLocal(wx, wz) {
    const ap = this.house.armorCamper.pose;
    const dx = wx - ap.cx;
    const dz = wz - ap.cz;
    const c = Math.cos(ap.yaw);
    const s = Math.sin(ap.yaw);
    return {
      lx: dx * c - dz * s + ARMOR_CAMPER.width * 0.5,
      lz: dx * s + dz * c + ARMOR_CAMPER.length * 0.5,
    };
  }

  armorLocalToWorld(lx, lz) {
    const ap = this.house.armorCamper.pose;
    const rx = lx - ARMOR_CAMPER.width * 0.5;
    const rz = lz - ARMOR_CAMPER.length * 0.5;
    const c = Math.cos(ap.yaw);
    const s = Math.sin(ap.yaw);
    return {
      x: ap.cx + rx * c + rz * s,
      z: ap.cz - rx * s + rz * c,
    };
  }

  worldToContainerLocal(wx, wz) {
    const tp = this.house.towContainer.pose;
    const dx = wx - tp.cx;
    const dz = wz - tp.cz;
    const c = Math.cos(tp.yaw);
    const s = Math.sin(tp.yaw);
    return {
      lx: dx * c - dz * s + TOW_CONTAINER.width * 0.5,
      lz: dx * s + dz * c + TOW_CONTAINER.length * 0.5,
    };
  }

  containerLocalToWorld(lx, lz) {
    const tp = this.house.towContainer.pose;
    const rx = lx - TOW_CONTAINER.width * 0.5;
    const rz = lz - TOW_CONTAINER.length * 0.5;
    const c = Math.cos(tp.yaw);
    const s = Math.sin(tp.yaw);
    return {
      x: tp.cx + rx * c + rz * s,
      z: tp.cz - rx * s + rz * c,
    };
  }

  worldToK11Local(wx, wz) {
    const kp = this.house.airshipK11.pose;
    const dx = wx - kp.cx;
    const dz = wz - kp.cz;
    const c = Math.cos(kp.yaw);
    const s = Math.sin(kp.yaw);
    return {
      lx: dx * c - dz * s + AIRSHIP_K11.cabin.outerWidth * 0.5,
      lz: dx * s + dz * c + AIRSHIP_K11.cabin.outerLength * 0.5,
    };
  }

  k11LocalToWorld(lx, lz) {
    const kp = this.house.airshipK11.pose;
    const rx = lx - AIRSHIP_K11.cabin.outerWidth * 0.5;
    const rz = lz - AIRSHIP_K11.cabin.outerLength * 0.5;
    const c = Math.cos(kp.yaw);
    const s = Math.sin(kp.yaw);
    return {
      x: kp.cx + rx * c + rz * s,
      z: kp.cz - rx * s + rz * c,
    };
  }

  nullForceLocalToWorld3D(rx, ry, rz) {
    const nf = this.house?.nullForce;
    if (!nf || !nf.hullPivot) return { x: rx, y: ry, z: rz };
    nf.root.updateMatrixWorld(true);
    _tmpWorldPos.set(rx, ry, rz);
    nf.hullPivot.localToWorld(_tmpWorldPos);
    return { x: _tmpWorldPos.x, y: _tmpWorldPos.y, z: _tmpWorldPos.z };
  }

  worldToNullForceLocal(wx, wz) {
    const nf = this.house?.nullForce;
    if (!nf || !nf.pose) return { lx: 9999, lz: 9999 };
    const p = nf.pose;
    const dx = wx - p.cx;
    const dz = wz - p.cz;
    const c = Math.cos(p.yaw || 0);
    const s = Math.sin(p.yaw || 0);
    return {
      lx: dx * c - dz * s,
      lz: dx * s + dz * c,
    };
  }

  getNullForceScenicLocations() {
    if (!this._nfScenicLocations) {
      this._nfScenicLocations = buildNullForceScenicLocations(this.terreno?.geomorph || null);
    }
    return this._nfScenicLocations;
  }

  setNullForcePose(cx, y, cz, yaw = 0) {
    const nf = this.house?.nullForce;
    if (!nf || !nf.pose) return;
    const safeCx = Number.isFinite(cx) ? Math.max(TERRENO_WORLD.playMinX + 40, Math.min(TERRENO_WORLD.playMaxX - 40, cx)) : nf.pose.cx;
    const safeCz = Number.isFinite(cz) ? Math.max(TERRENO_WORLD.playMinZ + 40, Math.min(TERRENO_WORLD.playMaxZ - 40, cz)) : nf.pose.cz;
    const gY = this.terreno ? this.terreno.getHeightAt(safeCx, safeCz) : -0.35;
    nf.pose.cx = safeCx;
    nf.pose.cz = safeCz;
    nf.pose.y = Number.isFinite(y) ? y : (gY + NULL_FORCE.hull.hoverRestClearance);
    nf.pose.yaw = Number.isFinite(yaw) ? _wrapAnglePi(yaw) : 0;
    nf.pose.pitch = 0;
    nf.pose.roll = 0;
    nf.altitudeAGL = Math.max(0, nf.pose.y - gY);
    nf.altitudeASL = Math.round(TERRENO_WORLD.baseElevationASL + nf.pose.y);
    nf.syncTransform(0);
  }

  _notifyStatus(text, tone = 'info') {
    if (this.callbacks.onStatusToast) {
      this.callbacks.onStatusToast(text, tone);
    }
  }

  _getVehicleObj(key) {
    if (key === 'null_force') return this.house.nullForce;
    if (key === 'k11') return this.house.airshipK11;
    if (key === 'kei') return this.house.kei;
    if (key === 'armor') return this.house.armorCamper;
    return this.house.camper;
  }

  setStormEnabled(enabled, instant = false) {
    this.stormEnabled = Boolean(enabled);
    if (this.terreno && this.terreno.storm) {
      this.terreno.storm.setStormEnabled(this.stormEnabled, instant);
    }
    if (this.terreno && this.terreno.weather) {
      const curId = this.terreno.weather.getWeatherId();
      if (this.stormEnabled && curId !== 'thunderstorm') {
        this._preStormWeatherId = curId;
        this.terreno.weather.setWeather('thunderstorm', instant);
      } else if (!this.stormEnabled && curId === 'thunderstorm') {
        const restoreId = (this._preStormWeatherId && this._preStormWeatherId !== 'thunderstorm')
          ? this._preStormWeatherId
          : 'partly_cloudy';
        this.terreno.weather.setWeather(restoreId, instant);
      }
    }
    if (this.terreno && typeof this.terreno.markWeatherDirty === 'function') {
      this.terreno.markWeatherDirty();
    }
    if (this.callbacks.onStormChange) this.callbacks.onStormChange(this.stormEnabled);
    if (this.callbacks.onWeatherChange && this.terreno?.weather) {
      this.callbacks.onWeatherChange(this.terreno.weather.getState(this.floorY));
    }
    return this.stormEnabled;
  }

  setWeather(weatherId, instant = false) {
    if (!this.terreno || !this.terreno.weather) return null;
    const prevId = this.terreno.weather.getWeatherId();
    const st = this.terreno.weather.setWeather(weatherId, instant);
    const isStorm = Boolean(st && st.id === 'thunderstorm');
    if (isStorm && prevId && prevId !== 'thunderstorm') {
      this._preStormWeatherId = prevId;
    }
    this.stormEnabled = isStorm;
    if (this.terreno.storm && this.terreno.storm.setStormEnabled) {
      this.terreno.storm.setStormEnabled(this.stormEnabled, instant);
    }
    if (typeof this.terreno.markWeatherDirty === 'function') {
      this.terreno.markWeatherDirty();
    }
    if (this.callbacks.onStormChange) this.callbacks.onStormChange(this.stormEnabled);
    if (this.callbacks.onWeatherChange) this.callbacks.onWeatherChange(st);
    if (st && st.nameJp) {
      this._notifyStatus(`天候：${st.nameJp}（${st.localTempC}℃ / 気圧 ${st.pressureHpa}hPa）`, 'info');
    }
    return st;
  }

  cycleWeather(instant = false) {
    if (!this.terreno || !this.terreno.weather) return null;
    const prevId = this.terreno.weather.getWeatherId();
    const st = this.terreno.weather.cycleWeather(instant);
    const isStorm = Boolean(st && st.id === 'thunderstorm');
    if (isStorm && prevId && prevId !== 'thunderstorm') {
      this._preStormWeatherId = prevId;
    }
    this.stormEnabled = isStorm;
    if (this.terreno.storm && this.terreno.storm.setStormEnabled) {
      this.terreno.storm.setStormEnabled(this.stormEnabled, instant);
    }
    if (typeof this.terreno.markWeatherDirty === 'function') {
      this.terreno.markWeatherDirty();
    }
    if (this.callbacks.onStormChange) this.callbacks.onStormChange(this.stormEnabled);
    if (this.callbacks.onWeatherChange) this.callbacks.onWeatherChange(st);
    if (st && st.nameJp) {
      this._notifyStatus(`天候：${st.nameJp}（${st.localTempC}℃）`, 'info');
    }
    return st;
  }

  setAutoWeather(enabled) {
    if (!this.terreno || !this.terreno.weather) return false;
    const on = this.terreno.weather.setAutoCycle(enabled);
    if (this.callbacks.onWeatherChange) this.callbacks.onWeatherChange(this.terreno.weather.getState(this.floorY));
    return on;
  }

  getWeatherState() {
    if (!this.terreno || !this.terreno.weather) return null;
    return this.terreno.weather.getState(this.floorY);
  }

  /**
   * TERRENO 9.0 — Strict 6 m × 6 m × 6 m Player-Bubble Dynamic Animation Gate (±3.0 m on X/Y/Z).
   * Elevators and active Autopilot vehicles are explicitly exempt!
   */
  _in6mBubble(wx, wy, wz) {
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) return false;
    const px = this.playerPos.x;
    const py = this.floorY + this.jumpOffset + 1.0;
    const pz = this.playerPos.z;
    return Math.abs(wx - px) <= 3.0 && Math.abs(wy - py) <= 3.0 && Math.abs(wz - pz) <= 3.0;
  }

  getLiveAutopilotPredictions() {
    if (!this.terreno || !this.terreno.autopilot || !this.terreno.autopilot.predictLiveTrajectory) {
      return { kei: null, camper: null, armor: null, k11: null };
    }
    const pred = this.terreno.autopilot.predictLiveTrajectory;
    const rKei = this.autopilotRoutes.kei;
    const rc = this.autopilotRoutes.camper;
    const ra = this.autopilotRoutes.armor;
    const rk = this.autopilotRoutes.k11;
    return {
      kei: rKei && this.house.kei ? pred('kei', this.house.kei.pose, this.house.kei.speed, this.house.kei.steerAngle, rKei) : null,
      camper: rc && this.house.camper ? pred('camper', this.house.camper.pose, this.house.camper.speed, this.house.camper.steerAngle, rc) : null,
      armor: ra && this.house.armorCamper ? pred('armor', this.house.armorCamper.pose, this.house.armorCamper.speed, this.house.armorCamper.steerAngle, ra) : null,
      k11: rk && this.house.airshipK11 ? pred('k11', this.house.airshipK11.pose, (this.house.airshipK11.groundSpeedKmh || 0) / 3.6, 0, rk) : null,
    };
  }

  getAutopilotPickupStatus(vehicleKey = 'camper') {
    const route = this.autopilotRoutes[vehicleKey];
    const veh = this._getVehicleObj(vehicleKey);
    const dist = veh ? Math.hypot(veh.pose.cx - this.playerPos.x, veh.pose.cz - this.playerPos.z) : 0;
    return {
      vehicleKey,
      active: Boolean(route),
      isPickupMode: Boolean(route && route.isPickupMode),
      phase: route ? (route.pickupPhase || route.mode || 'CRUISE') : (this._lastPickupEvent?.vehicleKey === vehicleKey ? this._lastPickupEvent.phase : 'IDLE'),
      distToPlayerM: Math.round(dist * 100) / 100,
      lastEvent: this._lastPickupEvent || null,
    };
  }

  toggleArmorShutters(force = null) {
    const armor = this.house.armorCamper;
    if (!armor || !armor.shutters) return false;
    const closed = armor.shutters.toggleShutters(force);
    this.audio.playShutterClank(closed, 'armor_shutter');
    this.adaptive.markShadowsDirty();
    if (navigator.vibrate) navigator.vibrate(14);
    return closed;
  }

  _containerBlockedAt(cx, cz, yaw) {
    const hw = TOW_CONTAINER.width * 0.5;
    const hl = TOW_CONTAINER.length * 0.5;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const corners = [[-hw, -hl], [hw, -hl], [-hw, hl], [hw, hl]];
    for (let i = 0; i < 4; i++) {
      const wx = cx + corners[i][0] * c + corners[i][1] * s;
      const wz = cz - corners[i][0] * s + corners[i][1] * c;
      if (
        wx < TERRENO_WORLD.playMinX || wx > TERRENO_WORLD.playMaxX ||
        wz < TERRENO_WORLD.playMinZ || wz > TERRENO_WORLD.playMaxZ
      ) return true;
    }
    if (Math.abs(cx - 6) < 28 && Math.abs(cz - 4) < 28) {
      for (let i = 0; i < STATIC_VEHICLE_OBSTACLES.length; i++) {
        if (this._obbIntersectsAABB(cx, cz, hw, hl, yaw, STATIC_VEHICLE_OBSTACLES[i])) return true;
      }
    }
    const others = this._getOtherVehicleObbs('armor').filter((o) => o && o.key !== 'container');
    for (let i = 0; i < others.length; i++) {
      if (this._obbIntersectsOBB({ cx, cz, hw, hl, yaw }, others[i])) return true;
    }
    return false;
  }

  toggleArmorHitch(force = null) {
    const armor = this.house.armorCamper;
    const cont = this.house.towContainer;
    if (!armor || !cont) return false;
    const next = force !== null ? Boolean(force) : !cont.hitched;
    if (next) {
      const dist = Math.hypot(cont.pose.cx - armor.pose.cx, cont.pose.cz - armor.pose.cz);
      if (force !== true && dist > 30.0) {
        this.audio.playAutopilotCue('error');
        return false;
      }
      // Compute aligned coupled position behind ARMOR-155 rear pintle ball and verify no building/bounds overlap
      const rearDist = ARMOR_CAMPER.hitchLocalZ - ARMOR_CAMPER.length * 0.5;
      const hx = armor.pose.cx + Math.sin(armor.pose.yaw) * rearDist;
      const hz = armor.pose.cz + Math.cos(armor.pose.yaw) * rearDist;
      const dHitch = TOW_CONTAINER.length * 0.5 + TOW_CONTAINER.drawbarLength;
      const nextYaw = armor.pose.yaw;
      const nextCx = hx + Math.sin(nextYaw) * dHitch;
      const nextCz = hz + Math.cos(nextYaw) * dHitch;
      if (force !== true && this._containerBlockedAt(nextCx, nextCz, nextYaw)) {
        this.audio.playAutopilotCue('error');
        this._notifyStatus('連結不可：後方に障害物またはエリア境界があります', 'warn');
        return false;
      }
      const riderWasInCont = !this.drivingVehicle && this.activeBuilding === 'container';
      const riderLocal = riderWasInCont
        ? worldToVehicleLocal3D(cont.pose, TOW_CONTAINER.width, TOW_CONTAINER.length, this.playerPos.x, this.floorY, this.playerPos.z)
        : null;
      cont.hitched = true;
      if (cont.jockeyLeg) cont.jockeyLeg.position.y = TOW_CONTAINER.groundY + 0.66; // Retract support leg cleanly
      cont.pose.yaw = nextYaw;
      cont.pose.cx = nextCx;
      cont.pose.cz = nextCz;
      this._applyVehicleTerrainPose(cont, 'container', 0, 0, true);
      if (riderLocal) {
        const w3 = vehicleLocalToWorld3D(cont.pose, TOW_CONTAINER.width, TOW_CONTAINER.length, riderLocal.lx, TOW_CONTAINER.floorWorldY, riderLocal.lz);
        this.playerPos.x = w3.x;
        this.playerPos.z = w3.z;
        this.floorY = w3.y;
      }
      // If hitching inside garage, auto-open South shutter so hitched trailer never clips closed gate
      if (cont.pose.cx > 11.0 && cont.pose.cx < 23.0 && cont.pose.cz > 10.0 && cont.pose.cz < 17.5) {
        const dgs = this.house.interactiveDoors.find((d) => d.id === 'DG-S');
        if (dgs) {
          dgs.isOpen = true;
          dgs.autoHoldTimer = 2.0;
        }
      }
    } else {
      cont.hitched = false;
      if (cont.jockeyLeg) {
        cont.jockeyLeg.position.y = TOW_CONTAINER.groundY + 0.33; // Lower support leg to ground
        if (cont.root) cont.root.updateMatrixWorld(true);
      }
    }
    armor.setHitchVisual(cont.hitched);
    if (armor.root) armor.root.updateMatrixWorld(true);
    this.house.interactiveProps.forEach((p) => {
      if (p.id === 'armor_hitch' || p.id === 'armor_hitch_cab') p.isOn = cont.hitched;
    });
    this.audio.playTowHitch(cont.hitched);
    this.adaptive.markShadowsDirty();
    return cont.hitched;
  }

  toggleNullSilo(force = null) {
    const ne = this.house.nullErea;
    if (!ne || !ne.silo) return false;
    const ok = force === true
      ? ne.silo.startLaunchSequence()
      : (force === false ? ne.silo.startStowSequence() : ne.silo.toggleSequence());
    if (ok) {
      this.audio.playSiloHydraulic(ne.silo.state === 'LAUNCH_OPENING' ? 'unlock' : 'stow_start');
      this._notifyStatus(
        ne.silo.state === 'LAUNCH_OPENING'
          ? 'SILO-40：44枚装甲屋根開放 → 巨大高昇機40m上昇開始'
          : 'SILO-40：地下40mへ格納降下 → 44枚屋根閉鎖',
        'info',
      );
    }
    return ok;
  }

  snapNullSilo(open = true) {
    const ne = this.house.nullErea;
    if (!ne || !ne.silo) {
      this.ensureZoneLoaded('nullErea').then(() => this.snapNullSilo(open));
      return;
    }
    ne.silo.snapState(open);
    if (this.house.airshipK11 && this.house.airshipK11.dockedInSilo) {
      this.house.airshipK11.pose.y = ne.silo.liftY;
      this.house.airshipK11.syncTransform();
      if (this.house.airshipK11.root) this.house.airshipK11.root.updateMatrixWorld(true);
    }
    if (ne.root) ne.root.updateMatrixWorld(true);
  }

  snapNullElevator(floor = 1, open = true) {
    if (!this.house.nullElevator) {
      this.ensureZoneLoaded('nullErea').then(() => this.snapNullElevator(floor, open));
      return;
    }
    this.house.nullElevator.snapToFloor(floor, open);
    if (this.house.nullErea?.root) this.house.nullErea.root.updateMatrixWorld(true);
  }

  setK11ClimbInput(v) {
    this.k11ClimbInput = Math.max(-1, Math.min(1, Number(v) || 0));
  }

  setVehicleJetClimbInput(v) {
    this.vehJetClimbInput = Math.max(-1, Math.min(1, Number(v) || 0));
  }

  setNullForceClimbInput(v) {
    this.nfClimbInput = Math.max(-1, Math.min(1, Number(v) || 0));
  }

  _getVehicleJetSpecs(vehicleKey) {
    if (vehicleKey === 'kei') {
      return {
        count: 2,
        maxJetSpeed: 200.0 / 3.6, // EXACT 200 km/h (55.56 m/s) — #1 hover speed & agility!
        accel: 48.0,
        maxClimb: 28.0,
        yawRate: 2.65,
        cruiseAgl: 28.0,
        label: '軽バン (KEI-340)',
      };
    }
    if (vehicleKey === 'armor') {
      return {
        count: 6,
        maxJetSpeed: 46.0, // ~166 km/h
        accel: 19.0,
        maxClimb: 14.5,
        yawRate: 1.05,
        cruiseAgl: 46.0,
        label: '装甲RV (ARMOR-155)',
      };
    }
    return {
      count: 4,
      maxJetSpeed: 50.0, // 180 km/h
      accel: 22.0,
      maxClimb: 16.0,
      yawRate: 1.25,
      cruiseAgl: 38.0,
      label: 'RV (CAMPER-75)',
    };
  }

  _isUnderGarageRoof(cx, cz) {
    return cx >= 11.2 && cx <= 22.8 && cz >= -7.5 && cz <= 15.5;
  }

  _engageVehicleJetFlight(vehicleKey, trigger = 'PERMITTED', route = null, silent = false) {
    const veh = this._getVehicleObj(vehicleKey);
    if (!veh || vehicleKey === 'k11') return false;
    const specs = this._getVehicleJetSpecs(vehicleKey);
    const engineCount = veh.jetCount || specs.count;
    const wasAirborne = Boolean(veh.jetFlightActive);

    if (vehicleKey === 'armor' || this._isUnderGarageRoof(veh.pose.cx, veh.pose.cz)) {
      this._ensureGarageGatesOpenForArmor();
    }

    veh.jetFlightActive = true;
    veh.jetMode = trigger; // 'AUTO_CLIFF' | 'PERMITTED' | 'MANUAL'
    veh.jetForceLand = false;
    veh.cliffFailTimer = 0;
    if (!Number.isFinite(veh.jetVelY)) veh.jetVelY = 0;
    if (!Number.isFinite(veh.jetThrust)) veh.jetThrust = 0;
    if (!Number.isFinite(veh.jetVtolBlend)) veh.jetVtolBlend = 1.0;

    if (route) {
      route.isJetFlight = true;
      route.jetTrigger = trigger;
      route.se2Plan = null;
      route.stuckTimer = 0;
      route.stuckStage = 0;
      const gx = Number.isFinite(route.goalX) ? route.goalX : veh.pose.cx;
      const gz = Number.isFinite(route.goalZ) ? route.goalZ : veh.pose.cz;
      const jetPts = this.terreno?.autopilot?.computeJetFlightRoute
        ? this.terreno.autopilot.computeJetFlightRoute(veh.pose.cx, veh.pose.cz, gx, gz)
        : [[veh.pose.cx, veh.pose.cz], [gx, gz]];
      route.points = jetPts;
      route.cursor = 0;
    }

    if (!wasAirborne) {
      veh.jetPhase = this._isUnderGarageRoof(veh.pose.cx, veh.pose.cz) ? 'TAXI_OUT' : (route ? 'CLIMB' : 'MANUAL');
      if (!silent && this.audio && this.audio.playJetIgnition) {
        this.audio.playJetIgnition(engineCount);
      }
    }
    return true;
  }

  isJetFlightPermitted() {
    return Boolean(this.jetFlightPermitted);
  }

  setJetFlightPermitted(enabled, silent = false) {
    const next = Boolean(enabled);
    const changed = next !== this.jetFlightPermitted;
    this.jetFlightPermitted = next;

    if (next) {
      let upgradedAny = false;
      for (const k of ['kei', 'camper', 'armor']) {
        const rt = this.autopilotRoutes[k];
        if (rt && !rt.isJetFlight && !rt.isPickupMode) {
          this._engageVehicleJetFlight(k, 'PERMITTED', rt, upgradedAny);
          upgradedAny = true;
        }
      }
      if (changed && !silent) {
        this._notifyStatus(
          upgradedAny
            ? '✈ ジェット飛行許可ON：自動走行中の車両がジェット飛行へ移行しました！'
            : '✈ ジェット飛行許可ON：目的地設定または上昇操作でジェット飛行できます',
          'ok',
        );
      }
    } else {
      for (const k of ['kei', 'camper', 'armor']) {
        const veh = this._getVehicleObj(k);
        if (veh && veh.jetFlightActive && veh.jetMode !== 'AUTO_CLIFF') {
          veh.jetForceLand = true;
          const rt = this.autopilotRoutes[k];
          if (rt && rt.isJetFlight && rt.jetTrigger === 'PERMITTED') {
            rt.jetLandingNow = true;
          }
        }
      }
      if (changed && !silent) {
        this._notifyStatus('ジェット飛行許可OFF（崖を登れない時のみ自動ジェット作動）', 'info');
      }
    }

    if (this.callbacks.onJetPermissionChange) {
      this.callbacks.onJetPermissionChange(this.jetFlightPermitted);
    }
    this._notifyDriveHUD();
    return this.jetFlightPermitted;
  }

  setK11Pose(cx, y, cz, yaw = 0, dockedInSilo = false) {
    const k11 = this.house.airshipK11;
    if (!k11) {
      this.ensureZoneLoaded('nullErea').then(() => this.setK11Pose(cx, y, cz, yaw, dockedInSilo));
      return;
    }
    if (!Number.isFinite(cx) || !Number.isFinite(y) || !Number.isFinite(cz)) return;
    k11.pose.cx = cx;
    k11.pose.y = y;
    k11.pose.cz = cz;
    k11.pose.yaw = _wrapAnglePi(yaw);
    k11.pose.pitch = 0;
    k11.pose.roll = 0;
    k11.pitchAngle = 0;
    k11.rollAngle = 0;
    k11.yawRate = 0;
    k11.dockedInSilo = Boolean(dockedInSilo);
    k11.velX = 0; k11.velY = 0; k11.velZ = 0; k11.speed = 0; k11.groundSpeedKmh = 0;
    const surfY = this.terreno ? this.terreno.getHeightAt(cx, cz) : 0;
    k11.altitudeAGL = Math.max(0, y - surfY);
    k11.syncTransform();
    if (k11.root) k11.root.updateMatrixWorld(true);
  }

  isK11AtRefuelStation() {
    const k11 = this.house.airshipK11;
    if (!k11) return { canRefuel: false, stationName: null };
    const { cx, cz } = k11.pose;
    const distNull = Math.hypot(cx - NULL_EREA.originX, cz - NULL_EREA.originZ);
    if (distNull < NULL_EREA.refuelRadius && (k11.dockedInSilo || k11.altitudeAGL <= 14.0)) {
      return { canRefuel: true, stationName: 'NULL EREA 車庫 (SILO-40)' };
    }
    const hc = NULL_EREA.homeRefuelCenter;
    const distHome = Math.hypot(cx - hc.x, cz - hc.z);
    if (distHome < hc.radius && k11.altitudeAGL <= 14.0) {
      return { canRefuel: true, stationName: '自宅 (NARROW-50 拠点)' };
    }
    return { canRefuel: false, stationName: null };
  }

  refuelK11() {
    const k11 = this.house.airshipK11;
    if (!k11) return false;
    const check = this.isK11AtRefuelStation();
    if (!check.canRefuel) {
      this.audio.playAutopilotCue('error');
      this._notifyStatus('給油不可：車庫(NULL EREA)または自宅に戻って着陸してください', 'error');
      return false;
    }
    k11.fuelL = AIRSHIP_K11.maxFuelL;
    this.audio.playRefuelSound();
    this._notifyStatus(`給油完了 (${check.stationName})：100.0L / 航続 300km`, 'ok');
    this._notifyDriveHUD();
    return true;
  }

  /**
   * Breakthrough #4 — Summon selected vehicle ('kei', 'camper', or 'armor')
   * unmanned to K-11's current horizontal position (X, Z excluding altitude)!
   * Supports direct jet flight when permitted OR automatic jet fallback over cliffs/rivers!
   */
  summonCamperToK11(vehicleKey = 'camper') {
    const k11 = this.house.airshipK11;
    if (!k11 || !this.terreno || !this.terreno.autopilot) return { valid: false, reasonJp: 'ナビ初期化中' };
    const key = vehicleKey === 'armor' ? 'armor' : (vehicleKey === 'kei' ? 'kei' : 'camper');
    const veh = this._getVehicleObj(key);
    const specs = this._getVehicleJetSpecs(key);
    const goalX = k11.pose.cx;
    const goalZ = k11.pose.cz;
    const siloOpen = Boolean(this.house.nullErea && !this.house.nullErea.silo.isRoofSealed());

    const check = this.terreno.autopilot.validateCamperDestination(
      key,
      veh.pose.cx,
      veh.pose.cz,
      goalX,
      goalZ,
      { siloOpen, jetPermitted: this.jetFlightPermitted },
    );

    let useJet = Boolean(check.isJetFlight);
    let jetTrigger = useJet ? 'PERMITTED' : null;
    let routePts = check.points;
    let distM = check.distM ?? Math.hypot(goalX - veh.pose.cx, goalZ - veh.pose.cz);

    if (!check.valid) {
      if (check.canJetFallback && Array.isArray(check.jetPoints) && check.jetPoints.length >= 2) {
        useJet = true;
        jetTrigger = 'AUTO_CLIFF';
        routePts = check.jetPoints;
      } else {
        this.audio.playAutopilotCue('error');
        this._notifyStatus(check.reasonJp, 'error');
        return check;
      }
    }

    if (key === 'armor') this._ensureGarageGatesOpenForArmor();
    const label = specs.label;
    const route = {
      targetId: 'k11_summon',
      goalX,
      goalZ,
      points: routePts,
      cursor: 0,
      isSummon: true,
      isJetFlight: useJet,
      jetTrigger,
      stuckTimer: 0,
      stuckStage: 0,
      recoverTimer: 0,
      recoverDir: 1,
      lastCheckX: veh.pose.cx,
      lastCheckZ: veh.pose.cz,
      checkClock: 0,
    };
    this.autopilotRoutes[key] = route;
    const distKm = (distM / 1000).toFixed(2);
    if (useJet) {
      this._engageVehicleJetFlight(key, jetTrigger || 'PERMITTED', route);
      this._notifyStatus(
        jetTrigger === 'AUTO_CLIFF'
          ? `🚀 地上難所のため ${label} ジェット(${veh.jetCount || specs.count}基)飛行でK-11直下へ急行 (${distKm} km)`
          : `✈ ${label} ジェット(${veh.jetCount || specs.count}基)飛行発進 → K-11直下 (${distKm} km)`,
        'ok',
      );
    } else {
      this.audio.playAutopilotCue('summon');
      this._notifyStatus(`${label} 呼出発進 → K-11直下 (${distKm} km・自律スタック修正ON)`, 'ok');
    }
    this._notifyDriveHUD();
    return { valid: true, route, distM, isJetFlight: useJet };
  }

  /**
   * Breakthrough #3 — Free-Point Map Autopilot for Airship K-11!
   */
  startK11AutopilotTo(goalX, goalZ, targetId = 'custom') {
    const k11 = this.house.airshipK11;
    if (!k11) {
      this.ensureZoneLoaded('nullErea').then(() => this.startK11AutopilotTo(goalX, goalZ, targetId));
      return null;
    }
    if (!this.terreno || !this.terreno.autopilot) return null;
    if (!Number.isFinite(goalX) || !Number.isFinite(goalZ)) return null;
    if ((k11.fuelL ?? 0) <= 0.1) {
      this.audio.playAutopilotCue('error');
      this._notifyStatus('燃料切れ(0L)：車庫または自宅で給油してください', 'error');
      return null;
    }
    const clampedX = Math.max(TERRENO_WORLD.playMinX + 40, Math.min(TERRENO_WORLD.playMaxX - 40, goalX));
    const clampedZ = Math.max(TERRENO_WORLD.playMinZ + 40, Math.min(TERRENO_WORLD.playMaxZ - 40, goalZ));
    const points = this.terreno.autopilot.computeAirshipRoute(k11.pose.cx, k11.pose.cz, clampedX, clampedZ);
    const safePts = (Array.isArray(points) && points.length >= 2)
      ? points
      : [[k11.pose.cx, k11.pose.cz], [clampedX, clampedZ]];
    const route = {
      targetId,
      goalX: clampedX,
      goalZ: clampedZ,
      points: safePts,
      cursor: 0,
      isAirship: true,
    };
    this.autopilotRoutes.k11 = route;
    this.selectedAutopilotVehicle = 'k11';
    if (k11.dockedInSilo && this.house.nullErea && !this.house.nullErea.silo.isSurfaceReady()) {
      this.house.nullErea.silo.startLaunchSequence();
      this.audio.playSiloHydraulic('unlock');
    } else {
      this.audio.playAutopilotCue('engage');
    }
    const distKm = (Math.hypot(clampedX - k11.pose.cx, clampedZ - k11.pose.cz) / 1000).toFixed(2);
    this._notifyStatus(`K-11 自動飛行開始 (目標まで ${distKm} km)`, 'ok');
    this._notifyDriveHUD();
    return route;
  }

  cancelAutopilot(vehicleKey = null) {
    if (vehicleKey === 'null_force' && this.house?.nullForce) {
      const nf = this.house.nullForce;
      if (nf.phase === 'HYPER_CRUISE') {
        nf.selectedDest = null;
        nf.queuedDest = null;
        nf.phase = 'HOVER_SELECT';
        nf.phaseTimer = 0;
        nf.targetAscentY = nf.pose.y;
        this._notifyStatus('null force 航行を停止し、現在地点上空で静止待機します', 'info');
        this._notifyDriveHUD();
      }
      return;
    }
    const hadAny = vehicleKey
      ? Boolean(this.autopilotRoutes[vehicleKey])
      : Boolean(this.autopilotRoutes.kei || this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.k11);
    const maybeLand = (k) => {
      if (k === 'k11' || k === 'null_force') return;
      const v = this._getVehicleObj(k);
      if (v && v.jetFlightActive && this.drivingVehicle !== k) {
        v.jetForceLand = true;
      }
    };
    if (vehicleKey) {
      if (this.autopilotRoutes[vehicleKey]) this.autopilotRoutes[vehicleKey] = null;
      maybeLand(vehicleKey);
      this.terreno?.autopilot?.neuralPolicy?.resetHidden?.(vehicleKey);
    } else {
      ['kei', 'camper', 'armor'].forEach((k) => {
        this.autopilotRoutes[k] = null;
        maybeLand(k);
      });
      this.autopilotRoutes.k11 = null;
      this.terreno?.autopilot?.neuralPolicy?.resetHidden?.();
    }
    if (hadAny) this.audio.playAutopilotCue('disengage');
    this._notifyDriveHUD();
  }

  isAutopilotActive(vehicleKey = null) {
    if (vehicleKey) return Boolean(this.autopilotRoutes[vehicleKey]);
    if (this.drivingVehicle === 'kei' || this.drivingVehicle === 'camper' || this.drivingVehicle === 'armor' || this.drivingVehicle === 'k11') {
      return Boolean(this.autopilotRoutes[this.drivingVehicle]);
    }
    return Boolean(this.autopilotRoutes.kei || this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.k11);
  }

  setSelectedAutopilotVehicle(vehicleKey) {
    this.selectedAutopilotVehicle = vehicleKey === 'null_force'
      ? 'null_force'
      : (vehicleKey === 'k11' ? 'k11' : (vehicleKey === 'armor' ? 'armor' : (vehicleKey === 'kei' ? 'kei' : 'camper')));
    return this.selectedAutopilotVehicle;
  }

  cycleDriveCameraMode(mode = null) {
    const order = ['cockpit', 'hood', 'chase'];
    if (mode && order.includes(mode)) {
      this.driveCamMode = mode;
    } else {
      const idx = order.indexOf(this.driveCamMode);
      this.driveCamMode = order[(idx + 1) % order.length];
    }
    this._syncCameraFrustum();
    this._notifyDriveHUD();
    if (this.audio && this.audio.playCameraShutter) this.audio.playCameraShutter();
    return this.driveCamMode;
  }

  _ensureGarageGatesOpenForArmor() {
    const ap = this.house.armorCamper?.pose;
    const kp = this.house.kei?.pose;
    const cp = this.house.camper?.pose;
    const nearGarage = (p) => Boolean(p && p.cx >= 10.0 && p.cx <= 23.5 && p.cz >= -10.0 && p.cz <= 16.5);
    if (!nearGarage(ap) && !nearGarage(kp) && !nearGarage(cp)) return;
    for (const d of this.house.interactiveDoors) {
      if (d.id === 'DG-N' || d.id === 'DG-S') {
        d.isOpen = true;
        d.progress = Math.max(d.progress, 0.95);
        d.autoHoldTimer = 8.0;
        if (d.kind === 'rollup') {
          d.pivot.position.y = d.closedY + d.openLiftY * d.progress;
          d.pivot.updateMatrixWorld(true);
        }
      }
    }
  }

  startCamperAutopilotTo(vehicleKey, goalX, goalZ, targetId = 'custom') {
    if (!this.terreno || !this.terreno.autopilot) return null;
    if (!Number.isFinite(goalX) || !Number.isFinite(goalZ)) return null;
    if (vehicleKey === 'null_force') {
      return this.selectNullForceCustomPoint(goalX, goalZ, targetId);
    }
    if (vehicleKey === 'k11') {
      return this.startK11AutopilotTo(goalX, goalZ, targetId);
    }
    const key = vehicleKey === 'armor' ? 'armor' : (vehicleKey === 'kei' ? 'kei' : 'camper');
    if (key === 'armor') this._ensureGarageGatesOpenForArmor();
    const veh = this._getVehicleObj(key);
    const specs = this._getVehicleJetSpecs(key);
    const clampedX = Math.max(TERRENO_WORLD.playMinX + 8, Math.min(TERRENO_WORLD.playMaxX - 8, goalX));
    const clampedZ = Math.max(TERRENO_WORLD.playMinZ + 8, Math.min(TERRENO_WORLD.playMaxZ - 8, goalZ));
    const directDist = Math.hypot(clampedX - veh.pose.cx, clampedZ - veh.pose.cz);

    let useJet = Boolean(this.jetFlightPermitted);
    let jetTrigger = useJet ? 'PERMITTED' : null;
    let points = null;

    if (useJet) {
      points = this.terreno.autopilot.computeJetFlightRoute(veh.pose.cx, veh.pose.cz, clampedX, clampedZ);
    } else {
      const siloOpen = Boolean(this.house.nullErea && !this.house.nullErea.silo.isRoofSealed());
      const vCheck = this.terreno.autopilot.validateCamperDestination(
        key,
        veh.pose.cx,
        veh.pose.cz,
        clampedX,
        clampedZ,
        { siloOpen, jetPermitted: false },
      );
      if (vCheck.valid && Array.isArray(vCheck.points) && vCheck.points.length >= 2) {
        points = vCheck.points;
      } else if (vCheck.canJetFallback) {
        useJet = true;
        jetTrigger = 'AUTO_CLIFF';
        points = vCheck.jetPoints || this.terreno.autopilot.computeJetFlightRoute(veh.pose.cx, veh.pose.cz, clampedX, clampedZ);
      } else {
        points = this.terreno.autopilot.computeSafeRoute(veh.pose.cx, veh.pose.cz, clampedX, clampedZ);
      }
    }

    if (!Array.isArray(points) || points.length < 2) {
      useJet = true;
      jetTrigger = jetTrigger || 'AUTO_CLIFF';
      points = this.terreno.autopilot.computeJetFlightRoute(veh.pose.cx, veh.pose.cz, clampedX, clampedZ);
    }

    this.terreno.autopilot.neuralPolicy?.resetHidden?.(key);
    const route = {
      targetId,
      goalX: clampedX,
      goalZ: clampedZ,
      points,
      cursor: 0,
      isJetFlight: useJet,
      jetTrigger,
      stuckTimer: 0,
      stuckStage: 0,
      recoverTimer: 0,
      recoverDir: 1,
      lastCheckX: veh.pose.cx,
      lastCheckZ: veh.pose.cz,
      checkClock: 0,
    };
    this.autopilotRoutes[key] = route;
    this.selectedAutopilotVehicle = key;
    if (useJet) {
      this._engageVehicleJetFlight(key, jetTrigger || 'PERMITTED', route);
      const distKm = (directDist / 1000).toFixed(2);
      const jetCount = veh.jetCount || specs.count;
      this._notifyStatus(
        jetTrigger === 'AUTO_CLIFF'
          ? `🚀 崖・地上進入不可地点 → ${specs.label} ジェット(${jetCount}基)飛行発進 (${distKm} km)`
          : `✈ ${specs.label} ジェット飛行開始 (${jetCount}基・${distKm} km)`,
        'ok',
      );
    } else {
      this.audio.playAutopilotCue('engage');
    }
    this._notifyDriveHUD();
    return route;
  }

  startCamperAutopilotToDynamic(vehicleKey, kind) {
    if (vehicleKey === 'null_force') {
      if (kind === 'home') return this.selectNullForceDestination('home');
      if (kind === 'null_erea' || kind === 'k11') return this.selectNullForceDestination('null_erea');
      if (kind === 'kei') return this.selectNullForceCustomPoint(this.house.kei.pose.cx, this.house.kei.pose.cz, '軽バン地点');
      if (kind === 'camper') return this.selectNullForceCustomPoint(this.house.camper.pose.cx, this.house.camper.pose.cz, 'RV地点');
      if (kind === 'armor') return this.selectNullForceCustomPoint(this.house.armorCamper.pose.cx, this.house.armorCamper.pose.cz, '装甲RV地点');
      return null;
    }
    if (vehicleKey === 'k11') {
      if (kind === 'home') return this.startK11AutopilotTo(1.5, -24.0, 'dyn_home');
      if (kind === 'null_erea' || kind === 'k11') return this.startK11AutopilotTo(NULL_EREA.originX, NULL_EREA.originZ, 'dyn_null');
      if (kind === 'kei') return this.startK11AutopilotTo(this.house.kei.pose.cx, this.house.kei.pose.cz, 'dyn_kei');
      if (kind === 'container') return this.startK11AutopilotTo(this.house.towContainer.pose.cx, this.house.towContainer.pose.cz, 'dyn_container');
      if (kind === 'camper') return this.startK11AutopilotTo(this.house.camper.pose.cx, this.house.camper.pose.cz, 'dyn_camper');
      if (kind === 'armor') return this.startK11AutopilotTo(this.house.armorCamper.pose.cx, this.house.armorCamper.pose.cz, 'dyn_armor');
      return null;
    }
    const key = vehicleKey === 'armor' ? 'armor' : (vehicleKey === 'kei' ? 'kei' : 'camper');
    if (kind === 'home') {
      const gx = key === 'camper' ? 7.75 : (key === 'kei' ? 3.5 : 15.6);
      const gz = key === 'camper' ? -12.0 : (key === 'kei' ? -10.5 : -15.0);
      return this.startCamperAutopilotTo(key, gx, gz, 'dyn_home');
    }
    if (kind === 'null_erea') {
      return this.startCamperAutopilotTo(key, NULL_EREA.camperDock.cx, NULL_EREA.camperDock.cz, 'dyn_null');
    }
    if (kind === 'k11') {
      const res = this.summonCamperToK11(key);
      return res.valid ? res.route : null;
    }
    if (kind === 'kei') {
      if (key === 'kei') return this.startCamperAutopilotTo(key, 3.5, -10.5, 'dyn_home');
      const kp = this.house.kei.pose;
      return this.startCamperAutopilotTo(key, kp.cx, kp.cz, 'dyn_kei');
    }
    if (kind === 'container') {
      const tp = this.house.towContainer.pose;
      return this.startCamperAutopilotTo(key, tp.cx, tp.cz, 'dyn_container');
    }
    if (kind === 'camper') {
      if (key === 'camper') return this.startCamperAutopilotTo(key, 7.75, -12.0, 'dyn_home');
      const cp = this.house.camper.pose;
      return this.startCamperAutopilotTo(key, cp.cx, cp.cz, 'dyn_camper');
    }
    if (kind === 'armor') {
      if (key === 'armor') return this.startCamperAutopilotTo(key, 15.6, -15.0, 'dyn_home');
      const ap = this.house.armorCamper.pose;
      return this.startCamperAutopilotTo(key, ap.cx, ap.cz, 'dyn_armor');
    }
    return null;
  }

  toggleVehicleAutopilot(vehicleKey = null) {
    const isAutoCapable = (k) => k === 'kei' || k === 'camper' || k === 'armor' || k === 'k11';
    const key = vehicleKey
      || (isAutoCapable(this.drivingVehicle) ? this.drivingVehicle : null)
      || (isAutoCapable(this.activeBuilding) ? this.activeBuilding : null)
      || this.selectedAutopilotVehicle
      || 'camper';
    if (!isAutoCapable(key)) return false;
    if (this.autopilotRoutes[key]) {
      this.cancelAutopilot(key);
      return false;
    }
    if (!this.terreno || !this.terreno.autopilot) return false;
    if (key === 'k11') {
      const k11 = this.house.airshipK11;
      const fx = -Math.sin(k11.pose.yaw);
      const fz = -Math.cos(k11.pose.yaw);
      const gx = Math.max(TERRENO_WORLD.playMinX + 80, Math.min(TERRENO_WORLD.playMaxX - 80, k11.pose.cx + fx * 6000));
      const gz = Math.max(TERRENO_WORLD.playMinZ + 80, Math.min(TERRENO_WORLD.playMaxZ - 80, k11.pose.cz + fz * 6000));
      return Boolean(this.startK11AutopilotTo(gx, gz, 'cruise'));
    }
    if (key === 'armor') this._ensureGarageGatesOpenForArmor();
    const veh = this._getVehicleObj(key);
    if (this.jetFlightPermitted) {
      const fx = -Math.sin(veh.pose.yaw);
      const fz = -Math.cos(veh.pose.yaw);
      const gx = Math.max(TERRENO_WORLD.playMinX + 40, Math.min(TERRENO_WORLD.playMaxX - 40, veh.pose.cx + fx * 4200));
      const gz = Math.max(TERRENO_WORLD.playMinZ + 40, Math.min(TERRENO_WORLD.playMaxZ - 40, veh.pose.cz + fz * 4200));
      return Boolean(this.startCamperAutopilotTo(key, gx, gz, 'cruise'));
    }
    const points = this.terreno.autopilot.buildCruiseAheadRoute(veh.pose.cx, veh.pose.cz, veh.pose.yaw, 2800);
    if (!Array.isArray(points) || points.length < 2) {
      this.audio.playAutopilotCue('error');
      this._notifyStatus('前方クルーズ経路を生成できませんでした', 'warn');
      return false;
    }
    this.terreno.autopilot.neuralPolicy?.resetHidden?.(key);
    const last = points[points.length - 1];
    this.autopilotRoutes[key] = {
      targetId: 'cruise',
      goalX: last[0],
      goalZ: last[1],
      points,
      cursor: 0,
      isJetFlight: false,
      jetTrigger: null,
      stuckTimer: 0,
      stuckStage: 0,
      recoverTimer: 0,
      recoverDir: 1,
      lastCheckX: veh.pose.cx,
      lastCheckZ: veh.pose.cz,
      checkClock: 0,
    };
    this.selectedAutopilotVehicle = key;
    this.audio.playAutopilotCue('engage');
    this._notifyDriveHUD();
    return true;
  }

  startArmorAutopilotTo(goalX, goalZ, targetId = 'custom') {
    return this.startCamperAutopilotTo('armor', goalX, goalZ, targetId);
  }

  startArmorAutopilotToDynamic(kind) {
    return this.startCamperAutopilotToDynamic('armor', kind);
  }

  _notifyDriveHUD() {
    if (!this.callbacks.onDriveChange) return;
    const activeKey = this.drivingVehicle;
    const activeRiderAuto = (this.activeBuilding === 'k11' && this.autopilotRoutes.k11)
      ? 'k11'
      : ((this.activeBuilding === 'camper' && this.autopilotRoutes.camper)
        ? 'camper'
        : ((this.activeBuilding === 'armor' && this.autopilotRoutes.armor)
          ? 'armor'
          : ((this.activeBuilding === 'kei' && this.autopilotRoutes.kei) ? 'kei' : null)));
    if (!activeKey) {
      this.callbacks.onDriveChange(false, {
        vehicle: activeRiderAuto,
        autopilotActive: Boolean(this.autopilotRoutes.kei || this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.k11),
        autopilotKei: Boolean(this.autopilotRoutes.kei),
        autopilotCamper: Boolean(this.autopilotRoutes.camper),
        autopilotArmor: Boolean(this.autopilotRoutes.armor),
        autopilotK11: Boolean(this.autopilotRoutes.k11),
        ridingAutopilot: activeRiderAuto,
        jetPermitted: Boolean(this.jetFlightPermitted),
        camMode: this.driveCamMode,
      });
      return;
    }
    const veh = this._getVehicleObj(activeKey);
    if (activeKey === 'null_force' && veh) {
      const dest = veh.selectedDest || veh.queuedDest || veh.arrivedDest || null;
      let remDistM = 0;
      let etaSec = 0;
      if (veh.phase === 'HYPER_CRUISE' && veh.selectedDest) {
        remDistM = Math.hypot(veh.selectedDest.x - veh.pose.cx, veh.selectedDest.z - veh.pose.cz);
        const effSpd = Math.max(45.0, veh.horizSpeedMs || 0, NULL_FORCE.flight.maxCruiseSpeedMs * 0.72);
        etaSec = Math.max(1, Math.round(remDistM / effSpd + 3.0));
      } else if (veh.phase === 'AUTO_ASCENT') {
        const remY = Math.max(0, (veh.targetAscentY || 0) - (veh.pose.y || 0));
        const effClimb = Math.max(14.0, Math.abs(veh.velY || 0), NULL_FORCE.flight.maxAscentSpeedMs * 0.85);
        etaSec = Math.max(1, Math.round(remY / effClimb + 2.0));
      }
      const isLowFreeFlight = veh.phase === 'MANUAL_FLIGHT' && (veh.altitudeAGL || 0) < 15.0;
      const phaseLabels = {
        PARKED: '待機中（着陸）',
        MANUAL_FLIGHT: isLowFreeFlight ? '自由操縦（低空）' : '自由操縦',
        BOARDING_SEAL: '超常フィールド起動',
        AUTO_ASCENT: '自動上昇中 → 2,000m',
        HOVER_SELECT: '上空 2,000m 静止待機',
        HYPER_CRUISE: `超高速移動 → ${veh.selectedDest?.nameJp || '目的地'}`,
        SCENIC_ARRIVAL: `絶景案内中：${veh.arrivedDest?.nameJp || '展望地点'}`,
        DESCENDING_LAND: veh.autoDisembarkOnLand ? '自動着陸中（着陸後降機）' : '自動着陸中',
      };
      const displaySpeedKmh = veh.phase === 'AUTO_ASCENT' || veh.phase === 'DESCENDING_LAND'
        ? Math.round(Math.hypot(veh.horizSpeedKmh || 0, veh.vertSpeedKmh || 0))
        : Math.round(veh.horizSpeedKmh || Math.abs(veh.vertSpeedKmh || 0));
      const canAutoAscent = (veh.altitudeAGL || 0) < (NULL_FORCE.flight.autoAscentTargetAGL - 60.0)
        && veh.phase !== 'HYPER_CRUISE'
        && veh.phase !== 'DESCENDING_LAND';
      this.callbacks.onDriveChange(true, {
        vehicle: 'null_force',
        badge: 'null force',
        phase: veh.phase,
        phaseLabelJp: phaseLabels[veh.phase] || 'null force',
        speedKmh: displaySpeedKmh,
        horizSpeedKmh: Math.round(veh.horizSpeedKmh || 0),
        vertSpeedKmh: Math.round(veh.vertSpeedKmh || 0),
        altAgl: Math.round(veh.altitudeAGL || 0),
        altAsl: Math.round(veh.altitudeASL || 0),
        targetAltAgl: Math.round(NULL_FORCE.flight.autoAscentTargetAGL),
        remDistM: Math.round(remDistM),
        etaSec,
        destNameJp: dest ? dest.nameJp : '',
        queuedDestId: veh.queuedDest ? veh.queuedDest.id : null,
        arrivedDest: veh.arrivedDest || null,
        orbitEnabled: Boolean(veh.orbitEnabled),
        autoDisembarkOnLand: Boolean(veh.autoDisembarkOnLand),
        canAutoAscent,
        canAutopilot: false,
        headlightsOn: false,
        camMode: this.driveCamMode,
      });
      return;
    }
    if (activeKey === 'k11') {
      const refuelCheck = this.isK11AtRefuelStation();
      const nearSilo = Math.hypot(veh.pose.cx - NULL_EREA.originX, veh.pose.cz - NULL_EREA.originZ) < 42.0;
      this.callbacks.onDriveChange(true, {
        vehicle: 'k11',
        badge: 'K-11 TECNICA FORCES',
        speedKmh: Math.round(veh.groundSpeedKmh || 0),
        altAgl: Math.round(veh.altitudeAGL || 0),
        fuelL: Number((veh.fuelL ?? 100).toFixed(1)),
        rangeKm: Math.round((veh.fuelL ?? 100) * AIRSHIP_K11.kmPerLiter),
        windKmh: Math.round(veh.windSpeedKmh || 0),
        canRefuel: refuelCheck.canRefuel && veh.fuelL < 99.9,
        nearSilo,
        siloState: this.house.nullErea ? this.house.nullErea.silo.state : 'STORED_B40',
        headlightsOn: veh.headlightsOn,
        autopilotActive: Boolean(this.autopilotRoutes.k11),
        canAutopilot: true,
        jetPermitted: Boolean(this.jetFlightPermitted),
        camMode: this.driveCamMode,
      });
      return;
    }
    const specs = this._getVehicleJetSpecs(activeKey);
    this.callbacks.onDriveChange(true, {
      vehicle: activeKey,
      badge: activeKey === 'kei' ? 'KEI-340 2×JET' : (activeKey === 'armor' ? 'ARMOR-155 6×JET' : 'CAMPER-75 4×JET'),
      speedKmh: Math.round(Math.hypot(veh.velX || 0, veh.velZ || 0) * 3.6),
      headlightsOn: veh.headlightsOn,
      colliding: this.vehicleBlockedTimer > 0,
      autopilotActive: Boolean(this.autopilotRoutes[activeKey]),
      canAutopilot: true,
      jetPermitted: Boolean(this.jetFlightPermitted),
      jetActive: Boolean(veh.jetFlightActive),
      jetCount: veh.jetCount || specs.count,
      jetMode: veh.jetMode || 'OFF',
      jetAltAgl: Math.round(veh.jetAltitudeAGL || 0),
      camMode: this.driveCamMode,
    });
  }

  toggleVehicleHeadlights(force = null, vehicleKey = null) {
    const key = vehicleKey || this.drivingVehicle || 'camper';
    const veh = this._getVehicleObj(key);
    if (!veh || !Array.isArray(veh.headlights)) return;
    this.audio.init();
    veh.headlightsOn = force !== null ? Boolean(force) : !veh.headlightsOn;
    const beamInt = key === 'k11' ? 16.0 : (key === 'kei' ? 8.2 : (key === 'armor' ? 12.0 : 9.5));
    veh.headlights.forEach((h) => {
      h.intensity = veh.headlightsOn ? beamInt : 0.0;
    });
    this.adaptive.markShadowsDirty();
    this.audio.playClick(veh.headlightsOn, 'headlight');
    if (this.drivingVehicle === key) {
      this._notifyDriveHUD();
    }
  }

  toggleCamperHeadlights(force = null) {
    this.toggleVehicleHeadlights(force, this.drivingVehicle || 'camper');
  }

  toggleCamperDrive(force = null) {
    this.toggleVehicleDrive('camper', force);
  }

  toggleKeiDrive(force = null) {
    this.toggleVehicleDrive('kei', force);
  }

  toggleArmorDrive(force = null) {
    this.toggleVehicleDrive('armor', force);
  }

  toggleK11Pilot(force = null) {
    const k11 = this.house.airshipK11;
    if (!k11) {
      if (force !== false) this.ensureZoneLoaded('nullErea').then(() => this.toggleK11Pilot(force));
      return;
    }
    const isPiloting = this.drivingVehicle === 'k11';
    const next = force !== null ? Boolean(force) : !isPiloting;
    if (next && isPiloting) return;
    if (!next && !isPiloting) return;

    // Cleanly release any previous ground vehicle driving state before piloting K-11
    if (next && this.drivingVehicle && this.drivingVehicle !== 'k11') {
      this.toggleVehicleDrive(this.drivingVehicle, false);
    }

    this.drivingVehicle = next ? 'k11' : null;
    this.k11ClimbInput = 0;
    this.jumpOffset = 0;
    this.jumpVelY = 0;
    if (next) {
      this.inElevator = false;
      this.inExtElevator = false;
      this.inNullElevator = false;
      this.onNullLift = false;
      this.activeFlight = null;
      this.activeBuilding = 'k11';
      this.crouching = false;
      this.currentFloor = k11.dockedInSilo && this.house.nullErea && this.house.nullErea.silo.liftProgress < 0.5 ? -40 : 1;
      const seatW = vehicleLocalToWorld3D(
        k11.pose,
        AIRSHIP_K11.cabin.outerWidth,
        AIRSHIP_K11.cabin.outerLength,
        AIRSHIP_K11.pilotSeatLocal.x,
        AIRSHIP_K11.cabin.floorLocalY,
        AIRSHIP_K11.pilotSeatLocal.z,
      );
      this.playerPos.set(seatW.x, 0, seatW.z);
      this.floorY = seatW.y;
      this.eyeHeight = 1.48;
      this.targetEyeHeight = 1.48;
      this.yaw = k11.pose.yaw;
      this.pitch = -0.05;
      this.audio.playEngineStart('k11');
    } else {
      const standW = vehicleLocalToWorld3D(
        k11.pose,
        AIRSHIP_K11.cabin.outerWidth,
        AIRSHIP_K11.cabin.outerLength,
        2.40,
        AIRSHIP_K11.cabin.floorLocalY,
        2.85,
      );
      this.playerPos.set(standW.x, 0, standW.z);
      this.playerVel.set(0, 0, 0);
      this.activeBuilding = 'k11';
      this.crouching = false;
      this.currentFloor = k11.dockedInSilo && this.house.nullErea && this.house.nullErea.silo.liftProgress < 0.5 ? -40 : 1;
      this.floorY = standW.y;
      this.eyeHeight = 1.56;
      this.targetEyeHeight = 1.56;
      if (!this.autopilotRoutes.k11 && k11.altitudeAGL < 1.5) {
        this.audio.updateAirshipEngine(false, 0);
        this.audio.playEngineStop('k11');
      }
    }
    this._syncCameraFrustum();
    this._notifyDriveHUD();
  }

  _findSafeNullForceLandingSpot(prefX, prefZ) {
    const cx0 = Math.max(TERRENO_WORLD.playMinX + 45, Math.min(TERRENO_WORLD.playMaxX - 45, prefX));
    const cz0 = Math.max(TERRENO_WORLD.playMinZ + 45, Math.min(TERRENO_WORLD.playMaxZ - 45, prefZ));
    if (!this.terreno) return { x: cx0, z: cz0, groundY: -0.35 };
    const evalCandidate = (wx, wz) => {
      const x = Math.max(TERRENO_WORLD.playMinX + 45, Math.min(TERRENO_WORLD.playMaxX - 45, wx));
      const z = Math.max(TERRENO_WORLD.playMinZ + 45, Math.min(TERRENO_WORLD.playMaxZ - 45, wz));
      const gy = this.terreno.getHeightAt(x, z);
      const rv = evalMainRiver(z);
      const inRiver = Boolean(rv && Math.abs(x - rv.x) < (rv.halfWidth || 16) * 1.25 && gy < rv.waterY + 0.6);
      if (inRiver) return null;
      const basins = this.terreno.geomorph?.geologyState?.emergentWaterBasins || [];
      for (let i = 0; i < basins.length; i++) {
        const b = basins[i];
        if (!b) continue;
        if (Math.abs(x - b.cx) < b.spanX * 0.55 && Math.abs(z - b.cz) < b.spanZ * 0.55 && gy < b.waterY + 0.4) {
          return null;
        }
      }
      const gE = this.terreno.getHeightAt(x + 2.5, z);
      const gN = this.terreno.getHeightAt(x, z + 2.5);
      const slope = Math.hypot(gE - gy, gN - gy) / 2.5;
      return { x, z, groundY: gy, slope };
    };

    const direct = evalCandidate(cx0, cz0);
    if (direct && direct.slope < 0.52) return direct;
    let best = direct;
    const radii = [18, 42, 85, 160, 280];
    for (let ri = 0; ri < radii.length; ri++) {
      const r = radii[ri];
      for (let ai = 0; ai < 12; ai++) {
        const ang = (ai / 12) * Math.PI * 2;
        const cand = evalCandidate(cx0 + Math.cos(ang) * r, cz0 + Math.sin(ang) * r);
        if (!cand) continue;
        if (cand.slope < 0.42) return cand;
        if (!best || cand.slope < best.slope) best = cand;
      }
    }
    return best || { x: cx0, z: cz0, groundY: this.terreno.getHeightAt(cx0, cz0) };
  }

  toggleNullForce(force = null, opts = {}) {
    const nf = this.house?.nullForce;
    if (!nf) return;
    const isAboard = this.drivingVehicle === 'null_force';
    const next = force !== null ? Boolean(force) : !isAboard;
    if (next && isAboard) return;
    if (!next && !isAboard) return;

    if (next) {
      if (this.drivingVehicle && this.drivingVehicle !== 'null_force') {
        this.toggleVehicleDrive(this.drivingVehicle, false);
      }
      this.audio.init();
      this.drivingVehicle = 'null_force';
      this.driveCamMode = 'cockpit'; // Seated inside the 2-person curved-window white cabin!
      this.inElevator = false;
      this.inExtElevator = false;
      this.inNullElevator = false;
      this.onNullLift = false;
      this.activeFlight = null;
      this.activeBuilding = 'null_force';
      this.currentFloor = 1;
      this.crouching = false;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
      this.playerVel.set(0, 0, 0);

      const eyeW = this.nullForceLocalToWorld3D(
        NULL_FORCE.cabin.eyeRel.x,
        NULL_FORCE.cabin.eyeRel.y,
        NULL_FORCE.cabin.eyeRel.z,
      );
      this.playerPos.set(eyeW.x, 0, eyeW.z);
      this.floorY = eyeW.y - 1.24;
      this.eyeHeight = 1.24;
      this.targetEyeHeight = 1.24;
      this.yaw = nf.pose.yaw || 0;
      this.pitch = -0.02;

      nf.autoDisembarkOnLand = false;
      nf.orbitEnabled = false;
      nf.landTarget = null;
      nf.steerInput = 0;
      nf.throttleInput = 0;
      this.nfClimbInput = 0;
      const surfY = this.terreno ? this.terreno.getHeightAt(nf.pose.cx, nf.pose.cz) : -0.35;
      nf.altitudeAGL = Math.max(0, nf.pose.y - surfY);

      if (this.audio.playNullForceChime) this.audio.playNullForceChime('board');

      if (opts.autoAscent && (nf.phase === 'PARKED' || nf.phase === 'MANUAL_FLIGHT' || nf.phase === 'DESCENDING_LAND' || nf.altitudeAGL < 120.0)) {
        nf.launchGroundY = surfY;
        const maxLocalY = NULL_FORCE.flight.maxAltitudeASL - TERRENO_WORLD.baseElevationASL;
        nf.targetAscentY = Math.min(maxLocalY, surfY + NULL_FORCE.flight.autoAscentTargetAGL);
        nf.phase = 'BOARDING_SEAL';
        nf.phaseTimer = 0;
        nf.selectedDest = null;
        nf.arrivedDest = null;
        this._notifyStatus('null force 搭乗 — 上空 2,000m へ自動上昇開始（最大時速 100km・WASDでいつでも自由操縦可）', 'ok');
      } else if (nf.phase === 'HOVER_SELECT') {
        if (this.callbacks.onNullForceSelectReady) {
          this.callbacks.onNullForceSelectReady(this.getNullForceScenicLocations());
        }
      } else if (nf.phase !== 'HYPER_CRUISE') {
        // Immediate free steering right at current altitude (even on ground hover without ascending to 2,000m!)
        nf.phase = 'MANUAL_FLIGHT';
        nf.phaseTimer = 0;
        nf.selectedDest = null;
        nf.queuedDest = null;
        nf.arrivedDest = null;
        this._notifyStatus('null force 搭乗 — WASD/スティックで自由操縦（最大950km/h）・「2000m上昇」や「絶景選択」も利用可能', 'ok');
      }
      this._syncCameraFrustum();
      this._notifyDriveHUD();
      return;
    }

    // Disembarking: If still high in the air, initiate smooth automated landing first for safety!
    this.nfClimbInput = 0;
    const surfY = this.terreno ? this.terreno.getHeightAt(nf.pose.cx, nf.pose.cz) : -0.35;
    nf.altitudeAGL = Math.max(0, nf.pose.y - surfY);
    if (!opts.forceInstant && nf.altitudeAGL > 2.6) {
      this.commandNullForceLand(true);
      return;
    }

    // Landed on ground -> safely step out beside the left flank of null force!
    this.drivingVehicle = null;
    this.activeBuilding = 'courtyard';
    this.currentFloor = 1;
    nf.phase = 'PARKED';
    nf.velX = 0;
    nf.velY = 0;
    nf.velZ = 0;
    nf.yawRate = 0;
    nf.steerInput = 0;
    nf.throttleInput = 0;
    nf.horizSpeedMs = 0;
    nf.horizSpeedKmh = 0;
    nf.vertSpeedKmh = 0;
    nf.totalSpeedKmh = 0;
    nf.autoDisembarkOnLand = false;
    nf.orbitEnabled = false;
    nf.pose.pitch = 0;
    nf.pose.roll = 0;
    nf.pose.y = surfY + NULL_FORCE.hull.hoverRestClearance;
    nf.altitudeAGL = NULL_FORCE.hull.hoverRestClearance;
    nf.syncTransform(0);

    // Choose collision-free exterior exit point around the white ellipsoid
    const exitOffsets = [
      [-2.45, 0.40], [2.45, 0.40], [0.0, 3.10], [0.0, -3.10],
      [-2.80, -1.20], [2.80, -1.20],
    ];
    let ex = nf.pose.cx - 2.45;
    let ez = nf.pose.cz + 0.40;
    const c = Math.cos(nf.pose.yaw || 0);
    const s = Math.sin(nf.pose.yaw || 0);
    for (let i = 0; i < exitOffsets.length; i++) {
      const [ox, oz] = exitOffsets[i];
      const wx = nf.pose.cx + ox * c + oz * s;
      const wz = nf.pose.cz - ox * s + oz * c;
      if (!this._collidesAt(wx, wz)) {
        ex = wx;
        ez = wz;
        break;
      }
    }
    const exitGY = this.terreno ? this.terreno.getHeightAt(ex, ez) : -0.35;
    this.playerPos.set(ex, 0, ez);
    this.floorY = exitGY;
    this.eyeHeight = 1.56;
    this.targetEyeHeight = 1.56;
    this.playerVel.set(0, 0, 0);
    this.yaw = Math.atan2(-(nf.pose.cx - ex), -(nf.pose.cz - ez));
    this.pitch = -0.04;
    if (this.audio.updateNullForceField) this.audio.updateNullForceField(false, 0);
    if (this.callbacks.onNullForceOverlayClose) this.callbacks.onNullForceOverlayClose();
    this._syncCameraFrustum();
    this._notifyDriveHUD();
    this._notifyStatus('null force から降機しました', 'info');
  }

  commandNullForceAutoAscent() {
    const nf = this.house?.nullForce;
    if (!nf) return false;
    this.audio.init();
    if (this.drivingVehicle !== 'null_force') {
      this.toggleNullForce(true, { autoAscent: true });
      return true;
    }
    const surfY = this.terreno ? this.terreno.getHeightAt(nf.pose.cx, nf.pose.cz) : -0.35;
    const maxLocalY = NULL_FORCE.flight.maxAltitudeASL - TERRENO_WORLD.baseElevationASL;
    nf.launchGroundY = surfY;
    nf.targetAscentY = Math.min(maxLocalY, surfY + NULL_FORCE.flight.autoAscentTargetAGL);
    nf.selectedDest = null;
    nf.arrivedDest = null;
    nf.orbitEnabled = false;
    nf.autoDisembarkOnLand = false;
    nf.landTarget = null;
    nf.phase = 'AUTO_ASCENT';
    nf.phaseTimer = 0;
    if (this.audio.playNullForceChime) this.audio.playNullForceChime('board');
    if (this.callbacks.onNullForceOverlayClose) this.callbacks.onNullForceOverlayClose();
    this._notifyStatus('上空 2,000m へ自動上昇開始（最大時速 100km・WASDでいつでも自由操縦へ戻せます）', 'ok');
    this._notifyDriveHUD();
    return true;
  }

  selectNullForceDestination(destOrId) {
    const nf = this.house?.nullForce;
    if (!nf) return null;
    const locations = this.getNullForceScenicLocations();
    const dest = typeof destOrId === 'string'
      ? locations.find((l) => l.id === destOrId)
      : destOrId;
    if (!dest || !Number.isFinite(dest.x) || !Number.isFinite(dest.z)) return null;

    this.audio.init();
    nf.autoDisembarkOnLand = false;
    nf.orbitEnabled = false;
    nf.landTarget = null;

    // If not aboard yet, board smoothly without waiting on forced 2,000m climb!
    if (this.drivingVehicle !== 'null_force') {
      this.toggleNullForce(true);
    }

    // If explicitly ascending to 2,000m via AUTO_ASCENT, queue for hyper-launch at 2,000m!
    if (nf.phase === 'BOARDING_SEAL' || nf.phase === 'AUTO_ASCENT') {
      nf.queuedDest = dest;
      if (this.audio.playNullForceChime) this.audio.playNullForceChime('board');
      this._notifyStatus(`目的地予約：${dest.nameJp} — 上空 2,000m 到達後、最大950km/hで発進します`, 'ok');
      this._notifyDriveHUD();
      return dest;
    }

    // From MANUAL_FLIGHT, HOVER_SELECT, SCENIC_ARRIVAL, or anywhere -> launch 950 km/h hyper-cruise immediately!
    this._launchNullForceHyperCruise(dest);
    return dest;
  }

  selectNullForceCustomPoint(wx, wz, label = 'マップ指定絶景地点') {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
    const clampedX = Math.max(TERRENO_WORLD.playMinX + 60, Math.min(TERRENO_WORLD.playMaxX - 60, wx));
    const clampedZ = Math.max(TERRENO_WORLD.playMinZ + 60, Math.min(TERRENO_WORLD.playMaxZ - 60, wz));
    const gy = this.terreno ? this.terreno.getHeightAt(clampedX, clampedZ) : 0;
    const elevASL = Math.round(TERRENO_WORLD.baseElevationASL + gy);
    const customDest = {
      id: `custom_${Math.round(clampedX)}_${Math.round(clampedZ)}`,
      code: 'PIN',
      category: 'custom',
      categoryJp: '任意地点',
      nameJp: typeof label === 'string' && label !== 'custom' ? label : `指定地点 (EL ${elevASL >= 0 ? '+' : ''}${elevASL}m)`,
      subtitleJp: `X ${Math.round(clampedX)}m / Z ${Math.round(clampedZ)}m`,
      guideNoteJp: 'マップで指定されたロケーション上空へ超高速自動案内しました。',
      x: clampedX,
      z: clampedZ,
      focusX: clampedX,
      focusZ: clampedZ - 140,
      viewAGL: 140,
      landX: clampedX,
      landZ: clampedZ,
      elevASL,
    };
    return this.selectNullForceDestination(customDest);
  }

  _launchNullForceHyperCruise(dest) {
    const nf = this.house?.nullForce;
    if (!nf || !dest) return;
    nf.selectedDest = dest;
    nf.queuedDest = null;
    nf.arrivedDest = null;
    nf.orbitEnabled = false;
    nf.autoDisembarkOnLand = false;
    const curSurfY = this.terreno ? this.terreno.getHeightAt(nf.pose.cx, nf.pose.cz) : 0;
    const destSurfY = this.terreno ? this.terreno.getHeightAt(dest.x, dest.z) : 0;
    const distM = Math.hypot(dest.x - nf.pose.cx, dest.z - nf.pose.cz);
    // Maintain high scenic cruise corridor (preserve high altitude if already aloft, or climb cleanly over ridges from ground)
    const minCorridor = Math.max(curSurfY, destSurfY) + (distM > 2500 ? 680.0 : 220.0);
    nf.cruiseFloorY = Math.max(nf.pose.y, minCorridor);
    nf.phase = 'HYPER_CRUISE';
    nf.phaseTimer = 0;
    if (this.audio.playNullForceChime) this.audio.playNullForceChime('warp_launch');
    if (this.callbacks.onNullForceOverlayClose) this.callbacks.onNullForceOverlayClose();
    this._notifyStatus(`null force 超高速発進 → ${dest.nameJp}（最大時速 950km）`, 'ok');
    this._notifyDriveHUD();
  }

  commandNullForceLand(autoDisembark = false) {
    const nf = this.house?.nullForce;
    if (!nf) return;
    const prefX = nf.arrivedDest?.landX ?? nf.pose.cx;
    const prefZ = nf.arrivedDest?.landZ ?? nf.pose.cz;
    const spot = this._findSafeNullForceLandingSpot(prefX, prefZ);
    nf.landTarget = spot;
    nf.selectedDest = null;
    nf.queuedDest = null;
    nf.orbitEnabled = false;
    nf.autoDisembarkOnLand = Boolean(autoDisembark);
    nf.phase = 'DESCENDING_LAND';
    nf.phaseTimer = 0;
    if (this.callbacks.onNullForceOverlayClose) this.callbacks.onNullForceOverlayClose();
    this._notifyStatus(
      autoDisembark ? '安全のため自動着陸します（着陸完了後に自動降機）' : 'null force 自動着陸シーケンス開始',
      'info',
    );
    this._notifyDriveHUD();
  }

  toggleNullForceOrbit(force = null) {
    const nf = this.house?.nullForce;
    if (!nf) return false;
    nf.orbitEnabled = force !== null ? Boolean(force) : !nf.orbitEnabled;
    if (nf.orbitEnabled && nf.arrivedDest) {
      const fx = nf.arrivedDest.focusX ?? nf.arrivedDest.x;
      const fz = nf.arrivedDest.focusZ ?? nf.arrivedDest.z;
      nf.orbitAngle = Math.atan2(nf.pose.cz - fz, nf.pose.cx - fx);
      this._notifyStatus('絶景パノラマ周回モード ON', 'ok');
    } else {
      this._notifyStatus('絶景パノラマ周回モード OFF', 'info');
    }
    this._notifyDriveHUD();
    return nf.orbitEnabled;
  }

  summonNullForceToPlayer() {
    const nf = this.house?.nullForce;
    if (!nf) return false;
    if (this.drivingVehicle === 'null_force') {
      this._notifyStatus('すでに null force に搭乗中です', 'info');
      return true;
    }
    if (this.currentFloor < 1) {
      this._notifyStatus('地上へ出てから null force を呼び出してください', 'warn');
      return false;
    }
    this.audio.init();
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const prefX = this.playerPos.x + fwdX * 7.5;
    const prefZ = this.playerPos.z + fwdZ * 7.5;
    const spot = this._findSafeNullForceLandingSpot(prefX, prefZ);
    nf.phase = 'PARKED';
    nf.velX = 0; nf.velY = 0; nf.velZ = 0;
    nf.horizSpeedMs = 0; nf.horizSpeedKmh = 0; nf.vertSpeedKmh = 0; nf.totalSpeedKmh = 0;
    nf.selectedDest = null; nf.queuedDest = null; nf.arrivedDest = null;
    nf.pose.cx = spot.x;
    nf.pose.cz = spot.z;
    nf.pose.y = spot.groundY + NULL_FORCE.hull.hoverRestClearance;
    nf.pose.yaw = _wrapAnglePi(Math.atan2(-(this.playerPos.x - spot.x), -(this.playerPos.z - spot.z)) + 0.55);
    nf.pose.pitch = 0;
    nf.pose.roll = 0;
    nf.altitudeAGL = NULL_FORCE.hull.hoverRestClearance;
    nf.altitudeASL = Math.round(TERRENO_WORLD.baseElevationASL + nf.pose.y);
    nf.syncTransform(0);
    if (this.audio.playNullForceChime) this.audio.playNullForceChime('ascent_ready');
    this._notifyStatus('純白の飛行物体「null force」が静かに目前へ現れました', 'ok');
    return true;
  }

  _snapDoorVisualProgress(door) {
    if (!door || !door.pivot) return;
    if (door.kind === 'swing') door.pivot.rotation.y = door.openAngle * door.progress;
    else if (door.kind === 'liftgate') door.pivot.rotation.x = door.openAngle * door.progress;
    else if (door.kind === 'rollup') door.pivot.position.y = door.closedY + door.openLiftY * door.progress;
    else if (door.axis === 'x') door.pivot.position.x = door.closedPos.x + door.slideDelta * door.progress;
    else door.pivot.position.z = door.closedPos.z + door.slideDelta * door.progress;
    door.pivot.updateMatrixWorld(true);
  }

  _findSafeVehicleExitWorld(activeKey) {
    const prevFloor = this.currentFloor;
    this.currentFloor = 1;
    let chosen = null;

    if (activeKey === 'camper') {
      // Immediately slide cockpit bulkhead door DC-01 open so player NEVER gets trapped or snagged!
      const dc01 = this.house.interactiveDoors.find((d) => d.id === 'DC-01');
      if (dc01) {
        dc01.isOpen = true;
        dc01.progress = Math.max(dc01.progress, 0.92);
        dc01.autoHoldTimer = 2.6;
        this._snapDoorVisualProgress(dc01);
      }
      const cands = [
        [1.35, 1.54],
        [1.35, 1.92],
        [1.35, 2.48],
        [1.35, 0.92],
      ];
      for (const [lx, lz] of cands) {
        const w = vehicleLocalToWorld3D(this.house.camper.pose, CAMPER.width, CAMPER.length, lx, CAMPER.floor1WorldY, lz);
        if (!this._collidesAt(w.x, w.z)) {
          chosen = {
            x: w.x,
            z: w.z,
            building: 'camper',
            eye: 1.54,
            floorY: w.y,
          };
          break;
        }
      }
      if (!chosen) {
        const w = vehicleLocalToWorld3D(this.house.camper.pose, CAMPER.width, CAMPER.length, 1.35, CAMPER.floor1WorldY, 1.54);
        chosen = {
          x: w.x,
          z: w.z,
          building: 'camper',
          eye: 1.54,
          floorY: w.y,
        };
      }
    } else if (activeKey === 'armor') {
      const cands = [
        [1.55, 2.15],
        [1.18, 2.25],
        [1.12, 2.85],
        [1.15, 3.60],
      ];
      for (const [lx, lz] of cands) {
        const w = vehicleLocalToWorld3D(this.house.armorCamper.pose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, lx, ARMOR_CAMPER.floorWorldY, lz);
        if (!this._collidesAt(w.x, w.z)) {
          chosen = {
            x: w.x,
            z: w.z,
            building: 'armor',
            eye: 1.56,
            floorY: w.y,
          };
          break;
        }
      }
      if (!chosen) {
        const w = vehicleLocalToWorld3D(this.house.armorCamper.pose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, 1.55, ARMOR_CAMPER.floorWorldY, 2.15);
        chosen = {
          x: w.x,
          z: w.z,
          building: 'armor',
          eye: 1.56,
          floorY: w.y,
        };
      }
    } else {
      // KEI-340: If airborne on jet engines, stay safely inside the cabin cargo bay!
      if (this.house.kei?.jetFlightActive && (this.house.kei.jetAltitudeAGL || 0) > 1.0) {
        const inCargo = vehicleLocalToWorld3D(this.house.kei.pose, KEI.width, KEI.length, 0.64, KEI.floorWorldY, 1.66);
        chosen = {
          x: inCargo.x,
          z: inCargo.z,
          building: 'kei',
          eye: 1.04,
          floorY: inCargo.y,
        };
      } else {
      // Otherwise prefer stepping cleanly outside beside the driver's door (opening DK-D),
      // falling back to left side (DK-L) or clear interior cargo bay so player NEVER gets stuck!
      const dkD = this.house.interactiveDoors.find((d) => d.id === 'DK-D');
      const dkL = this.house.interactiveDoors.find((d) => d.id === 'DK-L');
      const extRight = vehicleLocalToWorld3D(this.house.kei.pose, KEI.width, KEI.length, 1.92, 0.0, 0.78);
      if (!this._collidesAt(extRight.x, extRight.z)) {
        if (dkD) {
          dkD.isOpen = true;
          dkD.progress = Math.max(dkD.progress, 0.85);
          dkD.autoHoldTimer = 2.4;
          this._snapDoorVisualProgress(dkD);
        }
        chosen = { x: extRight.x, z: extRight.z, building: 'courtyard', eye: 1.56, floorY: this._computeFloorY(extRight.x, extRight.z) };
      } else {
        const extLeft = vehicleLocalToWorld3D(this.house.kei.pose, KEI.width, KEI.length, -0.46, 0.0, 1.66);
        if (!this._collidesAt(extLeft.x, extLeft.z)) {
          if (dkL) {
            dkL.isOpen = true;
            dkL.progress = Math.max(dkL.progress, 0.85);
            dkL.autoHoldTimer = 2.4;
            this._snapDoorVisualProgress(dkL);
          }
          chosen = { x: extLeft.x, z: extLeft.z, building: 'courtyard', eye: 1.56, floorY: this._computeFloorY(extLeft.x, extLeft.z) };
        } else {
          if (dkL) {
            dkL.isOpen = true;
            dkL.progress = Math.max(dkL.progress, 0.85);
            dkL.autoHoldTimer = 2.4;
            this._snapDoorVisualProgress(dkL);
          }
          const inCargo = vehicleLocalToWorld3D(this.house.kei.pose, KEI.width, KEI.length, 0.64, KEI.floorWorldY, 1.66);
          chosen = {
            x: inCargo.x,
            z: inCargo.z,
            building: 'kei',
            eye: 1.04,
            floorY: inCargo.y,
          };
        }
      }
      }
    }

    this.currentFloor = prevFloor;
    return chosen;
  }

  toggleVehicleDrive(vehicleKey, force = null) {
    if (vehicleKey === 'null_force' || (force === false && this.drivingVehicle === 'null_force') || (force === null && this.drivingVehicle === 'null_force' && !vehicleKey)) {
      return this.toggleNullForce(force);
    }
    if (vehicleKey === 'k11' || (force === false && this.drivingVehicle === 'k11') || (force === null && this.drivingVehicle === 'k11' && !vehicleKey)) {
      return this.toggleK11Pilot(force);
    }
    const isDrivingThis = this.drivingVehicle === vehicleKey;
    const next = force !== null ? Boolean(force) : !isDrivingThis;
    if (next && this.drivingVehicle === vehicleKey) return;
    if (!next && !this.drivingVehicle) return;

    this.vehJetClimbInput = 0;

    // Cleanly exit any currently driven different vehicle before entering the target vehicle!
    if (next && this.drivingVehicle && this.drivingVehicle !== vehicleKey) {
      if (this.drivingVehicle === 'null_force') {
        this.toggleNullForce(false, { forceInstant: true });
      } else if (this.drivingVehicle === 'k11') {
        this.toggleK11Pilot(false);
      } else {
        const prevKey = this.drivingVehicle;
        const prevVeh = this._getVehicleObj(prevKey);
        if (prevVeh?.driveProp) prevVeh.driveProp.isOn = false;
        if (!this.autopilotRoutes[prevKey] && prevVeh) {
          prevVeh.speed = 0;
          prevVeh.velX = 0;
          prevVeh.velZ = 0;
          prevVeh.slipSpeed = 0;
          if (prevVeh.jetFlightActive) prevVeh.jetForceLand = true;
          const prevProf = prevKey === 'kei' ? 'kei' : (prevKey === 'armor' ? 'armor' : 'diesel');
          this.audio.updateEngine(false, 0, prevProf);
          if (this.audio.updateVehicleJet) this.audio.updateVehicleJet(false, 0);
        }
        this.drivingVehicle = null;
      }
    }

    const activeKey = next ? vehicleKey : this.drivingVehicle;
    const veh = this._getVehicleObj(activeKey);
    if (!veh) return;
    const engProfile = activeKey === 'kei' ? 'kei' : (activeKey === 'armor' ? 'armor' : 'diesel');
    const keepAutopilotRunning = !next && Boolean(this.autopilotRoutes[activeKey]);

    this.drivingVehicle = next ? activeKey : null;
    if (veh.driveProp) veh.driveProp.isOn = next;
    this.jumpOffset = 0;
    this.jumpVelY = 0;

    // Only zero speed when entering manually OR exiting without active autopilot!
    if (!keepAutopilotRunning) {
      veh.speed = 0;
      veh.velX = 0;
      veh.velZ = 0;
      veh.slipSpeed = 0;
    }

    if (next) {
      this.inElevator = false;
      this.inExtElevator = false;
      this.inNullElevator = false;
      this.onNullLift = false;
      this.currentFloor = 1;
      this.activeFlight = null;
      this.crouching = false;
      if (activeKey === 'camper') {
        const dc1 = this.house.interactiveDoors.find((d) => d.id === 'DC-1');
        if (dc1) dc1.isOpen = false;
        this.activeBuilding = 'camper';
        const seatW = vehicleLocalToWorld3D(veh.pose, CAMPER.width, CAMPER.length, 0.72, CAMPER.floor1WorldY, 0.68);
        this.playerPos.set(seatW.x, 0, seatW.z);
        this.floorY = seatW.y;
        this.eyeHeight = 1.44;
        this.targetEyeHeight = 1.44;
        this.yaw = veh.pose.yaw;
        this.pitch = -0.06;
      } else if (activeKey === 'armor') {
        ['DAM-1', 'DAM-R'].forEach((id) => {
          const d = this.house.interactiveDoors.find((x) => x.id === id);
          if (d) d.isOpen = false;
        });
        this.activeBuilding = 'armor';
        const seatW = vehicleLocalToWorld3D(veh.pose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, ARMOR_CAMPER.driverSeatLocal.x, ARMOR_CAMPER.floorWorldY, 1.06);
        this.playerPos.set(seatW.x, 0, seatW.z);
        this.floorY = seatW.y;
        this.eyeHeight = 1.54;
        this.targetEyeHeight = 1.54;
        this.yaw = veh.pose.yaw;
        this.pitch = -0.05;
      } else {
        ['DK-D', 'DK-L', 'DK-R'].forEach((id) => {
          const d = this.house.interactiveDoors.find((x) => x.id === id);
          if (d) d.isOpen = false;
        });
        this.activeBuilding = 'kei';
        const seatW = vehicleLocalToWorld3D(veh.pose, KEI.width, KEI.length, KEI.driverSeatLocal.x, KEI.floorWorldY, 0.68);
        this.playerPos.set(seatW.x, 0, seatW.z);
        this.floorY = seatW.y;
        this.eyeHeight = 1.04;
        this.targetEyeHeight = 1.04;
        this.yaw = veh.pose.yaw;
        this.pitch = -0.06;
      }
      this.audio.playEngineStart(engProfile);
      if (this.audio.playSeatbeltLatch) this.audio.playSeatbeltLatch(true);
      this.toggleVehicleHeadlights(true, activeKey);
    } else {
      const exitInfo = this._findSafeVehicleExitWorld(activeKey);
      this.playerPos.set(exitInfo.x, 0, exitInfo.z);
      this.playerVel.set(0, 0, 0);
      this.activeBuilding = exitInfo.building;
      this.floorY = exitInfo.floorY;
      this.eyeHeight = exitInfo.eye;
      this.targetEyeHeight = exitInfo.eye;
      this.crouching = false;
      if (!keepAutopilotRunning) {
        if (veh.jetFlightActive) veh.jetForceLand = true;
        this.audio.updateEngine(false, 0, engProfile);
        if (this.audio.updateVehicleJet) this.audio.updateVehicleJet(false, 0);
        this.audio.playEngineStop(engProfile);
        if (this.audio.playHandbrakeRatchet) this.audio.playHandbrakeRatchet(true);
      }
    }

    this._syncCameraFrustum();
    this._notifyDriveHUD();
  }

  _applyVehicleTerrainPose(veh, kind, stepLift = 0, dt = 0, instant = false) {
    if (!veh || !veh.pose) return;
    const cx = Number.isFinite(veh.pose.cx) ? veh.pose.cx : 0;
    const cz = Number.isFinite(veh.pose.cz) ? veh.pose.cz : 0;
    const yaw = _wrapAnglePi(veh.pose.yaw);
    veh.pose.cx = cx;
    veh.pose.cz = cz;
    veh.pose.yaw = yaw;
    let targetY = 0;
    let targetPitch = 0;
    let targetRoll = 0;

    if (this.terreno) {
      const isKei = kind === true || kind === 'kei';
      const isArmor = kind === 'armor';
      const isCont = kind === 'container';
      const halfWB = isArmor ? 5.60 : (isCont ? 1.55 : (isKei ? 1.15 : 2.35));
      const halfTr = isArmor ? 1.38 : (isCont ? 0.88 : (isKei ? 0.65 : 1.15));
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);

      const safeH = (qx, qz, fb = 0) => {
        const h = this.terreno.getHeightAt(qx, qz);
        return Number.isFinite(h) ? h : fb;
      };
      // Smooth 7-point multi-wheel tire contact patch (eliminates single-point bump jitter!)
      const yCenter = safeH(cx, cz, Number.isFinite(veh.pose.y) ? veh.pose.y - 0.35 : 0);
      const yFL = safeH(cx + fx * halfWB - rx * halfTr, cz + fz * halfWB - rz * halfTr, yCenter);
      const yFR = safeH(cx + fx * halfWB + rx * halfTr, cz + fz * halfWB + rz * halfTr, yCenter);
      const yRL = safeH(cx - fx * halfWB - rx * halfTr, cz - fz * halfWB - rz * halfTr, yCenter);
      const yRR = safeH(cx - fx * halfWB + rx * halfTr, cz - fz * halfWB + rz * halfTr, yCenter);
      const yML = safeH(cx - rx * halfTr, cz - rz * halfTr, yCenter);
      const yMR = safeH(cx + rx * halfTr, cz + rz * halfTr, yCenter);

      const yFront = (yFL + yFR) * 0.5;
      const yRear = (yRL + yRR) * 0.5;
      const yLeft = (yFL + yML + yRL) / 3.0;
      const yRight = (yFR + yMR + yRR) / 3.0;

      const avgGround = 0.28 * yCenter + 0.18 * (yFront + yRear + yLeft + yRight);
      const safeLift = Number.isFinite(veh.suspLift) ? veh.suspLift : 0;
      const safeStep = Number.isFinite(stepLift) ? stepLift : 0;
      targetY = avgGround + 0.35 + safeLift + safeStep * 0.22;
      targetPitch = Math.max(-0.46, Math.min(0.46, Math.atan2(yFront - yRear, 2 * halfWB)));
      targetRoll = Math.max(-0.42, Math.min(0.42, Math.atan2(yRight - yLeft, 2 * halfTr)));
    }

    const poseHasValidSpring = Number.isFinite(veh.pose.y)
      && Number.isFinite(veh.pose.pitch)
      && Number.isFinite(veh.pose.roll)
      && (veh._pitchVel === undefined || Number.isFinite(veh._pitchVel))
      && (veh._rollVel === undefined || Number.isFinite(veh._rollVel))
      && (veh._heaveVel === undefined || Number.isFinite(veh._heaveVel));

    // Critically-damped 2nd-order hydraulic overland suspension spring-damper -> buttery smooth tilt!
    if (instant || !Number.isFinite(dt) || dt <= 0 || !poseHasValidSpring) {
      veh.pose.y = targetY;
      veh.pose.pitch = targetPitch;
      veh.pose.roll = targetRoll;
      veh._pitchVel = 0;
      veh._rollVel = 0;
      veh._heaveVel = 0;
    } else {
      const clampedDt = Math.min(dt, 0.05);
      const isKei = kind === true || kind === 'kei';
      const isArmor = kind === 'armor';
      const wPitch = isArmor ? 5.6 : (isKei ? 8.2 : 6.6);
      const wRoll = isArmor ? 5.4 : (isKei ? 7.8 : 6.2);
      const wHeave = isArmor ? 10.5 : 12.5;
      const zeta = 0.94; // Critically damped -> silky zero-oscillation response!

      // Semi-implicit Euler spring integration (unconditionally stable at 60/120 Hz!)
      let pv = veh._pitchVel || 0;
      let rv = veh._rollVel || 0;
      let yv = veh._heaveVel || 0;
      const curY = veh.pose.y;
      const curPitch = veh.pose.pitch;
      const curRoll = veh.pose.roll;

      pv += ((targetPitch - curPitch) * (wPitch * wPitch) - pv * (2 * zeta * wPitch)) * clampedDt;
      rv += ((targetRoll - curRoll) * (wRoll * wRoll) - rv * (2 * zeta * wRoll)) * clampedDt;
      yv += ((targetY - curY) * (wHeave * wHeave) - yv * (2 * zeta * wHeave)) * clampedDt;

      const rawPitch = curPitch + pv * clampedDt;
      const rawRoll = curRoll + rv * clampedDt;
      veh.pose.pitch = Math.max(-0.48, Math.min(0.48, rawPitch));
      veh.pose.roll = Math.max(-0.44, Math.min(0.44, rawRoll));
      if (rawPitch !== veh.pose.pitch) pv = 0;
      if (rawRoll !== veh.pose.roll) rv = 0;

      // Keep chassis height tightly tracked to ground while damping sharp bumps
      const nextY = curY + yv * clampedDt;
      if (Math.abs(nextY - targetY) > 1.2) {
        veh.pose.y = targetY;
        yv = 0;
      } else {
        veh.pose.y = nextY;
      }

      veh._pitchVel = pv;
      veh._rollVel = rv;
      veh._heaveVel = yv;
    }

    veh.root.position.set(cx, veh.pose.y, cz);
    veh.root.rotation.order = 'YXZ';
    veh.root.rotation.set(veh.pose.pitch, yaw, veh.pose.roll);
    veh.root.updateMatrixWorld(true);
  }

  _updateTowedContainer(movedDist = 0, dt = 0) {
    const cont = this.house.towContainer;
    if (!cont || !cont.hitched) return;
    const armor = this.house.armorCamper;
    const rearDist = ARMOR_CAMPER.hitchLocalZ - ARMOR_CAMPER.length * 0.5;
    const hx = armor.pose.cx + Math.sin(armor.pose.yaw) * rearDist;
    const hz = armor.pose.cz + Math.cos(armor.pose.yaw) * rearDist;
    const dHitch = TOW_CONTAINER.length * 0.5 + TOW_CONTAINER.drawbarLength;

    const dx = hx - cont.pose.cx;
    const dz = hz - cont.pose.cz;
    let nextYaw = armor.pose.yaw;
    if (Math.hypot(dx, dz) > 0.01) {
      const desiredYaw = Math.atan2(-dx, -dz);
      let delta = _wrapAnglePi(desiredYaw - armor.pose.yaw);
      // Clamp articulation angle to ±62° so trailer follows naturally without jackknifing into rear bumper
      delta = Math.max(-1.08, Math.min(1.08, delta));
      nextYaw = _wrapAnglePi(armor.pose.yaw + delta);
    }

    let nextCx = hx + Math.sin(nextYaw) * dHitch;
    let nextCz = hz + Math.cos(nextYaw) * dHitch;
    const armorAirborne = Boolean(armor.jetFlightActive && (armor.jetAltitudeAGL || 0) > 0.65);

    // Prevent hitched trailer from clipping into buildings/other vehicles/world perimeter when on ground
    if (!armorAirborne && this._containerBlockedAt(nextCx, nextCz, nextYaw)) {
      const alignedYaw = armor.pose.yaw;
      const altCx = hx + Math.sin(alignedYaw) * dHitch;
      const altCz = hz + Math.cos(alignedYaw) * dHitch;
      if (!this._containerBlockedAt(altCx, altCz, alignedYaw)) {
        nextYaw = alignedYaw;
        nextCx = altCx;
        nextCz = altCz;
      } else {
        nextCx = Math.max(TERRENO_WORLD.playMinX + 4, Math.min(TERRENO_WORLD.playMaxX - 4, nextCx));
        nextCz = Math.max(TERRENO_WORLD.playMinZ + 4, Math.min(TERRENO_WORLD.playMaxZ - 4, nextCz));
      }
    } else if (armorAirborne) {
      nextCx = Math.max(TERRENO_WORLD.playMinX + 4, Math.min(TERRENO_WORLD.playMaxX - 4, nextCx));
      nextCz = Math.max(TERRENO_WORLD.playMinZ + 4, Math.min(TERRENO_WORLD.playMaxZ - 4, nextCz));
    }

    cont.pose.yaw = nextYaw;
    cont.pose.cx = nextCx;
    cont.pose.cz = nextCz;
    if (armorAirborne) {
      cont.pose.y = armor.pose.y;
      cont.pose.pitch = (armor.pose.pitch || 0) * 0.65;
      cont.pose.roll = (armor.pose.roll || 0) * 0.65;
      if (cont.root) {
        cont.root.position.set(cont.pose.cx, cont.pose.y, cont.pose.cz);
        cont.root.rotation.order = 'YXZ';
        cont.root.rotation.set(cont.pose.pitch, cont.pose.yaw, cont.pose.roll);
        cont.root.updateMatrixWorld(true);
      }
    } else {
      this._applyVehicleTerrainPose(cont, 'container', 0, dt, dt <= 0);
      if (Math.abs(movedDist) > 0.0001) {
        const spin = movedDist / TOW_CONTAINER.wheelRadius;
        cont.wheelMeshes.forEach((w) => { w.rotation.x -= spin; });
        if (cont.root) cont.root.updateMatrixWorld(true);
      }
    }
  }

  _resetVehicleDynamics(veh) {
    if (!veh) return;
    veh.speed = 0;
    veh.velX = 0;
    veh.velZ = 0;
    veh.slipSpeed = 0;
    veh.suspLift = 0;
    veh.suspVelY = 0;
    veh._pitchVel = 0;
    veh._rollVel = 0;
    veh._heaveVel = 0;
    veh.jetFlightActive = false;
    veh.jetPhase = 'GROUND';
    veh.jetMode = 'OFF';
    veh.jetForceLand = false;
    veh.jetThrust = 0;
    veh.jetVtolBlend = 0;
    veh.jetVelY = 0;
    veh.jetAltitudeAGL = 0;
    veh.cliffFailTimer = 0;
  }

  setCamperPose(cx, cz, yaw = 0, force = false) {
    const camper = this.house.camper;
    if (!camper || !Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(yaw)) return false;
    const nyaw = _wrapAnglePi(yaw);
    if (!force && this._camperCollidesAt(cx, cz, nyaw).hit) return false;
    camper.pose.cx = cx;
    camper.pose.cz = cz;
    camper.pose.yaw = nyaw;
    this._resetVehicleDynamics(camper);
    this._applyVehicleTerrainPose(camper, 'camper', 0, 0, true);
    this.adaptive.markShadowsDirty();
    return true;
  }

  setKeiPose(cx, cz, yaw = 0, force = false) {
    const kei = this.house.kei;
    if (!kei || !Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(yaw)) return false;
    const nyaw = _wrapAnglePi(yaw);
    if (!force && this._keiCollidesAt(cx, cz, nyaw).hit) return false;
    kei.pose.cx = cx;
    kei.pose.cz = cz;
    kei.pose.yaw = nyaw;
    this._resetVehicleDynamics(kei);
    this._applyVehicleTerrainPose(kei, 'kei', 0, 0, true);
    this.adaptive.markShadowsDirty();
    return true;
  }

  setArmorPose(cx, cz, yaw = 0, force = false) {
    const armor = this.house.armorCamper;
    if (!armor || !Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(yaw)) return false;
    const nyaw = _wrapAnglePi(yaw);
    if (!force && this._armorCollidesAt(cx, cz, nyaw).hit) return false;
    const hasHitched = Boolean(this.house.towContainer && this.house.towContainer.hitched);
    let contCx = 0;
    let contCz = 0;
    if (hasHitched) {
      const rearDist = ARMOR_CAMPER.hitchLocalZ - ARMOR_CAMPER.length * 0.5;
      const hx = cx + Math.sin(nyaw) * rearDist;
      const hz = cz + Math.cos(nyaw) * rearDist;
      const dHitch = TOW_CONTAINER.length * 0.5 + TOW_CONTAINER.drawbarLength;
      contCx = hx + Math.sin(nyaw) * dHitch;
      contCz = hz + Math.cos(nyaw) * dHitch;
      if (!force && this._containerBlockedAt(contCx, contCz, nyaw)) return false;
    }
    armor.pose.cx = cx;
    armor.pose.cz = cz;
    armor.pose.yaw = nyaw;
    this._resetVehicleDynamics(armor);
    this._applyVehicleTerrainPose(armor, 'armor', 0, 0, true);
    if (hasHitched) {
      this.house.towContainer.pose.yaw = nyaw;
      this.house.towContainer.pose.cx = contCx;
      this.house.towContainer.pose.cz = contCz;
      this._resetVehicleDynamics(this.house.towContainer);
      this._applyVehicleTerrainPose(this.house.towContainer, 'container', 0, 0, true);
    }
    this.adaptive.markShadowsDirty();
    return true;
  }

  setContainerPose(cx, cz, yaw = 0) {
    const cont = this.house.towContainer;
    if (!cont || !Number.isFinite(cx) || !Number.isFinite(cz) || !Number.isFinite(yaw)) return false;
    if (cont.hitched) this.toggleArmorHitch(false);
    cont.pose.cx = cx;
    cont.pose.cz = cz;
    cont.pose.yaw = _wrapAnglePi(yaw);
    this._resetVehicleDynamics(cont);
    this._applyVehicleTerrainPose(cont, 'container', 0, 0, true);
    this.adaptive.markShadowsDirty();
    return true;
  }

  /**
   * Exact 2D Separating Axis Theorem (SAT) OBB vs AABB test for strict vehicle collision.
   */
  _obbIntersectsAABB(cx, cz, hw, hl, yaw, box) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const bx = (box.minX + box.maxX) * 0.5;
    const bz = (box.minZ + box.maxZ) * 0.5;
    const bhw = (box.maxX - box.minX) * 0.5;
    const bhl = (box.maxZ - box.minZ) * 0.5;
    const dx = cx - bx;
    const dz = cz - bz;

    if (Math.abs(dx) > bhw + hw * Math.abs(c) + hl * Math.abs(s)) return false;
    if (Math.abs(dz) > bhl + hw * Math.abs(s) + hl * Math.abs(c)) return false;
    if (Math.abs(dx * c - dz * s) > hw + bhw * Math.abs(c) + bhl * Math.abs(s)) return false;
    if (Math.abs(dx * s + dz * c) > hl + bhw * Math.abs(s) + bhl * Math.abs(c)) return false;
    return true;
  }

  /**
   * Exact 2D Separating Axis Theorem (SAT) OBB vs OBB test for strict mutual vehicle-to-vehicle collision!
   */
  _obbIntersectsOBB(a, b) {
    const cA = Math.cos(a.yaw);
    const sA = Math.sin(a.yaw);
    const cB = Math.cos(b.yaw);
    const sB = Math.sin(b.yaw);
    const ax1x = cA; const ax1z = -sA;
    const ax2x = sA; const ax2z = cA;
    const bx1x = cB; const bx1z = -sB;
    const bx2x = sB; const bx2z = cB;
    const dx = b.cx - a.cx;
    const dz = b.cz - a.cz;

    const axes = [
      [ax1x, ax1z],
      [ax2x, ax2z],
      [bx1x, bx1z],
      [bx2x, bx2z],
    ];
    for (let i = 0; i < 4; i++) {
      const ux = axes[i][0];
      const uz = axes[i][1];
      const dist = Math.abs(dx * ux + dz * uz);
      const projA = a.hw * Math.abs(ax1x * ux + ax1z * uz) + a.hl * Math.abs(ax2x * ux + ax2z * uz);
      const projB = b.hw * Math.abs(bx1x * ux + bx1z * uz) + b.hl * Math.abs(bx2x * ux + bx2z * uz);
      if (dist > projA + projB) return false;
    }
    return true;
  }

  _vehicleCollidesCommon(ncx, ncz, hw, hl, nyaw, otherObbs = [], opts = {}) {
    const c = Math.cos(nyaw);
    const s = Math.sin(nyaw);
    const maxStepH = opts.maxStepH ?? 0.50;
    const maxFordDepth = opts.maxFordDepth ?? 0.68;
    const isArmored = Boolean(opts.isArmored);
    const prevCx = opts.prevCx ?? ncx;
    const prevCz = opts.prevCz ?? ncz;

    // 1. Strict 15 km × 40 km TERRENO World Perimeter Check on all 4 OBB corners
    const corners = [[-hw, -hl], [hw, -hl], [-hw, hl], [hw, hl]];
    for (let i = 0; i < 4; i++) {
      const wx = ncx + corners[i][0] * c + corners[i][1] * s;
      const wz = ncz - corners[i][0] * s + corners[i][1] * c;
      if (
        wx < TERRENO_WORLD.playMinX || wx > TERRENO_WORLD.playMaxX ||
        wz < TERRENO_WORLD.playMinZ || wz > TERRENO_WORLD.playMaxZ
      ) return { hit: true, reason: 'bounds', stepLift: 0 };
    }

    // 1b. 3D Bridge Deck Passability & Guardrail Containment + Deep River / Flash-Flood Guard!
    if (this.terreno) {
      const bHit = this.terreno.queryBridgeAt ? this.terreno.queryBridgeAt(ncx, ncz, 0.35) : null;
      if (bHit && bHit.hitGuardrail) {
        return { hit: true, reason: 'bridge_rail', stepLift: 0 };
      }
      const onSolidBridge = Boolean(bHit && bHit.onBridge);
      if (!onSolidBridge) {
        const flood = this.terreno.storm
          ? this.terreno.storm.getFloodInfoAt(ncx, ncz)
          : null;
        const terrY = this.terreno.getTerrainHeightAt ? this.terreno.getTerrainHeightAt(ncx, ncz) : this.terreno.getHeightAt(ncx, ncz);
        const nextDepth = flood ? flood.depth : _evalRiverChannelDepth(ncx, ncz, terrY, 1.15);
        if (nextDepth > maxFordDepth) {
          const prevFlood = this.terreno.storm
            ? this.terreno.storm.getFloodInfoAt(prevCx, prevCz)
            : null;
          const prevTerrY = this.terreno.getTerrainHeightAt ? this.terreno.getTerrainHeightAt(prevCx, prevCz) : this.terreno.getHeightAt(prevCx, prevCz);
          const prevDepth = prevFlood ? prevFlood.depth : _evalRiverChannelDepth(prevCx, prevCz, prevTerrY, 1.15);
          if (nextDepth >= prevDepth - 0.02) {
            return { hit: true, reason: 'river', stepLift: 0 };
          }
        }
      }
    }

    // 2. Exact SAT OBB vs Ground-Level Static Building, Giant Garage & Suginosato Village AABBs
    if (Math.abs(ncx - 6) < 28 && Math.abs(ncz - 4) < 28) {
      for (let i = 0; i < STATIC_VEHICLE_OBSTACLES.length; i++) {
        if (this._obbIntersectsAABB(ncx, ncz, hw, hl, nyaw, STATIC_VEHICLE_OBSTACLES[i])) {
          return { hit: true, reason: 'building', stepLift: 0 };
        }
      }
      const gWalls = this.house.garage ? this.house.garage.vehicleWallObstacles : [];
      for (let i = 0; i < gWalls.length; i++) {
        if (this._obbIntersectsAABB(ncx, ncz, hw, hl, nyaw, gWalls[i])) {
          return { hit: true, reason: 'garage', stepLift: 0 };
        }
      }
      for (let i = 0; i < this.house.interactiveDoors.length; i++) {
        const d = this.house.interactiveDoors[i];
        if (d.isGarageGate && d.progress < 0.62) {
          if (this._obbIntersectsAABB(ncx, ncz, hw, hl, nyaw, d.collider)) {
            return { hit: true, reason: 'shutter', stepLift: 0 };
          }
        }
      }
    } else if (Math.hypot(ncx - VILLAGE.centerX, ncz - VILLAGE.centerZ) < 70.0) {
      for (let i = 0; i < VILLAGE_VEHICLE_OBSTACLES.length; i++) {
        if (this._obbIntersectsAABB(ncx, ncz, hw, hl, nyaw, VILLAGE_VEHICLE_OBSTACLES[i])) {
          return { hit: true, reason: 'building', stepLift: 0 };
        }
      }
    } else if (Math.hypot(ncx - NULL_EREA.originX, ncz - NULL_EREA.originZ) < 62.0) {
      // ELV-NULL surface pavilion & control pedestal
      if (this._obbIntersectsAABB(ncx, ncz, hw, hl, nyaw, { minX: -28.2, maxX: -22.0, minZ: 29906.5, maxZ: 29913.5 })) {
        return { hit: true, reason: 'building', stepLift: 0 };
      }
      if (this._obbIntersectsAABB(ncx, ncz, hw, hl, nyaw, { minX: -14.7, maxX: -13.7, minZ: 29909.2, maxZ: 29910.8 })) {
        return { hit: true, reason: 'building', stepLift: 0 };
      }
      // Open 40m-deep Launch Silo Aperture guard whenever 44-plate roof is open!
      const silo = this.house.nullErea ? this.house.nullErea.silo : null;
      if (silo && !silo.isRoofSealed()) {
        const sa = NULL_EREA.siloAperture;
        if (this._obbIntersectsAABB(ncx, ncz, hw, hl, nyaw, { minX: sa.minX - 0.5, maxX: sa.maxX + 0.5, minZ: sa.minZ - 0.5, maxZ: sa.maxZ + 0.5 })) {
          return { hit: true, reason: 'silo_pit', stepLift: 0 };
        }
      }
    }

    // 3. Exact SAT OBB vs Other Movable Vehicles, Unhitched Container & Landed Airship K-11
    for (let i = 0; i < otherObbs.length; i++) {
      if (otherObbs[i] && this._obbIntersectsOBB({ cx: ncx, cz: ncz, hw, hl, yaw: nyaw }, otherObbs[i])) {
        return { hit: true, reason: 'vehicle', stepLift: 0 };
      }
    }

    // 4. Accurate OBB vs Trees, Oriented Ellipsoidal Boulders, Capsule Nurse Logs, Shrubs & Landslides!
    let stepLift = 0;
    const testPointCircleAgainstOBB = (px, pz, rad) => {
      const dx = px - ncx;
      const dz = pz - ncz;
      const rx = dx * c - dz * s;
      const rz = dx * s + dz * c;
      const clx = rx < -hw ? -hw : (rx > hw ? hw : rx);
      const clz = rz < -hl ? -hl : (rz > hl ? hl : rz);
      const ddx = rx - clx;
      const ddz = rz - clz;
      return ddx * ddx + ddz * ddz < rad * rad;
    };

    const checkObstacles = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        const o = arr[i];
        const dx = o.x - ncx;
        const dz = o.z - ncz;
        const maxRange = hl + (o.r || 1.0) + 3.2;
        if (dx * dx + dz * dz > maxRange * maxRange) continue;

        let intersects = false;
        let hitTreeR = o.r || 0;
        if (o.kind === 'log' && o.ax !== undefined) {
          // Exact 5-sample full-length oriented capsule test against vehicle OBB!
          const segR = o.r || 0.24;
          for (let k = 0; k <= 4; k++) {
            const u = k * 0.25;
            if (testPointCircleAgainstOBB(o.ax + (o.bx - o.ax) * u, o.az + (o.bz - o.az) * u, segR)) {
              intersects = true;
              break;
            }
          }
        } else if (o.rx && o.rz && o.yaw !== undefined) {
          // Oriented ellipsoidal boulder vs vehicle OBB nearest point (exact inverse Y-rotation!)
          const rx = dx * c - dz * s;
          const rz = dx * s + dz * c;
          const clx = rx < -hw ? -hw : (rx > hw ? hw : rx);
          const clz = rz < -hl ? -hl : (rz > hl ? hl : rz);
          // Transform closest OBB point back to world delta from boulder center
          const nearWdx = (clx * c + clz * s) - dx;
          const nearWdz = (-clx * s + clz * c) - dz;
          const bc = Math.cos(o.yaw);
          const bs = Math.sin(o.yaw);
          const ex = nearWdx * bc - nearWdz * bs;
          const ez = nearWdx * bs + nearWdz * bc;
          intersects = (ex * ex) / (o.rx * o.rx) + (ez * ez) / (o.rz * o.rz) < 1.0;
        } else if (o.kind === 'tree' && o.trunkLut) {
          // 0.1 mm exact vertex-measured trunk radius & leaning axis at vehicle bumper height!
          const vehContactY = (o.baseY ?? 0) + 1.15;
          const exact = evalExactTrunkAtHeight(o, vehContactY);
          hitTreeR = exact.r;
          intersects = testPointCircleAgainstOBB(exact.cx, exact.cz, exact.r);
        } else {
          intersects = testPointCircleAgainstOBB(o.x, o.z, o.r);
        }

        if (intersects) {
          // REAL ENGINE 1.0: Ground leaves & shrubs deform around vehicle OBB on GPU — ZERO solid hit!
          if (o.kind === 'shrub') {
            continue;
          }
          const isNaturalRock = (o.kind === 'boulder' || o.kind === 'log' || o.kind === 'landslide_rock');
          const effMaxStep = isArmored && o.kind === 'landslide_rock' ? maxStepH * 1.25 : maxStepH;
          if (isNaturalRock && o.height !== undefined && o.height <= effMaxStep) {
            stepLift = Math.max(stepLift, o.height * 0.65);
            continue;
          }
          if (isArmored && o.kind === 'tree' && hitTreeR < 0.20) {
            stepLift = Math.max(stepLift, 0.14);
            continue;
          }
          return true;
        }
      }
      return false;
    };

    if (Math.abs(ncx) < 26 && Math.abs(ncz) < 26) {
      if (checkObstacles(LANTERN_OBSTACLES)) return { hit: true, reason: 'lantern', stepLift: 0 };
      if (checkObstacles(this.house.boulderColliders || [])) return { hit: true, reason: 'boulder', stepLift: 0 };
    }
    if (this.terreno && this.terreno.storm) {
      const lsCols = this.terreno.storm.getActiveLandslideColliders();
      if (lsCols.length > 0 && checkObstacles(lsCols)) {
        return { hit: true, reason: 'landslide', stepLift: 0 };
      }
    }
    if (this.terreno) {
      const forestCols = this.terreno.getCollidersNear
        ? this.terreno.getCollidersNear(ncx, ncz)
        : this.terreno.getLocalColliders();
      if (checkObstacles(forestCols)) {
        return { hit: true, reason: 'forest', stepLift: 0 };
      }
    }
    return { hit: false, reason: null, stepLift };
  }

  _getOtherVehicleObbs(excludeKey) {
    const out = [];
    if (excludeKey !== 'camper' && this.house.camper) {
      const p = this.house.camper.pose;
      out.push({ key: 'camper', cx: p.cx, cz: p.cz, hw: CAMPER.width * 0.5, hl: CAMPER.length * 0.5, yaw: p.yaw });
    }
    if (excludeKey !== 'kei' && this.house.kei) {
      const p = this.house.kei.pose;
      out.push({ key: 'kei', cx: p.cx, cz: p.cz, hw: KEI.width * 0.5, hl: KEI.length * 0.5, yaw: p.yaw });
    }
    if (excludeKey !== 'armor' && this.house.armorCamper) {
      const p = this.house.armorCamper.pose;
      out.push({ key: 'armor', cx: p.cx, cz: p.cz, hw: ARMOR_CAMPER.width * 0.5, hl: ARMOR_CAMPER.length * 0.5, yaw: p.yaw });
    }
    if (this.house.towContainer && !(excludeKey === 'armor' && this.house.towContainer.hitched)) {
      const p = this.house.towContainer.pose;
      out.push({ key: 'container', cx: p.cx, cz: p.cz, hw: TOW_CONTAINER.width * 0.5, hl: TOW_CONTAINER.length * 0.5, yaw: p.yaw });
    }
    if (excludeKey !== 'k11' && this.house.airshipK11) {
      const k11 = this.house.airshipK11;
      const onSurface = (!k11.dockedInSilo && (k11.altitudeAGL ?? 0) < 3.5)
        || (k11.dockedInSilo && this.house.nullErea?.silo?.isSurfaceReady?.());
      if (onSurface && k11.pose) {
        const p = k11.pose;
        out.push({
          key: 'k11',
          cx: p.cx,
          cz: p.cz,
          hw: AIRSHIP_K11.cabin.outerWidth * 0.5,
          hl: AIRSHIP_K11.cabin.outerLength * 0.5,
          yaw: p.yaw,
        });
      }
    }
    if (excludeKey !== 'null_force' && this.house.nullForce) {
      const nf = this.house.nullForce;
      if (nf.pose && (nf.altitudeAGL ?? 0) < 3.2) {
        out.push({
          key: 'null_force',
          cx: nf.pose.cx,
          cz: nf.pose.cz,
          hw: NULL_FORCE.hull.rx,
          hl: NULL_FORCE.hull.rz,
          yaw: nf.pose.yaw || 0,
        });
      }
    }
    return out;
  }

  _camperCollidesAt(ncx, ncz, nyaw, prevCx = ncx, prevCz = ncz) {
    return this._vehicleCollidesCommon(ncx, ncz, CAMPER.width * 0.5, CAMPER.length * 0.5, nyaw, this._getOtherVehicleObbs('camper'), {
      maxStepH: 0.62,
      maxFordDepth: 0.92,
      prevCx,
      prevCz,
    });
  }

  _keiCollidesAt(ncx, ncz, nyaw, prevCx = ncx, prevCz = ncz) {
    return this._vehicleCollidesCommon(ncx, ncz, KEI.width * 0.5, KEI.length * 0.5, nyaw, this._getOtherVehicleObbs('kei'), {
      maxStepH: 0.42,
      maxFordDepth: 0.52,
      prevCx,
      prevCz,
    });
  }

  _armorCollidesAt(ncx, ncz, nyaw, prevCx = ncx, prevCz = ncz) {
    return this._vehicleCollidesCommon(ncx, ncz, ARMOR_CAMPER.width * 0.5, ARMOR_CAMPER.length * 0.5, nyaw, this._getOtherVehicleObbs('armor'), {
      maxStepH: 0.95,
      maxFordDepth: 1.95,
      isArmored: true,
      prevCx,
      prevCz,
    });
  }

  _gatherApexObstacleProviders(vehicleKey, cx, cz, yaw = 0) {
    const safeCx = Number.isFinite(cx) ? cx : 0;
    const safeCz = Number.isFinite(cz) ? cz : 0;
    const safeYaw = Number.isFinite(yaw) ? yaw : 0;
    const staticBoxes = [];
    let lanternCols = null;
    let houseBoulderCols = null;

    if (Math.abs(safeCx - 6) < 75 && Math.abs(safeCz - 4) < 75) {
      for (let i = 0; i < STATIC_VEHICLE_OBSTACLES.length; i++) {
        staticBoxes.push(STATIC_VEHICLE_OBSTACLES[i]);
      }
      const gWalls = this.house.garage ? this.house.garage.vehicleWallObstacles : [];
      for (let i = 0; i < gWalls.length; i++) {
        staticBoxes.push(gWalls[i]);
      }
      for (let i = 0; i < this.house.interactiveDoors.length; i++) {
        const d = this.house.interactiveDoors[i];
        if (d.isGarageGate && d.progress < 0.62) {
          staticBoxes.push(d.collider);
        }
      }
      lanternCols = LANTERN_OBSTACLES;
      houseBoulderCols = this.house.boulderColliders || null;
    } else if (Math.hypot(safeCx - VILLAGE.centerX, safeCz - VILLAGE.centerZ) < 115.0) {
      for (let i = 0; i < VILLAGE_VEHICLE_OBSTACLES.length; i++) {
        staticBoxes.push(VILLAGE_VEHICLE_OBSTACLES[i]);
      }
    } else if (Math.hypot(safeCx - NULL_EREA.originX, safeCz - NULL_EREA.originZ) < 110.0) {
      staticBoxes.push({ minX: -28.2, maxX: -22.0, minZ: 29906.5, maxZ: 29913.5, reason: 'building' });
      staticBoxes.push({ minX: -14.7, maxX: -13.7, minZ: 29909.2, maxZ: 29910.8, reason: 'building' });
      const silo = this.house.nullErea ? this.house.nullErea.silo : null;
      if (silo && !silo.isRoofSealed()) {
        const sa = NULL_EREA.siloAperture;
        staticBoxes.push({ minX: sa.minX - 0.6, maxX: sa.maxX + 0.6, minZ: sa.minZ - 0.6, maxZ: sa.maxZ + 0.6, reason: 'silo_pit' });
      }
    }

    const forestCols = this.terreno
      ? (this.terreno.getCollidersNear ? this.terreno.getCollidersNear(safeCx, safeCz) : this.terreno.getLocalColliders())
      : null;
    const aheadX = safeCx - Math.sin(safeYaw) * 52.0;
    const aheadZ = safeCz - Math.cos(safeYaw) * 52.0;
    const forestColsAhead = this.terreno && this.terreno.getCollidersNear
      ? this.terreno.getCollidersNear(aheadX, aheadZ)
      : null;
    const landslideCols = this.terreno && this.terreno.storm
      ? this.terreno.storm.getActiveLandslideColliders()
      : null;

    return {
      forestCols,
      forestColsAhead: forestColsAhead === forestCols ? null : forestColsAhead,
      landslideCols,
      lanternCols,
      houseBoulderCols,
      staticBoxes,
      otherObbs: this._getOtherVehicleObbs(vehicleKey),
    };
  }

  loadApexNeuralWeights(jsonOrText) {
    if (!this.terreno?.autopilot?.neuralPolicy) {
      throw new Error('自動運転エンジンが初期化されていません');
    }
    const meta = this.terreno.autopilot.neuralPolicy.loadWeightsFromJSON(jsonOrText, true);
    const stepsTxt = meta.trainedSteps >= 1e9
      ? ` (${(meta.trainedSteps / 1e9).toFixed(2)}B steps)`
      : (meta.trainedSteps > 0 ? ` (${(meta.trainedSteps / 1e6).toFixed(1)}M steps)` : '');
    this._notifyStatus(`AI重み適用完了：${meta.labelJp}${stepsTxt}`, 'ok');
    return meta;
  }

  resetApexNeuralWeights() {
    if (!this.terreno?.autopilot?.neuralPolicy) return null;
    const meta = this.terreno.autopilot.neuralPolicy.resetToBuiltin();
    this._notifyStatus(`自動運転AIを標準（${meta.labelJp}）へ復元しました`, 'ok');
    return meta;
  }

  getApexNeuralMeta() {
    return this.terreno?.autopilot?.neuralPolicy?.getMeta() || {
      version: 'apex-omnidrive-v6.0',
      format: 'v4-mlp',
      source: 'builtin-structured-v6',
      labelJp: '内蔵 APEX-v6 BASE',
      trainedSteps: 0,
      isCustom: false,
      isTitanV6: false,
    };
  }

  loadBioWalkerWeights(jsonOrText) {
    if (!this.npcSystem) {
      throw new Error('BIO-WALKER NPCシステムが初期化されていません');
    }
    const meta = this.npcSystem.loadWeightsFromJSON(jsonOrText, true);
    const stepsTxt = meta.trainedSteps >= 1e9
      ? ` (${(meta.trainedSteps / 1e9).toFixed(2)}B steps)`
      : (meta.trainedSteps > 0 ? ` (${(meta.trainedSteps / 1e6).toFixed(1)}M steps)` : '');
    this._notifyStatus(`NPC歩行AI重み適用完了：${meta.labelJp}${stepsTxt}`, 'ok');
    return meta;
  }

  resetBioWalkerWeights() {
    if (!this.npcSystem) return null;
    const meta = this.npcSystem.resetWeights();
    this._notifyStatus(`NPC歩行AIを標準（${meta.labelJp}）へ復元しました`, 'ok');
    return meta;
  }

  getBioWalkerMeta() {
    return this.npcSystem?.getPolicyMeta() || {
      version: 'bio-walker-g4-v1.0',
      source: 'builtin-biomech-v1',
      labelJp: '内蔵 BIO-WALKER 基盤',
      trainedSteps: 0,
      isCustom: false,
    };
  }

  getNpcTelemetry() {
    return this.npcSystem ? this.npcSystem.getTelemetry() : { count: 0, policy: this.getBioWalkerMeta(), npcs: [] };
  }

  teleportNearNpc(idx = 0) {
    if (!this.npcSystem || !this.npcSystem.npcs.length) return false;
    const safeIdx = Math.max(0, Math.min(this.npcSystem.npcs.length - 1, Number(idx) || 0));
    const npc = this.npcSystem.npcs[safeIdx];
    if (!npc) return false;
    const isSub = npc.floor === -60;
    const fx = -Math.sin(npc.yaw);
    const fz = -Math.cos(npc.yaw);
    const rx = Math.cos(npc.yaw);
    const rz = -Math.sin(npc.yaw);
    const px = npc.x + fx * (isSub ? 1.1 : 3.4) + rx * (isSub ? 0.5 : 1.6);
    const pz = npc.z + fz * (isSub ? 1.1 : 3.4) + rz * (isSub ? 0.5 : 1.6);
    const lookYaw = Math.atan2(-(npc.x - px), -(npc.z - pz));
    this.setPose(px, pz, lookYaw, -0.08, npc.floor || 1);
    return true;
  }

  getApexDriveTelemetry(vehicleKey = null) {
    const key = vehicleKey || this.drivingVehicle || this.selectedAutopilotVehicle || 'camper';
    const route = this.autopilotRoutes[key];
    return {
      vehicleKey: key,
      active: Boolean(route),
      mode: route?.mode || 'IDLE',
      lidarFrontMinM: route?.lidarFrontMin ?? 45.0,
      collisionCount: route?.collisionCount || 0,
      kTurnCount: route?.kTurnCount || 0,
      stuckStage: route?.stuckStage || 0,
      neural: this.getApexNeuralMeta(),
    };
  }

  _stepVehicleJetFlight(vehicleKey, veh, dt, isPlayerDriving, route, elapsed, throttleIn, steerIn, altIn) {
    const isKei = vehicleKey === 'kei';
    const isArmor = vehicleKey === 'armor';
    const specs = this._getVehicleJetSpecs(vehicleKey);
    const engineCount = veh.jetCount || specs.count;
    const prevYaw = _wrapAnglePi(veh.pose.yaw || 0);
    veh.pose.yaw = prevYaw;
    if (!Number.isFinite(veh.pose.y)) veh.pose.y = (this.terreno ? this.terreno.getHeightAt(veh.pose.cx, veh.pose.cz) : 0) + 0.35;
    if (!Number.isFinite(veh.jetVelY)) veh.jetVelY = 0;
    if (!Number.isFinite(veh.jetThrust)) veh.jetThrust = 0.5;
    if (!Number.isFinite(veh.jetVtolBlend)) veh.jetVtolBlend = 1.0;

    const getSurfaceFloorY = (qx, qz) => {
      if (!this.terreno) return 0.35;
      const h = this.terreno.getHeightAt(qx, qz);
      const safeH = Number.isFinite(h) ? h : 0;
      const natW = this.terreno.geomorph?.getNaturalWaterYAt ? this.terreno.geomorph.getNaturalWaterYAt(qx, qz) : -1e6;
      const waterFloor = (Number.isFinite(natW) && natW > -1e5) ? natW : -1e6;
      return Math.max(safeH, waterFloor) + 0.35;
    };

    const groundFloorY = getSurfaceFloorY(veh.pose.cx, veh.pose.cz);
    let agl = Math.max(0, veh.pose.y - groundFloorY);

    // 1. If starting jet flight inside GARAGE-200 roof, safely taxi North onto the open apron before vertical liftoff!
    if (veh.jetPhase === 'TAXI_OUT' && this._isUnderGarageRoof(veh.pose.cx, veh.pose.cz) && agl < 0.8) {
      this._ensureGarageGatesOpenForArmor();
      const targetExitZ = -10.5;
      const dz = targetExitZ - veh.pose.cz;
      const desiredYaw = 0; // North (-Z)
      const yawErr = _wrapAnglePi(desiredYaw - veh.pose.yaw);
      const dYaw = Math.max(-1.6 * dt, Math.min(1.6 * dt, yawErr * 4.0 * dt));
      veh.pose.yaw = _wrapAnglePi(veh.pose.yaw + dYaw);
      const taxiSpd = Math.min(9.0, Math.max(4.5, Math.abs(dz) * 1.2));
      veh.speed = taxiSpd;
      veh.velX = -Math.sin(veh.pose.yaw) * taxiSpd;
      veh.velZ = -Math.cos(veh.pose.yaw) * taxiSpd;
      veh.pose.cx += veh.velX * dt;
      veh.pose.cz += veh.velZ * dt;
      veh.jetThrust = 0.35;
      veh.jetVtolBlend = 0.65;
      veh.jetAltitudeAGL = 0;
      this._applyVehicleTerrainPose(veh, vehicleKey, 0, dt, false);
      if (isArmor && this.house.towContainer && this.house.towContainer.hitched) {
        this._updateTowedContainer(taxiSpd * dt, dt);
      }
      if (!this._isUnderGarageRoof(veh.pose.cx, veh.pose.cz)) {
        veh.jetPhase = route ? 'CLIMB' : 'MANUAL';
        if (this.audio && this.audio.playJetIgnition) this.audio.playJetIgnition(engineCount);
      }
      return {
        moved: true,
        totalDYaw: dYaw,
        blocked: false,
        blockedReason: null,
        cliffMacroSlope: 0,
        grip: 0.96,
        maxFwd: specs.maxJetSpeed,
        speedKmh: Math.round(taxiSpd * 3.6),
        autopilotActive: Boolean(route),
        jetActive: true,
        jetAltAgl: 0,
        jetThrust: veh.jetThrust,
      };
    }

    // 2. Manual takeover during jet autopilot cleanly switches to manual jet flight (never drops from sky!)
    const hasManualOverride = isPlayerDriving && (Math.abs(throttleIn) > 0.22 || Math.abs(steerIn) > 0.22 || Math.abs(altIn) > 0.22);
    if (route && hasManualOverride) {
      this.autopilotRoutes[vehicleKey] = null;
      this.terreno?.autopilot?.neuralPolicy?.resetHidden?.(vehicleKey);
      route = null;
      veh.jetPhase = 'MANUAL';
      veh.jetMode = this.jetFlightPermitted ? 'MANUAL' : 'AUTO_CLIFF';
      veh.jetForceLand = false;
      this._notifyDriveHUD();
    }

    let dYaw = 0;
    let targetThrust = 0.55;
    let targetVtol = 0.85;
    let targetPitch = 0;
    let targetRoll = 0;
    let arrivedAndLanded = false;
    let landedWasSummon = false;
    let landedCleanManual = false;

    if (route && route.isJetFlight && !route.jetLandingNow && !veh.jetForceLand) {
      // ---- AUTONOMOUS TERRAIN-CLEARING JET FLIGHT TO DESTINATION ----
      const gx = Number.isFinite(route.goalX) ? route.goalX : veh.pose.cx;
      const gz = Number.isFinite(route.goalZ) ? route.goalZ : veh.pose.cz;
      const dx = gx - veh.pose.cx;
      const dz = gz - veh.pose.cz;
      const distGoal = Math.hypot(dx, dz);

      // Update route cursor for 2D map trajectory sync
      if (Array.isArray(route.points) && route.points.length >= 2) {
        let bestI = route.cursor || 0;
        let bestD2 = 1e18;
        const iMax = Math.min(route.points.length - 1, bestI + 12);
        for (let i = Math.max(0, bestI - 2); i <= iMax; i++) {
          const d2 = (route.points[i][0] - veh.pose.cx) ** 2 + (route.points[i][1] - veh.pose.cz) ** 2;
          if (d2 < bestD2) { bestD2 = d2; bestI = i; }
        }
        route.cursor = bestI;
      }

      if (distGoal <= 6.5) {
        // Phase: Final VTOL Vertical Descent & Gentle Touchdown right at destination!
        veh.jetPhase = 'DESCENT';
        route.mode = 'JET_LANDING';
        const brakeDecay = Math.exp(-5.5 * dt);
        veh.velX *= brakeDecay;
        veh.velZ *= brakeDecay;
        // Gently center on exact goal XY while descending
        veh.pose.cx += dx * Math.min(1, dt * 1.8);
        veh.pose.cz += dz * Math.min(1, dt * 1.8);
        const descSpeed = -Math.max(2.0, Math.min(9.5, agl * 0.72 + 1.4));
        veh.jetVelY += (descSpeed - veh.jetVelY) * Math.min(1, dt * 5.0);
        veh.pose.y += veh.jetVelY * dt;
        targetVtol = 1.0;
        targetThrust = Math.max(0.28, Math.min(0.85, 0.35 + agl * 0.02));
        targetPitch = 0;
        targetRoll = 0;

        const curFloor = getSurfaceFloorY(veh.pose.cx, veh.pose.cz);
        if (veh.pose.y <= curFloor + 0.16) {
          veh.pose.y = curFloor;
          arrivedAndLanded = true;
          landedWasSummon = Boolean(route.isSummon);
        }
      } else {
        // Phase: Climb + High-Speed Terrain-Following Jet Cruise!
        const dirX = dx / distGoal;
        const dirZ = dz / distGoal;
        const desiredYaw = Math.atan2(-dx, -dz);
        const yawErr = _wrapAnglePi(desiredYaw - veh.pose.yaw);
        const maxTurn = specs.yawRate * dt;
        dYaw = Math.max(-maxTurn, Math.min(maxTurn, yawErr * (isKei ? 4.2 : 2.6) * dt));
        veh.pose.yaw = _wrapAnglePi(veh.pose.yaw + dYaw);

        // 6-point forward mountain/ridge lookahead so the car clears every peak & cliff cleanly!
        let maxTerrainAhead = groundFloorY;
        const probeDists = [0, 35, 80, 145, 230, 340];
        for (let pi = 0; pi < probeDists.length; pi++) {
          const pd = Math.min(distGoal, probeDists[pi]);
          const py = getSurfaceFloorY(veh.pose.cx + dirX * pd, veh.pose.cz + dirZ * pd);
          if (py > maxTerrainAhead) maxTerrainAhead = py;
        }
        const goalFloor = getSurfaceFloorY(gx, gz);
        const approachTaper = Math.min(1.0, distGoal / 150.0);
        const desiredAgl = Math.max(8.0, specs.cruiseAgl * (0.22 + 0.78 * approachTaper));
        const targetY = distGoal < 120.0
          ? Math.max(groundFloorY + 6.0, goalFloor + desiredAgl, maxTerrainAhead + 10.0 * approachTaper)
          : (maxTerrainAhead + specs.cruiseAgl);

        const altErr = targetY - veh.pose.y;
        const desiredVy = Math.max(isKei ? -20.0 : -10.5, Math.min(specs.maxClimb, altErr * (isKei ? 1.65 : 1.15)));
        veh.jetVelY += (desiredVy - veh.jetVelY) * Math.min(1, dt * (isKei ? 6.8 : 4.2));
        veh.pose.y += veh.jetVelY * dt;

        // Wait until at least 8m AGL before accelerating to full cruise (clears surrounding trees/buildings!)
        const liftReady = Math.min(1.0, Math.max(0.18, (agl - 1.5) / 10.0));
        const alignFactor = Math.max(0.20, Math.cos(Math.min(Math.PI * 0.5, Math.abs(yawErr))));
        const approachSpeedCap = distGoal < 220.0 ? Math.max(5.5, (distGoal / 220.0) * specs.maxJetSpeed) : specs.maxJetSpeed;
        const targetSpeed = Math.min(specs.maxJetSpeed, approachSpeedCap) * liftReady * alignFactor;

        const fx = -Math.sin(veh.pose.yaw);
        const fz = -Math.cos(veh.pose.yaw);
        const targetVx = fx * targetSpeed;
        const targetVz = fz * targetSpeed;
        const accelLerp = Math.min(1, dt * (specs.accel / Math.max(12.0, specs.maxJetSpeed) * 4.5));
        veh.velX += (targetVx - veh.velX) * accelLerp;
        veh.velZ += (targetVz - veh.velZ) * accelLerp;
        const autoPlanarSpd = Math.hypot(veh.velX, veh.velZ);
        if (autoPlanarSpd > specs.maxJetSpeed) {
          const sc = specs.maxJetSpeed / autoPlanarSpd;
          veh.velX *= sc;
          veh.velZ *= sc;
        }
        veh.pose.cx += veh.velX * dt;
        veh.pose.cz += veh.velZ * dt;

        const planarSpd = Math.hypot(veh.velX, veh.velZ);
        veh.speed = planarSpd;
        const cruiseBlend = Math.min(1.0, planarSpd / Math.max(18.0, specs.maxJetSpeed * 0.65));
        targetVtol = Math.max(0.12, 1.0 - cruiseBlend * 0.85 + Math.max(0, veh.jetVelY / specs.maxClimb) * 0.35);
        targetThrust = Math.min(1.0, 0.42 + cruiseBlend * 0.48 + Math.max(0, veh.jetVelY / specs.maxClimb) * 0.25);
        targetPitch = Math.max(-0.22, Math.min(0.22, -cruiseBlend * 0.11 + (veh.jetVelY / specs.maxClimb) * 0.14));
        targetRoll = Math.max(-0.34, Math.min(0.34, -dYaw / Math.max(0.001, dt) * (isKei ? 0.24 : 0.22)));
        veh.jetPhase = agl < 10.0 ? 'CLIMB' : 'CRUISE';
        route.mode = veh.jetPhase === 'CLIMB' ? 'JET_CLIMB' : 'JET_CRUISE';
      }
    } else if (veh.jetForceLand || (route && route.jetLandingNow)) {
      // ---- SMOOTH AUTOMATIC VERTICAL LANDING ----
      veh.jetPhase = 'DESCENT';
      const brakeDecay = Math.exp(-4.2 * dt);
      veh.velX *= brakeDecay;
      veh.velZ *= brakeDecay;
      veh.pose.cx += veh.velX * dt;
      veh.pose.cz += veh.velZ * dt;
      veh.speed = Math.hypot(veh.velX, veh.velZ);
      const descSpd = -Math.max(2.2, Math.min(9.5, agl * 0.65 + 1.5));
      veh.jetVelY += (descSpd - veh.jetVelY) * Math.min(1, dt * 4.5);
      veh.pose.y += veh.jetVelY * dt;
      targetVtol = 1.0;
      targetThrust = Math.max(0.25, Math.min(0.75, 0.30 + agl * 0.015));
      const curFloor = getSurfaceFloorY(veh.pose.cx, veh.pose.cz);
      if (veh.pose.y <= curFloor + 0.16) {
        veh.pose.y = curFloor;
        landedCleanManual = true;
        if (route) {
          this.autopilotRoutes[vehicleKey] = null;
          this._notifyDriveHUD();
        }
      }
    } else {
      // ---- MANUAL 3D JET FLIGHT (Player Piloting via WASD + Space/R Climb & Shift/F Descend) ----
      veh.jetPhase = 'MANUAL';
      const turnAmt = steerIn * specs.yawRate * dt;
      dYaw = turnAmt;
      veh.pose.yaw = _wrapAnglePi(veh.pose.yaw + dYaw);

      const fx = -Math.sin(veh.pose.yaw);
      const fz = -Math.cos(veh.pose.yaw);
      const desiredSpd = throttleIn >= 0
        ? throttleIn * specs.maxJetSpeed
        : throttleIn * (isKei ? 24.0 : 16.0);
      const targetVx = fx * desiredSpd;
      const targetVz = fz * desiredSpd;
      const resp = isKei
        ? (Math.abs(throttleIn) > 0.05 ? 5.6 : 4.2)
        : (Math.abs(throttleIn) > 0.05 ? 2.6 : 1.9);
      veh.velX += (targetVx - veh.velX) * Math.min(1, dt * resp);
      veh.velZ += (targetVz - veh.velZ) * Math.min(1, dt * resp);
      const manPlanarSpd = Math.hypot(veh.velX, veh.velZ);
      if (manPlanarSpd > specs.maxJetSpeed) {
        const sc = specs.maxJetSpeed / manPlanarSpd;
        veh.velX *= sc;
        veh.velZ *= sc;
      }
      veh.pose.cx += veh.velX * dt;
      veh.pose.cz += veh.velZ * dt;

      // Vertical climb / hover / descend
      const desiredVy = altIn > 0.05
        ? altIn * specs.maxClimb
        : (altIn < -0.05 ? altIn * (isKei ? 22.0 : 11.5) : 0.0);
      veh.jetVelY += (desiredVy - veh.jetVelY) * Math.min(1, dt * (isKei ? 8.0 : 4.8));
      veh.pose.y += veh.jetVelY * dt;

      const planarSpd = Math.hypot(veh.velX, veh.velZ);
      veh.speed = veh.velX * fx + veh.velZ * fz;
      const spdFrac = Math.min(1.0, planarSpd / specs.maxJetSpeed);
      targetVtol = Math.max(0.14, 1.0 - spdFrac * 0.82 + Math.max(0, altIn) * 0.30);
      targetThrust = Math.min(1.0, 0.36 + spdFrac * 0.52 + Math.max(0, altIn) * 0.24);
      targetPitch = Math.max(-0.24, Math.min(0.24, -throttleIn * 0.12 + (veh.jetVelY / specs.maxClimb) * 0.14));
      const maxRoll = isKei ? 0.38 : 0.28;
      targetRoll = Math.max(-maxRoll, Math.min(maxRoll, -steerIn * (isKei ? 0.34 : 0.22) * (0.35 + 0.65 * spdFrac)));

      const curFloor = getSurfaceFloorY(veh.pose.cx, veh.pose.cz);
      const curAgl = veh.pose.y - curFloor;
      if (curAgl <= 0.24 && (altIn < -0.05 || (veh.jetMode === 'AUTO_CLIFF' && altIn <= 0 && veh.jetVelY <= 0.1 && curAgl <= 0.12))) {
        veh.pose.y = curFloor;
        landedCleanManual = true;
      }
    }

    // World bounds & anti-terrain-clip floor safety
    veh.pose.cx = Math.max(TERRENO_WORLD.playMinX + 6, Math.min(TERRENO_WORLD.playMaxX - 6, veh.pose.cx));
    veh.pose.cz = Math.max(TERRENO_WORLD.playMinZ + 6, Math.min(TERRENO_WORLD.playMaxZ - 6, veh.pose.cz));
    const safeFloorAfter = getSurfaceFloorY(veh.pose.cx, veh.pose.cz);
    if (veh.pose.y < safeFloorAfter) {
      veh.pose.y = safeFloorAfter;
      if (veh.jetVelY < 0) veh.jetVelY = 0;
    }
    agl = Math.max(0, veh.pose.y - safeFloorAfter);
    veh.jetAltitudeAGL = agl;

    // Smooth attitude & visual jet nozzle/afterburner animation
    veh.pose.pitch = (veh.pose.pitch || 0) + (targetPitch - (veh.pose.pitch || 0)) * Math.min(1, dt * 5.5);
    veh.pose.roll = (veh.pose.roll || 0) + (targetRoll - (veh.pose.roll || 0)) * Math.min(1, dt * 5.5);
    veh.jetThrust += (targetThrust - veh.jetThrust) * Math.min(1, dt * 8.0);
    veh.jetVtolBlend += (targetVtol - veh.jetVtolBlend) * Math.min(1, dt * 6.0);

    if (arrivedAndLanded || landedCleanManual) {
      veh.jetFlightActive = false;
      veh.jetPhase = 'GROUND';
      veh.jetMode = 'OFF';
      veh.jetForceLand = false;
      veh.jetVelY = 0;
      veh.jetAltitudeAGL = 0;
      veh.jetThrust = 0;
      veh.jetVtolBlend = 0;
      veh.cliffFailTimer = 0;
      if (arrivedAndLanded) {
        veh.speed = 0;
        veh.velX = 0;
        veh.velZ = 0;
        this.autopilotRoutes[vehicleKey] = null;
        this.terreno?.autopilot?.neuralPolicy?.resetHidden?.(vehicleKey);
        if (landedWasSummon) {
          this.audio.playElevatorChime(1);
          this._notifyStatus(`✅ ${specs.label} がジェット飛行でK-11直下に着陸しました！`, 'ok');
        } else {
          if (this.audio && this.audio.playAutopilotCue) this.audio.playAutopilotCue('arrived');
          this._notifyStatus(`✅ ${specs.label} ジェット飛行完了・目的地に着陸しました`, 'ok');
        }
      }
      this._applyVehicleTerrainPose(veh, vehicleKey, 0, dt, true);
      if (isArmor && this.house.towContainer && this.house.towContainer.hitched) {
        this._updateTowedContainer(0, dt);
      }
      this.adaptive.markShadowsDirty();
      this._notifyDriveHUD();
    } else {
      if (veh.root) {
        veh.root.position.set(veh.pose.cx, veh.pose.y, veh.pose.cz);
        veh.root.rotation.order = 'YXZ';
        veh.root.rotation.set(veh.pose.pitch, veh.pose.yaw, veh.pose.roll);
        veh.root.updateMatrixWorld(true);
      }
      if (isArmor && this.house.towContainer && this.house.towContainer.hitched) {
        this._updateTowedContainer(0, dt);
      }
      this.adaptive.markShadowsDirty();
    }

    if (veh.updateJetVisuals) {
      veh.updateJetVisuals(veh.jetThrust, veh.jetVtolBlend, dt, elapsed || 0, this.jetFlightPermitted);
    }

    return {
      moved: true,
      totalDYaw: dYaw,
      blocked: false,
      blockedReason: null,
      cliffMacroSlope: 0,
      grip: 0.98,
      maxFwd: specs.maxJetSpeed,
      speedKmh: Math.round(Math.hypot(veh.velX || 0, veh.velZ || 0) * 3.6),
      autopilotActive: Boolean(this.autopilotRoutes[vehicleKey]),
      jetActive: Boolean(veh.jetFlightActive),
      jetAltAgl: Math.round(veh.jetAltitudeAGL || 0),
      jetThrust: veh.jetThrust,
    };
  }

  _stepVehiclePhysics(vehicleKey, dt, isPlayerDriving, elapsed = 0) {
    const isKei = vehicleKey === 'kei';
    const isArmor = vehicleKey === 'armor';
    const veh = this._getVehicleObj(vehicleKey);
    if (!veh || !veh.pose || !Number.isFinite(dt) || dt <= 0) {
      return {
        moved: false, totalDYaw: 0, blocked: false, blockedReason: null,
        cliffMacroSlope: 0, grip: 0.96, maxFwd: 36, speedKmh: 0, autopilotActive: false,
        jetActive: false, jetAltAgl: 0, jetThrust: 0,
      };
    }
    if (!Number.isFinite(veh.suspLift)) veh.suspLift = 0;
    if (!Number.isFinite(veh.suspVelY)) veh.suspVelY = 0;
    if (!Number.isFinite(veh.velX)) veh.velX = 0;
    if (!Number.isFinite(veh.velZ)) veh.velZ = 0;
    if (!Number.isFinite(veh.slipSpeed)) veh.slipSpeed = 0;
    if (!Number.isFinite(veh.speed)) veh.speed = 0;
    if (!Number.isFinite(veh.steerAngle)) veh.steerAngle = 0;

    let throttle = 0;
    let steerIn = 0;
    let altIn = 0;
    if (isPlayerDriving && !this.mapOpen && !this.playerDead) {
      if (this.keys.has('w') || this.keys.has('arrowup')) throttle += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) throttle -= 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) steerIn += 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) steerIn -= 1;
      if (this.keys.has(' ') || this.keys.has('r') || this.keys.has('q')) altIn += 1;
      if (this.keys.has('shift') || this.keys.has('f')) altIn -= 1;
      if (Math.abs(this.virtualMove.z) > 0.06) throttle -= this.virtualMove.z;
      if (Math.abs(this.virtualMove.x) > 0.06) steerIn -= this.virtualMove.x;
      altIn += this.vehJetClimbInput;
      throttle = Math.max(-1, Math.min(1, throttle));
      steerIn = Math.max(-1, Math.min(1, steerIn));
      altIn = Math.max(-1, Math.min(1, altIn));
    }

    const activeRoute = (vehicleKey === 'kei' || vehicleKey === 'camper' || vehicleKey === 'armor')
      ? this.autopilotRoutes[vehicleKey]
      : null;

    // Trigger manual jet takeoff when jetFlightPermitted is ON and player presses Climb (Space/R/Q or HUD 上昇)!
    if (!veh.jetFlightActive && isPlayerDriving && this.jetFlightPermitted && altIn > 0.15) {
      this._engageVehicleJetFlight(vehicleKey, 'MANUAL', null);
      veh.jetVelY = 6.5;
    }

    // Dispatch into 3D VTOL/Afterburner Jet Flight Engine when flying OR on a jet-flight route!
    if (veh.jetFlightActive || (activeRoute && activeRoute.isJetFlight)) {
      if (!veh.jetFlightActive && activeRoute && activeRoute.isJetFlight) {
        this._engageVehicleJetFlight(vehicleKey, activeRoute.jetTrigger || 'PERMITTED', activeRoute);
      }
      return this._stepVehicleJetFlight(vehicleKey, veh, dt, isPlayerDriving, activeRoute, elapsed, throttle, steerIn, altIn);
    }

    const grip = this.terreno && this.terreno.storm
      ? this.terreno.storm.getSurfaceGripAt(veh.pose.cx, veh.pose.cz)
      : 0.96;
    const flood = this.terreno && this.terreno.storm
      ? this.terreno.storm.getFloodInfoAt(veh.pose.cx, veh.pose.cz)
      : { depth: 0, submerged: false, currentX: 0, currentZ: 0 };

    const distFromCompound = Math.hypot(veh.pose.cx - TERRENO_WORLD.compoundCenterX, veh.pose.cz - TERRENO_WORLD.compoundCenterZ);
    const openRoad = distFromCompound > 26.0;
    const roadBlend = Math.max(0, Math.min(1, (distFromCompound - 22.0) / 20.0));
    const towingTrailer = isArmor && this.house.towContainer && this.house.towContainer.hitched;
    const towMassScale = towingTrailer ? 0.86 : 1.0;

    let climbGravAccel = 0;
    let cliffMacroSlope = 0;
    let macroNormal = null;
    let fwdUphill = 0;
    let latSlope = 0;
    const fwdX = -Math.sin(veh.pose.yaw);
    const fwdZ = -Math.cos(veh.pose.yaw);
    const rightX = Math.cos(veh.pose.yaw);
    const rightZ = -Math.sin(veh.pose.yaw);

    if (this.terreno && openRoad) {
      macroNormal = this.terreno.getMacroNormalAt
        ? this.terreno.getMacroNormalAt(veh.pose.cx, veh.pose.cz, 3.2)
        : this.terreno.getNormalAt(veh.pose.cx, veh.pose.cz, 3.2);
      if (macroNormal) {
        cliffMacroSlope = macroNormal.slope;
        fwdUphill = -(fwdX * macroNormal.x + fwdZ * macroNormal.z);
        latSlope = -(rightX * macroNormal.x + rightZ * macroNormal.z);
        climbGravAccel = -fwdUphill * 12.8;
      }
    }

    const maxClimbSlope = isKei ? 0.56 : (isArmor ? 0.49 : 0.42);
    const cliffHardSlope = isKei ? 0.66 : (isArmor ? 0.60 : 0.52);
    const maxSteer = isKei ? 0.64 : (isArmor ? 0.42 : 0.46);
    const steerRate = isKei ? 13.5 : (isArmor ? 6.0 : 7.4);
    const wheelbase = isArmor ? 7.80 : (isKei ? 1.98 : 4.55);

    const clampBoardCoord = (bx, bz) => [
      Math.max(TERRENO_WORLD.playMinX + 4, Math.min(TERRENO_WORLD.playMaxX - 4, bx)),
      Math.max(TERRENO_WORLD.playMinZ + 4, Math.min(TERRENO_WORLD.playMaxZ - 4, bz)),
    ];

    // ---- APEX-DRIVE v4.0 Autonomous Driving Controller (RoadGraph A* + 1.25m Local C-Space + 19-Cand MPPI + 32-Ray LiDAR + Smart K-Turn + Shielded Neural Policy) ----
    let autopilotActive = false;
    let unmannedFarTransit = false;
    let holdEmergencyBrake = false;
    const route = (vehicleKey === 'kei' || vehicleKey === 'camper' || vehicleKey === 'armor') ? this.autopilotRoutes[vehicleKey] : null;
    if (route && this.terreno && this.terreno.autopilot) {
      if (isPlayerDriving && (Math.abs(throttle) > 0.18 || Math.abs(steerIn) > 0.18)) {
        // Manual steering/throttle override cleanly hands control back to player
        this.cancelAutopilot(vehicleKey);
      } else {
        if (isArmor) this._ensureGarageGatesOpenForArmor();
        const distToPlayer = Math.hypot(veh.pose.cx - this.playerPos.x, veh.pose.cz - this.playerPos.z);
        const driverOutsideVehicle = !isPlayerDriving && this.activeBuilding !== vehicleKey;

        // TERRENO 9.0 — 30 m Driver-Separation Auto-Detection -> Emergency Stop -> Precision Player Pickup Mode!
        if (driverOutsideVehicle && !route.isSummon) {
          if (!route.isPickupMode && distToPlayer >= 30.0) {
            route.isPickupMode = true;
            route.pickupPhase = 'EMERGENCY_STOP';
            route.emergencyStopTimer = 0.85;
            route.pickupGoalPlayerX = this.playerPos.x;
            route.pickupGoalPlayerZ = this.playerPos.z;
            route.se2Plan = null;
            this._lastPickupEvent = {
              vehicleKey,
              phase: 'EMERGENCY_STOP',
              triggerDistM: Math.round(distToPlayer * 10) / 10,
              ts: performance.now(),
            };
            if (this.audio && this.audio.playAutopilotCue) this.audio.playAutopilotCue('error');
            this._notifyStatus(
              `🚨 運転手離脱検知（${Math.round(distToPlayer)}m）→ 緊急停止 → プレイヤー送迎モード発動`,
              'warn',
            );
          }
        }

        if (route.isPickupMode) {
          const safeBoardDist = isArmor ? 6.6 : 5.2;
          if (!driverOutsideVehicle) {
            // Player safely boarded back inside the vehicle -> clear pickup flag!
            route.isPickupMode = false;
            route.pickupPhase = null;
          } else if (route.pickupPhase === 'EMERGENCY_STOP') {
            // PHASE 1: Instant Maximum-Deceleration Emergency Stop until full standstill!
            holdEmergencyBrake = true;
            route.emergencyStopTimer = Math.max(0, (route.emergencyStopTimer || 0) - dt);
            const stopDecay = Math.exp(-14.0 * dt);
            veh.speed *= stopDecay;
            if (Math.abs(veh.speed) < 0.08) veh.speed = 0;
            veh.velX *= stopDecay;
            veh.velZ *= stopDecay;
            throttle = 0;
            steerIn = 0;
            route.mode = 'EMERGENCY_STOP';
            autopilotActive = true;

            if (Math.abs(veh.speed) < 0.12 && route.emergencyStopTimer <= 0) {
              const playerUnreachable = this.currentFloor <= 0
                || this.activeBuilding === 'k11'
                || this._isInSubterraneanCavern();
              if (playerUnreachable) {
                veh.speed = 0;
                veh.velX = 0;
                veh.velZ = 0;
                this.autopilotRoutes[vehicleKey] = null;
                if (this.terreno.autopilot.neuralPolicy?.resetHidden) {
                  this.terreno.autopilot.neuralPolicy.resetHidden(vehicleKey);
                }
                autopilotActive = false;
                if (this.audio && this.audio.playAutopilotCue) this.audio.playAutopilotCue('disengage');
                this._notifyStatus('🛑 運転手離脱により安全停止しました（プレイヤーは地下・飛行中のため待機）', 'warn');
                this._notifyDriveHUD();
              } else {
                // PHASE 2: Transition into Precision Autonomous Player Pickup Mode!
                const toVehX = veh.pose.cx - this.playerPos.x;
                const toVehZ = veh.pose.cz - this.playerPos.z;
                const invD = 1.0 / Math.max(0.01, Math.hypot(toVehX, toVehZ));
                const boardOffset = isArmor ? 5.2 : 4.0;
                const [boardX, boardZ] = clampBoardCoord(
                  this.playerPos.x + toVehX * invD * boardOffset,
                  this.playerPos.z + toVehZ * invD * boardOffset,
                );
                const pickupPts = this.terreno.autopilot.computeSafeRoute(veh.pose.cx, veh.pose.cz, boardX, boardZ);
                route.points = pickupPts && pickupPts.length >= 2 ? pickupPts : [[veh.pose.cx, veh.pose.cz], [boardX, boardZ]];
                route.cursor = 0;
                route.se2Plan = null;
                route.stuckTimer = 0;
                route.stuckStage = 0;
                route.checkClock = 0;
                route.lastCheckX = veh.pose.cx;
                route.lastCheckZ = veh.pose.cz;
                route.targetId = 'player_pickup';
                route.pickupPhase = 'PICKUP_PLAYER';
                route.pickupGoalPlayerX = this.playerPos.x;
                route.pickupGoalPlayerZ = this.playerPos.z;
                this._lastPickupEvent = {
                  vehicleKey,
                  phase: 'PICKUP_PLAYER',
                  startDistM: Math.round(distToPlayer * 10) / 10,
                  ts: performance.now(),
                };
                if (this.audio && this.audio.playAutopilotCue) this.audio.playAutopilotCue('engage');
                this._notifyStatus('🚕 正確送迎モード：プレイヤーの元へ自律帰還中', 'info');
              }
            }
          } else if (route.pickupPhase === 'PICKUP_PLAYER') {
            // Re-plan dynamically if player walks > 7.5m while vehicle is approaching!
            const pMoved = Math.hypot(
              this.playerPos.x - (route.pickupGoalPlayerX ?? this.playerPos.x),
              this.playerPos.z - (route.pickupGoalPlayerZ ?? this.playerPos.z),
            );
            if (pMoved > 7.5 && distToPlayer > safeBoardDist + 2.0) {
              const toVehX = veh.pose.cx - this.playerPos.x;
              const toVehZ = veh.pose.cz - this.playerPos.z;
              const invD = 1.0 / Math.max(0.01, Math.hypot(toVehX, toVehZ));
              const boardOffset = isArmor ? 5.2 : 4.0;
              const [boardX, boardZ] = clampBoardCoord(
                this.playerPos.x + toVehX * invD * boardOffset,
                this.playerPos.z + toVehZ * invD * boardOffset,
              );
              const pickupPts = this.terreno.autopilot.computeSafeRoute(veh.pose.cx, veh.pose.cz, boardX, boardZ);
              if (pickupPts && pickupPts.length >= 2) {
                route.points = pickupPts;
                route.cursor = 0;
                route.se2Plan = null;
              }
              route.pickupGoalPlayerX = this.playerPos.x;
              route.pickupGoalPlayerZ = this.playerPos.z;
            }
            // Hard anti-collision gentle stop right beside player upon arrival!
            if (distToPlayer <= safeBoardDist) {
              holdEmergencyBrake = true;
              veh.speed *= Math.exp(-12.0 * dt);
              if (Math.abs(veh.speed) < 0.12) {
                veh.speed = 0;
                veh.velX = 0;
                veh.velZ = 0;
                this._lastPickupEvent = {
                  vehicleKey,
                  phase: 'PICKUP_ARRIVED',
                  finalDistM: Math.round(distToPlayer * 100) / 100,
                  ts: performance.now(),
                };
                this.autopilotRoutes[vehicleKey] = null;
                if (this.terreno.autopilot.neuralPolicy?.resetHidden) {
                  this.terreno.autopilot.neuralPolicy.resetHidden(vehicleKey);
                }
                throttle = 0;
                steerIn = 0;
                if (this.audio && this.audio.playElevatorChime) this.audio.playElevatorChime(1);
                this._notifyStatus('✅ 送迎完了：車両がプレイヤー横の安全位置に停車しました', 'ok');
                this._notifyDriveHUD();
              } else {
                throttle = 0;
                steerIn = 0;
                autopilotActive = true;
              }
            }
          }
        }

        if (!holdEmergencyBrake && this.autopilotRoutes[vehicleKey]) {
          if (!isPlayerDriving && this.activeBuilding !== vehicleKey && distToPlayer > 280.0 && route.isSummon) {
            unmannedFarTransit = true;
          }
          const rqNow = this.terreno.geomorph?.roadIndex
            ? this.terreno.geomorph.roadIndex.queryDist(veh.pose.cx, veh.pose.cz)
            : { dist: 9999, width: 9.5 };
          const onRoad = rqNow.dist < (rqNow.width || 9.5) * 0.65 + 1.5;

          const pickupSlowScale = route.isPickupMode && distToPlayer < 18.0 ? Math.max(0.32, (distToPlayer - 4.0) / 14.0) : 1.0;
          const compAccelFwd = isKei ? 22.0 : (isArmor ? 8.4 : 8.8);
          const openAccelFwd = isKei ? 36.0 : (isArmor ? 13.5 : 14.5);
          const compMaxFwd = isKei ? 36.0 : (isArmor ? 14.4 : 14.0);
          const openMaxFwd = isKei ? 95.0 : (isArmor ? 35.0 : 37.0);
          const baseAccelFwd = (unmannedFarTransit ? (isKei ? 40.0 : 28.0) : (compAccelFwd + (openAccelFwd - compAccelFwd) * roadBlend)) * towMassScale;
          const baseAccelRev = (isKei ? 18.0 : (isArmor ? 7.0 : 7.6)) * towMassScale;
          const baseMaxFwd = (unmannedFarTransit ? (isKei ? 95.0 : 72.0) : (compMaxFwd + (openMaxFwd - compMaxFwd) * roadBlend)) * (towingTrailer ? 0.90 : 1.0) * pickupSlowScale;

          const apexSpec = {
            hw: (isArmor ? ARMOR_CAMPER.width : (isKei ? KEI.width : CAMPER.width)) * 0.5,
            hl: (isArmor ? ARMOR_CAMPER.length : (isKei ? KEI.length : CAMPER.length)) * 0.5,
            wheelbase,
            maxSteer,
            steerRate,
            accelFwd: baseAccelFwd,
            accelRev: baseAccelRev,
            maxSpeed: baseMaxFwd,
            minSpeed: isArmor ? 3.4 : (isKei ? 3.8 : 3.6),
            maxStepH: isArmor ? 0.95 : (isKei ? 0.42 : 0.62),
            maxFordDepth: isArmor ? 1.95 : (isKei ? 0.58 : 0.92),
            maxClimbSlope,
            cliffHardSlope,
            isArmor,
            arriveDist: route.isPickupMode ? (isArmor ? 5.6 : (isKei ? 3.8 : 4.4)) : (isArmor ? 5.5 : (isKei ? 3.8 : 4.5)),
            lookaheadMin: isArmor ? 15.0 : (isKei ? 8.5 : 11.0),
            lookaheadMax: isArmor ? 38.0 : (isKei ? 24.0 : 30.0),
          };

          const providers = this._gatherApexObstacleProviders(vehicleKey, veh.pose.cx, veh.pose.cz, veh.pose.yaw);
          const ctrl = this.terreno.autopilot.evaluateApexControl({
            pose: veh.pose,
            speed: veh.speed,
            velX: veh.velX,
            velZ: veh.velZ,
            steerAngle: veh.steerAngle,
            grip,
            route,
            vehicleKey,
            spec: apexSpec,
            providers,
            dt,
            wasBlocked: Boolean(route.lastFrameBlocked),
            onRoad,
            isTowing: towingTrailer,
            fwdUphill,
            latSlope,
          });

          route.mode = route.pickupPhase || ctrl.mode || 'CRUISE';
          route.lidarFrontMin = ctrl.lidarFrontMin ?? 45.0;

          if (ctrl.arrived) {
            const wasSummon = Boolean(route.isSummon);
            const wasPickup = Boolean(route.isPickupMode);
            if (wasPickup) {
              this._lastPickupEvent = {
                vehicleKey,
                phase: 'PICKUP_ARRIVED',
                finalDistM: Math.round(distToPlayer * 100) / 100,
                ts: performance.now(),
              };
            }
            this.autopilotRoutes[vehicleKey] = null;
            if (this.terreno.autopilot.neuralPolicy?.resetHidden) {
              this.terreno.autopilot.neuralPolicy.resetHidden(vehicleKey);
            }
            veh.speed = 0;
            veh.velX = 0;
            veh.velZ = 0;
            throttle = 0;
            steerIn = 0;
            if (wasSummon) {
              this.audio.playElevatorChime(1);
              this._notifyStatus(
                vehicleKey === 'armor'
                  ? '装甲RV (ARMOR-155) がK-11直下に到着しました！'
                  : (vehicleKey === 'kei' ? '軽バン (KEI-340) がK-11直下に到着しました！' : 'RV (CAMPER-75) がK-11直下に到着しました！'),
                'ok',
              );
            } else if (wasPickup) {
              if (this.audio && this.audio.playElevatorChime) this.audio.playElevatorChime(1);
              this._notifyStatus('✅ 送迎完了：車両がプレイヤー横の安全位置に停車しました', 'ok');
            } else if (this.npcChauffeur && this.npcChauffeur.active && this.npcChauffeur.vehicleKey === vehicleKey) {
              this.npcChauffeur.dwellTimer = 9.0;
              const drv = this.crowd300?.citizens?.[this.npcChauffeur.driverIdx];
              this._notifyStatus(`🏔️ ${drv?.nameJp || 'NPC運転手'}:「おすすめ『${this.npcChauffeur.destNameJp || '絶景'}』に着いたよ！9秒後に次のおすすめへ出発！」`, 'ok');
              if (this.audio && this.audio.playAutopilotCue) this.audio.playAutopilotCue('arrived');
            } else if (this.audio && this.audio.playAutopilotCue) {
              this.audio.playAutopilotCue('arrived');
            }
            this._notifyDriveHUD();
          } else {
            throttle = Number.isFinite(ctrl.throttle) ? Math.max(-1, Math.min(1, ctrl.throttle)) : 0;
            steerIn = Number.isFinite(ctrl.steer) ? Math.max(-1, Math.min(1, ctrl.steer)) : 0;
            // Apply Human Driving Quirk + Live Fatigue/Stress Roughness when an NPC Chauffeur is at the wheel!
            if (this.npcChauffeur && this.npcChauffeur.active && this.npcChauffeur.vehicleKey === vehicleKey) {
              const drv = this.crowd300?.citizens?.[this.npcChauffeur.driverIdx];
              const qk = drv?.drivingQuirk || this.npcChauffeur.quirk;
              if (qk) {
                const stormNow = this.terreno?.storm ? this.terreno.storm.getIntensity() : 0;
                const spdMod = qk.speedScale * (stormNow > 0.35 ? qk.stormCaution : 1.0);
                if (throttle > 0) throttle = Math.max(0.08, Math.min(1.0, throttle * spdMod));
                const tiredRough = drv ? (drv.recklessDriver || 0) : 0;
                const tNow = this._lastElapsedSec || 0;
                const humanWobble = Math.sin(tNow * 2.1 + (drv?.idx || 1)) * (qk.wobbleAmp * 0.14 + tiredRough * 0.24);
                steerIn = Math.max(-1, Math.min(1, steerIn * (0.85 + 0.15 * qk.steerSmooth) + humanWobble));
              }
            }
            autopilotActive = true;
          }
        }
      }
    }

    const prevSteerAngle = veh.steerAngle;
    const targetSteer = steerIn * maxSteer;
    veh.steerAngle += (targetSteer - veh.steerAngle) * Math.min(1, dt * steerRate);
    const steerChanged = Math.abs(veh.steerAngle - prevSteerAngle) > 0.0004;
    if (veh.frontSteerPivots) {
      veh.frontSteerPivots.forEach((p, idx) => {
        p.rotation.y = isArmor && idx >= 2 ? veh.steerAngle * 0.58 : veh.steerAngle;
      });
    }
    if (veh.steerWheelGroup) {
      veh.steerWheelGroup.rotation.z = veh.steerAngle * 2.4;
    }

    // Protagonist Ground Vehicle Top Speeds & Agility:
    //   KEI-340 (2.5x Boost + #1 Agility!): 38.0 -> 95.0 m/s (342.0 km/h) | compound 14.4 -> 36.0 m/s | rev 10.0 -> 25.0 m/s
    //   CAMPER-75:                          37.0 m/s (133.2 km/h) | compound 14.0 m/s
    //   ARMOR-155:                          35.0 m/s (126.0 km/h) | compound 14.4 m/s
    const compAccel = isKei ? 22.0 : (isArmor ? 8.4 : 8.8);
    const openAccel = isKei ? 36.0 : (isArmor ? 13.5 : 14.5);
    const compMax = isKei ? 36.0 : (isArmor ? 14.4 : 14.0);
    const openMax = isKei ? 95.0 : (isArmor ? 35.0 : 37.0);
    const accelFwd = (unmannedFarTransit ? (isKei ? 40.0 : 28.0) : (compAccel + (openAccel - compAccel) * roadBlend)) * towMassScale;
    const accelRev = (isKei ? 18.0 : (isArmor ? 7.0 : 7.6)) * towMassScale;
    const maxFwd = (unmannedFarTransit ? (isKei ? 95.0 : 72.0) : (compMax + (openMax - compMax) * roadBlend)) * (towingTrailer ? 0.90 : 1.0);
    const maxRev = isKei ? 25.0 : 9.0;

    const tractionAccelScale = isKei ? (0.58 + 0.42 * grip) : (0.42 + 0.58 * grip);
    const coastDrag = isKei ? (1.8 + 2.8 * grip) : (1.4 + 2.5 * grip);

    if (holdEmergencyBrake) {
      // Hydraulic ABS Emergency Brake Lock: stops dead cleanly even on steep 25-deg mountain slopes!
      veh.speed *= Math.exp(-16.0 * dt);
      if (Math.abs(veh.speed) < 0.14) veh.speed = 0;
      veh.velX = -Math.sin(veh.pose.yaw) * veh.speed;
      veh.velZ = -Math.cos(veh.pose.yaw) * veh.speed;
    } else {
      if (isKei && throttle * veh.speed < -0.5) {
        // High-performance sport ABS braking when counter-throttling at high speed!
        const brakeDecel = 42.0 * tractionAccelScale * dt;
        veh.speed = Math.abs(veh.speed) <= brakeDecel ? 0 : (veh.speed - Math.sign(veh.speed) * brakeDecel);
      } else if (throttle > 0.02) {
        veh.speed += throttle * accelFwd * tractionAccelScale * dt;
      } else if (throttle < -0.02) {
        veh.speed += throttle * accelRev * tractionAccelScale * dt;
      } else {
        veh.speed *= Math.max(0, 1 - dt * coastDrag);
        if (Math.abs(veh.speed) < 0.03 && Math.abs(climbGravAccel) < 2.2) veh.speed = 0;
      }

      if (flood.depth > 0.12) {
        const waterDrag = Math.min(4.8, flood.depth * (isArmor ? 1.4 : 2.9));
        veh.speed *= Math.max(0, 1 - waterDrag * dt);
      }

      if (Math.abs(climbGravAccel) > 1.8) {
        const effectiveGrav = Math.sign(climbGravAccel) * (Math.abs(climbGravAccel) - 1.8);
        veh.speed += effectiveGrav * dt;
      }

      if (veh.speed > maxFwd) {
        veh.speed = Math.max(maxFwd, veh.speed - Math.max(8.5, accelFwd * 1.4) * dt);
      } else if (veh.speed < -maxRev) {
        veh.speed = -maxRev;
      }

      const targetVx = -Math.sin(veh.pose.yaw) * veh.speed;
      const targetVz = -Math.cos(veh.pose.yaw) * veh.speed;
      const latResponse = Math.min(1, dt * (isKei ? (0.85 + grip * grip * 18.5) : (0.42 + grip * grip * 12.8)));
      veh.velX += (targetVx - veh.velX) * latResponse;
      veh.velZ += (targetVz - veh.velZ) * latResponse;
    }

    if (grip < 0.65 && Math.abs(veh.speed) > 1.5) {
      const hydroSeverity = (0.65 - grip) / 0.47;
      const turnSlide = Math.sin(veh.steerAngle) * veh.speed * hydroSeverity * 0.52;
      const rx = Math.cos(veh.pose.yaw);
      const rz = -Math.sin(veh.pose.yaw);
      veh.velX += rx * turnSlide * dt * 2.8;
      veh.velZ += rz * turnSlide * dt * 2.8;
      const wind = this.terreno?.storm?.getWind?.();
      if (wind) {
        const wScale = (isArmor ? 0.045 : 0.095) * hydroSeverity;
        veh.velX += wind.x * wScale * dt;
        veh.velZ += wind.z * wScale * dt;
      }
    }

    if (grip < 0.72 && macroNormal && macroNormal.slope > 0.06 && openRoad) {
      const slopeSlip = (0.72 - grip) * 5.2 * (isArmor ? 0.68 : 1.0);
      veh.velX += macroNormal.x * slopeSlip * dt;
      veh.velZ += macroNormal.z * slopeSlip * dt;
    }
    if (flood.depth > 0.14) {
      const currentScale = (isArmor ? 0.32 : (isKei ? 0.92 : 0.62)) * Math.min(1.0, flood.depth / 0.85);
      veh.velX += flood.currentX * currentScale * dt * 2.4;
      veh.velZ += flood.currentZ * currentScale * dt * 2.4;
    }

    veh.slipSpeed = veh.velX * rightX + veh.velZ * rightZ;

    let blocked = false;
    let blockedReason = null;
    let maxStepLift = 0;
    let totalMoved = 0;
    let totalDYaw = 0;
    const planarSpeed = Math.hypot(veh.velX, veh.velZ);

    const testVehCollision = (cx, cz, yaw, pcx, pcz) => (
      isArmor
        ? this._armorCollidesAt(cx, cz, yaw, pcx, pcz)
        : (isKei
          ? this._keiCollidesAt(cx, cz, yaw, pcx, pcz)
          : this._camperCollidesAt(cx, cz, yaw, pcx, pcz))
    );

    let rootMatrixUpdated = false;
    if (planarSpeed > 0.005 || Math.abs(veh.speed) > 0.005) {
      const stepSpeed = Math.max(planarSpeed, Math.abs(veh.speed));
      const subSteps = Math.min(24, Math.max(3, Math.ceil((stepSpeed * dt) / 0.25)));
      const subDt = dt / subSteps;
      const wheelRad = isArmor ? ARMOR_CAMPER.wheelRadius : (isKei ? KEI.wheelRadius : CAMPER.wheelRadius);

      for (let sIdx = 0; sIdx < subSteps; sIdx++) {
        const distFwd = veh.speed * subDt;
        const steerGripFactor = isKei ? (0.72 + 0.28 * grip) : (0.58 + 0.42 * grip);
        // Speed-sensitive steering taper for KEI-340: razor-tight U-turns at low speed, rock-solid control up to 342 km/h!
        const effectiveSteer = isKei
          ? (veh.steerAngle / (1.0 + veh.speed * veh.speed * 0.0020))
          : veh.steerAngle;
        const dYaw = (distFwd / wheelbase) * Math.tan(effectiveSteer) * steerGripFactor;
        const nyaw = veh.pose.yaw + dYaw;
        const stepX = veh.velX * subDt;
        const stepZ = veh.velZ * subDt;
        const ncx = veh.pose.cx + stepX;
        const ncz = veh.pose.cz + stepZ;

        if (this.terreno && openRoad) {
          const curY = this.terreno.getHeightAt(veh.pose.cx, veh.pose.cz);
          const nextY = this.terreno.getHeightAt(ncx, ncz);
          const stepDist = Math.max(0.02, Math.hypot(stepX, stepZ));
          const stepRise = nextY - curY;
          const nextMacro = this.terreno.getMacroNormalAt
            ? this.terreno.getMacroNormalAt(ncx, ncz, 3.2)
            : this.terreno.getNormalAt(ncx, ncz, 3.2);
          const moveDirX = stepX / stepDist;
          const moveDirZ = stepZ / stepDist;
          const uphillDot = -(moveDirX * nextMacro.x + moveDirZ * nextMacro.z);

          if (uphillDot > 0.14 && nextMacro.slope > cliffHardSlope) {
            const travelSign = Math.sign(veh.speed) || 1;
            const recoilSpd = -travelSign * Math.min(2.2, (nextMacro.slope - cliffHardSlope) * 5.0 + 0.65);
            veh.speed = recoilSpd;
            veh.velX = -Math.sin(veh.pose.yaw) * recoilSpd;
            veh.velZ = -Math.cos(veh.pose.yaw) * recoilSpd;
            blocked = true;
            blockedReason = 'cliff';
            break;
          }
          if (uphillDot > 0.12 && nextMacro.slope > maxClimbSlope && stepRise > 0) {
            const excess = (nextMacro.slope - maxClimbSlope) / Math.max(0.05, cliffHardSlope - maxClimbSlope);
            veh.speed *= Math.max(0, 1.0 - excess * subDt * 6.5);
          }
          const vehMaxLedge = isArmor ? 0.92 : (isKei ? 0.42 : 0.62);
          if (stepRise > 0.08 && stepRise <= vehMaxLedge && stepRise / stepDist > 0.45 && nextMacro.slope <= cliffHardSlope) {
            maxStepLift = Math.max(maxStepLift, stepRise * 0.55);
          }
        }

        const res = testVehCollision(ncx, ncz, nyaw, veh.pose.cx, veh.pose.cz);

        if (!res.hit) {
          veh.pose.cx = ncx;
          veh.pose.cz = ncz;
          veh.pose.yaw = nyaw;
          totalMoved += distFwd;
          totalDYaw += dYaw;
          if (res.stepLift > maxStepLift) maxStepLift = res.stepLift;
        } else {
          // Newton's 3rd Law tangential wall-slide: if lateral storm/slope slip pressed the flank into a trunk,
          // the obstacle normal cancels sideways slip while allowing friction-damped wheel-axis motion if clear.
          const tanStepX = -Math.sin(nyaw) * distFwd;
          const tanStepZ = -Math.cos(nyaw) * distFwd;
          const slipDelta = Math.hypot(stepX - tanStepX, stepZ - tanStepZ);
          let slidCleanly = false;
          if (res.reason !== 'shutter' && res.reason !== 'cliff' && slipDelta > 0.0005 && Math.abs(distFwd) > 0.0002) {
            const tcx = veh.pose.cx + tanStepX;
            const tcz = veh.pose.cz + tanStepZ;
            const tanRes = testVehCollision(tcx, tcz, nyaw, veh.pose.cx, veh.pose.cz);
            if (!tanRes.hit) {
              veh.pose.cx = tcx;
              veh.pose.cz = tcz;
              veh.pose.yaw = nyaw;
              veh.speed *= Math.max(0.88, 1.0 - subDt * 1.8);
              veh.velX = -Math.sin(nyaw) * veh.speed;
              veh.velZ = -Math.cos(nyaw) * veh.speed;
              totalMoved += distFwd;
              totalDYaw += dYaw;
              if (tanRes.stepLift > maxStepLift) maxStepLift = tanRes.stepLift;
              slidCleanly = true;
            }
          }
          if (slidCleanly) continue;

          if (autopilotActive && res.reason === 'shutter') {
            veh.speed *= 0.35;
            veh.velX *= 0.35;
            veh.velZ *= 0.35;
            break;
          }
          const preImpactSpeed = Math.max(Math.abs(veh.speed), Math.hypot(veh.velX, veh.velZ));
          veh.speed = isArmor ? -Math.sign(veh.speed) * Math.min(0.45, Math.abs(veh.speed) * 0.12) : 0;
          veh.velX *= 0.1;
          veh.velZ *= 0.1;
          blocked = true;
          blockedReason = res.reason;
          if (isPlayerDriving) {
            this.vehicleBlockedTimer = 0.55;
            if (this.bumpCooldown <= 0) {
              const impact = Math.max(0.30, Math.min(1.0, preImpactSpeed / 9.0 + 0.22));
              this.audio.playBump(res.reason || 'generic', impact);
              if (navigator.vibrate) navigator.vibrate(isArmor ? 14 : 25);
              this.bumpCooldown = 0.45;
            }
          }
          break;
        }
      }

      const targetSusp = maxStepLift;
      const springK = isKei ? 58.0 : (isArmor ? 36.0 : 42.0);
      const dampC = isKei ? 11.5 : (isArmor ? 8.8 : 9.2);
      const prevSuspVel = veh.suspVelY;
      veh.suspVelY += ((targetSusp - veh.suspLift) * springK - veh.suspVelY * dampC) * dt;
      veh.suspLift = Math.max(-0.08, Math.min(isArmor ? 0.85 : (isKei ? 0.45 : 0.65), veh.suspLift + veh.suspVelY * dt));
      const nowSec = performance.now() * 0.001;
      if (isPlayerDriving && maxStepLift > 0.16 && Math.abs(veh.suspVelY - prevSuspVel) > 1.15 && (nowSec - this._prevSuspHitTime) > 0.34) {
        this._prevSuspHitTime = nowSec;
        this.audio.playSuspensionThud(Math.min(1.0, maxStepLift * 2.1));
      }

      const hasSuspActivity = Math.abs(veh.suspLift) > 0.002 || Math.abs(veh._pitchVel || 0) > 0.0005 || Math.abs(veh._rollVel || 0) > 0.0005 || Math.abs(veh._heaveVel || 0) > 0.001;
      if (Math.abs(totalMoved) > 0.0001 || hasSuspActivity || Math.abs(veh.slipSpeed) > 0.02) {
        if (Math.abs(totalMoved) > 0.0001) {
          const wheelSpin = totalMoved / wheelRad;
          veh.wheelMeshes.forEach((w) => { w.rotation.x -= wheelSpin; });
          this.adaptive.markShadowsDirty();
        }
        this._applyVehicleTerrainPose(veh, vehicleKey, maxStepLift, dt, false);
        rootMatrixUpdated = true;
        if (isArmor && this.house.towContainer && this.house.towContainer.hitched) {
          this._updateTowedContainer(totalMoved, dt);
        }
      }
    } else if (Math.abs(veh.suspLift) > 0.002 || Math.abs(veh.suspVelY) > 0.002 || Math.abs(veh._pitchVel || 0) > 0.0005 || Math.abs(veh._rollVel || 0) > 0.0005 || Math.abs(veh._heaveVel || 0) > 0.001) {
      veh.suspVelY += (-veh.suspLift * 44.0 - veh.suspVelY * 10.0) * dt;
      veh.suspLift = Math.max(-0.08, Math.min(isArmor ? 0.85 : (isKei ? 0.45 : 0.65), veh.suspLift + veh.suspVelY * dt));
      if (Math.abs(veh.suspLift) < 0.0015 && Math.abs(veh.suspVelY) < 0.005) {
        veh.suspLift = 0;
        veh.suspVelY = 0;
      }
      this._applyVehicleTerrainPose(veh, vehicleKey, 0, dt, false);
      rootMatrixUpdated = true;
    }
    if (steerChanged && !rootMatrixUpdated && veh.root) {
      veh.root.updateMatrixWorld(true);
    }

    // ---- APEX-DRIVE v4.0 EMERGENCY DEADLOCK GUARD (Only triggers if physically wedged after K-Turns!) ----
    let emergencyMoved = false;
    if (autopilotActive && route) {
      if (blocked && !route.lastFrameBlocked) {
        route.collisionCount = (route.collisionCount || 0) + 1;
      }
      route.lastFrameBlocked = blocked;
      route.checkClock = (route.checkClock || 0) + dt;
      if (blocked) route.stuckTimer = (route.stuckTimer || 0) + dt * 1.1;

      if (route.checkClock >= 1.2) {
        const netMoved = Math.hypot(veh.pose.cx - (route.lastCheckX ?? veh.pose.cx), veh.pose.cz - (route.lastCheckZ ?? veh.pose.cz));
        route.lastCheckX = veh.pose.cx;
        route.lastCheckZ = veh.pose.cz;
        route.checkClock = 0;
        if (netMoved < 1.2) {
          route.stuckTimer = (route.stuckTimer || 0) + 1.25;
        } else {
          route.stuckTimer = Math.max(0, (route.stuckTimer || 0) - 2.2);
          if (route.stuckTimer < 0.2) route.stuckStage = 0;
        }
      }

      if ((route.stuckTimer || 0) >= 4.5 && (route.stuckStage || 0) === 0) {
        // Stage 1 Emergency: Force fresh macro + local C-Space detour to clear side!
        route.stuckStage = 1;
        route.localPlanTimer = 0;
        route.kTurnMode = 'CRUISE';
        route.kTurnCooldown = 0;
        if (vehicleKey === 'armor') this._ensureGarageGatesOpenForArmor();
      } else if ((route.stuckTimer || 0) >= 8.5 && route.stuckStage === 1) {
        // Stage 2 Emergency: 24-Ray Free-Corridor Heading Alignment (never lands inside obstacle!)
        route.stuckStage = 2;
        const goalPt = route.points[Math.min(route.points.length - 1, (route.cursor || 0) + 2)] || [route.goalX, route.goalZ];
        const aimToGoal = Math.atan2(-(goalPt[0] - veh.pose.cx), -(goalPt[1] - veh.pose.cz));
        let bestEsc = null;
        let bestEscScore = -1e9;
        for (let k = 0; k < 24; k++) {
          const probeYaw = aimToGoal + (k * Math.PI * 2) / 24;
          for (const dist of [4.2, 6.8]) {
            const px = veh.pose.cx - Math.sin(probeYaw) * dist;
            const pz = veh.pose.cz - Math.cos(probeYaw) * dist;
            if (!testVehCollision(px, pz, probeYaw, veh.pose.cx, veh.pose.cz).hit) {
              const align = Math.cos(probeYaw - aimToGoal);
              const sc = align * 10.0 + dist;
              if (sc > bestEscScore) {
                bestEscScore = sc;
                bestEsc = { px, pz, probeYaw };
              }
            }
          }
        }
        if (bestEsc) {
          const prevY = veh.pose.yaw;
          veh.pose.cx = bestEsc.px;
          veh.pose.cz = bestEsc.pz;
          veh.pose.yaw = bestEsc.probeYaw;
          totalDYaw += bestEsc.probeYaw - prevY;
          emergencyMoved = true;
          veh.speed = 3.8;
          veh.velX = -Math.sin(bestEsc.probeYaw) * 3.8;
          veh.velZ = -Math.cos(bestEsc.probeYaw) * 3.8;
          this._applyVehicleTerrainPose(veh, vehicleKey, 0, dt, true);
          if (isArmor && this.house.towContainer && this.house.towContainer.hitched) {
            this._updateTowedContainer(0, 0);
          }
          route.localPlanTimer = 0;
          route.stuckTimer = 2.5;
        }
      } else if ((route.stuckTimer || 0) >= 13.5) {
        // Stage 3 Ultimate Deadlock Recovery: Place cleanly onto next collision-free route corridor node
        route.stuckStage = 3;
        const nextIdx = Math.min(route.points.length - 1, (route.cursor || 0) + 2);
        const nxt = route.points[nextIdx];
        const lookIdx = Math.min(route.points.length - 1, nextIdx + 1);
        const lookPt = route.points[lookIdx];
        let recovered = false;
        if (nxt) {
          const aimDx = lookPt ? (lookPt[0] - nxt[0]) : 0;
          const aimDz = lookPt ? (lookPt[1] - nxt[1]) : 0;
          const aimYaw = Math.hypot(aimDx, aimDz) > 0.1
            ? Math.atan2(-aimDx, -aimDz)
            : veh.pose.yaw;
          const offsets = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [6, 6], [-6, -6], [8, 0], [-8, 0]];
          for (let oi = 0; oi < offsets.length; oi++) {
            const tx = nxt[0] + offsets[oi][0];
            const tz = nxt[1] + offsets[oi][1];
            const checkCol = testVehCollision(tx, tz, aimYaw, tx, tz);
            if (!checkCol.hit) {
              const prevY = veh.pose.yaw;
              veh.pose.cx = tx;
              veh.pose.cz = tz;
              veh.pose.yaw = aimYaw;
              totalDYaw += aimYaw - prevY;
              emergencyMoved = true;
              veh.speed = 4.5;
              veh.velX = -Math.sin(aimYaw) * 4.5;
              veh.velZ = -Math.cos(aimYaw) * 4.5;
              this._applyVehicleTerrainPose(veh, vehicleKey, 0, dt, true);
              if (isArmor && this.house.towContainer && this.house.towContainer.hitched) {
                this._updateTowedContainer(0, 0);
              }
              route.cursor = nextIdx;
              route.stuckTimer = 0;
              route.stuckStage = 0;
              route.localPlanTimer = 0;
              route.lastCheckX = veh.pose.cx;
              route.lastCheckZ = veh.pose.cz;
              recovered = true;
              break;
            }
          }
        }
        if (!recovered) {
          route.stuckTimer = 10.5;
        }
      }
    }

    // ---- AUTO CLIFF-FAIL JET ENGINE IGNITION ("崖を登れなかったとき") ----
    const tryingClimbCliff =
      blockedReason === 'cliff' ||
      (openRoad && fwdUphill > 0.12 && cliffMacroSlope > maxClimbSlope && Math.abs(veh.speed) < 2.8 && throttle > 0.16);
    const stuckOnSteepAutopilot = Boolean(
      autopilotActive && route && !route.isPickupMode && (
        ((route.stuckTimer || 0) >= 3.2 && (cliffMacroSlope > maxClimbSlope * 0.80 || blockedReason === 'cliff')) ||
        ((route.stuckTimer || 0) >= 10.5 && (route.stuckStage || 0) >= 2)
      ),
    );
    if (tryingClimbCliff) {
      veh.cliffFailTimer = (veh.cliffFailTimer || 0) + dt * (blockedReason === 'cliff' ? 2.6 : 1.45);
    } else if (!stuckOnSteepAutopilot) {
      veh.cliffFailTimer = Math.max(0, (veh.cliffFailTimer || 0) - dt * 1.35);
    }

    if ((veh.cliffFailTimer || 0) >= 0.78 || stuckOnSteepAutopilot) {
      const specs = this._getVehicleJetSpecs(vehicleKey);
      const jetCount = veh.jetCount || specs.count;
      if (autopilotActive && route && !route.isPickupMode) {
        this._engageVehicleJetFlight(vehicleKey, 'AUTO_CLIFF', route);
        this._notifyStatus(`🚀 崖を登れないため ${specs.label} ジェットエンジン(${jetCount}基)点火 → 目的地まで飛行します！`, 'ok');
        this._notifyDriveHUD();
      } else if (isPlayerDriving && throttle > 0.30) {
        this._engageVehicleJetFlight(vehicleKey, 'AUTO_CLIFF', null);
        veh.jetVelY = 8.5;
        this._notifyStatus(`🚀 崖登坂アシスト：ジェットエンジン(${jetCount}基)自動点火！`, 'ok');
        this._notifyDriveHUD();
      }
    }

    if (veh.updateJetVisuals) {
      veh.jetThrust = Math.max(0, (veh.jetThrust || 0) - dt * 4.5);
      veh.jetVtolBlend = Math.max(0, (veh.jetVtolBlend || 0) - dt * 3.5);
      veh.updateJetVisuals(veh.jetThrust, veh.jetVtolBlend, dt, elapsed || 0, this.jetFlightPermitted);
    }

    return {
      moved: emergencyMoved || Math.abs(totalMoved) > 0.0001 || Math.abs(totalDYaw) > 0.00001,
      totalDYaw,
      blocked,
      blockedReason,
      cliffMacroSlope,
      grip,
      maxFwd,
      speedKmh: Math.round(Math.hypot(veh.velX, veh.velZ) * 3.6),
      autopilotActive,
      jetActive: Boolean(veh.jetFlightActive),
      jetAltAgl: Math.round(veh.jetAltitudeAGL || 0),
      jetThrust: veh.jetThrust || 0,
    };
  }

  /**
   * Flagship Airship K-11 Flight Physics Engine (tecnica forces):
   *  - Exact 250.0 km/h (69.444 m/s) max speed in zero wind!
   *  - Live Storm Wind Resistance / Headwind Drag & Gentle Crosswind Drift
   *  - Exact 1L / 3.0 km (max 100.0 L = 300.0 km range) fuel consumption & auto-refuel in underground hangar
   *  - Seamless Silo-40 44-plate auto-launch when taking off or starting autopilot from -40m!
   *  - Breakthrough #3: Free-Point Map Autopilot flight & smooth landing/hover at destination!
   */
  _stepAirshipK11(dt, elapsed) {
    const k11 = this.house.airshipK11;
    const ne = this.house.nullErea;
    if (!k11 || !k11.pose || !Number.isFinite(dt) || dt <= 0) return { moved: false, totalDYaw: 0 };
    if (!Number.isFinite(k11.fuelL)) k11.fuelL = AIRSHIP_K11.maxFuelL;
    if (!Number.isFinite(k11.velX)) k11.velX = 0;
    if (!Number.isFinite(k11.velY)) k11.velY = 0;
    if (!Number.isFinite(k11.velZ)) k11.velZ = 0;
    if (!Number.isFinite(k11.yawRate)) k11.yawRate = 0;

    const isPiloted = this.drivingVehicle === 'k11';
    const route = this.autopilotRoutes.k11;
    const silo = ne ? ne.silo : null;

    // 1. Gather Pilot Manual Controls (WASD / Virtual Stick + Space/R Climb & Shift/F Descend + HUD Climb Buttons)
    let fwdIn = 0;
    let yawIn = 0;
    let altIn = 0;
    if (isPiloted && !this.mapOpen && !this.playerDead) {
      if (this.keys.has('w') || this.keys.has('arrowup')) fwdIn += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) fwdIn -= 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) yawIn += 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) yawIn -= 1;
      if (this.keys.has(' ') || this.keys.has('r') || this.keys.has('q')) altIn += 1;
      if (this.keys.has('shift') || this.keys.has('f')) altIn -= 1;
      if (Math.abs(this.virtualMove.z) > 0.06) fwdIn -= this.virtualMove.z;
      if (Math.abs(this.virtualMove.x) > 0.06) yawIn -= this.virtualMove.x;
      altIn += this.k11ClimbInput;
      fwdIn = Math.max(-1, Math.min(1, fwdIn));
      yawIn = Math.max(-1, Math.min(1, yawIn));
      altIn = Math.max(-1, Math.min(1, altIn));
    }

    // Manual override cancels K-11 autopilot cleanly
    if (route && isPiloted && (Math.abs(fwdIn) > 0.18 || Math.abs(yawIn) > 0.18 || Math.abs(altIn) > 0.18)) {
      this.cancelAutopilot('k11');
    }

    const prevX = k11.pose.cx;
    const prevY = k11.pose.y;
    const prevZ = k11.pose.cz;
    const prevYaw = _wrapAnglePi(k11.pose.yaw || 0);
    k11.pose.yaw = prevYaw;

    // 2. Silo-40 Docked State Handling (Rides 40m Mega-Lift & Auto-Launches on Thrust/Autopilot!)
    if (k11.dockedInSilo && silo) {
      k11.pose.cx = NULL_EREA.originX;
      k11.pose.cz = NULL_EREA.originZ;
      k11.pose.y = silo.liftY;
      k11.velX = 0; k11.velY = 0; k11.velZ = 0; k11.speed = 0; k11.yawRate = 0;
      k11.groundSpeedKmh = 0;
      k11.altitudeAGL = 0;
      const dockDecay = Math.exp(-9.5 * dt);
      k11.pitchAngle *= dockDecay;
      k11.rollAngle *= dockDecay;
      if (Math.abs(k11.pitchAngle) < 1e-4) k11.pitchAngle = 0;
      if (Math.abs(k11.rollAngle) < 1e-4) k11.rollAngle = 0;
      k11.pose.pitch = k11.pitchAngle;
      k11.pose.roll = k11.rollAngle;

      // Auto-refuel cleanly when fully stowed underground at -40m!
      if (silo.state === 'STORED_B40' && k11.fuelL < AIRSHIP_K11.maxFuelL) {
        k11.fuelL = Math.min(AIRSHIP_K11.maxFuelL, k11.fuelL + dt * 25.0);
      }

      const wantsLaunch = (isPiloted && (altIn > 0.2 || fwdIn > 0.25)) || Boolean(this.autopilotRoutes.k11);
      if (wantsLaunch) {
        if (k11.fuelL <= 0.05) {
          k11.fuelL = AIRSHIP_K11.maxFuelL; // Instant silo fuel top-up before launch!
        }
        if (!silo.isSurfaceReady()) {
          if (silo.state !== 'LAUNCH_OPENING') {
            this.toggleNullSilo(true);
          }
        } else {
          // Lift is flush at Surface GL 0m & all 44 roof plates open -> CLEARED FOR TAKEOFF!
          k11.dockedInSilo = false;
          k11.velY = 7.5;
          k11.pose.y += 0.35;
          this._notifyStatus('K-11 発進完了！無風最大 250 km/h', 'ok');
        }
      }

      k11.updateVisuals(dt, elapsed, {
        isPiloted,
        autopilotActive: Boolean(this.autopilotRoutes.k11),
        siloState: silo.state,
      });
      return {
        moved: Math.abs(k11.pose.y - prevY) > 0.0001,
        totalDYaw: 0,
      };
    }

    // 3. Free Flight & Aerial Autopilot Physics!
    const overSiloWell = Math.abs(k11.pose.cx - NULL_EREA.originX) < 12.0 && Math.abs(k11.pose.cz - NULL_EREA.originZ) < 23.0;
    const terrainSurfY = this.terreno ? this.terreno.getHeightAt(k11.pose.cx, k11.pose.cz) : 0;
    const rvHere = evalMainRiver(k11.pose.cz);
    const inRiverChannel = Boolean(rvHere && Math.abs(k11.pose.cx - rvHere.x) < (rvHere.halfWidth || 12.0) * 1.15);
    const waterSafeSurfY = (inRiverChannel && terrainSurfY < rvHere.waterY) ? rvHere.waterY : terrainSurfY;
    const surfY = (overSiloWell && silo && silo.isSurfaceReady()) ? silo.groundY : waterSafeSurfY;
    k11.altitudeAGL = Math.max(0, k11.pose.y - surfY);

    // Real-time Wind Vector (Zero wind in calm weather => exact 250.0 km/h max speed!)
    const stormInt = this.terreno && this.terreno.storm ? this.terreno.storm.getIntensity() : 0;
    let windX = 0;
    let windZ = 0;
    if (stormInt > 0.02 && this.terreno && this.terreno.storm) {
      const w = this.terreno.storm.getWind();
      windX = w.x * 1.15;
      windZ = w.z * 1.15;
    }
    k11.windSpeedKmh = Math.hypot(windX, windZ) * 3.6;

    const hasFuel = k11.fuelL > 0.001;
    let desiredVx = 0;
    let desiredVz = 0;
    let desiredVy = 0;
    let targetYawRate = 0;
    let inTerminalLanding = false;

    if (!hasFuel) {
      // Fuel Empty: Safe controlled emergency auto-glide descent (never crashes!)
      if (this.autopilotRoutes.k11) {
        this.autopilotRoutes.k11 = null;
        this._notifyStatus('燃料切れ (0.0L)：緊急緩降下着陸 — 車庫または自宅で給油してください', 'error');
        this._notifyDriveHUD();
      }
      const glideDecay = Math.exp(-6.0 * dt);
      desiredVx = k11.velX * glideDecay;
      desiredVz = k11.velZ * glideDecay;
      desiredVy = k11.altitudeAGL > 0.2 ? -4.5 : 0;
    } else if (this.autopilotRoutes.k11) {
      // Breakthrough #3: K-11 Autonomous Flight to Marked Map Destination!
      const rt = this.autopilotRoutes.k11;
      const dxG = rt.goalX - k11.pose.cx;
      const dzG = rt.goalZ - k11.pose.cz;
      const distG = Math.hypot(dxG, dzG);

      // If approaching NULL EREA Silo destination, open 44-plate roof & raise lift to receive K-11!
      const goingToNullSilo = Math.hypot(rt.goalX - NULL_EREA.originX, rt.goalZ - NULL_EREA.originZ) < 25.0;
      if (goingToNullSilo && distG < 900 && silo && !silo.isSurfaceReady() && silo.state !== 'LAUNCH_OPENING') {
        silo.startLaunchSequence();
      }

      if (distG < 10.0) {
        // Smooth terminal descent / hover at marked destination (with storm crosswind station-keeping!)
        inTerminalLanding = true;
        const overWater = inRiverChannel && terrainSurfY < rvHere.waterY + 0.8;
        const targetLandingY = overWater ? (surfY + 18.0) : surfY;
        const dyDest = targetLandingY - k11.pose.y;
        desiredVx = dxG * 0.8;
        desiredVz = dzG * 0.8;
        desiredVy = Math.max(-9.0, Math.min(9.0, dyDest * 0.95));
        if (Math.abs(dyDest) < 0.45 && Math.hypot(k11.velX, k11.velZ) < 1.2) {
          this.autopilotRoutes.k11 = null;
          k11.velX = 0; k11.velY = 0; k11.velZ = 0; k11.yawRate = 0;
          if (!overWater) k11.pose.y = targetLandingY;
          if (goingToNullSilo && silo && silo.isSurfaceReady()) {
            k11.dockedInSilo = true;
            k11.pose.cx = NULL_EREA.originX;
            k11.pose.cz = NULL_EREA.originZ;
            k11.pose.y = silo.liftY;
            k11.pose.yaw = Math.abs(_wrapAnglePi(k11.pose.yaw)) > Math.PI * 0.5 ? Math.PI : 0;
          }
          // Auto-refuel if arrived at Home Base or NULL EREA!
          const rf = this.isK11AtRefuelStation();
          if (rf.canRefuel && k11.fuelL < 99.9) {
            k11.fuelL = AIRSHIP_K11.maxFuelL;
            this.audio.playRefuelSound();
            this._notifyStatus(`K-11 到着＆自動給油完了 (${rf.stationName}：100.0L)`, 'ok');
          } else {
            this._notifyStatus('K-11 目的地に到着しました！', 'ok');
          }
          this._notifyDriveHUD();
        }
      } else {
        // High-speed 250 km/h cruise toward destination!
        const targetYaw = Math.atan2(-dxG, -dzG);
        const yawDiff = _wrapAnglePi(targetYaw - k11.pose.yaw);
        targetYawRate = Math.max(-1.05, Math.min(1.05, yawDiff * 1.9));

        const brakeDist = 420.0;
        const approachFactor = Math.min(1.0, Math.max(0.12, distG / brakeDist));
        const alignFactor = Math.max(0.25, Math.cos(Math.min(Math.PI * 0.5, Math.abs(yawDiff))));
        const targetCruiseSpeed = AIRSHIP_K11.maxSpeedMs * approachFactor * alignFactor; // Up to 69.444 m/s = 250 km/h!
        const dirX = dxG / distG;
        const dirZ = dzG / distG;
        desiredVx = dirX * targetCruiseSpeed;
        desiredVz = dirZ * targetCruiseSpeed;

        // Maintain safe high-altitude cruise clearance well above all terrain/trees, descending smoothly on final 350m
        const cruiseAlt = distG > 260 ? Math.max(surfY + 68.0, 95.0) : (surfY + Math.max(12.0, (distG / 260.0) * 68.0));
        desiredVy = Math.max(-12.0, Math.min(14.0, (cruiseAlt - k11.pose.y) * 0.65));
      }
    } else if (isPiloted) {
      // Manual Captain Flight Controls (Exact 250 km/h zero wind!)
      targetYawRate = yawIn * 0.92;
      const fx = -Math.sin(k11.pose.yaw);
      const fz = -Math.cos(k11.pose.yaw);
      const maxSpd = fwdIn >= 0 ? AIRSHIP_K11.maxSpeedMs : 22.0; // 69.444 m/s = 250.0 km/h forward!
      // Smooth takeoff lift assist if pressing forward on ground
      if (k11.altitudeAGL < 1.5 && fwdIn > 0.25 && altIn >= 0) {
        altIn = Math.max(altIn, 0.55);
      }
      desiredVx = fx * (fwdIn * maxSpd);
      desiredVz = fz * (fwdIn * maxSpd);
      desiredVy = altIn * 16.0;
    } else {
      // Hovering autonomously while player walks freely inside the 4.5×15×3.2m cabin!
      desiredVx = 0;
      desiredVz = 0;
      desiredVy = 0;
    }

    // Apply Aerodynamic Wind Resistance & Thrust Integration
    // In zero wind: thrust overcomes drag cleanly to exact 250.0 km/h (69.444 m/s).
    // With wind: headwind opposes groundspeed proportionally to aerodynamic wind drag; terminal autopilot compensates crosswind.
    const windEffectVx = inTerminalLanding ? 0 : (windX * 0.68);
    const windEffectVz = inTerminalLanding ? 0 : (windZ * 0.68);
    const effectiveTargetVx = (hasFuel && (Math.abs(desiredVx) > 0.1 || Math.abs(desiredVz) > 0.1))
      ? desiredVx + windEffectVx
      : desiredVx + (!inTerminalLanding && k11.altitudeAGL > 2.0 ? windX * 0.12 : 0);
    const effectiveTargetVz = (hasFuel && (Math.abs(desiredVx) > 0.1 || Math.abs(desiredVz) > 0.1))
      ? desiredVz + windEffectVz
      : desiredVz + (!inTerminalLanding && k11.altitudeAGL > 2.0 ? windZ * 0.12 : 0);

    // Clamp max airspeed with aerodynamic drag envelope (never exceeds 250 km/h in zero wind!)
    const targetPlanar = Math.hypot(effectiveTargetVx, effectiveTargetVz);
    const windDotDir = targetPlanar > 0.1
      ? (windX * (effectiveTargetVx / targetPlanar) + windZ * (effectiveTargetVz / targetPlanar))
      : 0;
    // Headwind (windDotDir < 0) reduces max speed realistically; calm wind = EXACT 250.0 km/h!
    const aeroCapMs = Math.max(25.0, AIRSHIP_K11.maxSpeedMs + Math.min(0, windDotDir * 0.72) + Math.max(0, windDotDir * 0.22));
    let clampedTx = effectiveTargetVx;
    let clampedTz = effectiveTargetVz;
    if (targetPlanar > aeroCapMs) {
      const s = aeroCapMs / targetPlanar;
      clampedTx *= s;
      clampedTz *= s;
    }

    const horizAccel = Math.min(1, dt * 1.45);
    const vertAccel = Math.min(1, dt * 2.8);
    k11.velX += (clampedTx - k11.velX) * horizAccel;
    k11.velZ += (clampedTz - k11.velZ) * horizAccel;
    k11.velY += (desiredVy - k11.velY) * vertAccel;
    k11.yawRate += (targetYawRate - k11.yawRate) * Math.min(1, dt * 4.5);

    // AERO-HUNTER 3D: Real 3D Terrain/Cliff Hull Avoidance & Incoming Enemy Fire Evasion for K-11!
    if (!k11.dockedInSilo && k11.altitudeAGL > 2.2) {
      const routeG = this.autopilotRoutes.k11;
      const gX = routeG ? routeG.goalX : (k11.pose.cx - Math.sin(k11.pose.yaw) * 180);
      const gZ = routeG ? routeG.goalZ : (k11.pose.cz - Math.cos(k11.pose.yaw) * 180);
      const def = this._evalAerialDefenseAndCollision(
        1, 'k11', k11.pose.cx, k11.pose.y, k11.pose.cz,
        k11.velX, k11.velY, k11.velZ, k11.pose.yaw,
        AIRSHIP_K11.hull.totalSpan * 0.5, AIRSHIP_K11.hull.overallHeight * 0.5, AIRSHIP_K11.hull.overallLength * 0.5,
        AIRSHIP_K11.maxSpeedMs, gX, k11.pose.y, gZ, windX, windZ, k11.fuelL / AIRSHIP_K11.maxFuelL, dt,
      );
      if (def.evadeW > 0.02) {
        k11.velX += def.addVx;
        k11.velY += def.addVy;
        k11.velZ += def.addVz;
      }
      if (def.hitTerrain) {
        k11.pose.y = Math.max(k11.pose.y, def.safeY);
        k11.velX = def.resolvedVx;
        k11.velY = def.resolvedVy;
        k11.velZ = def.resolvedVz;
      }
    }

    k11.pose.yaw = _wrapAnglePi(k11.pose.yaw + k11.yawRate * dt);
    k11.pose.cx = Math.max(TERRENO_WORLD.playMinX + 20, Math.min(TERRENO_WORLD.playMaxX - 20, k11.pose.cx + k11.velX * dt));
    k11.pose.cz = Math.max(TERRENO_WORLD.playMinZ + 20, Math.min(TERRENO_WORLD.playMaxZ - 20, k11.pose.cz + k11.velZ * dt));
    k11.pose.y = Math.max(surfY, Math.min(surfY + AIRSHIP_K11.maxAltitudeAGL, k11.pose.y + k11.velY * dt));

    // Smooth Touchdown & Silo-40 Re-Docking!
    if (k11.pose.y <= surfY + 0.05 && k11.velY <= 0) {
      k11.pose.y = surfY;
      k11.velY = 0;
      const tdDecay = Math.exp(-9.5 * dt);
      k11.velX *= tdDecay;
      k11.velZ *= tdDecay;
      if (overSiloWell && silo && silo.isSurfaceReady() && Math.hypot(k11.velX, k11.velZ) < 2.2) {
        k11.dockedInSilo = true;
        k11.velX = 0;
        k11.velY = 0;
        k11.velZ = 0;
        k11.yawRate = 0;
        k11.pose.cx = NULL_EREA.originX;
        k11.pose.cz = NULL_EREA.originZ;
        k11.pose.y = silo.liftY;
        k11.pose.yaw = Math.abs(_wrapAnglePi(k11.pose.yaw)) > Math.PI * 0.5 ? Math.PI : 0;
      }
    }

    const nowAirborne = !k11.dockedInSilo && (k11.pose.y - surfY) > 1.35;
    if (nowAirborne && !this._prevK11Airborne) {
      this.audio.playK11Takeoff();
    } else if (!nowAirborne && this._prevK11Airborne) {
      this.audio.playK11Touchdown(Boolean(k11.dockedInSilo));
    }
    this._prevK11Airborne = nowAirborne;

    // Exact 1L = 3.000 km Fuel Consumption (Breakthrough #1!)
    const dxMoved = k11.pose.cx - prevX;
    const dyMoved = k11.pose.y - prevY;
    const dzMoved = k11.pose.cz - prevZ;
    const distMovedM = Math.hypot(dxMoved, dyMoved, dzMoved);
    if (distMovedM > 0.001) {
      k11.totalDistKm += distMovedM / 1000.0;
      k11.fuelL = Math.max(0.0, k11.fuelL - distMovedM / (AIRSHIP_K11.kmPerLiter * 1000.0));
    }

    const planarV = Math.hypot(k11.velX, k11.velZ);
    k11.speed = planarV;
    k11.groundSpeedKmh = planarV * 3.6;
    k11.altitudeAGL = Math.max(0, k11.pose.y - surfY);

    // Smooth Aerodynamic Banking Roll & Pitch Attitude (synced back to pose for 6-DOF cabin lock & OBBs!)
    const speedRatio = Math.min(1, planarV / AIRSHIP_K11.maxSpeedMs);
    const targetRoll = Math.max(-0.24, Math.min(0.24, k11.yawRate * 0.24 * (0.25 + speedRatio * 0.75)));
    const targetPitch = Math.max(-0.14, Math.min(0.14, k11.velY * 0.009 - speedRatio * 0.03));
    k11.rollAngle += (targetRoll - k11.rollAngle) * Math.min(1, dt * 3.8);
    k11.pitchAngle += (targetPitch - k11.pitchAngle) * Math.min(1, dt * 3.8);
    k11.pose.pitch = k11.pitchAngle;
    k11.pose.roll = k11.rollAngle;

    k11.updateVisuals(dt, elapsed, {
      isPiloted,
      autopilotActive: Boolean(this.autopilotRoutes.k11),
      siloState: silo ? silo.state : 'FREE FLIGHT',
    });

    const dYawDelta = _wrapAnglePi(k11.pose.yaw - prevYaw);
    return {
      moved: distMovedM > 0.0001 || Math.abs(dYawDelta) > 0.00001,
      totalDYaw: dYawDelta,
    };
  }

  /**
   * Unified AERO-HUNTER 3D Defense, Real Multi-Point Terrain/Cliff Hull Collision & Incoming Projectile Evasion
   * for `null force` (craftId=0, 700 km/h) and `Airship K-11` (craftId=1, 250 km/h)!
   */
  _evalAerialDefenseAndCollision(
    craftId, entityKey, wx, wy, wz, vx, vy, vz, yaw,
    hullRx, hullRy, hullRz, maxSpdMs, goalX, goalY, goalZ, windX, windZ, fuelNorm, dt,
  ) {
    const out = { evadeW: 0, addVx: 0, addVy: 0, addVz: 0, hitTerrain: false, safeY: wy, resolvedVx: vx, resolvedVy: vy, resolvedVz: vz };
    if (!this.terreno || !this.aeroHunterPolicy) return out;

    const getH = (x, z) => this.terreno.getHeightAt(x, z);
    const cy = Math.cos(yaw || 0);
    const sy = Math.sin(yaw || 0);
    const spdNow = Math.hypot(vx, vy, vz);

    // 1. Multi-Point 3D Hull vs Terrain/Mountain Wall Collision Detection (center + nose + tail + L/R flanks!)
    const probes = [
      [0, 0], [0, -hullRz], [0, hullRz], [-hullRx, 0], [hullRx, 0],
    ];
    let maxGroundUnderHull = -1e9;
    let penX = 0;
    let penZ = 0;
    for (let i = 0; i < probes.length; i++) {
      const px = wx + probes[i][0] * cy + probes[i][1] * sy;
      const pz = wz - probes[i][0] * sy + probes[i][1] * cy;
      const gh = getH(px, pz);
      if (Number.isFinite(gh) && gh > maxGroundUnderHull) {
        maxGroundUnderHull = gh;
        penX = px;
        penZ = pz;
      }
    }
    const minHullBottomY = maxGroundUnderHull + 0.65;
    if (wy < minHullBottomY) {
      out.hitTerrain = true;
      out.safeY = minHullBottomY;
      // Compute terrain cliff normal to smoothly deflect craft away from rock face (zero clipping!)
      const gE = getH(penX + 2.0, penZ);
      const gW = getH(penX - 2.0, penZ);
      const gS = getH(penX, penZ + 2.0);
      const gN = getH(penX, penZ - 2.0);
      const nx = -(gE - gW) * 0.25;
      const nz = -(gS - gN) * 0.25;
      const nLen = Math.hypot(nx, 1.0, nz);
      const unx = nx / nLen;
      const uny = 1.0 / nLen;
      const unz = nz / nLen;
      const vn = vx * unx + vy * uny + vz * unz;
      if (vn < 0) {
        out.resolvedVx = vx - vn * 1.25 * unx;
        out.resolvedVy = Math.max(4.0, vy - vn * 1.35 * uny);
        out.resolvedVz = vz - vn * 1.25 * unz;
      }
      if (this._aerialColSoundCd <= 0 && spdNow > 8.0 && this.audio && typeof this.audio.playVehicleCollision === 'function') {
        this._aerialColSoundCd = 0.6;
        this.audio.playVehicleCollision(Math.min(0.85, 0.25 + spdNow * 0.015));
      }
    }

    // 2. Scan 24-Ray 3D Terrain Radar & Detect Nearest Incoming Enemy (`null fire` + Crimson Bullets!)
    const scanRange = Math.max(80.0, Math.min(480.0, 75.0 + spdNow * 2.2));
    scanTerrainRadar24(this._aerialRadar24, wx, wy, wz, yaw, getH, scanRange, hullRy + 2.5);

    let threatActive = false;
    let tLocalX = 0; let tLocalY = 0; let tLocalZ = 0;
    let tLocalVx = 0; let tLocalVy = 0; let tLocalVz = 0;
    let bestTTI = 5.0;
    let threatCharge = 0.0;
    let attackerDist = 600.0;

    const nfEnt = this.nullFire;
    if (nfEnt && typeof nfEnt.isActive === 'function' && nfEnt.isActive() && nfEnt.pos) {
      const dxN = nfEnt.pos.x - wx;
      const dyN = nfEnt.pos.y - wy;
      const dzN = nfEnt.pos.z - wz;
      attackerDist = Math.hypot(dxN, dyN, dzN);
      threatCharge = nfEnt.chargeProgress || 0;
      if (attackerDist < 340.0) {
        threatActive = true;
        tLocalX = dxN * cy - dzN * sy;
        tLocalY = dyN;
        tLocalZ = dxN * sy + dzN * cy;
        const rvx = (nfEnt.vel?.x || 0) - vx;
        const rvy = (nfEnt.vel?.y || 0) - vy;
        const rvz = (nfEnt.vel?.z || 0) - vz;
        tLocalVx = rvx * cy - rvz * sy;
        tLocalVy = rvy;
        tLocalVz = rvx * sy + rvz * cy;
        bestTTI = Math.min(5.0, attackerDist / Math.max(25.0, Math.hypot(rvx, rvy, rvz)));
      }
      // Check live crimson bullets for imminent Time-to-Impact!
      const bullets = nfEnt.bullets || [];
      for (let bi = 0; bi < bullets.length; bi++) {
        const b = bullets[bi];
        if (!b || !b.active || !b.pos || !b.vel) continue;
        const bx = b.pos.x - wx;
        const by = b.pos.y - wy;
        const bz = b.pos.z - wz;
        const bd = Math.hypot(bx, by, bz);
        if (bd > 260.0) continue;
        const rvx = b.vel.x - vx;
        const rvy = b.vel.y - vy;
        const rvz = b.vel.z - vz;
        const closing = -(bx * rvx + by * rvy + bz * rvz) / Math.max(0.5, bd);
        if (closing > 20.0) {
          const tti = bd / closing;
          if (tti < bestTTI) {
            bestTTI = tti;
            threatActive = true;
            tLocalX = bx * cy - bz * sy;
            tLocalY = by;
            tLocalZ = bx * sy + bz * cy;
            tLocalVx = rvx * cy - rvz * sy;
            tLocalVy = rvy;
            tLocalVz = rvx * sy + rvz * cy;
          }
        }
      }
    }

    // 3. Query Unified AERO-HUNTER 3D Brain (Zero-AI mode: 100% Colab CPU #4 cloud directive, 0.00 ms local NN!)
    const frontClr = Math.min(this._aerialRadar24[0], this._aerialRadar24[1], this._aerialRadar24[2], this._aerialRadar24[8]);
    this._lastAerialFrontClr = frontClr;
    if (this.pocoZeroAiMode) {
      const cloudAi = this.colabVehicles?.getAeroDirective ? this.colabVehicles.getAeroDirective(entityKey) : null;
      if (cloudAi) {
        const activeUrg = threatActive ? Math.max(0.45, cloudAi.evadeUrgency) : (frontClr < 0.72 ? (0.72 - frontClr) : 0.0);
        if (activeUrg > 0.04) {
          const jukeAccel = (craftId === 0 ? 58.0 : 28.0) * activeUrg * dt;
          out.evadeW = activeUrg;
          out.addVx = (cloudAi.ax * cy + (-cloudAi.az) * sy * 0.25) * jukeAccel;
          out.addVz = (-cloudAi.ax * sy + (-cloudAi.az) * cy * 0.25) * jukeAccel;
          out.addVy = cloudAi.ay * jukeAccel * 0.85;
        }
      }
      return out;
    }
    if (threatActive || frontClr < 0.72 || this.aeroHunterPolicy.getMeta().isCustom) {
      const gdx = goalX - wx;
      const gdy = goalY - wy;
      const gdz = goalZ - wz;
      const obs = this.aeroHunterPolicy.encodeObservation(this._aerialRadar24, {
        craftId,
        goalLocalX: gdx * cy - gdz * sy,
        goalLocalY: gdy,
        goalLocalZ: gdx * sy + gdz * cy,
        goalDist: Math.hypot(gdx, gdy, gdz),
        threatLocalX: tLocalX,
        threatLocalY: tLocalY,
        threatLocalZ: tLocalZ,
        threatLocalVx: tLocalVx,
        threatLocalVy: tLocalVy,
        threatLocalVz: tLocalVz,
        threatTTI: bestTTI,
        threatActive,
        threatCharge,
        attackerDist,
        localVx: vx * cy - vz * sy,
        localVy: vy,
        localVz: vx * sy + vz * cy,
        agl: Math.max(0, wy - maxGroundUnderHull),
        hullRx, hullRy, hullRz,
        speedRatio: spdNow / Math.max(10, maxSpdMs),
        inContact: out.hitTerrain,
        windLocalX: windX * cy - windZ * sy,
        windLocalZ: windX * sy + windZ * cy,
        fuelNorm,
        missionMode: threatActive ? 1.0 : 0.0,
      });
      const ai = this.aeroHunterPolicy.infer(obs, entityKey);
      const activeUrg = threatActive ? Math.max(0.45, ai.evadeUrgency) : (frontClr < 0.72 ? (0.72 - frontClr) : 0.0);
      if (activeUrg > 0.04) {
        const jukeAccel = (craftId === 0 ? 58.0 : 28.0) * activeUrg * dt;
        out.evadeW = activeUrg;
        out.addVx = (ai.ax * cy + (-ai.az) * sy * 0.25) * jukeAccel;
        out.addVz = (-ai.ax * sy + (-ai.az) * cy * 0.25) * jukeAccel;
        out.addVy = ai.ay * jukeAccel * 0.85;
      }
    }
    return out;
  }

  loadAeroHunterWeights(raw, persist = true) {
    return this.aeroHunterPolicy ? this.aeroHunterPolicy.loadWeightsFromJSON(raw, persist) : null;
  }

  resetAeroHunterWeights() {
    return this.aeroHunterPolicy ? this.aeroHunterPolicy.resetToBuiltin() : null;
  }

  getAeroHunterMeta() {
    return this.aeroHunterPolicy ? this.aeroHunterPolicy.getMeta() : null;
  }

  loadCitizenMindWeights(raw, persist = true) {
    return this.crowd300 ? this.crowd300.loadMindWeightsFromJSON(raw, persist) : null;
  }

  resetCitizenMindWeights() {
    return this.crowd300 ? this.crowd300.resetMindWeights() : null;
  }

  getCrowd300Stats() {
    return this.crowd300 ? this.crowd300.getStats() : null;
  }

  _resolveTargetGroundVehicleKey() {
    if (this.drivingVehicle === 'camper' || this.drivingVehicle === 'armor' || this.drivingVehicle === 'kei') return this.drivingVehicle;
    if (this.activeBuilding === 'camper' || this.activeBuilding === 'armor' || this.activeBuilding === 'kei') return this.activeBuilding;
    // Otherwise pick closest ground vehicle to player!
    const candidates = [
      { key: 'camper', veh: this.house?.camper },
      { key: 'armor', veh: this.house?.armorCamper },
      { key: 'kei', veh: this.house?.kei },
    ];
    let bestKey = 'camper', bestD = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const p = candidates[i].veh?.pose;
      if (!p) continue;
      const d = Math.hypot(p.cx - this.playerPos.x, p.cz - this.playerPos.z);
      if (d < bestD) { bestD = d; bestKey = candidates[i].key; }
    }
    return bestKey;
  }

  giveGiftToNearbyNpc() {
    if (!this.crowd300) return null;
    const res = this.crowd300.giveGiftToNearest(this.playerPos.x, this.playerPos.z, this._lastElapsedSec || 0);
    if (res) this._notifyStatus(res.messageJp, 'ok');
    else this._notifyStatus('近くに物を渡せるNPCがいません（14m以内へ近づいてください）', 'info');
    return res;
  }

  toggleNpcCompanion() {
    if (!this.crowd300) return null;
    const res = this.crowd300.toggleCompanionNearest(this.playerPos.x, this.playerPos.z, this._lastElapsedSec || 0);
    if (res) this._notifyStatus(res.messageJp, res.joined ? 'ok' : 'info');
    else this._notifyStatus('近くに冒険に誘えるNPCがいません（16m以内へ近づいてください）', 'info');
    return res;
  }

  inviteNpcsToVehicle(fromCommunityOnly = false) {
    if (!this.crowd300) return null;
    const vk = this._resolveTargetGroundVehicleKey();
    const res = this.crowd300.inviteIntoVehicle(vk, this.playerPos.x, this.playerPos.z, this._lastElapsedSec || 0, fromCommunityOnly);
    if (res) this._notifyStatus(res.messageJp, res.boarded?.length > 0 ? 'ok' : 'info');
    return res;
  }

  ejectNpcPassengers() {
    if (!this.crowd300) return 0;
    const vk = this._resolveTargetGroundVehicleKey();
    if (this.npcChauffeur.active && this.npcChauffeur.vehicleKey === vk) {
      this.npcChauffeur.active = false;
      this.autopilotRoutes[vk] = null;
    }
    const n = this.crowd300.ejectVehiclePassengers(vk, this.playerPos.x, this.playerPos.z);
    if (n > 0) this._notifyStatus(`🚪 同乗NPC ${n}人が降車しました`, 'info');
    return n;
  }

  toggleNpcChauffeurDrive() {
    if (!this.crowd300) return null;
    const vk = this._resolveTargetGroundVehicleKey();
    const res = this.crowd300.assignNpcDriver(vk, this.playerPos.x, this.playerPos.z, this._lastElapsedSec || 0);
    if (!res) {
      this._notifyStatus('運転を交代できるNPCが見つかりませんでした', 'warn');
      return null;
    }
    if (!res.active) {
      this.npcChauffeur.active = false;
      this.npcChauffeur.vehicleKey = null;
      this.npcChauffeur.driverIdx = -1;
      this.autopilotRoutes[vk] = null;
      this._notifyStatus(res.messageJp, 'info');
      this._notifyDriveHUD();
      return res;
    }
    this.npcChauffeur.active = true;
    this.npcChauffeur.vehicleKey = vk;
    this.npcChauffeur.driverIdx = res.driver.idx;
    this.npcChauffeur.quirk = res.quirk;
    this.npcChauffeur.destNameJp = res.destination.nameJp;
    this.npcChauffeur.dwellTimer = 0;
    if (typeof this.setAutopilotDestination === 'function') {
      this.setAutopilotDestination(vk, res.destination.x, res.destination.z, `NPC運転(${res.driver.nameJp}→${res.destination.nameJp})`);
    }
    this._notifyStatus(res.messageJp, 'ok');
    this._notifyDriveHUD();
    return res;
  }

  getNearbyNpcInfo() {
    if (!this.crowd300) return null;
    const activeVk = (this.drivingVehicle === 'camper' || this.drivingVehicle === 'armor' || this.drivingVehicle === 'kei')
      ? this.drivingVehicle
      : ((this.activeBuilding === 'camper' || this.activeBuilding === 'armor' || this.activeBuilding === 'kei') ? this.activeBuilding : null);
    return this.crowd300.getNearbyNpcSummary(this.playerPos.x, this.playerPos.z, 13.5, activeVk);
  }

  getCommunityHubState() {
    const cloudSnap = this.pocoZeroAiMode && this.colabOvermind?.getCivSnapshot ? this.colabOvermind.getCivSnapshot() : null;
    const base = cloudSnap || (this.crowd300 ? this.crowd300.getCommunitiesSnapshot() : { communities: [], circles: [], stats: {}, recentEvents: [] });
    const wildStats = this.pocoZeroAiMode
      ? (this.colabWildlife ? this.colabWildlife.getStats() : null)
      : (this.wildlife2500 ? this.wildlife2500.getStats() : null);
    return {
      ...base,
      pocoZeroAiMode: Boolean(this.pocoZeroAiMode),
      wildlife: wildStats,
      partner: this.partnerApex ? this.partnerApex.getSummary() : null,
      remoteAi: this.remoteAiBridge ? this.remoteAiBridge.getStatus() : null,
      renoLegion: this.renoLegion ? this.renoLegion.getStatus() : null,
      colabOvermind: this.colabOvermind ? this.colabOvermind.getStatus() : null,
      colabWildlife: this.colabWildlife ? this.colabWildlife.getStatus() : null,
      colabVehicles: this.colabVehicles ? this.colabVehicles.getStatus() : null,
      colabLlmBrain: this.colabLlmBrain ? this.colabLlmBrain.getStatus() : null,
      cluster4: this.getCluster4Status(),
      chauffeur: this.npcChauffeur.active ? {
        vehicleKey: this.npcChauffeur.vehicleKey,
        destNameJp: this.npcChauffeur.destNameJp,
        quirkJp: this.npcChauffeur.quirk?.nameJp || '',
      } : null,
    };
  }

  loadWildMindWeights(raw, persist = true) {
    return this.wildlife2500 ? this.wildlife2500.loadMindWeightsFromJSON(raw, persist) : null;
  }

  resetWildMindWeights() {
    return this.wildlife2500 ? this.wildlife2500.resetMindWeights() : null;
  }

  getWildlife2500Stats() {
    return this.wildlife2500 ? this.wildlife2500.getStats() : null;
  }

  // Resolution Preset ('SD' 540p + Frame Interp ON | 'HD' 720p | 'FHD' 1080p)
  getResolutionPreset() {
    return this.adaptive?.getResolutionPreset ? this.adaptive.getResolutionPreset() : 'SD';
  }

  setResolutionPreset(preset, persist = true) {
    const next = this.adaptive?.setResolutionPreset ? this.adaptive.setResolutionPreset(preset, persist) : 'SD';
    const ultraMax = Boolean(this.adaptive && this.adaptive.isFrameInterpActive());
    if (this.crowd300?.setPerformanceProfile) this.crowd300.setPerformanceProfile({ ultraMax });
    if (this.wildlife2500?.setPerformanceProfile) this.wildlife2500.setPerformanceProfile({ ultraMax });
    if (this._aiInterp) {
      this._aiInterp.crowdAccum = this._aiInterp.simInterval;
      this._aiInterp.wildAccum = this._aiInterp.simInterval * 0.5;
    }
    this._notifyStatus(
      next === 'SD'
        ? '解像度: SD (540p) — フレーム補間 ON + 100% 30FPS超最大AI稼働'
        : `解像度: ${next} (${next === 'FHD' ? '1080p' : '720p'}) — フレーム補間 OFF (ネイティブ1:1)`,
      'info',
    );
    if (this.callbacks.onResolutionChange) this.callbacks.onResolutionChange(next, ultraMax);
    return next;
  }

  // NVIDIA Tesla T4 (16 GB) Cloud GPU Ultra Renderer Mode (?cloudRender=t4)
  enableCloudT4Ultra(shadowRes = 2048) {
    const sRes = shadowRes >= 4096 ? 4096 : 2048;
    if (this.adaptive?.setCloudUltraMode) this.adaptive.setCloudUltraMode(true);
    this.setSurfaceSuper(true);
    if (this.renderer && this.moonLight) {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.moonLight.castShadow = true;
      if (this.moonLight.shadow.map) {
        this.moonLight.shadow.map.dispose();
        this.moonLight.shadow.map = null;
      }
      this.moonLight.shadow.mapSize.set(sRes, sRes);
      this.moonLight.shadow.camera.left = -58;
      this.moonLight.shadow.camera.right = 58;
      this.moonLight.shadow.camera.top = 58;
      this.moonLight.shadow.camera.bottom = -48;
      this.moonLight.shadow.camera.far = 165;
      this.moonLight.shadow.camera.updateProjectionMatrix();
      this.renderer.shadowMap.needsUpdate = true;
    }
    this._notifyStatus(`🎮 NVIDIA T4 GPU ULTRA描画モード起動 (${sRes}px PCFSoftシャドウ・60Hz更新・SM1.1S ON)`, 'ok');
    return { shadowRes: sRes, renderer: this.getWebGLRendererName() };
  }

  applyCloudLookDelta(dx, dy) {
    const sens = 0.0032 * (this.cameraSensitivity || 1.0);
    this.yaw -= Number(dx || 0) * sens;
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - Number(dy || 0) * sens));
  }

  getWebGLRendererName() {
    try {
      const gl = this.renderer?.getContext?.();
      if (!gl) return 'WebGL';
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) return String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || gl.getParameter(gl.RENDERER) || 'WebGL');
      return String(gl.getParameter(gl.RENDERER) || 'WebGL');
    } catch (_) {
      return 'WebGL';
    }
  }

  // Mode ② Replay-Based Ultra-HQ Recording (FHD/2K 30-120fps, 4K 30fps on NVIDIA T4)
  captureReplayState() {
    const c = this.camera;
    const p = this.playerPos;
    const cp = this.house?.camper?.pose;
    const kp = this.house?.kei?.pose;
    const ap = this.house?.armorCamper?.pose;
    return {
      t: Number((this._lastElapsedSec || 0).toFixed(4)),
      cx: Number(c.position.x.toFixed(4)),
      cy: Number(c.position.y.toFixed(4)),
      cz: Number(c.position.z.toFixed(4)),
      qx: Number(c.quaternion.x.toFixed(5)),
      qy: Number(c.quaternion.y.toFixed(5)),
      qz: Number(c.quaternion.z.toFixed(5)),
      qw: Number(c.quaternion.w.toFixed(5)),
      fov: Number(c.fov.toFixed(2)),
      px: Number(p.x.toFixed(3)),
      py: Number((this.floorY || 0).toFixed(3)),
      pz: Number(p.z.toFixed(3)),
      yaw: Number((this.yaw || 0).toFixed(4)),
      pitch: Number((this.pitch || 0).toFixed(4)),
      cm: cp ? [Number(cp.cx.toFixed(3)), Number(cp.y.toFixed(3)), Number(cp.cz.toFixed(3)), Number(cp.yaw.toFixed(4))] : null,
      ki: kp ? [Number(kp.cx.toFixed(3)), Number(kp.y.toFixed(3)), Number(kp.cz.toFixed(3)), Number(kp.yaw.toFixed(4))] : null,
      ar: ap ? [Number(ap.cx.toFixed(3)), Number(ap.y.toFixed(3)), Number(ap.cz.toFixed(3)), Number(ap.yaw.toFixed(4))] : null,
    };
  }

  applyReplayState(st, width = 0, height = 0) {
    if (!st || !this.camera || !this.renderer) return false;
    if (width > 0 && height > 0) {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      if (this.postfx?.resize) this.postfx.resize(width, height);
    }
    this.camera.position.set(st.cx, st.cy, st.cz);
    this.camera.quaternion.set(st.qx, st.qy, st.qz, st.qw);
    if (Number.isFinite(st.fov) && Math.abs(this.camera.fov - st.fov) > 0.05) {
      this.camera.fov = st.fov;
    }
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    if (st.cm && this.house?.camper?.pose) {
      this.house.camper.pose.cx = st.cm[0];
      this.house.camper.pose.y = st.cm[1];
      this.house.camper.pose.cz = st.cm[2];
      this.house.camper.pose.yaw = st.cm[3];
    }
    if (st.ki && this.house?.kei?.pose) {
      this.house.kei.pose.cx = st.ki[0];
      this.house.kei.pose.y = st.ki[1];
      this.house.kei.pose.cz = st.ki[2];
      this.house.kei.pose.yaw = st.ki[3];
    }
    if (st.ar && this.house?.armorCamper?.pose) {
      this.house.armorCamper.pose.cx = st.ar[0];
      this.house.armorCamper.pose.y = st.ar[1];
      this.house.armorCamper.pose.cz = st.ar[2];
      this.house.armorCamper.pose.yaw = st.ar[3];
    }
    if (this.postfx?.render) {
      this.postfx.render(this.scene, this.camera, st.t || 0, 1.05);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    return true;
  }

  // POCO F7 60-70% Edge Hybrid Telemetry (~300B JSON -> drives local 3D audio, 120Hz radar, GPU post-FX, haptics & vault!)
  getCloudEdgeTelemetry() {
    const px = Number(this.playerPos?.x || 0);
    const py = Number(this.floorY || 0);
    const pz = Number(this.playerPos?.z || 0);
    const stormObj = this.terreno?.storm || null;
    const stormInt = stormObj ? Number(stormObj.getIntensity?.() || 0) : 0;
    const thunderFlash = stormObj && Number.isFinite(stormObj.lightningFlash) ? Number(stormObj.lightningFlash) : 0;
    const nightFactor = Number(this._npcWorldCtx?.nightFactor || 0);
    const hPod = this.house?.hyperPod || null;
    const inPod = Boolean(this.ridingHyperPod || this.currentFloor === -60);
    const podSpeedKmh = (inPod && hPod) ? Number(hPod.speedKmh || 0) : 0;

    let vehObj = null;
    if (this.drivingVehicle === 'camper') vehObj = this.house?.camper;
    else if (this.drivingVehicle === 'kei') vehObj = this.house?.kei;
    else if (this.drivingVehicle === 'armor') vehObj = this.house?.armorCamper;
    const vehSpeedKmh = vehObj?.pose ? Math.abs(Number(vehObj.pose.speed || 0)) * 3.6 : 0;
    const vehLatG = vehObj?.pose ? Number(vehObj.pose.latG || 0) : 0;
    const vehLonG = vehObj?.pose ? Number(vehObj.pose.lonG || 0) : 0;

    const nf = this.nullFire;
    const nfActive = Boolean(nf && typeof nf.isActive === 'function' && nf.isActive());
    const nfPos = (nfActive && nf?.pos) ? nf.pos : null;
    const nfDist = nfPos ? Math.hypot(nfPos.x - px, nfPos.z - pz) : 9999;

    const pSum = this.partnerApex ? this.partnerApex.getSummary() : null;
    const pState = this.partnerApex?.state || null;
    const pFiring = Boolean(pState && pState.bolt && pState.bolt.active);

    // Compact nearest 24 citizens relative to player for POCO's 120Hz native radar!
    const radarCitizens = [];
    const cloudDots = this.colabOvermind?.getMapDots ? this.colabOvermind.getMapDots() : null;
    if (cloudDots && cloudDots.length >= 2) {
      const n = Math.min(24, Math.floor(cloudDots.length / 2));
      for (let i = 0; i < n; i++) {
        const dx = cloudDots[i * 2] - px;
        const dz = cloudDots[i * 2 + 1] - pz;
        if (Math.hypot(dx, dz) <= 220) {
          radarCitizens.push([Math.round(dx * 10) / 10, Math.round(dz * 10) / 10, i < 16 ? 4 : 0]);
        }
      }
    }

    return {
      player: {
        x: Math.round(px * 10) / 10,
        y: Math.round(py * 10) / 10,
        z: Math.round(pz * 10) / 10,
        yaw: Number((this.yaw || 0).toFixed(3)),
        pitch: Number((this.pitch || 0).toFixed(3)),
        floor: this.currentFloor || 1,
        inPod,
        podSpeedKmh: Math.round(podSpeedKmh),
      },
      env: {
        stormInt: Number(stormInt.toFixed(2)),
        nightFactor: Number(nightFactor.toFixed(2)),
        thunderFlash: Number(thunderFlash.toFixed(2)),
      },
      vehicle: {
        key: this.drivingVehicle || '',
        speedKmh: Math.round(vehSpeedKmh),
        latG: Number(vehLatG.toFixed(2)),
        lonG: Number(vehLonG.toFixed(2)),
      },
      partner: pSum ? {
        ...pSum,
        firing: pFiring,
      } : null,
      nullFire: {
        active: nfActive,
        x: nfPos ? Math.round(nfPos.x * 10) / 10 : 0,
        y: nfPos ? Math.round(nfPos.y * 10) / 10 : 0,
        z: nfPos ? Math.round(nfPos.z * 10) / 10 : 0,
        dist: Math.round(nfDist),
      },
      radarCitizens,
    };
  }

  // Restore POCO F7 IndexedDB Persistent Memory Vault into Partner + CPU #5 (14B/32B) + CPU #1!
  restoreMemoryVault(vaultPayload) {
    if (!vaultPayload || typeof vaultPayload !== 'object') return false;
    if (this.partnerApex?.state && Number.isFinite(vaultPayload.partnerTrust)) {
      this.partnerApex.state.trust = Math.max(0, Math.min(100, Number(vaultPayload.partnerTrust)));
    }
    if (vaultPayload.partnerCommandMode && this.partnerApex?.setCommandMode) {
      this.partnerApex.setCommandMode(vaultPayload.partnerCommandMode);
    }
    const mems = Array.isArray(vaultPayload.episodicMemories) ? vaultPayload.episodicMemories : [];
    let pushed = 0;
    if (mems.length > 0) {
      if (this.colabLlmBrain?.restoreMemories && this.colabLlmBrain.restoreMemories(mems)) pushed++;
      if (this.remoteAiBridge?.restorePartnerMemories && this.remoteAiBridge.restorePartnerMemories(mems)) pushed++;
    }
    this._notifyStatus(`💾 POCO記憶Vault復元完了（エピソード${mems.length}件・クラウド同期${pushed}台）`, 'ok');
    return { restoredMemories: mems.length, cloudNodesSynced: pushed };
  }

  // AETHER-BUDDY MoE 20M/100M/200M/2.0B Partner ("アイラ・OMEGA") APIs
  async loadPartnerApexWeights(arrayBuffer) {
    if (!this.partnerApex) return null;
    const meta = await this.partnerApex.loadWeightsFromArrayBuffer(arrayBuffer);
    if (meta && meta.loaded) {
      const mTotal = meta.totalParams >= 5e8 ? `${(meta.totalParams / 1e9).toFixed(2)}B` : `${((meta.totalParams || 0) / 1e6).toFixed(1)}M`;
      const mAct = ((meta.activeParams || 0) / 1e6).toFixed(1);
      this._notifyStatus(`✨ 唯一の相棒「アイラ」${meta.tier || 'MoE'} (${mTotal}総 / ${mAct}M活性) をロード完了！`, 'ok');
    }
    return meta;
  }

  resetPartnerApexWeights() {
    if (!this.partnerApex) return null;
    const meta = this.partnerApex.resetWeights();
    this._notifyStatus('相棒AI「アイラ」を内蔵軽量モデルに戻しました', 'info');
    return meta;
  }

  getPartnerApexMeta() {
    return this.partnerApex ? this.partnerApex.getMeta() : null;
  }

  getPartnerApexSummary() {
    return this.partnerApex ? this.partnerApex.getSummary() : null;
  }

  setPartnerCommandMode(mode) {
    if (!this.partnerApex) return null;
    const m = this.partnerApex.setCommandMode(mode);
    if (this.remoteAiBridge?.sendPartnerCommand) this.remoteAiBridge.sendPartnerCommand(m);
    const sum = this.partnerApex.getSummary();
    if (sum?.speechJp) this._notifyStatus(`アイラ: 「${sum.speechJp}」`, 'ok');
    return m;
  }

  _syncPocoZeroAiState() {
    const z = Boolean(this.pocoZeroAiMode);
    if (this.npcSystem && Array.isArray(this.npcSystem.npcs)) {
      for (const npc of this.npcSystem.npcs) {
        if (npc?.rig?.root) npc.rig.root.visible = !z && !this.devLiteMode;
      }
    }
    if (this.crowd300?.root) this.crowd300.root.visible = !z && !this.devLiteMode;
    if (this.wildlife2500?.root) this.wildlife2500.root.visible = !z && !this.devLiteMode;
    if (this.partnerApex?.setCloudZeroAiMode) this.partnerApex.setCloudZeroAiMode(z);
    const np = this.terreno?.autopilot?.neuralPolicy;
    if (np) {
      np._cloudBypass = z;
      np._getCloudDriveDirective = () => (this.colabVehicles?.getDriveDirective ? this.colabVehicles.getDriveDirective() : null);
    }
    if (z && this.nullFire?.isActive && this.nullFire.isActive() && !this.colabVehicles?.getStatus?.()?.connected) {
      this.nullFire.dismiss(false);
    }
  }

  isPocoZeroAiMode() {
    return Boolean(this.pocoZeroAiMode);
  }

  setPocoZeroAiMode(enabled, persist = true) {
    this.pocoZeroAiMode = Boolean(enabled);
    if (persist) {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem('terreno_poco_zero_ai_mode_v1', this.pocoZeroAiMode ? '1' : '0');
      } catch (_) {}
    }
    this._syncPocoZeroAiState();
    this._notifyStatus(
      this.pocoZeroAiMode
        ? '⚡ POCO完全ゼロAIモード ON（NPC・動物・乗物・大型LLMをすべて5台Colabへ完全オフロード）'
        : '📱 ローカルAIモード ON（端末単体でNPC・動物・乗物AIを実行）',
      'ok',
    );
    if (this.callbacks.onPocoZeroAiChange) this.callbacks.onPocoZeroAiChange(this.pocoZeroAiMode);
    return this.pocoZeroAiMode;
  }

  // CPU #1 Cloud Partner (Colab Pro High-RAM CPU #1: 24B MoE + Qwen2.5-7B/14B Japanese LLM!) & moto g52j LAN
  getRemoteAiBridgeStatus() {
    return this.remoteAiBridge ? this.remoteAiBridge.getStatus() : { connected: false };
  }

  async connectPartnerColabCpu(wsUrl) {
    if (!this.remoteAiBridge) throw new Error('Partner Bridge unavailable');
    const ok = await this.remoteAiBridge.connectWebSocket(wsUrl);
    this._notifyStatus('☁️ Colab CPU #1（相棒アイラ・GOD 24B MoE＋本物日本語LLM）接続完了！', 'ok');
    return ok;
  }

  disconnectPartnerColabCpu() {
    if (!this.remoteAiBridge) return;
    this.remoteAiBridge.disconnect();
    this._notifyStatus('Colab CPU #1（相棒GOD）を切断しました', 'info');
  }

  applyNaturalNpcDirective(dir) {
    if (!dir) return null;
    const action = String(dir.action || 'CHAT_ONLY').toUpperCase();
    const worldCtx = {
      playerX: this.playerPos.x,
      playerY: this.floorY,
      playerZ: this.playerPos.z,
      playerYaw: this.yaw,
    };

    // 1. Sole Partner「アイラ・GOD」: local physics/state + CPU #1 remote C-kernel directive!
    if (this.partnerApex?.applyNaturalDirective) {
      this.partnerApex.applyNaturalDirective(dir, worldCtx);
    } else if (this.partnerApex?.receiveLlmDirective) {
      this.partnerApex.receiveLlmDirective(dir);
    }
    if (action !== 'CHAT_ONLY' && this.remoteAiBridge?.sendPartnerDirective) {
      this.remoteAiBridge.sendPartnerDirective(dir);
    } else if (dir.commandMode && this.remoteAiBridge?.sendPartnerCommand) {
      this.remoteAiBridge.sendPartnerCommand(dir.commandMode);
    }

    // 2. Smart Citizen Squad: CPU #2 remote C+OpenMP Overmind engine!
    const affectCitizens = action !== 'CHAT_ONLY' && (dir.rallyCitizens || dir.targetScope === 'ALL_SMART' || dir.targetScope === 'PARTNER_AND_NEARBY');
    if (affectCitizens && this.colabOvermind?.sendCitizenDirective) {
      this.colabOvermind.sendCitizenDirective({
        action,
        targetScope: dir.targetScope || 'PARTNER_AND_NEARBY',
        targetX: Number.isFinite(dir.targetX) ? dir.targetX : this.playerPos.x,
        targetZ: Number.isFinite(dir.targetZ) ? dir.targetZ : this.playerPos.z,
        rallyCitizens: Boolean(dir.rallyCitizens),
        squadSize: dir.targetScope === 'ALL_SMART' ? 32 : 8,
      });
    }

    // 3. Local crowd300 vehicle boarding / exiting & companion rally when running locally
    if (!this.pocoZeroAiMode && this.crowd300) {
      if (action === 'BOARD_VEHICLE') this.inviteNpcsToVehicle(false);
      else if (action === 'EXIT_VEHICLE') this.ejectNpcPassengers();
      else if ((action === 'COME_HERE' || action === 'FOLLOW_ME') && dir.rallyCitizens) {
        this.crowd300.toggleCompanionNearest?.(this.playerPos.x, this.playerPos.z, this._lastElapsedSec || 0);
      }
    }

    if (dir.speechJp) {
      this._notifyStatus(`🗣️ アイラ: 「${String(dir.speechJp).slice(0, 100)}」`, 'ok');
    }
    return dir;
  }

  sendPartnerChat(textJp) {
    const clean = String(textJp || '').trim();
    if (!clean) return false;
    const sum = this.partnerApex?.getSummary ? this.partnerApex.getSummary() : null;
    const nf = this.nullFire;
    const nfActive = Boolean(nf && typeof nf.isActive === 'function' && nf.isActive());
    const nfPos = (nfActive && nf?.pos) ? nf.pos : null;
    const worldSummary = {
      playerX: Number(this.playerPos.x.toFixed(2)),
      playerY: Number(this.floorY.toFixed(2)),
      playerZ: Number(this.playerPos.z.toFixed(2)),
      playerYaw: Number((this.yaw || 0).toFixed(3)),
      stormInt: Number((this.terreno?.storm ? this.terreno.storm.getIntensity() : 0).toFixed(2)),
      nightFactor: Number((this._npcWorldCtx?.nightFactor || 0).toFixed(2)),
      nullFireActive: nfActive,
      nullFireX: nfPos ? Number(nfPos.x.toFixed(1)) : null,
      nullFireZ: nfPos ? Number(nfPos.z.toFixed(1)) : null,
      drivingVehicle: this.drivingVehicle || '',
      commandMode: sum?.commandMode || 'FOLLOW',
      activeCitizens: this.colabOvermind?.getStatus?.()?.activeCitizens || 0,
    };

    // Priority 1: Dedicated CPU #5 Large Japanese LLM (Qwen2.5-14B / 32B, 51 GB High-RAM)
    const sentCpu5 = Boolean(this.colabLlmBrain?.sendPlayerCommand && this.colabLlmBrain.sendPlayerCommand(clean, worldSummary));
    if (sentCpu5) {
      // Immediately execute physical movement hint if command is unambiguous so NPCs respond in 0ms while 14B/32B crafts nuanced Japanese speech!
      const instantDir = parseJapaneseNpcDirective(clean, worldSummary);
      if (instantDir && instantDir.action !== 'CHAT_ONLY') {
        this.applyNaturalNpcDirective({ ...instantDir, speechJp: null });
      }
      this._notifyStatus(`🧠 CPU #5 大型LLM思考中: 「${clean}」`, 'info');
      return true;
    }

    // Priority 2: CPU #1 Partner LLM + instant physical directive dispatch to Partner & Smart Citizens!
    const parsedDir = parseJapaneseNpcDirective(clean, worldSummary);
    const sentCpu1 = Boolean(this.remoteAiBridge?.sendPartnerChat && this.remoteAiBridge.sendPartnerChat(clean, worldSummary));
    if (sentCpu1) {
      if (parsedDir && parsedDir.action !== 'CHAT_ONLY') {
        this.applyNaturalNpcDirective({ ...parsedDir, speechJp: null });
      }
      this._notifyStatus(`💬 送信: 「${clean}」→ CPU #1 LLM思考中...`, 'info');
      return true;
    }

    // Priority 3: Built-in Zero-Latency Japanese Autonomous NPC Directive Engine (works immediately offline too!)
    this.applyNaturalNpcDirective(parsedDir);
    return parsedDir.action !== 'CHAT_ONLY';
  }

  async createRemoteAiOfferCode() {
    if (!this.remoteAiBridge) throw new Error('Remote AI Bridge unavailable');
    return this.remoteAiBridge.createWebRtcOfferCode();
  }

  async applyRemoteAiAnswerCode(code) {
    if (!this.remoteAiBridge) throw new Error('Remote AI Bridge unavailable');
    const ok = await this.remoteAiBridge.applyWebRtcAnswerCode(code);
    this._notifyStatus('📱 Motorola moto g52j 5G (OMEGA相棒ノード) へ接続しました！', 'ok');
    return ok;
  }

  disconnectRemoteAiBridge() {
    if (!this.remoteAiBridge) return;
    this.remoteAiBridge.disconnect();
    this._notifyStatus('相棒外部ノードを切断しました', 'info');
  }

  // Optional LAN Phone Node (OPPO Reno5 A — +300 Extra Elite Citizens LEGION-300!)
  getRenoLegionStatus() {
    return this.renoLegion ? this.renoLegion.getStatus() : { connected: false, activeCitizens: 0 };
  }

  async createRenoOfferCode() {
    if (!this.renoLegion) throw new Error('Reno Legion Bridge unavailable');
    return this.renoLegion.createWebRtcOfferCode();
  }

  async applyRenoAnswerCode(code) {
    if (!this.renoLegion) throw new Error('Reno Legion Bridge unavailable');
    const ok = await this.renoLegion.applyWebRtcAnswerCode(code);
    this._notifyStatus('⚡ OPPO Reno5 A (+300人エリート群衆ノード) へ接続しました！', 'ok');
    return ok;
  }

  disconnectRenoLegion() {
    if (!this.renoLegion) return;
    this.renoLegion.disconnect();
    this._notifyStatus('OPPO Reno5 A ノードを切断しました', 'info');
  }

  // CPU #2 Cloud Offload (Colab Pro High-RAM CPU #2 — 1,500 Human Civilization + 24B-30B Overmind!)
  getColabOvermindStatus() {
    return this.colabOvermind ? this.colabOvermind.getStatus() : { connected: false, activeCitizens: 0 };
  }

  async connectColabOvermind(wsUrl) {
    if (!this.colabOvermind) throw new Error('Colab Overmind system unavailable');
    const ok = await this.colabOvermind.connect(wsUrl);
    this._notifyStatus('☁️ Colab CPU #2（1,500人人間文明＆24B世界監督）接続完了！', 'ok');
    return ok;
  }

  disconnectColabOvermind() {
    if (!this.colabOvermind) return;
    this.colabOvermind.disconnect();
    this._notifyStatus('Colab CPU #2（人間文明）を切断しました', 'info');
  }

  // CPU #3 Cloud Offload (Colab Pro High-RAM CPU #3 — 4,500-6,000 Wild Animals Biosphere + 24B Eco-Apex!)
  getColabWildlifeStatus() {
    return this.colabWildlife ? this.colabWildlife.getStatus() : { connected: false, activeAnimals: 0 };
  }

  async connectColabWildlife(wsUrl) {
    if (!this.colabWildlife) throw new Error('Colab Wildlife system unavailable');
    const ok = await this.colabWildlife.connect(wsUrl);
    this._notifyStatus('☁️ Colab CPU #3（野生動物5,000〜6,000体 生態系AI）接続完了！', 'ok');
    return ok;
  }

  disconnectColabWildlife() {
    if (!this.colabWildlife) return;
    this.colabWildlife.disconnect();
    this._notifyStatus('Colab CPU #3（野生動物生態系）を切断しました', 'info');
  }

  // CPU #4 Cloud Offload (Colab Pro High-RAM CPU #4 — 128 Vehicles + 48 Armed Airships + Autopilot/Null-Fire 24B!)
  getColabVehiclesStatus() {
    return this.colabVehicles ? this.colabVehicles.getStatus() : { connected: false, activeVehicles: 0, activeAirships: 0 };
  }

  async connectColabVehicles(wsUrl) {
    if (!this.colabVehicles) throw new Error('Colab Vehicles system unavailable');
    const ok = await this.colabVehicles.connect(wsUrl);
    this._notifyStatus('☁️ Colab CPU #4（128乗物・48武装飛行船・オートパイロット＆NULL FIRE脳）接続完了！', 'ok');
    return ok;
  }

  disconnectColabVehicles() {
    if (!this.colabVehicles) return;
    this.colabVehicles.disconnect();
    this._notifyStatus('Colab CPU #4（乗り物・飛行船AI）を切断しました', 'info');
  }

  // CPU #5 Cloud Offload (Colab Pro High-RAM CPU #5 — Dedicated 51 GB Qwen2.5-14B / 32B Japanese Natural-Language NPC Commander!)
  getColabLlmBrainStatus() {
    return this.colabLlmBrain ? this.colabLlmBrain.getStatus() : { connected: false, totalReplies: 0 };
  }

  async connectColabLlmBrain(wsUrl) {
    if (!this.colabLlmBrain) throw new Error('Colab CPU #5 LLM Brain unavailable');
    const ok = await this.colabLlmBrain.connect(wsUrl);
    this._notifyStatus('🧠 Colab CPU #5（専用51GB 大型日本語LLM司令塔 Qwen2.5-14B/32B）接続完了！', 'ok');
    return ok;
  }

  disconnectColabLlmBrain() {
    if (!this.colabLlmBrain) return;
    this.colabLlmBrain.disconnect();
    this._notifyStatus('Colab CPU #5（大型日本語LLM司令塔）を切断しました', 'info');
  }

  async connectAll4ColabNodes({ cpu1, cpu2, cpu3, cpu4, cpu5 } = {}) {
    const tasks = [];
    if (cpu1 && String(cpu1).trim()) tasks.push(this.connectPartnerColabCpu(cpu1).catch((e) => ({ err: `CPU#1: ${e.message}` })));
    if (cpu2 && String(cpu2).trim()) tasks.push(this.connectColabOvermind(cpu2).catch((e) => ({ err: `CPU#2: ${e.message}` })));
    if (cpu3 && String(cpu3).trim()) tasks.push(this.connectColabWildlife(cpu3).catch((e) => ({ err: `CPU#3: ${e.message}` })));
    if (cpu4 && String(cpu4).trim()) tasks.push(this.connectColabVehicles(cpu4).catch((e) => ({ err: `CPU#4: ${e.message}` })));
    if (cpu5 && String(cpu5).trim()) tasks.push(this.connectColabLlmBrain(cpu5).catch((e) => ({ err: `CPU#5: ${e.message}` })));
    const results = await Promise.all(tasks);
    const errs = results.filter((r) => r && r.err).map((r) => r.err);
    if (errs.length > 0) this._notifyStatus(`一部接続エラー: ${errs.join(' / ')}`, 'warn');
    else if (tasks.length > 0) this._notifyStatus(`⚡ Colab Pro High-RAM CPU クラスタ (${tasks.length}台) 一括接続完了！`, 'ok');
    return this.getCluster4Status();
  }

  disconnectAll4ColabNodes() {
    if (this.remoteAiBridge) this.remoteAiBridge.disconnect();
    if (this.colabOvermind) this.colabOvermind.disconnect();
    if (this.colabWildlife) this.colabWildlife.disconnect();
    if (this.colabVehicles) this.colabVehicles.disconnect();
    if (this.colabLlmBrain) this.colabLlmBrain.disconnect();
    this._notifyStatus('Colab Pro CPU クラスタをすべて切断しました', 'info');
  }

  getCluster4Status() {
    const c1 = this.getRemoteAiBridgeStatus();
    const c2 = this.getColabOvermindStatus();
    const c3 = this.getColabWildlifeStatus();
    const c4 = this.getColabVehiclesStatus();
    const c5 = this.getColabLlmBrainStatus();
    const onlineCount = (c1.connected ? 1 : 0) + (c2.connected ? 1 : 0) + (c3.connected ? 1 : 0) + (c4.connected ? 1 : 0) + (c5.connected ? 1 : 0);
    return { pocoZeroAiMode: Boolean(this.pocoZeroAiMode), onlineCount, cpu1: c1, cpu2: c2, cpu3: c3, cpu4: c4, cpu5: c5 };
  }

  joinNpcCommunity(commId) {
    if (!this.crowd300) return null;
    const res = this.crowd300.joinCommunity(commId, this._lastElapsedSec || 0);
    if (res) this._notifyStatus(res.messageJp, res.joined ? 'ok' : 'info');
    return res;
  }

  leaveNpcCommunity() {
    if (!this.crowd300) return null;
    const res = this.crowd300.leaveCommunity();
    if (res) this._notifyStatus(res.messageJp, 'info');
    return res;
  }

  foundNpcCommunity(missionType = 'EXPEDITION') {
    if (!this.crowd300) return null;
    const nf = this.nullFire;
    const nfAct = Boolean(nf && typeof nf.isActive === 'function' && nf.isActive() && nf.pos);
    let gx = this.playerPos.x + 850, gz = this.playerPos.z - 650, label = '秘境ルート';
    if (missionType === 'HUNT_NULL_FIRE' && nfAct) {
      gx = nf.pos.x; gz = nf.pos.z; label = 'NULL FIRE';
    } else if (missionType === 'ROAD_TRIP_CLUB') {
      const rec = this.crowd300.pickNextRecommendedDestination(null);
      gx = rec.x; gz = rec.z; label = rec.nameJp;
    } else {
      const rec = this.crowd300.pickNextRecommendedDestination(null);
      gx = rec.x; gz = rec.z; label = rec.nameJp;
    }
    const comm = this.crowd300.foundPlayerCommunity(missionType, this.playerPos.x, this.playerPos.z, gx, gz, label);
    if (comm) this._notifyStatus(`🚩 プレイヤー隊長として「${comm.nameJp}」(${comm.memberCount}体)を結成！`, 'ok');
    return comm;
  }

  treatNpcCommunitySquad() {
    if (!this.crowd300) return null;
    const res = this.crowd300.treatCommunitySquad(this.playerPos.x, this.playerPos.z, this._lastElapsedSec || 0);
    if (res) this._notifyStatus(res.messageJp, 'ok');
    else this._notifyStatus('先に参加するコミュニティを選んでください', 'info');
    return res;
  }

  navigateToCommunityGoal(commId) {
    if (!this.crowd300) return false;
    const comm = this.crowd300.communities.find((c) => c.id === commId);
    if (!comm) return false;
    const vk = this._resolveTargetGroundVehicleKey();
    if (typeof this.setAutopilotDestination === 'function') {
      this.setAutopilotDestination(vk, comm.goalX, comm.goalZ, comm.nameJp);
      this._notifyStatus(`🎯 ${comm.nameJp} の目標地点へナビ設定しました！`, 'ok');
      return true;
    }
    return false;
  }

  /**
   * Paranormal High-Speed Scenic Craft "null force" Physics & Guidance Engine:
   *  0. MANUAL_FLIGHT: Immediate free 3D steering & flight at ANY altitude (ground-skimming hover to +7,200 m ASL) up to 950 km/h!
   *  1. AUTO_ASCENT: Optional smooth vertical rise to 2,000 m AGL strictly capped at 100 km/h (27.78 m/s).
   *  2. HOVER_SELECT: Silent 2,000 m hover while selecting from Major Scenic Locations.
   *  3. HYPER_CRUISE: Supernatural rapid acceleration up to 950 km/h (263.89 m/s) with dynamic +4,000 m terrain clearance.
   *  4. SCENIC_ARRIVAL: Smooth vista framing through the ~200° curved panoramic window + optional 360° scenic orbit.
   *  5. DESCENDING_LAND: Automated safe dry-land touchdown (+ optional auto-disembark).
   */
  _stepNullForce(dt, elapsed) {
    const nf = this.house?.nullForce;
    if (!nf || !nf.pose || !Number.isFinite(dt) || dt <= 0) {
      return { moved: false, totalDYaw: 0 };
    }
    if (this._aerialColSoundCd > 0) this._aerialColSoundCd = Math.max(0, this._aerialColSoundCd - dt);

    const F = NULL_FORCE.flight;
    const H = NULL_FORCE.hull;
    const isAboard = this.drivingVehicle === 'null_force';
    const prevX = nf.pose.cx;
    const prevY = nf.pose.y;
    const prevZ = nf.pose.cz;
    const prevYaw = _wrapAnglePi(nf.pose.yaw || 0);
    nf.pose.yaw = prevYaw;

    const getSurfY = (wx, wz) => (this.terreno ? this.terreno.getHeightAt(wx, wz) : -0.35);
    const getWaterSafeSurfY = (wx, wz) => {
      let gy = getSurfY(wx, wz);
      const rv = evalMainRiver(wz);
      if (rv && Math.abs(wx - rv.x) < (rv.halfWidth || 14.0) * 1.15 && gy < rv.waterY) {
        gy = rv.waterY;
      }
      const basins = this.terreno?.geomorph?.geologyState?.emergentWaterBasins;
      if (basins && basins.length > 0) {
        for (let i = 0; i < basins.length; i++) {
          const b = basins[i];
          if (b && Math.abs(wx - b.cx) < b.spanX * 0.55 && Math.abs(wz - b.cz) < b.spanZ * 0.55 && gy < b.waterY) {
            gy = b.waterY;
          }
        }
      }
      return gy;
    };
    const surfY = getSurfY(nf.pose.cx, nf.pose.cz);
    const maxLocalY = F.maxAltitudeASL - TERRENO_WORLD.baseElevationASL;

    let desiredPitch = 0;
    let desiredRoll = 0;
    nf.phaseTimer = (nf.phaseTimer || 0) + dt;

    // Gather full manual steering, throttle, and altitude controls whenever aboard!
    let fwdIn = 0;
    let steerIn = 0;
    let altIn = 0;
    if (isAboard && !this.mapOpen && !this.playerDead) {
      if (this.keys.has('w') || this.keys.has('arrowup')) fwdIn += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) fwdIn -= 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) steerIn += 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) steerIn -= 1;
      if (this.keys.has(' ') || this.keys.has('r') || this.keys.has('q')) altIn += 1;
      if (this.keys.has('shift') || this.keys.has('f')) altIn -= 1;
      if (Math.abs(this.virtualMove.z) > 0.06) fwdIn -= this.virtualMove.z;
      if (Math.abs(this.virtualMove.x) > 0.06) steerIn -= this.virtualMove.x;
      altIn += this.nfClimbInput || 0;
      fwdIn = Math.max(-1, Math.min(1, fwdIn));
      steerIn = Math.max(-1, Math.min(1, steerIn));
      altIn = Math.max(-1, Math.min(1, altIn));
    }
    nf.steerInput = steerIn;
    nf.throttleInput = fwdIn;

    // Instant seamless manual control takeover from ANY automated phase!
    const hasManualControl = Math.abs(fwdIn) > 0.16 || Math.abs(steerIn) > 0.18 || Math.abs(altIn) > 0.16;
    const canTakeover = nf.phase === 'PARKED'
      || nf.phase === 'HOVER_SELECT'
      || nf.phase === 'SCENIC_ARRIVAL'
      || ((nf.phase === 'AUTO_ASCENT' || nf.phase === 'BOARDING_SEAL' || nf.phase === 'HYPER_CRUISE' || nf.phase === 'DESCENDING_LAND') && nf.phaseTimer > 0.35);
    if (isAboard && !this.mapOpen && nf.phase !== 'MANUAL_FLIGHT' && hasManualControl && canTakeover) {
      nf.phase = 'MANUAL_FLIGHT';
      nf.phaseTimer = 0;
      nf.selectedDest = null;
      nf.queuedDest = null;
      nf.orbitEnabled = false;
      nf.autoDisembarkOnLand = false;
      nf.landTarget = null;
      if (this.callbacks.onNullForceOverlayClose) this.callbacks.onNullForceOverlayClose();
      this._notifyDriveHUD();
    }

    if (nf.phase === 'PARKED') {
      const restY = surfY + H.hoverRestClearance;
      nf.pose.y += (restY - nf.pose.y) * Math.min(1, dt * 6.0);
      nf.velX = 0;
      nf.velY = 0;
      nf.velZ = 0;
      nf.yawRate = 0;
      nf.horizSpeedMs = 0;
    } else if (nf.phase === 'MANUAL_FLIGHT') {
      // Free 3D Anti-Gravity Steering & Flight at ANY altitude (ground-skimming hover to +7,200m ASL!) up to 950.0 km/h!
      const speedFrac = Math.min(1.0, (nf.horizSpeedMs || 0) / F.maxManualSpeedMs);
      const maxYawRate = F.manualSteerYawLowRadS + (F.manualSteerYawHighRadS - F.manualSteerYawLowRadS) * Math.pow(speedFrac, 0.75);
      const targetYawRate = steerIn * maxYawRate;
      nf.yawRate = (nf.yawRate || 0) + (targetYawRate - (nf.yawRate || 0)) * Math.min(1, dt * 8.5);
      nf.pose.yaw = _wrapAnglePi(nf.pose.yaw + nf.yawRate * dt);

      const fx = -Math.sin(nf.pose.yaw);
      const fz = -Math.cos(nf.pose.yaw);
      const rx = Math.cos(nf.pose.yaw);
      const rz = -Math.sin(nf.pose.yaw);

      let fwdSpd = (nf.velX || 0) * fx + (nf.velZ || 0) * fz;
      let latSpd = (nf.velX || 0) * rx + (nf.velZ || 0) * rz;

      // Crisp anti-gravity lateral slip vectoring (smoothly carves along nose heading!)
      latSpd *= Math.exp(-5.8 * dt);
      if (Math.abs(latSpd) < 0.02) latSpd = 0;

      if (fwdIn > 0.04) {
        const targetFwd = fwdIn * F.maxManualSpeedMs;
        // Progressive surge: gentle controllable acceleration at low speed, exhilarating ramp up to exact 950.0 km/h!
        const surgeT = Math.min(1.0, Math.max(0, fwdSpd) / 48.0);
        const effAccel = F.manualLowAccelMs2 + (F.manualHighAccelMs2 - F.manualLowAccelMs2) * surgeT;
        if (fwdSpd < targetFwd) {
          fwdSpd = Math.min(targetFwd, fwdSpd + effAccel * (0.35 + 0.65 * fwdIn) * dt);
        } else {
          fwdSpd += (targetFwd - fwdSpd) * Math.min(1, dt * 2.4);
        }
      } else if (fwdIn < -0.04) {
        if (fwdSpd > 1.2) {
          // Strong smooth inertial airbrake from up to 950 km/h
          fwdSpd = Math.max(0, fwdSpd - F.manualBrakeDecelMs2 * Math.abs(fwdIn) * dt);
        } else {
          const targetRev = fwdIn * F.maxManualReverseMs;
          const revAccel = 22.0;
          if (fwdSpd > targetRev) {
            fwdSpd = Math.max(targetRev, fwdSpd - revAccel * Math.abs(fwdIn) * dt);
          } else {
            fwdSpd += (targetRev - fwdSpd) * Math.min(1, dt * 3.0);
          }
        }
      } else {
        // Serene zero-G coast & settle to clean hover
        const dampRate = Math.abs(fwdSpd) < 12.0 ? 3.2 : 1.45;
        fwdSpd *= Math.exp(-dampRate * dt);
        if (Math.abs(fwdSpd) < 0.06) fwdSpd = 0;
      }

      // Hard physical cap at exact 950.0 km/h forward / 160.0 km/h reverse!
      fwdSpd = Math.max(-F.maxManualReverseMs, Math.min(F.maxManualSpeedMs, fwdSpd));
      nf.velX = fx * fwdSpd + rx * latSpd;
      nf.velZ = fz * fwdSpd + rz * latSpd;
      const planarSpd = Math.hypot(nf.velX, nf.velZ);
      if (planarSpd > F.maxManualSpeedMs) {
        const capScale = F.maxManualSpeedMs / planarSpd;
        nf.velX *= capScale;
        nf.velZ *= capScale;
      }
      nf.horizSpeedMs = Math.hypot(nf.velX, nf.velZ);

      let nextX = Math.max(TERRENO_WORLD.playMinX + 45, Math.min(TERRENO_WORLD.playMaxX - 45, nf.pose.cx + nf.velX * dt));
      let nextZ = Math.max(TERRENO_WORLD.playMinZ + 45, Math.min(TERRENO_WORLD.playMaxZ - 45, nf.pose.cz + nf.velZ * dt));

      // Low-altitude compound building sliding safety (NARROW-50 main tower & garage)
      if (nf.pose.y < 20.5) {
        const pushOutBox = (minX, maxX, minZ, maxZ, roofY) => {
          if (nf.pose.y >= roofY) return;
          const pad = H.rx + 0.35;
          if (nextX > minX - pad && nextX < maxX + pad && nextZ > minZ - pad && nextZ < maxZ + pad) {
            const dL = Math.abs(nextX - (minX - pad));
            const dR = Math.abs((maxX + pad) - nextX);
            const dN = Math.abs(nextZ - (minZ - pad));
            const dS = Math.abs((maxZ + pad) - nextZ);
            const m = Math.min(dL, dR, dN, dS);
            if (m === dL) { nextX = minX - pad; nf.velX = Math.min(0, nf.velX); }
            else if (m === dR) { nextX = maxX + pad; nf.velX = Math.max(0, nf.velX); }
            else if (m === dN) { nextZ = minZ - pad; nf.velZ = Math.min(0, nf.velZ); }
            else { nextZ = maxZ + pad; nf.velZ = Math.max(0, nf.velZ); }
          }
        };
        pushOutBox(-0.2, 3.8, -0.2, 12.8, 19.6);
        pushOutBox(10.8, 23.2, -3.2, 12.2, 7.2);
      }

      nf.pose.cx = nextX;
      nf.pose.cz = nextZ;

      // Vertical manual control + intelligent ground-skimming / terrain-surfing hover cushion!
      const targetVy = altIn > 0.04
        ? altIn * F.manualClimbSpeedMs
        : (altIn < -0.04 ? altIn * F.manualDescendSpeedMs : 0);
      nf.velY += (targetVy - nf.velY) * Math.min(1, dt * 5.2);
      if (Math.abs(altIn) <= 0.04 && Math.abs(nf.velY) < 0.06) nf.velY = 0;
      nf.pose.y += nf.velY * dt;

      const safeSurfNow = getWaterSafeSurfY(nf.pose.cx, nf.pose.cz);
      const speedCushion = Math.min(2.2, (nf.horizSpeedMs / F.maxManualSpeedMs) * 2.2);
      let minHoverY = safeSurfNow + H.hoverRestClearance + speedCushion;

      // Predictive terrain-surfing cushion when flying fast near slopes/cliffs (keeps you off rocks without forcing high climb!)
      if (nf.horizSpeedMs > 12.0 && (nf.pose.y - safeSurfNow) < 48.0) {
        const vxU = nf.velX / nf.horizSpeedMs;
        const vzU = nf.velZ / nf.horizSpeedMs;
        const speedSecScale = Math.max(0.25, Math.min(1.0, nf.horizSpeedMs / 180.0));
        const probeDists = [16 * speedSecScale, 48 * speedSecScale, 105 * speedSecScale];
        for (let i = 0; i < probeDists.length; i++) {
          const pd = probeDists[i];
          const sy = getWaterSafeSurfY(nf.pose.cx + vxU * pd, nf.pose.cz + vzU * pd);
          const reqY = sy + H.hoverRestClearance + speedCushion + (i === 0 ? 1.0 : 0.0);
          if (reqY > minHoverY) minHoverY = reqY;
        }
      }

      if (nf.pose.y < minHoverY) {
        const hardFloor = safeSurfNow + H.hoverRestClearance;
        if (nf.pose.y < hardFloor) {
          nf.pose.y = hardFloor;
          if (nf.velY < 0) nf.velY = 0;
        } else {
          nf.pose.y += (minHoverY - nf.pose.y) * Math.min(1, dt * 7.5);
          if (nf.velY < 0) nf.velY *= Math.exp(-8.0 * dt);
        }
      }
      if (nf.pose.y > maxLocalY) {
        nf.pose.y = maxLocalY;
        if (nf.velY > 0) nf.velY = 0;
      }

      const newSpeedFrac = nf.horizSpeedMs / F.maxManualSpeedMs;
      desiredRoll = Math.max(-0.34, Math.min(0.34, nf.yawRate * (0.14 + 0.24 * newSpeedFrac)));
      desiredPitch = Math.max(-0.11, Math.min(0.09, -fwdIn * (0.045 + 0.045 * newSpeedFrac) + nf.velY * 0.0022));
    } else if (nf.phase === 'BOARDING_SEAL') {
      const restY = surfY + H.hoverRestClearance + 0.18 * Math.min(1, nf.phaseTimer / Math.max(0.1, F.boardingSealSec));
      nf.pose.y += (restY - nf.pose.y) * Math.min(1, dt * 5.0);
      nf.velX = 0;
      nf.velY = 0;
      nf.velZ = 0;
      nf.yawRate = 0;
      nf.horizSpeedMs = 0;
      if (nf.phaseTimer >= F.boardingSealSec) {
        nf.phase = 'AUTO_ASCENT';
        nf.phaseTimer = 0;
        nf.launchGroundY = surfY;
        nf.targetAscentY = Math.min(maxLocalY, surfY + F.autoAscentTargetAGL);
        this._notifyDriveHUD();
      }
    } else if (nf.phase === 'AUTO_ASCENT') {
      // Automatic silent vertical climb to 2,000 m AGL at strictly <= 100 km/h (27.7778 m/s)!
      nf.targetAscentY = Math.min(maxLocalY, Math.max(nf.targetAscentY, surfY + F.autoAscentTargetAGL));
      const remY = nf.targetAscentY - nf.pose.y;
      const vBrake = Math.sqrt(2.0 * F.ascentBrakeDecelMs2 * Math.max(0, remY));
      const targetVy = Math.min(F.maxAscentSpeedMs, vBrake);
      const maxDeltaUp = F.ascentAccelMs2 * dt;
      const maxDeltaDown = F.ascentBrakeDecelMs2 * 1.35 * dt;
      const diffVy = targetVy - nf.velY;
      nf.velY += Math.max(-maxDeltaDown, Math.min(maxDeltaUp, diffVy));
      nf.velY = Math.max(0, Math.min(F.maxAscentSpeedMs, nf.velY));

      nf.pose.y += nf.velY * dt;
      nf.velX *= Math.exp(-6.0 * dt);
      nf.velZ *= Math.exp(-6.0 * dt);
      nf.yawRate = 0;
      nf.horizSpeedMs = Math.hypot(nf.velX, nf.velZ);

      desiredPitch = 0.025 * Math.min(1, nf.velY / F.maxAscentSpeedMs);

      if (remY <= 0.85 && nf.velY < 1.5) {
        nf.pose.y = nf.targetAscentY;
        nf.velY = 0;
        if (this.audio.playNullForceChime) this.audio.playNullForceChime('ascent_ready');
        if (nf.queuedDest) {
          const qd = nf.queuedDest;
          nf.queuedDest = null;
          this._launchNullForceHyperCruise(qd);
        } else {
          nf.phase = 'HOVER_SELECT';
          nf.phaseTimer = 0;
          this._notifyStatus('上空 2,000m 到達 — 行きたい絶景ロケーションを選択してください（WASDで自由操縦も可）', 'ok');
          if (this.callbacks.onNullForceSelectReady) {
            this.callbacks.onNullForceSelectReady(this.getNullForceScenicLocations());
          }
          this._notifyDriveHUD();
        }
      }
    } else if (nf.phase === 'HOVER_SELECT') {
      const targetY = Math.min(maxLocalY, Math.max(nf.targetAscentY || (surfY + F.autoAscentTargetAGL), surfY + F.minAltitudeAGLHover));
      const dy = targetY - nf.pose.y;
      nf.velY = Math.max(-12.0, Math.min(12.0, dy * 1.4));
      nf.pose.y += nf.velY * dt;
      nf.velX *= Math.exp(-6.0 * dt);
      nf.velZ *= Math.exp(-6.0 * dt);
      nf.yawRate = 0;
      nf.horizSpeedMs = Math.hypot(nf.velX, nf.velZ);
    } else if (nf.phase === 'HYPER_CRUISE') {
      const dest = nf.selectedDest;
      if (!dest) {
        nf.phase = 'HOVER_SELECT';
        nf.phaseTimer = 0;
      } else {
        const dx = dest.x - nf.pose.cx;
        const dz = dest.z - nf.pose.cz;
        const dist = Math.hypot(dx, dz);
        const targetYaw = dist > 2.0 ? Math.atan2(-dx, -dz) : nf.pose.yaw;
        const yawDiff = _wrapAnglePi(targetYaw - nf.pose.yaw);
        const maxYawStep = 2.65 * dt;
        const yawStep = Math.max(-maxYawStep, Math.min(maxYawStep, yawDiff * Math.min(1, dt * 4.8)));
        nf.pose.yaw = _wrapAnglePi(nf.pose.yaw + yawStep);
        nf.yawRate = yawStep / Math.max(dt, 0.001);
        nf.steerInput = Math.max(-1, Math.min(1, nf.yawRate * 0.45));
        nf.throttleInput = Math.min(1, nf.horizSpeedMs / F.maxCruiseSpeedMs);

        // Supernatural Hyper-Acceleration up to strictly 950.0 km/h (263.8889 m/s)!
        const alignScale = 0.28 + 0.72 * Math.max(0, Math.cos(yawDiff));
        const vBrake = Math.sqrt(2.0 * F.cruiseBrakeDecelMs2 * Math.max(0, dist));
        const targetHoriz = Math.min(F.maxCruiseSpeedMs, vBrake) * alignScale;
        const accelBoost = 0.55 + 0.45 * Math.min(1, nf.phaseTimer / 1.4);
        const maxAccelStep = F.cruiseAccelMs2 * accelBoost * dt;
        const maxDecelStep = F.cruiseBrakeDecelMs2 * 1.45 * dt;
        const diffSpd = targetHoriz - nf.horizSpeedMs;
        nf.horizSpeedMs += Math.max(-maxDecelStep, Math.min(maxAccelStep, diffSpd));
        nf.horizSpeedMs = Math.max(0, Math.min(F.maxCruiseSpeedMs, nf.horizSpeedMs));

        if (dist > 0.05) {
          const ux = dx / dist;
          const uz = dz / dist;
          const stepDist = Math.min(dist, nf.horizSpeedMs * dt);
          nf.pose.cx += ux * stepDist;
          nf.pose.cz += uz * stepDist;
          nf.velX = ux * nf.horizSpeedMs;
          nf.velZ = uz * nf.horizSpeedMs;

          // Dynamic +4,000m Mountain Peak Terrain Clearance Corridor for 950 km/h cruise!
          let maxAheadSurf = surfY;
          const lookDists = [320, 900, 1750, 2900];
          for (let i = 0; i < lookDists.length; i++) {
            const ld = Math.min(dist, lookDists[i]);
            if (ld < 40) continue;
            const sy = getSurfY(nf.pose.cx + ux * ld, nf.pose.cz + uz * ld);
            if (sy > maxAheadSurf) maxAheadSurf = sy;
          }
          const destSurfY = getSurfY(dest.x, dest.z);
          const destViewY = dest.autoLandOnArrival
            ? (destSurfY + H.hoverRestClearance + 22.0)
            : (destSurfY + Math.max(40.0, dest.viewAGL || 150.0));

          const approachSpan = 3000.0;
          const tAppRaw = Math.max(0, Math.min(1, dist / approachSpan));
          const tApp = tAppRaw * tAppRaw * (3.0 - 2.0 * tAppRaw);
          const highCruiseY = Math.min(maxLocalY, Math.max(nf.cruiseFloorY || (surfY + 1200.0), maxAheadSurf + F.minTerrainClearanceCruiseM));
          const minSafeY = Math.max(surfY + 38.0, (dist > 650 ? maxAheadSurf + 110.0 : destViewY));
          const desiredY = Math.min(maxLocalY, Math.max(minSafeY, destViewY + (highCruiseY - destViewY) * tApp));
          const dy = desiredY - nf.pose.y;
          const targetVy = Math.max(-68.0, Math.min(68.0, dy * 1.05));
          nf.velY += (targetVy - nf.velY) * Math.min(1, dt * 4.2);
          nf.pose.y += nf.velY * dt;

          // AERO-HUNTER 3D: Real Ellipsoid Terrain Collision & Incoming Enemy Projectile Evasion!
          const nfDef = this._evalAerialDefenseAndCollision(
            0, 'null_force', nf.pose.cx, nf.pose.y, nf.pose.cz,
            nf.velX, nf.velY, nf.velZ, nf.pose.yaw,
            H.rx, H.ry, H.rz, F.maxCruiseSpeedMs,
            dest.x, desiredY, dest.z, 0, 0, 1.0, dt,
          );
          if (nfDef.evadeW > 0.05) {
            nf.pose.cx += nfDef.addVx * 0.85;
            nf.pose.cz += nfDef.addVz * 0.85;
            nf.pose.y = Math.min(maxLocalY, nf.pose.y + nfDef.addVy * 0.85);
            desiredRoll += Math.max(-0.28, Math.min(0.28, nfDef.addVx * 0.04));
          }
          if (nfDef.hitTerrain) {
            nf.pose.y = Math.max(nf.pose.y, nfDef.safeY);
            nf.velY = Math.max(nf.velY, nfDef.resolvedVy);
          }
        }

        const speedRatio = nf.horizSpeedMs / F.maxCruiseSpeedMs;
        desiredRoll = Math.max(-0.22, Math.min(0.22, nf.yawRate * 0.16 * (0.25 + speedRatio * 0.75)));
        desiredPitch = Math.max(-0.09, Math.min(0.09, -speedRatio * 0.055 + nf.velY * 0.0018));

        // Clamp strictly within playable world bounds
        nf.pose.cx = Math.max(TERRENO_WORLD.playMinX + 45, Math.min(TERRENO_WORLD.playMaxX - 45, nf.pose.cx));
        nf.pose.cz = Math.max(TERRENO_WORLD.playMinZ + 45, Math.min(TERRENO_WORLD.playMaxZ - 45, nf.pose.cz));

        if (dist < 16.0 && nf.horizSpeedMs < 18.0) {
          nf.pose.cx = dest.x;
          nf.pose.cz = dest.z;
          nf.velX = 0;
          nf.velZ = 0;
          nf.yawRate = 0;
          nf.horizSpeedMs = 0;
          nf.arrivedDest = dest;
          nf.selectedDest = null;

          if (dest.autoLandOnArrival) {
            this.commandNullForceLand(false);
          } else {
            nf.phase = 'SCENIC_ARRIVAL';
            nf.phaseTimer = 0;
            if (this.audio.playNullForceChime) this.audio.playNullForceChime('arrive');
            this._notifyStatus(`絶景ロケーション到着：${dest.nameJp}`, 'ok');
            if (this.callbacks.onNullForceArrival) {
              this.callbacks.onNullForceArrival(dest);
            }
            this._notifyDriveHUD();
          }
        }
      }
    } else if (nf.phase === 'SCENIC_ARRIVAL') {
      const dest = nf.arrivedDest;
      const baseSurf = dest ? getSurfY(dest.x, dest.z) : surfY;
      const targetViewY = Math.min(maxLocalY, Math.max(surfY + 28.0, baseSurf + (dest?.viewAGL || 140.0)));
      const dy = targetViewY - nf.pose.y;
      nf.velY = Math.max(-18.0, Math.min(18.0, dy * 1.25));
      nf.pose.y += nf.velY * dt;

      if (dest && nf.orbitEnabled) {
        const fx = dest.focusX ?? dest.x;
        const fz = dest.focusZ ?? dest.z;
        const orbitR = Math.max(95.0, Math.min(280.0, Math.hypot((dest.x ?? fx) - fx, (dest.z ?? fz) - fz) || F.orbitRadiusM));
        nf.orbitAngle = (nf.orbitAngle || 0) + F.orbitAngularSpeed * dt;
        const ox = fx + Math.cos(nf.orbitAngle) * orbitR;
        const oz = fz + Math.sin(nf.orbitAngle) * orbitR;
        nf.velX = (ox - nf.pose.cx) * 1.2;
        nf.velZ = (oz - nf.pose.cz) * 1.2;
        nf.pose.cx += nf.velX * dt;
        nf.pose.cz += nf.velZ * dt;
        nf.horizSpeedMs = Math.hypot(nf.velX, nf.velZ);
        const lookYaw = Math.atan2(-(fx - nf.pose.cx), -(fz - nf.pose.cz));
        const yDiff = _wrapAnglePi(lookYaw - nf.pose.yaw);
        nf.pose.yaw = _wrapAnglePi(nf.pose.yaw + yDiff * Math.min(1, dt * 2.2));
      } else {
        nf.velX *= Math.exp(-5.0 * dt);
        nf.velZ *= Math.exp(-5.0 * dt);
        nf.yawRate = 0;
        nf.horizSpeedMs = Math.hypot(nf.velX, nf.velZ);
        if (dest && nf.phaseTimer < 3.5 && Number.isFinite(dest.focusX) && Number.isFinite(dest.focusZ)) {
          // Smoothly frame the scenic focal point right through the curved panoramic window on arrival!
          const focusYaw = Math.atan2(-(dest.focusX - nf.pose.cx), -(dest.focusZ - nf.pose.cz));
          const yDiff = _wrapAnglePi(focusYaw - nf.pose.yaw);
          nf.pose.yaw = _wrapAnglePi(nf.pose.yaw + yDiff * Math.min(1, dt * 2.4));
        }
      }
    } else if (nf.phase === 'DESCENDING_LAND') {
      const spot = nf.landTarget || this._findSafeNullForceLandingSpot(nf.pose.cx, nf.pose.cz);
      nf.landTarget = spot;
      const dx = spot.x - nf.pose.cx;
      const dz = spot.z - nf.pose.cz;
      const distH = Math.hypot(dx, dz);
      nf.yawRate = 0;
      if (distH > 0.25) {
        const horizSpd = Math.min(42.0, Math.max(2.5, distH * 0.85));
        const step = Math.min(distH, horizSpd * dt);
        nf.velX = (dx / distH) * horizSpd;
        nf.velZ = (dz / distH) * horizSpd;
        nf.pose.cx += (dx / distH) * step;
        nf.pose.cz += (dz / distH) * step;
        nf.horizSpeedMs = horizSpd;
      } else {
        nf.velX = 0;
        nf.velZ = 0;
        nf.horizSpeedMs = 0;
      }

      const groundHere = getSurfY(nf.pose.cx, nf.pose.cz);
      const targetY = (distH > 12.0 ? Math.max(groundHere + 18.0, spot.groundY + 18.0) : (spot.groundY + H.hoverRestClearance));
      const remDown = nf.pose.y - targetY;
      if (remDown > 0.05) {
        const vBrake = Math.sqrt(2.0 * F.descentBrakeDecelMs2 * remDown);
        const targetVy = -Math.min(F.maxDescentSpeedMs, Math.max(1.2, vBrake));
        nf.velY += (targetVy - nf.velY) * Math.min(1, dt * 4.5);
      } else {
        nf.velY = (targetY - nf.pose.y) * 4.0;
      }
      nf.pose.y += nf.velY * dt;
      if (nf.pose.y < groundHere + H.hoverRestClearance) {
        nf.pose.y = groundHere + H.hoverRestClearance;
        nf.velY = 0;
      }

      if (distH < 1.5 && Math.abs(nf.pose.y - (spot.groundY + H.hoverRestClearance)) < 0.35) {
        nf.pose.cx = spot.x;
        nf.pose.cz = spot.z;
        nf.pose.y = spot.groundY + H.hoverRestClearance;
        nf.velX = 0; nf.velY = 0; nf.velZ = 0; nf.yawRate = 0;
        nf.horizSpeedMs = 0;
        nf.phase = 'PARKED';
        nf.phaseTimer = 0;
        nf.landTarget = null;
        if (this.audio.playNullForceChime) this.audio.playNullForceChime('land');
        if (nf.autoDisembarkOnLand && isAboard) {
          this.toggleNullForce(false, { forceInstant: true });
          return { moved: true, totalDYaw: _wrapAnglePi(nf.pose.yaw - prevYaw) };
        }
        this._notifyStatus('null force 着陸完了 — 「降機」で外へ出るか、WASDでそのまま再発進できます', 'ok');
        this._notifyDriveHUD();
      }
    }

    // Smooth inertial-dampened attitude interpolation
    nf.pose.pitch = (nf.pose.pitch || 0) + (desiredPitch - (nf.pose.pitch || 0)) * Math.min(1, dt * 5.0);
    nf.pose.roll = (nf.pose.roll || 0) + (desiredRoll - (nf.pose.roll || 0)) * Math.min(1, dt * 5.5);

    const newSurfY = getSurfY(nf.pose.cx, nf.pose.cz);
    nf.altitudeAGL = Math.max(0, nf.pose.y - newSurfY);
    nf.altitudeASL = Math.round(TERRENO_WORLD.baseElevationASL + nf.pose.y);
    nf.horizSpeedKmh = nf.horizSpeedMs * 3.6;
    nf.vertSpeedKmh = nf.velY * 3.6;
    nf.totalSpeedKmh = Math.hypot(nf.horizSpeedKmh, nf.vertSpeedKmh);

    const playerDist = Math.hypot(this.playerPos.x - nf.pose.cx, this.playerPos.z - nf.pose.cz);
    nf.updateVisuals(dt, elapsed, {
      phase: nf.phase,
      speedKmh: nf.horizSpeedKmh,
      vertSpeedKmh: nf.vertSpeedKmh,
      altitudeAGL: nf.altitudeAGL,
      isInsideView: isAboard && this.driveCamMode === 'cockpit',
      playerDist,
      steerInput: nf.steerInput || 0,
      throttleInput: nf.throttleInput || 0,
    });

    // Subtle alien anti-gravity proximity hum when standing near parked null force on foot
    if (!isAboard && this.audio.updateNullForceField) {
      if (playerDist < 14.0 && this.currentFloor >= 1) {
        const prox = Math.pow(Math.max(0, 1.0 - playerDist / 14.0), 2.0) * 0.45;
        this.audio.updateNullForceField(true, 0, { phase: nf.phase, vertSpeedKmh: 0, proximity: prox });
      } else {
        this.audio.updateNullForceField(false, 0);
      }
    }

    const dYawDelta = _wrapAnglePi(nf.pose.yaw - prevYaw);
    const moved = Math.abs(nf.pose.cx - prevX) + Math.abs(nf.pose.y - prevY) + Math.abs(nf.pose.cz - prevZ) > 0.0001 || Math.abs(dYawDelta) > 0.00001;
    return { moved, totalDYaw: dYawDelta };
  }

  _updateAllVehicles(dt, elapsed = 0) {
    if (this.bumpCooldown > 0) this.bumpCooldown -= dt;
    if (this.vehicleBlockedTimer > 0) this.vehicleBlockedTimer -= dt;

    // Record exact 3D vehicle-local rider coordinates & full 6-DOF pose BEFORE stepping vehicle / airship physics!
    const riderKey = (!this.drivingVehicle && (this.activeBuilding === 'camper' || this.activeBuilding === 'armor' || this.activeBuilding === 'container' || this.activeBuilding === 'k11' || this.activeBuilding === 'kei'))
      ? this.activeBuilding
      : null;
    const getVehicleSpec = (k) => {
      if (k === 'camper') return { veh: this.house.camper, w: CAMPER.width, l: CAMPER.length };
      if (k === 'armor') return { veh: this.house.armorCamper, w: ARMOR_CAMPER.width, l: ARMOR_CAMPER.length };
      if (k === 'container') return { veh: this.house.towContainer, w: TOW_CONTAINER.width, l: TOW_CONTAINER.length };
      if (k === 'kei') return { veh: this.house.kei, w: KEI.width, l: KEI.length };
      if (k === 'k11') return { veh: this.house.airshipK11, w: AIRSHIP_K11.cabin.outerWidth, l: AIRSHIP_K11.cabin.outerLength };
      return null;
    };
    let riderLocal3D = null;
    let prevRiderPose = null;
    if (riderKey) {
      const sp = getVehicleSpec(riderKey);
      if (sp && sp.veh && sp.veh.pose) {
        const p = sp.veh.pose;
        prevRiderPose = { cx: p.cx, y: p.y || 0, cz: p.cz, yaw: p.yaw || 0, pitch: p.pitch || 0, roll: p.roll || 0 };
        riderLocal3D = worldToVehicleLocal3D(p, sp.w, sp.l, this.playerPos.x, this.floorY, this.playerPos.z);
        // Keep interior rider coordinates cleanly clamped inside cabin envelope against numeric tilt epsilon
        riderLocal3D.lx = Math.max(0.14, Math.min(sp.w - 0.14, riderLocal3D.lx));
        riderLocal3D.lz = Math.max(0.14, Math.min(sp.l - 0.14, riderLocal3D.lz));
      }
    }

    // Step Flagship Airship K-11 & Paranormal Craft "null force"!
    const k11Res = this._stepAirshipK11(dt, elapsed);
    const nfRes = this._stepNullForce(dt, elapsed);

    const hasMotion = (v) => Boolean(
      v && (
        Math.abs(v.speed || 0) > 0.015
        || Math.abs(v.velX || 0) > 0.015
        || Math.abs(v.velZ || 0) > 0.015
        || Math.abs(v.suspLift || 0) > 0.002
        || Math.abs(v.suspVelY || 0) > 0.002
        || Math.abs(v._pitchVel || 0) > 0.0005
        || Math.abs(v._rollVel || 0) > 0.0005
        || Math.abs(v._heaveVel || 0) > 0.001
        || Boolean(v.jetFlightActive)
        || (v.jetThrust || 0) > 0.01
        || (v.jetVtolBlend || 0) > 0.01
      ),
    );
    const toStep = new Set();
    if (this.drivingVehicle && this.drivingVehicle !== 'k11' && this.drivingVehicle !== 'null_force') toStep.add(this.drivingVehicle);
    if (this.autopilotRoutes.camper || hasMotion(this.house.camper)) toStep.add('camper');
    if (this.autopilotRoutes.armor || hasMotion(this.house.armorCamper)) toStep.add('armor');
    if (this.autopilotRoutes.kei || hasMotion(this.house.kei)) toStep.add('kei');

    let playerDriveResult = null;
    const stepResults = { k11: k11Res, null_force: nfRes };
    for (const key of toStep) {
      const isDriven = this.drivingVehicle === key;
      const res = this._stepVehiclePhysics(key, dt, isDriven, elapsed);
      stepResults[key] = res;
      if (isDriven) playerDriveResult = res;
    }

    // Keep standby jet accent band glow synced even when vehicles are parked
    for (const k of ['kei', 'camper', 'armor']) {
      if (!toStep.has(k)) {
        const vObj = this._getVehicleObj(k);
        if (vObj && vObj.updateJetVisuals) {
          vObj.updateJetVisuals(0, 0, dt, elapsed, this.jetFlightPermitted);
        }
      }
    }

    let riderAutoEngineOn = false;
    let activeJetAudioVeh = null;
    // Apply EXACT 6-DOF rigid-body platform coupling to walking/standing rider inside a moving camper, armor, container, kei, OR flying Airship K-11!
    if (riderKey && riderLocal3D && prevRiderPose) {
      const sp = getVehicleSpec(riderKey);
      const coupledDriverKey = riderKey === 'container'
        ? (this.house.towContainer?.hitched ? 'armor' : null)
        : riderKey;
      if (sp && sp.veh && sp.veh.pose) {
        const p = sp.veh.pose;
        const dYaw = _wrapAnglePi((p.yaw || 0) - prevRiderPose.yaw);
        const poseDelta = Math.abs(p.cx - prevRiderPose.cx)
          + Math.abs((p.y || 0) - prevRiderPose.y)
          + Math.abs(p.cz - prevRiderPose.cz)
          + Math.abs(dYaw)
          + Math.abs((p.pitch || 0) - prevRiderPose.pitch)
          + Math.abs((p.roll || 0) - prevRiderPose.roll);
        if (poseDelta > 1e-6) {
          this.yaw += dYaw;
          let localY = riderLocal3D.ly;
          if (riderKey === 'k11') {
            localY = AIRSHIP_K11.cabin.floorLocalY;
            const k11Obj = this.house.airshipK11;
            if (k11Obj.dockedInSilo && this.house.nullErea) {
              this.currentFloor = this.house.nullErea.silo.liftProgress < 0.5 ? -40 : 1;
            } else {
              this.currentFloor = 1;
            }
          } else if (riderKey === 'camper') {
            localY = this.currentFloor === 2
              ? CAMPER.loft2WorldY
              : (riderLocal3D.lx < 1.03 && riderLocal3D.lz > 3.69 && riderLocal3D.lz < 5.25 ? CAMPER.floor1WorldY - 0.02 : CAMPER.floor1WorldY);
          } else if (riderKey === 'armor') {
            localY = ARMOR_CAMPER.floorWorldY;
          } else if (riderKey === 'kei') {
            localY = KEI.floorWorldY;
          } else {
            localY = TOW_CONTAINER.floorWorldY;
          }
          const w3 = vehicleLocalToWorld3D(p, sp.w, sp.l, riderLocal3D.lx, localY, riderLocal3D.lz);
          this.playerPos.x = w3.x;
          this.playerPos.z = w3.z;
          this.floorY = w3.y;
          // Preserve activeBuilding lock while riding inside the moving cabin!
          this.activeBuilding = riderKey;
        }
      }
      const sampleVehAudio = (veh) => {
        const cx = veh.pose.cx, cz = veh.pose.cz;
        const bHit = this.terreno?.queryBridgeAt ? this.terreno.queryBridgeAt(cx, cz, 0.0) : null;
        const rq = this.terreno?.geomorph?.roadIndex ? this.terreno.geomorph.roadIndex.queryDist(cx, cz) : null;
        const onBridge = Boolean(bHit && bHit.onBridge);
        const onRoad = onBridge || (rq ? rq.dist < (rq.width || 8.0) * 0.65 : false);
        let waterDepth = 0;
        if (!onBridge && !veh.jetFlightActive && this.terreno) {
          const terrY = this.terreno.getTerrainHeightAt ? this.terreno.getTerrainHeightAt(cx, cz) : this.terreno.getHeightAt(cx, cz);
          waterDepth = _evalRiverChannelDepth(cx, cz, terrY);
        }
        if (!veh.jetFlightActive && bHit && bHit.nearJoint && Math.abs(veh.speed || 0) > 2.2 && (elapsed - this._prevBridgeJointTime) > 0.36) {
          this._prevBridgeJointTime = elapsed;
          this.audio.playBridgeJoint(Math.min(1, Math.abs(veh.speed || 0) / 36.0));
        }
        return { onBridge, onRoad, waterDepth, slipSpeed: Math.abs(veh.slipSpeed || 0) };
      };
      if (riderKey === 'k11') {
        const k11 = this.house.airshipK11;
        this.audio.updateAirshipEngine(
          !k11.dockedInSilo || Boolean(this.autopilotRoutes.k11),
          Math.min(1, (k11.groundSpeedKmh || 0) / 250.0),
          { climbRate: k11.velY || 0, altitudeAgl: k11.altitudeAGL || 0 },
        );
      } else if (coupledDriverKey && (this.autopilotRoutes[coupledDriverKey] || this._getVehicleObj(coupledDriverKey)?.jetFlightActive)) {
        const rv = this._getVehicleObj(coupledDriverKey);
        if (rv?.jetFlightActive) {
          activeJetAudioVeh = rv;
        } else if (rv) {
          const prof = coupledDriverKey === 'armor' ? 'armor' : (coupledDriverKey === 'kei' ? 'kei' : 'diesel');
          this.audio.updateEngine(true, Math.abs(rv.speed || 0) / 36.0, prof, sampleVehAudio(rv));
          riderAutoEngineOn = true;
        }
      }
    }
    if (!riderAutoEngineOn && this._prevRiderAutoEngine && !this.drivingVehicle) {
      this.audio.updateEngine(false, 0);
    }
    this._prevRiderAutoEngine = riderAutoEngineOn;

    // Update seated "null force" Passenger Pose inside the 2-Person Curved-Window Cabin, Alien Field Audio & HUD!
    if (this.drivingVehicle === 'null_force' && this.house.nullForce) {
      const nf = this.house.nullForce;
      if (Math.abs(nfRes.totalDYaw) > 0.00001) this.yaw += nfRes.totalDYaw;
      const eyeW = this.nullForceLocalToWorld3D(
        NULL_FORCE.cabin.eyeRel.x,
        NULL_FORCE.cabin.eyeRel.y,
        NULL_FORCE.cabin.eyeRel.z,
      );
      this.playerPos.set(eyeW.x, 0, eyeW.z);
      this.floorY = eyeW.y - 1.24;
      this.currentFloor = 1;
      this.activeBuilding = 'null_force';
      this.eyeHeight = 1.24;
      this.bobAmount *= Math.exp(-12.0 * dt);
      if (this.audio.updateNullForceField) {
        this.audio.updateNullForceField(true, nf.horizSpeedKmh || 0, {
          phase: nf.phase,
          vertSpeedKmh: nf.vertSpeedKmh || 0,
          proximity: 1.0,
        });
      }
      this._notifyDriveHUD();
    } else if (this.drivingVehicle === 'k11') {
      const k11 = this.house.airshipK11;
      if (Math.abs(k11Res.totalDYaw) > 0.00001) this.yaw += k11Res.totalDYaw;
      const seatW = vehicleLocalToWorld3D(
        k11.pose,
        AIRSHIP_K11.cabin.outerWidth,
        AIRSHIP_K11.cabin.outerLength,
        AIRSHIP_K11.pilotSeatLocal.x,
        AIRSHIP_K11.cabin.floorLocalY,
        AIRSHIP_K11.pilotSeatLocal.z,
      );
      this.playerPos.set(seatW.x, 0, seatW.z);
      this.floorY = seatW.y;
      this.currentFloor = (k11.dockedInSilo && this.house.nullErea && this.house.nullErea.silo.liftProgress < 0.5) ? -40 : 1;
      this.eyeHeight = 1.48;
      this.bobAmount *= Math.exp(-10.0 * dt);
      this.audio.updateAirshipEngine(true, Math.min(1, (k11.groundSpeedKmh || 0) / 250.0), {
        climbRate: k11.velY || 0,
        altitudeAgl: k11.altitudeAGL || 0,
      });
      // K-11 V4 Aviation Foley: variable-pitch prop feather, altitude pressurize & high-speed wind shear
      const k11Climb = Math.abs(k11.velY || 0);
      if (k11Climb > 3.2 && elapsed - (this._prevK11PropT || 0) > 2.4) {
        this._prevK11PropT = elapsed;
        if (this.audio.playK11PropFeather) this.audio.playK11PropFeather((k11.velY || 0) > 0);
      }
      if ((k11.altitudeAGL || 0) > 165 && !(this._k11Pressurized)) {
        this._k11Pressurized = true;
        if (this.audio.playK11CabinPressurize) this.audio.playK11CabinPressurize();
      } else if ((k11.altitudeAGL || 0) < 90) {
        this._k11Pressurized = false;
      }
      if ((k11.groundSpeedKmh || 0) > 165 && elapsed - (this._prevK11ShearT || 0) > 3.2) {
        this._prevK11ShearT = elapsed;
        if (this.audio.playK11WindShear) this.audio.playK11WindShear(Math.min(1, (k11.groundSpeedKmh || 0) / 240));
      }
      this._notifyDriveHUD();
    } else if (this.drivingVehicle && playerDriveResult) {
      const key = this.drivingVehicle;
      const veh = this._getVehicleObj(key);
      const specs = this._getVehicleJetSpecs(key);
      const isJetFlying = Boolean(veh.jetFlightActive);
      if (isJetFlying) activeJetAudioVeh = veh;

      if (Math.abs(playerDriveResult.totalDYaw) > 0.00001) {
        this.yaw += playerDriveResult.totalDYaw;
      }
      const cx = veh.pose.cx, cz = veh.pose.cz;
      const bHit = !isJetFlying && this.terreno?.queryBridgeAt ? this.terreno.queryBridgeAt(cx, cz, 0.0) : null;
      const rq = !isJetFlying && this.terreno?.geomorph?.roadIndex ? this.terreno.geomorph.roadIndex.queryDist(cx, cz) : null;
      const onBridge = Boolean(bHit && bHit.onBridge);
      const onRoad = onBridge || (rq ? rq.dist < (rq.width || 8.0) * 0.65 : false);
      let waterDepth = 0;
      if (!isJetFlying && !onBridge && this.terreno) {
        const terrY = this.terreno.getTerrainHeightAt ? this.terreno.getTerrainHeightAt(cx, cz) : this.terreno.getHeightAt(cx, cz);
        waterDepth = _evalRiverChannelDepth(cx, cz, terrY);
      }
      if (!isJetFlying && bHit && bHit.nearJoint && Math.abs(veh.speed || 0) > 2.2 && (elapsed - this._prevBridgeJointTime) > 0.36) {
        this._prevBridgeJointTime = elapsed;
        this.audio.playBridgeJoint(Math.min(1, Math.abs(veh.speed || 0) / 36.0));
      }
      const surfOpts = { onBridge, onRoad, waterDepth, slipSpeed: isJetFlying ? 0 : Math.abs(veh.slipSpeed || 0) };
      const spdKmh = Math.abs(playerDriveResult.speedKmh || 0);
      const safeMaxFwd = Math.max(1, playerDriveResult.maxFwd || 36);
      const spdNorm = Math.min(1.1, Math.abs(veh.speed || 0) / safeMaxFwd);
      const engProf = key === 'kei' ? 'kei' : (key === 'armor' ? 'armor' : 'diesel');

      if (!isJetFlying) {
        // V4 Realistic Drivetrain & Road Foley (scaled for 2x max vehicle speeds!)
        const gearIdx = spdKmh < 28 ? 1 : (spdKmh < 58 ? 2 : (spdKmh < 96 ? 3 : 4));
        if (this._prevVehGear && gearIdx !== this._prevVehGear && elapsed - (this._prevGearShiftT || 0) > 0.95) {
          this._prevGearShiftT = elapsed;
          if (this.audio.playGearShift) this.audio.playGearShift(gearIdx > this._prevVehGear, engProf);
        }
        this._prevVehGear = gearIdx;

        const prevSpd = this._prevVehSpdKmh || 0;
        if ((key === 'armor' || key === 'camper') && prevSpd > 22 && spdKmh < 4.5 && elapsed - (this._prevAirBrakeT || 0) > 2.2) {
          this._prevAirBrakeT = elapsed;
          if (this.audio.playAirBrakeHiss) this.audio.playAirBrakeHiss(key === 'armor' ? 1.0 : 0.72);
        }
        this._prevVehSpdKmh = spdKmh;

        if (!onBridge && spdKmh > 18 && (!onRoad || (rq && rq.width < 9.0)) && elapsed - (this._prevGravelT || 0) > 0.85) {
          this._prevGravelT = elapsed;
          if (this.audio.playGravelUndercarriage) this.audio.playGravelUndercarriage(spdNorm);
        }
        if (waterDepth > 0.10 && spdKmh > 6 && elapsed - (this._prevFordT || 0) > 1.1) {
          this._prevFordT = elapsed;
          if (this.audio.playWaterFordSurge) this.audio.playWaterFordSurge(spdNorm, waterDepth);
        }
        if ((key === 'armor' || key === 'camper') && (playerDriveResult.cliffMacroSlope || 0) > 0.18 && spdKmh > 14 && elapsed - (this._prevTurboT || 0) > 3.6) {
          this._prevTurboT = elapsed;
          if (this.audio.playTurboSpool) this.audio.playTurboSpool(0.75);
        }
      }
      const stormWet = this.terreno?.storm ? this.terreno.storm.getIntensity() : 0;
      if (stormWet > 0.22 && elapsed - (this._prevWiperT || 0) > Math.max(1.35, 2.8 - stormWet * 1.4)) {
        this._prevWiperT = elapsed;
        if (this.audio.playWiperSweep) this.audio.playWiperSweep(stormWet);
      }
      if (!isJetFlying && this.autopilotRoutes[key] && Math.abs(playerDriveResult.totalDYaw || 0) > 0.014 && elapsed - (this._prevBlinkerT || 0) > 0.42) {
        this._prevBlinkerT = elapsed;
        this._blinkerPhase = !this._blinkerPhase;
        if (this.audio.playTurnSignalClick) this.audio.playTurnSignalClick(this._blinkerPhase);
      }

      if (key === 'kei') {
        const seatW = vehicleLocalToWorld3D(veh.pose, KEI.width, KEI.length, KEI.driverSeatLocal.x, KEI.floorWorldY, 0.68);
        this.playerPos.set(seatW.x, 0, seatW.z);
        this.floorY = seatW.y;
        this.eyeHeight += (1.04 - this.eyeHeight) * Math.min(1, dt * 10);
        this.audio.updateEngine(!isJetFlying, Math.abs(veh.speed) / safeMaxFwd, 'kei', surfOpts);
      } else if (key === 'armor') {
        const seatW = vehicleLocalToWorld3D(veh.pose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, ARMOR_CAMPER.driverSeatLocal.x, ARMOR_CAMPER.floorWorldY, 1.06);
        this.playerPos.set(seatW.x, 0, seatW.z);
        this.floorY = seatW.y;
        this.eyeHeight += (1.54 - this.eyeHeight) * Math.min(1, dt * 10);
        this.audio.updateEngine(!isJetFlying, Math.abs(veh.speed) / safeMaxFwd, 'armor', surfOpts);
      } else {
        const seatW = vehicleLocalToWorld3D(veh.pose, CAMPER.width, CAMPER.length, 0.72, CAMPER.floor1WorldY, 0.68);
        this.playerPos.set(seatW.x, 0, seatW.z);
        this.floorY = seatW.y;
        this.eyeHeight += (1.44 - this.eyeHeight) * Math.min(1, dt * 10);
        this.audio.updateEngine(!isJetFlying, Math.abs(veh.speed) / safeMaxFwd, 'diesel', surfOpts);
      }
      this.bobAmount *= Math.exp(-10.0 * dt);

      if (this.callbacks.onDriveChange) {
        this.callbacks.onDriveChange(true, {
          vehicle: key,
          badge: key === 'kei' ? 'KEI-340 2×JET' : (key === 'armor' ? 'ARMOR-155 6×JET' : 'CAMPER-75 4×JET'),
          speedKmh: playerDriveResult.speedKmh,
          headlightsOn: veh.headlightsOn,
          colliding: playerDriveResult.blocked || this.vehicleBlockedTimer > 0,
          cliffSlopeDeg: Math.round((Math.atan(playerDriveResult.cliffMacroSlope) * 180) / Math.PI),
          grip: Math.round(playerDriveResult.grip * 100) / 100,
          slipMs: Math.round(Math.abs(veh.slipSpeed) * 100) / 100,
          autopilotActive: Boolean(this.autopilotRoutes[key]),
          canAutopilot: true,
          jetPermitted: Boolean(this.jetFlightPermitted),
          jetActive: isJetFlying,
          jetCount: veh.jetCount || specs.count,
          jetMode: veh.jetMode || 'OFF',
          jetAltAgl: Math.round(veh.jetAltitudeAGL || 0),
          camMode: this.driveCamMode,
        });
      }
    }

    // Continuous 3D Jet Turbine & Afterburner Audio (also hears nearby flying vehicle up to 90m!)
    if (!activeJetAudioVeh) {
      let bestDist = 90.0;
      for (const k of ['kei', 'camper', 'armor']) {
        const vObj = this._getVehicleObj(k);
        if (vObj && vObj.jetFlightActive && (vObj.jetThrust || 0) > 0.05) {
          const d = Math.hypot(vObj.pose.cx - this.playerPos.x, vObj.pose.cz - this.playerPos.z);
          if (d < bestDist) { bestDist = d; activeJetAudioVeh = vObj; }
        }
      }
    }
    if (this.audio && this.audio.updateVehicleJet) {
      if (activeJetAudioVeh) {
        const dist = Math.hypot(activeJetAudioVeh.pose.cx - this.playerPos.x, activeJetAudioVeh.pose.cz - this.playerPos.z);
        const distAtten = dist < 12 ? 1.0 : Math.max(0.15, 1.0 - (dist - 12) / 85.0);
        this.audio.updateVehicleJet(
          true,
          (activeJetAudioVeh.jetThrust || 0.4) * distAtten,
          activeJetAudioVeh.jetCount || 2,
          { climbRate: activeJetAudioVeh.jetVelY || 0, altitudeAgl: activeJetAudioVeh.jetAltitudeAGL || 0 },
        );
      } else {
        this.audio.updateVehicleJet(false, 0);
      }
    }
  }

  setMapOpen(open) {
    this.mapOpen = Boolean(open);
    this._forceMapPoseSync = true;
    if (this.mapOpen && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    if (this.mapOpen && this.mapMode === '3d') {
      this.getOrCreateMap3D();
    }
  }

  setMapMode(mode) {
    this.mapMode = mode === '3d' ? '3d' : '2d';
    this._forceMapPoseSync = true;
    if (this.mapMode === '3d') {
      const m3 = this.getOrCreateMap3D();
      if (m3) {
        const w = Math.max(1, this.container.clientWidth || window.innerWidth || 1);
        const h = Math.max(1, this.container.clientHeight || window.innerHeight || 1);
        m3.resize(w, h);
      }
    }
    return this.mapMode;
  }

  getOrCreateMap3D() {
    if (!this.map3d && this.terreno && typeof this.terreno.getOrCreateMap3D === 'function') {
      this.map3d = this.terreno.getOrCreateMap3D();
      const w = Math.max(1, this.container.clientWidth || window.innerWidth || 1);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight || 1);
      this.map3d.resize(w, h);
    }
    return this.map3d;
  }

  _isPointInElevatorCab(x, z, floorIdx) {
    if (floorIdx > 1) return false;
    const C = ELEVATOR.cab;
    return x >= C.minX - 0.14 && x <= C.maxX + 0.08 && z >= C.minZ - 0.06 && z <= C.maxZ + 0.06;
  }

  _isPointInExtElevatorCab(x, z, floorIdx) {
    if (floorIdx !== 1 && floorIdx !== 7) return false;
    const C = EXT_ELEVATOR.cab;
    return x >= C.minX - 0.14 && x <= C.maxX + 0.14 && z >= C.minZ - 0.06 && z <= C.maxZ + 0.06;
  }

  _isPointInHyperElevatorCab(stationSpec, x, z, floorIdx) {
    if (floorIdx !== 1 && floorIdx !== -60) return false;
    const C = stationSpec.cab;
    return x >= C.minX - 0.06 && x <= C.maxX + 0.06 && z >= C.minZ - 0.06 && z <= C.maxZ + 0.06;
  }

  _isPointInHyperPodCabin(x, z, floorIdx) {
    if (floorIdx !== -60 || !this.house?.hyperPodSystem?.pod) return false;
    const pod = this.house.hyperPodSystem.pod;
    const PC = HYPER_POD.cabin;
    return x >= pod.x + PC.minX - 0.25 && x <= pod.x + PC.maxX + 0.12
      && z >= pod.z + PC.minZ - 0.08 && z <= pod.z + PC.maxZ + 0.08;
  }

  selectElevatorFloor(floor) {
    this.audio.init();
    if (this.house.elevator) this.house.elevator.selectFloor(floor);
  }

  callElevator(floor = this.currentFloor) {
    this.audio.init();
    if (this.house.elevator) this.house.elevator.callToFloor(floor);
  }

  openElevatorDoors() {
    this.audio.init();
    if (this.house.elevator) this.house.elevator.openDoorsNow();
  }

  closeElevatorDoors() {
    this.audio.init();
    if (this.house.elevator) this.house.elevator.closeDoorsNow();
  }

  snapElevator(floor, open = true) {
    if (this.house.elevator) {
      this.house.elevator.snapToFloor(floor, open);
      if (this.inElevator) {
        this.currentFloor = floor;
        this.floorY = this.house.elevator.cabY;
        this._updateCameraTransform(0);
      }
    }
  }

  snapElevatorMidShaft(y, targetFloor = 1) {
    if (this.house.elevator) {
      this.house.elevator.snapMidShaft(y, targetFloor);
      if (this.inElevator) {
        this.floorY = this.house.elevator.cabY;
        this._updateCameraTransform(0);
      }
    }
  }

  selectExtElevatorFloor(floor) {
    this.audio.init();
    if (this.house.extElevator) {
      this.house.extElevator.selectFloor(floor);
      this.audio.playElevatorButton();
    }
  }

  snapExtElevator(floor, open = true) {
    if (this.house.extElevator) {
      this.house.extElevator.snapToFloor(floor, open);
      if (this.inExtElevator) {
        this.currentFloor = floor;
        this.floorY = this.house.extElevator.cabY;
        this._updateCameraTransform(0);
      }
    }
  }

  snapHyperElevator(key = 'home', floor = 1, open = true) {
    const hps = this.house?.hyperPodSystem;
    if (!hps) return;
    const elv = key === 'null' ? hps.nullElevator : hps.homeElevator;
    if (!elv) return;
    elv.snapToFloor(floor, open);
    if ((key === 'home' && this.inHyperHomeElv) || (key === 'null' && this.inHyperNullElv)) {
      this.currentFloor = floor;
      this.floorY = elv.cabY;
      this._updateCameraTransform(0);
    }
  }

  snapHyperPod(stationKey = 'home', open = true) {
    const hps = this.house?.hyperPodSystem;
    if (!hps || !hps.pod) return;
    const prevX = hps.pod.x;
    const prevZ = hps.pod.z;
    hps.pod.snapToStation(stationKey, open);
    if (this.inHyperPod) {
      this.playerPos.x += (hps.pod.x - prevX);
      this.playerPos.z += (hps.pod.z - prevZ);
      this._lastSyncedPodX = hps.pod.x;
      this._lastSyncedPodZ = hps.pod.z;
      this.floorY = hps.pod.y + hps.pod.levLiftY + HYPER_POD.cabin.floorOffsetY;
      this._updateCameraTransform(0);
    }
  }

  launchHyperPod(toNull = null) {
    const hps = this.house?.hyperPodSystem;
    if (!hps || !hps.pod) return false;
    this.audio.init();
    const ok = hps.pod.startTrip(toNull);
    if (ok && this.callbacks.onStatusToast) {
      if (hps.pod.isMoving()) {
        this.callbacks.onStatusToast('巡航スキップ → 目的地へ回生ブレーキ減速接近中', 'ok');
      } else {
        const dest = hps.pod.direction > 0 ? 'NULL EREA 100m付近 (B60F)' : '自宅地下60m駅 (HOME B60F)';
        this.callbacks.onStatusToast(`超高速リニアポッド発進！最大1000km/h → ${dest}`, 'ok');
      }
    }
    return ok;
  }

  skipHyperPodApproach() {
    const hps = this.house?.hyperPodSystem;
    if (!hps || !hps.pod) return false;
    const prevX = hps.pod.x;
    const prevZ = hps.pod.z;
    const ok = hps.pod.skipToApproach();
    if (ok) {
      if (this.inHyperPod) {
        this.playerPos.x += (hps.pod.x - prevX);
        this.playerPos.z += (hps.pod.z - prevZ);
        this._lastSyncedPodX = hps.pod.x;
        this._lastSyncedPodZ = hps.pod.z;
        this.floorY = hps.pod.y + hps.pod.levLiftY + HYPER_POD.cabin.floorOffsetY;
        this._updateCameraTransform(0);
      }
      if (this.callbacks.onStatusToast) {
        const dest = hps.pod.direction > 0 ? 'NULL EREA 100m付近' : '自宅地下60m駅';
        this.callbacks.onStatusToast(`${dest}へ接近！1000km/hから回生減速を開始します`, 'ok');
      }
    }
    return ok;
  }

  callHyperPodTo(stationKey = 'home') {
    const hps = this.house?.hyperPodSystem;
    if (!hps || !hps.pod) return false;
    this.audio.init();
    const ok = hps.pod.summonToStation(stationKey);
    if (ok && this.callbacks.onStatusToast) {
      this.callbacks.onStatusToast('超高速リニアポッドを当駅へ1000km/hで回送呼出中...', 'info');
    } else if (!ok && this.callbacks.onStatusToast) {
      this.callbacks.onStatusToast('ポッドは当駅ホームに停車中です（乗車できます）', 'ok');
    }
    return ok;
  }

  setPose(x, z, yaw, pitch = -0.04, floorIdx = null) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (floorIdx !== null && ((floorIdx >= -3 && floorIdx < FLOORS.length) || floorIdx === -40 || floorIdx === -60)) {
      this.currentFloor = floorIdx;
      this.activeFlight = null;
    }
    this.playerVel.set(0, 0, 0);
    this.jumpOffset = 0;
    this.jumpVelY = 0;
    this.playerPos.set(x, 0, z);
    if (this.currentFloor === -60 && this.house.hyperPodSystem) {
      const hps = this.house.hyperPodSystem;
      this.floorY = z > 15000 ? hps.nullB60Y : hps.homeB60Y;
    } else if (this.currentFloor === -40 && this.house.nullErea) {
      this.floorY = this.house.nullErea.b40Y;
    } else if (this.currentFloor === 1 && this.terreno) {
      this.floorY = this.terreno.getHeightAt(x, z);
    } else {
      this.floorY = getFloorByPhysicalIndex(this.currentFloor).baseY;
    }
    this.inHyperHomeElv = this._isPointInHyperElevatorCab(HYPER_HOME_STATION, x, z, this.currentFloor);
    this.inHyperNullElv = this._isPointInHyperElevatorCab(HYPER_NULL_STATION, x, z, this.currentFloor);
    this.inHyperPod = this._isPointInHyperPodCabin(x, z, this.currentFloor);
    this._lastHyperPodHudSig = '';
    if (this.inHyperPod && this.house.hyperPodSystem?.pod) {
      this._lastSyncedPodX = this.house.hyperPodSystem.pod.x;
      this._lastSyncedPodZ = this.house.hyperPodSystem.pod.z;
    } else {
      this._lastSyncedPodX = null;
      this._lastSyncedPodZ = null;
    }
    this.activeBuilding = this._getBuildingAt(x, z);
    this.inElevator = this._isPointInElevatorCab(x, z, this.currentFloor);
    this.inExtElevator = this._isPointInExtElevatorCab(x, z, this.currentFloor);
    this.inNullElevator = this._isPointInNullElevatorCab(x, z, this.currentFloor);
    const sa = NULL_EREA.siloAperture;
    this.onNullLift = (this.currentFloor === -40 || this.currentFloor === 1)
      && x >= sa.minX && x <= sa.maxX && z >= sa.minZ && z <= sa.maxZ
      && this.activeBuilding !== 'k11'
      && Boolean(this.house.nullErea && !this.house.nullErea.silo.isRoofSealed());
    this.floorY = this._computeFloorY(x, z);
    const refinedBuilding = this._getBuildingAt(x, z);
    if (refinedBuilding !== this.activeBuilding) {
      this.activeBuilding = refinedBuilding;
      this.floorY = this._computeFloorY(x, z);
    }
    const propStates = {};
    for (const p of this.house.interactiveProps || []) propStates[p.id] = p.isOn;
    if (this.adaptive) {
      this.adaptive.snapFloorLights(
        this.currentFloor,
        this.activeBuilding,
        this.inElevator,
        x,
        z,
        this.inExtElevator,
        this.inNullElevator,
        propStates,
      );
    }
    this.eyeHeight = this._computeDesiredEyeHeight(x, z);
    this.targetEyeHeight = this.eyeHeight;
    this.yaw = Number.isFinite(yaw) ? _wrapAnglePi(yaw) : this.yaw;
    this.pitch = Number.isFinite(pitch) ? Math.max(-1.22, Math.min(1.18, pitch)) : -0.04;
    if (this.currentFloor <= 0 && this.currentFloor > -40 && !this.house.deepBasement) {
      this.ensureZoneLoaded('deepBasement');
    }
    if (Math.hypot(x - VILLAGE.centerX, z - VILLAGE.centerZ) < 780.0 && !this.house.village) {
      this.ensureZoneLoaded('village');
    }
    if ((this.currentFloor === -40 || Math.hypot(x - NULL_EREA.originX, z - NULL_EREA.originZ) < 1500.0) && !this.house.nullErea) {
      this.ensureZoneLoaded('nullErea');
    }
    this._forceDevLiteRender = true;
    this._syncCameraFrustum();
    this._updateCameraTransform(0);
    this._updateSpatialZoneCulling();
    this._prioritizeNearbyZones();
    if (this.terreno) this.terreno.update(this.camera.position, 0, null, null, { forceSync: true });
    this.adaptive.markShadowsDirty();
  }

  openDoors(ids = null) {
    this.house.interactiveDoors.forEach((d) => {
      if (!ids || ids.includes(d.id)) {
        d.isOpen = true;
        d.forceOpen = true;
        d.progress = 1;
        this._snapDoorVisualProgress(d);
      }
    });
    this.adaptive.markShadowsDirty();
  }

  _initEvents() {
    this.raycaster = new THREE.Raycaster();
    this.centerNDC = new THREE.Vector2(0, 0);
    const dom = this.renderer.domElement;
    const addListener = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this._boundListeners.push([target, type, fn, opts]);
    };

    addListener(dom, 'pointerdown', (e) => {
      if (this.mapOpen || this.playerDead || e.pointerType === 'touch' || e.button !== 0) return;
      this.audio.init();
      this.isDragging = true;
      this.dragMoved = 0;
      this.lastMouse = { x: e.clientX, y: e.clientY };
      if (this.isLocked) {
        this._interactAimed();
      }
    });

    addListener(dom, 'click', (e) => {
      if (this.mapOpen || this.playerDead || e.pointerType === 'touch') return;
      this.audio.init();
      if (!this.isLocked && this.dragMoved < 6) {
        const didInteract = this.interactAtScreenPoint(e.clientX, e.clientY);
        if (!didInteract && dom.requestPointerLock) {
          try {
            const p = dom.requestPointerLock();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch (_) {}
        }
      }
    });

    addListener(window, 'pointermove', (e) => {
      if (this.mapOpen || this.playerDead || e.pointerType === 'touch') return;
      const s = this.cameraSensitivity;
      if (this.isLocked) {
        const mx = Number.isFinite(e.movementX) ? Math.max(-240, Math.min(240, e.movementX)) : 0;
        const my = Number.isFinite(e.movementY) ? Math.max(-240, Math.min(240, e.movementY)) : 0;
        this.yaw = _wrapAnglePi(this.yaw - mx * 0.0022 * s);
        this.pitch = Math.max(-1.22, Math.min(1.46, this.pitch - my * 0.0020 * s));
      } else if (this.isDragging) {
        const dx = Math.max(-240, Math.min(240, e.clientX - this.lastMouse.x));
        const dy = Math.max(-240, Math.min(240, e.clientY - this.lastMouse.y));
        this.dragMoved += Math.hypot(dx, dy);
        this.yaw = _wrapAnglePi(this.yaw - dx * 0.0042 * s);
        this.pitch = Math.max(-1.22, Math.min(1.46, this.pitch - dy * 0.0036 * s));
        this.lastMouse = { x: e.clientX, y: e.clientY };
      }
    });

    const stopDrag = () => { this.isDragging = false; };
    addListener(window, 'pointerup', stopDrag);
    addListener(window, 'pointercancel', stopDrag);

    addListener(document, 'pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === dom;
      if (this.callbacks.onLockChange) this.callbacks.onLockChange(this.isLocked);
    });

    addListener(window, 'keydown', (e) => {
      const ae = document.activeElement;
      if (ae && (['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName) || ae.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (this.playerDead) return;
      if (k === 'm') { if (!e.repeat && this.callbacks.onToggleMap) this.callbacks.onToggleMap(); return; }
      if (k === 'p') { if (!e.repeat && this.callbacks.onToggleTelemetry) this.callbacks.onToggleTelemetry(); return; }
      if (this.mapOpen) {
        if (!e.repeat && k === 'escape' && this.callbacks.onToggleMap) this.callbacks.onToggleMap();
        return;
      }
      if (k === 'v' && this.drivingVehicle) { if (!e.repeat) this.cycleDriveCameraMode(); return; }
      if (k === 'g' && (this.drivingVehicle === 'camper' || this.drivingVehicle === 'armor' || this.drivingVehicle === 'k11' || this.activeBuilding === 'camper' || this.activeBuilding === 'armor' || this.activeBuilding === 'k11')) {
        if (!e.repeat) this.toggleVehicleAutopilot();
        return;
      }
      if (k === 'g' && !this.drivingVehicle) { if (!e.repeat) this.giveGiftToNearbyNpc(); return; }
      if (k === 'j') { if (!e.repeat) this.toggleNpcCompanion(); return; }
      if (k === 'b') { if (!e.repeat) this.inviteNpcsToVehicle(false); return; }
      if (k === 'n') { if (!e.repeat) this.toggleNpcChauffeurDrive(); return; }
      if (k === 'k') { if (!e.repeat && this.callbacks.onToggleCommunityHub) this.callbacks.onToggleCommunityHub(); return; }
      if (k === 'h') { if (!e.repeat) this.toggleVehicleHeadlights(); return; }
      if (k === 'f' && this.drivingVehicle !== 'k11') {
        if (!e.repeat) {
          if (this.drivingVehicle) this.toggleVehicleHeadlights();
          else this.toggleFlashlight();
        }
        return;
      }
      if (k === 'c' && !this.drivingVehicle) { if (!e.repeat) this.toggleCrouch(); return; }
      if ((k === 'x' || k === ' ') && this.drivingVehicle && this.drivingVehicle !== 'k11') {
        if (!e.repeat) {
          this.audio.init();
          if (this.audio.playVehicleHorn) this.audio.playVehicleHorn(this.drivingVehicle);
        }
        e.preventDefault();
        return;
      }
      if (k === 'e' || (k === ' ' && this.drivingVehicle !== 'k11')) {
        if (!e.repeat && this.interact()) e.preventDefault();
        return;
      }
      if (['w', 'a', 's', 'd', 'shift', ' ', 'r', 'q', 'f', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.audio.init();
        this.keys.add(k);
        if (k === ' ' && this.drivingVehicle === 'k11') e.preventDefault();
      }
    });

    addListener(window, 'keyup', (e) => { this.keys.delete(e.key.toLowerCase()); });

    addListener(window, 'blur', () => {
      this.keys.clear();
      this.isDragging = false;
      this.k11ClimbInput = 0;
      this.vehJetClimbInput = 0;
      this.nfClimbInput = 0;
      this.setVirtualMove(0, 0, false);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
  }

  resize() {
    if (this.disposed || !this.renderer || !this.camera) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 1);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.adaptive?.onViewportResize) this.adaptive.onViewportResize();
    if (this.postfx) this.postfx.resize();
    this._forceDevLiteRender = true;
    if (this.map3d) this.map3d.resize(w, h);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    for (const [target, type, fn, opts] of this._boundListeners) {
      try {
        target.removeEventListener(type, fn, opts);
      } catch (_) {}
    }
    this._boundListeners.length = 0;
    this.keys.clear();
    this.isDragging = false;
    this.k11ClimbInput = 0;
    this.vehJetClimbInput = 0;
    this.nfClimbInput = 0;
    if (typeof document !== 'undefined' && document.pointerLockElement === this.renderer?.domElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (_) {}
    }
    this._disposeGpuPrewarmer();
    if (this.partnerApex?.dispose) this.partnerApex.dispose();
    if (this.remoteAiBridge?.disconnect) this.remoteAiBridge.disconnect();
    if (this.renoLegion?.dispose) this.renoLegion.dispose();
    if (this.colabOvermind?.dispose) this.colabOvermind.dispose();
    if (this.colabWildlife?.dispose) this.colabWildlife.dispose();
    if (this.colabVehicles?.dispose) this.colabVehicles.dispose();
    if (this.colabLlmBrain?.dispose) this.colabLlmBrain.dispose();
    if (this.adaptive?.dispose) this.adaptive.dispose();
    if (this.nullFire?.dispose) this.nullFire.dispose();
    if (this.postfx?.dispose) this.postfx.dispose();
    if (this.atmosphere?.dispose) this.atmosphere.dispose();
    if (this.terreno?.realEngine?.dispose) this.terreno.realEngine.dispose();
    if (this.audio?.dispose) this.audio.dispose();
    if (this.renderer) {
      try {
        if (this.renderer.domElement && this.renderer.domElement.parentNode) {
          this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
        }
        this.renderer.dispose();
      } catch (_) {}
    }
  }

  _classifyDoorAudioKind(door) {
    if (!door) return 'wood_swing';
    const id = String(door.id || '');
    if (door.isGarageGate || door.kind === 'rollup') return 'garage_rollup';
    if (door.kind === 'liftgate') return 'liftgate';
    if (door.isK11 || id.startsWith('DK11')) return 'k11_airlock';
    if (id.startsWith('DAM') || id.startsWith('DCT')) return 'armor_airlock';
    if (id.startsWith('DC-') || id.startsWith('DK-')) return 'vehicle';
    if (id.startsWith('DB') || id.startsWith('DS-')) return 'airtight';
    if (id.includes('-B') || id === 'D4-6' || id === 'D5-5' || id === 'D6-5' || id === 'DV2-1') return 'glass';
    if (door.kind === 'pocket') return 'shoji';
    return 'wood_swing';
  }

  _isPointInNullElevatorCab(x, z, floorIdx) {
    if (floorIdx !== 1 && floorIdx !== -40) return false;
    const C = NULL_ELEVATOR.cab;
    return x >= C.minX - 0.05 && x <= C.maxX + 0.05 && z >= C.minZ - 0.05 && z <= C.maxZ + 0.05;
  }

  _raycastInteractable(ndc = this.centerNDC, includeDoors = false) {
    if (this.drivingVehicle) return null;
    this.camera.updateMatrixWorld();
    if (this.house.elevator && (this.inElevator || this.nearElevator)) {
      this.house.elevator.cabGroup.updateMatrixWorld(true);
    }
    if (this.house.extElevator && (this.inExtElevator || this.nearExtElevator)) {
      this.house.extElevator.cabGroup.updateMatrixWorld(true);
    }
    if (this.house.nullElevator && (this.inNullElevator || this.nearNullElevator)) {
      this.house.nullElevator.cabGroup.updateMatrixWorld(true);
    }
    const hps = this.house.hyperPodSystem;
    if (hps) {
      if (this.inHyperHomeElv || this.nearHyperHomeElv || (this.currentFloor === -60 && hps.homeRoot?.visible)) {
        hps.homeRoot.updateMatrixWorld(true);
      }
      if (this.inHyperNullElv || this.nearHyperNullElv || (this.currentFloor === -60 && hps.nullRoot?.visible)) {
        hps.nullRoot.updateMatrixWorld(true);
      }
      if (this.inHyperPod || this.currentFloor === -60) hps.podRoot.updateMatrixWorld(true);
    }
    const px = this.playerPos.x;
    const pz = this.playerPos.z;
    const k11 = this.house.airshipK11;
    const nearK11 = Boolean(k11 && k11.pose && Math.hypot(px - k11.pose.cx, pz - k11.pose.cz) < 28.0);
    if (k11 && (this.activeBuilding === 'k11' || nearK11)) {
      k11.root.updateMatrixWorld(true);
    }
    const syncNearVeh = (v, key, rad = 20.0) => {
      if (v && v.root && (this.activeBuilding === key || (v.pose && Math.hypot(px - v.pose.cx, pz - v.pose.cz) < rad))) {
        v.root.updateMatrixWorld(true);
      }
    };
    syncNearVeh(this.house.armorCamper, 'armor', 22.0);
    syncNearVeh(this.house.camper, 'camper', 14.0);
    syncNearVeh(this.house.kei, 'kei', 10.0);
    syncNearVeh(this.house.towContainer, 'container', 14.0);
    const nf = this.house.nullForce;
    const nearNf = Boolean(nf && nf.pose && Math.hypot(px - nf.pose.cx, pz - nf.pose.cz) < 10.0 && (nf.altitudeAGL ?? 0) < 3.5);
    if (nf && nearNf) nf.root.updateMatrixWorld(true);

    const camPos = this.camera.position;
    const maxDist2 = 4.8 * 4.8;
    const targets = [];
    const props = this.house.interactiveProps;
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!(
        (p.isElevatorBtn && (this.inElevator || this.nearElevator))
        || (p.isExtElevatorBtn && (this.inExtElevator || this.nearExtElevator))
        || (p.isExtElevatorCall && p.floor === this.currentFloor)
        || (p.isNullElevatorBtn && (this.inNullElevator || this.nearNullElevator))
        || (p.isNullElevatorCall && p.floor === this.currentFloor)
        || (p.isHyperElevatorBtn && (
          (p.hyperElvKey === 'home' && (this.inHyperHomeElv || this.nearHyperHomeElv))
          || (p.hyperElvKey === 'null' && (this.inHyperNullElv || this.nearHyperNullElv))
        ))
        || (p.isHyperElevatorCall && p.floor === this.currentFloor)
        || ((p.isHyperPodLaunch || p.isHyperPodDoor || p.isHyperPodCall) && this.currentFloor === -60)
        || (p.isNullSiloBtn && (p.floor === this.currentFloor))
        || (p.isK11RefuelBtn && (p.floor === this.currentFloor))
        || (p.isK11Prop && this.activeBuilding === 'k11')
        || (p.isNullForceProp && nearNf && this.currentFloor === 1)
        || (!p.isNullForceProp && p.floor === this.currentFloor)
      )) continue;
      const m = p.mesh;
      if (!m) continue;
      m.getWorldPosition(_tmpWorldPos);
      const dx = _tmpWorldPos.x - camPos.x;
      const dy = _tmpWorldPos.y - camPos.y;
      const dz = _tmpWorldPos.z - camPos.z;
      if (dx * dx + dy * dy + dz * dz <= maxDist2) targets.push(m);
    }
    if (includeDoors) {
      const doors = this.house.interactiveDoors;
      for (let i = 0; i < doors.length; i++) {
        const d = doors[i];
        if (!(
          (d.isK11 && (this.activeBuilding === 'k11' || this.currentFloor === -40 || nearK11))
          || Math.abs(d.floor - this.currentFloor) <= 1
        )) continue;
        const m = d.mesh;
        if (!m) continue;
        m.getWorldPosition(_tmpWorldPos);
        const dx = _tmpWorldPos.x - camPos.x;
        const dy = _tmpWorldPos.y - camPos.y;
        const dz = _tmpWorldPos.z - camPos.z;
        if (dx * dx + dy * dy + dz * dz <= maxDist2) targets.push(m);
      }
    }
    if (targets.length === 0) return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    this.raycaster.far = (nearNf || this.inHyperPod) ? 4.8 : 3.6;
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    const hit0 = hits[0];
    const obj = hit0.object;
    if (obj.userData.propId) {
      const prop = this._propById.get(obj.userData.propId)
        || this.house.interactiveProps.find((p) => p.id === obj.userData.propId);
      if (prop) {
        let shortPrompt = prop.getLabel();
        const pid = String(prop.id || '');
        if (pid === 'camper_drive' || pid === 'kei_drive' || pid === 'armor_drive') shortPrompt = '運転';
        else if (pid === 'k11_pilot') shortPrompt = 'K-11 操縦';
        else if (pid === 'null_force_board') shortPrompt = 'null force に搭乗';
        else if (
          prop.isK11Prop || prop.isNullSiloBtn || prop.isK11RefuelBtn
          || prop.isNullElevatorBtn || prop.isNullElevatorCall || prop.isNullForceProp
          || prop.isHyperElevatorBtn || prop.isHyperElevatorCall
          || prop.isHyperPodLaunch || prop.isHyperPodDoor || prop.isHyperPodCall
          || pid === 'armor_shutter' || pid === 'armor_hitch' || pid === 'armor_hitch_cab'
          || pid.startsWith('b30') || pid.startsWith('b31') || pid.startsWith('lab_')
        ) {
          shortPrompt = prop.getLabel();
        } else if (!prop.isElevatorBtn && !prop.isElevatorCall && !prop.isExtElevatorBtn && !prop.isExtElevatorCall) {
          shortPrompt = prop.isOn ? '消灯' : '点灯';
        }
        return { kind: 'prop', item: prop, prompt: shortPrompt };
      }
    }
    if (obj.userData.doorId) {
      if (hit0.distance > 1.55) return null;
      const door = this._doorById.get(obj.userData.doorId)
        || this.house.interactiveDoors.find((d) => d.id === obj.userData.doorId);
      if (door) return { kind: 'door', item: door, prompt: door.isOpen ? '閉' : '開' };
    }
    return null;
  }

  _triggerInteractHit(hit) {
    if (!hit) return false;
    if (hit.kind === 'door') {
      hit.item.isOpen = !hit.item.isOpen;
      hit.item.autoHoldTimer = 1.2;
      this.audio.playDoor(this._classifyDoorAudioKind(hit.item), hit.item.isOpen);
      this.adaptive.markShadowsDirty();
    } else if (hit.kind === 'prop') {
      const pid = hit.item.id || '';
      if (pid === 'camper_drive') {
        this.toggleVehicleDrive('camper');
      } else if (pid === 'kei_drive') {
        this.toggleVehicleDrive('kei');
      } else if (pid === 'armor_drive') {
        this.toggleVehicleDrive('armor');
      } else if (pid === 'k11_pilot') {
        this.toggleK11Pilot(true);
      } else if (pid === 'null_force_board') {
        this.toggleNullForce(true);
      } else if (pid === 'k11_btn_silo' || hit.item.isNullSiloBtn) {
        this.toggleNullSilo();
      } else if (pid === 'k11_btn_call_rv') {
        this.summonCamperToK11('camper');
      } else if (pid === 'k11_btn_call_armor') {
        this.summonCamperToK11('armor');
      } else if (hit.item.isK11RefuelBtn) {
        this.refuelK11();
      } else if (hit.item.isHyperElevatorBtn && this.house.hyperPodSystem) {
        const elv = hit.item.hyperElvKey === 'null'
          ? this.house.hyperPodSystem.nullElevator
          : this.house.hyperPodSystem.homeElevator;
        if (elv) {
          if (hit.item.elvAction === 'open') elv.openDoorsNow();
          else if (hit.item.elvAction === 'close') elv.closeDoorsNow();
          else elv.selectFloor(hit.item.targetFloor);
          this.audio.playElevatorButton();
        }
      } else if (hit.item.isHyperElevatorCall && this.house.hyperPodSystem) {
        const elv = hit.item.hyperElvKey === 'null'
          ? this.house.hyperPodSystem.nullElevator
          : this.house.hyperPodSystem.homeElevator;
        if (elv) {
          elv.callToFloor(hit.item.callFloor);
          this.audio.playElevatorButton();
        }
      } else if (hit.item.isHyperPodLaunch && this.house.hyperPodSystem?.pod) {
        if (this.house.hyperPodSystem.pod.isMoving()) this.skipHyperPodApproach();
        else this.launchHyperPod();
        this.audio.playElevatorButton();
      } else if (hit.item.isHyperPodDoor && this.house.hyperPodSystem?.pod) {
        this.house.hyperPodSystem.pod.toggleDoor();
        this.audio.playElevatorButton();
      } else if (hit.item.isHyperPodCall && this.house.hyperPodSystem?.pod) {
        this.callHyperPodTo(hit.item.targetStation);
        this.audio.playElevatorButton();
      } else if (hit.item.isNullElevatorBtn && this.house.nullElevator) {
        if (hit.item.elvAction === 'open') this.house.nullElevator.openDoorsNow();
        else if (hit.item.elvAction === 'close') this.house.nullElevator.closeDoorsNow();
        else this.house.nullElevator.selectFloor(hit.item.targetFloor);
        this.audio.playElevatorButton();
      } else if (hit.item.isNullElevatorCall && this.house.nullElevator) {
        this.house.nullElevator.callToFloor(hit.item.callFloor);
        this.audio.playElevatorButton();
      } else if (pid === 'armor_shutter') {
        this.toggleArmorShutters();
      } else if (pid === 'armor_hitch' || pid === 'armor_hitch_cab') {
        this.toggleArmorHitch();
      } else if (hit.item.isExtElevatorBtn && this.house.extElevator) {
        if (hit.item.elvAction === 'open') this.house.extElevator.openDoorsNow();
        else if (hit.item.elvAction === 'close') this.house.extElevator.closeDoorsNow();
        else this.house.extElevator.selectFloor(hit.item.targetFloor);
        this.audio.playElevatorButton();
      } else if (hit.item.isExtElevatorCall && this.house.extElevator) {
        this.house.extElevator.callToFloor(hit.item.callFloor);
        this.audio.playElevatorButton();
      } else if (hit.item.isElevatorBtn || hit.item.isElevatorCall) {
        if (typeof hit.item.toggle === 'function') hit.item.toggle();
      } else {
        if (typeof hit.item.toggle === 'function') hit.item.toggle();
        const b3 = this.house.b3Thermal;
        const b4 = this.house.b4Lab;
        if (pid === 'b308_thermal_cmd' && b3) hit.item.isOn = Boolean(b3.thermalHighMode);
        else if (pid === 'b310_desk_cooling' && b3) hit.item.isOn = Boolean(b3.mildDeskBoost);
        else if (pid === 'b307_desk_lamp' && b3) hit.item.isOn = Boolean(b3.workLampDaylight);
        else if (pid === 'b307_washi_lantern' && b3) hit.item.isOn = Boolean(b3.workLanternOn);
        else if (pid === 'b311_priv_loyly' && b3) hit.item.isOn = Boolean(b3.privWarmMode);
        else if (pid === 'lab_uv_mode' && b4) hit.item.isOn = Boolean(b4.uvCovertMode);
        else if (pid === 'lab_containment' && b4) hit.item.isOn = Boolean(b4.containmentOverdrive);

        if (pid === 'b309_main_loyly' || pid === 'b311_priv_loyly') {
          this.audio.playSaunaLoyly(pid === 'b311_priv_loyly');
        } else if (pid === 'b308_thermal_cmd') {
          this.audio.playThermalConsole(hit.item.isOn);
        } else if (pid === 'b310_desk_cooling') {
          this.audio.playCoolingPlenum(hit.item.isOn);
        } else if (pid === 'lab_uv_mode') {
          this.audio.playLabUvMode(hit.item.isOn);
        } else if (pid === 'lab_containment') {
          this.audio.playLabContainment(hit.item.isOn);
        } else if (pid === 'fireplace_6f') {
          this.audio.playFireplaceToggle(hit.item.isOn);
        } else if (pid.includes('lantern')) {
          this.audio.playClick(hit.item.isOn, 'washi_lantern');
        } else {
          this.audio.playClick(hit.item.isOn, 'lamp');
        }
      }
    }
    if (navigator.vibrate) navigator.vibrate(12);
    return true;
  }

  _interactAimed() {
    const hit = this._raycastInteractable(this.centerNDC, false);
    return this._triggerInteractHit(hit);
  }

  _getBuildingAt(x, z) {
    if (this.drivingVehicle) return this.drivingVehicle;
    const py = this.floorY || 0;
    // Check Flagship Airship K-11 walkable 4.50×15.00×3.20m cabin FIRST (works at -40m, 0m, AND airborne!)
    if (this.house.airshipK11) {
      const k11 = this.house.airshipK11;
      const kl11 = worldToVehicleLocal3D(k11.pose, AIRSHIP_K11.cabin.outerWidth, AIRSHIP_K11.cabin.outerLength, x, py, z);
      const inK11Fp = kl11.lx >= 0.0 && kl11.lx <= AIRSHIP_K11.cabin.outerWidth && kl11.lz >= 0.0 && kl11.lz <= AIRSHIP_K11.cabin.outerLength;
      const k11FloorY = (k11.pose.y || 0) + AIRSHIP_K11.cabin.floorLocalY;
      if (inK11Fp && (this.activeBuilding === 'k11' || Math.abs(py - k11FloorY) < 2.2)) {
        return 'k11';
      }
    }
    if (this.currentFloor === -60) return this.inHyperPod ? 'hyper_pod' : 'hyper_station';
    if (this.currentFloor === -40) return 'null_hangar';
    if (this.currentFloor < 0) return 'main';
    if (this.activeFlight !== null) return this.activeStairBuilding;

    const cl = worldToVehicleLocal3D(this.house.camper.pose, CAMPER.width, CAMPER.length, x, py, z);
    const inCamperFootprint = cl.lx >= 0.0 && cl.lx <= CAMPER.width && cl.lz >= 0.0 && cl.lz <= CAMPER.length
      && (this.activeBuilding === 'camper' || Math.abs(cl.ly) < 4.5);
    const kl = worldToVehicleLocal3D(this.house.kei.pose, KEI.width, KEI.length, x, py, z);
    const inKeiFootprint = kl.lx >= 0.0 && kl.lx <= KEI.width && kl.lz >= 0.0 && kl.lz <= KEI.length
      && (this.activeBuilding === 'kei' || Math.abs(kl.ly) < 3.5);
    const al = worldToVehicleLocal3D(this.house.armorCamper.pose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, x, py, z);
    const inArmorFootprint = al.lx >= 0.0 && al.lx <= ARMOR_CAMPER.width && al.lz >= 0.0 && al.lz <= ARMOR_CAMPER.length
      && (this.activeBuilding === 'armor' || Math.abs(al.ly) < 4.8);
    const tl = worldToVehicleLocal3D(this.house.towContainer.pose, TOW_CONTAINER.width, TOW_CONTAINER.length, x, py, z);
    const inContainerFootprint = tl.lx >= 0.0 && tl.lx <= TOW_CONTAINER.width && tl.lz >= 0.0 && tl.lz <= TOW_CONTAINER.length
      && (this.activeBuilding === 'container' || Math.abs(tl.ly) < 4.5);

    if (this.currentFloor === 1) {
      if (inArmorFootprint) return 'armor';
      if (inContainerFootprint) return 'container';
      if (inKeiFootprint) return 'kei';
      if (inCamperFootprint) return 'camper';
      if (x >= GARAGE.originX && x <= GARAGE.originX + GARAGE.width && z >= GARAGE.originZ && z <= GARAGE.originZ + GARAGE.depth) {
        return 'garage';
      }
      if (x >= 0.0 && x <= 5.0 && z >= 0.0 && z <= 10.0) return 'main';
      if (x >= ANNEX.originX && x <= ANNEX.originX + ANNEX.width && z >= ANNEX.originZ && z <= ANNEX.originZ + ANNEX.depth) {
        return 'annex';
      }
      if (x >= STORAGE.originX && x <= STORAGE.originX + STORAGE.width && z >= STORAGE.originZ && z <= STORAGE.originZ + STORAGE.depth) {
        return 'storage';
      }
      const vh = queryVillageHouseAt(x, z);
      if (vh && !vh.onPorch) return 'village';
      return 'courtyard';
    }
    if (this.currentFloor === 2) {
      if (inCamperFootprint) return 'camper';
      if (x < -1.2) return 'annex';
      if (x > 5.5) return 'storage';
      return 'main';
    }
    if (this.currentFloor === 3 || this.currentFloor === 4) {
      return x < -1.2 ? 'annex' : 'main';
    }
    return 'main';
  }

  _computeDesiredEyeHeight(x, z) {
    if (this.drivingVehicle === 'k11') return 1.48;
    if (this.drivingVehicle === 'kei') return 1.04;
    if (this.drivingVehicle === 'camper') return 1.44;
    if (this.drivingVehicle === 'armor') return 1.54;
    if (this.inElevator || this.inExtElevator || this.inNullElevator || this.inHyperHomeElv || this.inHyperNullElv) {
      return this.crouching ? 1.04 : 1.56;
    }
    if (this.activeBuilding === 'hyper_pod' || this.activeBuilding === 'hyper_station') {
      return this.crouching ? 1.04 : 1.56;
    }
    if (this.activeBuilding === 'k11') return this.crouching ? 1.04 : 1.58;
    if (this.activeBuilding === 'null_hangar') return this.crouching ? 1.04 : 1.58;
    if (this.activeBuilding === 'kei' && this.currentFloor === 1) {
      return this.crouching ? 0.88 : 1.04;
    }
    if (this.activeBuilding === 'camper' && this.currentFloor === 2 && this.activeFlight === null) {
      return 0.76;
    }
    if (this.activeBuilding === 'camper' && this.currentFloor === 1 && !this.crouching) {
      return 1.54;
    }
    if (this.activeBuilding === 'armor' && !this.crouching) {
      return 1.56;
    }
    if (this.activeBuilding === 'container' && !this.crouching) {
      return 1.50;
    }

    let desiredEye = this.crouching ? 1.04 : 1.56;
    if (this.crouching) return desiredEye;

    if (this.currentFloor < 0) return desiredEye;

    if (this.activeBuilding === 'storage') {
      const sx = x - STORAGE.originX;
      const sz = z - STORAGE.originZ;
      if (sx >= -0.05 && sx <= STORAGE.width + 0.05 && sz >= -0.05 && sz <= STORAGE.depth + 0.05) {
        return 1.44;
      }
    }
    if (this.currentFloor === 0) {
      return 1.50;
    }
    // Main Tower Attic 6寸 gable ceiling ducking near eaves (full standing headroom inside ELV-EXT West Dormer!)
    if (this.currentFloor === HOUSE.atticFloor && this.activeFlight === null) {
      if (x <= 1.48 && z >= 0.35 && z <= 1.85) return desiredEye;
      const ceilClearance = getAtticCeilingY(x) - HOUSE.atticBaseY - 0.24;
      return Math.min(desiredEye, Math.max(0.95, ceilClearance));
    }
    if (this.currentFloor === 4 && this.activeBuilding === 'annex' && this.activeFlight === null) {
      const ceilClearance = getAnnexAtticCeilingY(x - ANNEX.originX) - ANNEX.atticBaseY - 0.24;
      return Math.min(desiredEye, Math.max(0.95, ceilClearance));
    }
    return desiredEye;
  }

  _isInSubterraneanCavern(x = this.playerPos.x, z = this.playerPos.z, y = this.floorY) {
    const sub = this.terreno?.subterranean;
    if (!sub || this.currentFloor !== 1) return false;
    const py = Number.isFinite(y) ? y : 0;
    if (sub.isDeepUnderground && sub.isDeepUnderground({ x, y: py, z })) return true;
    if (sub.evalSubterraneanElevation) {
      const hit = sub.evalSubterraneanElevation(x, z, py);
      if (hit && hit.inShaft && py < hit.surfaceY - 8.0) return true;
    }
    return false;
  }

  _computeFloorY(x, z) {
    if (this.inElevator && this.house.elevator) {
      return this.house.elevator.cabY;
    }
    if (this.inExtElevator && this.house.extElevator) {
      return this.house.extElevator.cabY;
    }
    if (this.inNullElevator && this.house.nullElevator) {
      return this.house.nullElevator.cabY;
    }
    if (this.inHyperHomeElv && this.house.hyperPodSystem?.homeElevator) {
      return this.house.hyperPodSystem.homeElevator.cabY;
    }
    if (this.inHyperNullElv && this.house.hyperPodSystem?.nullElevator) {
      return this.house.hyperPodSystem.nullElevator.cabY;
    }
    if (this.inHyperPod && this.house.hyperPodSystem?.pod) {
      const pod = this.house.hyperPodSystem.pod;
      return pod.y + pod.levLiftY + HYPER_POD.cabin.floorOffsetY;
    }
    if (this.house.airshipK11) {
      const k11 = this.house.airshipK11;
      const kl11 = this.worldToK11Local(x, z);
      const k11FloorY = evalTiltedCabinFloorY(
        k11.pose,
        AIRSHIP_K11.cabin.outerWidth,
        AIRSHIP_K11.cabin.outerLength,
        kl11.lx,
        AIRSHIP_K11.cabin.floorLocalY,
        kl11.lz,
      );
      const inK11 = kl11.lx >= 0.0 && kl11.lx <= AIRSHIP_K11.cabin.outerWidth && kl11.lz >= 0.0 && kl11.lz <= AIRSHIP_K11.cabin.outerLength;
      if (this.activeBuilding === 'k11' && inK11) {
        return k11FloorY;
      }
      if (Math.abs(this.floorY - k11.pose.y) < 2.2 || Math.abs(this.floorY - k11FloorY) < 2.2) {
        if (inK11) return k11FloorY;
        // Smooth West Hatch boarding step (DK11-W: lx -0.85..0.0, lz 12.8..14.4)
        if (kl11.lx >= -0.85 && kl11.lx < 0.0 && kl11.lz >= 12.8 && kl11.lz <= 14.4) {
          const t = Math.max(0, Math.min(1, (kl11.lx + 0.85) / 0.85));
          return k11.pose.y + AIRSHIP_K11.cabin.floorLocalY * t;
        }
        // Smooth Rear Deployable Airstair Ramp (DK11-R: lz 15.6..17.2, lx 1.6..3.2)
        if (kl11.lz > AIRSHIP_K11.cabin.outerLength && kl11.lz <= AIRSHIP_K11.cabin.outerLength + 1.65 && kl11.lx >= 1.60 && kl11.lx <= 3.20) {
          const t = Math.max(0, Math.min(1, (AIRSHIP_K11.cabin.outerLength + 1.65 - kl11.lz) / 1.65));
          return k11.pose.y + AIRSHIP_K11.cabin.floorLocalY * t;
        }
      }
    }
    if (this.onNullLift && this.house.nullErea) {
      return this.house.nullErea.silo.liftY;
    }
    if (this.activeFlight !== null) {
      if (this.activeFlight === 'st_b2') {
        const t = Math.max(0, Math.min(1, (z - STAIR_B1_B2.topZ) / (STAIR_B1_B2.bottomZ - STAIR_B1_B2.topZ)));
        return STAIR_B1_B2.topY + (STAIR_B1_B2.bottomY - STAIR_B1_B2.topY) * t;
      }
      if (this.activeFlight === 'st_b3') {
        const t = Math.max(0, Math.min(1, (z - STAIR_B2_B3.topZ) / (STAIR_B2_B3.bottomZ - STAIR_B2_B3.topZ)));
        return STAIR_B2_B3.topY + (STAIR_B2_B3.bottomY - STAIR_B2_B3.topY) * t;
      }
      if (this.activeStairBuilding === 'camper') {
        const cl = this.worldToCamperLocal(x, z);
        const st = CAMPER.stairLocal;
        const t = Math.max(0, Math.min(1, (cl.lz - st.bottomZ) / (st.topZ - st.bottomZ)));
        const localY = CAMPER.floor1WorldY + (CAMPER.loft2WorldY - CAMPER.floor1WorldY) * t;
        return evalTiltedCabinFloorY(this.house.camper.pose, CAMPER.width, CAMPER.length, cl.lx, localY, cl.lz);
      }
      if (this.activeStairBuilding === 'storage') {
        const ssb = STORAGE.stairWorld;
        const t = Math.max(0, Math.min(1, (ssb.bottomZ - z) / (ssb.bottomZ - ssb.topZ)));
        return 0.0 + STORAGE.floor2Y * t;
      }
      if (this.activeStairBuilding === 'annex') {
        const asb = ANNEX.stairWorld;
        const t = Math.max(0, Math.min(1, (asb.bottomZ - z) / (asb.bottomZ - asb.topZ)));
        const a0 = ANNEX_FLOORS[Math.max(0, this.activeFlight - 1)];
        const a1 = ANNEX_FLOORS[Math.min(ANNEX_FLOORS.length - 1, this.activeFlight)];
        return a0.baseY + (a1.baseY - a0.baseY) * t;
      }
      const sb = HOUSE.stairBox;
      const t = Math.max(0, Math.min(1, (sb.bottomZ - z) / (sb.bottomZ - sb.topZ)));
      const y0 = FLOORS[this.activeFlight].baseY;
      const y1 = FLOORS[this.activeFlight + 1].baseY;
      return y0 + (y1 - y0) * t;
    }

    if (this.currentFloor === -60 && this.house.hyperPodSystem) {
      const hps = this.house.hyperPodSystem;
      const pod = hps.pod;
      const st = z > 15000 ? HYPER_NULL_STATION : HYPER_HOME_STATION;
      const baseB60 = z > 15000 ? hps.nullB60Y : hps.homeB60Y;
      if (pod && Math.abs(z - pod.z) < 4.0 && x >= st.platform.screenDoorX - 0.1) {
        const podEdgeX = pod.x + HYPER_POD.cabin.minX;
        const stepT = Math.max(0, Math.min(1, (x - st.platform.screenDoorX) / Math.max(0.1, podEdgeX - st.platform.screenDoorX)));
        return baseB60 + (HYPER_POD.cabin.floorOffsetY + pod.levLiftY) * stepT;
      }
      return baseB60;
    }
    if (this.currentFloor === -40 && this.house.nullErea) {
      return this.house.nullErea.b40Y;
    }
    if (this.currentFloor === -3) {
      return FLOOR_B4F.baseY;
    }
    if (this.currentFloor === -2) {
      if (x > 1.75 && x <= 3.20 && z > 8.60 && z < 10.40) return FLOOR_B3F.baseY - 0.02;
      if (x >= 3.35 && x <= 5.35 && z >= 8.65 && z <= 12.15) return FLOOR_B3F.baseY - 0.03;
      if (x >= 7.60 && x <= 11.60 && z >= 3.85 && z <= 12.15) return FLOOR_B3F.baseY - 0.015;
      if (x >= 5.55 && x <= 7.35 && z >= 6.00 && z <= 12.15) return FLOOR_B3F.baseY - 0.01;
      return FLOOR_B3F.baseY;
    }
    if (this.currentFloor === -1) {
      return FLOOR_B2F.baseY;
    }

    const pyRef = this.floorY || 0;
    const camperPose = this.house.camper.pose;
    const keiPose = this.house.kei.pose;
    const armorPose = this.house.armorCamper.pose;
    const contPose = this.house.towContainer.pose;

    const cl = worldToVehicleLocal3D(camperPose, CAMPER.width, CAMPER.length, x, pyRef, z);
    const nearCamperY = this.activeBuilding === 'camper' || Math.abs(cl.ly) < 4.5;
    const inCamper = nearCamperY && cl.lx >= 0.0 && cl.lx <= CAMPER.width && cl.lz >= 0.0 && cl.lz <= CAMPER.length;
    const kl = worldToVehicleLocal3D(keiPose, KEI.width, KEI.length, x, pyRef, z);
    const nearKeiY = this.activeBuilding === 'kei' || Math.abs(kl.ly) < 3.5;
    const inKei = nearKeiY && kl.lx >= 0.0 && kl.lx <= KEI.width && kl.lz >= 0.0 && kl.lz <= KEI.length;
    const al = worldToVehicleLocal3D(armorPose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, x, pyRef, z);
    const nearArmorY = this.activeBuilding === 'armor' || Math.abs(al.ly) < 4.8;
    const inArmor = nearArmorY && al.lx >= 0.0 && al.lx <= ARMOR_CAMPER.width && al.lz >= 0.0 && al.lz <= ARMOR_CAMPER.length;
    const tl = worldToVehicleLocal3D(contPose, TOW_CONTAINER.width, TOW_CONTAINER.length, x, pyRef, z);
    const nearContY = this.activeBuilding === 'container' || Math.abs(tl.ly) < 4.5;
    const inCont = nearContY && tl.lx >= 0.0 && tl.lx <= TOW_CONTAINER.width && tl.lz >= 0.0 && tl.lz <= TOW_CONTAINER.length;

    const baseY = getFloorByPhysicalIndex(this.currentFloor).baseY;
    if (this.currentFloor === 1) {
      if (inArmor) return evalTiltedCabinFloorY(armorPose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, al.lx, ARMOR_CAMPER.floorWorldY, al.lz);
      // Smooth steel boarding steps up into ARMOR-155 side airlock DAM-1 & rear hatch DAM-R!
      if (nearArmorY && al.lx >= -0.62 && al.lx < 0.0 && al.lz >= 13.75 && al.lz <= 15.05) {
        const t = Math.max(0, Math.min(1, (al.lx + 0.62) / 0.62));
        return evalTiltedCabinFloorY(armorPose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, al.lx, -0.32 + (ARMOR_CAMPER.floorWorldY + 0.32) * t, al.lz);
      }
      if (nearArmorY && al.lz > ARMOR_CAMPER.length && al.lz <= ARMOR_CAMPER.length + 0.60 && al.lx >= 0.90 && al.lx <= 2.20) {
        const t = Math.max(0, Math.min(1, (ARMOR_CAMPER.length + 0.60 - al.lz) / 0.60));
        return evalTiltedCabinFloorY(armorPose, ARMOR_CAMPER.width, ARMOR_CAMPER.length, al.lx, -0.32 + (ARMOR_CAMPER.floorWorldY + 0.32) * t, al.lz);
      }
      if (inCont) return evalTiltedCabinFloorY(contPose, TOW_CONTAINER.width, TOW_CONTAINER.length, tl.lx, TOW_CONTAINER.floorWorldY, tl.lz);
      if (nearContY && tl.lz > TOW_CONTAINER.length && tl.lz <= TOW_CONTAINER.length + 0.55 && tl.lx >= 0.25 && tl.lx <= 1.75) {
        const t = Math.max(0, Math.min(1, (TOW_CONTAINER.length + 0.55 - tl.lz) / 0.55));
        return evalTiltedCabinFloorY(contPose, TOW_CONTAINER.width, TOW_CONTAINER.length, tl.lx, -0.32 + (TOW_CONTAINER.floorWorldY + 0.32) * t, tl.lz);
      }
      if (inKei) return evalTiltedCabinFloorY(keiPose, KEI.width, KEI.length, kl.lx, KEI.floorWorldY, kl.lz);
      if (nearKeiY && kl.lx >= -0.32 && kl.lx < 0.0 && kl.lz >= 1.20 && kl.lz <= 2.10) {
        const t = Math.max(0, Math.min(1, (kl.lx + 0.32) / 0.32));
        return evalTiltedCabinFloorY(keiPose, KEI.width, KEI.length, kl.lx, -0.18 + (KEI.floorWorldY + 0.18) * t, kl.lz);
      }
      if (nearKeiY && kl.lz > KEI.length && kl.lz <= KEI.length + 0.36 && kl.lx >= 0.12 && kl.lx <= 1.36) {
        const t = Math.max(0, Math.min(1, (KEI.length + 0.36 - kl.lz) / 0.36));
        return evalTiltedCabinFloorY(keiPose, KEI.width, KEI.length, kl.lx, -0.18 + (KEI.floorWorldY + 0.18) * t, kl.lz);
      }
      if (inCamper) {
        const localY = (cl.lx < 1.03 && cl.lz > 3.69 && cl.lz < 5.25) ? CAMPER.floor1WorldY - 0.02 : CAMPER.floor1WorldY;
        return evalTiltedCabinFloorY(camperPose, CAMPER.width, CAMPER.length, cl.lx, localY, cl.lz);
      }
      if (nearCamperY && cl.lx >= -0.36 && cl.lx < 0.0 && cl.lz >= 2.15 && cl.lz <= 2.82) {
        const stepT = Math.max(0, Math.min(1, (cl.lx + 0.36) / 0.36));
        return evalTiltedCabinFloorY(camperPose, CAMPER.width, CAMPER.length, cl.lx, -0.18 + (CAMPER.floor1WorldY + 0.18) * stepT, cl.lz);
      }
      // Smooth granite landing step leading into Exterior Attic Elevator (ELV-EXT) West door!
      if (x >= -2.30 && x <= -1.42 && z >= 0.45 && z <= 1.75) {
        const t = Math.max(0, Math.min(1, (x + 2.30) / 0.88));
        return -0.18 + 0.18 * t;
      }
      // Hyper-Pod 60m Express Elevator Surface Pavilions & NULL 100m Connecting Walkway
      if (this.house.hyperPodSystem) {
        const hps = this.house.hyperPodSystem;
        const hpv = HYPER_HOME_STATION.pavilion;
        if (x >= hpv.minX - 0.4 && x <= hpv.maxX + 4.4 && z >= hpv.minZ - 0.4 && z <= hpv.maxZ + 0.4) {
          return hps.homeGroundY;
        }
        const npv = HYPER_NULL_STATION.pavilion;
        if (x >= npv.minX - 0.4 && x <= -47.5 && z >= npv.minZ - 0.4 && z <= npv.maxZ + 0.4) {
          return hps.nullGroundY;
        }
      }
      // NULL EREA Surface Titanium Launch Apron & Raised Silo Deck
      if (this.house.nullErea) {
        const ap = NULL_EREA.apron;
        if (x >= ap.minX && x <= ap.maxX && z >= ap.minZ && z <= ap.maxZ) {
          return this.house.nullErea.groundY + 0.03;
        }
      }
      // Giant 10×20m Steel Vehicle Warehouse (GARAGE-200) level epoxy floor
      if (x >= GARAGE.originX && x <= GARAGE.originX + GARAGE.width && z >= GARAGE.originZ && z <= GARAGE.originZ + GARAGE.depth) {
        return GARAGE.floorY;
      }
      if (x >= 0.0 && x <= 5.0 && z >= 0.0 && z <= 10.0) {
        if (x < 2.15 && z < 1.35) return -0.12;
        if (x > 3.44 && z > 8.44) return 0.32;
        return 0.0;
      }
      const lx = x - ANNEX.originX;
      const lz = z - ANNEX.originZ;
      if (lx >= 0.0 && lx <= ANNEX.width && lz >= 0.0 && lz <= ANNEX.depth) {
        if (lx >= 2.85 && lz <= 1.65) return -0.10;
        return 0.0;
      }
      const sx = x - STORAGE.originX;
      const sz = z - STORAGE.originZ;
      if (sx >= 0.0 && sx <= STORAGE.width && sz >= 0.0 && sz <= STORAGE.depth) {
        return 0.0;
      }
      const vh = queryVillageHouseAt(x, z);
      if (vh) return vh.floorY;
      if (this.terreno) {
        // Seamless Natural Subterranean Cavern Descent down to -1,900m ASL!
        if (this.terreno.subterranean && this.terreno.subterranean.evalSubterraneanElevation) {
          const subHit = this.terreno.subterranean.evalSubterraneanElevation(x, z, this.floorY);
          if (subHit && Number.isFinite(subHit.floorY) && subHit.floorY < subHit.surfaceY - 0.01) {
            return subHit.floorY;
          }
        }
        const groundY = this.terreno.getHeightAt(x, z);
        if (isInsideVillagePaving(x, z)) {
          return groundY + 0.05;
        }
        const dComp = Math.hypot(x - TERRENO_WORLD.compoundCenterX, z - TERRENO_WORLD.compoundCenterZ);
        // Smooth level transition around expanded garage apron too!
        const nearGarage = x >= 9.5 && x <= 24.5 && z >= -15.5 && z <= 19.5;
        if (nearGarage) return GARAGE.floorY;
        const yardLift = dComp < 20.0 ? 0.17 : (dComp < 34.0 ? 0.17 - 0.15 * ((dComp - 20.0) / 14.0) : 0.02);
        return groundY + yardLift;
      }
      return -0.18;
    }
    if (this.currentFloor === 2) {
      if (inCamper || this.activeBuilding === 'camper') {
        return evalTiltedCabinFloorY(camperPose, CAMPER.width, CAMPER.length, cl.lx, CAMPER.loft2WorldY, cl.lz);
      }
      if (x > 5.5) return STORAGE.floor2Y;
      if (x < -1.2) return baseY;
      if (x > 3.55 && z > 3.50 && z < 5.95) return baseY - 0.02;
      return baseY;
    }
    if (this.currentFloor === 3) {
      if (x < -1.2) {
        const lx = x - ANNEX.originX;
        const lz = z - ANNEX.originZ;
        if (lz < 0.05 || lz > 7.95 || lx < 0.05) return baseY - 0.04;
      }
      return baseY;
    }
    if (this.currentFloor === 4) {
      if (x >= -1.2 && z > 9.95) return baseY - 0.04;
      return baseY;
    }
    if (this.currentFloor === 5) {
      if (x > 3.55 && z > 3.50 && z < 5.95) return baseY - 0.02;
      if (x < 0.05 && z >= 6.15 && z <= 8.85) return baseY - 0.04;
      return baseY;
    }
    if (this.currentFloor === 6) {
      if (z > 9.95) return baseY - 0.04;
      return baseY;
    }
    return baseY;
  }

  _getSurfaceMaterial(x, z) {
    if (this.inElevator || this.inExtElevator || this.inNullElevator || this.inHyperHomeElv || this.inHyperNullElv || this.onNullLift) return 'metal';
    if (this.currentFloor === -60 || this.activeBuilding === 'hyper_pod' || this.activeBuilding === 'hyper_station') return 'tile';
    if (this.activeBuilding === 'k11') return 'wood';
    if (this.currentFloor === -40 || this.activeBuilding === 'null_hangar') return 'metal';
    if (this.activeFlight !== null) {
      if (this.activeFlight === 'st_b2' || this.activeFlight === 'st_b3') return 'tile';
      if (this.activeStairBuilding === 'storage') return 'metal';
      return this.activeStairBuilding === 'main' && this.activeFlight === 0 ? 'tile' : 'wood';
    }
    if (this.currentFloor === -3) return 'tile';
    if (this.currentFloor === -1) {
      return z < 2.85 ? 'tile' : 'wood';
    }
    if (this.currentFloor === -2) {
      if (x < 0.0 && z >= 4.60 && z <= 8.60) return 'wood';
      if (x >= 3.35 && x <= 5.05 && z >= 6.00 && z <= 8.50) return 'wood';
      if (x >= 3.35 && x <= 6.35 && z >= 3.85 && z <= 5.85) return 'wood';
      if (x > 3.25 || z < 3.60 || z > 16.15 || (x > 1.70 && z >= 8.55 && z <= 12.15)) return 'wet_stone';
      return 'wood';
    }
    if (this.activeBuilding === 'garage') return 'tile';
    if (this.activeBuilding === 'container') return 'wood';
    if (this.activeBuilding === 'armor') {
      const al = this.worldToArmorLocal(x, z);
      return al.lz > 13.45 ? 'metal' : 'wood';
    }
    if (this.activeBuilding === 'kei') return 'metal';
    if (this.activeBuilding === 'camper') {
      const cl = this.worldToCamperLocal(x, z);
      if (this.currentFloor === 2) return cl.lz < 2.17 || cl.lz > 5.25 ? 'tatami' : 'wood';
      if (cl.lz < 1.25 || (cl.lx < 1.03 && cl.lz > 2.85) || (cl.lx > 1.67 && cl.lz > 2.85 && cl.lz < 6.05)) return 'tile';
      return 'wood';
    }
    if (this.currentFloor === 0) return 'tile';
    if (this.currentFloor === 1) {
      if (x >= 0.0 && x <= 5.0 && z >= 0.0 && z <= 10.0) {
        if (x > 3.44 && z > 8.44) return 'tatami';
        if ((x < 2.15 && z < 1.35) || (x > 2.20 && z < 5.25)) return 'tile';
        return 'wood';
      }
      const lx = x - ANNEX.originX;
      const lz = z - ANNEX.originZ;
      if (lx >= 0.0 && lx <= ANNEX.width && lz >= 0.0 && lz <= ANNEX.depth) {
        if (lz < 2.15 || (lx > 2.80 && lz < 4.00)) return 'tile';
        return 'wood';
      }
      const sx = x - STORAGE.originX;
      const sz = z - STORAGE.originZ;
      if (sx >= 0.0 && sx <= STORAGE.width && sz >= 0.0 && sz <= STORAGE.depth) {
        return 'metal';
      }
      const vh = queryVillageHouseAt(x, z);
      if (vh) return vh.surface;
      if (isInVillagePrecinct(x, z) && isInsideVillagePaving(x, z)) return 'tile';
      // Outdoors in TERRENO wilderness: distinguish ALL 11 outdoor surfaces (Bridges, Water, Alpine Snow,
      // Asphalt, Gravel, River Sand, Mud, Autumn Leaves, Mossy Cedar Floor, Grass & Earth)!
      if (this.terreno) {
        const bHit = this.terreno.queryBridgeAt ? this.terreno.queryBridgeAt(x, z, 0.0) : null;
        if (bHit && bHit.onBridge) return 'bridge';
        const terrY = this.terreno.getTerrainHeightAt ? this.terreno.getTerrainHeightAt(x, z) : this.terreno.getHeightAt(x, z);
        const asl = TERRENO_WORLD.baseElevationASL + terrY;
        const rv = evalMainRiver(z);
        const distRiv = Math.abs(x - rv.x);
        if (distRiv < rv.halfWidth * 1.15 && rv.waterY - terrY > 0.04) return 'water';
        const trib = evalClosestTributary(x, z);
        if (trib && trib.dist < trib.width * 0.45) return 'water';
        if (asl > 960) return 'snow';
        const rq = this.terreno.geomorph?.roadIndex ? this.terreno.geomorph.roadIndex.queryDist(x, z) : null;
        if (rq && rq.dist < (rq.width || 8.0) * 0.56) {
          return (rq.width || 8.0) >= 9.0 ? 'asphalt' : 'gravel';
        }
        const stormWet = this.terreno.storm ? this.terreno.storm.getIntensity() : 0;
        if (distRiv < rv.halfWidth * 1.38 + 3.0) {
          return stormWet > 0.25 ? 'mud' : 'sand';
        }
        const rw = evalRegionWeights(x, z);
        if (rw.wetland > 0.42 || (stormWet > 0.35 && rw.valley > 0.45)) return 'mud';
        if (rw.meadow > 0.34 || Math.hypot(x - 1.5, z - 3.5) < 28.0) return 'grass';
        if (rw.hills > 0.32 || rw.plateau > 0.34) return 'leaves';
        if (rw.valley > 0.42) return 'moss';
      }
      return 'earth';
    }
    if (this.currentFloor === 2) {
      if (x > 5.5) return 'tile';
      if (x < -1.2) {
        const lx = x - ANNEX.originX;
        const lz = z - ANNEX.originZ;
        if (lx > 2.50 && lz > 2.30 && lz < 5.55) return 'tatami';
        return 'wood';
      }
      if (x > 2.20 && z > 3.50 && z < 5.95) return 'tile';
      if (x > 2.20 && z < 3.50) return 'tatami';
      return 'wood';
    }
    if (this.currentFloor === 3) {
      if (x < -1.2) {
        const lx = x - ANNEX.originX;
        const lz = z - ANNEX.originZ;
        if ((lx < 2.15 && lz < 1.50) || (lx > 2.20 && lz > 3.60 && lz < 5.00)) return 'tatami';
        return 'wood';
      }
      if (x > 2.20 && z < 3.50) return 'tatami';
      if (x > 2.20 && x < 3.50 && z > 3.50 && z < 5.95) return 'tile';
      return 'wood';
    }
    if (this.currentFloor === 4) {
      if (x < -1.2) {
        const lx = x - ANNEX.originX;
        const lz = z - ANNEX.originZ;
        if (lx > 2.40 && lz > 5.60) return 'tatami';
        return 'wood';
      }
      if (x < 2.15 && z < 1.55) return 'tatami';
      return 'wood';
    }
    if (this.currentFloor === 5) {
      if (x < 0.05) return 'wood';
      if (x < 2.20 && z < 6.00) return 'tile';
      if (x > 3.55 && z > 3.50 && z < 5.95) return 'tile';
      if (x > 2.55 && z > 6.00) return 'tile';
      return 'wood';
    }
    if (this.currentFloor === 6) {
      if (x > 2.50 && x < 4.60 && z > 0.40 && z < 3.20) return 'tatami';
      if (x > 2.20 && z > 3.50 && z < 5.95) return 'tile';
      return 'wood';
    }
    if (x > 1.30 && x < 3.70 && z > 6.15 && z < 8.75) return 'tatami';
    return 'wood';
  }

  _collidesInCamperLocal(lx, lz, level) {
    const r = this.playerRadius;
    const r2 = r * r;
    const cols = this.house.camper.localCollidersByLevel[level] || [];
    for (let i = 0; i < cols.length; i++) {
      const b = cols[i];
      const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
      const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
      if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
    }
    const doors = this.house.interactiveDoors;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.isCamper && d.floor === level && d.progress < 0.55) {
        const b = d.collider;
        const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
        const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
        if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
      }
    }
    return false;
  }

  _collidesInKeiLocal(lx, lz) {
    const r = this.playerRadius;
    const r2 = r * r;
    const cols = this.house.kei.localColliders || [];
    for (let i = 0; i < cols.length; i++) {
      const b = cols[i];
      const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
      const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
      if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
    }
    const doors = this.house.interactiveDoors;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.isKei && d.progress < 0.55) {
        const b = d.collider;
        const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
        const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
        if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
      }
    }
    return false;
  }

  _collidesInArmorLocal(lx, lz) {
    const r = this.playerRadius;
    const r2 = r * r;
    const cols = this.house.armorCamper.localColliders || [];
    for (let i = 0; i < cols.length; i++) {
      const b = cols[i];
      const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
      const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
      if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
    }
    const doors = this.house.interactiveDoors;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.isArmor && d.progress < 0.55) {
        const b = d.collider;
        const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
        const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
        if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
      }
    }
    return false;
  }

  _collidesInContainerLocal(lx, lz) {
    const r = this.playerRadius;
    const r2 = r * r;
    const cols = this.house.towContainer.localColliders || [];
    for (let i = 0; i < cols.length; i++) {
      const b = cols[i];
      const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
      const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
      if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
    }
    const doors = this.house.interactiveDoors;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.isContainer && d.progress < 0.55) {
        const b = d.collider;
        const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
        const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
        if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
      }
    }
    return false;
  }

  _collidesInK11Local(lx, lz) {
    const k11 = this.house.airshipK11;
    if (!k11) return false;
    const r = this.playerRadius;
    const r2 = r * r;
    const cols = k11.localColliders || [];
    for (let i = 0; i < cols.length; i++) {
      const b = cols[i];
      const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
      const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
      if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
    }
    const airborneSeal = !k11.dockedInSilo && k11.altitudeAGL > 2.2;
    const doors = this.house.interactiveDoors;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.isK11 && (d.progress < 0.55 || (airborneSeal && d.isExteriorAirlock))) {
        const b = d.collider;
        const cx = lx < b.minX ? b.minX : (lx > b.maxX ? b.maxX : lx);
        const cz = lz < b.minZ ? b.minZ : (lz > b.maxZ ? b.maxZ : lz);
        if ((lx - cx) * (lx - cx) + (lz - cz) * (lz - cz) < r2) return true;
      }
    }
    return false;
  }

  _collidesAt(x, z, stepMeta = null) {
    const r = this.playerRadius;
    const r2 = r * r;

    // Airborne / Riding Inside Airship K-11: strictly keep player safely inside 4.50×15.00×3.20m cabin!
    if (this.activeBuilding === 'k11' && this.house.airshipK11) {
      const k11 = this.house.airshipK11;
      const airborneSeal = !k11.dockedInSilo && k11.altitudeAGL > 2.2;
      const kl11 = this.worldToK11Local(x, z);
      if (airborneSeal) {
        if (kl11.lx < AIRSHIP_K11.cabin.minX + r || kl11.lx > AIRSHIP_K11.cabin.maxX - r || kl11.lz < AIRSHIP_K11.cabin.minZ + r || kl11.lz > AIRSHIP_K11.cabin.maxZ - r) {
          return true;
        }
        return this._collidesInK11Local(kl11.lx, kl11.lz);
      }
    }

    // Active Mega-Lift Mid-Shaft Safety Containment (enforced across BOTH -40 and 1 floor transitions!)
    if (this.onNullLift && this.house.nullErea?.silo && this.activeBuilding !== 'k11') {
      const silo = this.house.nullErea.silo;
      if (silo.liftProgress > 0.06 && silo.liftProgress < 0.94) {
        const sa = NULL_EREA.siloAperture;
        if (x < sa.minX + 0.65 || x > sa.maxX - 0.65 || z < sa.minZ + 0.85 || z > sa.maxZ - 0.85) {
          return true;
        }
      }
    }

    if (this.activeFlight !== null) {
      if (this.activeFlight === 'st_b2') {
        if (x < STAIR_B1_B2.minX + r || x > STAIR_B1_B2.maxX - r) return true;
        return false;
      }
      if (this.activeFlight === 'st_b3') {
        if (x < STAIR_B2_B3.minX + r || x > STAIR_B2_B3.maxX - r) return true;
        return false;
      }
      if (this.activeStairBuilding === 'camper') {
        const cl = this.worldToCamperLocal(x, z);
        const st = CAMPER.stairLocal;
        if (cl.lx < st.minX + r || cl.lx > st.maxX - r) return true;
        return false;
      }
      const sb = this.activeStairBuilding === 'storage'
        ? STORAGE.stairWorld
        : (this.activeStairBuilding === 'annex' ? ANNEX.stairWorld : HOUSE.stairBox);
      if (x < sb.minX + r || x > sb.maxX - r) return true;
      return false;
    }

    // Dynamic Mechanical Safety Door Interlock & Infrared Light-Curtain Re-Open for ELV-1 Mk2 (floors B4F..1F)
    if (this.currentFloor <= 1 && this.currentFloor > -40 && this.house.elevator) {
      const elv = this.house.elevator;
      const elvMoving = elv.phase === 'RUNNING' || elv.phase === 'RELEVELING' || elv.phase === 'BRAKE_RELEASE';
      const doorPassable = elv.currentStopFloor === this.currentFloor && !elvMoving && elv.doorProgress > 0.62;
      if (!doorPassable) {
        const bx1 = 3.16; const bx2 = 3.36; const bz1 = 1.24; const bz2 = 2.26;
        const cx = x < bx1 ? bx1 : (x > bx2 ? bx2 : x);
        const cz = z < bz1 ? bz1 : (z > bz2 ? bz2 : z);
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r2) {
          if (elv.currentStopFloor === this.currentFloor && elv.phase === 'DOOR_CLOSING' && elv.doorProgress > 0.15) {
            elv.triggerSafetyReopen();
          }
          return true;
        }
      }
      if (this.inElevator) {
        const C = ELEVATOR.cab;
        if (x > C.maxX - r || z < C.minZ + r || z > C.maxZ - r) return true;
        const inDoorOpeningZ = z >= ELEVATOR.door.minZ + r * 0.7 && z <= ELEVATOR.door.maxZ - r * 0.7;
        if (x < C.minX + r && (!doorPassable || !inDoorOpeningZ)) return true;
      }
    }

    // Dynamic Safety Door Interlock for Exterior Attic Express Elevator (ELV-EXT: 1F West <-> RF East!)
    if ((this.currentFloor === 1 || this.currentFloor === 7) && this.house.extElevator) {
      const ext = this.house.extElevator;
      const extDoorPassable = ext.currentStopFloor === this.currentFloor && ext.phase !== 'RUNNING' && ext.doorProgress > 0.60;
      const C = EXT_ELEVATOR.cab;
      if (!extDoorPassable) {
        const bx1 = this.currentFloor === 1 ? -1.58 : -0.14;
        const bx2 = this.currentFloor === 1 ? -1.40 : 0.06;
        const bz1 = 0.62; const bz2 = 1.58;
        const cx = x < bx1 ? bx1 : (x > bx2 ? bx2 : x);
        const cz = z < bz1 ? bz1 : (z > bz2 ? bz2 : z);
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r2) return true;
      }
      if (this.inExtElevator) {
        if (z < C.minZ + r || z > C.maxZ - r) return true;
        const inDoorZ = z >= 0.65 + r * 0.5 && z <= 1.55 - r * 0.5;
        if (this.currentFloor === 1) {
          if (x > C.maxX - r) return true;
          if (x < C.minX + r && (!extDoorPassable || !inDoorZ)) return true;
        } else {
          if (x < C.minX + r) return true;
          if (x > C.maxX - r && (!extDoorPassable || !inDoorZ)) return true;
        }
      }
    }

    // Dynamic Safety Door Interlock for NULL EREA 40m High-Speed Elevator (ELV-NULL: GL 0m <-> B40F -40m!)
    if ((this.currentFloor === 1 || this.currentFloor === -40) && this.house.nullElevator) {
      const ne = this.house.nullElevator;
      const neDoorPassable = ne.currentStopFloor === this.currentFloor && ne.phase !== 'RUNNING' && ne.doorProgress > 0.60;
      const C = NULL_ELEVATOR.cab;
      const D = NULL_ELEVATOR.door;
      if (!neDoorPassable) {
        const bx1 = D.x - 0.14; const bx2 = D.x + 0.16;
        const cx = x < bx1 ? bx1 : (x > bx2 ? bx2 : x);
        const cz = z < D.minZ ? D.minZ : (z > D.maxZ ? D.maxZ : z);
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r2) return true;
      }
      if (this.inNullElevator) {
        if (x < C.minX + r || z < C.minZ + r || z > C.maxZ - r) return true;
        const inDoorZ = z >= D.minZ + r * 0.5 && z <= D.maxZ - r * 0.5;
        if (x > C.maxX - r && (!neDoorPassable || !inDoorZ)) return true;
      }
    }

    // Dynamic Safety Door Interlock for BOTH 60m High-Speed Elevators (ELV-HYPER-HOME & ELV-HYPER-NULL!)
    if ((this.currentFloor === 1 || this.currentFloor === -60) && this.house.hyperPodSystem) {
      const hps = this.house.hyperPodSystem;
      const elvPairs = [
        { elv: hps.homeElevator, spec: HYPER_HOME_STATION, inside: this.inHyperHomeElv },
        { elv: hps.nullElevator, spec: HYPER_NULL_STATION, inside: this.inHyperNullElv },
      ];
      for (let i = 0; i < elvPairs.length; i++) {
        const { elv, spec, inside } = elvPairs[i];
        if (!elv) continue;
        if (!inside && Math.abs(z - spec.cz) > 40.0) continue;
        const doorPassable = elv.currentStopFloor === this.currentFloor && elv.phase !== 'RUNNING' && elv.doorProgress > 0.58;
        const C = spec.cab;
        const D = spec.door;
        if (!doorPassable) {
          const bx1 = D.x - 0.14; const bx2 = D.x + 0.18;
          const cx = x < bx1 ? bx1 : (x > bx2 ? bx2 : x);
          const cz = z < D.minZ ? D.minZ : (z > D.maxZ ? D.maxZ : z);
          if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r2) return true;
        }
        if (inside) {
          if (x < C.minX + r || z < C.minZ + r || z > C.maxZ - r) return true;
          const inDoorZ = z >= D.minZ + r * 0.5 && z <= D.maxZ - r * 0.5;
          if (x > C.maxX - r && (!doorPassable || !inDoorZ)) return true;
        }
      }
    }

    const inSubCavern = this.currentFloor === 1 && this._isInSubterraneanCavern(x, z, this.floorY);

    if (this.currentFloor === -60 && this.house.hyperPodSystem) {
      const pod = this.house.hyperPodSystem.pod;
      const PC = HYPER_POD.cabin;
      const PD = HYPER_POD.door;
      if (this.inHyperPod && pod) {
        const canExit = pod.canBoard();
        const inDoorZ = z >= pod.z + PD.minZ + r * 0.5 && z <= pod.z + PD.maxZ - r * 0.5;
        if (x > pod.x + PC.maxX - r || z < pod.z + PC.minZ + r || z > pod.z + PC.maxZ - r) return true;
        if (x < pod.x + PC.minX + r && (!canExit || !inDoorZ)) return true;
        // Front/rear control console pedestals inside pod (avoid stepping inside console)
        if (Math.abs(x - pod.x) < 0.68 && (z > pod.z + PC.maxZ - 0.85 || z < pod.z + PC.minZ + 0.85)) return true;
        return false;
      }
      const isNullSide = z > 15000;
      const st = isNullSide ? HYPER_NULL_STATION : HYPER_HOME_STATION;
      const PL = st.platform;
      const S = st.shaft;
      const podHere = Boolean(pod && pod.canBoard() && (isNullSide ? pod.isDockedAtNull() : pod.isDockedAtHome()));
      const inGateZ = z >= PL.screenDoorMinZ + r * 0.5 && z <= PL.screenDoorMaxZ - r * 0.5;
      if (x < S.minX + r || z < PL.minZ + r || z > PL.maxZ - r) return true;
      if (x > PL.screenDoorX - r) {
        if (!podHere || !inGateZ) return true;
        // Allow stepping across threshold directly into pod cabin interior!
        if (x > pod.x + PC.maxX - r) return true;
      }
    } else if (this.currentFloor === -40) {
      if (x < -26.2 || x > 23.5 - r || z < 29883.0 + r || z > 29937.0 - r) return true;
      const silo = this.house.nullErea ? this.house.nullErea.silo : null;
      const sa = NULL_EREA.siloAperture;
      // When lift has left -40m, keep players standing on the hangar gallery safely behind the yellow pit railings!
      if (silo && silo.liftProgress > 0.06 && !this.onNullLift && this.activeBuilding !== 'k11') {
        if (x > sa.minX - 0.45 && x < sa.maxX + 0.45 && z > sa.minZ - 0.35 && z < sa.maxZ + 0.35) {
          return true;
        }
      }
      // Airship K-11 local cabin collision when docked at -40m!
      if (this.house.airshipK11 && this.house.airshipK11.dockedInSilo) {
        const kl11 = this.worldToK11Local(x, z);
        if (kl11.lx >= -r - 0.15 && kl11.lx <= AIRSHIP_K11.cabin.outerWidth + r + 0.15 && kl11.lz >= -r - 0.15 && kl11.lz <= AIRSHIP_K11.cabin.outerLength + r + 0.15) {
          if (this._collidesInK11Local(kl11.lx, kl11.lz)) return true;
        }
      }
    } else if (this.currentFloor === -3) {
      if (x < 0.55 + r * 0.5 || x > 4.75 || z < 0.85 + r * 0.5 || z > 16.35 - r * 0.5) return true;
    } else if (this.currentFloor === -2) {
      if (x < -3.25 || x > 11.70 || z < 0.85 || z > 29.55) return true;
    } else if (this.currentFloor === -1) {
      if (x < -1.25 || x > 14.25 || z < 0.70 || z > 17.10) return true;
    } else if (this.currentFloor === 0) {
      if (x < -1.20 || x > 4.95 || z < 0.75 || z > 9.95) return true;
    } else if (this.currentFloor === 1) {
      if (
        x < TERRENO_WORLD.playMinX || x > TERRENO_WORLD.playMaxX ||
        z < TERRENO_WORLD.playMinZ || z > TERRENO_WORLD.playMaxZ
      ) return true;
      if (!inSubCavern) {
        // NULL EREA Surface Open 40m Silo Pit Safety Guard (passable when 44-plate roof sealed OR Mega-Lift flush at 0m!)
        if (this.house.nullErea) {
          const silo = this.house.nullErea.silo;
          const sa = NULL_EREA.siloAperture;
          if (!silo.isRoofSealed() && !silo.isSurfaceReady() && !this.onNullLift && this.activeBuilding !== 'k11') {
            if (x > sa.minX - 0.35 && x < sa.maxX + 0.35 && z > sa.minZ - 0.35 && z < sa.maxZ + 0.35) {
              return true;
            }
          }
        }
        // Airship K-11 local cabin collision when landed on surface / raised lift!
        if (this.house.airshipK11 && this.house.airshipK11.altitudeAGL < 2.2) {
          const k11 = this.house.airshipK11;
          if (!k11.dockedInSilo || (this.house.nullErea && this.house.nullErea.silo.isSurfaceReady())) {
            const kl11 = this.worldToK11Local(x, z);
            if (kl11.lx >= -r - 0.15 && kl11.lx <= AIRSHIP_K11.cabin.outerWidth + r + 0.15 && kl11.lz >= -r - 0.15 && kl11.lz <= AIRSHIP_K11.cabin.outerLength + r + 0.15) {
              if (this._collidesInK11Local(kl11.lx, kl11.lz)) return true;
            }
          }
        }
        // Paranormal Craft "null force" smooth elliptical hull collision when hovering near ground!
        if (this.house.nullForce && (this.house.nullForce.altitudeAGL ?? 0) < 2.2 && this.drivingVehicle !== 'null_force') {
          const nfl = this.worldToNullForceLocal(x, z);
          const rxCol = NULL_FORCE.hull.rx + r;
          const rzCol = NULL_FORCE.hull.rz + r;
          if ((nfl.lx * nfl.lx) / (rxCol * rxCol) + (nfl.lz * nfl.lz) / (rzCol * rzCol) < 1.0) {
            return true;
          }
        }
        // Strict Movable Giant Camper 1F collision
        const cl = this.worldToCamperLocal(x, z);
        if (cl.lx >= -r - 0.16 && cl.lx <= CAMPER.width + r + 0.16 && cl.lz >= -r - 0.18 && cl.lz <= CAMPER.length + r + 0.18) {
          if (this._collidesInCamperLocal(cl.lx, cl.lz, 1)) return true;
        }
        // Strict Movable Daily-Driver Kei-Van collision
        const kl = this.worldToKeiLocal(x, z);
        if (kl.lx >= -r - 0.12 && kl.lx <= KEI.width + r + 0.12 && kl.lz >= -r - 0.12 && kl.lz <= KEI.length + r + 0.12) {
          if (this._collidesInKeiLocal(kl.lx, kl.lz)) return true;
        }
        // Strict Movable Armored Camper (ARMOR-155) collision
        const al = this.worldToArmorLocal(x, z);
        if (al.lx >= -r - 0.16 && al.lx <= ARMOR_CAMPER.width + r + 0.16 && al.lz >= -r - 0.18 && al.lz <= ARMOR_CAMPER.length + r + 0.18) {
          if (this._collidesInArmorLocal(al.lx, al.lz)) return true;
        }
        // Strict Movable Towable Container (CON-24) collision
        const tl = this.worldToContainerLocal(x, z);
        if (tl.lx >= -r - 0.14 && tl.lx <= TOW_CONTAINER.width + r + 0.14 && tl.lz >= -r - 0.14 && tl.lz <= TOW_CONTAINER.length + r + 0.14) {
          if (this._collidesInContainerLocal(tl.lx, tl.lz)) return true;
        }
      }
    } else if (this.currentFloor === 2) {
      const cl = this.worldToCamperLocal(x, z);
      if (this.activeBuilding === 'camper') {
        if (cl.lx < 0.07 + r || cl.lx > CAMPER.width - 0.07 - r || cl.lz < 0.07 + r || cl.lz > CAMPER.length - 0.07 - r) {
          return true;
        }
        if (cl.lx > 1.03 - r && cl.lz > 2.17 && cl.lz < 5.25) return true;
        if (this._collidesInCamperLocal(cl.lx, cl.lz, 2)) return true;
        return false;
      }
      if (x < -1.2) {
        if (
          x < ANNEX.originX + 0.15 + r ||
          x > ANNEX.originX + ANNEX.width - 0.15 - r ||
          z < ANNEX.originZ + 0.15 + r ||
          z > ANNEX.originZ + ANNEX.depth - 0.15 - r
        ) return true;
      } else if (x > 5.5) {
        const ld = STORAGE.landing2FWorld;
        const inStorageInt =
          x >= STORAGE.originX + 0.10 + r &&
          x <= STORAGE.originX + STORAGE.width - 0.10 - r &&
          z >= STORAGE.originZ + 0.10 + r &&
          z <= STORAGE.originZ + STORAGE.depth - 0.10 - r;
        const onStorageLand =
          x >= ld.minX + r &&
          x <= ld.maxX - r &&
          z >= ld.minZ + r &&
          z <= ld.maxZ + 0.35;
        if (!inStorageInt && !onStorageLand) return true;
      } else if (x < 0.15 + r || x > 4.85 - r || z < 0.15 + r || z > 9.85 - r) {
        return true;
      }
    } else if (this.currentFloor === 3) {
      if (x < -1.2) {
        const lx = x - ANNEX.originX;
        const lz = z - ANNEX.originZ;
        const inAnnexInt = lx >= 0.15 + r && lx <= 4.85 - r && lz >= 0.15 + r && lz <= 7.85 - r;
        const onBalN = lx >= 2.85 + r && lx <= 4.45 - r && lz >= -1.00 + r && lz <= 0.45;
        const onBalW = lx >= -1.00 + r && lx <= 0.45 && lz >= 5.95 + r && lz <= 7.55 - r;
        const onBalS = lx >= 2.85 + r && lx <= 4.45 - r && lz >= 7.55 && lz <= 9.00 - r;
        if (!inAnnexInt && !onBalN && !onBalW && !onBalS) return true;
      } else if (x < 0.15 + r || x > 4.85 - r || z < 0.15 + r || z > 9.85 - r) {
        return true;
      }
    } else if (this.currentFloor === 4) {
      if (x < -1.2) {
        if (
          x < ANNEX.originX + 0.15 + r ||
          x > ANNEX.originX + ANNEX.width - 0.15 - r ||
          z < ANNEX.originZ + 0.15 + r ||
          z > ANNEX.originZ + ANNEX.depth - 0.15 - r
        ) return true;
      } else {
        const bal = HOUSE.balcony4F;
        const onBalcony = z >= 9.55 && x >= bal.minX + r && x <= bal.maxX - r && z <= bal.maxZ - r;
        const inInterior = x >= 0.15 + r && x <= 4.85 - r && z >= 0.15 + r && z <= 9.85 - r;
        if (!inInterior && !onBalcony) return true;
      }
    } else if (this.currentFloor === 5) {
      const bal5 = HOUSE.balcony5F;
      const onBalcony5 = x >= bal5.minX + r && x <= 0.45 && z >= bal5.minZ + r && z <= bal5.maxZ - r;
      const inInterior = x >= 0.15 + r && x <= 4.85 - r && z >= 0.15 + r && z <= 9.85 - r;
      if (!inInterior && !onBalcony5) return true;
    } else if (this.currentFloor === 6) {
      const bal6 = HOUSE.balcony6F;
      const onBalcony6 = z >= 9.55 && x >= bal6.minX + r && x <= bal6.maxX - r && z <= bal6.maxZ - r;
      const inInterior = x >= 0.15 + r && x <= 4.85 - r && z >= 0.15 + r && z <= 9.85 - r;
      if (!inInterior && !onBalcony6) return true;
    } else {
      // RF Attic (floor 7): allow passing straight into ELV-EXT West Dormer Cab (X = -1.43..0.15, Z = 0.47..1.73)!
      const C = EXT_ELEVATOR.cab;
      const inAtticInt = x >= 0.15 + r && x <= 4.85 - r && z >= 0.15 + r && z <= 9.85 - r;
      const inExtCabZone = x >= C.minX + r && x <= 0.40 && z >= C.minZ + r && z <= C.maxZ - r;
      if (!inAtticInt && !inExtCabZone) return true;
    }

    const statics = this.house.collidersByFloor[this.currentFloor] || [];
    for (let i = 0; i < statics.length; i++) {
      const b = statics[i];
      const cx = x < b.minX ? b.minX : (x > b.maxX ? b.maxX : x);
      const cz = z < b.minZ ? b.minZ : (z > b.maxZ ? b.maxZ : z);
      if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r2) return true;
    }

    const doors = this.house.interactiveDoors;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (!d.isCamper && !d.isKei && !d.isArmor && !d.isContainer && !d.isK11 && d.floor === this.currentFloor && d.progress < 0.55) {
        const b = d.collider;
        const cx = x < b.minX ? b.minX : (x > b.maxX ? b.maxX : x);
        const cz = z < b.minZ ? b.minZ : (z > b.maxZ ? b.maxZ : z);
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r2) return true;
      }
    }

    if (this.currentFloor === 1 && !inSubCavern) {
      const boulders = this.house.boulderColliders || [];
      for (let i = 0; i < boulders.length; i++) {
        const b = boulders[i];
        const md = r + b.r;
        if ((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z) < md * md) {
          if (b.height !== undefined && b.height <= 0.74) {
            if (stepMeta) stepMeta.stepOverH = Math.max(stepMeta.stepOverH || 0, b.height);
            continue;
          }
          return true;
        }
      }
      if (this.terreno) {
        if (this.terreno.ensureCollidersAt) this.terreno.ensureCollidersAt(x, z);
        const localCols = this.terreno.getLocalColliders();
        const contactY = this.floorY + 0.95;
        for (let i = 0; i < localCols.length; i++) {
          const t = localCols[i];
          // REAL ENGINE 1.0: Ground leaves, ferns, grass & understory shrubs NEVER have solid collision — they bend physically on GPU!
          if (t.kind === 'shrub') continue;
          const dx = x - t.x;
          const dz = z - t.z;
          const broadR = r + (t.r || 0.5) + 2.2;
          if (dx * dx + dz * dz > broadR * broadR) continue;

          let hit = false;
          if (t.kind === 'tree' && t.trunkLut) {
            // 0.1 mm (0.0001 m) exact vertex-measured trunk cross-section & leaning centerline at player contact height!
            const trk = evalExactTrunkAtHeight(t, contactY);
            const tdx = x - trk.cx;
            const tdz = z - trk.cz;
            const md = r + trk.r;
            hit = tdx * tdx + tdz * tdz < md * md;
          } else if (t.kind === 'log' && t.ax !== undefined) {
            // Exact point-to-segment distance for full-length fallen nurse log capsule!
            const vx = t.bx - t.ax;
            const vz = t.bz - t.az;
            const lenSq = vx * vx + vz * vz;
            const proj = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - t.ax) * vx + (z - t.az) * vz) / lenSq)) : 0;
            const px = t.ax + vx * proj;
            const pz = t.az + vz * proj;
            const md = r + (t.r || 0.24);
            hit = (x - px) * (x - px) + (z - pz) * (z - pz) < md * md;
          } else if (t.rx && t.rz && t.yaw !== undefined) {
            // Exact oriented ellipse inverse Y-rotation for natural faceted granite boulders!
            const bc = Math.cos(t.yaw);
            const bs = Math.sin(t.yaw);
            const ex = dx * bc - dz * bs;
            const ez = dx * bs + dz * bc;
            const erx = t.rx + r;
            const erz = t.rz + r;
            hit = (ex * ex) / (erx * erx) + (ez * ez) / (erz * erz) < 1.0;
          } else {
            const md = r + t.r;
            hit = dx * dx + dz * dz < md * md;
          }

          if (hit) {
            if ((t.kind === 'boulder' || t.kind === 'log') && t.height !== undefined && t.height <= 0.72) {
              if (stepMeta) stepMeta.stepOverH = Math.max(stepMeta.stepOverH || 0, t.height);
              continue;
            }
            return true;
          }
        }
        const dComp = Math.hypot(x - TERRENO_WORLD.compoundCenterX, z - TERRENO_WORLD.compoundCenterZ);
        if (dComp > 22.0) {
          const bHit = this.terreno.queryBridgeAt ? this.terreno.queryBridgeAt(x, z, 0.15) : null;
          if (bHit && bHit.hitGuardrail) return true;
          if (!(bHit && bHit.onBridge)) {
            const flood = this.terreno.storm ? this.terreno.storm.getFloodInfoAt(x, z) : null;
            const terrY = this.terreno.getTerrainHeightAt ? this.terreno.getTerrainHeightAt(x, z) : this.terreno.getHeightAt(x, z);
            const nextDepth = flood ? flood.depth : _evalRiverChannelDepth(x, z, terrY);
            if (nextDepth > 1.15) {
              const curFlood = this.terreno.storm ? this.terreno.storm.getFloodInfoAt(this.playerPos.x, this.playerPos.z) : null;
              const curTerrY = this.terreno.getTerrainHeightAt ? this.terreno.getTerrainHeightAt(this.playerPos.x, this.playerPos.z) : this.terreno.getHeightAt(this.playerPos.x, this.playerPos.z);
              const curDepth = curFlood ? curFlood.depth : _evalRiverChannelDepth(this.playerPos.x, this.playerPos.z, curTerrY);
              if (nextDepth >= curDepth - 0.02) return true;
            }
          }
        }
      }
    }
    // Solid 2m × 4m hull collision against 「null fire」 (allows stepping OUT if already overlapped so player never soft-locks!)
    if (this.nullFire && this.nullFire.isActive()) {
      const nfR = NULL_FIRE_CONFIG.ellipsoidRadii;
      const footY = (this.floorY || 0) + (this.jumpOffset || 0);
      const pH = this.crouching ? 1.15 : 1.72;
      if (testPlayerCapsuleVsEllipsoid(x, footY, z, r, pH, this.nullFire.pos, nfR.x, nfR.y, nfR.z)) {
        const curDist2 = (this.playerPos.x - this.nullFire.pos.x) ** 2 + (this.playerPos.z - this.nullFire.pos.z) ** 2;
        const nextDist2 = (x - this.nullFire.pos.x) ** 2 + (z - this.nullFire.pos.z) ** 2;
        if (nextDist2 <= curDist2 + 1e-4) return true;
      }
    }
    return false;
  }

  _tryUnstickOverlappingDoor(x, z) {
    const r = this.playerRadius + 0.06;
    const r2 = r * r;
    const doors = this.house.interactiveDoors || [];
    let opened = false;
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (d.progress >= 0.55 || !d.collider) continue;
      if (d.isK11 && d.isExteriorAirlock && this.house.airshipK11 && !this.house.airshipK11.dockedInSilo && this.house.airshipK11.altitudeAGL > 2.2) {
        continue;
      }
      let tx = x;
      let tz = z;
      if (d.isCamper) {
        if (this.activeBuilding !== 'camper' || d.floor !== this.currentFloor) continue;
        const cl = this.worldToCamperLocal(x, z);
        tx = cl.lx; tz = cl.lz;
      } else if (d.isKei) {
        if (this.currentFloor !== 1) continue;
        const kl = this.worldToKeiLocal(x, z);
        tx = kl.lx; tz = kl.lz;
      } else if (d.isArmor) {
        if (this.currentFloor !== 1) continue;
        const al = this.worldToArmorLocal(x, z);
        tx = al.lx; tz = al.lz;
      } else if (d.isContainer) {
        if (this.currentFloor !== 1) continue;
        const tl = this.worldToContainerLocal(x, z);
        tx = tl.lx; tz = tl.lz;
      } else if (d.isK11) {
        if (this.activeBuilding !== 'k11' && this.currentFloor !== -40 && this.currentFloor !== 1) continue;
        const kl11 = this.worldToK11Local(x, z);
        tx = kl11.lx; tz = kl11.lz;
      } else if (d.floor !== this.currentFloor) {
        continue;
      }
      const b = d.collider;
      const cx = tx < b.minX ? b.minX : (tx > b.maxX ? b.maxX : tx);
      const cz = tz < b.minZ ? b.minZ : (tz > b.maxZ ? b.maxZ : tz);
      if ((tx - cx) * (tx - cx) + (tz - cz) * (tz - cz) < r2) {
        d.isOpen = true;
        d.progress = 1;
        d.autoHoldTimer = 1.2;
        this._snapDoorVisualProgress(d);
        opened = true;
      }
    }
    if (opened && this.adaptive) this.adaptive.markShadowsDirty();
    return opened;
  }

  _updateStairTransitions(prevX, prevZ) {
    if (
      this.inElevator || this.inExtElevator || this.inNullElevator || this.onNullLift
      || this.activeBuilding === 'k11' || this.activeBuilding === 'armor'
      || this.activeBuilding === 'container' || this.activeBuilding === 'kei'
    ) {
      return;
    }
    const sb = HOUSE.stairBox;
    const asb = ANNEX.stairWorld;
    const ssb = STORAGE.stairWorld;
    const cst = CAMPER.stairLocal;
    const x = this.playerPos.x;
    const z = this.playerPos.z;
    const maxFloor = FLOORS.length - 1;

    const prevCl = this.worldToCamperLocal(prevX, prevZ);
    const curCl = this.worldToCamperLocal(x, z);
    const prevFlight = this.activeFlight;

    if (this.activeFlight === null) {
      // Deep Basement Stair ST_B2: B1F (0) <-> B2F (-1) (descends South +Z)
      if (this.activeBuilding === 'main' && x >= STAIR_B1_B2.minX && x <= STAIR_B1_B2.maxX) {
        if (this.currentFloor === 0 && prevZ <= STAIR_B1_B2.topZ + 0.04 && z > STAIR_B1_B2.topZ) {
          this.activeFlight = 'st_b2';
          this.activeStairBuilding = 'main';
        } else if (this.currentFloor === -1 && prevZ >= STAIR_B1_B2.bottomZ - 0.04 && z < STAIR_B1_B2.bottomZ) {
          this.activeFlight = 'st_b2';
          this.activeStairBuilding = 'main';
        }
      }
      // Deep Basement Stair ST_B3: B2F (-1) <-> B3F (-2) (descends South +Z)
      if (this.activeFlight === null && this.activeBuilding === 'main' && x >= STAIR_B2_B3.minX && x <= STAIR_B2_B3.maxX) {
        if (this.currentFloor === -1 && prevZ <= STAIR_B2_B3.topZ + 0.04 && z > STAIR_B2_B3.topZ) {
          this.activeFlight = 'st_b3';
          this.activeStairBuilding = 'main';
        } else if (this.currentFloor === -2 && prevZ >= STAIR_B2_B3.bottomZ - 0.04 && z < STAIR_B2_B3.bottomZ) {
          this.activeFlight = 'st_b3';
          this.activeStairBuilding = 'main';
        }
      }
      if (this.activeFlight === null && this.activeBuilding === 'camper' && curCl.lx >= cst.minX && curCl.lx <= cst.maxX) {
        if (this.currentFloor === 1 && prevCl.lz <= cst.bottomZ + 0.04 && curCl.lz > cst.bottomZ) {
          this.activeFlight = 1;
          this.activeStairBuilding = 'camper';
        } else if (this.currentFloor === 2 && prevCl.lz >= cst.topZ - 0.04 && curCl.lz < cst.topZ) {
          this.activeFlight = 1;
          this.activeStairBuilding = 'camper';
        }
      }
      if (this.activeFlight === null && this.activeBuilding === 'main' && this.currentFloor >= 0 && x >= sb.minX && x <= sb.maxX) {
        if (prevZ >= sb.bottomZ - 0.04 && z < sb.bottomZ && this.currentFloor < maxFloor) {
          this.activeFlight = this.currentFloor;
          this.activeStairBuilding = 'main';
        } else if (prevZ <= sb.topZ + 0.04 && z > sb.topZ && this.currentFloor > 0) {
          this.activeFlight = this.currentFloor - 1;
          this.activeStairBuilding = 'main';
        }
      } else if (this.activeFlight === null && this.activeBuilding === 'annex' && this.currentFloor >= 1 && x >= asb.minX && x <= asb.maxX) {
        if (this.currentFloor >= 1 && this.currentFloor < 4 && prevZ >= asb.bottomZ - 0.04 && z < asb.bottomZ) {
          this.activeFlight = this.currentFloor;
          this.activeStairBuilding = 'annex';
        } else if (this.currentFloor >= 2 && this.currentFloor <= 4 && prevZ <= asb.topZ + 0.04 && z > asb.topZ) {
          this.activeFlight = this.currentFloor - 1;
          this.activeStairBuilding = 'annex';
        }
      } else if (this.activeFlight === null && (this.activeBuilding === 'storage' || this.activeBuilding === 'courtyard') && this.currentFloor >= 1 && x >= ssb.minX && x <= ssb.maxX) {
        if (this.currentFloor === 1 && prevZ >= ssb.bottomZ - 0.04 && z < ssb.bottomZ) {
          this.activeFlight = 1;
          this.activeStairBuilding = 'storage';
        } else if (this.currentFloor === 2 && prevZ <= ssb.topZ + 0.04 && z > ssb.topZ) {
          this.activeFlight = 1;
          this.activeStairBuilding = 'storage';
        }
      }
      if (prevFlight === null && this.activeFlight !== null) {
        this.jumpOffset = 0;
        this.jumpVelY = 0;
      }
    } else if (this.activeFlight === 'st_b2') {
      if (z <= STAIR_B1_B2.topZ) {
        this.currentFloor = 0;
        this.activeFlight = null;
      } else if (z >= STAIR_B1_B2.bottomZ) {
        this.currentFloor = -1;
        this.activeFlight = null;
      }
    } else if (this.activeFlight === 'st_b3') {
      if (z <= STAIR_B2_B3.topZ) {
        this.currentFloor = -1;
        this.activeFlight = null;
      } else if (z >= STAIR_B2_B3.bottomZ) {
        this.currentFloor = -2;
        this.activeFlight = null;
      }
    } else if (this.activeStairBuilding === 'camper') {
      if (curCl.lz >= cst.topZ) {
        this.currentFloor = 2;
        this.activeFlight = null;
      } else if (curCl.lz <= cst.bottomZ) {
        this.currentFloor = 1;
        this.activeFlight = null;
      }
    } else {
      const activeBox = this.activeStairBuilding === 'storage'
        ? ssb
        : (this.activeStairBuilding === 'annex' ? asb : sb);
      if (z <= activeBox.topZ) {
        this.currentFloor = this.activeFlight + 1;
        this.activeFlight = null;
      } else if (z >= activeBox.bottomZ) {
        this.currentFloor = this.activeFlight;
        this.activeFlight = null;
      }
    }
  }

  _updateMovement(dt, elapsed = 0) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this._updateAllVehicles(dt, elapsed);
    if (this.playerDead) {
      this.playerVel.multiplyScalar(Math.exp(-8.0 * dt));
      this.playerDeathAnim = Math.min(1.0, this.playerDeathAnim + dt * 1.35);
      return;
    }
    if (this.mapOpen) return;
    if (this.drivingVehicle) return;

    if (this.autoJumpCooldown > 0) this.autoJumpCooldown = Math.max(0, this.autoJumpCooldown - dt);

    _forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    _input.set(0, 0, 0);

    if (this.keys.has('w') || this.keys.has('arrowup')) _input.add(_forward);
    if (this.keys.has('s') || this.keys.has('arrowdown')) _input.sub(_forward);
    if (this.keys.has('d') || this.keys.has('arrowright')) _input.add(_right);
    if (this.keys.has('a') || this.keys.has('arrowleft')) _input.sub(_right);

    if (Math.abs(this.virtualMove.x) > 0.04 || Math.abs(this.virtualMove.z) > 0.04) {
      _input.addScaledVector(_right, this.virtualMove.x);
      _input.addScaledVector(_forward, -this.virtualMove.z);
    }

    let sprinting = (this.keys.has('shift') || this.virtualMove.sprint) && !this.crouching;
    const stairSlow = this.activeFlight !== null ? 0.80 : 1.0;
    const tightSlow = ((this.activeBuilding === 'camper' && this.currentFloor === 2) || this.activeBuilding === 'kei') ? 0.72 : 1.0;
    const distFromCompound = Math.hypot(this.playerPos.x - TERRENO_WORLD.compoundCenterX, this.playerPos.z - TERRENO_WORLD.compoundCenterZ);
    const inSubCavern = this._isInSubterraneanCavern();
    const outdoorHike = this.currentFloor === 1 && this.activeBuilding === 'courtyard' && distFromCompound > 22.0 && !inSubCavern;

    // REAL ENGINE 1.0: Strict steep-slope biomechanics & Coulomb friction gravity slide!
    let cliffNrm = null;
    let slopePhys = null;
    if (outdoorHike && this.terreno) {
      const fineNrm = this.terreno.getNormalAt ? this.terreno.getNormalAt(this.playerPos.x, this.playerPos.z, 1.0) : null;
      const macroNrm = this.terreno.getMacroNormalAt ? this.terreno.getMacroNormalAt(this.playerPos.x, this.playerPos.z, 2.2) : fineNrm;
      cliffNrm = (fineNrm && macroNrm && fineNrm.slope > macroNrm.slope) ? fineNrm : (macroNrm || fineNrm);
      const inLen = _input.length();
      const dirX = inLen > 0.01 ? _input.x / inLen : 0.0;
      const dirZ = inLen > 0.01 ? _input.z / inLen : 0.0;
      const litho = this.terreno.sampleGeoBilinear ? this.terreno.sampleGeoBilinear(this.playerPos.x, this.playerPos.z) : null;
      if (cliffNrm) {
        slopePhys = evalCharacterSlopePhysics(cliffNrm, dirX, dirZ, litho, sprinting);
        if (!slopePhys.allowSprint) sprinting = false;
      }
    }

    const baseWalk = this.crouching ? 1.05 : (sprinting ? (outdoorHike ? 6.8 : 2.75) : (outdoorHike ? 2.65 : 1.75));
    let maxSpeed = baseWalk * stairSlow * tightSlow;
    if (slopePhys) {
      maxSpeed *= slopePhys.speedMul;
    }

    const mag = Math.min(1.0, _input.length());
    if (mag > 0.01) {
      _input.normalize().multiplyScalar(maxSpeed * mag);
      this.playerVel.lerp(_input, Math.min(1, dt * 11));
    } else {
      this.playerVel.lerp(_zero, Math.min(1, dt * 13));
    }

    // REAL ENGINE 1.0: Hard uphill climb refusal (>= 34°) & real Coulomb gravity slide (>= 38.5° rock / >= 34.5° loose scree)!
    if (outdoorHike && slopePhys) {
      const downX = slopePhys.downX;
      const downZ = slopePhys.downZ;
      const velDown = this.playerVel.x * downX + this.playerVel.z * downZ;
      if (!slopePhys.allowClimbUphill && velDown < 0) {
        // Strip uphill velocity component -> smooth lateral contour slide; steep cliffs cannot be climbed!
        this.playerVel.x -= velDown * downX;
        this.playerVel.z -= velDown * downZ;
      }
      if (slopePhys.isSliding) {
        const dv = slopePhys.slideAccel * dt;
        this.playerVel.x += downX * dv;
        this.playerVel.z += downZ * dv;
        const slideSpd = Math.hypot(this.playerVel.x, this.playerVel.z);
        if (slideSpd > 7.8) {
          this.playerVel.x *= 7.8 / slideSpd;
          this.playerVel.z *= 7.8 / slideSpd;
        }
      }
    }

    const prevX = this.playerPos.x;
    const prevZ = this.playerPos.z;
    const prevGroundY = this._computeFloorY(prevX, prevZ);
    this._lastStepOverH = 0;

    // Anti-soft-lock: if a closing door overlapped the player's current position while moving, reopen it immediately!
    if ((Math.abs(this.playerVel.x) > 0.04 || Math.abs(this.playerVel.z) > 0.04) && this._collidesAt(prevX, prevZ)) {
      this._tryUnstickOverlappingDoor(prevX, prevZ);
    }

    if (
      this.activeBuilding === 'camper' || this.activeBuilding === 'kei' ||
      this.activeBuilding === 'armor' || this.activeBuilding === 'container' ||
      this.activeBuilding === 'k11'
    ) {
      const bld = this.activeBuilding;
      const spec = bld === 'k11'
        ? { pose: this.house.airshipK11.pose, w: AIRSHIP_K11.cabin.outerWidth, l: AIRSHIP_K11.cabin.outerLength, ly: AIRSHIP_K11.cabin.floorLocalY }
        : (bld === 'kei'
          ? { pose: this.house.kei.pose, w: KEI.width, l: KEI.length, ly: KEI.floorWorldY }
          : (bld === 'armor'
            ? { pose: this.house.armorCamper.pose, w: ARMOR_CAMPER.width, l: ARMOR_CAMPER.length, ly: ARMOR_CAMPER.floorWorldY }
            : (bld === 'container'
              ? { pose: this.house.towContainer.pose, w: TOW_CONTAINER.width, l: TOW_CONTAINER.length, ly: TOW_CONTAINER.floorWorldY }
              : { pose: this.house.camper.pose, w: CAMPER.width, l: CAMPER.length, ly: this.currentFloor === 2 ? CAMPER.loft2WorldY : CAMPER.floor1WorldY })));
      const pose = spec.pose;
      const c = Math.cos(pose.yaw);
      const s = Math.sin(pose.yaw);
      const curL = worldToVehicleLocal3D(pose, spec.w, spec.l, this.playerPos.x, this.floorY, this.playerPos.z);
      const vxL = this.playerVel.x * c - this.playerVel.z * s;
      const vzL = this.playerVel.x * s + this.playerVel.z * c;
      let movedVehX = false;
      let movedVehZ = false;

      const cand1 = vehicleLocalToWorld3D(pose, spec.w, spec.l, curL.lx + vxL * dt, spec.ly, curL.lz);
      if (!this._collidesAt(cand1.x, cand1.z)) {
        this.playerPos.x = cand1.x;
        this.playerPos.z = cand1.z;
        if (this.activeFlight === null) this.floorY = cand1.y;
        movedVehX = true;
      }
      const midL = worldToVehicleLocal3D(pose, spec.w, spec.l, this.playerPos.x, this.floorY, this.playerPos.z);
      const cand2 = vehicleLocalToWorld3D(pose, spec.w, spec.l, midL.lx, spec.ly, midL.lz + vzL * dt);
      if (!this._collidesAt(cand2.x, cand2.z)) {
        this.playerPos.x = cand2.x;
        this.playerPos.z = cand2.z;
        if (this.activeFlight === null) this.floorY = cand2.y;
        movedVehZ = true;
      }
      if (!movedVehX && !movedVehZ) {
        this.playerVel.x *= 0.2;
        this.playerVel.z *= 0.2;
      }
    } else {
      // Smooth isotropic 2D vector step (eliminates X/Z axis-split diagonal judder & snagging!)
      const MAX_CLIMB_TAN = 0.6745; // tan(34.0°) hard human climb limit!
      let stepX = this.playerVel.x * dt;
      let stepZ = this.playerVel.z * dt;
      const stepMag = Math.hypot(stepX, stepZ);

      const isClimbBlocked = (sx, sz) => {
        if (!outdoorHike || !this.terreno) return false;
        const m = Math.hypot(sx, sz);
        if (m <= 1e-5) return false;
        const dx = sx / m;
        const dz = sz / m;
        const probeD = Math.max(0.72, m);
        const hNow = this.terreno.getHeightAt(this.playerPos.x, this.playerPos.z);
        const hAhead = this.terreno.getHeightAt(this.playerPos.x + dx * probeD, this.playerPos.z + dz * probeD);
        return (hAhead - hNow) / probeD > MAX_CLIMB_TAN;
      };

      if (outdoorHike && this.terreno && stepMag > 1e-5) {
        const dirX = stepX / stepMag;
        const dirZ = stepZ / stepMag;
        // Stride-scale 0.72 m lookahead using IDENTICAL getHeightAt on both endpoints (zero micro-step amplification!)
        const probeD = Math.max(0.72, stepMag);
        const hNow = this.terreno.getHeightAt(this.playerPos.x, this.playerPos.z);
        const hAhead = this.terreno.getHeightAt(this.playerPos.x + dirX * probeD, this.playerPos.z + dirZ * probeD);
        const strideGrad = (hAhead - hNow) / probeD;
        const aheadNrm = this.terreno.getNormalAt ? this.terreno.getNormalAt(this.playerPos.x + dirX * probeD, this.playerPos.z + dirZ * probeD, 1.4) : cliffNrm;
        const nLen = aheadNrm ? Math.hypot(aheadNrm.x, aheadNrm.z) : 0;
        const downX = nLen > 1e-4 ? aheadNrm.x / nLen : 0;
        const downZ = nLen > 1e-4 ? aheadNrm.z / nLen : 0;
        const uphillDot = -(dirX * downX + dirZ * downZ);

        if ((aheadNrm && aheadNrm.slope > MAX_CLIMB_TAN && uphillDot > 0.08) || strideGrad > MAX_CLIMB_TAN) {
          // Project combined 2D velocity smoothly along horizontal contour tangent (-downZ, downX) — silky zero-snag traverse!
          const upComp = stepX * (-downX) + stepZ * (-downZ);
          if (upComp > 0 && nLen > 1e-4) {
            stepX += downX * upComp;
            stepZ += downZ * upComp;
            const vUp = this.playerVel.x * (-downX) + this.playerVel.z * (-downZ);
            if (vUp > 0) {
              this.playerVel.x += downX * vUp;
              this.playerVel.z += downZ * vUp;
            }
          } else if (strideGrad > MAX_CLIMB_TAN) {
            stepX = 0;
            stepZ = 0;
          }
        }
      }

      // First try full combined 2D diagonal vector step (smooth, zero diagonal stair-stepping!)
      const fullX = this.playerPos.x + stepX;
      const fullZ = this.playerPos.z + stepZ;
      const fullMeta = { stepOverH: 0 };
      if (!this._collidesAt(fullX, fullZ, fullMeta)) {
        this.playerPos.x = fullX;
        this.playerPos.z = fullZ;
        this._lastStepOverH = fullMeta.stepOverH;
      } else {
        // Obstacle hit (building wall or 0.1 mm tree trunk): slide smoothly along whichever axis is clear & climb-legal!
        let movedX = false;
        let movedZ = false;
        const xMeta = { stepOverH: 0 };
        if (Math.abs(stepX) > 1e-6 && !isClimbBlocked(stepX, 0) && !this._collidesAt(fullX, this.playerPos.z, xMeta)) {
          this.playerPos.x = fullX;
          this._lastStepOverH = Math.max(this._lastStepOverH, xMeta.stepOverH);
          movedX = true;
        }
        const zMeta = { stepOverH: 0 };
        if (Math.abs(stepZ) > 1e-6 && !isClimbBlocked(0, stepZ) && !this._collidesAt(this.playerPos.x, fullZ, zMeta)) {
          this.playerPos.z = fullZ;
          this._lastStepOverH = Math.max(this._lastStepOverH, zMeta.stepOverH);
          movedZ = true;
        }
        if (!movedX) this.playerVel.x *= 0.15;
        if (!movedZ) this.playerVel.z *= 0.15;
      }
    }

    this._updateStairTransitions(prevX, prevZ);
    this.activeBuilding = this._getBuildingAt(this.playerPos.x, this.playerPos.z);

    // Update Interior Elevator (ELV-1) Presence & Proximity
    const elv = this.house.elevator;
    if (elv && this.currentFloor <= 1 && this.activeBuilding === 'main') {
      const inFootprint = this._isPointInElevatorCab(this.playerPos.x, this.playerPos.z, this.currentFloor);
      if (inFootprint && (this.inElevator || Math.abs(this.floorY - elv.cabY) < 1.25)) {
        this.inElevator = true;
      } else if (!inFootprint) {
        this.inElevator = false;
      }
      this.nearElevator = !this.inElevator
        && this.playerPos.x >= 1.85 && this.playerPos.x <= 3.34
        && this.playerPos.z >= 0.85 && this.playerPos.z <= 2.75;
    } else {
      this.inElevator = false;
      this.nearElevator = false;
    }

    // Update Exterior Attic Express Elevator (ELV-EXT) Presence & Proximity
    const extElv = this.house.extElevator;
    if (extElv && (this.currentFloor === 1 || this.currentFloor === 7)) {
      const inExtFootprint = this._isPointInExtElevatorCab(this.playerPos.x, this.playerPos.z, this.currentFloor);
      if (inExtFootprint && (this.inExtElevator || Math.abs(this.floorY - extElv.cabY) < 1.35)) {
        this.inExtElevator = true;
      } else if (!inExtFootprint) {
        this.inExtElevator = false;
      }
      this.nearExtElevator = !this.inExtElevator
        && this.playerPos.x >= -3.10 && this.playerPos.x <= 1.20
        && this.playerPos.z >= -0.20 && this.playerPos.z <= 2.60;
    } else {
      this.inExtElevator = false;
      this.nearExtElevator = false;
    }

    // Update NULL EREA 40m High-Speed Elevator (ELV-NULL) Presence & Proximity
    const nullElv = this.house.nullElevator;
    if (nullElv && (this.currentFloor === 1 || this.currentFloor === -40)) {
      const inNullFootprint = this._isPointInNullElevatorCab(this.playerPos.x, this.playerPos.z, this.currentFloor);
      if (inNullFootprint && (this.inNullElevator || Math.abs(this.floorY - nullElv.cabY) < 1.65)) {
        this.inNullElevator = true;
      } else if (!inNullFootprint) {
        this.inNullElevator = false;
      }
      this.nearNullElevator = !this.inNullElevator
        && Math.hypot(this.playerPos.x - NULL_ELEVATOR.shaft.cx, this.playerPos.z - NULL_ELEVATOR.shaft.cz) < 6.0;
    } else {
      this.inNullElevator = false;
      this.nearNullElevator = false;
    }

    // Update SILO-40 40m Giant Mega-Lift Riding Presence!
    const silo = this.house.nullErea ? this.house.nullErea.silo : null;
    const sa = NULL_EREA.siloAperture;
    if (silo && (this.currentFloor === -40 || this.currentFloor === 1) && this.activeBuilding !== 'k11' && !this.inNullElevator) {
      const inAperture = this.playerPos.x >= sa.minX + 0.15 && this.playerPos.x <= sa.maxX - 0.15
        && this.playerPos.z >= sa.minZ + 0.15 && this.playerPos.z <= sa.maxZ - 0.15;
      if (inAperture && (this.onNullLift || Math.abs(this.floorY - silo.liftY) < 1.6)) {
        this.onNullLift = true;
      } else if (!inAperture) {
        this.onNullLift = false;
      }
    } else {
      this.onNullLift = false;
    }

    // Update BOTH 60m High-Speed Elevators (ELV-HYPER-HOME & ELV-HYPER-NULL) Presence & Proximity
    const hps = this.house.hyperPodSystem;
    if (hps && (this.currentFloor === 1 || this.currentFloor === -60)) {
      const hElv = hps.homeElevator;
      if (hElv) {
        const inH = this._isPointInHyperElevatorCab(HYPER_HOME_STATION, this.playerPos.x, this.playerPos.z, this.currentFloor);
        if (inH && (this.inHyperHomeElv || Math.abs(this.floorY - hElv.cabY) < 1.8)) this.inHyperHomeElv = true;
        else if (!inH) this.inHyperHomeElv = false;
        this.nearHyperHomeElv = !this.inHyperHomeElv
          && Math.hypot(this.playerPos.x - HYPER_HOME_STATION.cx, this.playerPos.z - HYPER_HOME_STATION.cz) < 6.5;
      }
      const nElv = hps.nullElevator;
      if (nElv) {
        const inN = this._isPointInHyperElevatorCab(HYPER_NULL_STATION, this.playerPos.x, this.playerPos.z, this.currentFloor);
        if (inN && (this.inHyperNullElv || Math.abs(this.floorY - nElv.cabY) < 1.8)) this.inHyperNullElv = true;
        else if (!inN) this.inHyperNullElv = false;
        this.nearHyperNullElv = !this.inHyperNullElv
          && Math.hypot(this.playerPos.x - HYPER_NULL_STATION.cx, this.playerPos.z - HYPER_NULL_STATION.cz) < 6.5;
      }
    } else {
      this.inHyperHomeElv = false;
      this.nearHyperHomeElv = false;
      this.inHyperNullElv = false;
      this.nearHyperNullElv = false;
    }

    // Update Hyper-Pod X-500 Walk-In Cabin Presence!
    const hPod = hps ? hps.pod : null;
    if (hPod && this.currentFloor === -60 && !this.inHyperHomeElv && !this.inHyperNullElv) {
      const inPodFootprint = this._isPointInHyperPodCabin(this.playerPos.x, this.playerPos.z, this.currentFloor);
      if (inPodFootprint) {
        if (!this.inHyperPod) {
          this.inHyperPod = true;
          this._lastSyncedPodX = hPod.x;
          this._lastSyncedPodZ = hPod.z;
        }
      } else if (!hPod.isMoving()) {
        this.inHyperPod = false;
        this._lastSyncedPodX = null;
        this._lastSyncedPodZ = null;
      }
    } else {
      this.inHyperPod = false;
      this._lastSyncedPodX = null;
      this._lastSyncedPodZ = null;
    }

    if (this.inElevator && elv) {
      this.floorY = elv.cabY;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
    } else if (this.inExtElevator && extElv) {
      this.floorY = extElv.cabY;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
    } else if (this.inNullElevator && nullElv) {
      this.floorY = nullElv.cabY;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
    } else if (this.inHyperHomeElv && hps?.homeElevator) {
      this.floorY = hps.homeElevator.cabY;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
    } else if (this.inHyperNullElv && hps?.nullElevator) {
      this.floorY = hps.nullElevator.cabY;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
    } else if (this.inHyperPod && hPod) {
      this.floorY = hPod.y + hPod.levLiftY + HYPER_POD.cabin.floorOffsetY;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
    } else if (this.onNullLift && silo) {
      this.floorY = silo.liftY;
      this.currentFloor = silo.liftProgress >= 0.5 ? 1 : -40;
      this.jumpOffset = 0;
      this.jumpVelY = 0;
    } else {
      const targetFloorY = this._computeFloorY(this.playerPos.x, this.playerPos.z);
      const inNature = this.currentFloor === 1 && this.activeBuilding === 'courtyard' && this.activeFlight === null;
      const inAnyVehicle = (
        this.activeBuilding === 'camper' || this.activeBuilding === 'armor' ||
        this.activeBuilding === 'container' || this.activeBuilding === 'kei' ||
        this.activeBuilding === 'k11'
      ) && this.activeFlight === null;

      // REAL ENGINE 1.0: Exact zero-lag continuous ground lock outdoors & exact 3D tilted floor lock inside vehicles!
      // Eliminates vertical eye-height lag/bobbing on slopes AND tilted vehicle floor-sinking!
      if (inAnyVehicle || (inNature && this.jumpOffset <= 0.001 && (distFromCompound > 16.0 || Math.abs(targetFloorY - this.floorY) < 0.52))) {
        this.floorY = targetFloorY;
      } else {
        const lerpRate = this.activeFlight !== null ? 22 : 16;
        this.floorY += (targetFloorY - this.floorY) * Math.min(1, dt * lerpRate);
      }

      const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
      if (inNature && !inSubCavern && this.jumpOffset <= 0.02 && this.autoJumpCooldown <= 0 && horizSpeed > 1.35) {
        // Trigger step-over auto-jump ONLY for discrete low boulders/fallen logs, NEVER on continuous slopes!
        const stepObstacleH = this._lastStepOverH || 0;
        const canStepJump = !slopePhys || slopePhys.allowUphillJump;
        if (stepObstacleH > 0.16 && canStepJump) {
          const apexH = Math.max(0.28, Math.min(0.86, stepObstacleH + 0.18));
          this.jumpVelY = Math.sqrt(2.0 * 18.0 * apexH);
          this.autoJumpCooldown = 0.48;
          this.audio.playJump(this._getSurfaceMaterial(this.playerPos.x, this.playerPos.z));
        }
      }

      if (this.jumpOffset > 0 || this.jumpVelY > 0) {
        this.jumpOffset += this.jumpVelY * dt;
        this.jumpVelY -= 18.0 * dt;
        if (this.jumpOffset <= 0) {
          this.jumpOffset = 0;
          this.jumpVelY = 0;
          this.audio.playLand(this._getSurfaceMaterial(this.playerPos.x, this.playerPos.z), 0.72);
        }
      }
    }

    const desiredEye = this._computeDesiredEyeHeight(this.playerPos.x, this.playerPos.z);
    if (Math.abs(desiredEye - this.eyeHeight) < 0.004) {
      this.eyeHeight = desiredEye;
    } else {
      this.eyeHeight += (desiredEye - this.eyeHeight) * Math.min(1, dt * 11);
    }

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (horizSpeed > 0.16 && this.jumpOffset < 0.05) {
      this.bobPhase = (this.bobPhase + dt * (horizSpeed * 4.5)) % (Math.PI * 4);
      this.bobAmount += (1 - this.bobAmount) * Math.min(1, dt * 8);
      const curSin = Math.sin(this.bobPhase);
      if (this.prevBobSin > -0.82 && curSin <= -0.82) {
        const surf = this._getSurfaceMaterial(this.playerPos.x, this.playerPos.z);
        if (this.activeFlight !== null) {
          if (this.activeStairBuilding === 'storage' && this.audio.playLadderRung) {
            this.audio.playLadderRung(true);
          } else {
            this.audio.playStairStep(surf === 'metal' || surf === 'tile' ? 'metal' : 'wood', (this.floorY - prevGroundY) >= -0.002);
          }
        } else {
          const isSprinting = horizSpeed > 5.0;
          this.audio.playFootstep(surf, { sprint: isSprinting, crouch: this.crouching });
          if (surf === 'water' && isSprinting && this.audio.playWaterWadeSplash) {
            this.audio.playWaterWadeSplash(0.85);
          } else if ((surf === 'moss' || surf === 'leaves' || surf === 'grass') && horizSpeed > 3.2 && Math.random() < 0.28 && this.audio.playBodyClothBrush) {
            this.audio.playBodyClothBrush(isSprinting ? 0.9 : 0.55);
          }
          if (isSprinting && Math.random() < 0.14 && this.audio.playSprintBreath) {
            this.audio.playSprintBreath(0.65);
          }
        }
      }
      this.prevBobSin = curSin;
    } else {
      this.bobAmount += (0 - this.bobAmount) * Math.min(1, dt * 8);
      this.prevBobSin = 0;
    }
  }

  _updateCameraTransform(elapsed) {
    const shake = this.nullFireCamShake > 0.002 ? this.nullFireCamShake : 0;
    const shakePitch = shake ? Math.sin(elapsed * 58.0) * 0.075 * shake : 0;
    const shakeYaw = shake ? Math.cos(elapsed * 49.0) * 0.065 * shake : 0;
    const shakeRoll = shake ? Math.sin(elapsed * 71.0) * 0.11 * shake : 0;
    const deathEase = this.playerDead ? (1.0 - Math.pow(1.0 - this.playerDeathAnim, 3)) : 0;
    const deathRoll = deathEase * 0.72;
    const deathPitch = deathEase * 0.34;

    if (this.drivingVehicle && this.driveCamMode !== 'cockpit') {
      const key = this.drivingVehicle;
      const veh = this._getVehicleObj(key);
      const vp = veh.pose;
      if (this.driveCamMode === 'hood') {
        if (key === 'null_force') {
          const w3 = this.nullForceLocalToWorld3D(
            NULL_FORCE.cabin.hoodCamRel.x,
            NULL_FORCE.cabin.hoodCamRel.y,
            NULL_FORCE.cabin.hoodCamRel.z,
          );
          this.camera.position.set(w3.x, w3.y, w3.z);
          _euler.set(this.pitch + shakePitch + deathPitch, this.yaw + shakeYaw, shakeRoll + deathRoll, 'YXZ');
          this.camera.quaternion.setFromEuler(_euler);
        } else {
          // Panoramic forward view mounted right ahead of top windshield / K-11 composite nosecone via exact 6-DOF 3D transform!
          const spec = key === 'k11'
            ? { w: AIRSHIP_K11.cabin.outerWidth, l: AIRSHIP_K11.cabin.outerLength, ly: 3.2, lz: AIRSHIP_K11.cabin.outerLength * 0.5 - 17.38 }
            : (key === 'armor'
              ? { w: ARMOR_CAMPER.width, l: ARMOR_CAMPER.length, ly: 3.25, lz: -0.18 }
              : (key === 'kei'
                ? { w: KEI.width, l: KEI.length, ly: 1.56, lz: -0.18 }
                : { w: CAMPER.width, l: CAMPER.length, ly: 2.38, lz: -0.18 }));
          const w3 = vehicleLocalToWorld3D(vp, spec.w, spec.l, spec.w * 0.5, spec.ly, spec.lz);
          this.camera.position.set(w3.x, w3.y, w3.z);
          _euler.set(this.pitch - 0.04 + shakePitch + deathPitch, this.yaw + shakeYaw, shakeRoll + deathRoll, 'YXZ');
          this.camera.quaternion.setFromEuler(_euler);
        }
      } else {
        // Elevated wide chase camera following behind vehicle / K-11 airship / null force, respecting user orbit look!
        const k11InSilo = key === 'k11' && veh.dockedInSilo && this.house.nullErea && this.house.nullErea.silo.liftProgress < 0.72;
        const chaseDist = key === 'null_force'
          ? 8.8
          : (key === 'k11' ? (k11InSilo ? 19.5 : 38.0) : (key === 'armor' ? 15.8 : (key === 'kei' ? 5.6 : 9.6)));
        const chaseH = key === 'null_force'
          ? 2.85
          : (key === 'k11' ? (k11InSilo ? 8.5 : 14.5) : (key === 'armor' ? 5.8 : (key === 'kei' ? 2.7 : 4.2)));
        const lookBackX = Math.sin(this.yaw);
        const lookBackZ = Math.cos(this.yaw);
        let cx = vp.cx + lookBackX * chaseDist;
        let cz = vp.cz + lookBackZ * chaseDist;
        let cy = (vp.y || 0) + chaseH - Math.sin(this.pitch) * chaseDist * 0.45;
        if (k11InSilo && this.house.nullErea) {
          const ne = this.house.nullErea;
          cx = Math.max(NULL_EREA.originX - 22.0, Math.min(NULL_EREA.originX + 22.0, cx));
          cz = Math.max(NULL_EREA.originZ - 25.0, Math.min(NULL_EREA.originZ + 25.0, cz));
          cy = Math.max(ne.b40Y + 1.5, Math.min(ne.b40Y + 14.5, cy));
        } else if (this.terreno) {
          const groundAtCam = this.terreno.getHeightAt(cx, cz);
          if (cy < groundAtCam + 1.15) cy = groundAtCam + 1.15;
        }
        this.camera.position.set(cx, cy, cz);
        _euler.set(
          Math.max(-0.55, Math.min(0.45, this.pitch - (key === 'null_force' ? 0.14 : 0.18) + shakePitch + deathPitch)),
          this.yaw + shakeYaw,
          shakeRoll + deathRoll,
          'YXZ',
        );
        this.camera.quaternion.setFromEuler(_euler);
      }
      if (this.flashlightTarget) {
        this.flashlightTarget.position.set(0, -0.08, -6.0);
      }
      this.camera.updateMatrixWorld(true);
      return;
    }

    if (this.drivingVehicle === 'null_force' && this.house?.nullForce) {
      // Zero-G crisp seated view inside the 2-person white curved-window cabin!
      const eyeW = this.nullForceLocalToWorld3D(
        NULL_FORCE.cabin.eyeRel.x,
        NULL_FORCE.cabin.eyeRel.y,
        NULL_FORCE.cabin.eyeRel.z,
      );
      this.camera.position.set(eyeW.x, eyeW.y, eyeW.z);
      _euler.set(this.pitch + shakePitch + deathPitch, this.yaw + shakeYaw, shakeRoll + deathRoll, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
      this.camera.updateMatrixWorld(true);
      return;
    }

    const bobY = Math.sin(this.bobPhase) * 0.023 * this.bobAmount;
    const bobSide = Math.cos(this.bobPhase * 0.5) * 0.010 * this.bobAmount;
    const idleBreath = Math.sin(elapsed * 1.35) * 0.004;
    let elvRideMotion = (this.inElevator && this.house.elevator)
      ? (this.house.elevator.cabSettleOffset + this.house.elevator.railVibration)
      : 0;
    let podVibSide = 0;
    const hps = this.house.hyperPodSystem;
    if (hps) {
      if (this.inHyperPod && hps.pod && hps.pod.isMoving()) {
        const spdN = hps.pod.speedMs / HYPER_POD.maxSpeedMs;
        const accBoost = Math.min(1, Math.abs(hps.pod.accelMs2 || 0) / HYPER_POD.accelMs2);
        const amp = (0.0018 + spdN * 0.0038 + accBoost * 0.0032);
        elvRideMotion += Math.sin(elapsed * 42.0) * amp;
        podVibSide = Math.cos(elapsed * 31.0) * amp * 0.75;
      } else if (
        (this.inHyperHomeElv && hps.homeElevator?.phase === 'RUNNING')
        || (this.inHyperNullElv && hps.nullElevator?.phase === 'RUNNING')
      ) {
        const activeHE = this.inHyperHomeElv ? hps.homeElevator : hps.nullElevator;
        const vNorm = Math.min(1, Math.abs(activeHE.velY || 0) / HYPER_ELEVATOR_SPEC.maxSpeed);
        elvRideMotion += Math.sin(elapsed * 38.0) * (0.0015 + vNorm * 0.0028);
      }
    }
    const deathDropY = -this.eyeHeight * 0.72 * deathEase;

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    this.camera.position.set(
      this.playerPos.x + rightX * (bobSide + podVibSide),
      this.floorY + this.jumpOffset + this.eyeHeight + deathDropY + bobY + idleBreath + elvRideMotion,
      this.playerPos.z + rightZ * (bobSide + podVibSide),
    );
    _euler.set(Math.max(-1.22, Math.min(1.48, this.pitch + shakePitch + deathPitch)), this.yaw + shakeYaw, shakeRoll + deathRoll, 'YXZ');
    this.camera.quaternion.setFromEuler(_euler);

    if (this.flashlightTarget) {
      this.flashlightTarget.position.set(
        Math.cos(this.bobPhase * 0.5) * 0.14 * this.bobAmount,
        -0.08 + Math.sin(this.bobPhase) * 0.12 * this.bobAmount,
        -6.0,
      );
    }
    this.camera.updateMatrixWorld(true);
  }

  _updateAutomaticDoors(dt) {
    if (this.autoDoorsReadyTimer > 0) this.autoDoorsReadyTimer = Math.max(0, this.autoDoorsReadyTimer - dt);

    const px = this.playerPos.x;
    const pz = this.playerPos.z;
    const py = this.floorY || 0;
    const cl = this.worldToCamperLocal(px, pz);
    const kl = this.worldToKeiLocal(px, pz);
    const al = this.worldToArmorLocal(px, pz);
    const tl = this.worldToContainerLocal(px, pz);
    const k11l = this.house.airshipK11 ? this.worldToK11Local(px, pz) : { lx: -999, lz: -999 };
    const lookX = -Math.sin(this.yaw);
    const lookZ = -Math.cos(this.yaw);
    const cp = this.house.camper.pose;
    const camLookX = lookX * Math.cos(cp.yaw) - lookZ * Math.sin(cp.yaw);
    const camLookZ = lookX * Math.sin(cp.yaw) + lookZ * Math.cos(cp.yaw);

    // Check ALL ground vehicles near the garage compound (moving, coasting, OR parked across gate thresholds!)
    const activeVehicles = ['camper', 'armor', 'kei'];

    for (const d of this.house.interactiveDoors) {
      if (d.forceOpen) continue;
      if (d.autoHoldTimer > 0) d.autoHoldTimer = Math.max(0, d.autoHoldTimer - dt);

      const b = d.collider;
      if (!b) continue;

      // Narrowed Auto Roll-Up Garage Gates (DG-N / DG-S) — reacts closely for foot traffic & approaching/threshold vehicles
      if (d.isGarageGate) {
        let minFootDist = Infinity;
        let minVehDist = Infinity;
        if (this.currentFloor === 1 && !this.drivingVehicle && !this._isInSubterraneanCavern()) {
          const cxP = px < b.minX ? b.minX : (px > b.maxX ? b.maxX : px);
          const czP = pz < b.minZ ? b.minZ : (pz > b.maxZ ? b.maxZ : pz);
          minFootDist = Math.hypot(px - cxP, pz - czP);
        }
        for (const vKey of activeVehicles) {
          const vObj = this._getVehicleObj(vKey);
          if (!vObj || !vObj.pose) continue;
          const vp = vObj.pose;
          if (Math.hypot(vp.cx - (GARAGE.originX + GARAGE.width * 0.5), vp.cz - (GARAGE.originZ + GARAGE.depth * 0.5)) > 36.0) continue;
          const halfLen = vKey === 'armor' ? ARMOR_CAMPER.length * 0.5 : (vKey === 'kei' ? KEI.length * 0.5 : CAMPER.length * 0.5);
          const fx = -Math.sin(vp.yaw);
          const fz = -Math.cos(vp.yaw);
          const pts = [
            [vp.cx, vp.cz],
            [vp.cx + fx * halfLen, vp.cz + fz * halfLen],
            [vp.cx - fx * halfLen, vp.cz - fz * halfLen],
          ];
          if (vKey === 'armor' && this.house.towContainer && this.house.towContainer.hitched) {
            pts.push([this.house.towContainer.pose.cx, this.house.towContainer.pose.cz]);
          }
          for (const [vx, vz] of pts) {
            const cxV = vx < b.minX ? b.minX : (vx > b.maxX ? b.maxX : vx);
            const czV = vz < b.minZ ? b.minZ : (vz > b.maxZ ? b.maxZ : vz);
            minVehDist = Math.min(minVehDist, Math.hypot(vx - cxV, vz - czV));
          }
        }
        const shouldOpenGate = minFootDist < 1.15 || minVehDist < 3.6;
        const keepOpenGate = minFootDist < 1.45 || minVehDist < 4.2;
        const closeGateReady = minFootDist > 1.85 && minVehDist > 5.4;
        if (!d.isOpen && shouldOpenGate) {
          d.isOpen = true;
          d.autoHoldTimer = 1.0;
          if (this.autoDoorsReadyTimer <= 0) this.audio.playShutterClank(false, 'garage_rollup');
          this.adaptive.markShadowsDirty();
        } else if (d.isOpen) {
          if (keepOpenGate) d.autoHoldTimer = 0.8;
          else if (closeGateReady && d.autoHoldTimer <= 0) {
            d.isOpen = false;
            if (this.autoDoorsReadyTimer <= 0) this.audio.playShutterClank(true, 'garage_rollup');
            this.adaptive.markShadowsDirty();
          }
        }
        continue;
      }

      if (this.drivingVehicle) {
        if (d.isK11 && d.isExteriorAirlock && d.isOpen) d.isOpen = false;
        continue;
      }

      let sameFloor = false;
      let tx = px;
      let tz = pz;
      // Tight, realistic close-proximity trigger range for ALL doors!
      let openDist = 0.62;
      let closeDist = 1.08;

      if (d.isK11) {
        const k11 = this.house.airshipK11;
        const airborne = Boolean(k11 && !k11.dockedInSilo && k11.altitudeAGL > 2.2);
        if (airborne && d.isExteriorAirlock) {
          // Pressurized cabin safety interlock: exterior airlock hatch & airstair ramp stay sealed while flying!
          if (d.isOpen) d.isOpen = false;
          continue;
        }
        const silo = this.house.nullErea ? this.house.nullErea.silo : null;
        const k11AtB40 = Boolean(k11 && k11.dockedInSilo && silo && silo.liftProgress < 0.35);
        const k11AtSurf = Boolean(k11 && (!k11.dockedInSilo || (silo && silo.liftProgress > 0.72)));
        sameFloor = this.activeBuilding === 'k11'
          || (this.currentFloor === -40 && k11AtB40)
          || (this.currentFloor === 1 && k11AtSurf && k11.altitudeAGL < 2.2 && Math.abs(py - (k11.pose.y || 0)) < 4.5);
        tx = k11l.lx;
        tz = k11l.lz;
        openDist = d.isExteriorAirlock ? 1.50 : 0.72;
        closeDist = d.isExteriorAirlock ? 2.35 : 1.24;
      } else if (d.isCamper) {
        sameFloor = this.currentFloor === d.floor && (this.activeBuilding === 'camper' || Math.abs(py - (this.house.camper.pose.y || 0)) < 4.5);
        tx = cl.lx;
        tz = cl.lz;
        if (d.id === 'DC-1') {
          openDist = 0.65;
          closeDist = 1.12;
        } else {
          openDist = 0.48;
          closeDist = 0.84;
        }
      } else if (d.isKei) {
        sameFloor = this.currentFloor === 1 && (this.activeBuilding === 'kei' || Math.abs(py - (this.house.kei.pose.y || 0)) < 3.5);
        tx = kl.lx;
        tz = kl.lz;
        openDist = 0.60;
        closeDist = 1.04;
      } else if (d.isArmor) {
        sameFloor = this.currentFloor === 1 && (this.activeBuilding === 'armor' || Math.abs(py - (this.house.armorCamper.pose.y || 0)) < 4.8);
        tx = al.lx;
        tz = al.lz;
        openDist = (d.id === 'DAM-1' || d.id === 'DAM-R') ? 0.68 : 0.56;
        closeDist = (d.id === 'DAM-1' || d.id === 'DAM-R') ? 1.18 : 0.96;
      } else if (d.isContainer) {
        sameFloor = this.currentFloor === 1 && (this.activeBuilding === 'container' || Math.abs(py - (this.house.towContainer.pose.y || 0)) < 4.5);
        tx = tl.lx;
        tz = tl.lz;
        openDist = 0.65;
        closeDist = 1.12;
      } else {
        sameFloor = (d.floor === this.currentFloor)
          || (this.activeFlight !== null && Math.abs(d.floor - this.currentFloor) <= 1);
      }

      if (!sameFloor) {
        if (d.isOpen && d.autoHoldTimer <= 0) {
          d.isOpen = false;
        }
        continue;
      }

      const cx = tx < b.minX ? b.minX : (tx > b.maxX ? b.maxX : tx);
      const cz = tz < b.minZ ? b.minZ : (tz > b.maxZ ? b.maxZ : tz);
      const dist = Math.hypot(tx - cx, tz - cz);

      if (!d.isOpen) {
        let shouldOpen = dist < openDist;
        if (shouldOpen && d.isCamper && d.id !== 'DC-1' && d.id !== 'DC-01' && dist > 0.30) {
          const dmx = (b.minX + b.maxX) * 0.5 - tx;
          const dmz = (b.minZ + b.maxZ) * 0.5 - tz;
          const dmLen = Math.hypot(dmx, dmz) || 1;
          const faceDot = (dmx / dmLen) * camLookX + (dmz / dmLen) * camLookZ;
          if (faceDot < 0.25) shouldOpen = false;
        }
        if (shouldOpen) {
          d.isOpen = true;
          d.autoHoldTimer = 0.50;
          if (this.autoDoorsReadyTimer <= 0) this.audio.playDoor(this._classifyDoorAudioKind(d), true);
          this.adaptive.markShadowsDirty();
        }
      } else {
        if (dist < openDist + 0.12) {
          d.autoHoldTimer = 0.45;
        } else if (dist > closeDist && d.autoHoldTimer <= 0) {
          d.isOpen = false;
          if (this.autoDoorsReadyTimer <= 0) this.audio.playDoor(this._classifyDoorAudioKind(d), false);
          this.adaptive.markShadowsDirty();
        }
      }
    }
  }

  _freezeStaticBuildingMatrices() {
    if (!this.house) return;
    const dynamicSet = new Set();
    if (this.house.fireflies) dynamicSet.add(this.house.fireflies);
    // Discover deepDynamic group inside deepBasement.root so B4F lab & B3F thermal animations keep live matrices!
    const deepRoot = this.house.deepBasement?.root;
    this._deepDynamicGroup = null;
    if (deepRoot) {
      for (const p of this.house.interactiveProps || []) {
        if (p.id === 'lab_uv_mode' || p.id === 'b309_main_loyly' || p.id === 'b308_thermal_cmd') {
          let cur = p.mesh;
          while (cur && cur.parent && cur.parent !== deepRoot) cur = cur.parent;
          if (cur && cur.parent === deepRoot) {
            this._deepDynamicGroup = cur;
            dynamicSet.add(cur);
            break;
          }
        }
      }
    }
    for (const d of this.house.interactiveDoors || []) {
      if (d.pivot) dynamicSet.add(d.pivot);
      if (d.mesh) dynamicSet.add(d.mesh);
      if (d.leaf) dynamicSet.add(d.leaf);
      if (d.panel) dynamicSet.add(d.panel);
    }
    for (const p of this.house.interactiveProps || []) {
      if (p.mesh) dynamicSet.add(p.mesh);
      if (p.group) dynamicSet.add(p.group);
    }
    const freezeRoot = (root) => {
      if (!root) return;
      root.updateMatrixWorld(true);
      root.traverse((obj) => {
        if (dynamicSet.has(obj)) return;
        let cur = obj;
        while (cur && cur !== root) {
          if (dynamicSet.has(cur)) return;
          cur = cur.parent;
        }
        if (obj.isMesh && !obj.userData?.dynamic) {
          obj.matrixAutoUpdate = false;
        }
      });
    };
    freezeRoot(this.house.root);
    freezeRoot(this.house.garage?.root);
    freezeRoot(this.house.deepBasement?.root);
    freezeRoot(this.house.village?.root);
    this.scene.updateMatrixWorld(true);
    this.scene.matrixWorldAutoUpdate = false;
  }

  _isNearAnyShadowCaster(px, pz) {
    const r2 = 75.0 * 75.0;
    const nearPt = (ax, az) => {
      const dx = px - ax;
      const dz = pz - az;
      return dx * dx + dz * dz < r2;
    };
    if (nearPt(TERRENO_WORLD.compoundCenterX, TERRENO_WORLD.compoundCenterZ)) return true;
    if (nearPt(VILLAGE.centerX, VILLAGE.centerZ)) return true;
    if (nearPt(NULL_EREA.originX, NULL_EREA.originZ)) return true;
    const poses = [
      this.house?.camper?.pose,
      this.house?.kei?.pose,
      this.house?.armorCamper?.pose,
      this.house?.towContainer?.pose,
      this.house?.airshipK11?.pose,
    ];
    for (let i = 0; i < poses.length; i++) {
      const p = poses[i];
      if (p && nearPt(p.cx, p.cz)) return true;
    }
    return false;
  }

  _initGpuPrewarmer() {
    this._shaderWarmupQueue = [];
    this._shaderWarmupIdx = 0;
    this._vboWarmupQueue = [];
    this._vboWarmupIdx = 0;
    this._warmupFrameCount = 0;
    this._finalizedPrograms = new WeakSet();
    this._progSeenFrame = new WeakMap();
    if (this.devLiteMode) return;

    this._warmupRT = new THREE.WebGLRenderTarget(1, 1, {
      depthBuffer: true,
      stencilBuffer: false,
    });
    this._warmupScene = new THREE.Scene();
    this._warmupCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    this._warmupCam.position.set(0, 0, 2);
    this._warmupCam.updateMatrixWorld();
    this._warmupMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
    });

    // Tiny pre-compile proxies for Stage 3's _warmupMat (regular + instanced + instanced-color) so Stage 3 never stalls!
    this._warmupTinyGeo = new THREE.BufferGeometry();
    this._warmupTinyGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
    const wpRegular = new THREE.Mesh(this._warmupTinyGeo, this._warmupMat);
    const wpInst = new THREE.InstancedMesh(this._warmupTinyGeo, this._warmupMat, 1);
    const wpInstCol = new THREE.InstancedMesh(this._warmupTinyGeo, this._warmupMat, 1);
    wpInstCol.setColorAt(0, new THREE.Color(1, 1, 1));
    this._warmupMatProxies = [wpRegular, wpInst, wpInstCol];
    this._warmupMatCompiled = false;

    const seenShaderSigs = new Set();
    const seenGeos = new Set();
    const seenInstAttrs = new Set();
    const seenStaticTex = new Set();

    const scanStaticTex = (mat) => {
      if (!mat) return;
      for (let i = 0; i < _TEX_MAT_SLOTS.length; i++) {
        const t = mat[_TEX_MAT_SLOTS[i]];
        if (t && t.isTexture && !t.userData?.texName && !seenStaticTex.has(t)) {
          seenStaticTex.add(t);
          registerStaticTextureForPreload(t);
        }
      }
      if (mat.uniforms) {
        for (const uKey in mat.uniforms) {
          const val = mat.uniforms[uKey]?.value;
          if (val && val.isTexture && !val.userData?.texName && !seenStaticTex.has(val)) {
            seenStaticTex.add(val);
            registerStaticTextureForPreload(val);
          }
        }
      }
    };

    const inspectObj = (obj) => {
      if (!obj || !(obj.isMesh || obj.isPoints || obj.isLine || obj.isSprite)) return;
      const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
      let needCompile = false;
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m) continue;
        scanStaticTex(m);
        const sig = _makeShaderWarmupSig(obj, m);
        if (sig && !seenShaderSigs.has(sig)) {
          seenShaderSigs.add(sig);
          needCompile = true;
        }
      }
      if (needCompile) {
        this._shaderWarmupQueue.push(obj);
      }

      const geo = obj.geometry;
      if (geo && geo.attributes?.position && !obj.isPoints && !obj.isLine) {
        if (obj.isInstancedMesh && obj.instanceMatrix && !seenInstAttrs.has(obj.instanceMatrix)) {
          seenInstAttrs.add(obj.instanceMatrix);
          seenGeos.add(geo);
          this._vboWarmupQueue.push({
            geo,
            kind: 'instanced',
            instMatrix: obj.instanceMatrix,
            instColor: obj.instanceColor || null,
          });
        } else if (!seenGeos.has(geo)) {
          seenGeos.add(geo);
          this._vboWarmupQueue.push({ geo, kind: 'mesh' });
        }
      }
    };

    // Scan zones in nearest-first priority order so starting room & adjacent areas warm first!
    const zonePlan = [
      [this.house?.root, 100],
      [this.house?.garage?.root, 85],
      [this.house?.extElevator?.root, 85],
      [this.house?.elevator?.root, 85],
      [this.house?.camper?.root, 75],
      [this.house?.kei?.root, 75],
      [this.house?.armorCamper?.root, 75],
      [this.house?.towContainer?.root, 75],
      [this.atmosphere?.group, 75],
      [this.house?.village?.root, 55],
      [this.house?.deepBasement?.root, 45],
      [this.house?.nullErea?.root, 35],
      [this.house?.airshipK11?.root, 30],
    ];

    for (let zi = 0; zi < zonePlan.length; zi++) {
      const [rootObj, pri] = zonePlan[zi];
      if (!rootObj) continue;
      prioritizeTexturesForObject(rootObj, pri);
      rootObj.traverse(inspectObj);
    }

    // Include TERRENO shaders (terrain clipmap, river, forest, ecosystems, lakes, vapor, caves, storm, weather)
    if (this.terreno && typeof this.terreno.getWarmupObjects === 'function') {
      const terrenoObjs = this.terreno.getWarmupObjects();
      for (let i = 0; i < terrenoObjs.length; i++) {
        inspectObj(terrenoObjs[i]);
      }
    }
  }

  _prioritizeNearbyZones() {
    if (!this.house) return;
    const cx = this.camera ? this.camera.position.x : this.playerPos.x;
    const cz = this.camera ? this.camera.position.z : this.playerPos.z;
    if (Math.hypot(cx - TERRENO_WORLD.compoundCenterX, cz - TERRENO_WORLD.compoundCenterZ) < 120.0) {
      prioritizeTexturesForObject(this.house.root, 120);
      prioritizeTexturesForObject(this.house.garage?.root, 105);
    }
    if (this.currentFloor <= 0 && this.currentFloor > -40) {
      prioritizeTexturesForObject(this.house.deepBasement?.root, 130);
    }
    if (Math.hypot(cx - VILLAGE.centerX, cz - VILLAGE.centerZ) < 620.0) {
      prioritizeTexturesForObject(this.house.village?.root, 125);
    }
    if (this.currentFloor === -40 || Math.hypot(cx - NULL_EREA.originX, cz - NULL_EREA.originZ) < 950.0) {
      prioritizeTexturesForObject(this.house.nullErea?.root, 125);
      prioritizeTexturesForObject(this.house.airshipK11?.root, 115);
    }
  }

  _hasUnfinalizedPrograms() {
    const progs = this.renderer?.info?.programs;
    if (!progs || !this._finalizedPrograms) return false;
    for (let i = 0; i < progs.length; i++) {
      if (progs[i] && !this._finalizedPrograms.has(progs[i])) return true;
    }
    return false;
  }

  _isPrewarmerActive() {
    if (this.devLiteMode) return false;
    const shadersLeft = this._shaderWarmupQueue ? (this._shaderWarmupQueue.length - this._shaderWarmupIdx) : 0;
    const vbosLeft = this._vboWarmupQueue ? (this._vboWarmupQueue.length - this._vboWarmupIdx) : 0;
    if (shadersLeft > 0 || vbosLeft > 0 || this._hasUnfinalizedPrograms()) return true;
    const q = getTextureQueueStats();
    return (q.readyAlbedo + q.readyNormal + q.readyProc) > 0;
  }

  _releaseVboWarmupScratch() {
    if (this._warmupScene) this._warmupScene.clear();
    if (this._warmupMatProxies) {
      for (let i = 0; i < this._warmupMatProxies.length; i++) {
        if (this._warmupMatProxies[i]?.dispose) this._warmupMatProxies[i].dispose();
      }
      this._warmupMatProxies = null;
    }
    if (this._warmupTinyGeo) { this._warmupTinyGeo.dispose(); this._warmupTinyGeo = null; }
    if (this._warmupRT) { this._warmupRT.dispose(); this._warmupRT = null; }
    if (this._warmupMat) { this._warmupMat.dispose(); this._warmupMat = null; }
    this._warmupScene = null;
    this._warmupCam = null;
  }

  _stepGpuPrewarmer() {
    if (this.devLiteMode || this.disposed || this._contextLost || !this.renderer) return;
    this._warmupFrameCount = (this._warmupFrameCount || 0) + 1;
    const tStart = performance.now();

    // Stage 1A: Async shader compile & link submission (non-blocking when KHR_parallel_shader_compile is present)
    let compiledThisFrame = 0;
    if (!this._warmupMatCompiled && this._warmupMatProxies && this._warmupScene) {
      this._warmupMatCompiled = true;
      for (let i = 0; i < this._warmupMatProxies.length; i++) {
        try {
          this.renderer.compile(this._warmupMatProxies[i], this._warmupCam, this._warmupScene);
        } catch (_) {}
      }
      compiledThisFrame = 1;
    } else if (this._shaderWarmupQueue && this._shaderWarmupIdx < this._shaderWarmupQueue.length) {
      const shaderDeadline = tStart + 2.0;
      while (this._shaderWarmupIdx < this._shaderWarmupQueue.length && compiledThisFrame < 3) {
        if (compiledThisFrame > 0 && performance.now() >= shaderDeadline) break;
        const obj = this._shaderWarmupQueue[this._shaderWarmupIdx++];
        if (!obj || !obj.material) continue;
        const savedChildren = obj.children;
        try {
          if (savedChildren && savedChildren.length > 0) obj.children = _EMPTY_CHILDREN;
          this.renderer.compile(obj, this.camera, this.scene);
        } catch (_) {
        } finally {
          if (savedChildren && savedChildren.length > 0) obj.children = savedChildren;
        }
        compiledThisFrame++;
        if (performance.now() - tStart >= 2.0) break;
      }
    }

    // Stage 1B: Non-blocking WebGLProgram finalization (populates cachedUniforms + cachedAttributes once linked!)
    // Eliminates ALL 400–800ms first-draw gl.getProgramParameter() stalls when turning or entering zones!
    let finalizedThisFrame = 0;
    const progs = this.renderer.info?.programs;
    if (progs && this._finalizedPrograms) {
      for (let i = 0; i < progs.length; i++) {
        const prog = progs[i];
        if (!prog || this._finalizedPrograms.has(prog)) continue;
        let seenFrame = this._progSeenFrame.get(prog);
        if (seenFrame === undefined) {
          this._progSeenFrame.set(prog, this._warmupFrameCount);
          continue;
        }
        const age = this._warmupFrameCount - seenFrame;
        if (age < 2) continue;
        const ready = (typeof prog.isReady === 'function') ? prog.isReady() : true;
        // Never force synchronous gl.getProgramParameter() while KHR_parallel_shader_compile is still linking!
        if (ready || age >= 240) {
          try {
            if (typeof prog.getUniforms === 'function') prog.getUniforms();
            if (typeof prog.getAttributes === 'function') prog.getAttributes();
          } catch (_) {}
          this._finalizedPrograms.add(prog);
          finalizedThisFrame++;
          if (finalizedThisFrame >= 1 || (performance.now() - tStart) >= 1.5) break;
        }
      }
    }

    // Stage 3: Incremental VBO uploads into 1×1 RT with 1-triangle drawRange (uploads full VBO via gl.bufferData with ~0 GPU raster cost!)
    if (
      compiledThisFrame === 0 &&
      finalizedThisFrame === 0 &&
      this._warmupMatCompiled &&
      this._warmupFrameCount >= 4 &&
      this._vboWarmupQueue &&
      this._vboWarmupIdx < this._vboWarmupQueue.length &&
      this._warmupRT
    ) {
      const maxBatch = 12;
      const savedRanges = [];
      let added = 0;
      while (this._vboWarmupIdx < this._vboWarmupQueue.length && added < maxBatch) {
        const item = this._vboWarmupQueue[this._vboWarmupIdx++];
        const geo = item.geo;
        if (!geo || !geo.attributes?.position) continue;
        const maxVerts = geo.index ? geo.index.count : geo.attributes.position.count;
        if (maxVerts < 3) continue;
        savedRanges.push([geo, geo.drawRange.start, geo.drawRange.count]);
        geo.setDrawRange(0, 3);
        let proxy = null;
        if (item.kind === 'instanced' && item.instMatrix) {
          proxy = new THREE.InstancedMesh(geo, this._warmupMat, 0);
          proxy.instanceMatrix = item.instMatrix;
          proxy.instanceColor = item.instColor || null;
          proxy.count = 1;
        } else {
          proxy = new THREE.Mesh(geo, this._warmupMat);
        }
        proxy.frustumCulled = false;
        this._warmupScene.add(proxy);
        added++;
      }
      if (added > 0) {
        const prevRT = this.renderer.getRenderTarget();
        const prevShadow = this.renderer.shadowMap.enabled;
        const prevAutoClear = this.renderer.autoClear;
        try {
          this.renderer.shadowMap.enabled = false;
          this.renderer.autoClear = false;
          this.renderer.setRenderTarget(this._warmupRT);
          this.renderer.render(this._warmupScene, this._warmupCam);
        } catch (_) {
        } finally {
          for (let ri = 0; ri < savedRanges.length; ri++) {
            const [g, s, c] = savedRanges[ri];
            g.setDrawRange(s, c);
          }
          this.renderer.setRenderTarget(prevRT);
          this.renderer.shadowMap.enabled = prevShadow;
          this.renderer.autoClear = prevAutoClear;
          this._warmupScene.clear();
        }
      }
      if (this._vboWarmupIdx >= this._vboWarmupQueue.length) {
        this._releaseVboWarmupScratch();
      }
    }

    // Stage 2: Priority-ordered throttled texture & KTX2 normal GPU upload (max 2 textures + 1 normal/frame)
    if (performance.now() - tStart < 4.5) {
      flushTextureUploadQueue(this.renderer, {
        budgetMs: (compiledThisFrame > 0 || finalizedThisFrame > 0) ? 0.8 : 1.5,
        maxTextures: (compiledThisFrame > 0 || finalizedThisFrame > 0) ? 1 : 2,
        maxNormals: (compiledThisFrame > 0 || finalizedThisFrame > 0) ? 0 : 1,
        maxProc: (compiledThisFrame > 0 || finalizedThisFrame > 0) ? 2 : 4,
      });
    }
  }

  _disposeGpuPrewarmer() {
    this._releaseVboWarmupScratch();
    this._shaderWarmupQueue = null;
    this._vboWarmupQueue = null;
    this._finalizedPrograms = null;
    this._progSeenFrame = null;
  }

  _updateSpatialZoneCulling() {
    if (!this.house) return;
    const isLite = this.devLiteMode;
    const cx = this.camera ? this.camera.position.x : this.playerPos.x;
    const cz = this.camera ? this.camera.position.z : this.playerPos.z;
    const distComp = Math.hypot(cx - TERRENO_WORLD.compoundCenterX, cz - TERRENO_WORLD.compoundCenterZ);
    const distVillage = Math.hypot(cx - VILLAGE.centerX, cz - VILLAGE.centerZ);
    const distNull = Math.hypot(cx - NULL_EREA.originX, cz - NULL_EREA.originZ);
    const k11Pose = this.house.airshipK11?.pose;
    const distK11 = k11Pose ? Math.hypot(cx - k11Pose.cx, cz - k11Pose.cz) : 99999;
    const nfPose = this.house.nullForce?.pose;
    const distNf = nfPose ? Math.hypot(cx - nfPose.cx, cz - nfPose.cz) : 99999;

    const inHouseBasement = this.currentFloor <= 0 && this.currentFloor > -40;
    const sealedUnderground = inHouseBasement && !this.inElevator;
    const deepSubBasement = this.currentFloor <= -2 && this.currentFloor > -40 && !this.inElevator;

    // Proximity-driven lazy zone streaming (keeps startup bundle, RAM, and mesh build cost minimal!)
    if ((inHouseBasement || this.inElevator || this.nearElevator) && !this.house.deepBasement) {
      this.ensureZoneLoaded('deepBasement');
    }
    if ((distVillage < (isLite ? 220.0 : 780.0) || this.activeBuilding === 'village') && !this.house.village) {
      this.ensureZoneLoaded('village');
    }
    if (
      (distNull < (isLite ? 280.0 : 1450.0) || this.currentFloor === -40 || this.inNullElevator || this.onNullLift || this.inHyperNullElv || (this.inHyperPod && distNull < 3500.0))
      && !this.house.nullErea
    ) {
      this.ensureZoneLoaded('nullErea');
    }

    // Hierarchical Group-Level Frustum Culling (7 sphere tests skip 800+ behind-camera child meshes!)
    let frust = null;
    if (this.camera) {
      if (!this._cullFrustum) {
        this._cullFrustum = new THREE.Frustum();
        this._cullProjMat = new THREE.Matrix4();
        this._cullSphere = new THREE.Sphere();
      }
      this.camera.updateMatrixWorld();
      this._cullProjMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      this._cullFrustum.setFromProjectionMatrix(this._cullProjMat);
      frust = this._cullFrustum;
    }
    const inViewSphere = (x, y, z, r) => {
      if (!frust) return true;
      this._cullSphere.set(this._cullSphere.center.set(x, y, z), r);
      return frust.intersectsSphere(this._cullSphere);
    };

    const setZoneVis = (obj, vis, boostPri = 0) => {
      if (!obj) return;
      const wasHidden = !obj.visible;
      obj.visible = vis;
      if (!isLite && vis && wasHidden && boostPri > 0) {
        prioritizeTexturesForObject(obj, boostPri);
      }
    };

    const compR = isLite ? 140.0 : 420.0;
    const extElvR = isLite ? 110.0 : 220.0;
    const vilR = isLite ? 190.0 : 550.0;
    const nullR = isLite ? 240.0 : 900.0;
    const k11R = isLite ? 340.0 : 1400.0;
    const nfR = isLite ? 260.0 : 1800.0;
    const vehR = isLite ? 140.0 : 550.0;
    const inHyperUnder = this.currentFloor === -60 || this.inHyperPod;
    const hideSurface = sealedUnderground || inHyperUnder;

    // Hide entire above-ground compound root when sealed deep underground on B3F/B4F or B60F Hyper-Pod!
    const elvY = this.house.elevator?.cabY ?? this.floorY;
    const showCompound = !deepSubBasement && !inHyperUnder && (
      this.inElevator
        ? elvY > -5.5
        : (
          (distComp < compR && inViewSphere(1.5, 9.0, 4.5, 22.0)) ||
          this.currentFloor === 0 ||
          this.currentFloor === -1 ||
          this.inExtElevator ||
          this.activeBuilding === 'main' ||
          this.activeBuilding === 'annex' ||
          this.activeBuilding === 'storage'
        )
    );
    setZoneVis(this.house.root, showCompound, 110);

    // Per-floor tower cell culling (skip 1F..RF when sealed in B1F/B2F, skip B1F when above ground!)
    const tc = this.house.towerCells;
    if (showCompound && tc) {
      if (this.inElevator) {
        if (tc.b1f) tc.b1f.visible = elvY <= 0.2;
        if (tc.above) tc.above.visible = elvY > -2.0;
      } else if (this.currentFloor === 0 || this.currentFloor === -1) {
        if (tc.b1f) tc.b1f.visible = true;
        if (tc.above) tc.above.visible = false;
      } else {
        if (tc.b1f) tc.b1f.visible = false;
        if (tc.above) tc.above.visible = true;
      }
    }

    // Hide compound's 160+ interior doors/switches/lamps when far outdoors in the forest/valley!
    if (this.house.dynamicGroup) {
      const showCompoundDyn = showCompound && (distComp < (isLite ? 22.0 : 38.0) || this.activeBuilding === 'main' || this.activeBuilding === 'annex' || this.activeBuilding === 'storage');
      this.house.dynamicGroup.visible = showCompoundDyn;
    }

    setZoneVis(this.house.garage?.root, !hideSurface && ((distComp < compR && inViewSphere(17.0, 2.5, 4.0, 15.0)) || this.activeBuilding === 'garage'), 100);
    setZoneVis(this.house.extElevator?.root, !hideSurface && ((distComp < extElvR && inViewSphere(-0.8, 9.0, 1.1, 13.0)) || this.inExtElevator), 95);
    setZoneVis(this.house.elevator?.root, !inHyperUnder && distComp < 26.0 && (this.currentFloor <= 1 && this.currentFloor > -40 || this.inElevator) && (this.activeBuilding === 'main' || this.inElevator), 95);

    const showDeep = !inHyperUnder && (inHouseBasement || this.inElevator);
    setZoneVis(this.house.deepBasement?.root, showDeep, 115);

    // Per-floor spatial cell culling for B2F / B3F / B4F!
    const fc = this.house.deepBasement?.floorCells;
    if (showDeep && fc) {
      if (this.inElevator) {
        if (fc.b2) fc.b2.visible = elvY > -9.0;
        if (fc.b3) fc.b3.visible = elvY <= -5.5 && elvY > -13.0;
        if (fc.b4) fc.b4.visible = elvY <= -11.0;
      } else {
        const nearB3Stair = this.playerPos.x < 2.2 && this.playerPos.z > 9.5;
        if (fc.b2) fc.b2.visible = this.currentFloor === 0 || this.currentFloor === -1 || this.activeFlight === 'st_b2' || this.activeFlight === 'st_b3' || (this.currentFloor === -2 && nearB3Stair);
        if (fc.b3) fc.b3.visible = this.currentFloor === -2 || this.activeFlight === 'st_b3' || (this.currentFloor === -1 && nearB3Stair);
        if (fc.b4) fc.b4.visible = this.currentFloor === -3;
      }
    }

    setZoneVis(this.house.village?.root, !hideSurface && (distVillage < vilR || this.activeBuilding === 'village'), 110);
    setZoneVis(this.house.nullErea?.root, !inHyperUnder && (distNull < nullR || this.currentFloor === -40 || this.inNullElevator || this.onNullLift), 110);
    setZoneVis(this.house.airshipK11?.root, !inHyperUnder && (distK11 < k11R || this.activeBuilding === 'k11' || this.drivingVehicle === 'k11'), 105);
    setZoneVis(this.house.nullForce?.root, !hideSurface && (distNf < nfR || this.activeBuilding === 'null_force' || this.drivingVehicle === 'null_force'), 105);

    const hps = this.house.hyperPodSystem;
    if (hps) {
      setZoneVis(hps.root, true);
      const distHyperHome = Math.hypot(cx - HYPER_HOME_STATION.cx, cz - HYPER_HOME_STATION.cz);
      const distHyperNull = Math.hypot(cx - HYPER_NULL_STATION.cx, cz - HYPER_NULL_STATION.cz);
      const distHyperPod = hps.pod ? Math.hypot(cx - hps.pod.x, cz - hps.pod.z) : 99999;
      const hHomeR = isLite ? 160.0 : 460.0;
      const hNullR = isLite ? 240.0 : 920.0;
      setZoneVis(hps.homeRoot, (!sealedUnderground && distHyperHome < hHomeR) || this.inHyperHomeElv || (inHyperUnder && distHyperHome < 550.0), 110);
      setZoneVis(hps.nullRoot, (!sealedUnderground && distHyperNull < hNullR) || this.inHyperNullElv || (inHyperUnder && distHyperNull < 550.0), 110);
      setZoneVis(hps.podRoot, this.inHyperPod || (inHyperUnder && distHyperPod < 450.0), 110);
      setZoneVis(hps.tunnelRoot, this.inHyperPod || this.currentFloor === -60);
    }

    if (this.house.camper?.root) {
      const p = this.house.camper.pose;
      const py = this.house.camper.root.position.y + 1.8;
      setZoneVis(this.house.camper.root, !hideSurface && ((Math.hypot(cx - p.cx, cz - p.cz) < vehR && inViewSphere(p.cx, py, p.cz, 6.2)) || this.drivingVehicle === 'camper' || this.activeBuilding === 'camper'), 95);
    }
    if (this.house.kei?.root) {
      const p = this.house.kei.pose;
      const py = this.house.kei.root.position.y + 1.1;
      setZoneVis(this.house.kei.root, !hideSurface && ((Math.hypot(cx - p.cx, cz - p.cz) < vehR && inViewSphere(p.cx, py, p.cz, 3.6)) || this.drivingVehicle === 'kei' || this.activeBuilding === 'kei'), 95);
    }
    if (this.house.armorCamper?.root) {
      const p = this.house.armorCamper.pose;
      const py = this.house.armorCamper.root.position.y + 2.2;
      setZoneVis(this.house.armorCamper.root, !hideSurface && ((Math.hypot(cx - p.cx, cz - p.cz) < vehR && inViewSphere(p.cx, py, p.cz, 10.5)) || this.drivingVehicle === 'armor' || this.activeBuilding === 'armor'), 95);
    }
    if (this.house.towContainer?.root) {
      const p = this.house.towContainer.pose;
      const py = this.house.towContainer.root.position.y + 1.8;
      setZoneVis(this.house.towContainer.root, !hideSurface && ((Math.hypot(cx - p.cx, cz - p.cz) < vehR && inViewSphere(p.cx, py, p.cz, 5.2)) || this.activeBuilding === 'container'), 95);
    }
    if (this.house.fireflies) {
      this.house.fireflies.visible = !isLite && !inHyperUnder && distComp < 60.0 && this.currentFloor === 1 && this.currentTodId !== 'day';
    }
    if (this.atmosphere?.group) {
      const inIndoorComp = !inHyperUnder && this.currentFloor >= 1 && (this.activeBuilding === 'main' || this.activeBuilding === 'annex' || this.currentTodId === 'night');
      setZoneVis(this.atmosphere.group, !isLite && inIndoorComp && distComp < 48.0);
    }
  }

  _updateWorldSystems(dt, elapsed) {
    const nowTs = performance.now();
    if (
      !this.devLiteMode ||
      this._lastCullFloor !== this.currentFloor ||
      this._lastCullBldg !== this.activeBuilding ||
      (nowTs - this._lastCullTs) >= 250.0
    ) {
      this._lastCullTs = nowTs;
      this._lastCullFloor = this.currentFloor;
      this._lastCullBldg = this.activeBuilding;
      this._updateSpatialZoneCulling();
    }
    this._updateAutomaticDoors(dt);

    let anyDoorAnimating = false;
    const doorOpenMap = {};
    const anyAutopilotActive = Boolean(this.autopilotRoutes.kei || this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.k11);
    for (const d of this.house.interactiveDoors) {
      doorOpenMap[d.id] = d.progress > 0.12;
      const target = d.isOpen ? 1 : 0;
      if (Math.abs(d.progress - target) > 0.002) {
        // Strict 6m × 6m × 6m player-bubble dynamic animation gate in WORLD space (garage gates exempted during active autopilot!)
        d.pivot.getWorldPosition(_tmpWorldPos);
        const isAutoGate = anyAutopilotActive && d.kind === 'rollup';
        if (!isAutoGate && !this._in6mBubble(_tmpWorldPos.x, _tmpWorldPos.y, _tmpWorldPos.z)) {
          continue;
        }
        anyDoorAnimating = true;
        const speed = d.kind === 'rollup' ? 3.8 : 8.2;
        d.progress += (target - d.progress) * Math.min(1, dt * speed);
        const eased = d.progress * d.progress * (3 - 2 * d.progress);
        if (d.kind === 'swing') d.pivot.rotation.y = d.openAngle * eased;
        else if (d.kind === 'liftgate') d.pivot.rotation.x = d.openAngle * eased;
        else if (d.kind === 'rollup') d.pivot.position.y = d.closedY + d.openLiftY * eased;
        else if (d.axis === 'x') d.pivot.position.x = d.closedPos.x + d.slideDelta * eased;
        else d.pivot.position.z = d.closedPos.z + d.slideDelta * eased;
        d.pivot.updateMatrixWorld(true);
      }
    }

    // Update ARMOR-155 Motorized Iron Storm Shutters (strictly inside 6m × 6m × 6m bubble unless armor autopilot active!)
    if (this.house.armorCamper && this.house.armorCamper.shutters) {
      const ap = this.house.armorCamper.pose;
      const armorY = Number.isFinite(ap.y) ? ap.y : 0;
      if (this.autopilotRoutes.armor || this._in6mBubble(ap.cx, armorY + 1.5, ap.cz)) {
        const sh = this.house.armorCamper.shutters;
        const prevP = sh.shutterProgress;
        sh.updateShutters(dt);
        if (Math.abs(sh.shutterProgress - prevP) > 0.0005) {
          anyDoorAnimating = true;
          if (this.house.armorCamper.root) this.house.armorCamper.root.updateMatrixWorld(true);
        }
      }
    }

    let liftCamDirty = false;
    let elvMotorActive = false;
    let elvMotorSpeedNorm = 0;

    // Real-Time Mark II MRL Traction Elevator (ELV-1: B4F..1F)
    const elv = this.house.elevator;
    if (elv) {
      elv.update(dt);
      const isElvActive = elv.phase !== 'IDLE_OPEN' && elv.phase !== 'IDLE_CLOSED';
      const isElvMoving = elv.phase === 'RUNNING' || elv.phase === 'RELEVELING' || elv.phase === 'BRAKE_RELEASE';
      if (isElvActive) anyDoorAnimating = true;

      if (elv.buttonBeepPending) {
        this.audio.playElevatorButton();
        elv.buttonBeepPending = false;
      }
      if (elv.brakeSoundPending) {
        this.audio.playElevatorBrake(elv.brakeSoundPending === 'engage');
        elv.brakeSoundPending = null;
      }
      if (elv.safetyBeepPending) {
        this.audio.playElevatorSafetyBeep();
        elv.safetyBeepPending = false;
      }
      if (elv.doorSoundPending) {
        this.audio.playElevatorDoor(elv.doorSoundPending === 'open');
        elv.doorSoundPending = null;
      }
      if (elv.chimePending) {
        this.audio.playElevatorChime(elv.chimeDir);
        elv.chimePending = false;
      }
      const hearMotor = (this.inElevator || this.nearElevator) && (elv.phase === 'RUNNING' || elv.phase === 'RELEVELING');
      if (hearMotor) {
        elvMotorActive = true;
        elvMotorSpeedNorm = Math.max(elvMotorSpeedNorm, Math.abs(elv.velocity) / ELEVATOR.maxSpeed);
      }

      if (this.inElevator) {
        if (Math.abs(this.floorY - elv.cabY) > 1e-5) liftCamDirty = true;
        this.floorY = elv.cabY;
        if (elv.phase === 'DOOR_OPENING' || elv.phase === 'IDLE_OPEN') {
          this.currentFloor = elv.currentStopFloor;
        } else if (isElvMoving) {
          let nearFl = this.currentFloor;
          let bestD = Infinity;
          for (const st of ELEVATOR.stops) {
            const d = Math.abs(st.y - elv.cabY);
            if (d < bestD) { bestD = d; nearFl = st.floor; }
          }
          this.currentFloor = nearFl;
        }
      }
    }

    // Exterior Panoramic Attic Express Elevator (ELV-EXT: 1F Courtyard <-> RF Attic 16.10m!)
    const extElv = this.house.extElevator;
    if (extElv) {
      const prevPhase = extElv.phase;
      extElv.update(dt);
      if (extElv.phase !== 'IDLE_OPEN' && extElv.phase !== 'IDLE_CLOSED') anyDoorAnimating = true;
      if (prevPhase === 'RUNNING' && extElv.phase === 'DOOR_OPENING') {
        this.audio.playElevatorChime(extElv.currentStopFloor === 7 ? 1 : -1);
        this.audio.playElevatorDoor(true);
      } else if (prevPhase !== 'DOOR_CLOSING' && extElv.phase === 'DOOR_CLOSING') {
        this.audio.playElevatorDoor(false);
      }
      if (this.inExtElevator && extElv.phase === 'RUNNING') {
        elvMotorActive = true;
        elvMotorSpeedNorm = Math.max(elvMotorSpeedNorm, Math.min(1, Math.abs(extElv.velY || 0) / 5.0));
      }
      if (this.inExtElevator) {
        if (Math.abs(this.floorY - extElv.cabY) > 1e-5) liftCamDirty = true;
        this.floorY = extElv.cabY;
        if (extElv.phase === 'DOOR_OPENING' || extElv.phase === 'IDLE_OPEN') {
          this.currentFloor = extElv.currentStopFloor;
        } else if (extElv.phase === 'RUNNING') {
          this.currentFloor = extElv.cabY > 8.05 ? 7 : 1;
        }
      }
    }

    // NULL EREA 40m High-Speed Underground Elevator (ELV-NULL: GL 0m <-> B40F -40.0m!)
    const nullElv = this.house.nullElevator;
    if (nullElv) {
      const prevPhase = nullElv.phase;
      nullElv.update(dt);
      if (nullElv.phase !== 'IDLE_OPEN' && nullElv.phase !== 'IDLE_CLOSED') anyDoorAnimating = true;
      if (prevPhase === 'RUNNING' && nullElv.phase === 'DOOR_OPENING') {
        this.audio.playElevatorChime(nullElv.currentStopFloor === 1 ? 1 : -1);
        this.audio.playElevatorDoor(true);
      } else if (prevPhase !== 'DOOR_CLOSING' && nullElv.phase === 'DOOR_CLOSING') {
        this.audio.playElevatorDoor(false);
      }
      if (this.inNullElevator && nullElv.phase === 'RUNNING') {
        elvMotorActive = true;
        elvMotorSpeedNorm = Math.max(elvMotorSpeedNorm, Math.min(1, Math.abs(nullElv.velY || 0) / 14.0));
      }
      if (this.inNullElevator) {
        if (Math.abs(this.floorY - nullElv.cabY) > 1e-5) liftCamDirty = true;
        this.floorY = nullElv.cabY;
        if (nullElv.phase === 'DOOR_OPENING' || nullElv.phase === 'IDLE_OPEN') {
          this.currentFloor = nullElv.currentStopFloor;
        } else if (nullElv.phase === 'RUNNING') {
          this.currentFloor = nullElv.cabY < nullElv.groundY - 20.0 ? -40 : 1;
        }
      }
    }

    // HYPER-POD 60m High-Speed Elevators (Home GL <-> B60F & NULL 100m GL <-> B60F) + 500 km/h Maglev Pod!
    const hps = this.house.hyperPodSystem;
    if (hps) {
      const updateHyperElv = (hElv, inFlag, nearFlag) => {
        if (!hElv) return;
        const prevPhase = hElv.phase;
        const active = hElv.update(dt);
        if (active) anyDoorAnimating = true;
        if (inFlag || nearFlag) {
          if (prevPhase === 'RUNNING' && hElv.phase === 'DOOR_OPENING') {
            this.audio.playElevatorChime(hElv.currentStopFloor === 1 ? 1 : -1);
            this.audio.playElevatorDoor(true);
          } else if (prevPhase !== 'DOOR_CLOSING' && hElv.phase === 'DOOR_CLOSING') {
            this.audio.playElevatorDoor(false);
          }
          if (hElv.phase === 'RUNNING') {
            elvMotorActive = true;
            elvMotorSpeedNorm = Math.max(elvMotorSpeedNorm, Math.min(1.0, Math.abs(hElv.velY || 0) / HYPER_ELEVATOR_SPEC.maxSpeed));
          }
        }
        if (inFlag) {
          if (Math.abs(this.floorY - hElv.cabY) > 1e-5) liftCamDirty = true;
          this.floorY = hElv.cabY;
          if (hElv.phase === 'DOOR_OPENING' || hElv.phase === 'IDLE_OPEN') {
            this.currentFloor = hElv.currentStopFloor;
          } else if (hElv.phase === 'RUNNING') {
            this.currentFloor = hElv.cabY < hElv.groundY - 12.0 ? -60 : 1;
          }
        }
      };

      updateHyperElv(hps.homeElevator, this.inHyperHomeElv, this.nearHyperHomeElv);
      updateHyperElv(hps.nullElevator, this.inHyperNullElv, this.nearHyperNullElv);

      const hPod = hps.pod;
      if (hPod) {
        const podActive = hPod.update(dt, elapsed, this.inHyperPod);
        if (podActive) anyDoorAnimating = true;

        if (this.inHyperPod) {
          if (this._lastSyncedPodX === null || this._lastSyncedPodZ === null) {
            this._lastSyncedPodX = hPod.x;
            this._lastSyncedPodZ = hPod.z;
          }
          const dx = hPod.x - this._lastSyncedPodX;
          const dz = hPod.z - this._lastSyncedPodZ;
          this._lastSyncedPodX = hPod.x;
          this._lastSyncedPodZ = hPod.z;
          if (Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6) {
            this.playerPos.x += dx;
            this.playerPos.z += dz;
            liftCamDirty = true;
          }
          const targetPodFloorY = hPod.y + hPod.levLiftY + HYPER_POD.cabin.floorOffsetY;
          if (Math.abs(this.floorY - targetPodFloorY) > 1e-5) liftCamDirty = true;
          this.floorY = targetPodFloorY;
          this.currentFloor = -60;
        }

        const distPod = Math.hypot(this.playerPos.x - hPod.x, this.playerPos.z - hPod.z);
        const hearPod = this.inHyperPod || (this.currentFloor === -60 && distPod < 42.0);
        if (hPod.pendingEvent) {
          const ev = hPod.pendingEvent;
          hPod.pendingEvent = null;
          if (hearPod && this.audio.playHyperPodEvent) {
            this.audio.playHyperPodEvent(ev);
          }
          if (ev === 'arrive_chime' && hearPod && this.callbacks.onStatusToast) {
            const msg = hPod.progress > 0.5
              ? 'NULL EREA 100m 地下駅に到着しました（60m高速エレベーターで地上へ）'
              : '自宅 B60F 地下駅に到着しました（60m高速エレベーターで地上へ）';
            this.callbacks.onStatusToast(msg, 'ok');
          }
        }

        if (this.audio.updateHyperPodAudio) {
          const podSpdNorm = hPod.speedMs / HYPER_POD.maxSpeedMs;
          const podAccNorm = Math.max(-1, Math.min(1, (hPod.accelMs2 || 0) / HYPER_POD.accelMs2));
          const podLev = hPod.phase === 'LEVITATING' || hPod.isMoving();
          this.audio.updateHyperPodAudio(hearPod && (hPod.isMoving() || hPod.phase === 'LEVITATING'), podSpdNorm, podAccNorm, podLev);
        }

        if (this.callbacks.onHyperPodChange) {
          const showHud = this.inHyperPod;
          const spd = Math.round(hPod.speedKmh || 0);
          const remKm = (hPod.remainingDistM || 0) / 1000;
          const sig = showHud
            ? `${hPod.phase}|${spd}|${remKm.toFixed(1)}|${hPod.direction}|${Math.round((hPod.progress || 0) * 1000)}`
            : 'off';
          if (sig !== this._lastHyperPodHudSig) {
            this._lastHyperPodHudSig = sig;
            this.callbacks.onHyperPodChange(showHud, {
              phase: hPod.phase,
              speedKmh: spd,
              remainingDistM: hPod.remainingDistM || 0,
              etaSec: hPod.etaSec || 0,
              progress: hPod.progress || 0,
              direction: hPod.direction,
              isMoving: hPod.isMoving(),
              canSkip: hPod.isMoving() && (hPod.remainingDistM || 0) > HYPER_POD.skipApproachDistM + 150.0,
              sectorJp: getHyperSectorLabelJp(hPod.progress || 0),
              destinationJp: hPod.direction > 0 ? 'NULL EREA 100m駅' : '自宅 B60F駅',
            });
          }
        }
      }
    }

    this.audio.updateElevatorMotor(elvMotorActive, elvMotorSpeedNorm);

    // NULL EREA SILO-40: 44-Plate Multi-Layer Articulated Roof & 40m Giant Hydraulic Mega-Lift!
    const nullSilo = this.house.nullErea ? this.house.nullErea.silo : null;
    if (nullSilo) {
      const windVec = this.terreno && this.terreno.storm && this.terreno.storm.getIntensity() > 0.02
        ? this.terreno.storm.getWind()
        : null;
      const siloMoving = nullSilo.update(dt, elapsed, windVec);
      if (siloMoving) anyDoorAnimating = true;
      if (nullSilo.stageEventPending) {
        const stg = nullSilo.stageEventPending;
        nullSilo.stageEventPending = null;
        if (Math.hypot(this.playerPos.x - NULL_EREA.originX, this.playerPos.z - NULL_EREA.originZ) < 160.0) {
          this.audio.playSiloHydraulic(stg);
          if (stg === 'unlock' && this.audio.playSiloBlastKlaxon) this.audio.playSiloBlastKlaxon();
          if ((stg === 'lift' || stg === 'stow_start') && this.audio.playSiloCryoPurge) this.audio.playSiloCryoPurge();
        }
      }
      if (this.house.airshipK11 && this.house.airshipK11.dockedInSilo) {
        this.house.airshipK11.pose.y = nullSilo.liftY;
        this.house.airshipK11.syncTransform();
      }
      if (this.onNullLift) {
        if (Math.abs(this.floorY - nullSilo.liftY) > 1e-5) liftCamDirty = true;
        this.floorY = nullSilo.liftY;
        this.currentFloor = nullSilo.liftProgress >= 0.5 ? 1 : -40;
      }
    }

    if (liftCamDirty) {
      this._updateCameraTransform(elapsed);
    }

    if (this.drivingVehicle !== 'k11' && this.activeBuilding !== 'k11') {
      this.audio.updateAirshipEngine(false, 0);
    }

    let deepAnimUpdated = false;
    if (!this.devLiteMode) {
      if (this.house.b4Lab && this.currentFloor === -3) {
        this.house.b4Lab.update(dt, elapsed);
        deepAnimUpdated = true;
      }
      if (this.house.b3Thermal && this.currentFloor === -2) {
        this.house.b3Thermal.update(dt, elapsed);
        deepAnimUpdated = true;
      }
      if (deepAnimUpdated && this._deepDynamicGroup) {
        this._deepDynamicGroup.updateMatrixWorld(true);
      }
    }

    this.house.windTimeUniform.value = elapsed;
    this._syncCameraFrustum();
    const deepSub = this.devLiteMode ? false : this._isInSubterraneanCavern(this.camera.position.x, this.camera.position.z, this.camera.position.y);

    if (this.terreno) {
      let flashState = null;
      let rps = null;
      if (!this.devLiteMode) {
        if (this.flashlightOn) {
          this.camera.getWorldPosition(_flashWorldPos);
          this.camera.getWorldDirection(_flashWorldDir);
          flashState = { enabled: true, position: _flashWorldPos, direction: _flashWorldDir, intensity: 4.5 };
        }

        // REAL ENGINE 1.0: Zero-allocation live physical field state (player capsule + 5 vehicle 3D OBBs + K-11 downwash)
        if (!this._realPhysState) {
          this._realPhysState = {
            playerX: 0, playerY: 0, playerZ: 0,
            playerVx: 0, playerVz: 0,
            playerRadius: 0.44, playerHeight: 1.72, inVehicle: false,
            vehicles: [
              { pose: this.house.camper?.pose, halfW: CAMPER.width * 0.5, halfL: CAMPER.length * 0.5, halfH: 1.55, centerOffsetY: 1.65, speed: 0 },
              { pose: this.house.armorCamper?.pose, halfW: ARMOR_CAMPER.width * 0.5, halfL: ARMOR_CAMPER.length * 0.5, halfH: 1.85, centerOffsetY: 1.98, speed: 0 },
              { pose: this.house.towContainer?.pose, halfW: TOW_CONTAINER.width * 0.5, halfL: TOW_CONTAINER.length * 0.5, halfH: 1.52, centerOffsetY: 1.70, speed: 0 },
              { pose: this.house.kei?.pose, halfW: KEI.width * 0.5, halfL: KEI.length * 0.5, halfH: 0.90, centerOffsetY: 0.96, speed: 0 },
              { pose: this.house.airshipK11?.pose, halfW: AIRSHIP_K11.cabin.outerWidth * 0.5, halfL: AIRSHIP_K11.cabin.outerLength * 0.5, halfH: 2.25, centerOffsetY: 2.40, speed: 0 },
            ],
            k11: { active: false, x: 0, y: 0, z: 0, downwash: 0 },
          };
        }
        rps = this._realPhysState;
        rps.playerX = this.playerPos.x;
        rps.playerY = this.floorY + this.jumpOffset;
        rps.playerZ = this.playerPos.z;
        rps.playerVx = this.playerVel.x;
        rps.playerVz = this.playerVel.z;
        rps.playerHeight = this.crouching ? 1.18 : 1.72;
        rps.inVehicle = Boolean(
          this.drivingVehicle ||
          this.activeBuilding === 'camper' || this.activeBuilding === 'armor' ||
          this.activeBuilding === 'container' || this.activeBuilding === 'kei' ||
          this.activeBuilding === 'k11',
        );
        rps.vehicles[0].speed = this.house.camper?.speed || 0;
        rps.vehicles[1].speed = this.house.armorCamper?.speed || 0;
        rps.vehicles[2].speed = this.house.towContainer?.hitched ? (this.house.armorCamper?.speed || 0) : 0;
        rps.vehicles[3].speed = this.house.kei?.speed || 0;
        const k11Obj = this.house.airshipK11;
        rps.vehicles[4].speed = (k11Obj?.groundSpeedKmh || 0) / 3.6;
        if (k11Obj && !k11Obj.dockedInSilo) {
          rps.k11.active = true;
          rps.k11.x = k11Obj.pose.cx;
          rps.k11.y = k11Obj.pose.y;
          rps.k11.z = k11Obj.pose.cz;
          rps.k11.downwash = Math.min(1.6, 0.55 + Math.abs(k11Obj.velY || 0) * 0.12 + (k11Obj.groundSpeedKmh || 0) * 0.004);
        } else {
          rps.k11.active = false;
          rps.k11.downwash = 0;
        }
      }

      this.terreno.update(this.camera.position, elapsed, flashState, rps);

      // Step 3 simultaneous BIO-WALKER G4 articulated walking NPCs (surface + B60F 1,000 km/h pod transit!)
      if (this.npcSystem && !this.devLiteMode && (!deepSub || this.currentFloor === -60)) {
        const nctx = this._npcWorldCtx;
        nctx.playerX = this.playerPos.x;
        nctx.playerY = this.floorY + this.jumpOffset;
        nctx.playerZ = this.playerPos.z;
        nctx.playerInHomeElv = Boolean(this.inHyperHomeElv);
        nctx.playerInNullElv = Boolean(this.inHyperNullElv);
        nctx.playerInPod = Boolean(this.inHyperPod);
        nctx.hyperPodSystem = this.house.hyperPodSystem || null;

        // Live NULL FIRE threat vector for NPC panic escape sprint!
        const nf = this.nullFire;
        const nfActive = Boolean(nf && typeof nf.isActive === 'function' && nf.isActive());
        nctx.nullFire.active = nfActive;
        if (nfActive && nf.pos) {
          nctx.nullFire.x = nf.pos.x;
          nctx.nullFire.y = nf.pos.y;
          nctx.nullFire.z = nf.pos.z;
          nctx.nullFire.vx = nf.vel ? nf.vel.x : 0;
          nctx.nullFire.vz = nf.vel ? nf.vel.z : 0;
          nctx.nullFire.speedMs = nf.speedMs || 0;
        }

        const obs = nctx.obstacles;
        // [0] Player (active on same level when on foot — enables left/right shoulder-bump!)
        obs[0].x = !rps.inVehicle ? this.playerPos.x : 1e9;
        obs[0].z = !rps.inVehicle ? this.playerPos.z : 1e9;
        obs[0].speed = Math.hypot(this.playerVel.x, this.playerVel.z);
        // [1..4] Camper, Armor, Container, Kei (enables vehicle collision & high-speed near-miss evasion!)
        const cp = this.house.camper?.pose;
        obs[1].x = cp ? cp.cx : 1e9; obs[1].z = cp ? cp.cz : 1e9; obs[1].speed = Math.abs(this.house.camper?.speed || 0);
        const ap = this.house.armorCamper?.pose;
        obs[2].x = ap ? ap.cx : 1e9; obs[2].z = ap ? ap.cz : 1e9; obs[2].speed = Math.abs(this.house.armorCamper?.speed || 0);
        const tp = this.house.towContainer?.pose;
        obs[3].x = tp ? tp.cx : 1e9; obs[3].z = tp ? tp.cz : 1e9; obs[3].speed = this.house.towContainer?.hitched ? obs[2].speed : 0;
        const kp = this.house.kei?.pose;
        obs[4].x = kp ? kp.cx : 1e9; obs[4].z = kp ? kp.cz : 1e9; obs[4].speed = Math.abs(this.house.kei?.speed || 0);
        nctx.playerFloor = this.currentFloor;
        nctx.canRequestVehicleTrip = Boolean(!this.drivingVehicle && !this.autopilotRoutes.kei && !this.autopilotRoutes.camper);
        this._lastElapsedSec = elapsed;

        // Classify Player's Live Action for NPC Eyewitness Memory ("プレイヤーの行動を視認して記憶!")
        const pSpd = Math.hypot(this.playerVel.x, this.playerVel.z);
        const curVehObj = this.drivingVehicle === 'camper' ? this.house.camper
          : (this.drivingVehicle === 'armor' ? this.house.armorCamper
            : (this.drivingVehicle === 'kei' ? this.house.kei : null));
        const curVehSpd = curVehObj ? Math.abs(curVehObj.speed || 0) : 0;
        let pActId = 0; // IDLE_STAND
        if (this.inHyperPod || this.currentFloor === -60) pActId = 6; // POD_TRAVEL
        else if (this.drivingVehicle === 'k11' || this.inNullForce) pActId = 5; // FLYING_CRAFT
        else if (curVehObj) pActId = curVehSpd > 24.0 ? 4 : 3; // DRIVING_RECKLESS vs DRIVING_CALM
        else if (nfActive && nf.pos && Math.hypot(this.playerPos.x - nf.pos.x, this.playerPos.z - nf.pos.z) < 95.0) pActId = 9; // FOUGHT_NULL_FIRE
        else if (pSpd > 3.6) pActId = 2; // SPRINTING
        else if (pSpd > 0.35) pActId = 1; // WALKING
        nctx.playerActionId = pActId;

        const todCur = this.terreno?.getTimeOfDay ? this.terreno.getTimeOfDay() : null;
        nctx.nightFactor = todCur && typeof todCur.sunElevation === 'number' ? Math.max(0, Math.min(1, -todCur.sunElevation * 2.5 + 0.15)) : 0;
        nctx.stormInt = this.terreno?.storm ? this.terreno.storm.getIntensity() : 0;

        // Compute real Vehicle Cabin G-Forces (latG / lonG / bumpG) so rough driving makes NPCs lurch & fall!
        const activeVk = (this.drivingVehicle === 'camper' || this.drivingVehicle === 'armor' || this.drivingVehicle === 'kei')
          ? this.drivingVehicle
          : ((this.activeBuilding === 'camper' || this.activeBuilding === 'armor' || this.activeBuilding === 'kei')
            ? this.activeBuilding
            : (this.npcChauffeur.active ? this.npcChauffeur.vehicleKey : null));
        const makeVehPose = (key, vObj) => {
          if (!vObj || !vObj.pose) return null;
          return {
            key, cx: vObj.pose.cx, y: vObj.pose.y ?? this.terreno.getHeightAt(vObj.pose.cx, vObj.pose.cz),
            cz: vObj.pose.cz, yaw: vObj.pose.yaw || 0, pitch: vObj.pose.pitch || 0, roll: vObj.pose.roll || 0,
            speedMs: Math.abs(vObj.speed || 0), latG: 0, lonG: 0, bumpG: 0,
          };
        };
        const vMap = {
          camper: makeVehPose('camper', this.house.camper),
          armor: makeVehPose('armor', this.house.armorCamper),
          kei: makeVehPose('kei', this.house.kei),
        };
        const pv = activeVk ? vMap[activeVk] : null;
        if (pv) {
          const avObj = activeVk === 'camper' ? this.house.camper : (activeVk === 'armor' ? this.house.armorCamper : this.house.kei);
          const vx = Number(avObj?.velX ?? (-Math.sin(pv.yaw) * (avObj?.speed || 0)));
          const vz = Number(avObj?.velZ ?? (-Math.cos(pv.yaw) * (avObj?.speed || 0)));
          const vy = Number(avObj?.velY ?? 0);
          const safeD = Math.max(0.012, dt);
          if (this._vehKinPrev.key === activeVk) {
            const ax = (vx - this._vehKinPrev.vx) / safeD;
            const az = (vz - this._vehKinPrev.vz) / safeD;
            const ay = Math.abs(vy - this._vehKinPrev.vy) / safeD;
            const fx = -Math.sin(pv.yaw), fz = -Math.cos(pv.yaw);
            const rx = Math.cos(pv.yaw), rz = -Math.sin(pv.yaw);
            const yawRate = _wrapAnglePi(pv.yaw - this._vehKinPrev.yaw) / safeD;
            pv.lonG = (ax * fx + az * fz) / 9.81;
            pv.latG = (ax * rx + az * rz + yawRate * pv.speedMs * 0.45) / 9.81;
            pv.bumpG = (ay / 9.81) + Math.abs(pv.roll || 0) * 0.9 + Math.abs(pv.pitch || 0) * 0.5;
          }
          this._vehKinPrev.vx = vx; this._vehKinPrev.vy = vy; this._vehKinPrev.vz = vz;
          this._vehKinPrev.yaw = pv.yaw; this._vehKinPrev.key = activeVk;
        }
        nctx.playerVehicle = pv;
        nctx.vehiclesByKey = vMap;

        // Step Endless NPC-Curated Scenic Road Trip when NPC Chauffeur is dwelling at a scenic spot!
        if (this.npcChauffeur && this.npcChauffeur.active && this.crowd300) {
          const vk = this.npcChauffeur.vehicleKey;
          if (!this.autopilotRoutes[vk]) {
            this.npcChauffeur.dwellTimer -= dt;
            if (this.npcChauffeur.dwellTimer <= 0) {
              const drv = this.crowd300.citizens[this.npcChauffeur.driverIdx];
              if (drv && drv.isChauffeur) {
                const nextDest = this.crowd300.pickNextRecommendedDestination(drv);
                this.npcChauffeur.destNameJp = nextDest.nameJp;
                this.npcChauffeur.dwellTimer = 0;
                drv.lastReactionJp = nextDest.reasonJp;
                if (typeof this.setAutopilotDestination === 'function') {
                  this.setAutopilotDestination(vk, nextDest.x, nextDest.z, `NPC運転(${drv.nameJp}→${nextDest.nameJp})`);
                }
                this._notifyStatus(nextDest.reasonJp, 'ok');
                this._notifyDriveHUD();
              } else {
                this.npcChauffeur.active = false;
              }
            }
          }
        }

        nctx.wildlife = this.pocoZeroAiMode ? null : (this.wildlife2500 || null);
        nctx.remoteAiBridge = this.remoteAiBridge || null;
        const activeAutoRoute = this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.kei || this.autopilotRoutes.k11 || null;
        const autoPts = activeAutoRoute?.points;
        nctx.autopilotGoal = autoPts && autoPts.length > 0 ? autoPts[autoPts.length - 1] : null;
        nctx.k11Pose = this.house.airshipK11?.pose || null;
        nctx.nullForcePose = this.house.nullForce?.pos || null;
        nctx.frontClearance = Number.isFinite(this._lastAerialFrontClr) ? this._lastAerialFrontClr : 1.0;

        if (this.pocoZeroAiMode) {
          // ⚡ ZERO-AI PURE 3D RENDERER MODE (POCO F7 runs 0.00 ms NPC / Animal / Vehicle AI!)
          // All 4 Colab Pro High-RAM CPUs stream smooth binary state -> POCO renders InstancedMeshes at 60-120 FPS!
          if (this.partnerApex) this.partnerApex.update(dt, elapsed, nctx);
          if (this.colabOvermind) this.colabOvermind.update(dt, elapsed, nctx);
          if (this.colabWildlife) this.colabWildlife.update(dt, elapsed, nctx);
          if (this.colabVehicles) this.colabVehicles.update(dt, elapsed, nctx);
          if (this.renoLegion) this.renoLegion.update(dt, elapsed, nctx);
          if (this.adaptive?.setInterpTelemetry) {
            const dispFps = this._aiInterp && this._aiInterp.emaRawDtMs > 0.5 ? (1000 / this._aiInterp.emaRawDtMs) : 60;
            this.adaptive.setInterpTelemetry({
              active: Boolean(this.adaptive?.isFrameInterpActive && this.adaptive.isFrameInterpActive()),
              simHz: 0, // 0 = 100% Cloud Offloaded!
              ratio: 1.0,
              phaseSplit: false,
            });
          }
        } else {
          const interpActive = Boolean(this.adaptive?.isFrameInterpActive && this.adaptive.isFrameInterpActive());
          if (interpActive && this._aiInterp) {
            const st = this._aiInterp;
            const targetSimHz = st.emaRawDtMs > 20.5 ? 20 : (st.emaRawDtMs > 16.5 ? 24 : 28);
            st.simInterval += ((1 / targetSimHz) - st.simInterval) * Math.min(1, dt * 3.0);
            const simInt = st.simInterval;
            st.crowdAccum = Math.min(simInt * 2.0, st.crowdAccum + dt);
            st.wildAccum = Math.min(simInt * 2.0, st.wildAccum + dt);

            let steppedCrowd = false;
            if (st.crowdAccum >= simInt) {
              const stepDt = Math.min(0.065, st.crowdAccum);
              st.crowdAccum = Math.max(0, st.crowdAccum - simInt);
              if (this.crowd300) this.crowd300.update(stepDt, elapsed, nctx);
              if (this.remoteAiBridge) this.remoteAiBridge.flushCrowdBatch();
              steppedCrowd = true;
            } else if (this.crowd300?.renderInterpolated) {
              this.crowd300.renderInterpolated(Math.max(0, Math.min(1, st.crowdAccum / simInt)), elapsed, nctx);
            }

            if (st.wildAccum >= simInt && (!steppedCrowd || st.wildAccum >= simInt * 1.45)) {
              const stepDt = Math.min(0.065, st.wildAccum);
              st.wildAccum = Math.max(0, st.wildAccum - simInt);
              this.npcSystem.update(stepDt, elapsed, nctx);
              if (this.wildlife2500) this.wildlife2500.update(stepDt, elapsed, nctx);
              if (this.partnerApex) this.partnerApex.update(stepDt, elapsed, nctx);
              if (this.renoLegion) this.renoLegion.update(stepDt, elapsed, nctx);
              if (this.colabOvermind) this.colabOvermind.update(stepDt, elapsed, nctx);
              if (this.colabWildlife) this.colabWildlife.update(stepDt, elapsed, nctx);
              if (this.colabVehicles) this.colabVehicles.update(stepDt, elapsed, nctx);
            } else {
              const alphaW = Math.max(0, Math.min(1, st.wildAccum / simInt));
              if (this.wildlife2500?.renderInterpolated) this.wildlife2500.renderInterpolated(alphaW, elapsed, nctx);
              if (this.partnerApex?.renderInterpolated) this.partnerApex.renderInterpolated(alphaW, elapsed, nctx);
              if (this.renoLegion?.renderInterpolated) this.renoLegion.renderInterpolated(alphaW, elapsed, nctx);
              if (this.colabOvermind?.renderInterpolated) this.colabOvermind.renderInterpolated(alphaW, elapsed, nctx);
              if (this.colabWildlife?.renderInterpolated) this.colabWildlife.renderInterpolated(alphaW, elapsed);
              if (this.colabVehicles?.renderInterpolated) this.colabVehicles.renderInterpolated(alphaW);
            }

            const dispFps = st.emaRawDtMs > 0.5 ? (1000 / st.emaRawDtMs) : 60;
            const simHz = 1 / simInt;
            if (this.adaptive?.setInterpTelemetry) {
              this.adaptive.setInterpTelemetry({
                active: true,
                simHz: Math.round(simHz),
                ratio: Number(Math.max(1.0, dispFps / simHz).toFixed(2)),
                phaseSplit: true,
              });
            }
          } else {
            this.npcSystem.update(dt, elapsed, nctx);
            if (this.crowd300) {
              this.crowd300.update(dt, elapsed, nctx);
              if (this.remoteAiBridge) this.remoteAiBridge.flushCrowdBatch();
            }
            if (this.wildlife2500) this.wildlife2500.update(dt, elapsed, nctx);
            if (this.partnerApex) this.partnerApex.update(dt, elapsed, nctx);
            if (this.renoLegion) this.renoLegion.update(dt, elapsed, nctx);
            if (this.colabOvermind) this.colabOvermind.update(dt, elapsed, nctx);
            if (this.colabWildlife) this.colabWildlife.update(dt, elapsed, nctx);
            if (this.colabVehicles) this.colabVehicles.update(dt, elapsed, nctx);
            if (this.adaptive?.setInterpTelemetry) {
              const dispFps = this._aiInterp && this._aiInterp.emaRawDtMs > 0.5 ? (1000 / this._aiInterp.emaRawDtMs) : 30;
              this.adaptive.setInterpTelemetry({
                active: false,
                simHz: Math.round(dispFps),
                ratio: 1.0,
                phaseSplit: false,
              });
            }
          }
        }
      }

      const tod = this.terreno.getTimeOfDay();
      const stormInt = (!this.devLiteMode && this.terreno.storm) ? this.terreno.storm.getIntensity() : 0;
      const lightning = (!this.devLiteMode && this.terreno.storm) ? this.terreno.storm.getLightningFlash() : 0;
      const weatherLightning = (!this.devLiteMode && this.terreno.atmoUniforms?.uWeatherLightning?.value) || 0;

      if (tod && this.moonLight) {
        const sd = this.terreno.atmoUniforms.uSunDir.value;
        const nearComp = Math.hypot(this.playerPos.x - 1.5, this.playerPos.z - 4.5) < 35.0;
        const tx = nearComp ? 0.5 : this.playerPos.x;
        const ty = nearComp ? 7.5 : this.floorY + 2.0;
        const tz = nearComp ? 4.5 : this.playerPos.z;
        this.moonLight.target.position.set(tx, ty, tz);
        this.moonLight.position.set(tx + sd.x * 46.0, ty + sd.y * 46.0, tz + sd.z * 46.0);
        this.moonLight.updateMatrixWorld();
        this.moonLight.target.updateMatrixWorld();
        if (!this.devLiteMode && this.terreno.storm?.group?.visible) this.terreno.storm.group.updateMatrixWorld(true);
        if (this.house.airshipK11?.root?.visible) this.house.airshipK11.root.updateMatrixWorld(true);
        if (this.house.nullForce?.root?.visible) this.house.nullForce.root.updateMatrixWorld(true);
        if (this.house.nullErea?.root?.visible) this.house.nullErea.root.updateMatrixWorld(true);
        if (this.house.extElevator?.root?.visible) this.house.extElevator.root.updateMatrixWorld(true);
        if (this.house.elevator?.root?.visible) this.house.elevator.root.updateMatrixWorld(true);
        if (this.house.hyperPodSystem?.root?.visible) {
          const hSys = this.house.hyperPodSystem;
          if (hSys.homeRoot?.visible) hSys.homeRoot.updateMatrixWorld(true);
          if (hSys.nullRoot?.visible) hSys.nullRoot.updateMatrixWorld(true);
          if (hSys.podRoot?.visible) hSys.podRoot.updateMatrixWorld(true);
          if (hSys.tunnelRoot?.visible) hSys.tunnelRoot.updateMatrixWorld(true);
        }
        // Real-time severe storm darkening + subterranean cavern darkening + futuristic B60F white-station fill + lightning!
        const inHyperB60 = this.currentFloor === -60 || this.inHyperPod;
        if (this.devLiteMode) {
          this.moonLight.intensity = 1.15;
          this.hemiLight.intensity = 1.65;
        } else if (inHyperB60) {
          this.moonLight.intensity = 0.08;
          this.hemiLight.intensity = 0.72;
          if (this.northMoon) this.northMoon.intensity = 0.04;
        } else if (deepSub) {
          this.moonLight.intensity = 0.03;
          this.hemiLight.intensity = 0.08;
          if (this.northMoon) this.northMoon.intensity = 0.02;
        } else {
          const effFlash = Math.max(lightning, weatherLightning);
          this.moonLight.intensity = tod.sunIntensity * (1.0 - stormInt * 0.72) + effFlash * 3.8;
          this.hemiLight.intensity = tod.hemiIntensity * (1.0 - stormInt * 0.45) + effFlash * 1.4;
          if (this.northMoon) {
            this.northMoon.intensity = this._baseNorthMoonIntensity * (1.0 - stormInt * 0.65) + effFlash * 0.9;
          }
        }
        if (this.scene.background) {
          if (inHyperB60) {
            this.scene.background.setHex(0x050c18);
          } else if (deepSub) {
            this.scene.background.setHex(0x05070c);
          } else {
            const sh = this.terreno.atmoUniforms.uSkyHorizon.value;
            const sr = sh.r ?? sh.x ?? 0.5;
            const sg = sh.g ?? sh.y ?? 0.6;
            const sb = sh.b ?? sh.z ?? 0.7;
            const effFlash = Math.max(lightning, weatherLightning);
            this.scene.background.setRGB(
              Math.min(1, sr + effFlash * 0.42),
              Math.min(1, sg + effFlash * 0.46),
              Math.min(1, sb + effFlash * 0.52),
            );
          }
        }
        if (this.scene.fog) {
          if (inHyperB60) {
            this.scene.fog.color.setHex(0x050c18);
          } else if (deepSub) {
            this.scene.fog.color.setHex(0x05070c);
          } else {
            const af = this.terreno.atmoUniforms.uAerialFogColor.value;
            this.scene.fog.color.setRGB(af.r ?? af.x ?? 0.5, af.g ?? af.y ?? 0.6, af.b ?? af.z ?? 0.7);
          }
        }
        if (
          !this.devLiteMode && (
            !Number.isFinite(this._lastShadowTargetX) ||
            (
              Math.hypot(tx - this._lastShadowTargetX, tz - this._lastShadowTargetZ) > 12.0 &&
              (elapsed - (this._lastShadowMoveTime || 0)) >= 0.25 &&
              this._isNearAnyShadowCaster(tx, tz)
            )
          )
        ) {
          this._lastShadowTargetX = tx;
          this._lastShadowTargetZ = tz;
          this._lastShadowMoveTime = elapsed;
          if (this.adaptive) this.adaptive.markShadowsDirty();
        }
      }

      if (!this.devLiteMode) {
        // Spatial Storm Rain, Roof-Material Resonance, Thunder & Wind Howl Audio!
        let stormMuffle = 1.0;
        let roofKind = 'outdoor';
        if (this.currentFloor === -60 || this.inHyperPod) {
          stormMuffle = 0.01;
          roofKind = 'underground';
        } else if (deepSub) {
          stormMuffle = 0.02;
          roofKind = 'underground';
        } else if (this.currentFloor === -40) {
          const roofOpen = nullSilo ? nullSilo.roofProgress : 0;
          stormMuffle = 0.02 + roofOpen * 0.62;
          roofKind = 'underground';
        } else if (this.currentFloor <= 0) {
          stormMuffle = 0.02;
          roofKind = 'underground';
        } else if (this.activeBuilding === 'k11') {
          const hatchOpen = doorOpenMap['DK11-W'] || doorOpenMap['DK11-R'];
          stormMuffle = hatchOpen ? 0.54 : 0.16;
          roofKind = 'composite';
        } else if (this.activeBuilding === 'armor') {
          const shClosed = this.house.armorCamper?.shutters?.shuttersClosed;
          stormMuffle = shClosed ? 0.08 : 0.24;
          roofKind = 'metal';
        } else if (this.activeBuilding === 'garage' || this.activeBuilding === 'container' || this.activeBuilding === 'kei' || this.activeBuilding === 'storage') {
          stormMuffle = 0.34;
          roofKind = 'metal';
        } else if (this.activeBuilding !== 'courtyard') {
          stormMuffle = 0.22;
          roofKind = 'timber';
        }
        this._activeRoofKind = roofKind;
        const wSt = this.terreno.weather ? this.terreno.weather.getState(this.floorY) : null;
        const effectivePrecipAudio = Math.max(
          stormInt,
          wSt ? Math.min(0.88, (wSt.rainRate || 0) * 0.72 + (wSt.hailRate || 0) * 0.55) : 0,
        );
        this.audio.updateStorm(effectivePrecipAudio, stormMuffle, roofKind);

        // Fire weather-system thunder ONLY when storm's own thunder callback didn't already trigger for a storm bolt!
        if (weatherLightning > 0.72 && this._prevWeatherLightning <= 0.72 && lightning <= 0.25 && effectivePrecipAudio > 0.12) {
          this.audio.playThunder(140 + Math.random() * 540);
        }
        this._prevWeatherLightning = weatherLightning;
        this._prevLightning = Math.max(lightning, weatherLightning);
      }
    }

    const propStates = {};
    for (const p of this.house.interactiveProps) propStates[p.id] = p.isOn;

    // DEV HYPER-LITE MODE: skip atmosphere, flickering interior lights, fireflies, and spatial audio landform queries!
    if (this.devLiteMode) {
      return { anyDoorAnimating, doorOpenMap, propStates, deepSub };
    }

    if (this.atmosphere?.group?.visible) {
      this.atmosphere.update(elapsed, this.house.camper.pose, this.house.kei.pose);
    }

    const flickerCfg = [
      ['Tatami_Lantern', propStates.lantern_1f, 0.05, 0.025],
      ['Attic_Lantern', propStates.lantern_attic, 0.05, 0.025],
      ['Annex_Cafe_Lamp', propStates.lamp_annex_cafe, 0.04, 0.02],
      ['5F_Conservatory_Lamp', propStates.lamp_5f_conservatory, 0.04, 0.018],
      ['6F_Hearth_Fire', propStates.fireplace_6f, 0.14, 0.08],
      ['Armor_Lounge_Fire', true, 0.12, 0.06],
    ];
    for (const [lname, isOn, a1, a2] of flickerCfg) {
      const entry = this.house.interiorLights.find((l) => l.name === lname);
      if (entry && isOn && (entry.light.visible || entry._poolActive)) {
        entry.light.getWorldPosition(_tmpWorldPos);
        if (this._in6mBubble(_tmpWorldPos.x, _tmpWorldPos.y, _tmpWorldPos.z)) {
          const delta = (Math.sin(elapsed * 3.1) * a1 + Math.sin(elapsed * 7.3) * a2) * dt * 9;
          const maxInt = Math.max(0.5, (entry.baseInt || 1.0) * 1.45);
          entry.light.intensity = Math.max(0.05, Math.min(maxInt, entry.light.intensity + delta));
        }
      }
    }

    if (this.house.fireflies && this.house.fireflies.visible) {
      const posAttr = this.house.fireflies.geometry.attributes.position;
      const seeds = this.house.ffSeeds;
      let anyMoved = false;
      for (let i = 0; i < seeds.length; i++) {
        const s = seeds[i];
        if (!this._in6mBubble(s.x, s.y, s.z)) continue;
        anyMoved = true;
        posAttr.setXYZ(
          i,
          s.x + Math.sin(elapsed * s.sp + s.ph) * 0.45,
          s.y + Math.sin(elapsed * (s.sp * 1.3) + s.ph) * 0.28,
          s.z + Math.cos(elapsed * (s.sp * 0.9) + s.ph) * 0.45,
        );
      }
      if (anyMoved) posAttr.needsUpdate = true;
    }

    // Acoustic occlusion & Full 4-Space 3D Spatial Soundscape Environment State!
    let isFullyOutdoors = false;
    let acousticZone = 'wood_room';
    if (this.currentFloor === -60 || this.inHyperPod) {
      this.audio.updateOcclusion(0.01);
      acousticZone = this.inHyperPod ? 'vehicle_cabin' : 'basement_lab';
    } else if (deepSub) {
      this.audio.updateOcclusion(0.015);
      acousticZone = 'silo_cavern';
    } else if (this.currentFloor === -40) {
      const roofOpen = nullSilo ? nullSilo.roofProgress : 0;
      this.audio.updateOcclusion(0.015 + roofOpen * 0.58);
      acousticZone = 'silo_cavern';
    } else if (this.currentFloor <= 0) {
      this.audio.updateOcclusion(0.015);
      acousticZone = this.currentFloor === -2 ? 'stone_bath' : (this.currentFloor === -3 ? 'basement_lab' : 'wood_room');
    } else if (this.activeBuilding === 'null_force') {
      this.audio.updateOcclusion(0.08);
      acousticZone = 'airship_cabin';
    } else if (this.activeBuilding === 'k11') {
      const hatchOpen = doorOpenMap['DK11-W'] || doorOpenMap['DK11-R'];
      this.audio.updateOcclusion(hatchOpen ? 0.56 : 0.18);
      acousticZone = 'airship_cabin';
    } else if (this.activeBuilding === 'armor') {
      const shClosed = this.house.armorCamper?.shutters?.shuttersClosed;
      const doorOpen = doorOpenMap['DAM-1'] || doorOpenMap['DAM-R'];
      this.audio.updateOcclusion(doorOpen ? 0.58 : (shClosed ? 0.06 : 0.16));
      acousticZone = 'vehicle_cabin';
    } else if (this.activeBuilding === 'container') {
      this.audio.updateOcclusion(doorOpenMap['DCT-1'] ? 0.60 : 0.12);
      acousticZone = 'vehicle_cabin';
    } else if (this.activeBuilding === 'garage') {
      const gateOpen = doorOpenMap['DG-N'] || doorOpenMap['DG-S'] || doorOpenMap['DG-W'];
      this.audio.updateOcclusion(gateOpen ? 0.72 : 0.25);
      acousticZone = 'garage';
    } else if (this.activeBuilding === 'village') {
      const vDoorOpen = doorOpenMap['DV1-1'] || doorOpenMap['DV2-1'] || doorOpenMap['DV3-1'] || doorOpenMap['DV4-1'] || doorOpenMap['DV5-1'];
      this.audio.updateOcclusion(vDoorOpen ? 0.72 : 0.28);
      acousticZone = 'wood_room';
    } else if (this.activeBuilding === 'kei') {
      const keiOpen = doorOpenMap['DK-L'] || doorOpenMap['DK-R'] || doorOpenMap['DK-D'];
      this.audio.updateOcclusion(keiOpen ? 0.72 : 0.22);
      acousticZone = 'vehicle_cabin';
    } else if (this.activeBuilding === 'camper') {
      this.audio.updateOcclusion(doorOpenMap['DC-1'] ? 0.62 : 0.16);
      acousticZone = 'vehicle_cabin';
    } else {
      const lxA = this.playerPos.x - ANNEX.originX;
      const lzA = this.playerPos.z - ANNEX.originZ;
      const outside1F = this.currentFloor === 1 && this.activeBuilding === 'courtyard';
      const onMainBal4F = this.currentFloor === 4 && this.activeBuilding === 'main' && this.playerPos.z > 9.90;
      const onMainBal5F = this.currentFloor === 5 && this.activeBuilding === 'main' && this.playerPos.x < 0.05;
      const onMainBal6F = this.currentFloor === 6 && this.activeBuilding === 'main' && this.playerPos.z > 9.90;
      const onAnnexBal3F = this.currentFloor === 3 && this.activeBuilding === 'annex' && (lzA < 0.05 || lzA > 7.95 || lxA < 0.05);
      const onStorageExt =
        (this.activeFlight !== null && this.activeStairBuilding === 'storage') ||
        (this.currentFloor === 2 && this.activeBuilding === 'storage' && this.playerPos.z < STORAGE.originZ + 0.05);
      isFullyOutdoors = outside1F || onMainBal4F || onMainBal5F || onMainBal6F || onAnnexBal3F || onStorageExt;

      if (isFullyOutdoors) {
        this.audio.updateOcclusion(1.0);
        acousticZone = 'outdoor';
      } else if (this.activeBuilding === 'storage') {
        const sDoorOpen = (this.currentFloor === 1 && doorOpenMap['DS-1']) || (this.currentFloor === 2 && doorOpenMap['DS-2']);
        this.audio.updateOcclusion(sDoorOpen ? 0.58 : 0.08);
        acousticZone = 'garage';
      } else {
        const d1Boost = this.currentFloor === 1 && doorOpenMap['D1-1']
          ? Math.max(0, 1 - Math.hypot(this.playerPos.x - 1.10, this.playerPos.z) / 4.0) * 0.85 : 0;
        const da1Boost = this.currentFloor === 1 && doorOpenMap['DA-1']
          ? Math.max(0, 1 - Math.hypot(this.playerPos.x - (ANNEX.originX + 3.90), this.playerPos.z - ANNEX.originZ) / 4.0) * 0.85 : 0;
        const balDoorBoost =
          (this.currentFloor === 4 && this.activeBuilding === 'main' && doorOpenMap['D4-6']) ||
          (this.currentFloor === 5 && this.activeBuilding === 'main' && doorOpenMap['D5-5']) ||
          (this.currentFloor === 6 && this.activeBuilding === 'main' && doorOpenMap['D6-5']) ||
          (this.currentFloor === 3 && this.activeBuilding === 'annex' && (doorOpenMap['DA3-B1'] || doorOpenMap['DA3-B2'] || doorOpenMap['DA3-B3']))
            ? 0.68 : 0;
        const atticWindBoost =
          (this.currentFloor === HOUSE.atticFloor && this.activeBuilding === 'main') ||
          (this.currentFloor === 4 && this.activeBuilding === 'annex')
            ? 0.52
            : ((this.currentFloor === 5 || this.currentFloor === 6) && this.activeBuilding === 'main' ? 0.28 : 0);
        const windowBoost = Math.max(0, 1 - Math.abs(this.playerPos.z - 9.85) / 4.5) * 0.35;
        this.audio.updateOcclusion(Math.min(1.0, Math.max(d1Boost, da1Boost, balDoorBoost, windowBoost, atticWindBoost)));
      }
    }

    // Proximity environmental beds: Kurosugi River, 12 Tributaries, 3 Animated Waterfalls, Village Spring, Shrine, Cave Grotto & Travertine Onsen!
    const pxW = this.playerPos.x;
    const pzW = this.playerPos.z;
    const rvP = evalMainRiver(pzW);
    let riverDist = Math.max(0, Math.abs(pxW - rvP.x) - rvP.halfWidth);
    const tribP = evalClosestTributary(pxW, pzW);
    if (tribP) riverDist = Math.min(riverDist, Math.max(0, tribP.dist - tribP.width * 0.5));
    const wfDist = this.terreno?.getClosestWaterfallDist ? this.terreno.getClosestWaterfallDist(pxW, pzW) : 9999;
    if (wfDist < 180) {
      riverDist = Math.min(riverDist, Math.max(2.0, wfDist * 0.45));
    }
    const springDist = Math.hypot(pxW - VILLAGE.well.x, pzW - VILLAGE.well.z);
    const shrineDist = Math.hypot(pxW - VILLAGE.shrine.x, pzW - VILLAGE.shrine.z);
    const compoundDist = Math.hypot(pxW - 2.5, pzW - 4.0);
    const onBridgeNow = !deepSub && Boolean(this.terreno?.queryBridgeAt && this.terreno.queryBridgeAt(pxW, pzW, 0.5));
    const lfAtPlayer = this.terreno?.queryLandformAt ? this.terreno.queryLandformAt(pxW, pzW, 0) : null;
    let inNaturalSpa = false;
    if (lfAtPlayer && isFullyOutdoors && !deepSub) {
      const k = lfAtPlayer.landform.kind;
      if ((k === 'cave_grotto' || k === 'spring_sapping_alcove' || k === 'tafoni_honeycomb_bluff' || k === 'stone_forest_shilin_karst') && lfAtPlayer.dist < 42) {
        acousticZone = 'silo_cavern';
      } else if ((k === 'travertine_onsen' || k === 'fumarole_sulfur_basin' || k === 'hornito_spatter_rampart' || k === 'sinter_geyser_mound' || k === 'geothermal_boiling_spring_field') && lfAtPlayer.dist < 85) {
        inNaturalSpa = true;
      }
    }
    const altitudeASL = TERRENO_WORLD.baseElevationASL + (this.floorY || 0);

    let fireDist = 999;
    if (this.currentFloor === 6 && this.activeBuilding === 'main' && propStates.fireplace_6f) {
      fireDist = Math.hypot(pxW - 2.5, pzW - 8.2);
    } else if (this.activeBuilding === 'armor' && this.house.armorCamper) {
      const al = this.worldToArmorLocal(pxW, pzW);
      fireDist = Math.hypot(al.lx - 1.35, al.lz - 5.2);
    }

    let landslideNear = 0;
    const stormIntNow = this.terreno?.storm ? this.terreno.storm.getIntensity() : 0;
    if (!deepSub && this.terreno?.storm && stormIntNow > 0.25 && this.terreno.storm.landslides) {
      let minLsD = 9999;
      for (let i = 0; i < this.terreno.storm.landslides.length; i++) {
        const ls = this.terreno.storm.landslides[i];
        if (!ls.active) continue;
        const d = Math.hypot(pxW - ls.x, pzW - ls.z);
        if (d < minLsD) minLsD = d;
      }
      if (minLsD < 140) {
        landslideNear = 1.0 - minLsD / 140;
        if ((elapsed - this._prevLandslideRumbleTime) > 5.5) {
          this._prevLandslideRumbleTime = elapsed;
          this.audio.playLandslideRumble(landslideNear);
        }
      }
    }

    const todNow = this.terreno?.getTimeOfDay ? this.terreno.getTimeOfDay() : null;
    this.audio.updateEnvironment(dt, {
      acousticZone,
      isOutdoors: isFullyOutdoors && this.currentFloor >= 1 && !deepSub,
      isNight: todNow ? (todNow.id === 'night' || todNow.id === 'dusk') : false,
      altitudeASL,
      onBridge: onBridgeNow,
      riverDist: deepSub ? 9999 : riverDist,
      riverFlowBoost: deepSub ? 0 : (stormIntNow + (wfDist < 120 ? (1.0 - wfDist / 120) * 0.95 : 0)),
      springDist: deepSub ? 9999 : springDist,
      shrineDist: deepSub ? 9999 : shrineDist,
      compoundDist,
      fireDist,
      inSpa: this.currentFloor === -2 || inNaturalSpa,
      inUnderground: this.currentFloor <= -1 || deepSub,
      inSiloCavern: this.currentFloor === -40 || deepSub,
      roofKind: this._activeRoofKind || 'outdoor',
      landslideNear,
    });

    // Decay camera hit-shake cleanly
    if (this.nullFireCamShake > 0) {
      this.nullFireCamShake *= Math.exp(-8.5 * dt);
      if (this.nullFireCamShake < 0.002) this.nullFireCamShake = 0;
    }

    // Paranormal Hunter Entity 「null fire」 Update (3,000m Sudden Manifestation / 2m×4m Solid Physics / 400 km/h Pursuit / 2-Hit Kill)
    if (this.nullFire && (!this.devLiteMode || this.nullFire.isActive())) {
      const { pos: nfPlayerPos, vel: nfPlayerVel, hitRadius } = this._getNullFirePlayerKinematics();
      const getTerrH = this.terreno ? (tx, tz) => this.terreno.getHeightAt(tx, tz) : null;
      const dynCtx = this._nullFireDynCtx;
      dynCtx.doors = this.house.interactiveDoors || null;
      dynCtx.boulders = this.house.boulderColliders || null;
      dynCtx.silo = this.house.nullErea?.silo || null;
      if (this.terreno && this.nullFire.isActive()) {
        const terr = this.terreno;
        dynCtx.getCollidersNear = (wx, wz) => {
          if (terr.ensureCollidersAt) terr.ensureCollidersAt(wx, wz);
          return terr.getCollidersNear ? terr.getCollidersNear(wx, wz) : terr.getLocalColliders();
        };
        const nfTerrY = terr.getHeightAt ? terr.getHeightAt(this.nullFire.pos.x, this.nullFire.pos.z) : 0;
        if ((this.nullFire.pos.y - (Number.isFinite(nfTerrY) ? nfTerrY : 0)) < 85.0) {
          dynCtx.localCols = dynCtx.getCollidersNear(this.nullFire.pos.x, this.nullFire.pos.z);
        } else {
          dynCtx.localCols = null;
        }
      } else {
        dynCtx.localCols = null;
        dynCtx.getCollidersNear = null;
      }

      const nfState = this.nullFire.update(dt, elapsed, {
        playerPos: nfPlayerPos,
        playerVel: nfPlayerVel,
        playerYaw: this.yaw,
        playerHitRadius: hitRadius,
        drivingVehicle: this.drivingVehicle,
        isUnderground: this.currentFloor <= -1 || deepSub || Boolean(this.inHyperPod),
        isIndoors: this.activeBuilding !== 'courtyard' && !this.drivingVehicle,
        isPaused: this.mapOpen,
        playerDead: this.playerDead,
        getTerrainHeight: getTerrH,
        worldColliders: this.nullFireWorldColliders,
        dynamicColliders: dynCtx,
        camera: this.camera,
        onSpawn: (st) => this._onNullFireManifested(st),
        onCharge: (d) => {
          if (this.audio && typeof this.audio.playNullFireCharge === 'function') {
            this.audio.playNullFireCharge(d);
          }
        },
        onFire: (d, pan) => {
          if (this.audio && typeof this.audio.playNullFireShot === 'function') {
            this.audio.playNullFireShot(d, pan);
          }
        },
        onWhiz: (pan) => {
          if (this.audio && typeof this.audio.playNullFireWhiz === 'function') {
            this.audio.playNullFireWhiz(pan);
          }
        },
        onCollision: (impNorm, _tag, pan) => {
          if (this.audio && typeof this.audio.playNullFireCollision === 'function') {
            this.audio.playNullFireCollision(impNorm, pan);
          }
        },
        onBulletImpact: (tag, pan, impDist) => {
          if (impDist <= 55.0 && this.audio && typeof this.audio.playNullFireCollision === 'function') {
            const prox = Math.max(0.18, 1.0 - impDist / 55.0);
            const metalBoost = (tag === 'vehicle' || tag === 'aircraft' || tag === 'shutter') ? 1.0 : 0.65;
            this.audio.playNullFireCollision(prox * metalBoost, pan);
          }
        },
        onPlayerHit: (info) => {
          this.nullFireCamShake = 0.55;
          if (this.audio && typeof this.audio.playNullFireHit === 'function') {
            this.audio.playNullFireHit(false);
          }
          if (navigator.vibrate) navigator.vibrate([95, 40, 125]);
          this._notifyStatus(`「null fire」の銃弾に被弾！ (${info.hitsTaken}/${info.maxHits}) — あと一発で死亡`, 'warn');
          if (this.callbacks.onNullFireHit) this.callbacks.onNullFireHit(info);
        },
        aeroHunterPolicy: this.pocoZeroAiMode
          ? (this.colabVehicles?.getStatus?.()?.connected
            ? {
              encodeObservation: () => null,
              infer: () => this.colabVehicles.getAeroDirective('null_fire') || { ax: 0, ay: 0, az: 0, yawRate: 0, evadeUrgency: 0, fireOrBrake: 0, isNeural: false },
            }
            : null)
          : this.aeroHunterPolicy,
        onPlayerDeath: (st) => {
          this.playerDead = true;
          this.playerDeathAnim = 0.0;
          this.nullFireCamShake = 0.85;
          this.keys.clear();
          this.virtualMove.x = 0;
          this.virtualMove.z = 0;
          this.virtualMove.sprint = false;
          this.k11ClimbInput = 0;
          this.vehJetClimbInput = 0;
          this.nfClimbInput = 0;
          this.cancelAutopilot();
          if (typeof document !== 'undefined' && document.pointerLockElement && document.exitPointerLock) {
            try { document.exitPointerLock(); } catch (_) {}
          }
          if (this.audio && typeof this.audio.playNullFireHit === 'function') {
            this.audio.playNullFireHit(true);
          }
          if (navigator.vibrate) navigator.vibrate([180, 60, 260]);
          st.playerDead = true;
          if (this.callbacks.onPlayerDeath) this.callbacks.onPlayerDeath(st);
        },
      });
      nfState.playerDead = this.playerDead;
      if (!this.pocoZeroAiMode && this.crowd300 && this.nullFire.isActive() && this.nullFire.bullets) {
        const bullets = this.nullFire.bullets;
        for (let bi = 0; bi < bullets.length; bi++) {
          const b = bullets[bi];
          if (!b || !b.active || !b.pos) continue;
          const hitNpc = this.crowd300.findNearestNpcTarget(b.pos.x, b.pos.y, b.pos.z, 3.2);
          if (hitNpc) {
            b.active = false;
            this.crowd300.notifyNullFireHitNpc(hitNpc.idx);
          }
        }
      }

      if (this.audio && typeof this.audio.updateNullFireDrone === 'function') {
        this.audio.updateNullFireDrone(
          nfState.active && !this.mapOpen,
          nfState.distM ?? 3000,
          nfState.speedMs / NULL_FIRE_CONFIG.maxSpeedMs,
          nfState.chargeProgress,
        );
      }
      if (this.callbacks.onNullFireUpdate) {
        this.callbacks.onNullFireUpdate(nfState);
      }
    }

    return { anyDoorAnimating, doorOpenMap, propStates, deepSub };
  }

  _detectCurrentRoom() {
    const x = this.playerPos.x;
    const z = this.playerPos.z;
    const hps = this.house.hyperPodSystem;
    if (this.inHyperPod && hps?.pod) {
      const p = hps.pod;
      const kmh = Math.round(p.speedKmh || 0);
      const remKm = ((p.remainingDistM || 0) / 1000).toFixed(1);
      const label = p.isMoving()
        ? `HYPER-POD X-1000 超高速走行中 (${kmh} km/h・残${remKm}km)`
        : (p.progress > 0.5 ? 'HYPER-POD X-1000 (NULL EREA 100m 地下駅停車中)' : 'HYPER-POD X-1000 (自宅 B60F 地下駅停車中)');
      return { id: 'hyper_pod_cabin', code: 'POD-500', floor: -60, building: 'hyper_pod', nameJp: label };
    }
    if ((this.inHyperHomeElv && hps?.homeElevator) || (this.inHyperNullElv && hps?.nullElevator)) {
      const isHome = this.inHyperHomeElv;
      const he = isHome ? hps.homeElevator : hps.nullElevator;
      const relDepth = Math.min(0, he.cabY - he.groundY);
      const kmh = Math.round(Math.abs(he.velY || 0) * 3.6);
      const stLabel = isHome ? '自宅 60m超高速ELV' : 'NULL 100m 60m超高速ELV';
      const label = he.phase === 'RUNNING'
        ? `${stLabel} 昇降中 (${relDepth.toFixed(1)}m / ${kmh}km/h)`
        : `${stLabel} (${he.currentStopFloor === -60 ? 'B60F -60.0m' : 'GL ±0.0m'})`;
      return { id: isHome ? 'hyper_home_elv' : 'hyper_null_elv', code: 'ELV-60', floor: this.currentFloor, building: 'hyper_station', nameJp: label };
    }
    if (this.currentFloor === -60) {
      const atNull = Math.hypot(x - HYPER_NULL_STATION.cx, z - HYPER_NULL_STATION.cz) < 100.0;
      return {
        id: atNull ? 'hyper_null_b60' : 'hyper_home_b60',
        code: 'B60F',
        floor: -60,
        building: 'hyper_station',
        nameJp: atNull ? 'NULL EREA 100m 地下60m リニア駅 (ST-02)' : '自宅近接 地下60m 超高速ポッド駅 (ST-01)',
      };
    }
    if (this.inNullElevator && this.house.nullElevator) {
      const ne = this.house.nullElevator;
      const relDepth = Math.min(0, ne.cabY - ne.groundY);
      const kmh = Math.round(Math.abs(ne.velY || 0) * 3.6);
      const label = ne.phase === 'RUNNING'
        ? `ELV-NULL 高速昇降中 (${relDepth.toFixed(1)}m / ${kmh}km/h)`
        : `ELV-NULL 地下40m直通 (${ne.currentStopFloor === -40 ? 'B40F -40.0m' : 'GL ±0.0m'})`;
      return { id: 'null_elevator', code: 'ELV-NULL', floor: this.currentFloor, building: 'null_hangar', nameJp: label };
    }
    if (this.inExtElevator && this.house.extElevator) {
      return { id: 'ext_elevator', code: 'ELV-EXT', floor: this.currentFloor, building: 'main', nameJp: '外部屋根裏直通エレベーター' };
    }
    if (this.inElevator && this.house.elevator) {
      const st = this.house.elevator.getState();
      const targetCode = ELEVATOR.stops.find((s) => s.floor === st.targetFloor)?.code || '1F';
      let msg = `MRL-900 リアルELV (${st.floorCode} 停止中 / ${st.cabY.toFixed(1)}m)`;
      if (st.phase === 'BRAKE_RELEASE') msg = `電磁ブレーキ解除 → ${targetCode} 発進`;
      else if (st.phase === 'RUNNING') msg = `リアルELV 昇降中 (${st.speedMs.toFixed(1)}m/s → ${targetCode} / ${st.cabY.toFixed(1)}m)`;
      else if (st.phase === 'RELEVELING') msg = `精密微速着床中 (${targetCode} レベリング)`;
      return { id: 'elevator_cab', code: 'ELV-1', floor: this.currentFloor, building: 'main', nameJp: msg };
    }
    if (this.drivingVehicle === 'null_force' && this.house.nullForce) {
      const nf = this.house.nullForce;
      const kmh = Math.round(nf.totalSpeedKmh || 0);
      const alt = Math.round(nf.altitudeAGL || 0);
      return {
        id: 'null_force_aboard',
        code: 'NF',
        floor: 1,
        building: 'null_force',
        nameJp: `null force 搭乗中 (${kmh}km/h・高度${alt}m)`,
      };
    }
    if (this.drivingVehicle === 'k11' && this.house.airshipK11) {
      const k11 = this.house.airshipK11;
      const kmh = Math.round(k11.groundSpeedKmh || 0);
      const alt = Math.round(k11.altitudeAGL || 0);
      const fuel = Number.isFinite(k11.fuelL) ? k11.fuelL : 0;
      return {
        id: 'k11_piloting',
        code: 'K-11',
        floor: this.currentFloor,
        building: 'k11',
        nameJp: `飛行船 K-11 操縦中 (${kmh}km/h・高度${alt}m・残${fuel.toFixed(1)}L)`,
      };
    }
    if (this.drivingVehicle === 'kei') {
      const kmh = Math.round(Math.hypot(this.house.kei.velX || 0, this.house.kei.velZ || 0) * 3.6);
      return { id: 'kei_driving', code: '軽運転', floor: 1, building: 'kei', nameJp: `軽バン走行 (${kmh} km/h)` };
    }
    if (this.drivingVehicle === 'armor') {
      const kmh = Math.round(Math.hypot(this.house.armorCamper.velX || 0, this.house.armorCamper.velZ || 0) * 3.6);
      return { id: 'armor_driving', code: '装甲RV', floor: 1, building: 'armor', nameJp: `ARMOR-155 (${kmh} km/h)` };
    }
    if (this.drivingVehicle === 'camper') {
      const kmh = Math.round(Math.hypot(this.house.camper.velX || 0, this.house.camper.velZ || 0) * 3.6);
      return { id: 'camper_driving', code: '運転中', floor: 1, building: 'camper', nameJp: `キャンピングカー走行 (${kmh} km/h)` };
    }
    if (this.activeFlight !== null) {
      if (this.activeFlight === 'st_b2') {
        return { id: 'stair_b2', code: 'ST_B2', floor: this.currentFloor, building: 'main', nameJp: 'B1F↔B2F 階段' };
      }
      if (this.activeFlight === 'st_b3') {
        return { id: 'stair_b3', code: 'ST_B3', floor: this.currentFloor, building: 'main', nameJp: 'B2F↔B3F 階段' };
      }
      if (this.activeStairBuilding === 'camper') {
        return { id: 'camper_stair', code: 'STC1', floor: this.currentFloor, building: 'camper', nameJp: 'キャンピングカー 階段' };
      }
      if (this.activeStairBuilding === 'storage') {
        return { id: 'storage_stair', code: 'STS1', floor: this.currentFloor, building: 'storage', nameJp: '倉庫 外階段' };
      }
      if (this.activeStairBuilding === 'annex') {
        return { id: 'annex_stair', code: `STA${this.activeFlight}`, floor: this.currentFloor, building: 'annex', nameJp: '隣棟 階段' };
      }
      return { id: 'stair', code: `ST${this.activeFlight}`, floor: this.currentFloor, building: 'main', nameJp: '母屋 階段' };
    }

    if (this.activeBuilding === 'k11' && this.house.airshipK11) {
      const kl11 = this.worldToK11Local(x, z);
      for (let i = AIRSHIP_K11_PLAN.rooms.length - 1; i >= 0; i--) {
        const r = AIRSHIP_K11_PLAN.rooms[i];
        if (kl11.lx >= r.x && kl11.lx <= r.x + r.w && kl11.lz >= r.z && kl11.lz <= r.z + r.d) return r;
      }
      return AIRSHIP_K11_PLAN.rooms[0];
    }
    if (this.currentFloor === -40 || this.activeBuilding === 'null_hangar') {
      const nx = x - NULL_EREA.originX + 23.5;
      const nz = z - NULL_EREA.originZ + 27.0;
      for (let i = NULL_HANGAR_PLAN.rooms.length - 1; i >= 0; i--) {
        const r = NULL_HANGAR_PLAN.rooms[i];
        if (nx >= r.x && nx <= r.x + r.w && nz >= r.z && nz <= r.z + r.d) return r;
      }
      return NULL_HANGAR_PLAN.rooms[0];
    }
    if (this.activeBuilding === 'armor') {
      const al = this.worldToArmorLocal(x, z);
      for (let i = ARMOR_CAMPER_PLAN.rooms.length - 1; i >= 0; i--) {
        const r = ARMOR_CAMPER_PLAN.rooms[i];
        if (al.lx >= r.x && al.lx <= r.x + r.w && al.lz >= r.z && al.lz <= r.z + r.d) return r;
      }
      return ARMOR_CAMPER_PLAN.rooms[0];
    }
    if (this.activeBuilding === 'container') {
      return TOW_CONTAINER_PLAN.rooms[0];
    }
    if (this.activeBuilding === 'garage') {
      const gx = x - GARAGE.originX;
      const gz = z - GARAGE.originZ;
      for (let i = GARAGE_PLAN.rooms.length - 1; i >= 0; i--) {
        const r = GARAGE_PLAN.rooms[i];
        if (gx >= r.x && gx <= r.x + r.w && gz >= r.z && gz <= r.z + r.d) return r;
      }
      return GARAGE_PLAN.rooms[0];
    }
    if (this.activeBuilding === 'kei') {
      const kl = this.worldToKeiLocal(x, z);
      for (let i = KEI_PLAN.rooms.length - 1; i >= 0; i--) {
        const r = KEI_PLAN.rooms[i];
        if (kl.lx >= r.x && kl.lx <= r.x + r.w && kl.lz >= r.z && kl.lz <= r.z + r.d) return r;
      }
      return KEI_PLAN.rooms[2] || KEI_PLAN.rooms[0];
    }
    if (this.activeBuilding === 'camper') {
      const cl = this.worldToCamperLocal(x, z);
      const cFloor = CAMPER_SHEETS[this.currentFloor === 2 ? 1 : 0];
      for (let i = cFloor.rooms.length - 1; i >= 0; i--) {
        const r = cFloor.rooms[i];
        if (cl.lx >= r.x && cl.lx <= r.x + r.w && cl.lz >= r.z && cl.lz <= r.z + r.d) return r;
      }
      return cFloor.rooms[0] || null;
    }
    if (this.activeBuilding === 'storage') {
      if (this.currentFloor === 2 && z < STORAGE.originZ + 0.02) {
        return { id: 'storage_landing', code: 'S2LD', floor: 2, building: 'storage', nameJp: '倉庫棟2F 鋼製踊場' };
      }
      const sx = x - STORAGE.originX;
      const sz = z - STORAGE.originZ;
      const sFloor = STORAGE_FLOORS[this.currentFloor === 2 ? 1 : 0];
      for (let i = sFloor.rooms.length - 1; i >= 0; i--) {
        const r = sFloor.rooms[i];
        if (sx >= r.x && sx <= r.x + r.w && sz >= r.z && sz <= r.z + r.d) return r;
      }
      return sFloor.rooms[0] || null;
    }
    if (this.activeBuilding === 'annex') {
      const lx = x - ANNEX.originX;
      const lz = z - ANNEX.originZ;
      const aIdx = Math.max(0, Math.min(ANNEX_FLOORS.length - 1, this.currentFloor - 1));
      const aFloor = ANNEX_FLOORS[aIdx];
      for (let i = aFloor.rooms.length - 1; i >= 0; i--) {
        const r = aFloor.rooms[i];
        if (lx >= r.x && lx <= r.x + r.w && lz >= r.z && lz <= r.z + r.d) return r;
      }
      return aFloor.rooms[0] || null;
    }

    if (this.activeBuilding === 'village') {
      const vh = queryVillageHouseAt(x, z);
      if (vh) {
        return { id: vh.room.id, code: vh.room.code, floor: 1, building: 'village', nameJp: vh.room.nameJp };
      }
      return { id: 'village_house', code: '杉ノ郷', floor: 1, building: 'village', nameJp: '杉ノ郷集落 民家' };
    }

    if (this.currentFloor === 1 && this.activeBuilding === 'courtyard') {
      if (this._isInSubterraneanCavern()) {
        const asl = Math.round(TERRENO_WORLD.baseElevationASL + (this.floorY || 0));
        return {
          id: 'subterranean_cavern',
          code: `EL${asl >= 0 ? `+${asl}` : asl}m`,
          floor: 1,
          building: 'courtyard',
          nameJp: `地下大空洞 (${asl}m ASL)`,
        };
      }
      const vhPorch = queryVillageHouseAt(x, z);
      if (vhPorch) {
        return { id: vhPorch.room.id, code: vhPorch.room.code, floor: 1, building: 'courtyard', nameJp: vhPorch.room.nameJp };
      }
      if (isInVillagePrecinct(x, z)) {
        return { id: 'village_plaza', code: '杉ノ郷', floor: 1, building: 'courtyard', nameJp: '杉ノ郷集落・石畳広場（標高 +119m・全5棟）' };
      }
      const distBase = Math.hypot(x - TERRENO_WORLD.compoundCenterX, z - TERRENO_WORLD.compoundCenterZ);
      if (this.terreno && distBase > 28.0) {
        const b = this.terreno.getBiomeInfoAt(x, z);
        const asl = Math.round(Number.isFinite(b?.asl) ? b.asl : (TERRENO_WORLD.baseElevationASL + (this.floorY || 0)));
        return {
          id: 'exterior_mountain',
          code: `EL${asl >= 0 ? `+${asl}` : asl}m`,
          floor: 1,
          building: 'courtyard',
          nameJp: b.zoneJp,
        };
      }
      return { id: 'exterior', code: 'EXT', floor: 1, building: 'courtyard', nameJp: '中庭・森' };
    }

    if (this.currentFloor === -1 && x < 0.0) {
      return { id: 'b2_stair_landing', code: 'ST_B2', floor: -1, building: 'main', nameJp: 'B2F 階段踊場' };
    }
    if (this.currentFloor === -2 && x < 0.0 && z > 12.20) {
      return { id: 'b3_stair_landing', code: 'ST_B3', floor: -2, building: 'main', nameJp: 'B3F 階段踊場' };
    }

    const floorRooms = getFloorByPhysicalIndex(this.currentFloor).rooms;
    for (let i = floorRooms.length - 1; i >= 0; i--) {
      const r = floorRooms[i];
      if (x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d) return r;
    }
    return floorRooms[0] || null;
  }

  _startLoop() {
    let prev = performance.now();
    const start = prev;
    this.devLiteFrameStats = { rendered: 0, skipped: 0, lastWorkMs: 0 };
    const tick = (now) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      if (!Number.isFinite(now)) return;
      if (this._contextLost) return;

      // DEV HYPER-LITE MODE: throttle render loop (~22 FPS moving / ~8 FPS idle) to prevent compositor saturation!
      if (this.devLiteMode) {
        const hasMotion = this._forceDevLiteRender
          || this.keys.size > 0
          || Math.abs(this.virtualMove.x) > 0.01
          || Math.abs(this.virtualMove.z) > 0.01
          || this.isDragging
          || Boolean(this.drivingVehicle)
          || Boolean(this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.k11)
          || this.inElevator || this.inExtElevator || this.inNullElevator || this.onNullLift
          || this.inHyperPod || this.inHyperHomeElv || this.inHyperNullElv
          || (this.mapOpen && this.mapMode === '3d');
        const minIntervalMs = hasMotion ? 45.0 : 125.0;
        if (!this._forceDevLiteRender && this._lastRenderTs > 0 && (now - this._lastRenderTs) < minIntervalMs) {
          this.devLiteFrameStats.skipped++;
          return;
        }
        this._forceDevLiteRender = false;
        this._lastRenderTs = now;
        this.devLiteFrameStats.rendered++;
      }

      const workStart = performance.now();
      const rawDtMs = Math.max(0, now - prev);
      const dtCap = this.devLiteMode ? 0.10 : 0.05;
      const dt = Number.isFinite(rawDtMs) ? Math.max(0, Math.min(dtCap, rawDtMs / 1000)) : 0;
      const elapsed = Math.max(0, (now - start) / 1000);
      prev = now;
      this._loopFrameCounter = (this._loopFrameCounter || 0) + 1;
      if (this._aiInterp && Number.isFinite(rawDtMs) && rawDtMs > 0.5 && rawDtMs < 180) {
        this._aiInterp.emaRawDtMs = this._aiInterp.emaRawDtMs * 0.90 + rawDtMs * 0.10;
      }

      this._updateMovement(dt, elapsed);
      this._updateCameraTransform(elapsed);
      const { anyDoorAnimating, doorOpenMap, propStates, deepSub } = this._updateWorldSystems(dt, elapsed);

      const room = this._detectCurrentRoom();
      const cameraMoved = Math.abs(this.playerPos.x - this.prevCamX) > 0.003 ||
        Math.abs(this.playerPos.z - this.prevCamZ) > 0.003 ||
        Math.abs(this.yaw - this.prevYaw) > 0.003 ||
        Math.abs(this.pitch - this.prevPitch) > 0.003;
      this.prevCamX = this.playerPos.x;
      this.prevCamZ = this.playerPos.z;
      this.prevYaw = this.yaw;
      this.prevPitch = this.pitch;

      if (!this.devLiteMode) {
        this.adaptive.update(rawDtMs, dt, {
          anyDoorAnimating,
          flashlightOn: this.flashlightOn
            || this.house.camper.headlightsOn
            || this.house.kei.headlightsOn
            || this.house.armorCamper.headlightsOn
            || Boolean(this.house.airshipK11 && this.house.airshipK11.headlightsOn),
          cameraMoved,
          currentFloor: this.currentFloor,
          activeFlight: this.activeFlight,
          activeBuilding: this.activeBuilding,
          inElevator: this.inElevator,
          inExtElevator: this.inExtElevator,
          inNullElevator: this.inNullElevator,
          doorOpenMap,
          propStates,
          playerX: this.playerPos.x,
          playerZ: this.playerPos.z,
          warmupBusy: this._isPrewarmerActive(),
        });
      }

      if (this.scene.fog && !this.devLiteMode) {
        const stormInt = this.terreno && this.terreno.storm ? this.terreno.storm.getIntensity() : 0;
        const outdoorFog = 0.00018 + stormInt * 0.0018;
        let targetFog = outdoorFog;
        if (this.currentFloor === -60 || this.inHyperPod || this.inHyperHomeElv || this.inHyperNullElv) {
          targetFog = 0.00075;
        } else if (deepSub) {
          targetFog = 0.0028;
        } else if (this.currentFloor === -40) {
          const roofOpen = this.house.nullErea ? this.house.nullErea.silo.roofProgress : 0;
          targetFog = 0.0016 * (1.0 - roofOpen) + outdoorFog * roofOpen;
        } else if (this.currentFloor < 0 || this.inElevator) {
          targetFog = 0.0035;
        }
        this.scene.fog.density += (targetFog - this.scene.fog.density) * Math.min(1, dt * 8);
      }

      const todPreset = this.terreno ? this.terreno.getTimeOfDay() : null;
      const outdoorExp = todPreset ? todPreset.exposure : 1.12;
      let targetExposure = 1.15;
      if (this.devLiteMode) targetExposure = 1.12;
      else if (this.flashlightOn) targetExposure = 1.06;
      else if (this.currentFloor === -60 || this.inHyperPod || this.inHyperHomeElv || this.inHyperNullElv) targetExposure = 1.16;
      else if (deepSub) targetExposure = 1.22;
      else if (this.inElevator || this.inExtElevator || this.inNullElevator) targetExposure = 1.18;
      else if (this.currentFloor === -40) targetExposure = 1.18;
      else if (this.currentFloor === -3) targetExposure = 1.18;
      else if (this.currentFloor === -1) targetExposure = 1.14;
      else if (this.currentFloor === -2) targetExposure = 1.16;
      else if (this.currentFloor === 0) targetExposure = 1.02;
      else if (this.activeBuilding === 'k11') targetExposure = 1.14;
      else if (this.activeBuilding === 'storage' || this.activeBuilding === 'garage') targetExposure = 1.12;
      else if (this.activeBuilding === 'armor' || this.activeBuilding === 'container') targetExposure = 1.16;
      else if (this.activeBuilding === 'camper' || this.activeBuilding === 'kei') targetExposure = outdoorExp;
      else if (room && (room.id === 'exterior_mountain' || room.id === 'exterior')) targetExposure = outdoorExp;
      else if (room && (room.id.includes('passage') || room.id.includes('gallery') || room.id.includes('stair'))) targetExposure = 1.24;
      else targetExposure = outdoorExp;

      // Strict 10-frame Minimap & 2D Map Pose Cadence (immediate sync on floor/building change or map open!)
      const renderMap3DNow = Boolean(this.mapOpen && this.mapMode === '3d');
      const poseStateChanged = (this.currentFloor !== this._lastPoseFloor) || (this.activeBuilding !== this._lastPoseBuilding);
      const runMapPoseThisFrame = Boolean(
        (this.callbacks.onPoseUpdate || renderMap3DNow) &&
        (renderMap3DNow || this._forceMapPoseSync || poseStateChanged || (this._loopFrameCounter % 10 === 0))
      );
      let posePayload = null;
      if (runMapPoseThisFrame) {
        this._forceMapPoseSync = false;
        this._lastPoseFloor = this.currentFloor;
        this._lastPoseBuilding = this.activeBuilding;
        this.camera.getWorldDirection(_lookDir);
        const inK11 = this.activeBuilding === 'k11';
        const inHyper = this.currentFloor === -60 || this.inHyperPod || this.inHyperHomeElv || this.inHyperNullElv;
        const inNullHangar = this.currentFloor === -40 || this.activeBuilding === 'null_hangar' || this.inNullElevator;
        const inKei = this.activeBuilding === 'kei';
        const inCamper = this.activeBuilding === 'camper';
        const inArmor = this.activeBuilding === 'armor';
        const inContainer = this.activeBuilding === 'container';
        const inGarage = this.activeBuilding === 'garage';
        const inAnnex = this.activeBuilding === 'annex';
        const inStorage = this.activeBuilding === 'storage';
        const distFromComp = Math.hypot(this.playerPos.x - TERRENO_WORLD.compoundCenterX, this.playerPos.z - TERRENO_WORLD.compoundCenterZ);
        const distFromNull = Math.hypot(this.playerPos.x - NULL_EREA.originX, this.playerPos.z - NULL_EREA.originZ);
        const nearNullSurface = this.currentFloor === 1 && this.activeBuilding === 'courtyard' && distFromNull < 52.0;
        const farOutdoors = this.currentFloor === 1 && this.activeBuilding === 'courtyard' && distFromComp > 28.0 && !nearNullSurface;

        // 0..24 = CAD Blueprints (incl. 23=NULL車庫, 24=K-11), 30 = 3D Map, 31 = 2D Authentic Autopilot Map
        let sheetIndex = inHyper ? 30 : (farOutdoors ? 30 : (nearNullSurface ? SHEET_OFFSETS.nullHangar : (this.currentFloor + 3)));
        let floorCode = inHyper
          ? (this.inHyperPod ? 'HYPER-POD' : (this.inHyperHomeElv || this.inHyperNullElv ? 'ELV-60' : 'B60F'))
          : (farOutdoors
            ? '平野'
            : (nearNullSurface
              ? 'NULL EREA'
              : (this.activeBuilding === 'courtyard'
                ? '中庭'
                : (this.inExtElevator ? 'ELV-EXT' : (this.inElevator ? 'ELV-1' : getFloorByPhysicalIndex(this.currentFloor).code)))));
        let localX = nearNullSurface ? (this.playerPos.x - NULL_EREA.originX + 23.5) : this.playerPos.x;
        let localZ = nearNullSurface ? (this.playerPos.z - NULL_EREA.originZ + 27.0) : this.playerPos.z;
        let localDx = _lookDir.x;
        let localDz = _lookDir.z;

        if (inK11 && this.house.airshipK11) {
          sheetIndex = this.drivingVehicle === 'k11' ? 31 : SHEET_OFFSETS.k11;
          floorCode = this.drivingVehicle === 'k11' ? 'K-11飛行' : 'K-11船内';
          const kl11 = this.worldToK11Local(this.playerPos.x, this.playerPos.z);
          localX = kl11.lx;
          localZ = kl11.lz;
          const kp = this.house.airshipK11.pose;
          const c = Math.cos(kp.yaw);
          const s = Math.sin(kp.yaw);
          localDx = _lookDir.x * c - _lookDir.z * s;
          localDz = _lookDir.x * s + _lookDir.z * c;
        } else if (inNullHangar) {
          sheetIndex = SHEET_OFFSETS.nullHangar;
          floorCode = this.inNullElevator ? 'ELV-NULL' : 'B40F車庫';
          localX = this.playerPos.x - NULL_EREA.originX + 23.5;
          localZ = this.playerPos.z - NULL_EREA.originZ + 27.0;
        } else if (inArmor) {
          sheetIndex = distFromComp > 30.0 ? 31 : SHEET_OFFSETS.armor;
          floorCode = '装甲RV';
          const al = this.worldToArmorLocal(this.playerPos.x, this.playerPos.z);
          localX = al.lx;
          localZ = al.lz;
          const ap = this.house.armorCamper.pose;
          const c = Math.cos(ap.yaw);
          const s = Math.sin(ap.yaw);
          localDx = _lookDir.x * c - _lookDir.z * s;
          localDz = _lookDir.x * s + _lookDir.z * c;
        } else if (inContainer) {
          sheetIndex = distFromComp > 30.0 ? 31 : SHEET_OFFSETS.container;
          floorCode = 'コンテナ';
          const tl = this.worldToContainerLocal(this.playerPos.x, this.playerPos.z);
          localX = tl.lx;
          localZ = tl.lz;
          const tp = this.house.towContainer.pose;
          const c = Math.cos(tp.yaw);
          const s = Math.sin(tp.yaw);
          localDx = _lookDir.x * c - _lookDir.z * s;
          localDz = _lookDir.x * s + _lookDir.z * c;
        } else if (inGarage) {
          sheetIndex = SHEET_OFFSETS.garage;
          floorCode = '車庫';
          localX = this.playerPos.x - GARAGE.originX;
          localZ = this.playerPos.z - GARAGE.originZ;
        } else if (inKei) {
          sheetIndex = distFromComp > 30.0 ? 30 : SHEET_OFFSETS.kei;
          floorCode = this.drivingVehicle === 'kei' ? '軽運転' : '軽バン';
          const kl = this.worldToKeiLocal(this.playerPos.x, this.playerPos.z);
          localX = kl.lx;
          localZ = kl.lz;
          const kp = this.house.kei.pose;
          const c = Math.cos(kp.yaw);
          const s = Math.sin(kp.yaw);
          localDx = _lookDir.x * c - _lookDir.z * s;
          localDz = _lookDir.x * s + _lookDir.z * c;
        } else if (inCamper) {
          sheetIndex = distFromComp > 30.0 ? 30 : (SHEET_OFFSETS.camper + (this.currentFloor === 2 ? 1 : 0));
          floorCode = this.drivingVehicle === 'camper' ? 'RV運転' : (this.currentFloor === 2 ? 'RV 2F' : 'RV 1F');
          const cl = this.worldToCamperLocal(this.playerPos.x, this.playerPos.z);
          localX = cl.lx;
          localZ = cl.lz;
          const cp = this.house.camper.pose;
          const c = Math.cos(cp.yaw);
          const s = Math.sin(cp.yaw);
          localDx = _lookDir.x * c - _lookDir.z * s;
          localDz = _lookDir.x * s + _lookDir.z * c;
        } else if (inStorage) {
          sheetIndex = SHEET_OFFSETS.storage + (this.currentFloor === 2 ? 1 : 0);
          floorCode = this.currentFloor === 2 ? '倉庫2F' : '倉庫1F';
          localX = this.playerPos.x - STORAGE.originX;
          localZ = this.playerPos.z - STORAGE.originZ;
        } else if (inAnnex) {
          const aIdx = Math.max(0, Math.min(ANNEX_FLOORS.length - 1, this.currentFloor - 1));
          sheetIndex = SHEET_OFFSETS.annex + aIdx;
          floorCode = ANNEX_FLOORS[aIdx].code;
          localX = this.playerPos.x - ANNEX.originX;
          localZ = this.playerPos.z - ANNEX.originZ;
        }

        const storm = this.terreno ? this.terreno.storm : null;
        const nfObj = this.house.nullForce;
        const nfActiveDest = nfObj && (nfObj.selectedDest || nfObj.queuedDest);
        const nfRoutePts = (nfObj && nfObj.pose && nfActiveDest)
          ? [[nfObj.pose.cx, nfObj.pose.cz], [nfActiveDest.x, nfActiveDest.z]]
          : null;
        const activeRoute = this.autopilotRoutes[this.selectedAutopilotVehicle] || this.autopilotRoutes.k11 || this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.kei;
        const hasAnyAuto = Boolean(this.autopilotRoutes.kei || this.autopilotRoutes.camper || this.autopilotRoutes.armor || this.autopilotRoutes.k11);
        const hPod = this.house.hyperPodSystem?.pod || null;
        posePayload = {
          x: this.playerPos.x,
          z: this.playerPos.z,
          yaw: this.yaw,
          todId: this.currentTodId,
          localX,
          localZ,
          dx: localDx,
          dz: localDz,
          floor: this.currentFloor,
          sheetIndex,
          building: this.activeBuilding,
          floorCode,
          room,
          camperPose: this.house.camper.pose,
          keiPose: this.house.kei.pose,
          armorPose: this.house.armorCamper.pose,
          k11Pose: this.house.airshipK11 ? this.house.airshipK11.pose : null,
          nullForcePose: nfObj ? nfObj.pose : null,
          hyperPodPose: hPod ? {
            x: hPod.x,
            y: hPod.y,
            z: hPod.z,
            speedKmh: hPod.speedKmh || 0,
            isMoving: hPod.isMoving(),
            progress: hPod.progress || 0,
            phase: hPod.phase,
          } : null,
          containerPose: this.house.towContainer.pose,
          containerHitched: this.house.towContainer.hitched,
          floodRise: storm ? storm.getFloodRise() : 0,
          activeLandslides: storm ? storm.landslides.filter((l) => l.progress > 0.25) : [],
          selectedAutopilotVehicle: this.selectedAutopilotVehicle,
          jetFlightPermitted: Boolean(this.jetFlightPermitted),
          vehJetActive: {
            kei: Boolean(this.house.kei?.jetFlightActive),
            camper: Boolean(this.house.camper?.jetFlightActive),
            armor: Boolean(this.house.armorCamper?.jetFlightActive),
          },
          autopilotRoutes: {
            kei: this.autopilotRoutes.kei ? this.autopilotRoutes.kei.points : null,
            camper: this.autopilotRoutes.camper ? this.autopilotRoutes.camper.points : null,
            armor: this.autopilotRoutes.armor ? this.autopilotRoutes.armor.points : null,
            k11: this.autopilotRoutes.k11 ? this.autopilotRoutes.k11.points : null,
            null_force: nfRoutePts,
          },
          autopilotPredictions: hasAnyAuto ? this.getLiveAutopilotPredictions() : null,
          autopilotRoute: activeRoute ? activeRoute.points : null,
          autopilotTargetId: activeRoute ? activeRoute.targetId : null,
          weatherState: this.terreno?.weather ? this.terreno.weather.getState(this.floorY) : null,
          npcs: this.pocoZeroAiMode ? [] : (this.npcSystem ? this.npcSystem.getNpcMapData() : []),
          crowdDots: this.pocoZeroAiMode ? null : (this.crowd300 ? this.crowd300.getMapDots() : null),
          venues: this.crowd300 ? this.crowd300.getMapVenues() : null,
          communities: this.pocoZeroAiMode
            ? (this.colabOvermind?.getCivSnapshot?.()?.communities || [])
            : (this.crowd300 ? this.crowd300.communities : null),
          omni74Map: this.pocoZeroAiMode ? null : (this.crowd300 ? this.crowd300.getOmni74MapOverlay() : null),
          wildlifeMap: this.pocoZeroAiMode
            ? (this.colabWildlife ? this.colabWildlife.getMapData() : null)
            : (this.wildlife2500 ? this.wildlife2500.getMapData() : null),
          partner: this.partnerApex ? this.partnerApex.getSummary() : null,
          renoLegionDots: this.renoLegion ? this.renoLegion.getMapDots() : null,
          colabCloudDots: this.colabOvermind ? this.colabOvermind.getMapDots() : null,
          colabVehicleDots: this.colabVehicles ? this.colabVehicles.getMapDots() : null,
          nullFire: this.getNullFireState(),
        };
      }

      if (renderMap3DNow) {
        const m3d = this.getOrCreateMap3D();
        if (m3d) {
          if (posePayload) m3d.syncPlayerPose(posePayload);
          m3d.render(this.renderer, dt, elapsed);
          if (this.callbacks.onMap3DFrame) this.callbacks.onMap3DFrame(m3d, posePayload);
        } else {
          this.postfx.render(this.scene, this.camera, elapsed, targetExposure);
          if (!this.devLiteMode) this._stepGpuPrewarmer();
        }
      } else {
        this.postfx.render(this.scene, this.camera, elapsed, targetExposure);
        if (!this.devLiteMode) this._stepGpuPrewarmer();
      }
      if (this.devLiteMode) {
        const workMs = performance.now() - workStart;
        this.devLiteFrameStats.lastWorkMs = workMs;
        this.adaptive.update(workMs, dt);
      }

      if (this.mapOpen || this.playerDead) {
        this._cachedAim = null;
      } else {
        const rayInterval = this.devLiteMode ? 220.0 : ((cameraMoved || anyDoorAnimating) ? 50.0 : 110.0);
        if ((now - this._lastRaycastTs) >= rayInterval) {
          this._lastRaycastTs = now;
          this._cachedAim = this._raycastInteractable();
        }
      }
      if (this.callbacks.onAimChange) this.callbacks.onAimChange(this._cachedAim);
      if (posePayload && this.callbacks.onPoseUpdate) {
        this.callbacks.onPoseUpdate(posePayload);
      }

      this.telemetryTimer += dt;
      if (!this.firstTelemetryPushed || this.telemetryTimer >= 0.25) {
        this.firstTelemetryPushed = true;
        this.telemetryTimer = 0;
        if (this.callbacks.onTelemetry) {
          this.callbacks.onTelemetry({
            ...this.adaptive.getTelemetry(),
            pocoZeroAiMode: Boolean(this.pocoZeroAiMode),
            batch: this.house.batchStats,
            terreno: this.terreno ? this.terreno.getStats() : null,
            partner: this.partnerApex ? this.partnerApex.getSummary() : null,
            remoteAi: this.remoteAiBridge ? this.remoteAiBridge.getStatus() : null,
            renoLegion: this.renoLegion ? this.renoLegion.getStatus() : null,
            colabOvermind: this.colabOvermind ? this.colabOvermind.getStatus() : null,
            colabWildlife: this.colabWildlife ? this.colabWildlife.getStatus() : null,
            colabVehicles: this.colabVehicles ? this.colabVehicles.getStatus() : null,
            colabLlmBrain: this.colabLlmBrain ? this.colabLlmBrain.getStatus() : null,
            cluster4: this.getCluster4Status(),
          });
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }
}
