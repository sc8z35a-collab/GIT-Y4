/**
 * POCO F7 — Persistent World & AI Memory Vault (IndexedDB + localStorage fallback)
 *
 * Google Colab sessions are ephemeral (RAM resets when a session closes).
 * This vault stores Partner「アイラ」's episodic memories, trust, command state,
 * community reputations, player checkpoint, and saved CPU #1-#5 URLs permanently on POCO F7,
 * and automatically uploads/restores them whenever Colab reconnects!
 */

const DB_NAME = 'terreno_poco_memory_vault_v1';
const STORE_NAME = 'snapshots';
const KEY_MAIN = 'world_ai_vault';
const LS_FALLBACK_KEY = 'terreno_poco_memory_vault_ls_v1';

function createDefaultVault() {
  return {
    version: 1,
    updatedAt: 0,
    totalSaves: 0,
    partner: {
      trust: 78,
      commandMode: 'FOLLOW',
      lastSpeechJp: '',
      episodicMemories: [], // max 250 lines synced to CPU #5 / CPU #1!
    },
    player: {
      x: 1.62, y: 0.0, z: 6.25, yaw: 2.9, pitch: -0.04,
      drivingVehicle: '',
    },
    clusterUrls: {
      cpu1: '', cpu2: '', cpu3: '', cpu4: '', cpu5: '',
    },
    recordings: [],
  };
}

export function createPocoMemoryVault() {
  let vault = createDefaultVault();
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function load() {
    const db = await openDb();
    if (db) {
      const fromIdb = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(KEY_MAIN);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (fromIdb && typeof fromIdb === 'object') {
        vault = mergeVault(createDefaultVault(), fromIdb);
        return vault;
      }
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(LS_FALLBACK_KEY);
        if (raw) vault = mergeVault(createDefaultVault(), JSON.parse(raw));
      }
    } catch { /* ignore */ }
    return vault;
  }

  function mergeVault(base, incoming) {
    return {
      ...base,
      ...incoming,
      partner: {
        ...base.partner,
        ...(incoming.partner || {}),
        episodicMemories: Array.isArray(incoming.partner?.episodicMemories)
          ? incoming.partner.episodicMemories.slice(-250)
          : base.partner.episodicMemories,
      },
      player: { ...base.player, ...(incoming.player || {}) },
      clusterUrls: { ...base.clusterUrls, ...(incoming.clusterUrls || {}) },
      recordings: Array.isArray(incoming.recordings) ? incoming.recordings.slice(-40) : base.recordings,
    };
  }

  async function save() {
    vault.updatedAt = Date.now();
    vault.totalSaves = (vault.totalSaves || 0) + 1;
    const clone = JSON.parse(JSON.stringify(vault));
    const db = await openDb();
    if (db) {
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(clone, KEY_MAIN);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      });
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(clone));
      }
    } catch { /* ignore */ }
    return clone;
  }

  function recordEpisode(line) {
    const clean = String(line || '').trim().slice(0, 110);
    if (!clean) return;
    const list = vault.partner.episodicMemories;
    if (list.length > 0 && list[list.length - 1] === clean) return;
    list.push(clean);
    if (list.length > 250) list.splice(0, list.length - 250);
  }

  function ingestHudSnapshot(snap) {
    if (!snap) return;
    if (snap.player && Number.isFinite(snap.player.x)) {
      vault.player.x = Number(snap.player.x);
      vault.player.y = Number(snap.player.y || 0);
      vault.player.z = Number(snap.player.z);
      vault.player.yaw = Number(snap.player.yaw || 0);
      vault.player.pitch = Number(snap.player.pitch || 0);
      vault.player.drivingVehicle = String(snap.driving || '');
    }
    if (snap.partner) {
      if (Number.isFinite(snap.partner.trust)) vault.partner.trust = snap.partner.trust;
      if (snap.partner.commandMode) vault.partner.commandMode = snap.partner.commandMode;
      if (snap.partner.speechJp && snap.partner.speechJp !== vault.partner.lastSpeechJp) {
        vault.partner.lastSpeechJp = snap.partner.speechJp;
        recordEpisode(`アイラ:${snap.partner.speechJp.slice(0, 60)}`);
      }
    }
  }

  function setClusterUrls(urls) {
    if (!urls) return;
    for (const k of ['cpu1', 'cpu2', 'cpu3', 'cpu4', 'cpu5']) {
      if (typeof urls[k] === 'string') vault.clusterUrls[k] = urls[k].trim();
    }
  }

  function recordVoiceCommand(textJp) {
    const clean = String(textJp || '').trim();
    if (clean) recordEpisode(`プレイヤー:${clean.slice(0, 50)}`);
  }

  function exportJson() {
    return JSON.stringify(vault, null, 2);
  }

  async function importJson(rawText) {
    const parsed = JSON.parse(String(rawText || '{}'));
    vault = mergeVault(createDefaultVault(), parsed);
    await save();
    return vault;
  }

  function buildRestorePayload() {
    return {
      partnerTrust: vault.partner.trust,
      partnerCommandMode: vault.partner.commandMode,
      episodicMemories: vault.partner.episodicMemories.slice(-80),
      playerCheckpoint: { ...vault.player },
    };
  }

  return {
    load,
    save,
    ingestHudSnapshot,
    recordEpisode,
    recordVoiceCommand,
    setClusterUrls,
    buildRestorePayload,
    exportJson,
    importJson,
    getVault: () => vault,
    getStats: () => ({
      updatedAt: vault.updatedAt,
      totalSaves: vault.totalSaves,
      memoryCount: vault.partner.episodicMemories.length,
      trust: vault.partner.trust,
    }),
  };
}
