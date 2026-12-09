/**
 * Google Colab Pro High-RAM CPU #5 — Dedicated Large Japanese LLM Brain (Qwen2.5-14B / 32B, 51 GB RAM / 8 Xeon vCPU!)
 *
 * Completely decouples heavy Japanese LLM reasoning from CPU #1's 20Hz MoE motor control,
 * and translates natural player Japanese speech ("ここにきて", "一緒について来い", "車に乗って",
 * "前の森を偵察して", "全員で守って", "杉ノ郷へ行こう", "そこで待ってて" etc.) into:
 *   1. Natural contextual Japanese reply (`speechJp`)
 *   2. Structured autonomous multi-NPC behavioral directives (`action`, `targetScope`, `targetX`, `targetZ`, `landmark`, `commandMode`)
 *      dispatched LIVE to BOTH Sole Partner「アイラ・GOD」(CPU #1) AND the Smart Citizen Squad (CPU #2 / local)!
 */

import { VILLAGE } from '../villageData.js';
import { NULL_EREA } from '../airshipData.js';

const STORAGE_CPU5_URL_KEY = 'terreno_colab_cpu5_llm_ws_url_v1';

export const LANDMARK_COORDS = {
  HOME: { x: 1.5, z: 4.5, nameJp: '自宅NARROW-50' },
  VILLAGE: { x: VILLAGE.centerX, z: VILLAGE.centerZ, nameJp: '杉ノ郷' },
  NULL_EREA: { x: NULL_EREA.originX - 45.0, z: NULL_EREA.originZ, nameJp: 'NULL基地・サイロ40' },
};

export function normalizeLlmWsUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('https://')) s = 'wss://' + s.slice(8);
  else if (s.startsWith('http://')) s = 'ws://' + s.slice(7);
  else if (!s.startsWith('wss://') && !s.startsWith('ws://')) s = 'wss://' + s;
  return s;
}

/**
 * Built-in Zero-Latency Japanese Natural-Language Intent Parser (Fallback when CPU #5 is offline
 * or immediate safety augmentation alongside Qwen2.5-14B/32B structured output).
 */
export function parseJapaneseNpcDirective(textJp, worldCtx = {}) {
  const txt = String(textJp || '').trim();
  const px = Number(worldCtx.playerX || 0);
  const pz = Number(worldCtx.playerZ || 0);
  const pyaw = Number(worldCtx.playerYaw || 0);
  const fx = -Math.sin(pyaw);
  const fz = -Math.cos(pyaw);

  const mentionsCrowd = /みんな|全員|市民|みんなも|仲間|みんな来て|小隊|連中|人たち|NPC/.test(txt);
  const targetScope = mentionsCrowd ? 'ALL_SMART' : 'PARTNER_AND_NEARBY';

  // Priority-ordered natural Japanese command matching
  if (/ここに来|ここにき|こっち来|こっちき|こっちおいで|おいで|集合|集まれ|寄って/.test(txt)) {
    return {
      action: 'COME_HERE',
      commandMode: 'FOLLOW',
      targetScope: /集合|集まれ|みんな/.test(txt) ? 'ALL_SMART' : targetScope,
      targetX: px + fx * 2.2,
      targetZ: pz + fz * 2.2,
      rallyCitizens: true,
      speechJp: /みんな|集合|集まれ/.test(txt)
        ? '了解！みんなに集合合図を出したよ、今すぐそっちへ駆けつける！'
        : '了解！今すぐそっちへ行くよ、ちょっと待ってて！',
      stateJp: '🏃 プレイヤーの元へ急行中',
    };
  }
  if (/ついて来|ついてき|一緒に行|一緒に来|同行|後ろから|着いて/.test(txt)) {
    return {
      action: 'FOLLOW_ME',
      commandMode: 'FOLLOW',
      targetScope,
      targetX: px,
      targetZ: pz,
      rallyCitizens: mentionsCrowd || /みんな|一緒/.test(txt),
      speechJp: mentionsCrowd
        ? 'オッケー！近くの賢い仲間たちにも声をかけたよ、全員でついて行くね！'
        : '任せて！ぴったり後ろについて行くよ、どこまでも一緒に行こう！',
      stateJp: '🤝 同行追従中',
    };
  }
  if (/車に乗|乗り込|乗って|キャンプカーに入|同乗/.test(txt)) {
    return {
      action: 'BOARD_VEHICLE',
      commandMode: 'FOLLOW',
      targetScope,
      targetX: px,
      targetZ: pz,
      rallyCitizens: mentionsCrowd,
      speechJp: 'やった、ドライブだね！今すぐ車に乗り込むよ！',
      stateJp: '🚐 車両へ乗車中',
    };
  }
  if (/降りて|車から出|降車/.test(txt)) {
    return {
      action: 'EXIT_VEHICLE',
      commandMode: 'FOLLOW',
      targetScope,
      targetX: px + 3.0,
      targetZ: pz + 2.0,
      rallyCitizens: mentionsCrowd,
      speechJp: '了解、車から降りて周囲を展開するね！',
      stateJp: '🚶 降車して展開中',
    };
  }
  if (/自宅|家に戻|家に帰|ホーム|NARROW/.test(txt)) {
    const lm = LANDMARK_COORDS.HOME;
    return {
      action: 'GOTO_LANDMARK',
      commandMode: 'SCOUT',
      landmark: 'HOME',
      targetScope,
      targetX: lm.x,
      targetZ: lm.z,
      rallyCitizens: mentionsCrowd,
      speechJp: `了解！${lm.nameJp}へ向かって先導するよ、ついて来て！`,
      stateJp: `🧭 ${lm.nameJp}へ移動中`,
    };
  }
  if (/杉ノ郷|村に行|村へ|市場/.test(txt)) {
    const lm = LANDMARK_COORDS.VILLAGE;
    return {
      action: 'GOTO_LANDMARK',
      commandMode: 'SCOUT',
      landmark: 'VILLAGE',
      targetScope,
      targetX: lm.x,
      targetZ: lm.z,
      rallyCitizens: mentionsCrowd,
      speechJp: `わかった！${lm.nameJp}へ向かうね、道中の安全も確認しておくよ！`,
      stateJp: `🧭 ${lm.nameJp}へ移動中`,
    };
  }
  if (/NULL|基地|飛行船|サイロ/.test(txt)) {
    const lm = LANDMARK_COORDS.NULL_EREA;
    return {
      action: 'GOTO_LANDMARK',
      commandMode: 'SCOUT',
      landmark: 'NULL_EREA',
      targetScope,
      targetX: lm.x,
      targetZ: lm.z,
      rallyCitizens: mentionsCrowd,
      speechJp: `了解！${lm.nameJp}を目標にセットしたよ、出発しよう！`,
      stateJp: `🧭 ${lm.nameJp}へ移動中`,
    };
  }
  if (/偵察|先行|前を見|探して|調べて|確認して/.test(txt)) {
    return {
      action: 'SCOUT_AHEAD',
      commandMode: 'SCOUT',
      targetScope,
      targetX: px + fx * 38.0,
      targetZ: pz + fz * 38.0,
      rallyCitizens: mentionsCrowd,
      speechJp: '了解！前方を先行偵察して安全ルートと敵・動物の反応を調べてくるね！',
      stateJp: '🧭 前方先行偵察中',
    };
  }
  if (/守って|護衛|カバー|防衛|援護/.test(txt)) {
    return {
      action: 'PROTECT_GUARD',
      commandMode: 'PROTECT',
      targetScope: mentionsCrowd ? 'ALL_SMART' : targetScope,
      targetX: px,
      targetZ: pz,
      rallyCitizens: true,
      speechJp: '任せて！密着護衛陣形に移行する、何があっても絶対に守り抜くよ！',
      stateJp: '🛡️ 密着護衛陣形',
    };
  }
  if (/撃て|倒して|迎撃|攻撃|戦って|追い払/.test(txt)) {
    return {
      action: 'INTERCEPT_THREAT',
      commandMode: 'PROTECT',
      targetScope: 'ALL_SMART',
      targetX: Number(worldCtx.nullFireX ?? (px + fx * 25.0)),
      targetZ: Number(worldCtx.nullFireZ ?? (pz + fz * 25.0)),
      rallyCitizens: true,
      speechJp: '了解！迎撃モード全開、周囲の脅威をクロスファイアで排除する！！',
      stateJp: '⚔️ 脅威迎撃・排除中',
    };
  }
  if (/待って|止まって|待機|動かず|そこで|キャンプ|休憩|休もう/.test(txt)) {
    const isCamp = /キャンプ|休憩|休もう/.test(txt);
    return {
      action: isCamp ? 'CAMP_REST' : 'WAIT_STAY',
      commandMode: 'CAMP',
      targetScope,
      targetX: px + 2.5,
      targetZ: pz + 2.5,
      rallyCitizens: mentionsCrowd,
      speechJp: isCamp
        ? 'いいね、ここでキャンプ設営して一息つこう！周囲の警戒も続けておくね。'
        : 'わかった！ここでしっかり待機して周囲を見張ってるね、呼んだらすぐ行くよ！',
      stateJp: isCamp ? '⛺ キャンプ休憩中' : '🛑 その場で待機警戒中',
    };
  }
  if (/自由行動|解散|散開|戻っていい|パトロール/.test(txt)) {
    return {
      action: 'DISPERSE_PATROL',
      commandMode: 'FOLLOW',
      targetScope: 'ALL_SMART',
      targetX: px,
      targetZ: pz,
      rallyCitizens: false,
      speechJp: '了解！小隊の集合命令を解除して、各自自律パトロールに戻すね！',
      stateJp: '🔄 自律行動へ復帰',
    };
  }

  return {
    action: 'CHAT_ONLY',
    commandMode: null,
    targetScope: 'PARTNER_ONLY',
    targetX: px,
    targetZ: pz,
    rallyCitizens: false,
    speechJp: `「${txt.slice(0, 32)}」だね！了解、何か具体的な指示（「ここにきて」「一緒について来い」「前を偵察して」等）があればすぐ動くよ！`,
    stateJp: null,
  };
}

export function createColabLlmBrainSystem(callbacks = {}) {
  let ws = null;
  let connected = false;
  let connecting = false;
  let currentUrl = '';
  try {
    if (typeof localStorage !== 'undefined') currentUrl = localStorage.getItem(STORAGE_CPU5_URL_KEY) || '';
  } catch { /* ignore */ }

  let rttMs = 0;
  let lastSentAt = 0;
  let totalReplies = 0;
  let lastDirective = null;
  let nodeInfo = {
    deviceName: 'Colab Pro High-RAM CPU #5 (51GB LLM専用)',
    cpuCores: 0,
    ramGb: 0,
    llmName: 'Qwen2.5-14B/32B',
    llmActive: false,
    tokensPerSec: 0,
  };

  function notify() {
    if (typeof callbacks.onStatusChange === 'function') callbacks.onStatusChange(getStatus());
  }

  function handleIncoming(raw) {
    if (typeof raw !== 'string') return;
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'LLM_INFO') {
        nodeInfo = { ...nodeInfo, ...msg };
        notify();
      } else if (msg.type === 'NPC_DIRECTIVE') {
        if (lastSentAt > 0) {
          const dt = Math.max(1, performance.now() - lastSentAt);
          rttMs = rttMs > 0 ? (rttMs * 0.6 + dt * 0.4) : dt;
        }
        totalReplies++;
        lastDirective = msg;
        if (typeof callbacks.onDirective === 'function') callbacks.onDirective(msg);
        notify();
      }
    } catch { /* ignore */ }
  }

  function connect(rawUrl) {
    const wsUrl = normalizeLlmWsUrl(rawUrl);
    if (!wsUrl) throw new Error('Colab CPU #5 (大型LLM専用) の wss:// URL を入力してください');
    disconnect();
    currentUrl = wsUrl;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_CPU5_URL_KEY, wsUrl);
    } catch { /* ignore */ }

    connecting = true;
    notify();
    return new Promise((resolve, reject) => {
      let settled = false;
      const sock = new WebSocket(wsUrl);
      ws = sock;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true; connecting = false;
          try { sock.close(); } catch { /* ignore */ }
          notify();
          reject(new Error('Colab CPU #5 (大型LLM) 接続タイムアウト'));
        }
      }, 10000);
      sock.onopen = () => {
        clearTimeout(timer); connected = true; connecting = false; notify();
        if (!settled) { settled = true; resolve(true); }
      };
      sock.onerror = () => {
        clearTimeout(timer); connected = false; connecting = false; notify();
        if (!settled) { settled = true; reject(new Error('Colab CPU #5 WebSocket接続失敗')); }
      };
      sock.onclose = () => {
        clearTimeout(timer); connected = false; connecting = false; notify();
      };
      sock.onmessage = (ev) => handleIncoming(ev.data);
    });
  }

  function disconnect() {
    connected = false; connecting = false;
    if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; }
    notify();
  }

  function sendPlayerCommand(textJp, worldSummary = {}) {
    const clean = String(textJp || '').trim();
    if (!clean || !connected || !ws || ws.readyState !== 1) return false;
    lastSentAt = performance.now();
    try {
      ws.send(JSON.stringify({
        type: 'PLAYER_VOICE_CMD',
        textJp: clean.slice(0, 240),
        ...worldSummary,
      }));
      return true;
    } catch {
      return false;
    }
  }

  function restoreMemories(memories = []) {
    if (!connected || !ws || ws.readyState !== 1 || !Array.isArray(memories) || memories.length === 0) return false;
    try {
      ws.send(JSON.stringify({
        type: 'RESTORE_MEMORIES',
        memories: memories.slice(-120).map((s) => String(s || '').slice(0, 120)),
      }));
      return true;
    } catch {
      return false;
    }
  }

  function getStatus() {
    return {
      connected,
      connecting,
      url: currentUrl,
      rttMs: Math.round(rttMs),
      totalReplies,
      lastDirective,
      nodeInfo: { ...nodeInfo },
    };
  }

  return {
    connect,
    disconnect,
    sendPlayerCommand,
    restoreMemories,
    getStatus,
    dispose: disconnect,
    _injectIncomingForTest: handleIncoming,
  };
}
