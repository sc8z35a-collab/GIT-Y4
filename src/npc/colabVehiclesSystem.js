import * as THREE from 'three';
import { TERRENO_WORLD } from '../terreno/terrenoConfig.js';

/**
 * Google Colab Pro High-RAM CPU #4 — Autonomous Vehicles, Armed Airships, Gunfire & Cloud Autopilot/Null-Fire Brain!
 *
 * ZERO local vehicle / airship / aerial-hunter / autopilot AI on POCO F7 (0.00 ms AI CPU!):
 *   - 128 Autonomous NPC Ground Mini-Vehicles + 48 Armed NPC Airships + 128 Live 3D Ballistic Tracers
 *     + 12.0B OmniDrive+AeroHunter Sparse Top-2 MoE (steering KEI/CAMPER/ARMOR/K-11/null force/null fire)
 *     run 100% on Colab Pro High-RAM CPU #4 in compiled C + OpenMP + AVX-512!
 *   - POCO F7 -> CPU #4 (`PKT_DRIVE_AERO_OBS = 51`, 160 bytes @ 20 Hz):
 *       player pose, active autopilot vehicle pose + goal, K-11 / null_force / null_fire poses & front terrain clearances.
 *   - CPU #4 -> POCO F7:
 *       * Binary `PKT_CLOUD_VEHICLES = 52` (16 + V*16 + A*24 + T*16 bytes @ 15-20 Hz):
 *           all nearby/world NPC ground vehicles, armed airships (with gun turret yaw/pitch), & live glowing tracers!
 *       * Binary `PKT_DRIVE_AERO_CMD = 53` (128 bytes @ 20 Hz):
 *           cloud steering/throttle/brake/climb/evade/aim commands for player autopilot + K-11 + null_force + null_fire!
 *       * JSON `VEH_INFO` / `VEH_EVENT`
 *   - POCO F7 renders everything in ONLY 7 GPU InstancedMesh draw calls (< 0.25 ms/frame)!
 */

const MAX_NPC_VEH = 128;
const MAX_NPC_AIRSHIPS = 48;
const MAX_TRACERS = 128;
const PKT_DRIVE_AERO_OBS = 51;
const PKT_CLOUD_VEHICLES = 52;
const PKT_DRIVE_AERO_CMD = 53;
const STORAGE_VEH_URL_KEY = 'terreno_colab_cpu4_veh_ws_url_v1';

function wrapPi(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

export function normalizeVehWsUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('https://')) s = 'wss://' + s.slice(8);
  else if (s.startsWith('http://')) s = 'ws://' + s.slice(7);
  else if (!s.startsWith('wss://') && !s.startsWith('ws://')) s = 'wss://' + s;
  return s;
}

export function createColabVehiclesSystem(scene, terreno, callbacks = {}) {
  function sampleH(x, z) {
    if (!terreno || typeof terreno.getHeightAt !== 'function') return 0.0;
    const h = terreno.getHeightAt(x, z);
    return Number.isFinite(h) ? h : 0.0;
  }

  // ---- 1. Lightweight 7-Draw-Call InstancedMesh Renderer (0.00 ms AI!) ----
  const root = new THREE.Group();
  root.name = 'COLAB_CPU4_VEHICLES_AERO';
  root.visible = false;
  scene.add(root);

  const matVehBody = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.55 });
  const matVehCabin = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.7 });
  const matHeadlight = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const matAirHull = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.52 });
  const matAirGondola = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.45 });
  const matTurret = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.8 });
  const matTracer = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const makeInst = (geo, mat, maxN) => {
    const m = new THREE.InstancedMesh(geo, mat, maxN);
    m.frustumCulled = false;
    m.count = 0;
    root.add(m);
    return m;
  };

  const meshVehBody = makeInst(new THREE.BoxGeometry(1.75, 0.85, 3.35), matVehBody, MAX_NPC_VEH);
  const meshVehCab = makeInst(new THREE.BoxGeometry(1.45, 0.62, 1.75), matVehCabin, MAX_NPC_VEH);
  const meshVehLight = makeInst(new THREE.BoxGeometry(1.35, 0.16, 0.12), matHeadlight, MAX_NPC_VEH);
  const meshAirHull = makeInst(new THREE.BoxGeometry(3.5, 2.6, 10.2), matAirHull, MAX_NPC_AIRSHIPS);
  const meshAirGond = makeInst(new THREE.BoxGeometry(1.65, 1.15, 4.6), matAirGondola, MAX_NPC_AIRSHIPS);
  const meshAirTurret = makeInst(new THREE.BoxGeometry(0.26, 0.26, 2.7), matTurret, MAX_NPC_AIRSHIPS);
  const meshTracer = makeInst(new THREE.BoxGeometry(0.18, 0.18, 2.9), matTracer, MAX_TRACERS);

  // ---- 2. Flat Zero-GC State Buffers ----
  const vCurX = new Float32Array(MAX_NPC_VEH), vCurY = new Float32Array(MAX_NPC_VEH), vCurZ = new Float32Array(MAX_NPC_VEH);
  const vPrevX = new Float32Array(MAX_NPC_VEH), vPrevY = new Float32Array(MAX_NPC_VEH), vPrevZ = new Float32Array(MAX_NPC_VEH);
  const vCurYaw = new Float32Array(MAX_NPC_VEH), vPrevYaw = new Float32Array(MAX_NPC_VEH);
  const vColor = new Uint8Array(MAX_NPC_VEH);
  let vehCount = 0;

  const aCurX = new Float32Array(MAX_NPC_AIRSHIPS), aCurY = new Float32Array(MAX_NPC_AIRSHIPS), aCurZ = new Float32Array(MAX_NPC_AIRSHIPS);
  const aPrevX = new Float32Array(MAX_NPC_AIRSHIPS), aPrevY = new Float32Array(MAX_NPC_AIRSHIPS), aPrevZ = new Float32Array(MAX_NPC_AIRSHIPS);
  const aCurYaw = new Float32Array(MAX_NPC_AIRSHIPS), aPrevYaw = new Float32Array(MAX_NPC_AIRSHIPS);
  const aTurYaw = new Float32Array(MAX_NPC_AIRSHIPS), aTurPitch = new Float32Array(MAX_NPC_AIRSHIPS);
  const aFaction = new Uint8Array(MAX_NPC_AIRSHIPS);
  let airCount = 0;

  const tX = new Float32Array(MAX_TRACERS), tY = new Float32Array(MAX_TRACERS), tZ = new Float32Array(MAX_TRACERS);
  const tYaw = new Float32Array(MAX_TRACERS), tPitch = new Float32Array(MAX_TRACERS);
  const tKind = new Uint8Array(MAX_TRACERS);
  let tracerCount = 0;

  // Cloud Autopilot & Aero-Hunter Directives (Zero-AI POCO F7 applies these directly!)
  const cloudCmd = {
    receivedAt: 0,
    driveSteer: 0,
    driveThrottle: 0,
    driveBrake: 0,
    driveJetClimb: 0,
    k11Ax: 0, k11Ay: 0, k11Az: 0, k11YawRate: 0, k11Evade: 0,
    nfCraftAx: 0, nfCraftAy: 0, nfCraftAz: 0, nfCraftEvade: 0,
    nullFireAx: 0, nullFireAy: 0, nullFireAz: 0, nullFireFire: 0,
    inferMs: 0,
  };

  const VEH_PALETTE = [0x38bdf8, 0xf59e0b, 0x34d399, 0xe11d48, 0xa855f7, 0xf97316, 0x14b8a6, 0xeab308];
  const FACTION_PALETTE = [0x38bdf8, 0x34d399, 0xfbbf24, 0xa78bfa, 0x2dd4bf, 0xf87171];
  const TRACER_PALETTE = [0xfef08a, 0x38bdf8, 0xf97316, 0xf43f5e];
  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();

  // ---- 3. WebSocket Cloud Client ----
  let ws = null;
  let connected = false;
  let connecting = false;
  let hasReceivedAnyPacket = false;
  let currentUrl = '';
  try {
    if (typeof localStorage !== 'undefined') currentUrl = localStorage.getItem(STORAGE_VEH_URL_KEY) || '';
  } catch { /* ignore */ }

  let rttMs = 0;
  let lastSyncSentAt = 0;
  let lastPacketAt = 0;
  let syncAccum = 0;
  let packetsReceived = 0;

  let nodeInfo = {
    deviceName: 'Colab Pro CPU #4 (High-RAM 51GB)',
    cpuCores: 0,
    ramGb: 0,
    modelTier: 'AERO-DRIVE-12B',
    totalParams: 0,
    activeVehicles: 0,
    activeAirships: 0,
    activeTracers: 0,
    totalShotsFired: 0,
    stepMs: 0,
    avx512: false,
  };

  const obsTxBuf = new ArrayBuffer(160);
  const obsTxDv = new DataView(obsTxBuf);

  function notify() {
    if (typeof callbacks.onStatusChange === 'function') callbacks.onStatusChange(getStatus());
  }

  function handleIncoming(data) {
    if (typeof data === 'string') {
      try {
        const msg = JSON.parse(data);
        if (msg.type === 'VEH_INFO') {
          nodeInfo = { ...nodeInfo, ...msg };
          notify();
        } else if (msg.type === 'VEH_EVENT') {
          if (typeof callbacks.onVehicleEvent === 'function') callbacks.onVehicleEvent(msg);
        }
      } catch { /* ignore */ }
      return;
    }

    if (!(data instanceof ArrayBuffer) || data.byteLength < 16) return;
    const dv = new DataView(data);
    const pktType = dv.getInt32(0, true);
    const now = performance.now();

    if (pktType === PKT_CLOUD_VEHICLES) {
      const vc = Math.min(MAX_NPC_VEH, dv.getInt32(4, true));
      const ac = Math.min(MAX_NPC_AIRSHIPS, dv.getInt32(8, true));
      const tc = Math.min(MAX_TRACERS, dv.getInt32(12, true));
      if (lastSyncSentAt > 0) {
        const s = Math.max(1, now - lastSyncSentAt);
        rttMs = rttMs > 0 ? (rttMs * 0.8 + s * 0.2) : s;
      }
      lastPacketAt = now;
      packetsReceived++;

      let off = 16;
      for (let i = 0; i < vc && off + 16 <= data.byteLength; i++) {
        const nx = dv.getFloat32(off, true);
        const nz = dv.getFloat32(off + 4, true);
        const nyaw = (dv.getInt16(off + 8, true) / 32767.0) * Math.PI;
        const colIdx = dv.getUint8(off + 10);
        off += 16;
        const cx = Math.max(TERRENO_WORLD.playMinX + 50, Math.min(TERRENO_WORLD.playMaxX - 50, nx));
        const cz = Math.max(TERRENO_WORLD.playMinZ + 50, Math.min(TERRENO_WORLD.playMaxZ - 50, nz));
        const cy = sampleH(cx, cz);
        if (!hasReceivedAnyPacket || i >= vehCount) {
          vPrevX[i] = cx; vPrevY[i] = cy; vPrevZ[i] = cz; vPrevYaw[i] = nyaw;
        } else {
          vPrevX[i] = vCurX[i]; vPrevY[i] = vCurY[i]; vPrevZ[i] = vCurZ[i]; vPrevYaw[i] = vCurYaw[i];
        }
        vCurX[i] = cx; vCurY[i] = cy; vCurZ[i] = cz; vCurYaw[i] = nyaw; vColor[i] = colIdx;
      }
      vehCount = vc;

      for (let i = 0; i < ac && off + 24 <= data.byteLength; i++) {
        const nx = dv.getFloat32(off, true);
        const ny = dv.getFloat32(off + 4, true);
        const nz = dv.getFloat32(off + 8, true);
        const nyaw = (dv.getInt16(off + 12, true) / 32767.0) * Math.PI;
        const tyaw = (dv.getInt16(off + 14, true) / 32767.0) * Math.PI;
        const tpit = (dv.getInt16(off + 16, true) / 32767.0) * (Math.PI * 0.5);
        const fac = dv.getUint8(off + 18);
        off += 24;
        const cx = Math.max(TERRENO_WORLD.playMinX + 50, Math.min(TERRENO_WORLD.playMaxX - 50, nx));
        const cz = Math.max(TERRENO_WORLD.playMinZ + 50, Math.min(TERRENO_WORLD.playMaxZ - 50, nz));
        const cy = Math.max(sampleH(cx, cz) + 28.0, ny);
        if (!hasReceivedAnyPacket || i >= airCount) {
          aPrevX[i] = cx; aPrevY[i] = cy; aPrevZ[i] = cz; aPrevYaw[i] = nyaw;
        } else {
          aPrevX[i] = aCurX[i]; aPrevY[i] = aCurY[i]; aPrevZ[i] = aCurZ[i]; aPrevYaw[i] = aCurYaw[i];
        }
        aCurX[i] = cx; aCurY[i] = cy; aCurZ[i] = cz; aCurYaw[i] = nyaw;
        aTurYaw[i] = tyaw; aTurPitch[i] = tpit; aFaction[i] = fac;
      }
      airCount = ac;

      for (let i = 0; i < tc && off + 16 <= data.byteLength; i++) {
        tX[i] = dv.getFloat32(off, true);
        tY[i] = dv.getFloat32(off + 4, true);
        tZ[i] = dv.getFloat32(off + 8, true);
        tYaw[i] = (dv.getInt16(off + 12, true) / 32767.0) * Math.PI;
        tPitch[i] = ((dv.getInt8(off + 14)) / 127.0) * (Math.PI * 0.5);
        tKind[i] = dv.getUint8(off + 15);
        off += 16;
      }
      tracerCount = tc;
      nodeInfo.activeVehicles = vc;
      nodeInfo.activeAirships = ac;
      nodeInfo.activeTracers = tc;
      hasReceivedAnyPacket = true;
      root.visible = connected && hasReceivedAnyPacket;
    } else if (pktType === PKT_DRIVE_AERO_CMD && data.byteLength >= 80) {
      cloudCmd.receivedAt = now;
      cloudCmd.driveSteer = dv.getFloat32(8, true);
      cloudCmd.driveThrottle = dv.getFloat32(12, true);
      cloudCmd.driveBrake = dv.getFloat32(16, true);
      cloudCmd.driveJetClimb = dv.getFloat32(20, true);
      cloudCmd.k11Ax = dv.getFloat32(24, true);
      cloudCmd.k11Ay = dv.getFloat32(28, true);
      cloudCmd.k11Az = dv.getFloat32(32, true);
      cloudCmd.k11YawRate = dv.getFloat32(36, true);
      cloudCmd.k11Evade = dv.getFloat32(40, true);
      cloudCmd.nfCraftAx = dv.getFloat32(44, true);
      cloudCmd.nfCraftAy = dv.getFloat32(48, true);
      cloudCmd.nfCraftAz = dv.getFloat32(52, true);
      cloudCmd.nfCraftEvade = dv.getFloat32(56, true);
      cloudCmd.nullFireAx = dv.getFloat32(60, true);
      cloudCmd.nullFireAy = dv.getFloat32(64, true);
      cloudCmd.nullFireAz = dv.getFloat32(68, true);
      cloudCmd.nullFireFire = dv.getFloat32(72, true);
      cloudCmd.inferMs = dv.getFloat32(76, true);
    }
  }

  function connect(rawUrl) {
    const wsUrl = normalizeVehWsUrl(rawUrl);
    if (!wsUrl) throw new Error('Colab CPU #4 (乗り物・飛行船AI) の wss:// URL を入力してください');
    disconnect();
    currentUrl = wsUrl;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_VEH_URL_KEY, wsUrl);
    } catch { /* ignore */ }

    connecting = true;
    notify();
    return new Promise((resolve, reject) => {
      let settled = false;
      const sock = new WebSocket(wsUrl);
      sock.binaryType = 'arraybuffer';
      ws = sock;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true; connecting = false;
          try { sock.close(); } catch { /* ignore */ }
          notify();
          reject(new Error('Colab CPU #4 (乗り物・飛行船AI) 接続タイムアウト'));
        }
      }, 10000);
      sock.onopen = () => {
        clearTimeout(timer); connected = true; connecting = false; notify();
        if (!settled) { settled = true; resolve(true); }
      };
      sock.onerror = () => {
        clearTimeout(timer); connected = false; connecting = false; notify();
        if (!settled) { settled = true; reject(new Error('Colab CPU #4 WebSocket接続失敗')); }
      };
      sock.onclose = () => {
        clearTimeout(timer); connected = false; connecting = false; root.visible = false; notify();
      };
      sock.onmessage = (ev) => handleIncoming(ev.data);
    });
  }

  function disconnect() {
    connected = false; connecting = false; hasReceivedAnyPacket = false;
    vehCount = 0; airCount = 0; tracerCount = 0; root.visible = false;
    if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; }
    notify();
  }

  function sendDriveAeroObs(worldCtx) {
    if (!connected || !ws || ws.readyState !== 1) return;
    lastSyncSentAt = performance.now();
    const nf = worldCtx?.nullFire;
    const nfAct = Boolean(nf && nf.active);
    const pv = worldCtx?.playerVehicle || null;
    const autoGoal = worldCtx?.autopilotGoal || null;
    obsTxDv.setInt32(0, PKT_DRIVE_AERO_OBS, true);
    obsTxDv.setFloat32(4, Number(worldCtx?.playerX || 0), true);
    obsTxDv.setFloat32(8, Number(worldCtx?.playerY || 0), true);
    obsTxDv.setFloat32(12, Number(worldCtx?.playerZ || 0), true);
    obsTxDv.setFloat32(16, Number(worldCtx?.stormInt || 0), true);
    obsTxDv.setFloat32(20, Number(worldCtx?.nightFactor || 0), true);
    obsTxDv.setInt32(24, nfAct ? 1 : 0, true);
    obsTxDv.setFloat32(28, nfAct ? Number(nf.x || 0) : 0, true);
    obsTxDv.setFloat32(32, nfAct ? Number(nf.y || 0) : 0, true);
    obsTxDv.setFloat32(36, nfAct ? Number(nf.z || 0) : 0, true);
    obsTxDv.setFloat32(40, nfAct ? Number(nf.vx || 0) : 0, true);
    obsTxDv.setFloat32(44, nfAct ? Number(nf.vz || 0) : 0, true);
    obsTxDv.setFloat32(48, Number(pv?.cx || 0), true);
    obsTxDv.setFloat32(52, Number(pv?.y || 0), true);
    obsTxDv.setFloat32(56, Number(pv?.cz || 0), true);
    obsTxDv.setFloat32(60, Number(pv?.yaw || 0), true);
    obsTxDv.setFloat32(64, Number(pv?.speedMs || 0), true);
    obsTxDv.setInt32(68, autoGoal ? 1 : 0, true);
    obsTxDv.setFloat32(72, autoGoal ? Number(autoGoal.x || 0) : 0, true);
    obsTxDv.setFloat32(76, autoGoal ? Number(autoGoal.z || 0) : 0, true);
    obsTxDv.setFloat32(80, Number(worldCtx?.k11Pose?.cx || 0), true);
    obsTxDv.setFloat32(84, Number(worldCtx?.k11Pose?.y || 0), true);
    obsTxDv.setFloat32(88, Number(worldCtx?.k11Pose?.cz || 0), true);
    obsTxDv.setFloat32(92, Number(worldCtx?.k11Pose?.yaw || 0), true);
    obsTxDv.setFloat32(96, Number(worldCtx?.nullForcePose?.x || 0), true);
    obsTxDv.setFloat32(100, Number(worldCtx?.nullForcePose?.y || 0), true);
    obsTxDv.setFloat32(104, Number(worldCtx?.nullForcePose?.z || 0), true);
    obsTxDv.setFloat32(108, Number(worldCtx?.frontClearance ?? 1.0), true);
    try { ws.send(obsTxBuf); } catch { /* ignore */ }
  }

  function renderWithAlpha(alpha) {
    if (!connected || !hasReceivedAnyPacket) {
      root.visible = false;
      return;
    }
    root.visible = true;
    const a = alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);

    const writeMatYX = (mesh, slot, x, y, z, yaw, pitch = 0) => {
      const arr = mesh.instanceMatrix.array;
      const o = slot * 16;
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      if (pitch === 0) {
        arr[o + 0] = cy; arr[o + 1] = 0; arr[o + 2] = -sy; arr[o + 3] = 0;
        arr[o + 4] = 0;  arr[o + 5] = 1; arr[o + 6] = 0;   arr[o + 7] = 0;
        arr[o + 8] = sy; arr[o + 9] = 0; arr[o + 10] = cy; arr[o + 11] = 0;
      } else {
        const cx = Math.cos(pitch), sx = Math.sin(pitch);
        arr[o + 0] = cy;      arr[o + 1] = 0;   arr[o + 2] = -sy;     arr[o + 3] = 0;
        arr[o + 4] = sy * sx; arr[o + 5] = cx;  arr[o + 6] = cy * sx; arr[o + 7] = 0;
        arr[o + 8] = sy * cx; arr[o + 9] = -sx; arr[o + 10] = cy * cx; arr[o + 11] = 0;
      }
      arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
    };

    // 1. Ground NPC Vehicles
    for (let i = 0; i < vehCount; i++) {
      const wx = vPrevX[i] + (vCurX[i] - vPrevX[i]) * a;
      const wy = vPrevY[i] + (vCurY[i] - vPrevY[i]) * a;
      const wz = vPrevZ[i] + (vCurZ[i] - vPrevZ[i]) * a;
      const wyaw = wrapPi(vPrevYaw[i] + wrapPi(vCurYaw[i] - vPrevYaw[i]) * a);
      const fx = -Math.sin(wyaw), fz = -Math.cos(wyaw);

      writeMatYX(meshVehBody, i, wx, wy + 0.56, wz, wyaw);
      tmpCol.setHex(VEH_PALETTE[vColor[i] % VEH_PALETTE.length]);
      meshVehBody.setColorAt(i, tmpCol);
      writeMatYX(meshVehCab, i, wx - fx * 0.22, wy + 1.24, wz - fz * 0.22, wyaw);
      writeMatYX(meshVehLight, i, wx + fx * 1.72, wy + 0.62, wz + fz * 1.72, wyaw);
    }
    meshVehBody.count = vehCount; meshVehBody.instanceMatrix.needsUpdate = true;
    if (meshVehBody.instanceColor) meshVehBody.instanceColor.needsUpdate = true;
    meshVehCab.count = vehCount; meshVehCab.instanceMatrix.needsUpdate = true;
    meshVehLight.count = vehCount; meshVehLight.instanceMatrix.needsUpdate = true;

    // 2. Armed NPC Airships (Hull + Gondola + Aiming Gun Turret!)
    for (let i = 0; i < airCount; i++) {
      const wx = aPrevX[i] + (aCurX[i] - aPrevX[i]) * a;
      const wy = aPrevY[i] + (aCurY[i] - aPrevY[i]) * a;
      const wz = aPrevZ[i] + (aCurZ[i] - aPrevZ[i]) * a;
      const wyaw = wrapPi(aPrevYaw[i] + wrapPi(aCurYaw[i] - aPrevYaw[i]) * a);

      writeMatYX(meshAirHull, i, wx, wy + 1.9, wz, wyaw);
      tmpCol.setHex(FACTION_PALETTE[aFaction[i] % FACTION_PALETTE.length]);
      meshAirHull.setColorAt(i, tmpCol);
      writeMatYX(meshAirGond, i, wx, wy - 0.15, wz, wyaw);
      writeMatYX(meshAirTurret, i, wx, wy - 0.95, wz, aTurYaw[i], aTurPitch[i]);
    }
    meshAirHull.count = airCount; meshAirHull.instanceMatrix.needsUpdate = true;
    if (meshAirHull.instanceColor) meshAirHull.instanceColor.needsUpdate = true;
    meshAirGond.count = airCount; meshAirGond.instanceMatrix.needsUpdate = true;
    meshAirTurret.count = airCount; meshAirTurret.instanceMatrix.needsUpdate = true;

    // 3. Live 3D Ballistic Gunfire Tracers!
    for (let i = 0; i < tracerCount; i++) {
      writeMatYX(meshTracer, i, tX[i], tY[i], tZ[i], tYaw[i], tPitch[i]);
      tmpCol.setHex(TRACER_PALETTE[tKind[i] % TRACER_PALETTE.length]);
      meshTracer.setColorAt(i, tmpCol);
    }
    meshTracer.count = tracerCount; meshTracer.instanceMatrix.needsUpdate = true;
    if (meshTracer.instanceColor) meshTracer.instanceColor.needsUpdate = true;
  }

  function update(dt, elapsed, worldCtx = null) {
    syncAccum += dt;
    if (connected && syncAccum >= 0.05) {
      syncAccum = 0;
      sendDriveAeroObs(worldCtx);
    }
    if (!connected || !hasReceivedAnyPacket) return;
    const alpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 60.0) : 1.0;
    renderWithAlpha(alpha);
  }

  function renderInterpolated(alpha) {
    if (!connected || !hasReceivedAnyPacket) return;
    const pktAlpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 60.0) : alpha;
    renderWithAlpha(pktAlpha);
  }

  const mapDotsScratch = new Float32Array((MAX_NPC_VEH + MAX_NPC_AIRSHIPS) * 2);
  function getMapDots() {
    if (!connected || !hasReceivedAnyPacket) return null;
    const tot = vehCount + airCount;
    for (let i = 0; i < vehCount; i++) {
      mapDotsScratch[i * 2] = vCurX[i];
      mapDotsScratch[i * 2 + 1] = vCurZ[i];
    }
    for (let i = 0; i < airCount; i++) {
      mapDotsScratch[(vehCount + i) * 2] = aCurX[i];
      mapDotsScratch[(vehCount + i) * 2 + 1] = aCurZ[i];
    }
    return mapDotsScratch.subarray(0, tot * 2);
  }

  function getAeroDirective(entityKey) {
    if (!connected || (performance.now() - cloudCmd.receivedAt) > 1500) return null;
    if (entityKey === 'null_fire') {
      return {
        ax: cloudCmd.nullFireAx, ay: cloudCmd.nullFireAy, az: cloudCmd.nullFireAz,
        yawRate: 0, evadeUrgency: 0.4, fireOrBrake: cloudCmd.nullFireFire, isNeural: true,
      };
    }
    if (entityKey === 'null_force') {
      return {
        ax: cloudCmd.nfCraftAx, ay: cloudCmd.nfCraftAy, az: cloudCmd.nfCraftAz,
        yawRate: 0, evadeUrgency: cloudCmd.nfCraftEvade, fireOrBrake: 0, isNeural: true,
      };
    }
    return {
      ax: cloudCmd.k11Ax, ay: cloudCmd.k11Ay, az: cloudCmd.k11Az,
      yawRate: cloudCmd.k11YawRate, evadeUrgency: cloudCmd.k11Evade, fireOrBrake: 0, isNeural: true,
    };
  }

  function getDriveDirective() {
    if (!connected || (performance.now() - cloudCmd.receivedAt) > 1500) return null;
    return {
      steer: cloudCmd.driveSteer,
      throttle: cloudCmd.driveThrottle,
      brake: cloudCmd.driveBrake,
      jetClimb: cloudCmd.driveJetClimb,
    };
  }

  function getStatus() {
    return {
      connected,
      connecting,
      url: currentUrl,
      rttMs: Math.round(rttMs),
      activeVehicles: connected && hasReceivedAnyPacket ? vehCount : 0,
      activeAirships: connected && hasReceivedAnyPacket ? airCount : 0,
      activeTracers: connected && hasReceivedAnyPacket ? tracerCount : 0,
      packetsReceived,
      nodeInfo: { ...nodeInfo },
    };
  }

  return {
    root,
    connect,
    disconnect,
    update,
    renderInterpolated,
    getMapDots,
    getAeroDirective,
    getDriveDirective,
    getStatus,
    dispose: disconnect,
    _injectIncomingForTest: handleIncoming,
  };
}
