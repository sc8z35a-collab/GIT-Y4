/**
 * Dual-Phone Direct LAN AI Compute Offload Bridge (POCO F7 Host <-> Motorola moto g52j 5G AI Node!)
 *
 * Uses WebRTC RTCDataChannel (unordered UDP-like LAN link, ~2-5ms RTT on same Wi-Fi, ZERO server!)
 * OR optional local WebSocket (`ws://<g52j-IP>:8787`).
 *
 * Streams ONLY compact Float32 observations and receives ONLY compact action results:
 *   - Monstrous 20M / 100M / 200M Sparse MoE Partner (`アイラ`) offloaded to g52j!
 *   - 1.02M-Parameter Crowd Brain (`CITIZEN-MIND v5.0 1M`) offloaded across g52j's 8 CPU cores!
 *   - POCO F7 main-thread CPU cost: ~0.06 ms/frame! Auto-falls back to local AI if disconnected!
 */

const PKT_PARTNER_OBS = 1;
const PKT_CROWD_OBS_BATCH = 2;
const PKT_PARTNER_RES = 11;
const PKT_CROWD_RES_BATCH = 12;
const PKT_PARTNER_CLOUD_FULL = 13;
const PKT_NODE_INFO = 20;

const CROWD_OBS_DIM = 96;
const CROWD_MOD_DIM = 6;
const MAX_CROWD_BATCH = 16;

function encodeSdpCode(desc) {
  const raw = JSON.stringify({ t: desc.type, s: desc.sdp });
  const bytes = new TextEncoder().encode(raw);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function decodeSdpCode(code) {
  const bin = atob(String(code || '').trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const obj = JSON.parse(new TextDecoder().decode(bytes));
  return { type: obj.t, sdp: obj.s };
}

const STORAGE_PARTNER_WS_KEY = 'terreno_colab_cpu1_partner_ws_url_v1';

function normalizeWsUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('https://')) s = 'wss://' + s.slice(8);
  else if (s.startsWith('http://')) s = 'ws://' + s.slice(7);
  else if (!s.startsWith('wss://') && !s.startsWith('ws://')) s = 'wss://' + s;
  return s;
}

export function createRemoteAiBridge(onStatusOrCallbacks = null) {
  const onStatusChange = typeof onStatusOrCallbacks === 'function'
    ? onStatusOrCallbacks
    : (onStatusOrCallbacks?.onStatusChange || null);
  const onPartnerLlmSpeech = typeof onStatusOrCallbacks === 'object' && onStatusOrCallbacks
    ? (onStatusOrCallbacks.onPartnerLlmSpeech || null)
    : null;

  let pc = null;
  let dc = null;
  let ws = null;
  let connected = false;
  let transportKind = 'none'; // 'none' | 'webrtc' | 'ws'
  let savedWsUrl = '';
  try {
    if (typeof localStorage !== 'undefined') savedWsUrl = localStorage.getItem(STORAGE_PARTNER_WS_KEY) || '';
  } catch { /* ignore */ }
  let rttMs = 0;
  let remoteIps = 0;
  let remoteNodeInfo = {
    deviceName: 'Colab Pro CPU #1 / moto g52j',
    partnerLoaded: false,
    partnerLabel: '',
    partnerParams: 0,
    crowdLoaded: false,
    crowdLabel: '',
    crowdParams: 0,
    llmActive: false,
    llmName: '',
    cpuCores: 0,
    ramGb: 0,
    avx512: false,
    workers: 0,
  };

  // Partner async request/result cache
  let partnerSeq = 0;
  let partnerSentAt = 0;
  let partnerInFlight = false;
  let latestPartnerResult = null;
  let latestCloudFullPose = null;
  const partnerTxBuf = new ArrayBuffer(8 + 128 * 4);
  const partnerTxI32 = new Int32Array(partnerTxBuf, 0, 2);
  const partnerTxF32 = new Float32Array(partnerTxBuf, 8, 128);

  // Crowd 1M batch queue & decision cache (zero GC!)
  const crowdQueueIdx = new Int16Array(MAX_CROWD_BATCH);
  const crowdTxBuf = new ArrayBuffer(8 + MAX_CROWD_BATCH * (4 + CROWD_OBS_DIM * 4));
  const crowdTxDv = new DataView(crowdTxBuf);
  let crowdQueueCount = 0;
  let crowdSeq = 0;
  const remoteCrowdIntent = new Int8Array(300).fill(-1);
  const remoteCrowdMod = new Float32Array(300 * CROWD_MOD_DIM);
  const remoteCrowdStamp = new Float64Array(300);
  const modSliceScratch = new Float32Array(CROWD_MOD_DIM);

  function notify() {
    if (typeof onStatusChange === 'function') onStatusChange(getStatus());
  }

  function handleIncoming(data) {
    if (typeof data === 'string') {
      try {
        const msg = JSON.parse(data);
        if (msg.type === 'NODE_INFO') {
          remoteNodeInfo = { ...remoteNodeInfo, ...msg };
          notify();
        } else if (msg.type === 'PARTNER_LLM_SPEECH') {
          if (typeof onPartnerLlmSpeech === 'function') onPartnerLlmSpeech(msg);
        }
      } catch { /* ignore */ }
      return;
    }
    if (!(data instanceof ArrayBuffer) || data.byteLength < 8) return;
    const dv = new DataView(data);
    const pktType = dv.getInt32(0, true);

    if (pktType === PKT_PARTNER_RES && data.byteLength >= 28 + (24 + 8 + 8) * 4) {
      partnerInFlight = false;
      const now = performance.now();
      if (partnerSentAt > 0) rttMs = rttMs > 0 ? (rttMs * 0.8 + (now - partnerSentAt) * 0.2) : (now - partnerSentAt);
      const intent = dv.getInt32(8, true);
      const uttIdx = dv.getInt32(12, true);
      const inferMs = dv.getFloat32(16, true);
      const exp0 = dv.getInt32(20, true);
      const exp1 = dv.getInt32(24, true);
      const f = new Float32Array(data, 28, 40);
      latestPartnerResult = {
        intent,
        uttIdx,
        inferMs,
        experts: [exp0, exp1],
        motor: f.slice(0, 24),
        nav: f.slice(24, 32),
        emo: f.slice(32, 40),
        receivedAt: now,
      };
      remoteIps++;
    } else if (pktType === PKT_PARTNER_CLOUD_FULL && data.byteLength >= 68 + 40 * 4) {
      // Full Zero-AI Cloud Partner Pose + Tactical Combat + 24-DOF Motor + Nav + Emotion (228 bytes!)
      // Header (28B): [13, seq, intent, uttIdx, inferMs, exp0, exp1]
      // Kinematics (40B): [x, y, z, yaw, speed, phase, flagsI32, boltX, boltY, boltZ]
      // Neural Outputs (160B): [mot24, nav8, emo8]
      partnerInFlight = false;
      const now = performance.now();
      if (partnerSentAt > 0) rttMs = rttMs > 0 ? (rttMs * 0.8 + (now - partnerSentAt) * 0.2) : (now - partnerSentAt);
      const intent = dv.getInt32(8, true);
      const uttIdx = dv.getInt32(12, true);
      const inferMs = dv.getFloat32(16, true);
      const exp0 = dv.getInt32(20, true);
      const exp1 = dv.getInt32(24, true);
      const x = dv.getFloat32(28, true);
      const y = dv.getFloat32(32, true);
      const z = dv.getFloat32(36, true);
      const yaw = dv.getFloat32(40, true);
      const speed = dv.getFloat32(44, true);
      const phase = dv.getFloat32(48, true);
      const flags = dv.getInt32(52, true);
      const boltX = dv.getFloat32(56, true);
      const boltY = dv.getFloat32(60, true);
      const boltZ = dv.getFloat32(64, true);
      const f = new Float32Array(data, 68, 40);
      const motor = f.slice(0, 24);
      const nav = f.slice(24, 32);
      const emo = f.slice(32, 40);
      latestPartnerResult = {
        intent, uttIdx, inferMs, experts: [exp0, exp1], motor, nav, emo, receivedAt: now,
      };
      latestCloudFullPose = {
        x, y, z, yaw, speed, phase, flags,
        inCabin: Boolean(flags & 1),
        combatOn: Boolean(flags & 2),
        umbrellaOn: Boolean(flags & 4),
        lanternOn: Boolean(flags & 8),
        boltActive: Boolean(flags & 16),
        boltX, boltY, boltZ,
        intent, uttIdx, inferMs, experts: [exp0, exp1], motor, nav, emo, receivedAt: now,
      };
      remoteIps++;
    } else if (pktType === PKT_CROWD_RES_BATCH) {
      const count = Math.min(MAX_CROWD_BATCH, dv.getInt32(4, true));
      let off = 8;
      const now = performance.now();
      for (let k = 0; k < count && off + 32 <= data.byteLength; k++) {
        const idx = dv.getInt32(off, true);
        const intent = dv.getInt32(off + 4, true);
        off += 8;
        if (idx >= 0 && idx < 300) {
          remoteCrowdIntent[idx] = intent;
          const base = idx * CROWD_MOD_DIM;
          for (let m = 0; m < CROWD_MOD_DIM; m++) {
            remoteCrowdMod[base + m] = dv.getFloat32(off + m * 4, true);
          }
          remoteCrowdStamp[idx] = now;
        }
        off += 24;
      }
      remoteIps += count;
    } else if (pktType === PKT_NODE_INFO) {
      const len = dv.getInt32(4, true);
      const txt = new TextDecoder().decode(new Uint8Array(data, 8, len));
      try {
        remoteNodeInfo = { ...remoteNodeInfo, ...JSON.parse(txt) };
        notify();
      } catch { /* ignore */ }
    }
  }

  function sendRaw(buf) {
    if (!connected) return false;
    try {
      if (transportKind === 'webrtc' && dc && dc.readyState === 'open') {
        dc.send(buf);
        return true;
      }
      if (transportKind === 'ws' && ws && ws.readyState === 1) {
        ws.send(buf);
        return true;
      }
    } catch { /* ignore */ }
    return false;
  }

  async function createWebRtcOfferCode() {
    disconnect();
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('このブラウザは WebRTC に対応していません');
    }
    pc = new RTCPeerConnection({ iceServers: [] }); // Pure direct LAN (zero STUN/cloud required!)
    dc = pc.createDataChannel('aether_ai_lan', { ordered: false, maxRetransmits: 0 });
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => { connected = true; transportKind = 'webrtc'; notify(); };
    dc.onclose = () => { connected = false; transportKind = 'none'; notify(); };
    dc.onmessage = (e) => handleIncoming(e.data);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') { resolve(); return; }
      const done = () => { if (!pc || pc.iceGatheringState === 'complete') resolve(); };
      pc.addEventListener('icegatheringstatechange', done);
      setTimeout(resolve, 900);
    });
    return encodeSdpCode(pc.localDescription);
  }

  async function applyWebRtcAnswerCode(answerCode) {
    if (!pc) throw new Error('先に「接続コード発行」を押してください');
    const ans = decodeSdpCode(answerCode);
    await pc.setRemoteDescription(ans);
  }

  function connectWebSocket(url) {
    const wsUrl = normalizeWsUrl(url);
    if (!wsUrl) throw new Error('Colab CPU #1 の wss:// URL を入力してください');
    disconnect();
    savedWsUrl = wsUrl;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_PARTNER_WS_KEY, wsUrl);
    } catch { /* ignore */ }

    return new Promise((resolve, reject) => {
      let settled = false;
      const sock = new WebSocket(wsUrl);
      sock.binaryType = 'arraybuffer';
      ws = sock;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { sock.close(); } catch { /* ignore */ }
          reject(new Error('Colab CPU #1 (相棒AI) 接続タイムアウト'));
        }
      }, 10000);
      sock.onopen = () => {
        clearTimeout(timer);
        connected = true;
        transportKind = 'ws';
        notify();
        if (!settled) { settled = true; resolve(true); }
      };
      sock.onerror = () => {
        clearTimeout(timer);
        connected = false;
        transportKind = 'none';
        notify();
        if (!settled) { settled = true; reject(new Error('Colab CPU #1 WebSocket接続エラー')); }
      };
      sock.onclose = () => {
        clearTimeout(timer);
        connected = false;
        transportKind = 'none';
        notify();
      };
      sock.onmessage = (e) => handleIncoming(e.data);
    });
  }

  const partnerSyncBuf = new ArrayBuffer(96);
  const partnerSyncDv = new DataView(partnerSyncBuf);
  const CMD_ID_MAP = { FOLLOW: 0, SCOUT: 1, PROTECT: 2, CAMP: 3 };

  function disconnect() {
    connected = false;
    transportKind = 'none';
    partnerInFlight = false;
    latestCloudFullPose = null;
    if (dc) { try { dc.close(); } catch { /* ignore */ } dc = null; }
    if (pc) { try { pc.close(); } catch { /* ignore */ } pc = null; }
    if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; }
    notify();
  }

  function sendPartnerObs(obs128) {
    if (!connected || !remoteNodeInfo.partnerLoaded) return false;
    const now = performance.now();
    if (partnerInFlight && (now - partnerSentAt) < 180) return false;
    partnerSeq++;
    partnerSentAt = now;
    partnerInFlight = true;
    partnerTxI32[0] = PKT_PARTNER_OBS;
    partnerTxI32[1] = partnerSeq;
    partnerTxF32.set(obs128);
    return sendRaw(partnerTxBuf);
  }

  function sendPartnerWorldSync(worldCtx, commandMode = 'FOLLOW', elapsed = 0) {
    if (!connected || !remoteNodeInfo.partnerLoaded) return false;
    const now = performance.now();
    if (partnerInFlight && (now - partnerSentAt) < 140) return false;
    partnerSeq++;
    partnerSentAt = now;
    partnerInFlight = true;
    const nf = worldCtx?.nullFire;
    const nfAct = Boolean(nf && nf.active);
    const pv = worldCtx?.playerVehicle || null;
    const inVeh = Boolean(pv && (pv.key === 'camper' || pv.key === 'armor' || pv.key === 'kei'));
    partnerSyncDv.setInt32(0, 3, true); // PKT_PARTNER_WORLD_SYNC = 3
    partnerSyncDv.setInt32(4, partnerSeq, true);
    partnerSyncDv.setFloat32(8, Number(worldCtx?.playerX || 0), true);
    partnerSyncDv.setFloat32(12, Number(worldCtx?.playerY || 0), true);
    partnerSyncDv.setFloat32(16, Number(worldCtx?.playerZ || 0), true);
    partnerSyncDv.setInt32(20, Number(worldCtx?.playerFloor ?? 1), true);
    partnerSyncDv.setFloat32(24, Number(worldCtx?.stormInt || 0), true);
    partnerSyncDv.setFloat32(28, Number(worldCtx?.nightFactor || 0), true);
    partnerSyncDv.setInt32(32, nfAct ? 1 : 0, true);
    partnerSyncDv.setFloat32(36, nfAct ? Number(nf.x || 0) : 0, true);
    partnerSyncDv.setFloat32(40, nfAct ? Number(nf.y || 0) : 0, true);
    partnerSyncDv.setFloat32(44, nfAct ? Number(nf.z || 0) : 0, true);
    partnerSyncDv.setInt32(48, inVeh ? 1 : 0, true);
    partnerSyncDv.setFloat32(52, inVeh ? Number(pv.cx || 0) : 0, true);
    partnerSyncDv.setFloat32(56, inVeh ? Number(pv.y || 0) : 0, true);
    partnerSyncDv.setFloat32(60, inVeh ? Number(pv.cz || 0) : 0, true);
    partnerSyncDv.setFloat32(64, inVeh ? Number(pv.yaw || 0) : 0, true);
    partnerSyncDv.setFloat32(68, inVeh ? Number(pv.latG || 0) : 0, true);
    partnerSyncDv.setFloat32(72, inVeh ? Number(pv.lonG || 0) : 0, true);
    partnerSyncDv.setInt32(76, worldCtx?.playerInPod ? 1 : 0, true);
    partnerSyncDv.setInt32(80, CMD_ID_MAP[String(commandMode || 'FOLLOW').toUpperCase()] ?? 0, true);
    partnerSyncDv.setFloat32(84, Number(elapsed || 0), true);
    partnerSyncDv.setFloat32(88, 0, true);
    partnerSyncDv.setFloat32(92, 0, true);
    return sendRaw(partnerSyncBuf);
  }

  function sendPartnerCommand(mode) {
    if (!connected) return false;
    return sendRaw(JSON.stringify({ type: 'PARTNER_CMD', commandMode: String(mode || 'FOLLOW').toUpperCase() }));
  }

  function sendPartnerDirective(dir) {
    if (!connected || !dir) return false;
    return sendRaw(JSON.stringify({
      type: 'PARTNER_DIRECTIVE',
      action: String(dir.action || 'FOLLOW_ME'),
      commandMode: dir.commandMode ? String(dir.commandMode).toUpperCase() : null,
      targetX: Number.isFinite(dir.targetX) ? dir.targetX : null,
      targetZ: Number.isFinite(dir.targetZ) ? dir.targetZ : null,
      landmark: dir.landmark || null,
    }));
  }

  function sendPartnerChat(textJp, worldSummary = {}) {
    const clean = String(textJp || '').trim();
    if (!clean || !connected) return false;
    return sendRaw(JSON.stringify({
      type: 'PLAYER_CHAT',
      textJp: clean.slice(0, 200),
      ...worldSummary,
    }));
  }

  function restorePartnerMemories(memories = []) {
    if (!connected || !Array.isArray(memories) || memories.length === 0) return false;
    return sendRaw(JSON.stringify({
      type: 'RESTORE_MEMORIES',
      memories: memories.slice(-120).map((s) => String(s || '').slice(0, 120)),
    }));
  }

  function queueCrowdObs(npcIdx, obs96) {
    if (!connected || !remoteNodeInfo.crowdLoaded) return;
    if (crowdQueueCount >= MAX_CROWD_BATCH) flushCrowdBatch();
    const slot = crowdQueueCount++;
    crowdQueueIdx[slot] = npcIdx;
    const base = 8 + slot * (4 + CROWD_OBS_DIM * 4);
    crowdTxDv.setInt32(base, npcIdx, true);
    for (let j = 0; j < CROWD_OBS_DIM; j++) {
      crowdTxDv.setFloat32(base + 4 + j * 4, obs96[j], true);
    }
  }

  function flushCrowdBatch() {
    if (!connected || !remoteNodeInfo.crowdLoaded || crowdQueueCount <= 0) {
      crowdQueueCount = 0;
      return;
    }
    crowdSeq++;
    crowdTxDv.setInt32(0, PKT_CROWD_OBS_BATCH, true);
    crowdTxDv.setInt32(4, crowdQueueCount, true);
    const byteLen = 8 + crowdQueueCount * (4 + CROWD_OBS_DIM * 4);
    sendRaw(crowdTxBuf.slice(0, byteLen));
    crowdQueueCount = 0;
  }

  function getCrowdDecision(npcIdx) {
    if (!connected || !remoteNodeInfo.crowdLoaded) return null;
    const intent = remoteCrowdIntent[npcIdx];
    if (intent < 0) return null;
    if (performance.now() - remoteCrowdStamp[npcIdx] > 6000) return null;
    const base = npcIdx * CROWD_MOD_DIM;
    for (let m = 0; m < CROWD_MOD_DIM; m++) modSliceScratch[m] = remoteCrowdMod[base + m];
    return { intent, mod: modSliceScratch };
  }

  function getStatus() {
    return {
      connected,
      transportKind,
      wsUrl: savedWsUrl,
      rttMs: Math.round(rttMs),
      remoteNodeInfo: { ...remoteNodeInfo },
      partnerOffloadActive: connected && Boolean(remoteNodeInfo.partnerLoaded),
      crowdOffloadActive: connected && Boolean(remoteNodeInfo.crowdLoaded),
    };
  }

  return {
    createWebRtcOfferCode,
    applyWebRtcAnswerCode,
    connectWebSocket,
    disconnect,
    sendPartnerObs,
    sendPartnerWorldSync,
    sendPartnerCommand,
    sendPartnerDirective,
    sendPartnerChat,
    restorePartnerMemories,
    getLatestPartnerResult: () => (connected && remoteNodeInfo.partnerLoaded ? latestPartnerResult : null),
    getLatestCloudFullPose: () => (connected && remoteNodeInfo.partnerLoaded ? latestCloudFullPose : null),
    isPartnerOffloadActive: () => connected && Boolean(remoteNodeInfo.partnerLoaded),
    isCrowdOffloadActive: () => connected && Boolean(remoteNodeInfo.crowdLoaded),
    queueCrowdObs,
    flushCrowdBatch,
    getCrowdDecision,
    getStatus,
    _injectIncomingForTest: handleIncoming,
    _setConnectedMockForTest(info) {
      connected = true; transportKind = 'mock';
      remoteNodeInfo = { ...remoteNodeInfo, ...info };
      notify();
    },
  };
}
