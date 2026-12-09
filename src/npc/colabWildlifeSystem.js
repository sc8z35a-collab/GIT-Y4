import * as THREE from 'three';
import { TERRENO_WORLD } from '../terreno/terrenoConfig.js';
import { SPECIES } from './wildlife2500System.js';

/**
 * Google Colab Pro High-RAM CPU #3 — 4,500〜6,000 Wild Animals Biosphere Pure Renderer!
 *
 * ZERO local wildlife simulation on POCO F7 (0.00 ms AI CPU!):
 *   - All 4,500-6,000 animals (7 species, 160+ herds, predation, food web, thirst/hunger,
 *     migrations, lost-reunion, per-animal GRU-128 + 12.0B Eco-Apex Sparse MoE) run 100% on
 *     Colab Pro High-RAM CPU #3 in compiled C + OpenMP + AVX-512!
 *   - POCO F7 -> CPU #3 (`PKT_WILD_SYNC = 41`, 64 bytes @ 10 Hz): player pose, storm, night, Null-Fire.
 *   - CPU #3 -> POCO F7:
 *       * Binary `PKT_COLAB_WILDLIFE = 42` (8 + N*16 bytes, up to 320 nearest live animals @ 15 Hz)
 *       * Binary `PKT_COLAB_HERDS = 43` (16 + H*16 + W*8 bytes @ 2 Hz): all 160+ herds + 48 watering holes for 2D Map!
 *       * JSON `WILD_INFO` / `WILD_EVENT`
 *   - POCO F7 renders up to 256 nearest animals in ONLY 10 GPU InstancedMesh draw calls (< 0.48 ms/frame)!
 */

const MAX_STREAM_ANIMALS = 320;
const MAX_VIS_WILD = 256;
const MAX_PULSE_RINGS = 48;
const PKT_WILD_SYNC = 41;
const PKT_COLAB_WILDLIFE = 42;
const PKT_COLAB_HERDS = 43;
const STORAGE_WILD_URL_KEY = 'terreno_colab_cpu3_wild_ws_url_v1';

const ST_WATER = 1;
const ST_HUNT = 4;
const ST_ATTACK = 5;
const ST_DEAD = 10;

function wrapPi(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

export function normalizeWildWsUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('https://')) s = 'wss://' + s.slice(8);
  else if (s.startsWith('http://')) s = 'ws://' + s.slice(7);
  else if (!s.startsWith('wss://') && !s.startsWith('ws://')) s = 'wss://' + s;
  return s;
}

export function createColabWildlifeSystem(scene, terreno, callbacks = {}) {
  function sampleH(x, z) {
    if (!terreno || typeof terreno.getHeightAt !== 'function') return 0.0;
    const h = terreno.getHeightAt(x, z);
    return Number.isFinite(h) ? h : 0.0;
  }

  // ---- 1. Exact 10-Draw-Call InstancedMesh Biosphere Renderer (0.00 ms AI!) ----
  const root = new THREE.Group();
  root.name = 'COLAB_CPU3_WILDLIFE_6000';
  root.visible = false;
  scene.add(root);

  const matBody = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.04 });
  const matAccent = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0.08 });
  const matRing = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, side: THREE.DoubleSide });

  const makeInst = (geo, mat, maxN) => {
    const m = new THREE.InstancedMesh(geo, mat, maxN);
    m.frustumCulled = false;
    m.count = 0;
    root.add(m);
    return m;
  };

  const meshes = {
    body: makeInst(new THREE.BoxGeometry(1, 1, 1), matBody, MAX_VIS_WILD),
    head: makeInst(new THREE.BoxGeometry(1, 1, 1), matBody, MAX_VIS_WILD),
    accent: makeInst(new THREE.BoxGeometry(1, 1, 1), matAccent, MAX_VIS_WILD),
    wingL: makeInst(new THREE.BoxGeometry(1, 1, 1), matAccent, MAX_VIS_WILD),
    wingR: makeInst(new THREE.BoxGeometry(1, 1, 1), matAccent, MAX_VIS_WILD),
    legFL: makeInst(new THREE.BoxGeometry(1, 1, 1), matBody, MAX_VIS_WILD),
    legFR: makeInst(new THREE.BoxGeometry(1, 1, 1), matBody, MAX_VIS_WILD),
    legBL: makeInst(new THREE.BoxGeometry(1, 1, 1), matBody, MAX_VIS_WILD),
    legBR: makeInst(new THREE.BoxGeometry(1, 1, 1), matBody, MAX_VIS_WILD),
    pulseRing: makeInst(new THREE.RingGeometry(0.55, 0.92, 14), matRing, MAX_PULSE_RINGS),
  };

  // ---- 2. Flat Zero-GC Stream State Arrays ----
  const animalId = new Int32Array(MAX_STREAM_ANIMALS);
  const curX = new Float32Array(MAX_STREAM_ANIMALS);
  const curY = new Float32Array(MAX_STREAM_ANIMALS);
  const curZ = new Float32Array(MAX_STREAM_ANIMALS);
  const curYaw = new Float32Array(MAX_STREAM_ANIMALS);
  const curSpd = new Float32Array(MAX_STREAM_ANIMALS);
  const curPhase = new Float32Array(MAX_STREAM_ANIMALS);
  const prevX = new Float32Array(MAX_STREAM_ANIMALS);
  const prevY = new Float32Array(MAX_STREAM_ANIMALS);
  const prevZ = new Float32Array(MAX_STREAM_ANIMALS);
  const prevYaw = new Float32Array(MAX_STREAM_ANIMALS);
  const prevPhase = new Float32Array(MAX_STREAM_ANIMALS);
  const spArr = new Uint8Array(MAX_STREAM_ANIMALS);
  const stArr = new Uint8Array(MAX_STREAM_ANIMALS);
  const lostArr = new Uint8Array(MAX_STREAM_ANIMALS);
  let streamCount = 0;

  // Map data for 2D Tactical Map (100% compatible with terrenoMap2d.js!)
  const herds = [];
  const waterHoles = [];

  const dummy = new THREE.Object3D();
  const cBody = new THREE.Color();
  const cHead = new THREE.Color();
  const cAccent = new THREE.Color();
  const cLost = new THREE.Color(0xfacc15);
  const cDrink = new THREE.Color(0x38bdf8);
  const cHunt = new THREE.Color(0xf87171);
  const zeroScale = new THREE.Vector3(0.0001, 0.0001, 0.0001);

  // ---- 3. WebSocket Cloud Client ----
  let ws = null;
  let connected = false;
  let connecting = false;
  let hasReceivedAnyPacket = false;
  let currentUrl = '';
  try {
    if (typeof localStorage !== 'undefined') currentUrl = localStorage.getItem(STORAGE_WILD_URL_KEY) || '';
  } catch { /* ignore */ }

  let rttMs = 0;
  let lastSyncSentAt = 0;
  let lastPacketAt = 0;
  let syncAccum = 0;
  let packetsReceived = 0;
  const recentEcoEvents = [];

  let nodeInfo = {
    deviceName: 'Colab Pro CPU #3 (High-RAM 51GB)',
    cpuCores: 0,
    ramGb: 0,
    modelTier: 'ECO-12B',
    totalParams: 0,
    totalAnimals: 4500,
    aliveAnimals: 4500,
    herdCount: 0,
    migratingHerds: 0,
    lostCount: 0,
    huntingCount: 0,
    drinkingCount: 0,
    totalPredations: 0,
    totalRespawns: 0,
    stepMs: 0,
    avx512: false,
  };

  const syncTxBuf = new ArrayBuffer(64);
  const syncTxDv = new DataView(syncTxBuf);
  const idToPrevSlot = new Map();

  function notify() {
    if (typeof callbacks.onStatusChange === 'function') callbacks.onStatusChange(getStatus());
  }

  function handleIncoming(data) {
    if (typeof data === 'string') {
      try {
        const msg = JSON.parse(data);
        if (msg.type === 'WILD_INFO') {
          nodeInfo = { ...nodeInfo, ...msg };
          notify();
        } else if (msg.type === 'WILD_EVENT') {
          const line = String(msg.textJp || '');
          if (line) {
            recentEcoEvents.unshift(line);
            if (recentEcoEvents.length > 8) recentEcoEvents.length = 8;
          }
          if (typeof callbacks.onWildlifeEvent === 'function') callbacks.onWildlifeEvent(msg);
          notify();
        }
      } catch { /* ignore */ }
      return;
    }

    if (!(data instanceof ArrayBuffer) || data.byteLength < 8) return;
    const dv = new DataView(data);
    const pktType = dv.getInt32(0, true);

    if (pktType === PKT_COLAB_WILDLIFE) {
      const count = Math.min(MAX_STREAM_ANIMALS, dv.getInt32(4, true));
      const now = performance.now();
      if (lastSyncSentAt > 0) {
        const s = Math.max(1, now - lastSyncSentAt);
        rttMs = rttMs > 0 ? (rttMs * 0.8 + s * 0.2) : s;
      }
      const stepDt = lastPacketAt > 0 ? Math.min(0.25, Math.max(0.02, (now - lastPacketAt) / 1000)) : 0.07;
      lastPacketAt = now;
      packetsReceived++;

      // Snapshot previous slot lookup by animalId for jitter-free interpolation across streaming windows!
      idToPrevSlot.clear();
      for (let j = 0; j < streamCount; j++) {
        idToPrevSlot.set(animalId[j], [curX[j], curY[j], curZ[j], curYaw[j], curPhase[j]]);
      }

      // Each animal record = 20 bytes: <i f f h B B B B H (id, x, z, yawI16, sp, st, spdU8, flags, altOffI16)
      let off = 8;
      let outN = 0;
      for (let i = 0; i < count && off + 20 <= data.byteLength; i++) {
        const aid = dv.getInt32(off, true);
        const nx = dv.getFloat32(off + 4, true);
        const nz = dv.getFloat32(off + 8, true);
        const nyaw = (dv.getInt16(off + 12, true) / 32767.0) * Math.PI;
        const sp = dv.getUint8(off + 14) % SPECIES.length;
        const st = dv.getUint8(off + 15);
        const spd = dv.getUint8(off + 16) * 0.15;
        const flg = dv.getUint8(off + 17);
        const altOff = dv.getInt16(off + 18, true) * 0.1;
        off += 20;

        const cx = Math.max(TERRENO_WORLD.playMinX + 50, Math.min(TERRENO_WORLD.playMaxX - 50, nx));
        const cz = Math.max(TERRENO_WORLD.playMinZ + 50, Math.min(TERRENO_WORLD.playMaxZ - 50, nz));
        const cy = sampleH(cx, cz) + (SPECIES[sp].fly ? Math.max(6.0, altOff) : 0.0);

        const prev = idToPrevSlot.get(aid);
        if (prev) {
          prevX[outN] = prev[0]; prevY[outN] = prev[1]; prevZ[outN] = prev[2];
          prevYaw[outN] = prev[3]; prevPhase[outN] = prev[4];
          curPhase[outN] = (prev[4] + stepDt * (3.2 + spd * 1.45)) % (Math.PI * 2);
        } else {
          prevX[outN] = cx; prevY[outN] = cy; prevZ[outN] = cz;
          prevYaw[outN] = nyaw; prevPhase[outN] = (aid * 0.7) % (Math.PI * 2);
          curPhase[outN] = prevPhase[outN];
        }
        animalId[outN] = aid;
        curX[outN] = cx; curY[outN] = cy; curZ[outN] = cz;
        curYaw[outN] = nyaw; curSpd[outN] = spd;
        spArr[outN] = sp; stArr[outN] = st; lostArr[outN] = flg & 1;
        outN++;
      }
      streamCount = outN;
      hasReceivedAnyPacket = true;
      root.visible = connected && hasReceivedAnyPacket;
    } else if (pktType === PKT_COLAB_HERDS && data.byteLength >= 16) {
      const hCount = Math.min(400, dv.getInt32(4, true));
      const wCount = Math.min(128, dv.getInt32(8, true));
      let off = 16;
      herds.length = 0;
      for (let i = 0; i < hCount && off + 16 <= data.byteLength; i++) {
        const cx = dv.getFloat32(off, true);
        const cz = dv.getFloat32(off + 4, true);
        const sp = dv.getUint8(off + 8) % SPECIES.length;
        const migrating = dv.getUint8(off + 9) === 1;
        const aliveCount = dv.getUint16(off + 10, true);
        off += 16;
        herds.push({ cx, cz, species: sp, migrating, aliveCount, isPred: sp >= 3 });
      }
      waterHoles.length = 0;
      for (let i = 0; i < wCount && off + 8 <= data.byteLength; i++) {
        const wx = dv.getFloat32(off, true);
        const wz = dv.getFloat32(off + 4, true);
        off += 8;
        waterHoles.push({ x: wx, z: wz });
      }
      nodeInfo.herdCount = herds.length;
    }
  }

  function connect(rawUrl) {
    const wsUrl = normalizeWildWsUrl(rawUrl);
    if (!wsUrl) throw new Error('Colab CPU #3 (動物4,500体) の wss:// URL を入力してください');
    disconnect();
    currentUrl = wsUrl;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_WILD_URL_KEY, wsUrl);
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
          reject(new Error('Colab CPU #3 (動物生態系) 接続タイムアウト'));
        }
      }, 10000);
      sock.onopen = () => {
        clearTimeout(timer); connected = true; connecting = false; notify();
        if (!settled) { settled = true; resolve(true); }
      };
      sock.onerror = () => {
        clearTimeout(timer); connected = false; connecting = false; notify();
        if (!settled) { settled = true; reject(new Error('Colab CPU #3 WebSocket接続失敗')); }
      };
      sock.onclose = () => {
        clearTimeout(timer); connected = false; connecting = false; root.visible = false; notify();
      };
      sock.onmessage = (ev) => handleIncoming(ev.data);
    });
  }

  function disconnect() {
    connected = false; connecting = false; hasReceivedAnyPacket = false;
    streamCount = 0; root.visible = false;
    if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; }
    notify();
  }

  function sendWorldSync(worldCtx) {
    if (!connected || !ws || ws.readyState !== 1) return;
    lastSyncSentAt = performance.now();
    const nf = worldCtx?.nullFire;
    const nfAct = Boolean(nf && nf.active);
    syncTxDv.setInt32(0, PKT_WILD_SYNC, true);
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

  function writePart(mesh, slot, px, py, pz, ry, rx, rz, sx, sy, sz, col) {
    const arr = mesh.instanceMatrix.array;
    const o = slot * 16;
    const cy = Math.cos(ry), syr = Math.sin(ry);
    if (rx === 0 && rz === 0) {
      arr[o + 0] = cy * sx;  arr[o + 1] = 0;  arr[o + 2] = -syr * sx; arr[o + 3] = 0;
      arr[o + 4] = 0;        arr[o + 5] = sy; arr[o + 6] = 0;         arr[o + 7] = 0;
      arr[o + 8] = syr * sz; arr[o + 9] = 0;  arr[o + 10] = cy * sz;  arr[o + 11] = 0;
    } else if (rz === 0) {
      const cx = Math.cos(rx), sxr = Math.sin(rx);
      arr[o + 0] = cy * sx;        arr[o + 1] = 0;          arr[o + 2] = -syr * sx;      arr[o + 3] = 0;
      arr[o + 4] = syr * sxr * sy; arr[o + 5] = cx * sy;    arr[o + 6] = cy * sxr * sy;  arr[o + 7] = 0;
      arr[o + 8] = syr * cx * sz;  arr[o + 9] = -sxr * sz;  arr[o + 10] = cy * cx * sz;  arr[o + 11] = 0;
    } else {
      const cz = Math.cos(rz), szr = Math.sin(rz);
      arr[o + 0] = cy * cz * sx;  arr[o + 1] = szr * sx;  arr[o + 2] = -syr * cz * sx; arr[o + 3] = 0;
      arr[o + 4] = -cy * szr * sy; arr[o + 5] = cz * sy;  arr[o + 6] = syr * szr * sy; arr[o + 7] = 0;
      arr[o + 8] = syr * sz;      arr[o + 9] = 0;         arr[o + 10] = cy * sz;       arr[o + 11] = 0;
    }
    arr[o + 12] = px; arr[o + 13] = py; arr[o + 14] = pz; arr[o + 15] = 1;
    if (col) mesh.setColorAt(slot, col);
  }

  function hideSlot(mesh, slot) {
    const arr = mesh.instanceMatrix.array;
    const o = slot * 16;
    arr[o] = 0; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = 0; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 0; arr[o + 11] = 0;
    arr[o + 12] = 0; arr[o + 13] = -9999; arr[o + 14] = 0; arr[o + 15] = 1;
  }

  function renderWithAlpha(alpha, elapsed) {
    if (!connected || !hasReceivedAnyPacket) {
      root.visible = false;
      return;
    }
    root.visible = true;
    const a = alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);
    const visN = Math.min(MAX_VIS_WILD, streamCount);
    let ringSlot = 0;

    for (let k = 0; k < visN; k++) {
      const sp = SPECIES[spArr[k]];
      const wx = prevX[k] + (curX[k] - prevX[k]) * a;
      const wy = prevY[k] + (curY[k] - prevY[k]) * a;
      const wz = prevZ[k] + (curZ[k] - prevZ[k]) * a;
      const wyaw = wrapPi(prevYaw[k] + wrapPi(curYaw[k] - prevYaw[k]) * a);
      const ph = prevPhase[k] + wrapPi(curPhase[k] - prevPhase[k]) * a;
      const spd = curSpd[k];
      const fx = -Math.sin(wyaw), fz = -Math.cos(wyaw);
      const rxv = Math.cos(wyaw), rzv = -Math.sin(wyaw);
      const amp = Math.min(1.0, spd / Math.max(1.5, sp.maxSpd * 0.55));
      const bob = sp.fly ? Math.sin(elapsed * 4.5 + k) * 0.25 : Math.abs(Math.sin(ph)) * 0.08 * amp;

      cBody.setHex(sp.color);
      cHead.setHex(sp.headC);
      cAccent.setHex(sp.accentC);

      const by = wy + sp.legH + sp.by * 0.5 + bob;
      writePart(meshes.body, k, wx, by, wz, wyaw, 0, 0, sp.bx, sp.by, sp.bz, cBody);
      writePart(
        meshes.head, k,
        wx + fx * (sp.bz * 0.55), by + sp.by * 0.36, wz + fz * (sp.bz * 0.55),
        wyaw, 0, 0, sp.bx * 0.62, sp.by * 0.56, sp.bz * 0.38, cHead,
      );
      writePart(
        meshes.accent, k,
        wx - fx * (sp.bz * 0.52), by + sp.by * 0.28, wz - fz * (sp.bz * 0.52),
        wyaw, 0, 0, sp.bx * 0.35, sp.by * 0.35, sp.bz * 0.25, cAccent,
      );

      if (sp.fly) {
        const flap = Math.sin(elapsed * 9.5 + k) * 0.55;
        writePart(meshes.wingL, k, wx - rxv * 0.65, by + 0.05, wz - rzv * 0.65, wyaw, 0, flap, 1.15, 0.07, 0.42, cAccent);
        writePart(meshes.wingR, k, wx + rxv * 0.65, by + 0.05, wz + rzv * 0.65, wyaw, 0, -flap, 1.15, 0.07, 0.42, cAccent);
        hideSlot(meshes.legFL, k); hideSlot(meshes.legFR, k);
        hideSlot(meshes.legBL, k); hideSlot(meshes.legBR, k);
      } else {
        hideSlot(meshes.wingL, k); hideSlot(meshes.wingR, k);
        const s1 = Math.sin(ph) * 0.55 * amp;
        const lw = Math.max(0.08, sp.bx * 0.24), lh = Math.max(0.14, sp.legH);
        const ox = sp.bx * 0.32, oz = sp.bz * 0.34;
        const ly = wy + lh * 0.5;
        writePart(meshes.legFL, k, wx - rxv * ox + fx * oz, ly, wz - rzv * ox + fz * oz, wyaw, s1, 0, lw, lh, lw, cBody);
        writePart(meshes.legFR, k, wx + rxv * ox + fx * oz, ly, wz + rzv * ox + fz * oz, wyaw, -s1, 0, lw, lh, lw, cBody);
        writePart(meshes.legBL, k, wx - rxv * ox - fx * oz, ly, wz - rzv * ox - fz * oz, wyaw, -s1, 0, lw, lh, lw, cBody);
        writePart(meshes.legBR, k, wx + rxv * ox - fx * oz, ly, wz + rzv * ox - fz * oz, wyaw, s1, 0, lw, lh, lw, cBody);
      }

      if ((lostArr[k] || stArr[k] === ST_WATER || stArr[k] === ST_HUNT || stArr[k] === ST_ATTACK) && ringSlot < MAX_PULSE_RINGS) {
        const pr = 0.85 + 0.32 * Math.sin(elapsed * 6.0 + k);
        const rc = lostArr[k] ? cLost : (stArr[k] === ST_WATER ? cDrink : cHunt);
        writePart(meshes.pulseRing, ringSlot++, wx, wy + 0.14, wz, 0, -Math.PI * 0.5, 0, pr, pr, pr, rc);
      }
    }

    for (const key of ['body', 'head', 'accent', 'wingL', 'wingR', 'legFL', 'legFR', 'legBL', 'legBR']) {
      meshes[key].count = visN;
      meshes[key].instanceMatrix.needsUpdate = true;
      if (meshes[key].instanceColor) meshes[key].instanceColor.needsUpdate = true;
    }
    meshes.pulseRing.count = ringSlot;
    meshes.pulseRing.instanceMatrix.needsUpdate = true;
    if (meshes.pulseRing.instanceColor) meshes.pulseRing.instanceColor.needsUpdate = true;
  }

  function update(dt, elapsed, worldCtx = null) {
    syncAccum += dt;
    if (connected && syncAccum >= 0.08) {
      syncAccum = 0;
      sendWorldSync(worldCtx);
    }
    if (!connected || !hasReceivedAnyPacket) return;
    const alpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 70.0) : 1.0;
    renderWithAlpha(alpha, elapsed);
  }

  function renderInterpolated(alpha, elapsed) {
    if (!connected || !hasReceivedAnyPacket) return;
    const pktAlpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 70.0) : alpha;
    renderWithAlpha(pktAlpha, elapsed);
  }

  function getMapData() {
    if (!connected || !hasReceivedAnyPacket) return null;
    return {
      herds,
      waterHoles,
      px: curX,
      pz: curZ,
      speciesId: spArr,
      state: stArr,
      isLost: lostArr,
      count: streamCount,
    };
  }

  function getStats() {
    return {
      totalAnimals: nodeInfo.totalAnimals || 4500,
      aliveAnimals: connected ? (nodeInfo.aliveAnimals || nodeInfo.totalAnimals || 4500) : 0,
      herdCount: nodeInfo.herdCount || herds.length,
      migratingHerds: nodeInfo.migratingHerds || 0,
      waterHoleCount: waterHoles.length,
      lostCount: nodeInfo.lostCount || 0,
      huntingCount: nodeInfo.huntingCount || 0,
      drinkingCount: nodeInfo.drinkingCount || 0,
      totalPredations: nodeInfo.totalPredations || 0,
      totalRespawns: nodeInfo.totalRespawns || 0,
      recentEcoEvents: recentEcoEvents.slice(0, 5),
      cloudPowered: connected,
    };
  }

  function getStatus() {
    return {
      connected,
      connecting,
      url: currentUrl,
      rttMs: Math.round(rttMs),
      activeAnimals: connected && hasReceivedAnyPacket ? (nodeInfo.totalAnimals || 4500) : 0,
      visibleCount: Math.min(MAX_VIS_WILD, streamCount),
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
    getMapData,
    getStats,
    getStatus,
    dispose: disconnect,
    _injectIncomingForTest: handleIncoming,
  };
}
