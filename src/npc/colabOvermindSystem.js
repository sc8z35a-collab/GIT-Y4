import * as THREE from 'three';
import { TERRENO_WORLD } from '../terreno/terrenoConfig.js';

/**
 * Google Colab Pro CPU (High-RAM 12.7-83GB / 8-16 Xeon vCPU) — 4th Cloud AI Compute Node!
 *
 * Connects directly from POCO F7 to a running Google Colab Pro CPU notebook
 * (`colab/COLAB_CPU_OVERMIND_500_AI_Node.ipynb`) over WebSocket (`wss://*.trycloudflare.com` or `ws://`):
 *   - Runs +500 EXTRA Cloud Civilization Citizens (`CLOUD-500`) + a massive Cloud World-Director
 *     Sparse MoE Brain (500M / 1.5B / 4.0B params!) + optional real Japanese LLM (`Qwen2.5-3B` / `Gemma-2-2B`)!
 *   - POCO F7 -> Colab CPU (`PKT_WORLD_SYNC = 31`, 64 bytes @ 8-10 Hz): player pose, storm, night, Null-Fire.
 *   - Colab CPU -> POCO F7:
 *       * Binary `PKT_COLAB_CITIZENS = 32` (8 + 500*16 = 8,008 bytes @ 10 Hz): live state of all +500 Cloud Citizens!
 *       * JSON `OVERMIND_EVENT`: live Japanese World-Director dispatches, caravans, tactics & LLM commentary!
 *   - POCO F7 renders up to 120 nearest Cloud Citizens in ONLY +4 InstancedMesh draw calls (< 0.55 ms/frame, ZERO AI CPU!).
 *   - Combined 4-Node Total: 300 (POCO) + 300 (Reno5 A) + 500 (Colab CPU) + 3 (Heroes) + 1 (g52j OMEGA 2.0B) + 4,500 (Wildlife) = 5,604 AI Entities!
 */

export const COLAB_CLOUD_COUNT = 1500;
const MAX_VIS_COLAB = 160;
const PKT_WORLD_SYNC = 31;
const PKT_COLAB_CITIZENS = 32;
const STORAGE_COLAB_URL_KEY = 'terreno_colab_cpu_ws_url_v1';

function wrapPi(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

export function normalizeColabWsUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('https://')) s = 'wss://' + s.slice(8);
  else if (s.startsWith('http://')) s = 'ws://' + s.slice(7);
  else if (!s.startsWith('wss://') && !s.startsWith('ws://')) s = 'wss://' + s;
  return s;
}

export function createColabOvermindSystem(scene, terreno, callbacks = {}) {
  function sampleH(x, z) {
    if (!terreno || typeof terreno.getHeightAt !== 'function') return 0.0;
    const h = terreno.getHeightAt(x, z);
    return Number.isFinite(h) ? h : 0.0;
  }

  // ---- 1. Lightweight +6 Draw-Call InstancedMesh Renderer (Citizens + Storm Umbrellas + Night Lanterns) ----
  const root = new THREE.Group();
  root.name = 'COLAB_CPU2_CIVILIZATION_1500';
  root.visible = false;
  scene.add(root);

  const matBody = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.25 });
  const matHead = new THREE.MeshStandardMaterial({ color: 0xf4cfb4, roughness: 0.65, metalness: 0.02 });
  const matLegs = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.12 });
  const matHalo = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  const matUmb = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.55, metalness: 0.1 });
  const matLant = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const meshBody = new THREE.InstancedMesh(new THREE.BoxGeometry(0.37, 0.58, 0.23), matBody, MAX_VIS_COLAB);
  const meshHead = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.23, 0.22), matHead, MAX_VIS_COLAB);
  const meshLegs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.68, 0.19), matLegs, MAX_VIS_COLAB);
  const meshHalo = new THREE.InstancedMesh(new THREE.BoxGeometry(0.25, 0.05, 0.25), matHalo, MAX_VIS_COLAB);
  const meshUmbrella = new THREE.InstancedMesh(new THREE.ConeGeometry(0.55, 0.22, 8), matUmb, MAX_VIS_COLAB);
  const meshLantern = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.18, 0.12), matLant, MAX_VIS_COLAB);

  for (const m of [meshBody, meshHead, meshLegs, meshHalo, meshUmbrella, meshLantern]) {
    m.frustumCulled = false;
    m.count = 0;
    root.add(m);
  }

  // ---- 2. Flat Zero-GC SoA State Arrays for ALL 1,500 Cloud Citizens ----
  const curX = new Float32Array(COLAB_CLOUD_COUNT);
  const curY = new Float32Array(COLAB_CLOUD_COUNT);
  const curZ = new Float32Array(COLAB_CLOUD_COUNT);
  const curYaw = new Float32Array(COLAB_CLOUD_COUNT);
  const curSpd = new Float32Array(COLAB_CLOUD_COUNT);
  const curPhase = new Float32Array(COLAB_CLOUD_COUNT);

  const prevX = new Float32Array(COLAB_CLOUD_COUNT);
  const prevY = new Float32Array(COLAB_CLOUD_COUNT);
  const prevZ = new Float32Array(COLAB_CLOUD_COUNT);
  const prevYaw = new Float32Array(COLAB_CLOUD_COUNT);
  const prevPhase = new Float32Array(COLAB_CLOUD_COUNT);

  const actId = new Uint8Array(COLAB_CLOUD_COUNT);
  const roleArr = new Uint8Array(COLAB_CLOUD_COUNT);
  const flagsArr = new Uint8Array(COLAB_CLOUD_COUNT); // bit0=umbrella, bit1=lantern, bit2=hero/leader
  const expArr = new Uint16Array(COLAB_CLOUD_COUNT);

  const visSlots = new Int16Array(MAX_VIS_COLAB);
  let visCount = 0;
  let activeCount = 0;
  let hasReceivedAnyPacket = false;

  const tmpColor = new THREE.Color();
  const ROLE_COLORS = [0x38bdf8, 0x34d399, 0xf59e0b, 0xc084fc]; // Adventurer, Farmer, Guardian, Leader/Hero
  const dummy = new THREE.Object3D();

  // ---- 3. WebSocket Cloud Client (Auto-reconnect safe, Binary + JSON) ----
  let ws = null;
  let connected = false;
  let connecting = false;
  let currentUrl = '';
  try {
    if (typeof localStorage !== 'undefined') currentUrl = localStorage.getItem(STORAGE_COLAB_URL_KEY) || '';
  } catch { /* ignore */ }

  let rttMs = 0;
  let lastSyncSentAt = 0;
  let lastPacketAt = 0;
  let syncAccum = 0;
  let packetsReceived = 0;
  let latestEvent = null;
  let civSnapshot = null;
  const recentEvents = [];

  let nodeInfo = {
    deviceName: 'Colab Pro CPU #2 (High-RAM 51GB)',
    cpuCores: 0,
    ramGb: 0,
    modelTier: 'OVERMIND-16B',
    totalParams: 0,
    llmActive: false,
    llmName: '',
    activeCitizens: 0,
    stepMs: 0,
    avx512: false,
  };

  const syncTxBuf = new ArrayBuffer(64);
  const syncTxDv = new DataView(syncTxBuf);

  function notify() {
    if (typeof callbacks.onStatusChange === 'function') callbacks.onStatusChange(getStatus());
  }

  function handleIncoming(data) {
    if (typeof data === 'string') {
      try {
        const msg = JSON.parse(data);
        if (msg.type === 'COLAB_INFO') {
          nodeInfo = { ...nodeInfo, ...msg };
          notify();
        } else if (msg.type === 'CIV_SNAPSHOT') {
          civSnapshot = msg;
        } else if (msg.type === 'OVERMIND_EVENT') {
          latestEvent = {
            titleJp: String(msg.titleJp || '🌍 クラウド世界監督'),
            textJp: String(msg.textJp || ''),
            tone: String(msg.tone || 'info'),
            at: Date.now(),
          };
          recentEvents.unshift(latestEvent);
          if (recentEvents.length > 12) recentEvents.length = 12;
          if (typeof callbacks.onOvermindEvent === 'function') callbacks.onOvermindEvent(latestEvent);
          notify();
        }
      } catch { /* ignore */ }
      return;
    }

    if (!(data instanceof ArrayBuffer) || data.byteLength < 8) return;
    const dv = new DataView(data);
    if (dv.getInt32(0, true) !== PKT_COLAB_CITIZENS) return;

    const count = Math.min(COLAB_CLOUD_COUNT, dv.getInt32(4, true));
    activeCount = count;
    const now = performance.now();
    if (lastSyncSentAt > 0) {
      const sample = Math.max(1, now - lastSyncSentAt);
      rttMs = rttMs > 0 ? (rttMs * 0.8 + sample * 0.2) : sample;
    }
    const stepDt = lastPacketAt > 0 ? Math.min(0.25, Math.max(0.02, (now - lastPacketAt) / 1000)) : 0.1;
    lastPacketAt = now;
    packetsReceived++;

    let off = 8;
    for (let i = 0; i < count && off + 16 <= data.byteLength; i++) {
      const nx = dv.getFloat32(off, true);
      const nz = dv.getFloat32(off + 4, true);
      const nyaw = (dv.getInt16(off + 8, true) / 32767.0) * Math.PI;
      const spd = dv.getUint8(off + 10) * 0.1;
      const aid = dv.getUint8(off + 11);
      const role = dv.getUint8(off + 12);
      const flg = dv.getUint8(off + 13);
      const eid = dv.getUint16(off + 14, true);
      off += 16;

      if (!hasReceivedAnyPacket || i >= activeCount) {
        prevX[i] = nx; prevZ[i] = nz; prevYaw[i] = nyaw;
        curY[i] = sampleH(nx, nz); prevY[i] = curY[i];
      } else {
        prevX[i] = curX[i]; prevY[i] = curY[i]; prevZ[i] = curZ[i];
        prevYaw[i] = curYaw[i]; prevPhase[i] = curPhase[i];
      }
      curX[i] = Math.max(TERRENO_WORLD.playMinX + 50, Math.min(TERRENO_WORLD.playMaxX - 50, nx));
      curZ[i] = Math.max(TERRENO_WORLD.playMinZ + 50, Math.min(TERRENO_WORLD.playMaxZ - 50, nz));
      curYaw[i] = nyaw;
      curSpd[i] = spd;
      curPhase[i] = (curPhase[i] + stepDt * (2.5 + spd * 1.3)) % (Math.PI * 2);
      actId[i] = aid;
      roleArr[i] = role;
      flagsArr[i] = flg;
      expArr[i] = eid;
    }
    hasReceivedAnyPacket = true;
    nodeInfo.activeCitizens = count;
    root.visible = connected && hasReceivedAnyPacket;
  }

  function connect(rawUrl) {
    const wsUrl = normalizeColabWsUrl(rawUrl);
    if (!wsUrl) throw new Error('Colab CPU #2 の wss:// URL を入力してください');
    disconnect();
    currentUrl = wsUrl;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_COLAB_URL_KEY, wsUrl);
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
          settled = true;
          connecting = false;
          try { sock.close(); } catch { /* ignore */ }
          notify();
          reject(new Error('Colab CPU #2 (人間文明) 接続タイムアウト'));
        }
      }, 10000);

      sock.onopen = () => {
        clearTimeout(timer);
        connected = true;
        connecting = false;
        notify();
        if (!settled) { settled = true; resolve(true); }
      };
      sock.onerror = () => {
        clearTimeout(timer);
        connected = false;
        connecting = false;
        notify();
        if (!settled) { settled = true; reject(new Error('Colab CPU #2 WebSocket接続失敗')); }
      };
      sock.onclose = () => {
        clearTimeout(timer);
        connected = false;
        connecting = false;
        root.visible = false;
        notify();
      };
      sock.onmessage = (ev) => handleIncoming(ev.data);
    });
  }

  function disconnect() {
    connected = false;
    connecting = false;
    hasReceivedAnyPacket = false;
    activeCount = 0;
    visCount = 0;
    root.visible = false;
    if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; }
    nodeInfo.activeCitizens = 0;
    notify();
  }

  function sendWorldSync(worldCtx) {
    if (!connected || !ws || ws.readyState !== 1) return;
    lastSyncSentAt = performance.now();
    const nf = worldCtx?.nullFire;
    const nfAct = Boolean(nf && nf.active);
    syncTxDv.setInt32(0, PKT_WORLD_SYNC, true);
    syncTxDv.setFloat32(4, Number(worldCtx?.playerX || 0), true);
    syncTxDv.setFloat32(8, Number(worldCtx?.playerY || 0), true);
    syncTxDv.setFloat32(12, Number(worldCtx?.playerZ || 0), true);
    syncTxDv.setFloat32(16, Number(worldCtx?.stormInt || 0), true);
    syncTxDv.setFloat32(20, Number(worldCtx?.nightFactor || 0), true);
    syncTxDv.setInt32(24, nfAct ? 1 : 0, true);
    syncTxDv.setFloat32(28, nfAct ? Number(nf.x || 0) : 0, true);
    syncTxDv.setFloat32(32, nfAct ? Number(nf.y || 0) : 0, true);
    syncTxDv.setFloat32(36, nfAct ? Number(nf.z || 0) : 0, true);
    syncTxDv.setFloat32(40, Number(worldCtx?.playerVehicle?.cx ?? worldCtx?.playerX ?? 0), true);
    syncTxDv.setFloat32(44, Number(worldCtx?.playerVehicle?.cz ?? worldCtx?.playerZ ?? 0), true);
    try { ws.send(syncTxBuf); } catch { /* ignore */ }
  }

  function renderWithAlpha(alpha, elapsed, px, pz, rebuildVisible) {
    if (!connected || !hasReceivedAnyPacket) {
      root.visible = false;
      return;
    }
    root.visible = true;
    const nTot = Math.min(COLAB_CLOUD_COUNT, activeCount || COLAB_CLOUD_COUNT);

    if (rebuildVisible) {
      let vc = 0;
      const maxD2 = 420 * 420;
      for (let i = 0; i < nTot && vc < MAX_VIS_COLAB; i++) {
        const dx = curX[i] - px;
        const dz = curZ[i] - pz;
        if (dx * dx + dz * dz <= maxD2) {
          curY[i] = sampleH(curX[i], curZ[i]);
          visSlots[vc++] = i;
        }
      }
      visCount = vc;
    }

    const writeYawMat = (mesh, slot, x, y, z, yaw) => {
      const arr = mesh.instanceMatrix.array;
      const o = slot * 16;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      arr[o + 0] = c; arr[o + 1] = 0; arr[o + 2] = -s; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = 1; arr[o + 6] = 0;  arr[o + 7] = 0;
      arr[o + 8] = s; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0;
      arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
    };

    const a = alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);
    let umbCount = 0;
    let lantCount = 0;
    for (let k = 0; k < visCount; k++) {
      const i = visSlots[k];
      const wx = prevX[i] + (curX[i] - prevX[i]) * a;
      const wy = prevY[i] + (curY[i] - prevY[i]) * a;
      const wz = prevZ[i] + (curZ[i] - prevZ[i]) * a;
      const wyaw = wrapPi(prevYaw[i] + wrapPi(curYaw[i] - prevYaw[i]) * a);
      const ph = prevPhase[i] + wrapPi(curPhase[i] - prevPhase[i]) * a;
      const bob = Math.abs(Math.sin(ph)) * 0.05 * Math.min(1, curSpd[i] * 0.35);

      writeYawMat(meshLegs, k, wx, wy + 0.34, wz, wyaw);
      writeYawMat(meshBody, k, wx, wy + 0.95 + bob, wz, wyaw);
      tmpColor.setHex(ROLE_COLORS[roleArr[i] & 3]);
      meshBody.setColorAt(k, tmpColor);
      writeYawMat(meshHead, k, wx, wy + 1.40 + bob, wz, wyaw);
      writeYawMat(meshHalo, k, wx, wy + 1.66 + bob + Math.sin(elapsed * 2.5 + i) * 0.03, wz, wyaw + elapsed * 1.2);

      const flg = flagsArr[i];
      if ((flg & 1) && umbCount < MAX_VIS_COLAB) {
        writeYawMat(meshUmbrella, umbCount++, wx, wy + 1.98 + bob, wz, wyaw);
      }
      if ((flg & 2) && lantCount < MAX_VIS_COLAB) {
        writeYawMat(meshLantern, lantCount++, wx + Math.cos(wyaw) * 0.35, wy + 1.05 + bob, wz - Math.sin(wyaw) * 0.35, wyaw);
      }
    }

    meshLegs.count = visCount;
    meshBody.count = visCount;
    meshHead.count = visCount;
    meshHalo.count = visCount;
    meshUmbrella.count = umbCount;
    meshLantern.count = lantCount;
    meshLegs.instanceMatrix.needsUpdate = true;
    meshBody.instanceMatrix.needsUpdate = true;
    if (meshBody.instanceColor) meshBody.instanceColor.needsUpdate = true;
    meshHead.instanceMatrix.needsUpdate = true;
    meshHalo.instanceMatrix.needsUpdate = true;
    meshUmbrella.instanceMatrix.needsUpdate = true;
    meshLantern.instanceMatrix.needsUpdate = true;
  }

  function update(dt, elapsed, worldCtx = null) {
    syncAccum += dt;
    if (connected && syncAccum >= 0.08) {
      syncAccum = 0;
      sendWorldSync(worldCtx);
    }
    if (!connected || !hasReceivedAnyPacket) return;
    const alpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 80.0) : 1.0;
    renderWithAlpha(alpha, elapsed, worldCtx?.playerX ?? 0, worldCtx?.playerZ ?? 0, true);
  }

  function renderInterpolated(alpha, elapsed, worldCtx = null) {
    if (!connected || !hasReceivedAnyPacket) return;
    const pktAlpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 80.0) : alpha;
    renderWithAlpha(pktAlpha, elapsed, worldCtx?.playerX ?? 0, worldCtx?.playerZ ?? 0, false);
  }

  const mapDotsScratch = new Float32Array(COLAB_CLOUD_COUNT * 2);
  function getMapDots() {
    if (!connected || !hasReceivedAnyPacket) return null;
    const nTot = Math.min(COLAB_CLOUD_COUNT, activeCount || 0);
    for (let i = 0; i < nTot; i++) {
      mapDotsScratch[i * 2] = curX[i];
      mapDotsScratch[i * 2 + 1] = curZ[i];
    }
    return mapDotsScratch.subarray(0, nTot * 2);
  }

  function getStatus() {
    return {
      connected,
      connecting,
      url: currentUrl,
      rttMs: Math.round(rttMs),
      activeCitizens: connected && hasReceivedAnyPacket ? (nodeInfo.activeCitizens || activeCount) : 0,
      visibleCount: visCount,
      packetsReceived,
      latestEvent,
      recentEvents: recentEvents.slice(0, 5),
      nodeInfo: { ...nodeInfo },
    };
  }

  function sendCitizenDirective(dir) {
    if (!connected || !ws || ws.readyState !== 1 || !dir) return false;
    try {
      ws.send(JSON.stringify({
        type: 'CITIZEN_DIRECTIVE',
        action: String(dir.action || 'FOLLOW_ME'),
        targetScope: String(dir.targetScope || 'PARTNER_AND_NEARBY'),
        targetX: Number(dir.targetX || 0),
        targetZ: Number(dir.targetZ || 0),
        rallyCitizens: Boolean(dir.rallyCitizens),
        squadSize: dir.targetScope === 'ALL_SMART' ? 24 : 8,
      }));
      return true;
    } catch {
      return false;
    }
  }

  return {
    root,
    connect,
    disconnect,
    update,
    renderInterpolated,
    sendCitizenDirective,
    getMapDots,
    getCivSnapshot: () => civSnapshot,
    getStatus,
    dispose: disconnect,
    _injectIncomingForTest: handleIncoming,
    _setConnectedMockForTest(info = {}) {
      connected = true;
      nodeInfo = { ...nodeInfo, ...info };
      notify();
    },
  };
}
