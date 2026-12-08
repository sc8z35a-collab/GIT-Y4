import {
  OBS_DIM,
  JOINT_DIM,
  ACT_DIM,
  JOINT_MIN,
  JOINT_MAX,
  JOINT_DEFAULT,
  JOINT_MID,
  JOINT_HALF,
  evalBiomechanicalGaitTarget,
  createBioWalkerPolicy,
} from './bioWalkerPolicy.js';
import { NPC_PRESETS, buildHumanoidNpc3D } from './buildHumanoidNpc3d.js';
import { VILLAGE } from '../villageData.js';
import { HYPER_HOME_STATION, HYPER_NULL_STATION, HYPER_POD } from '../hyperPodData.js';
import { NULL_EREA } from '../airshipData.js';

/**
 * BIO-WALKER v1.1 "APEX-BIPED G4 PRO" — 3 Simultaneous Full-Spec Biomechanical Walking NPC Simulator
 *
 * Latest World-Synced Capabilities:
 *  - Exact 28-DOF (6-DOF Pelvis + 22 Actuated Joints) physics & 96-dim obs parity with Colab G4 Pro notebooks
 *  - 30Hz staggered 1.04M-param neural inference + 120Hz PD actuators + 60Hz 2-bone analytical leg IK grounding
 *  - Player Shoulder-Bump Physics: detects Left vs Right shoulder grazing -> asymmetric torso twist,
 *    protective arm tuck, lateral yield step, and realistic glance back toward player!
 *  - Vehicle Collision & Near-Miss Evasion: rapid sidestep dodge for fast oncoming cars (incl. 342 km/h KEI-340),
 *    plus deep crouch-brace knockback & catch-step recovery on direct bumper impact!
 *  - NULL FIRE Panic Escape Sprint: full 3.5 m/s zigzag sprint away from the red paranormal hunter entity
 *    (with over-the-shoulder glance & autonomous sprint toward the Home B60F underground shelter!)
 *  - Autonomous Underground HYPER-POD X-1000 (1,000 km/h) Commute to NULL EREA:
 *    NPCs autonomously walk into Home ST-01 pavilion -> ride 60m elevator down to B60F -> walk onto platform ->
 *    board HYPER-POD X-1000 -> ride at 1,000 km/h (with real accel/braking G lean!) -> disembark at NULL B60F ->
 *    ride NULL 60m elevator up -> explore NULL EREA SILO-40 apron -> commute back home!
 */

const JOINT_KP = new Float32Array([
  130, 110, 100, 95, 55, 55,
  170, 130, 95, 165, 90, 65,
  170, 130, 95, 165, 90, 65,
  65, 45, 65, 45,
]);
const JOINT_KD = new Float32Array([
  18, 15, 14, 13, 8, 8,
  20, 16, 12, 18, 11, 9,
  20, 16, 12, 18, 11, 9,
  9, 7, 9, 7,
]);

// Key 3D Transit Coordinates derived from Single-Source-of-Truth HYPER-POD stations & NULL EREA!
const HOME_PAV_ENTRY = { x: HYPER_HOME_STATION.pavilion.maxX + 1.1, z: HYPER_HOME_STATION.cz }; // (-2.5, -8.5)
const HOME_ELV_WAIT  = { x: HYPER_HOME_STATION.door.x + 0.95,       z: HYPER_HOME_STATION.cz }; // (-4.65, -8.5)
const HOME_ELV_CAB   = { x: HYPER_HOME_STATION.cx,                  z: HYPER_HOME_STATION.cz }; // (-7.0, -8.5)
const HOME_B60_PLAT  = { x: HYPER_HOME_STATION.platform.maxX - 1.2, z: HYPER_HOME_STATION.cz }; // (-0.6, -8.5)

const NULL_PAV_ENTRY = { x: HYPER_NULL_STATION.pavilion.maxX + 1.4, z: HYPER_NULL_STATION.cz }; // (-95.2, 29910)
const NULL_ELV_WAIT  = { x: HYPER_NULL_STATION.door.x + 0.95,       z: HYPER_NULL_STATION.cz }; // (-97.65, 29910)
const NULL_ELV_CAB   = { x: HYPER_NULL_STATION.cx,                  z: HYPER_NULL_STATION.cz }; // (-100.0, 29910)
const NULL_B60_PLAT  = { x: HYPER_NULL_STATION.platform.maxX - 1.2, z: HYPER_NULL_STATION.cz }; // (-93.6, 29910)

const NULL_EREA_PATROL_WPS = [
  { x: NULL_EREA.originX - 74.0, z: NULL_EREA.originZ + 3.0, pause: 2.2 },
  { x: NULL_EREA.originX - 42.0, z: NULL_EREA.originZ + 12.0, pause: 3.5 },
  { x: NULL_EREA.originX - 24.0, z: NULL_EREA.originZ - 14.0, pause: 3.0 },
  { x: NULL_EREA.originX - 58.0, z: NULL_EREA.originZ - 16.0, pause: 2.4 },
];

// 3 Curated Patrol Routes (100% clear of Main Tower, Annex, Storage, Garage, and Home ST-01 pavilion!)
const NPC_PATROL_CONFIGS = [
  {
    // NPC 1: 健太 — NARROW-50 Front Courtyard & West Forest Loop (also commutes to NULL after 2 loops or during Null Fire!)
    presetIdx: 0,
    baseSpeed: 1.38,
    style: 0,
    canUseHyperPod: true,
    initialCommuteCooldown: 52.0,
    podSeatOffX: -0.55,
    podSeatOffZ: -1.45,
    waypoints: [
      { x: 1.5, z: -8.5, pause: 2.6 },
      { x: -1.5, z: -12.8, pause: 1.8 },
      { x: -12.2, z: -12.2, pause: 2.0 },
      { x: -13.5, z: 4.0, pause: 2.5 },
      { x: -11.0, z: 15.8, pause: 2.0 },
      { x: 5.5, z: 16.5, pause: 2.4 },
      { x: 10.6, z: 15.8, pause: 1.4 },
      { x: 10.6, z: -8.0, pause: 2.4 },
    ],
  },
  {
    // NPC 2: 美咲 — 杉ノ郷 (Suginosato Village) charming hillside stroll
    presetIdx: 1,
    baseSpeed: 1.26,
    style: 1,
    canUseHyperPod: false,
    initialCommuteCooldown: 999999.0,
    podSeatOffX: 0.55,
    podSeatOffZ: 1.35,
    waypoints: [
      { x: VILLAGE.centerX - 18, z: VILLAGE.centerZ - 14, pause: 3.4 },
      { x: VILLAGE.centerX + 20, z: VILLAGE.centerZ - 10, pause: 2.5 },
      { x: VILLAGE.centerX + 26, z: VILLAGE.centerZ + 18, pause: 3.6 },
      { x: VILLAGE.centerX - 10, z: VILLAGE.centerZ + 22, pause: 2.8 },
      { x: VILLAGE.centerX - 28, z: VILLAGE.centerZ + 4, pause: 2.8 },
    ],
  },
  {
    // NPC 3: 蓮 — Field Researcher who autonomously rides the 1,000 km/h underground HYPER-POD to NULL EREA & back!
    presetIdx: 2,
    baseSpeed: 1.54,
    style: 2,
    canUseHyperPod: true,
    initialCommuteCooldown: 12.0, // Quickly demonstrates autonomous underground HYPER-POD commute to NULL EREA!
    podSeatOffX: 0.55,
    podSeatOffZ: -1.15,
    waypoints: [
      { x: 0.8, z: -12.0, pause: 1.8 },
      { x: 9.5, z: -13.5, pause: 2.0 },
      { x: 25.5, z: -13.5, pause: 2.4 },
      { x: 27.5, z: 4.0, pause: 1.8 },
      { x: 25.5, z: 18.5, pause: 2.6 },
      { x: 10.8, z: 19.5, pause: 1.8 },
      { x: -15.5, z: 18.0, pause: 2.0 },
      { x: -15.5, z: -14.5, pause: 2.0 },
    ],
  },
];

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return 0.0 < lo ? lo : (0.0 > hi ? hi : 0.0);
  return v < lo ? lo : (v > hi ? hi : v);
}

function wrapPi(a) {
  if (!Number.isFinite(a)) return 0;
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

/**
 * Analytical 2-Bone Leg IK Solver (Hip Pitch + Knee Pitch) to plant stance foot
 * cleanly on exact sloped terrain with zero sliding or floating!
 */
function solveLeg2BonePitch(targetFwd, targetDown, L1, L2) {
  const distSq = targetFwd * targetFwd + targetDown * targetDown;
  const maxReach = (L1 + L2) * 0.992;
  const minReach = Math.abs(L1 - L2) + 0.05;
  const dist = clamp(Math.sqrt(Math.max(1e-6, distSq)), minReach, maxReach);
  const cosKnee = clamp((L1 * L1 + L2 * L2 - dist * dist) / (2.0 * L1 * L2), -1.0, 1.0);
  const kneeInterior = Math.acos(cosKnee);
  const kneePitch = clamp(Math.PI - kneeInterior, 0.04, 2.05);

  const cosAlpha = clamp((L1 * L1 + dist * dist - L2 * L2) / (2.0 * L1 * dist), -1.0, 1.0);
  const alpha = Math.acos(cosAlpha);
  const baseAngle = Math.atan2(targetFwd, Math.max(0.05, targetDown));
  const hipPitch = clamp(baseAngle + alpha, -0.82, 1.32);
  return [hipPitch, kneePitch];
}

export function createBioWalkerNpcSystem(scene, terreno, callbacks = {}) {
  const policy = createBioWalkerPolicy();
  const npcs = [];

  const sampleGroundY = (wx, wz) => {
    if (!terreno || typeof terreno.getHeightAt !== 'function') return 0.0;
    const h = terreno.getHeightAt(wx, wz);
    return Number.isFinite(h) ? h : 0.0;
  };

  const sampleGroundNormal = (wx, wz) => {
    if (!terreno) return { x: 0, y: 1, z: 0, slope: 0 };
    const fn = terreno.getMacroNormalAt || terreno.getNormalAt;
    if (typeof fn !== 'function') return { x: 0, y: 1, z: 0, slope: 0 };
    const n = fn.call(terreno, wx, wz, 0.85);
    return n && Number.isFinite(n.y) ? n : { x: 0, y: 1, z: 0, slope: 0 };
  };

  // Instantiate all 3 simultaneous walking NPCs
  for (let i = 0; i < NPC_PATROL_CONFIGS.length; i++) {
    const cfg = NPC_PATROL_CONFIGS[i];
    const preset = NPC_PRESETS[cfg.presetIdx];
    const rig = buildHumanoidNpc3D(scene, preset);
    const wp0 = cfg.waypoints[0];
    const wp1 = cfg.waypoints[1 % cfg.waypoints.length];
    const initYaw = Math.atan2(-(wp1.x - wp0.x), -(wp1.z - wp0.z));
    const initY = sampleGroundY(wp0.x, wp0.z);

    const q = new Float32Array(JOINT_DEFAULT);
    const qd = new Float32Array(JOINT_DIM);
    const prevAct = new Float32Array(ACT_DIM);
    const obs = new Float32Array(OBS_DIM);
    const renderQ = new Float32Array(JOINT_DEFAULT);

    const npc = {
      id: preset.id,
      nameJp: preset.nameJp,
      shortJp: preset.shortJp,
      accentHex: preset.accentHex,
      rig,
      dims: rig.dims,
      waypoints: cfg.waypoints,
      wpIdx: 1,
      pauseTimer: i === 0 ? 0.5 : (0.9 + i * 0.6),
      baseSpeed: cfg.baseSpeed,
      style: cfg.style,

      // Autonomous HYPER-POD X-1000 <-> NULL EREA Commute State Machine
      canUseHyperPod: Boolean(cfg.canUseHyperPod),
      commuteCooldown: cfg.initialCommuteCooldown,
      commutePhase: 'PATROL_HOME', // PATROL_HOME | WALK_HOME_PAV | WAIT_HOME_ELV | BOARD_HOME_ELV | RIDE_HOME_ELV_DOWN | WALK_HOME_PLAT | BOARD_POD_HOME | RIDE_POD_TO_NULL | EXIT_POD_NULL | WAIT_NULL_ELV | BOARD_NULL_ELV | RIDE_NULL_ELV_UP | EXIT_NULL_PAV | PATROL_NULL | WALK_NULL_PAV_RET | WAIT_NULL_ELV_RET | BOARD_NULL_ELV_RET | RIDE_NULL_ELV_DOWN | WALK_NULL_PLAT_RET | BOARD_POD_NULL | RIDE_POD_TO_HOME | EXIT_POD_HOME | WAIT_HOME_ELV_RET | BOARD_HOME_ELV_RET | RIDE_HOME_ELV_UP | EXIT_HOME_PAV
      commuteTimer: 0.0,
      nullWpIdx: 0,
      nullLapsLeft: 4,
      podSeatOffX: cfg.podSeatOffX,
      podSeatOffZ: cfg.podSeatOffZ,
      floor: 1, // 1 = Surface, -60 = Underground B60F / Elevator / HYPER-POD
      activity: 'PATROL',

      // 6-DOF Pelvis State (World space)
      x: wp0.x,
      z: wp0.z,
      groundY: initY,
      pelvisLocalY: rig.dims.pelvisNominalH,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: initYaw,
      pitch: 0,
      roll: 0,
      yawRate: 0,
      pitchRate: 0,
      rollRate: 0,

      // Gait & Contact State
      phaseRad: i * 2.1,
      speedMs: 0,
      cmdVx: 0,
      cmdVy: 0,
      cmdYawRate: 0,
      lContact: 1.0,
      rContact: 1.0,
      prevLContact: 1.0,
      prevRContact: 1.0,
      lHeelF: 0.5,
      lToeF: 0.5,
      rHeelF: 0.5,
      rToeF: 0.5,

      // Physical Interaction States (Shoulder Bump, Vehicle Collision, Panic Escape from Null Fire!)
      pushVx: 0,
      pushVz: 0,
      shoulderBumpTimer: 0,
      shoulderBumpCooldown: 0,
      shoulderBumpSide: 1, // +1 right shoulder, -1 left shoulder
      shoulderBumpAmp: 0,
      vehicleHitTimer: 0,
      vehicleHitCooldown: 0,
      vehicleHitAmp: 0,
      vehicleHitSide: 1,
      panicTimer: 0,
      glanceYaw: 0,
      glanceTimer: 0,

      // 22-DOF Joint State & Scratch Buffers
      q,
      qd,
      prevAct,
      lastAct: new Float32Array(ACT_DIM),
      policyAccum: i * (1.0 / 90.0),
      policyInitialized: false,
      obs,
      renderQ,
    };

    rig.applyState(npc.x, npc.groundY, npc.z, npc.pelvisLocalY, npc.yaw, npc.pitch, npc.roll, npc.q);
    npcs.push(npc);
  }

  const SCAN_OFFSETS = [
    [0.35, -0.18], [0.35, 0.18],
    [0.85, -0.22], [0.85, 0.22],
    [1.55, -0.28], [1.55, 0.28],
  ];

  function buildObs96(npc, slopePitch, slopeRoll, isStop, isFlatIndoor) {
    const o = npc.obs;
    const fx = -Math.sin(npc.yaw);
    const fz = -Math.cos(npc.yaw);
    const rx = Math.cos(npc.yaw);
    const rz = -Math.sin(npc.yaw);

    const localVx = npc.vx * fx + npc.vz * fz;
    const localVy = npc.vx * rx + npc.vz * rz;

    o[0] = clamp(localVx / 3.0, -1.5, 1.5);
    o[1] = clamp(npc.vy / 2.0, -1.5, 1.5);
    o[2] = clamp(localVy / 2.0, -1.5, 1.5);
    o[3] = clamp(npc.rollRate / 3.0, -1.5, 1.5);
    o[4] = clamp(npc.pitchRate / 3.0, -1.5, 1.5);
    o[5] = clamp(npc.yawRate / 2.5, -1.5, 1.5);

    const sp = Math.sin(npc.pitch);
    const cp = Math.cos(npc.pitch);
    const sr = Math.sin(npc.roll);
    const cr = Math.cos(npc.roll);
    o[6] = -sr * cp;
    o[7] = -cr * cp;
    o[8] = sp;

    o[9] = clamp(npc.cmdVx / 3.0, -1.0, 1.2);
    o[10] = clamp(npc.cmdVy / 1.5, -1.0, 1.0);
    o[11] = clamp(npc.cmdYawRate / 1.6, -1.0, 1.0);
    o[12] = isStop ? 1.0 : 0.0;
    o[13] = (npc.style - 1.0) * 0.5;

    o[14] = Math.sin(npc.phaseRad);
    o[15] = Math.cos(npc.phaseRad);
    o[16] = Math.sin(2.0 * npc.phaseRad);
    o[17] = Math.cos(2.0 * npc.phaseRad);

    for (let j = 0; j < JOINT_DIM; j++) {
      o[18 + j] = clamp((npc.q[j] - JOINT_MID[j]) / JOINT_HALF[j], -1.2, 1.2);
      o[40 + j] = clamp(npc.qd[j] / 8.0, -1.5, 1.5);
      o[62 + j] = clamp(npc.prevAct[j], -1.0, 1.0);
    }

    o[84] = npc.lHeelF;
    o[85] = npc.lToeF;
    o[86] = npc.rHeelF;
    o[87] = npc.rToeF;

    if (isFlatIndoor) {
      for (let k = 0; k < 6; k++) o[88 + k] = 0.0;
    } else {
      const baseH = npc.groundY;
      for (let k = 0; k < 6; k++) {
        const df = SCAN_OFFSETS[k][0];
        const dr = SCAN_OFFSETS[k][1];
        const qx = npc.x + fx * df + rx * dr;
        const qz = npc.z + fz * df + rz * dr;
        o[88 + k] = clamp((sampleGroundY(qx, qz) - baseH) / 0.85, -1.5, 1.5);
      }
    }
    o[94] = clamp(slopePitch / 0.45, -1.5, 1.5);
    o[95] = clamp(slopeRoll / 0.45, -1.5, 1.5);
    return o;
  }

  function isNpcInPodTransit(phase) {
    return phase === 'RIDE_POD_TO_NULL' || phase === 'RIDE_POD_TO_HOME';
  }

  function isNpcUnderground(phase) {
    return (
      phase === 'RIDE_HOME_ELV_DOWN' || phase === 'WALK_HOME_PLAT' || phase === 'BOARD_POD_HOME' ||
      phase === 'RIDE_POD_TO_NULL' || phase === 'EXIT_POD_NULL' || phase === 'WAIT_NULL_ELV' ||
      phase === 'BOARD_NULL_ELV' || phase === 'RIDE_NULL_ELV_UP' ||
      phase === 'RIDE_NULL_ELV_DOWN' || phase === 'WALK_NULL_PLAT_RET' || phase === 'BOARD_POD_NULL' ||
      phase === 'RIDE_POD_TO_HOME' || phase === 'EXIT_POD_HOME' || phase === 'WAIT_HOME_ELV_RET' ||
      phase === 'BOARD_HOME_ELV_RET' || phase === 'RIDE_HOME_ELV_UP'
    );
  }

  function isAnyOtherNpcCommuting(selfNpc) {
    for (let i = 0; i < npcs.length; i++) {
      const o = npcs[i];
      if (o === selfNpc) continue;
      if (o.commutePhase !== 'PATROL_HOME' && o.commutePhase !== 'PATROL_NULL') return true;
    }
    return false;
  }

  function stepSingleNpc(npc, dt, elapsed, worldCtx) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const playerX = worldCtx?.playerX ?? 0;
    const playerY = worldCtx?.playerY ?? 0;
    const playerZ = worldCtx?.playerZ ?? 0;
    const hps = worldCtx?.hyperPodSystem || null;
    const playerInHomeElv = Boolean(worldCtx?.playerInHomeElv);
    const playerInNullElv = Boolean(worldCtx?.playerInNullElv);
    const playerInPod = Boolean(worldCtx?.playerInPod);

    // Decay physical reaction timers
    npc.shoulderBumpTimer = Math.max(0, npc.shoulderBumpTimer - safeDt);
    npc.shoulderBumpCooldown = Math.max(0, npc.shoulderBumpCooldown - safeDt);
    npc.vehicleHitTimer = Math.max(0, npc.vehicleHitTimer - safeDt);
    npc.vehicleHitCooldown = Math.max(0, npc.vehicleHitCooldown - safeDt);
    npc.panicTimer = Math.max(0, npc.panicTimer - safeDt);
    npc.glanceTimer = Math.max(0, npc.glanceTimer - safeDt);

    const dist3D = Math.hypot(npc.x - playerX, npc.groundY - playerY, npc.z - playerZ);
    if (npc.rig.root) {
      npc.rig.root.visible = dist3D < 260.0;
    }

    // =========================================================================
    // 1. AUTONOMOUS NAVIGATION & HYPER-POD X-1000 <-> NULL EREA STATE MACHINE
    // =========================================================================
    let desiredSpd = 0.0;
    let desiredYaw = npc.yaw;
    let isStop = false;
    let lockPosition = false; // True while standing inside moving elevator cab or 1,000 km/h pod!
    let customGroundY = null;
    let inPodAccelMs2 = 0.0;

    const moveTowardPt = (tx, tz, speedMul = 1.0, arriveR = 0.45) => {
      const dx = tx - npc.x;
      const dz = tz - npc.z;
      const d = Math.hypot(dx, dz);
      if (d <= arriveR) return true;
      desiredYaw = Math.atan2(-dx, -dz);
      desiredSpd = npc.baseSpeed * speedMul * (d < 1.6 ? Math.max(0.45, d / 1.6) : 1.0);
      return false;
    };

    // Check NULL FIRE threat on surface!
    const nf = worldCtx?.nullFire || null;
    let fleeingNullFire = false;
    if (nf && nf.active && !isNpcUnderground(npc.commutePhase) && npc.floor === 1) {
      const ndx = npc.x - nf.x;
      const ndz = npc.z - nf.z;
      const nd = Math.hypot(ndx, ndz);
      if (nd < 85.0) {
        fleeingNullFire = true;
        npc.panicTimer = 2.4;
        npc.pauseTimer = 0;
        npc.activity = 'NULL_FIRE_ESCAPE';

        // Glance frantically back toward Null Fire!
        const fireYaw = Math.atan2(-(nf.x - npc.x), -(nf.z - npc.z));
        npc.glanceYaw = clamp(wrapPi(fireYaw - npc.yaw), -0.82, 0.82);
        npc.glanceTimer = 0.65;

        // If near Home ST-01 & eligible, sprint directly into the underground shelter pavilion!
        const distHomePav = Math.hypot(HOME_PAV_ENTRY.x - npc.x, HOME_PAV_ENTRY.z - npc.z);
        if (hps && npc.canUseHyperPod && distHomePav < 48.0 && !isAnyOtherNpcCommuting(npc)) {
          npc.commutePhase = 'WALK_HOME_PAV';
          desiredYaw = Math.atan2(-(HOME_PAV_ENTRY.x - npc.x), -(HOME_PAV_ENTRY.z - npc.z));
          desiredSpd = 3.45;
        } else {
          // Sprint away from Null Fire with evasive zigzag weave!
          const inv = 1.0 / Math.max(0.2, nd);
          const awayX = ndx * inv;
          const awayZ = ndz * inv;
          const perpX = -awayZ;
          const perpZ = awayX;
          const juke = Math.sin(elapsed * 2.6 + npc.style * 2.1) * 0.42;
          const runX = awayX + perpX * juke;
          const runZ = awayZ + perpZ * juke;
          desiredYaw = Math.atan2(-runX, -runZ);
          desiredSpd = 3.35 + (nd < 25.0 ? 0.35 : 0.0);
        }
      }
    }

    if (!fleeingNullFire) {
      // Autonomous HYPER-POD Commute State Machine (real 3D stations, 60m elevators, 1,000 km/h pod!)
      const hElv = hps?.homeElevator || null;
      const nElv = hps?.nullElevator || null;
      const pod = hps?.pod || null;

      if (npc.commutePhase === 'PATROL_HOME') {
        npc.floor = 1;
        npc.activity = 'PATROL';
        if (npc.canUseHyperPod && hps && hElv && nElv && pod) {
          npc.commuteCooldown -= safeDt;
          if (npc.commuteCooldown <= 0 && !isAnyOtherNpcCommuting(npc)) {
            npc.commutePhase = 'WALK_HOME_PAV';
            npc.commuteTimer = 0;
            npc.pauseTimer = 0;
          }
        }
        if (npc.commutePhase === 'PATROL_HOME') {
          const wp = npc.waypoints[npc.wpIdx];
          const dWp = Math.hypot(wp.x - npc.x, wp.z - npc.z);
          if (npc.pauseTimer > 0) {
            npc.pauseTimer = Math.max(0, npc.pauseTimer - safeDt);
            isStop = true;
          } else if (dWp < 1.05) {
            npc.pauseTimer = (wp.pause || 2.4) * (0.75 + 0.5 * Math.abs(Math.sin(elapsed * 0.7 + npc.style)));
            npc.wpIdx = (npc.wpIdx + 1) % npc.waypoints.length;
            isStop = true;
          } else {
            desiredYaw = Math.atan2(-(wp.x - npc.x), -(wp.z - npc.z));
            desiredSpd = npc.baseSpeed * (dWp < 2.6 ? Math.max(0.45, dWp / 2.6) : 1.0);
          }
        }
      } else if (npc.commutePhase === 'WALK_HOME_PAV') {
        npc.floor = 1;
        npc.activity = 'ELV_TO_B60F';
        const spdMul = npc.panicTimer > 0 ? 2.1 : 1.15;
        if (moveTowardPt(HOME_PAV_ENTRY.x, HOME_PAV_ENTRY.z, spdMul, 0.75)) {
          npc.commutePhase = 'WAIT_HOME_ELV';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'WAIT_HOME_ELV') {
        npc.floor = 1;
        npc.activity = 'ELV_TO_B60F';
        if (!hElv) {
          npc.commutePhase = 'PATROL_HOME';
        } else {
          const atDoor = moveTowardPt(HOME_ELV_WAIT.x, HOME_ELV_WAIT.z, 0.9, 0.42);
          if (atDoor) {
            isStop = true;
            desiredYaw = Math.PI * 0.5; // Face West (-X) into elevator door
            if (hElv.currentStopFloor === 1 && hElv.doorProgress > 0.62) {
              npc.commutePhase = 'BOARD_HOME_ELV';
            } else if (!playerInHomeElv && hElv.targetFloor !== 1 && hElv.phase !== 'RUNNING') {
              hElv.callToFloor(1);
            }
          }
        }
      } else if (npc.commutePhase === 'BOARD_HOME_ELV') {
        npc.floor = 1;
        npc.activity = 'ELV_TO_B60F';
        if (!hElv) {
          npc.commutePhase = 'PATROL_HOME';
        } else {
          customGroundY = hElv.cabY;
          if (moveTowardPt(HOME_ELV_CAB.x, HOME_ELV_CAB.z, 0.8, 0.35)) {
            npc.commutePhase = 'RIDE_HOME_ELV_DOWN';
            npc.commuteTimer = 0;
          }
        }
      } else if (npc.commutePhase === 'RIDE_HOME_ELV_DOWN') {
        npc.activity = 'ELV_TO_B60F';
        if (!hElv) {
          npc.commutePhase = 'PATROL_HOME';
        } else {
          lockPosition = true;
          isStop = true;
          npc.x = HOME_ELV_CAB.x + (playerInHomeElv ? -0.55 : 0.0);
          npc.z = HOME_ELV_CAB.z + (playerInHomeElv ? 0.45 : 0.0);
          customGroundY = hElv.cabY;
          npc.floor = hElv.cabY < hElv.groundY - 12.0 ? -60 : 1;
          desiredYaw = -Math.PI * 0.5; // Face East (+X) toward exit door
          npc.commuteTimer += safeDt;
          if (hElv.currentStopFloor === 1 && hElv.phase !== 'RUNNING' && hElv.phase !== 'DOOR_CLOSING' && npc.commuteTimer > 0.8 && !playerInHomeElv) {
            hElv.callToFloor(-60);
          }
          if (hElv.currentStopFloor === -60 && hElv.doorProgress > 0.65) {
            npc.commutePhase = 'WALK_HOME_PLAT';
            npc.commuteTimer = 0;
          }
        }
      } else if (npc.commutePhase === 'WALK_HOME_PLAT') {
        npc.floor = -60;
        npc.activity = 'BOARDING_POD';
        customGroundY = hps.homeB60Y;
        const atPlat = moveTowardPt(HOME_B60_PLAT.x, HOME_B60_PLAT.z, 1.0, 0.50);
        if (atPlat) {
          isStop = true;
          desiredYaw = -Math.PI * 0.5; // Face East toward pod screen door
          if (pod.isDockedAtHome() && pod.canBoard()) {
            npc.commutePhase = 'BOARD_POD_HOME';
          } else if (!playerInPod && !pod.isDockedAtHome() && !pod.isMoving()) {
            pod.summonToStation('home');
          }
        }
      } else if (npc.commutePhase === 'BOARD_POD_HOME') {
        npc.floor = -60;
        npc.activity = 'BOARDING_POD';
        customGroundY = pod.y + pod.levLiftY + HYPER_POD.cabin.floorOffsetY;
        const seatX = pod.x + npc.podSeatOffX;
        const seatZ = pod.z + npc.podSeatOffZ;
        if (!pod.isDockedAtHome()) {
          npc.commutePhase = 'WALK_HOME_PLAT';
        } else if (moveTowardPt(seatX, seatZ, 0.85, 0.32)) {
          npc.commutePhase = 'RIDE_POD_TO_NULL';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'RIDE_POD_TO_NULL') {
        npc.floor = -60;
        npc.activity = 'RIDING_POD_1000KMH';
        lockPosition = true;
        isStop = true;
        npc.x = pod.x + npc.podSeatOffX;
        npc.z = pod.z + npc.podSeatOffZ;
        customGroundY = pod.y + pod.levLiftY + HYPER_POD.cabin.floorOffsetY;
        desiredYaw = Math.PI; // Face South (+Z) toward NULL EREA panoramic monitor!
        inPodAccelMs2 = pod.accelMs2 || 0;
        npc.commuteTimer += safeDt;
        if (pod.isDockedAtHome() && !pod.isMoving() && npc.commuteTimer > 1.3 && !playerInPod) {
          pod.startTrip(true);
        }
        if (pod.isDockedAtNull() && pod.canBoard()) {
          npc.commutePhase = 'EXIT_POD_NULL';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'EXIT_POD_NULL') {
        npc.floor = -60;
        npc.activity = 'ELV_TO_NULL';
        customGroundY = hps.nullB60Y;
        if (moveTowardPt(NULL_B60_PLAT.x, NULL_B60_PLAT.z, 0.95, 0.55)) {
          npc.commutePhase = 'WAIT_NULL_ELV';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'WAIT_NULL_ELV') {
        npc.floor = -60;
        npc.activity = 'ELV_TO_NULL';
        customGroundY = hps.nullB60Y;
        const atDoor = moveTowardPt(NULL_ELV_WAIT.x, NULL_ELV_WAIT.z, 0.95, 0.45);
        if (atDoor) {
          isStop = true;
          desiredYaw = Math.PI * 0.5;
          if (nElv.currentStopFloor === -60 && nElv.doorProgress > 0.62) {
            npc.commutePhase = 'BOARD_NULL_ELV';
          } else if (!playerInNullElv && nElv.targetFloor !== -60 && nElv.phase !== 'RUNNING') {
            nElv.callToFloor(-60);
          }
        }
      } else if (npc.commutePhase === 'BOARD_NULL_ELV') {
        npc.floor = -60;
        npc.activity = 'ELV_TO_NULL';
        customGroundY = nElv.cabY;
        if (moveTowardPt(NULL_ELV_CAB.x, NULL_ELV_CAB.z, 0.8, 0.35)) {
          npc.commutePhase = 'RIDE_NULL_ELV_UP';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'RIDE_NULL_ELV_UP') {
        npc.activity = 'ELV_TO_NULL';
        lockPosition = true;
        isStop = true;
        npc.x = NULL_ELV_CAB.x + (playerInNullElv ? -0.55 : 0.0);
        npc.z = NULL_ELV_CAB.z + (playerInNullElv ? 0.45 : 0.0);
        customGroundY = nElv.cabY;
        npc.floor = nElv.cabY < nElv.groundY - 12.0 ? -60 : 1;
        desiredYaw = -Math.PI * 0.5;
        npc.commuteTimer += safeDt;
        if (nElv.currentStopFloor === -60 && nElv.phase !== 'RUNNING' && nElv.phase !== 'DOOR_CLOSING' && npc.commuteTimer > 0.8 && !playerInNullElv) {
          nElv.callToFloor(1);
        }
        if (nElv.currentStopFloor === 1 && nElv.doorProgress > 0.65) {
          npc.commutePhase = 'EXIT_NULL_PAV';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'EXIT_NULL_PAV') {
        npc.floor = 1;
        npc.activity = 'EXPLORING_NULL';
        if (moveTowardPt(NULL_PAV_ENTRY.x, NULL_PAV_ENTRY.z, 1.0, 0.75)) {
          npc.commutePhase = 'PATROL_NULL';
          npc.nullWpIdx = 0;
          npc.nullLapsLeft = 4;
          npc.pauseTimer = 0.5;
        }
      } else if (npc.commutePhase === 'PATROL_NULL') {
        npc.floor = 1;
        npc.activity = 'EXPLORING_NULL';
        const wp = NULL_EREA_PATROL_WPS[npc.nullWpIdx];
        const dWp = Math.hypot(wp.x - npc.x, wp.z - npc.z);
        if (npc.pauseTimer > 0) {
          npc.pauseTimer = Math.max(0, npc.pauseTimer - safeDt);
          isStop = true;
        } else if (dWp < 1.2) {
          npc.pauseTimer = wp.pause;
          npc.nullWpIdx = (npc.nullWpIdx + 1) % NULL_EREA_PATROL_WPS.length;
          npc.nullLapsLeft--;
          if (npc.nullLapsLeft <= 0) {
            npc.commutePhase = 'WALK_NULL_PAV_RET';
            npc.pauseTimer = 0;
          } else {
            isStop = true;
          }
        } else {
          desiredYaw = Math.atan2(-(wp.x - npc.x), -(wp.z - npc.z));
          desiredSpd = npc.baseSpeed * (dWp < 2.6 ? Math.max(0.45, dWp / 2.6) : 1.0);
        }
      } else if (npc.commutePhase === 'WALK_NULL_PAV_RET') {
        npc.floor = 1;
        npc.activity = 'ELV_TO_HOME';
        if (moveTowardPt(NULL_PAV_ENTRY.x, NULL_PAV_ENTRY.z, 1.1, 0.75)) {
          npc.commutePhase = 'WAIT_NULL_ELV_RET';
        }
      } else if (npc.commutePhase === 'WAIT_NULL_ELV_RET') {
        npc.floor = 1;
        npc.activity = 'ELV_TO_HOME';
        const atDoor = moveTowardPt(NULL_ELV_WAIT.x, NULL_ELV_WAIT.z, 0.9, 0.42);
        if (atDoor) {
          isStop = true;
          desiredYaw = Math.PI * 0.5;
          if (nElv.currentStopFloor === 1 && nElv.doorProgress > 0.62) {
            npc.commutePhase = 'BOARD_NULL_ELV_RET';
          } else if (!playerInNullElv && nElv.targetFloor !== 1 && nElv.phase !== 'RUNNING') {
            nElv.callToFloor(1);
          }
        }
      } else if (npc.commutePhase === 'BOARD_NULL_ELV_RET') {
        npc.floor = 1;
        npc.activity = 'ELV_TO_HOME';
        customGroundY = nElv.cabY;
        if (moveTowardPt(NULL_ELV_CAB.x, NULL_ELV_CAB.z, 0.8, 0.35)) {
          npc.commutePhase = 'RIDE_NULL_ELV_DOWN';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'RIDE_NULL_ELV_DOWN') {
        npc.activity = 'ELV_TO_HOME';
        lockPosition = true;
        isStop = true;
        npc.x = NULL_ELV_CAB.x + (playerInNullElv ? -0.55 : 0.0);
        npc.z = NULL_ELV_CAB.z + (playerInNullElv ? 0.45 : 0.0);
        customGroundY = nElv.cabY;
        npc.floor = nElv.cabY < nElv.groundY - 12.0 ? -60 : 1;
        desiredYaw = -Math.PI * 0.5;
        npc.commuteTimer += safeDt;
        if (nElv.currentStopFloor === 1 && nElv.phase !== 'RUNNING' && nElv.phase !== 'DOOR_CLOSING' && npc.commuteTimer > 0.8 && !playerInNullElv) {
          nElv.callToFloor(-60);
        }
        if (nElv.currentStopFloor === -60 && nElv.doorProgress > 0.65) {
          npc.commutePhase = 'WALK_NULL_PLAT_RET';
        }
      } else if (npc.commutePhase === 'WALK_NULL_PLAT_RET') {
        npc.floor = -60;
        npc.activity = 'BOARDING_POD';
        customGroundY = hps.nullB60Y;
        const atPlat = moveTowardPt(NULL_B60_PLAT.x, NULL_B60_PLAT.z, 1.0, 0.50);
        if (atPlat) {
          isStop = true;
          desiredYaw = -Math.PI * 0.5;
          if (pod.isDockedAtNull() && pod.canBoard()) {
            npc.commutePhase = 'BOARD_POD_NULL';
          } else if (!playerInPod && !pod.isDockedAtNull() && !pod.isMoving()) {
            pod.summonToStation('null');
          }
        }
      } else if (npc.commutePhase === 'BOARD_POD_NULL') {
        npc.floor = -60;
        npc.activity = 'BOARDING_POD';
        customGroundY = pod.y + pod.levLiftY + HYPER_POD.cabin.floorOffsetY;
        const seatX = pod.x + npc.podSeatOffX;
        const seatZ = pod.z + npc.podSeatOffZ;
        if (!pod.isDockedAtNull()) {
          npc.commutePhase = 'WALK_NULL_PLAT_RET';
        } else if (moveTowardPt(seatX, seatZ, 0.85, 0.32)) {
          npc.commutePhase = 'RIDE_POD_TO_HOME';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'RIDE_POD_TO_HOME') {
        npc.floor = -60;
        npc.activity = 'RIDING_POD_1000KMH';
        lockPosition = true;
        isStop = true;
        npc.x = pod.x + npc.podSeatOffX;
        npc.z = pod.z + npc.podSeatOffZ;
        customGroundY = pod.y + pod.levLiftY + HYPER_POD.cabin.floorOffsetY;
        desiredYaw = 0.0; // Face North (-Z) toward HOME B60F monitor!
        inPodAccelMs2 = -(pod.accelMs2 || 0);
        npc.commuteTimer += safeDt;
        if (pod.isDockedAtNull() && !pod.isMoving() && npc.commuteTimer > 1.3 && !playerInPod) {
          pod.startTrip(false);
        }
        if (pod.isDockedAtHome() && pod.canBoard()) {
          npc.commutePhase = 'EXIT_POD_HOME';
        }
      } else if (npc.commutePhase === 'EXIT_POD_HOME') {
        npc.floor = -60;
        npc.activity = 'ELV_TO_HOME';
        customGroundY = hps.homeB60Y;
        if (moveTowardPt(HOME_B60_PLAT.x, HOME_B60_PLAT.z, 0.95, 0.55)) {
          npc.commutePhase = 'WAIT_HOME_ELV_RET';
        }
      } else if (npc.commutePhase === 'WAIT_HOME_ELV_RET') {
        npc.floor = -60;
        npc.activity = 'ELV_TO_HOME';
        customGroundY = hps.homeB60Y;
        const atDoor = moveTowardPt(HOME_ELV_WAIT.x, HOME_ELV_WAIT.z, 0.95, 0.45);
        if (atDoor) {
          isStop = true;
          desiredYaw = Math.PI * 0.5;
          if (hElv.currentStopFloor === -60 && hElv.doorProgress > 0.62) {
            npc.commutePhase = 'BOARD_HOME_ELV_RET';
          } else if (!playerInHomeElv && hElv.targetFloor !== -60 && hElv.phase !== 'RUNNING') {
            hElv.callToFloor(-60);
          }
        }
      } else if (npc.commutePhase === 'BOARD_HOME_ELV_RET') {
        npc.floor = -60;
        npc.activity = 'ELV_TO_HOME';
        customGroundY = hElv.cabY;
        if (moveTowardPt(HOME_ELV_CAB.x, HOME_ELV_CAB.z, 0.8, 0.35)) {
          npc.commutePhase = 'RIDE_HOME_ELV_UP';
          npc.commuteTimer = 0;
        }
      } else if (npc.commutePhase === 'RIDE_HOME_ELV_UP') {
        npc.activity = 'ELV_TO_HOME';
        lockPosition = true;
        isStop = true;
        npc.x = HOME_ELV_CAB.x + (playerInHomeElv ? -0.55 : 0.0);
        npc.z = HOME_ELV_CAB.z + (playerInHomeElv ? 0.45 : 0.0);
        customGroundY = hElv.cabY;
        npc.floor = hElv.cabY < hElv.groundY - 12.0 ? -60 : 1;
        desiredYaw = -Math.PI * 0.5;
        npc.commuteTimer += safeDt;
        if (hElv.currentStopFloor === -60 && hElv.phase !== 'RUNNING' && hElv.phase !== 'DOOR_CLOSING' && npc.commuteTimer > 0.8 && !playerInHomeElv) {
          hElv.callToFloor(1);
        }
        if (hElv.currentStopFloor === 1 && hElv.doorProgress > 0.65) {
          npc.commutePhase = 'EXIT_HOME_PAV';
        }
      } else if (npc.commutePhase === 'EXIT_HOME_PAV') {
        npc.floor = 1;
        npc.activity = 'PATROL';
        if (moveTowardPt(HOME_PAV_ENTRY.x, HOME_PAV_ENTRY.z, 1.0, 0.75)) {
          npc.commutePhase = 'PATROL_HOME';
          npc.commuteCooldown = 45.0; // Patrols home briefly then commutes again!
          npc.wpIdx = 0;
        }
      }
    }

    // =========================================================================
    // 2. REAL-TIME PHYSICAL REACTIONS: PLAYER SHOULDER-BUMP & VEHICLE COLLISION!
    // =========================================================================
    let avoidX = 0;
    let avoidZ = 0;
    const actors = worldCtx?.obstacles || [];
    const npcRx = Math.cos(npc.yaw);
    const npcRz = -Math.sin(npc.yaw);

    if (!lockPosition) {
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.z)) continue;
        // Skip surface-only vehicle checks when NPC is underground at B60F
        if (npc.floor !== 1 && a.kind !== 'player') continue;
        if (a.kind === 'player' && Math.abs(npc.groundY - playerY) > 2.4) continue;

        const dx = npc.x - a.x;
        const dz = npc.z - a.z;
        const d = Math.hypot(dx, dz);
        const minClear = (a.radius || 0.75) + 0.55;
        const inv = 1.0 / Math.max(0.02, d);

        if (a.kind === 'player') {
          // ---- PLAYER SHOULDER-BUMP PHYSICS! ----
          if (d < 0.92 && npc.shoulderBumpCooldown <= 0) {
            // Determine whether Left (-1) or Right (+1) shoulder grazed the player
            const toPlayerX = a.x - npc.x;
            const toPlayerZ = a.z - npc.z;
            const rightDot = toPlayerX * npcRx + toPlayerZ * npcRz;
            npc.shoulderBumpSide = rightDot >= 0 ? 1 : -1;
            npc.shoulderBumpAmp = clamp(0.65 + (a.speed || 0) * 0.22 + npc.speedMs * 0.18, 0.60, 1.35);
            npc.shoulderBumpTimer = 0.95;
            npc.shoulderBumpCooldown = 0.85;
            npc.activity = 'SHOULDER_BUMP';

            // Crisp lateral/away yield step impulse!
            const imp = 1.65 * npc.shoulderBumpAmp;
            npc.pushVx += dx * inv * imp;
            npc.pushVz += dz * inv * imp;
            npc.pauseTimer = 0;

            // Glance directly toward the player!
            const pYaw = Math.atan2(-toPlayerX, -toPlayerZ);
            npc.glanceYaw = clamp(wrapPi(pYaw - npc.yaw), -0.82, 0.82);
            npc.glanceTimer = 1.25;

            if (typeof callbacks.onShoulderBump === 'function') {
              callbacks.onShoulderBump(npc, npc.shoulderBumpAmp, dist3D);
            }
          } else if (d < minClear + 1.4) {
            const str = Math.max(0, (minClear + 1.4 - d) / 1.4);
            avoidX += dx * inv * str * 1.4;
            avoidZ += dz * inv * str * 1.4;
          }
        } else {
          // ---- VEHICLE COLLISION & HIGH-SPEED NEAR-MISS EVASION! ----
          const vSpd = Math.abs(a.speed || 0);
          const warnRange = minClear + 2.2 + Math.min(8.0, vSpd * 0.22);
          if (d < minClear + 0.35) {
            // Direct vehicle bumper impact -> deep brace/stumble knockback & recovery!
            const toVehX = a.x - npc.x;
            const toVehZ = a.z - npc.z;
            const rightDot = toVehX * npcRx + toVehZ * npcRz;
            if (npc.vehicleHitCooldown <= 0) {
              npc.vehicleHitSide = rightDot >= 0 ? 1 : -1;
              npc.vehicleHitAmp = clamp(0.75 + vSpd * 0.09, 0.75, 1.55);
              npc.vehicleHitTimer = 1.55;
              npc.vehicleHitCooldown = 0.95;
              npc.activity = 'CAR_HIT';
              const knock = clamp(2.8 + vSpd * 0.32, 2.8, 7.2);
              npc.pushVx += dx * inv * knock;
              npc.pushVz += dz * inv * knock;
              npc.pauseTimer = 0;

              const vYaw = Math.atan2(-toVehX, -toVehZ);
              npc.glanceYaw = clamp(wrapPi(vYaw - npc.yaw), -0.82, 0.82);
              npc.glanceTimer = 1.4;

              if (typeof callbacks.onVehicleHit === 'function') {
                callbacks.onVehicleHit(npc, vSpd, dist3D);
              }
            }
            // Keep outside bumper penetration
            const pushOut = (minClear + 0.35 - d) * 6.5;
            npc.pushVx += dx * inv * pushOut * safeDt * 8.0;
            npc.pushVz += dz * inv * pushOut * safeDt * 8.0;
          } else if (d < warnRange) {
            // Urgent evasive sidestep away from approaching car!
            const str = Math.max(0, (warnRange - d) / Math.max(1.0, warnRange - minClear));
            avoidX += dx * inv * str * (2.2 + Math.min(3.0, vSpd * 0.14));
            avoidZ += dz * inv * str * (2.2 + Math.min(3.0, vSpd * 0.14));
            if (vSpd > 2.5 && str > 0.35) {
              npc.activity = 'CAR_DODGE';
              desiredSpd = Math.max(desiredSpd, 2.75);
              npc.pauseTimer = 0;
              isStop = false;
              const vYaw = Math.atan2(-(a.x - npc.x), -(a.z - npc.z));
              npc.glanceYaw = clamp(wrapPi(vYaw - npc.yaw), -0.82, 0.82);
              npc.glanceTimer = 0.8;
            }
          }
        }
      }

      // Natural spacing between NPCs on the same floor
      for (let j = 0; j < npcs.length; j++) {
        const other = npcs[j];
        if (other === npc || other.floor !== npc.floor) continue;
        const dx = npc.x - other.x;
        const dz = npc.z - other.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.01 && d < 1.55) {
          const f = (1.55 - d) / 1.55;
          avoidX += (dx / d) * f * 1.15;
          avoidZ += (dz / d) * f * 1.15;
        }
      }

      if (Math.hypot(avoidX, avoidZ) > 0.18 && !isStop) {
        const baseFx = -Math.sin(desiredYaw) * desiredSpd + avoidX;
        const baseFz = -Math.cos(desiredYaw) * desiredSpd + avoidZ;
        if (Math.hypot(baseFx, baseFz) > 0.18) {
          desiredYaw = Math.atan2(-baseFx, -baseFz);
        }
      }
    }

    const yawErr = wrapPi(desiredYaw - npc.yaw);
    const cmdYawRate = clamp(yawErr * 2.6, -1.6, 1.6);
    const turnSlow = 1.0 - Math.min(0.55, Math.abs(yawErr) * 0.42);
    npc.cmdVx = lockPosition ? 0.0 : (desiredSpd * turnSlow);
    npc.cmdVy = 0.0;
    npc.cmdYawRate = cmdYawRate;

    // 3. Local Terrain / Platform Height & Slope
    const isFlatIndoor = customGroundY !== null;
    let slopePitch = 0.0;
    let slopeRoll = 0.0;
    if (isFlatIndoor) {
      npc.groundY = customGroundY;
    } else {
      npc.groundY = sampleGroundY(npc.x, npc.z);
      const gNorm = sampleGroundNormal(npc.x, npc.z);
      const fx = -Math.sin(npc.yaw);
      const fz = -Math.cos(npc.yaw);
      const rx = Math.cos(npc.yaw);
      const rz = -Math.sin(npc.yaw);
      slopePitch = clamp(-(fx * gNorm.x + fz * gNorm.z), -0.45, 0.45);
      slopeRoll = clamp(-(rx * gNorm.x + rz * gNorm.z), -0.38, 0.38);
    }

    // 4. Staggered 30Hz Full-Spec 1.04M-Param Neural Policy (100% synced with Colab G4 Pro!)
    npc.policyAccum += safeDt;
    const needPolicyStep = !npc.policyInitialized || npc.policyAccum >= (1.0 / 30.0);
    if (needPolicyStep) {
      npc.policyInitialized = true;
      npc.policyAccum = npc.policyAccum >= (1.0 / 30.0) ? (npc.policyAccum % (1.0 / 30.0)) : 0.0;
      if (dist3D < 115.0 || !policy.isCustom()) {
        const obs = buildObs96(npc, slopePitch, slopeRoll, isStop, isFlatIndoor);
        const rawAct = policy.forward(npc.id, obs, {
          phaseRad: npc.phaseRad,
          speedMs: npc.speedMs,
          yawRate: npc.yawRate,
          slopePitch,
          slopeRoll,
          breathT: elapsed,
          style: npc.style,
        });
        npc.lastAct.set(rawAct);
      } else {
        evalBiomechanicalGaitTarget(
          npc.lastAct,
          npc.phaseRad,
          npc.speedMs,
          npc.yawRate,
          slopePitch,
          slopeRoll,
          elapsed,
          npc.style,
        );
      }
      npc.prevAct.set(npc.lastAct);
    }
    const act = npc.lastAct;

    // 5. Advance Heading, Velocity & Gait Clock
    npc.yawRate += (cmdYawRate - npc.yawRate) * Math.min(1, safeDt * 7.5);
    npc.yaw = wrapPi(npc.yaw + npc.yawRate * safeDt);

    const pushDecay = Math.exp(-4.6 * safeDt);
    npc.pushVx *= pushDecay;
    npc.pushVz *= pushDecay;

    if (lockPosition) {
      npc.vx = 0;
      npc.vz = 0;
      npc.speedMs = 0;
    } else {
      const slopeSpeedMul = clamp(1.0 - Math.max(0, slopePitch) * 0.55, 0.52, 1.05);
      const targetVx = (-Math.sin(npc.yaw) * npc.cmdVx * slopeSpeedMul) + npc.pushVx;
      const targetVz = (-Math.cos(npc.yaw) * npc.cmdVx * slopeSpeedMul) + npc.pushVz;
      const velResp = Math.min(1, safeDt * 6.2);
      npc.vx += (targetVx - npc.vx) * velResp;
      npc.vz += (targetVz - npc.vz) * velResp;
      npc.x += npc.vx * safeDt;
      npc.z += npc.vz * safeDt;
      npc.speedMs = Math.hypot(npc.vx, npc.vz);
    }

    const freqMod = 1.0 + clamp(act[22] || 0, -0.35, 0.35) * 0.28;
    const naturalFreqHz = (0.95 + 0.62 * Math.min(3.5, npc.speedMs)) * freqMod;
    if (!lockPosition && (npc.speedMs > 0.08 || Math.abs(npc.yawRate) > 0.15)) {
      const turnStepBoost = Math.max(npc.speedMs / 1.15, Math.abs(npc.yawRate) * 0.65);
      npc.phaseRad = (npc.phaseRad + Math.PI * 2 * naturalFreqHz * Math.min(1.55, turnStepBoost) * safeDt) % (Math.PI * 2);
    }

    // 6. Torque-Limited 22-DOF PD Joint Actuator Dynamics (120Hz substeps)
    const subSteps = dist3D < 95.0 ? 2 : 1;
    const subDt = safeDt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      for (let j = 0; j < JOINT_DIM; j++) {
        const qTarget = JOINT_MID[j] + clamp(act[j], -1.0, 1.0) * JOINT_HALF[j];
        const acc = JOINT_KP[j] * (qTarget - npc.q[j]) - JOINT_KD[j] * npc.qd[j];
        const clampedAcc = clamp(acc, -180.0, 180.0);
        npc.qd[j] = clamp(npc.qd[j] + clampedAcc * subDt, -14.0, 14.0);
        const nextQ = npc.q[j] + npc.qd[j] * subDt;
        if (nextQ < JOINT_MIN[j]) {
          npc.q[j] = JOINT_MIN[j];
          if (npc.qd[j] < 0) npc.qd[j] = 0;
        } else if (nextQ > JOINT_MAX[j]) {
          npc.q[j] = JOINT_MAX[j];
          if (npc.qd[j] > 0) npc.qd[j] = 0;
        } else {
          npc.q[j] = nextQ;
        }
      }
    }

    // 7. Foot Contact Sensors & 3D Spatial Footsteps
    const pL = npc.phaseRad;
    const pR = (pL + Math.PI) % (Math.PI * 2);
    const moving = !lockPosition && (npc.speedMs > 0.12 || Math.abs(npc.yawRate) > 0.18);
    npc.lContact = moving ? (pL < 3.65 ? 1.0 : 0.0) : 1.0;
    npc.rContact = moving ? (pR < 3.65 ? 1.0 : 0.0) : 1.0;

    npc.lHeelF = npc.lContact > 0.5 ? clamp(1.0 - pL / 2.2, 0.0, 1.0) : 0.0;
    npc.lToeF = npc.lContact > 0.5 ? clamp((pL - 0.8) / 2.4, 0.0, 1.0) : 0.0;
    npc.rHeelF = npc.rContact > 0.5 ? clamp(1.0 - pR / 2.2, 0.0, 1.0) : 0.0;
    npc.rToeF = npc.rContact > 0.5 ? clamp((pR - 0.8) / 2.4, 0.0, 1.0) : 0.0;

    if (moving && dist3D < 16.0 && typeof callbacks.onFootstep === 'function') {
      if (npc.lContact > 0.5 && npc.prevLContact <= 0.5) {
        callbacks.onFootstep(npc, npc.x, npc.z, clamp(npc.speedMs / 2.2, 0.3, 1.25), dist3D);
      }
      if (npc.rContact > 0.5 && npc.prevRContact <= 0.5) {
        callbacks.onFootstep(npc, npc.x, npc.z, clamp(npc.speedMs / 2.2, 0.3, 1.25), dist3D);
      }
    }
    npc.prevLContact = npc.lContact;
    npc.prevRContact = npc.rContact;

    // 8. 6-DOF Pelvis Heave, Sway, Pitch & Roll + Physical Shock & 1,000 km/h Pod G-Force Lean!
    const walkFrac = clamp(npc.speedMs / 1.4, 0.0, 1.0);
    const sprintFrac = clamp((npc.speedMs - 2.0) / 1.4, 0.0, 1.0);
    const pelvisTrim = clamp(act[23] || 0, -1.0, 1.0) * 0.045;
    const bounceY = walkFrac * (-0.024 * Math.cos(2.0 * pL));
    const slopeDrop = Math.abs(slopePitch) * 0.045 + Math.abs(slopeRoll) * 0.035;
    const hitEnv = npc.vehicleHitTimer > 0 ? Math.sin(Math.min(1, npc.vehicleHitTimer / 1.55) * Math.PI) * npc.vehicleHitAmp : 0.0;
    const bumpEnv = npc.shoulderBumpTimer > 0 ? Math.sin(Math.min(1, npc.shoulderBumpTimer / 0.95) * Math.PI) * npc.shoulderBumpAmp : 0.0;
    const hitCrouch = hitEnv * 0.13 + bumpEnv * 0.035;

    const targetPelvisY = clamp(
      npc.dims.pelvisNominalH - 0.025 - slopeDrop + bounceY + pelvisTrim - hitCrouch,
      npc.dims.pelvisNominalH * 0.72,
      npc.dims.pelvisNominalH * 1.02,
    );
    const prevPelvisY = npc.pelvisLocalY;
    npc.pelvisLocalY += (targetPelvisY - npc.pelvisLocalY) * Math.min(1, safeDt * 12.0);
    npc.vy = (npc.pelvisLocalY - prevPelvisY) / safeDt;

    const pushFwd = npc.pushVx * (-Math.sin(npc.yaw)) + npc.pushVz * (-Math.cos(npc.yaw));
    const pushSide = npc.pushVx * Math.cos(npc.yaw) + npc.pushVz * (-Math.sin(npc.yaw));
    const podGLean = clamp(-inPodAccelMs2 / 140.0, -0.16, 0.16);
    const targetPitch = clamp(
      0.03 * walkFrac + 0.14 * sprintFrac + slopePitch * 0.20 + pushFwd * 0.11 + hitEnv * 0.18 + podGLean,
      -0.36, 0.44,
    );
    const targetRoll = clamp(
      walkFrac * (0.042 * Math.sin(pL)) - npc.yawRate * 0.07 * walkFrac - pushSide * 0.13 - npc.shoulderBumpSide * bumpEnv * 0.11,
      -0.32, 0.32,
    );
    const prevPitch = npc.pitch;
    const prevRoll = npc.roll;
    npc.pitch += (targetPitch - npc.pitch) * Math.min(1, safeDt * 9.5);
    npc.roll += (targetRoll - npc.roll) * Math.min(1, safeDt * 9.5);
    npc.pitchRate = (npc.pitch - prevPitch) / safeDt;
    npc.rollRate = (npc.roll - prevRoll) / safeDt;

    // 9. Expressive Biomechanical Reaction Overlays (Shoulder Bump / Vehicle Hit / Panic Escape Glance)
    npc.renderQ.set(npc.q);
    if (bumpEnv > 0.005) {
      const s = npc.shoulderBumpSide; // +1 right bumped, -1 left bumped
      npc.renderQ[2] = clamp(npc.renderQ[2] - s * 0.32 * bumpEnv, JOINT_MIN[2], JOINT_MAX[2]); // lumbar_yaw twist away
      npc.renderQ[1] = clamp(npc.renderQ[1] - s * 0.14 * bumpEnv, JOINT_MIN[1], JOINT_MAX[1]); // lumbar_roll flinch
      npc.renderQ[3] = clamp(npc.renderQ[3] + 0.09 * bumpEnv, JOINT_MIN[3], JOINT_MAX[3]);     // chest_pitch recoil
      const shIdx = s > 0 ? 20 : 18;
      const elIdx = s > 0 ? 21 : 19;
      npc.renderQ[shIdx] = clamp(npc.renderQ[shIdx] - 0.32 * bumpEnv, JOINT_MIN[shIdx], JOINT_MAX[shIdx]);
      npc.renderQ[elIdx] = clamp(npc.renderQ[elIdx] + 0.48 * bumpEnv, JOINT_MIN[elIdx], JOINT_MAX[elIdx]);
    }
    if (hitEnv > 0.005) {
      const s = npc.vehicleHitSide;
      npc.renderQ[0] = clamp(npc.renderQ[0] + 0.24 * hitEnv, JOINT_MIN[0], JOINT_MAX[0]); // brace forward
      npc.renderQ[2] = clamp(npc.renderQ[2] - s * 0.35 * hitEnv, JOINT_MIN[2], JOINT_MAX[2]);
      npc.renderQ[9] = clamp(npc.renderQ[9] + 0.36 * hitEnv, JOINT_MIN[9], JOINT_MAX[9]);   // deep knee cushion
      npc.renderQ[15] = clamp(npc.renderQ[15] + 0.36 * hitEnv, JOINT_MIN[15], JOINT_MAX[15]);
      // Protective arms fling forward/out for balance recovery!
      npc.renderQ[18] = clamp(npc.renderQ[18] + 0.58 * hitEnv, JOINT_MIN[18], JOINT_MAX[18]);
      npc.renderQ[20] = clamp(npc.renderQ[20] + 0.58 * hitEnv, JOINT_MIN[20], JOINT_MAX[20]);
      npc.renderQ[19] = clamp(npc.renderQ[19] + 0.35 * hitEnv, JOINT_MIN[19], JOINT_MAX[19]);
      npc.renderQ[21] = clamp(npc.renderQ[21] + 0.35 * hitEnv, JOINT_MIN[21], JOINT_MAX[21]);
    }
    if (npc.panicTimer > 0) {
      // Sprint lean & high urgent arm pump!
      npc.renderQ[0] = clamp(npc.renderQ[0] + 0.14 * sprintFrac, JOINT_MIN[0], JOINT_MAX[0]);
      npc.renderQ[19] = clamp(npc.renderQ[19] + 0.45 * sprintFrac, JOINT_MIN[19], JOINT_MAX[19]);
      npc.renderQ[21] = clamp(npc.renderQ[21] + 0.45 * sprintFrac, JOINT_MIN[21], JOINT_MAX[21]);
    }
    if (npc.glanceTimer > 0) {
      const gBlend = Math.min(1.0, npc.glanceTimer * 1.4);
      npc.renderQ[5] = clamp(npc.renderQ[5] * (1.0 - gBlend) + npc.glanceYaw * gBlend, JOINT_MIN[5], JOINT_MAX[5]);
    }

    // 10. 2-Bone Analytical Leg IK Grounding (Zero Foot Skating on Outdoor Slopes & Flat Floors!)
    if (dist3D < 115.0) {
      const L1 = npc.dims.thighLen;
      const L2 = npc.dims.shinLen;
      const footH = npc.dims.footH;
      const hipYWorld = npc.groundY + npc.pelvisLocalY - 0.02 * npc.dims.scale;
      const curFx = -Math.sin(npc.yaw);
      const curFz = -Math.cos(npc.yaw);
      const curRx = Math.cos(npc.yaw);
      const curRz = -Math.sin(npc.yaw);

      const groundLeg = (isRight, contact, qHipIdx, qKneeIdx, qAnklePIdx, qAnkleRIdx) => {
        const side = isRight ? 1.0 : -1.0;
        const hipPitch0 = npc.renderQ[qHipIdx];
        const kneePitch0 = npc.renderQ[qKneeIdx];
        const fkFwd = L1 * Math.sin(hipPitch0) + L2 * Math.sin(hipPitch0 - kneePitch0);
        const fkDown = L1 * Math.cos(hipPitch0) + L2 * Math.cos(hipPitch0 - kneePitch0);

        const footWx = npc.x + curFx * fkFwd + curRx * (side * npc.dims.hipHalfW);
        const footWz = npc.z + curFz * fkFwd + curRz * (side * npc.dims.hipHalfW);
        const footGroundY = isFlatIndoor ? npc.groundY : sampleGroundY(footWx, footWz);

        const desiredAnkleDown = hipYWorld - (footGroundY + footH);
        if (contact > 0.5 || desiredAnkleDown < fkDown) {
          const blend = contact > 0.5 ? 0.84 : 0.95;
          const tgtDown = fkDown + (desiredAnkleDown - fkDown) * blend;
          const [ikHip, ikKnee] = solveLeg2BonePitch(fkFwd, tgtDown, L1, L2);
          npc.renderQ[qHipIdx] = ikHip;
          npc.renderQ[qKneeIdx] = ikKnee;

          if (contact > 0.5) {
            let fSlopeP = 0.0;
            let fSlopeR = 0.0;
            if (!isFlatIndoor) {
              const fNorm = sampleGroundNormal(footWx, footWz);
              fSlopeP = clamp(-(curFx * fNorm.x + curFz * fNorm.z), -0.45, 0.45);
              fSlopeR = clamp(-(curRx * fNorm.x + curRz * fNorm.z), -0.35, 0.35);
            }
            const shinWorldPitch = ikHip - ikKnee;
            const flatAnkleP = clamp(fSlopeP - shinWorldPitch, -0.62, 0.58);
            npc.renderQ[qAnklePIdx] = npc.renderQ[qAnklePIdx] * 0.35 + flatAnkleP * 0.65;
            npc.renderQ[qAnkleRIdx] = clamp(fSlopeR * 0.78, -0.35, 0.35);
          }
        }
      };

      groundLeg(false, npc.lContact, 6, 9, 10, 11);
      groundLeg(true, npc.rContact, 12, 15, 16, 17);
    }

    // 11. Apply full 28-DOF pose to 3D humanoid rig!
    if (npc.rig.root && npc.rig.root.visible) {
      npc.rig.applyState(
        npc.x,
        npc.groundY,
        npc.z,
        npc.pelvisLocalY,
        npc.yaw,
        npc.pitch,
        npc.roll,
        npc.renderQ,
      );
    }
  }

  function update(dt, elapsed, worldCtx = null) {
    for (let i = 0; i < npcs.length; i++) {
      stepSingleNpc(npcs[i], dt, elapsed, worldCtx);
    }
  }

  function getNpcMapData() {
    return npcs.map((n) => ({
      id: n.id,
      nameJp: n.nameJp,
      shortJp: n.shortJp,
      x: n.x,
      y: n.groundY,
      z: n.z,
      yaw: n.yaw,
      floor: n.floor,
      activity: n.activity,
      inPod: isNpcInPodTransit(n.commutePhase),
      speedMs: n.speedMs,
      color: `#${n.accentHex.toString(16).padStart(6, '0')}`,
    }));
  }

  function getTelemetry() {
    return {
      count: npcs.length,
      policy: policy.getMeta(),
      npcs: npcs.map((n) => ({
        id: n.id,
        nameJp: n.nameJp,
        x: Math.round(n.x * 10) / 10,
        y: Math.round(n.groundY * 10) / 10,
        z: Math.round(n.z * 10) / 10,
        floor: n.floor,
        commutePhase: n.commutePhase,
        activity: n.activity,
        speedKmh: Math.round(n.speedMs * 3.6 * 10) / 10,
        lContact: n.lContact > 0.5,
        rContact: n.rContact > 0.5,
      })),
    };
  }

  return {
    npcs,
    policy,
    update,
    getNpcMapData,
    getTelemetry,
    loadWeightsFromJSON: (raw, persist = true) => policy.loadWeightsFromJSON(raw, persist),
    resetWeights: () => policy.resetToBuiltin(),
    getPolicyMeta: () => policy.getMeta(),
  };
}
