import * as THREE from 'three';
import { TERRENO_WORLD } from '../terreno/terrenoConfig.js';

/**
 * OPPO Reno5 A (Snapdragon 765G / 6GB RAM) — Dedicated +300 Extra Elite Citizens Receiver & Renderer
 *
 * Architecture:
 *   - OPPO Reno5 A opens `./reno-legion.html` and runs ALL +300 extra living citizens
 *     (LEGION-300 MoE 50M / 100M / 200M Q4_ROW + 300 individual GRU-192 memories across 6 CPU cores!).
 *   - POCO F7 opens a 2nd independent zero-server LAN WebRTC DataChannel directly to OPPO Reno5 A:
 *       * POCO -> Reno5 A (PKT_WORLD_SYNC = 21, 64 bytes @ 10 Hz): player pose, storm, night, Null-Fire.
 *       * Reno5 A -> POCO (PKT_LEGION_STATE = 22, 8 + 300*16 = 4,808 bytes @ 10-15 Hz): compact state of all 300 extra citizens!
 *   - POCO F7 spends ZERO AI CPU on these +300 citizens — ONLY < 0.35 ms/frame of smooth
 *     lerp/slerp interpolation & 4 InstancedMesh draw calls (max 120 nearest visible at once)!
 *   - Combined World Population: 300 (POCO) + 300 (Reno5 A) + 3 (Heroes) + 1 (g52j OMEGA 2.0B Partner) + 4,500 (Wildlife) = 5,104 AI Entities!
 */

export const RENO_LEGION_COUNT = 300;
const MAX_VIS_RENO = 120;
const PKT_WORLD_SYNC = 21;
const PKT_LEGION_STATE = 22;

function encodeSdp(desc) {
  const bytes = new TextEncoder().encode(JSON.stringify({ t: desc.type, s: desc.sdp }));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
}

function decodeSdp(code) {
  const clean = String(code || '').trim();
  let bytes;
  if (typeof atob === 'function') {
    const bin = atob(clean);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    const b = Buffer.from(clean, 'base64');
    bytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  }
  const o = JSON.parse(new TextDecoder().decode(bytes));
  if (!o || !o.t || !o.s) throw new Error('無効な接続コードです');
  return { type: o.t, sdp: o.s };
}

function wrapPi(a) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

export function createRenoLegionSystem(scene, terreno, onStatusChange = null) {
  function sampleH(x, z) {
    if (!terreno || typeof terreno.getHeightAt !== 'function') return 0.0;
    const h = terreno.getHeightAt(x, z);
    return Number.isFinite(h) ? h : 0.0;
  }

  // ---- 1. Lightweight +4 Draw-Call InstancedMesh Renderer (distinct emerald/cyan Elite Ranger look) ----
  const root = new THREE.Group();
  root.name = 'OPPO_RENO5A_LEGION_300';
  root.visible = false; // Auto-shows as soon as OPPO Reno5 A connects!
  scene.add(root);

  const matBody = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.50, metalness: 0.20 });
  const matHead = new THREE.MeshStandardMaterial({ color: 0xf4cfb4, roughness: 0.65, metalness: 0.02 });
  const matLegs = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72, metalness: 0.10 });
  const matVisor = new THREE.MeshBasicMaterial({ color: 0x10b981 });

  const meshBody = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.56, 0.22), matBody, MAX_VIS_RENO);
  const meshHead = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.23, 0.22), matHead, MAX_VIS_RENO);
  const meshLegs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.28, 0.68, 0.19), matLegs, MAX_VIS_RENO);
  const meshVisor = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.06, 0.06), matVisor, MAX_VIS_RENO);

  for (const m of [meshBody, meshHead, meshLegs, meshVisor]) {
    m.frustumCulled = false;
    m.count = 0;
    root.add(m);
  }

  // ---- 2. Flat Zero-GC SoA State Arrays for ALL +300 Reno5 A Citizens ----
  const curX = new Float32Array(RENO_LEGION_COUNT);
  const curY = new Float32Array(RENO_LEGION_COUNT);
  const curZ = new Float32Array(RENO_LEGION_COUNT);
  const curYaw = new Float32Array(RENO_LEGION_COUNT);
  const curSpd = new Float32Array(RENO_LEGION_COUNT);
  const curPhase = new Float32Array(RENO_LEGION_COUNT);

  const prevX = new Float32Array(RENO_LEGION_COUNT);
  const prevY = new Float32Array(RENO_LEGION_COUNT);
  const prevZ = new Float32Array(RENO_LEGION_COUNT);
  const prevYaw = new Float32Array(RENO_LEGION_COUNT);
  const prevPhase = new Float32Array(RENO_LEGION_COUNT);

  const actId = new Uint8Array(RENO_LEGION_COUNT);
  const flagsArr = new Uint8Array(RENO_LEGION_COUNT); // bits 0..1 role (0=Adv,1=Farm,2=Guard), bits 2..3 state
  const expIdArr = new Uint16Array(RENO_LEGION_COUNT);

  const visSlots = new Int16Array(MAX_VIS_RENO);
  let visCount = 0;
  let hasReceivedAnyPacket = false;

  // Per-instance role color palette (Emerald / Teal / Lime-Gold so Reno5 A +300 are instantly recognizable!)
  const tmpColor = new THREE.Color();
  const ROLE_COLORS = [0x10b981, 0x06b6d4, 0x84cc16, 0x14b8a6];
  const dummy = new THREE.Object3D();

  // ---- 3. Direct LAN WebRTC DataChannel (Independent of moto g52j!) ----
  let pc = null;
  let dc = null;
  let connected = false;
  let rttMs = 0;
  let lastSyncSentAt = 0;
  let syncAccum = 0;
  let packetsReceived = 0;
  let lastPacketAt = 0;
  let nodeInfo = {
    deviceName: 'OPPO Reno5 A (Snapdragon 765G)',
    modelLoaded: false,
    modelLabel: '内蔵エリート300頭脳',
    modelParams: 0,
    activeCitizens: 0,
    workers: 6,
    stepMs: 0,
  };

  const syncTxBuf = new ArrayBuffer(64);
  const syncTxDv = new DataView(syncTxBuf);

  function notify() {
    if (typeof onStatusChange === 'function') onStatusChange(getStatus());
  }

  function handleIncoming(data) {
    if (typeof data === 'string') {
      try {
        const msg = JSON.parse(data);
        if (msg.type === 'RENO_INFO') {
          nodeInfo = { ...nodeInfo, ...msg };
          notify();
        }
      } catch { /* ignore */ }
      return;
    }
    if (!(data instanceof ArrayBuffer) || data.byteLength < 8) return;
    const dv = new DataView(data);
    const pktType = dv.getInt32(0, true);
    if (pktType !== PKT_LEGION_STATE) return;

    const count = Math.min(RENO_LEGION_COUNT, dv.getInt32(4, true));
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
      const spd = dv.getUint8(off + 10) * 0.1; // 0..25.5 m/s
      const aid = dv.getUint8(off + 11);
      const flg = dv.getUint8(off + 12);
      const eid = dv.getUint16(off + 14, true);
      off += 16;

      if (!hasReceivedAnyPacket) {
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
      curPhase[i] = (curPhase[i] + stepDt * (2.4 + spd * 1.3)) % (Math.PI * 2);
      actId[i] = aid;
      flagsArr[i] = flg;
      expIdArr[i] = eid;
    }
    hasReceivedAnyPacket = true;
    nodeInfo.activeCitizens = count;
    root.visible = connected && hasReceivedAnyPacket;
  }

  async function createWebRtcOfferCode() {
    disconnect();
    pc = new RTCPeerConnection({ iceServers: [] });
    dc = pc.createDataChannel('reno-legion-300', { ordered: false, maxRetransmits: 0 });
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => { connected = true; notify(); };
    dc.onclose = () => { connected = false; root.visible = false; notify(); };
    dc.onmessage = (ev) => handleIncoming(ev.data);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') resolve();
      else {
        pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') resolve(); };
        setTimeout(resolve, 900);
      }
    });
    return encodeSdp(pc.localDescription);
  }

  async function applyWebRtcAnswerCode(code) {
    if (!pc) throw new Error('先に「①コード発行」を実行してください');
    const ans = decodeSdp(code);
    await pc.setRemoteDescription(ans);
    return true;
  }

  function disconnect() {
    connected = false;
    hasReceivedAnyPacket = false;
    root.visible = false;
    if (dc) { try { dc.close(); } catch { /* ignore */ } dc = null; }
    if (pc) { try { pc.close(); } catch { /* ignore */ } pc = null; }
    nodeInfo.activeCitizens = 0;
    notify();
  }

  function sendWorldSync(worldCtx) {
    if (!connected || !dc || dc.readyState !== 'open') return;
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
    try { dc.send(syncTxBuf); } catch { /* ignore */ }
  }

  // ---- 4. Update Visibility List & Render (Zero AI CPU on POCO F7!) ----
  function renderWithAlpha(alpha, elapsed, px, pz, rebuildVisible) {
    if (!connected || !hasReceivedAnyPacket) {
      root.visible = false;
      return;
    }
    root.visible = true;

    if (rebuildVisible) {
      let vc = 0;
      const maxD2 = 340 * 340;
      for (let i = 0; i < RENO_LEGION_COUNT && vc < MAX_VIS_RENO; i++) {
        const dx = curX[i] - px;
        const dz = curZ[i] - pz;
        if (dx * dx + dz * dz <= maxD2) {
          curY[i] = sampleH(curX[i], curZ[i]);
          visSlots[vc++] = i;
        }
      }
      visCount = vc;
    }

    const a = alpha < 0 ? 0 : (alpha > 1 ? 1 : alpha);
    for (let k = 0; k < visCount; k++) {
      const i = visSlots[k];
      const wx = prevX[i] + (curX[i] - prevX[i]) * a;
      const wy = prevY[i] + (curY[i] - prevY[i]) * a;
      const wz = prevZ[i] + (curZ[i] - prevZ[i]) * a;
      const wyaw = wrapPi(prevYaw[i] + wrapPi(curYaw[i] - prevYaw[i]) * a);
      const ph = prevPhase[i] + wrapPi(curPhase[i] - prevPhase[i]) * a;
      const bob = Math.abs(Math.sin(ph)) * 0.05 * Math.min(1, curSpd[i] * 0.35);

      // Legs
      dummy.position.set(wx, wy + 0.34, wz);
      dummy.rotation.set(0, wyaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      meshLegs.setMatrixAt(k, dummy.matrix);

      // Torso
      dummy.position.set(wx, wy + 0.94 + bob, wz);
      dummy.updateMatrix();
      meshBody.setMatrixAt(k, dummy.matrix);
      const colHex = ROLE_COLORS[flagsArr[i] & 3];
      tmpColor.setHex(colHex);
      meshBody.setColorAt(k, tmpColor);

      // Head
      dummy.position.set(wx, wy + 1.38 + bob, wz);
      dummy.updateMatrix();
      meshHead.setMatrixAt(k, dummy.matrix);

      // Emerald/Cyan Reno5 A Visor
      const fx = -Math.sin(wyaw) * 0.11;
      const fz = -Math.cos(wyaw) * 0.11;
      dummy.position.set(wx + fx, wy + 1.40 + bob, wz + fz);
      dummy.updateMatrix();
      meshVisor.setMatrixAt(k, dummy.matrix);
    }

    meshLegs.count = visCount;
    meshBody.count = visCount;
    meshHead.count = visCount;
    meshVisor.count = visCount;
    meshLegs.instanceMatrix.needsUpdate = true;
    meshBody.instanceMatrix.needsUpdate = true;
    if (meshBody.instanceColor) meshBody.instanceColor.needsUpdate = true;
    meshHead.instanceMatrix.needsUpdate = true;
    meshVisor.instanceMatrix.needsUpdate = true;
  }

  function update(dt, elapsed, worldCtx = null) {
    syncAccum += dt;
    if (connected && syncAccum >= 0.09) {
      syncAccum = 0;
      sendWorldSync(worldCtx);
    }
    if (!connected || !hasReceivedAnyPacket) return;
    const alpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 100.0) : 1.0;
    renderWithAlpha(alpha, elapsed, worldCtx?.playerX ?? 0, worldCtx?.playerZ ?? 0, true);
  }

  function renderInterpolated(alpha, elapsed, worldCtx = null) {
    if (!connected || !hasReceivedAnyPacket) return;
    const pktAlpha = lastPacketAt > 0 ? Math.min(1, (performance.now() - lastPacketAt) / 100.0) : alpha;
    renderWithAlpha(pktAlpha, elapsed, worldCtx?.playerX ?? 0, worldCtx?.playerZ ?? 0, false);
  }

  const mapDotsScratch = new Float32Array(RENO_LEGION_COUNT * 2);
  function getMapDots() {
    if (!connected || !hasReceivedAnyPacket) return null;
    for (let i = 0; i < RENO_LEGION_COUNT; i++) {
      mapDotsScratch[i * 2] = curX[i];
      mapDotsScratch[i * 2 + 1] = curZ[i];
    }
    return mapDotsScratch;
  }

  function getStatus() {
    return {
      connected,
      rttMs: Math.round(rttMs),
      activeCitizens: connected && hasReceivedAnyPacket ? (nodeInfo.activeCitizens || RENO_LEGION_COUNT) : 0,
      visibleCount: visCount,
      packetsReceived,
      nodeInfo: { ...nodeInfo },
    };
  }

  return {
    root,
    update,
    renderInterpolated,
    createWebRtcOfferCode,
    applyWebRtcAnswerCode,
    disconnect,
    getMapDots,
    getStatus,
    dispose: disconnect,
    // For automated loopback verification
    _injectIncomingForTest: handleIncoming,
    _setConnectedMockForTest(info = {}) {
      connected = true;
      nodeInfo = { ...nodeInfo, ...info };
      notify();
    },
  };
}
