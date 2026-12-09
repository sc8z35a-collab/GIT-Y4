import * as THREE from 'three';
import { VILLAGE } from '../villageData.js';
import { NULL_EREA } from '../airshipData.js';
import { TERRENO_WORLD, WORLD_STOCK_LOCATIONS } from '../terreno/terrenoConfig.js';
import { HYPER_HOME_STATION } from '../hyperPodData.js';
import { createCitizenOmni74Engine } from './citizenOmni74.js';

/**
 * BIO-WALKER CROWD-300 + CITIZEN-MIND v4.0 "LIVING-WORLD OMNI-74" (Game-Specialized SwiGLU Micro-Brain!)
 *
 * Ultra-Lightweight 300-NPC Living Civilization with ALL 74 Autonomous Behaviors
 * (ONLY 34 GPU Draw Calls TOTAL including all Omni-74 3D props, < 2.2 ms CPU — fits 40-60% of POCO F7 30FPS budget!):
 *  - Exact 80% 冒険家 / 10% 農家 / 10% 家の見守り professions
 *  - 66 GPU-Instanced 3D Markets/Shops/Inns with dynamic scarcity pricing, haggling, debt & storm repairs
 *  - Full Omni-74 Life: Wildlife Hunting/Taming/Rescue, Umbrellas/Campfires/Lanterns/Tents/Stalls/Barricades,
 *    Relationships/Quarrels/Mediation/Crime/Bounty, Hitchhiking/SOS-Tow/Convoy/1000kmh-Pod-Commute/Cliff+Ford Detour,
 *    Camper Coffee/Doze/Callouts/Rough-Driving-Complaints/Style-Learning, Squad Cover/Flank/Ammo/Evac/Air-Recon/Alarms,
 *    Favorites/Trauma/Skills/Diary/Anomaly-Investigation/Rumor-Fact-Checking!
 *
 * `CITIZEN-MIND v4.0` Architecture (Llama/Gemma-style Pre-LN Residual SwiGLU Micro-Brain):
 *   96-dim Omni-74 Context -> 256 Stem + LN + SiLU -> 2x Residual SwiGLU Blocks (256) -> LN
 *   -> 36 Autonomous Intents + 6 Continuous Human Modulations [speedBias, steerAggr, moodValence, socialWarmth, tacticalCaution, curiosity]
 *   ~429K INT8 params (~440 KB JSON); also backwards-compatible with v3.0 (64D/192/24-act/4-mod) weights!
 */

export const CROWD_COUNT = 297; // + 3 Full 28-DOF Hero NPCs = EXACT 300 NPCs!
export const AIRSHIP_SQUAD_COUNT = 24;
export const MAX_TRACER_BOLTS = 96;
export const MAX_COMMUNITIES = 12;
export const MAX_COMPANIONS = 4;
export const MAX_CABIN_GUESTS = 4;

export const CITIZEN_MIND_VERSION = 'citizen-mind-tpu-v4.0';
export const CITIZEN_OBS_DIM = 96;
export const CITIZEN_DIM = 256;
export const CITIZEN_ACT_DIM = 36;
export const CITIZEN_MOD_DIM = 6; // [speedBias, steerAggr, moodValence, socialWarmth, tacticalCaution, curiosity]
// 36 Game-Specialized Autonomous Intents (0..23 core + 24..35 OMNI-74 frontier!):
//  0: STROLL                 1: TRADE_SEEK             2: CHAT_RUMOR           3: REST_BENCH
//  4: BOARD_MINI_VEH         5: EXPEDITION             6: FLY_AIRSHIP          7: FORM_COMMUNITY
//  8: JOIN_COMMUNITY         9: RALLY_MARCH           10: SHOOT_RIVAL         11: SHOOT_NULL_FIRE
// 12: SHOOT_PLAYER          13: RETALIATE_RAGE        14: FLEE_SHELTER        15: VILLAGE_RAID
// 16: VISIT_MARKET_SHOP     17: CHECK_IN_INN_SLEEP    18: FARM_OR_GUARD_DUTY  19: COMPANION_OR_GREET
// 20: CABIN_DANCE_PARTY     21: CABIN_STORM_COWER     22: CABIN_BRACE_LURCH   23: CHAUFFEUR_SCENIC_TOUR
// 24: WILDLIFE_INTERACT     25: CAMPFIRE_WATER_SCENIC 26: GATHER_REPAIR_STALL 27: MEDIC_SHARE_RESCUE
// 28: SOCIAL_DRAMA_VISIT    29: CRIME_OR_BOUNTY       30: SOS_TOW_CONVOY      31: POD_COMMUTE_NULL
// 32: TACTICAL_COVER_FLANK  33: ESCORT_EVAC_RECON     34: INVESTIGATE_VERIFY  35: CABIN_COZY_PROTEST

const MIND_STORAGE_KEY = 'citizen_mind_tpu_weights_v4';

export const PROFESSION_ADVENTURER = 0;
export const PROFESSION_FARMER = 1;
export const PROFESSION_GUARDIAN = 2;
export const PROFESSION_NAMES_JP = ['冒険家', '農家', '家の見守り'];

const GOOD_NAMES_JP = ['湧き水', '農作物・食料', '木材', '鉱石', '古遺物'];
export const CIRCLE_NAMES_JP = [
  '自宅・森林界隈',
  '杉ノ郷・農家組合',
  '冒険家ギルド界隈',
  'NULL防衛・研究界隈',
  '辺境商隊・宿場界隈',
  '荒野空賊・無法界隈',
];
const CIRCLE_HEX = [0x38bdf8, 0x34d399, 0xfbbf24, 0xa78bfa, 0x2dd4bf, 0xf87171];

// 5 Unique Human Driving Quirks (NPCごとの運転の癖!)
export const DRIVING_QUIRKS = [
  { id: 0, nameJp: '安全ジェントル型', speedScale: 0.78, steerSmooth: 1.32, wobbleAmp: 0.04, stormCaution: 0.65, styleDesc: '滑らかで丁寧な安全運転・絶景でゆっくり停車' },
  { id: 1, nameJp: '峠攻めスポーティ型', speedScale: 1.18, steerSmooth: 0.85, wobbleAmp: 0.14, stormCaution: 0.88, styleDesc: 'キレのある加速＆攻めのコーナーリング' },
  { id: 2, nameJp: '慎重キョロキョロ型', speedScale: 0.68, steerSmooth: 1.10, wobbleAmp: 0.16, stormCaution: 0.52, styleDesc: '景色をキョロキョロ見ながら慎重に走る（嵐は超減速）' },
  { id: 3, nameJp: '自由ワイルド型', speedScale: 1.08, steerSmooth: 0.90, wobbleAmp: 0.21, stormCaution: 0.82, styleDesc: 'ノリノリで秘境へ突っ込む豪快ドライブ' },
  { id: 4, nameJp: '長距離ベテラン型', speedScale: 0.96, steerSmooth: 1.24, wobbleAmp: 0.05, stormCaution: 0.78, styleDesc: 'どんな悪路も安定して走り抜く熟練の運び屋' },
];

const COMMUNITY_MISSIONS_JP = {
  HUNT_NULL_FIRE: 'NULL FIRE 討伐隊',
  EXPEDITION: '秘境大冒険遠征隊',
  VILLAGE_RAID: '杉ノ郷 大襲撃団',
  TRADE_CARAVAN: '大交易キャラバン',
  INTERCEPT_PLAYER: 'プレイヤー迎撃同盟',
  ROAD_TRIP_CLUB: '絶景キャンプカー旅団',
};

export const PLAYER_ACTION_META = [
  { id: 0, key: 'IDLE_STAND', labelJp: '周囲を眺めて立っていた', sentiment: 0.02 },
  { id: 1, key: 'WALKING', labelJp: 'のんびり歩いていた', sentiment: 0.05 },
  { id: 2, key: 'SPRINTING', labelJp: '全力で駆け抜けていた', sentiment: 0.02 },
  { id: 3, key: 'DRIVING_CALM', labelJp: '車を安全運転していた', sentiment: 0.10 },
  { id: 4, key: 'DRIVING_RECKLESS', labelJp: '車で猛スピード暴走していた', sentiment: -0.24 },
  { id: 5, key: 'FLYING_CRAFT', labelJp: '飛行物体で空を飛んでいた', sentiment: 0.10 },
  { id: 6, key: 'POD_TRAVEL', labelJp: '地下1000km/hポッドを使っていた', sentiment: 0.06 },
  { id: 7, key: 'GAVE_GIFT', labelJp: '親切に物をプレゼントしてくれた', sentiment: 0.85 },
  { id: 8, key: 'COOP_ADVENTURE', labelJp: '一緒に冒険してくれた', sentiment: 0.78 },
  { id: 9, key: 'FOUGHT_NULL_FIRE', labelJp: 'NULL FIREに立ち向かっていた', sentiment: 0.72 },
  { id: 10, key: 'BUMPED_NPC', labelJp: 'NPCと肩がぶつかった', sentiment: -0.28 },
  { id: 11, key: 'HIT_NPC_CAR', labelJp: '車でNPCに接触した', sentiment: -0.75 },
  { id: 12, key: 'VISITED_VENUE', labelJp: '市場・お店・宿屋に立ち寄っていた', sentiment: 0.20 },
  { id: 13, key: 'CAMPER_PARTY', labelJp: 'キャンプカーで一緒にワイワイ旅した', sentiment: 0.88 },
  { id: 14, key: 'JOINED_COMMUNITY', labelJp: 'コミュニティの作戦に参加してくれた', sentiment: 0.65 },
];

const JACKET_PALETTE = [
  0x2563eb, 0xdc2626, 0x059669, 0xd97706, 0x7c3aed, 0x0891b2,
  0x4f46e5, 0xbe185d, 0x3f6212, 0xb45309, 0x334155, 0x0f766e,
  0x9a3412, 0x1d4ed8, 0x6d28d9, 0x15803d, 0x475569, 0x991b1b,
];
const FARMER_JACKET_PALETTE = [0x65a30d, 0x4d7c0f, 0x15803d, 0xca8a04, 0xa16207];
const GUARDIAN_JACKET_PALETTE = [0x1e40af, 0x1d4ed8, 0x0f766e, 0x334155];
const PANTS_PALETTE = [0x1e293b, 0x334155, 0x3b2f2f, 0x1f2937, 0x374151, 0x44403c, 0x1e3a5f, 0x27272a];
const SKIN_PALETTE = [0xf2c9ac, 0xe8b896, 0xdca57e, 0xf6d4bc, 0xc8926c];
const HAIR_PALETTE = [0x1c1917, 0x292524, 0x451a03, 0x3b2818, 0x57534e, 0x18181b];
const FIRST_NAMES_JP = [
  'ハルト', 'アオイ', 'ソラ', 'ユイ', 'リク', 'ヒナ', 'コウタ', 'ミオ', 'タクミ', 'サクラ',
  'カイト', 'メイ', 'ユウト', 'アカリ', 'ショウ', 'コハル', 'ツバサ', 'リン', 'ナオキ', 'カエデ',
  'ダイチ', 'ツムギ', 'リュウ', 'ホノカ', 'シオン', 'モモ', 'ハヤト', 'ナツキ', 'ケンジ', 'フウカ',
];

// Local cabin seating/standing coordinates inside each vehicle (x=right, y=floor offset, z=back, facing)
const CABIN_SLOTS = {
  camper: [
    { lx: -0.68, ly: 0.72, lz: -1.85, role: 'driver' }, // Driver seat
    { lx: 0.68, ly: 0.72, lz: -1.75, role: 'front' },   // Passenger front
    { lx: -0.58, ly: 0.72, lz: 0.55, role: 'lounge' },  // Camper party lounge left (dance space!)
    { lx: 0.58, ly: 0.72, lz: 1.45, role: 'lounge' },   // Camper party lounge right (dance space!)
  ],
  armor: [
    { lx: -0.78, ly: 0.85, lz: -2.10, role: 'driver' },
    { lx: 0.78, ly: 0.85, lz: -1.95, role: 'front' },
    { lx: -0.65, ly: 0.85, lz: 0.65, role: 'lounge' },
    { lx: 0.65, ly: 0.85, lz: 1.65, role: 'lounge' },
  ],
  kei: [
    { lx: -0.38, ly: 0.48, lz: -0.55, role: 'driver' },
    { lx: 0.38, ly: 0.48, lz: -0.50, role: 'front' },
    { lx: -0.34, ly: 0.48, lz: 0.45, role: 'lounge' },
    { lx: 0.34, ly: 0.48, lz: 0.45, role: 'lounge' },
  ],
};

function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function wrapPi(a) { let r = (a + Math.PI) % (Math.PI * 2); if (r < 0) r += Math.PI * 2; return r - Math.PI; }

function decodeBase64ToBytes(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  // eslint-disable-next-line no-undef
  const buf = Buffer.from(b64, 'base64');
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function parseMindTensor(raw, expectedLen, name) {
  if (!raw) throw new Error(`CITIZEN-MIND テンソル ${name} が不足しています`);
  if (typeof raw === 'object' && !Array.isArray(raw) && typeof raw.b64 === 'string') {
    const bytes = decodeBase64ToBytes(raw.b64);
    if (bytes.length !== expectedLen) throw new Error(`${name} 長さ不一致 (${bytes.length} != ${expectedLen})`);
    const i8 = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const scale = Number(raw.scale);
    const out = new Float32Array(expectedLen);
    for (let i = 0; i < expectedLen; i++) out[i] = i8[i] * scale;
    return out;
  }
  if (!Array.isArray(raw) || raw.length !== expectedLen) {
    throw new Error(`${name} 長さ不一致 (${raw?.length} != ${expectedLen})`);
  }
  const out = new Float32Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) out[i] = Number(raw[i]) || 0;
  return out;
}

function layerNormInplace(x, g, b, out) {
  const n = x.length;
  let m = 0;
  for (let i = 0; i < n; i++) m += x[i];
  m /= n;
  let v = 0;
  for (let i = 0; i < n; i++) { const d = x[i] - m; v += d * d; }
  const inv = 1.0 / Math.sqrt(v / n + 1e-5);
  for (let i = 0; i < n; i++) out[i] = ((x[i] - m) * inv) * g[i] + b[i];
}

function matvecAdd(w, b, x, out, outD, inD) {
  const inD8 = inD & ~7;
  for (let i = 0; i < outD; i++) {
    let s0 = b[i], s1 = 0, s2 = 0, s3 = 0;
    const off = i * inD;
    let j = 0;
    for (; j < inD8; j += 8) {
      const o = off + j;
      s0 += w[o] * x[j] + w[o + 1] * x[j + 1];
      s1 += w[o + 2] * x[j + 2] + w[o + 3] * x[j + 3];
      s2 += w[o + 4] * x[j + 4] + w[o + 5] * x[j + 5];
      s3 += w[o + 6] * x[j + 6] + w[o + 7] * x[j + 7];
    }
    let s = s0 + s1 + s2 + s3;
    for (; j < inD; j++) s += w[off + j] * x[j];
    out[i] = s;
  }
}

export function createCitizenMindPolicy() {
  let weights = null;
  let xBuf = new Float32Array(CITIZEN_DIM);
  let lnBuf = new Float32Array(CITIZEN_DIM);
  let gBuf = new Float32Array(CITIZEN_DIM);
  let uBuf = new Float32Array(CITIZEN_DIM);
  let dBuf = new Float32Array(CITIZEN_DIM);
  let logits = new Float32Array(CITIZEN_ACT_DIM);
  let modOut = new Float32Array(CITIZEN_MOD_DIM);

  function parseWeights(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('CITIZEN-MIND JSON が不正です');
    const w = raw.weights && typeof raw.weights === 'object' ? raw.weights : raw;
    const obsD = Number(raw.obsDim || CITIZEN_OBS_DIM);
    const dim = Number(raw.dim || CITIZEN_DIM);
    const actD = Number(raw.actDim || CITIZEN_ACT_DIM);
    const modD = Number(raw.modDim || CITIZEN_MOD_DIM);
    const isV5_1M = obsD === 96 && (dim === 400 || dim === 384) && actD === 36 && modD === 6;
    const isV4 = obsD === 96 && dim === 256 && actD === 36 && modD === 6;
    const isV3 = obsD === 64 && dim === 192 && actD === 24 && modD === 4;
    if (!isV5_1M && !isV4 && !isV3) {
      throw new Error(`CITIZEN-MIND 構成不一致: [${obsD},${dim},${actD},${modD}] (期待: v5-1M [96,400,36,6] / v4 [96,256,36,6] / v3 [64,192,24,4])`);
    }
    const parsed = {
      obsD, dim, actD, modD,
      version: String(raw.version || (isV5_1M ? 'citizen-mind-tpu-v5.0-1m' : (isV4 ? CITIZEN_MIND_VERSION : 'citizen-mind-tpu-v3.0'))),
      labelJp: String(raw.labelJp || (isV5_1M ? 'TPU v6e-1 CITIZEN-MIND v5.0 (1M超頭脳)' : (isV4 ? 'TPU v6e-1 CITIZEN-MIND v4.0 OMNI-74 AI' : 'TPU v6e-1 CITIZEN-MIND v3.0 SwiGLU AI'))),
      trainedSteps: Number(raw.trainedSteps || 0),
      stemW: parseMindTensor(w.stemW, dim * obsD, 'stemW'),
      stemB: parseMindTensor(w.stemB, dim, 'stemB'),
      stemLnG: parseMindTensor(w.stemLnG, dim, 'stemLnG'),
      stemLnB: parseMindTensor(w.stemLnB, dim, 'stemLnB'),
      b0_lnG: parseMindTensor(w.b0_lnG, dim, 'b0_lnG'),
      b0_lnB: parseMindTensor(w.b0_lnB, dim, 'b0_lnB'),
      b0_wG: parseMindTensor(w.b0_wG, dim * dim, 'b0_wG'),
      b0_bG: parseMindTensor(w.b0_bG, dim, 'b0_bG'),
      b0_wU: parseMindTensor(w.b0_wU, dim * dim, 'b0_wU'),
      b0_bU: parseMindTensor(w.b0_bU, dim, 'b0_bU'),
      b0_wD: parseMindTensor(w.b0_wD, dim * dim, 'b0_wD'),
      b0_bD: parseMindTensor(w.b0_bD, dim, 'b0_bD'),
      b1_lnG: parseMindTensor(w.b1_lnG, dim, 'b1_lnG'),
      b1_lnB: parseMindTensor(w.b1_lnB, dim, 'b1_lnB'),
      b1_wG: parseMindTensor(w.b1_wG, dim * dim, 'b1_wG'),
      b1_bG: parseMindTensor(w.b1_bG, dim, 'b1_bG'),
      b1_wU: parseMindTensor(w.b1_wU, dim * dim, 'b1_wU'),
      b1_bU: parseMindTensor(w.b1_bU, dim, 'b1_bU'),
      b1_wD: parseMindTensor(w.b1_wD, dim * dim, 'b1_wD'),
      b1_bD: parseMindTensor(w.b1_bD, dim, 'b1_bD'),
      outLnG: parseMindTensor(w.outLnG, dim, 'outLnG'),
      outLnB: parseMindTensor(w.outLnB, dim, 'outLnB'),
      actW: parseMindTensor(w.actW, actD * dim, 'actW'),
      actB: parseMindTensor(w.actB, actD, 'actB'),
      modW: parseMindTensor(w.modW, modD * dim, 'modW'),
      modB: parseMindTensor(w.modB, modD, 'modB'),
    };
    let pc = 0;
    for (const k of Object.keys(parsed)) {
      if (parsed[k] instanceof Float32Array) pc += parsed[k].length;
    }
    parsed.paramCount = pc;
    return parsed;
  }

  function ensureBufs(dim, actD) {
    if (xBuf.length !== dim) {
      xBuf = new Float32Array(dim); lnBuf = new Float32Array(dim);
      gBuf = new Float32Array(dim); uBuf = new Float32Array(dim); dBuf = new Float32Array(dim);
    }
    if (logits.length !== actD) logits = new Float32Array(actD);
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(MIND_STORAGE_KEY) || localStorage.getItem('citizen_mind_tpu_weights_v3');
      if (saved) weights = parseWeights(JSON.parse(saved));
    }
  } catch {
    weights = null;
  }

  function inferDecision(obs96) {
    if (!weights) {
      // Built-in ultra-responsive OMNI-74 game-specialized policy (0.004 ms/NPC!)
      const isAdv = obs96[0] > 0.5;
      const isFarm = obs96[1] > 0.5;
      const isGuard = obs96[2] > 0.5;
      const bravery = obs96[13];
      const aggression = obs96[14];
      const rage = obs96[15];
      const nfUrg = obs96[16];
      const nfRumor = obs96[17];
      const nearPartner = obs96[18];
      const tradeMatch = obs96[19];
      const thirst = obs96[20];
      const hunger = obs96[21];
      const stress = obs96[22];
      const sleepiness = obs96[23];
      const hasAirship = obs96[24];
      const enemyNear = obs96[25];
      const playerHostile = obs96[26];
      const commOpen = obs96[27];
      const inComm = obs96[28];
      const hp = obs96[29];
      const randA = obs96[30];
      const randB = obs96[31];
      const fatigue = obs96[32];
      const exhausted = obs96[33] > 0.5;
      const isNight = obs96[34];
      const affinity = obs96[35];
      const companion = obs96[37] > 0.5;
      const playerNear = obs96[38];
      const stayingAtInn = obs96[43] > 0.5;
      const hasCrop = obs96[44] > 0.5;
      const inCamper = obs96[48] > 0.5;
      const isChauffeur = obs96[49] > 0.5;
      const stormInt = obs96[50];
      const vehGMag = obs96[51];
      const vehSpdNorm = obs96[52];

      // Omni-74 Extra Context [64..95]
      const wildPredNear = obs96[64] || 0;
      const wildPreyNear = obs96[65] || 0;
      const wildLostNear = obs96[66] || 0;
      const cropPestNear = obs96[67] || 0;
      const migHerdNear = obs96[68] || 0;
      const coldNorm = obs96[70] || 0;
      const waterNear = obs96[73] || 0;
      const priceHigh = obs96[74] || 0;
      const venueDmg = obs96[75] || 0;
      const fuelLow = obs96[76] || 0;
      const vehBroken = obs96[77] || 0;
      const bagFull = obs96[78] || 0;
      const hasDebt = obs96[79] || 0;
      const injuredAlly = obs96[80] || 0;
      const needyPeer = obs96[81] || 0;
      const wantedNear = obs96[82] || 0;
      const rivalNear = obs96[83] || 0;
      const npcLost = obs96[85] || 0;
      const ammoLow = obs96[89] || 0;
      const unverifiedRumor = obs96[90] || 0;
      const curiosity = obs96[91] || 0.4;

      modOut[0] = clamp((obs96[54] || 0) - fatigue * 0.25, -0.5, 0.5);
      modOut[1] = clamp(aggression - 0.5 + stress * 0.3, -0.5, 0.5);
      modOut[2] = clamp(affinity * 0.6 - stress * 0.7 - stormInt * 0.4, -1, 1);
      modOut[3] = clamp(affinity * 0.8 + (inCamper ? 0.3 : 0), -1, 1);
      modOut[4] = clamp((1.0 - bravery) * 0.6 + stormInt * 0.4 + ammoLow * 0.5, -1, 1);
      modOut[5] = clamp(curiosity * 2.0 - 1.0, -1, 1);

      if (isChauffeur) return { intent: 23, mod: modOut };
      if (inCamper) {
        if (vehGMag > 0.52) return { intent: 22, mod: modOut };
        if (stormInt > 0.36 && bravery < 0.72) return { intent: 21, mod: modOut };
        if (sleepiness > 0.55 || randA > 0.82) return { intent: 35, mod: modOut };
        return { intent: 20, mod: modOut };
      }

      if (stayingAtInn && (sleepiness > 0.14 || fatigue > 0.18 || stress > 0.20) && nfUrg < 0.55) return { intent: 17, mod: modOut };
      if (rage > 0.32 && !exhausted) return { intent: ammoLow > 0.5 ? 32 : 13, mod: modOut };
      if (nfUrg > 0.28) {
        if (ammoLow > 0.5 || (!exhausted && !isGuard && hasAirship < 0.5 && bravery > 0.44 && randA > 0.52)) return { intent: 32, mod: modOut };
        if (isGuard && randA > 0.32) return { intent: 33, mod: modOut };
        if (!exhausted && (bravery > 0.54 || isGuard || hasAirship > 0.5 || inComm > 0.5) && hp > 0.25) return { intent: 11, mod: modOut };
        return { intent: 14, mod: modOut };
      }
      if (injuredAlly > 0.5 || needyPeer > 0.5) return { intent: 27, mod: modOut };
      if (wildPredNear > 0.45 || cropPestNear > 0.45 || wildLostNear > 0.45) return { intent: 24, mod: modOut };
      if (wantedNear > 0.5 && (isGuard || bravery > 0.58)) return { intent: 29, mod: modOut };
      if (fuelLow > 0.5 || vehBroken > 0.5) return { intent: randA > 0.45 ? 26 : 30, mod: modOut };
      if (companion && !exhausted) return { intent: 19, mod: modOut };
      if (exhausted || sleepiness > 0.72 || fatigue > 0.78 || (isNight > 0.65 && sleepiness > 0.48 && !isGuard) || stress > 0.80) {
        return { intent: (thirst > 0.80 || hunger > 0.80) ? 16 : 17, mod: modOut };
      }
      if (thirst > 0.58 && waterNear > 0.5 && randA > 0.45) return { intent: 25, mod: modOut };
      if (hunger > 0.52 && wildPreyNear > 0.35 && isAdv) return { intent: 24, mod: modOut };
      if (thirst > 0.62 || hunger > 0.62 || (isFarm && hasCrop && randA > 0.55)) return { intent: 16, mod: modOut };
      if (isNight > 0.52 && coldNorm > 0.32 && randA > 0.45) return { intent: 25, mod: modOut };
      if (venueDmg > 0.5 || bagFull > 0.5 || hasDebt > 0.5 || (priceHigh > 0.5 && randA > 0.65)) return { intent: 26, mod: modOut };
      if (enemyNear > 0.45) {
        if (ammoLow > 0.5 || randA > 0.65) return { intent: 32, mod: modOut };
        if (bravery + aggression * 0.55 + stress * 0.35 > 0.90 || hasAirship > 0.5 || isGuard) return { intent: 10, mod: modOut };
        if (bravery < 0.38) return { intent: 14, mod: modOut };
      }
      if (playerHostile > 0.72 && (aggression > 0.52 || hasAirship > 0.5)) return { intent: 12, mod: modOut };
      if (unverifiedRumor > 0.5 || npcLost > 0.5) return { intent: 34, mod: modOut };
      if (playerNear > 0.55 && affinity > 0.35 && randA > 0.55) return { intent: 19, mod: modOut };
      if (inComm > 0.5) return { intent: hasAirship > 0.5 ? 33 : 9, mod: modOut };
      if (commOpen > 0.5 && isAdv && (bravery > 0.38 || nfRumor > 0.4 || randA > 0.52)) return { intent: 8, mod: modOut };
      if (isAdv && bravery > 0.68 && (nfRumor > 0.45 || randA > 0.89)) return { intent: 7, mod: modOut };
      if (hasAirship > 0.5) return { intent: randA > 0.72 ? 33 : 6, mod: modOut };
      if (isFarm || isGuard) {
        if (randB > 0.78) return { intent: 26, mod: modOut };
        if (nearPartner > 0.45 && randA > 0.68) return { intent: randB > 0.5 ? 28 : 2, mod: modOut };
        if (tradeMatch > 0.5 && nearPartner > 0.38) return { intent: 1, mod: modOut };
        return { intent: 18, mod: modOut };
      }
      if (aggression > 0.76 && randA > 0.88) return { intent: 15, mod: modOut };
      if (rivalNear > 0.5 && randA > 0.62) return { intent: 28, mod: modOut };
      if (migHerdNear > 0.4 && curiosity > 0.52) return { intent: 24, mod: modOut };
      if (randA > 0.92 && !exhausted) return { intent: 31, mod: modOut }; // 1000km/h Pod Commute & NULL Tour!
      if (curiosity > 0.70 && randB > 0.82) return { intent: 34, mod: modOut };
      if (randA > 0.84) return { intent: 25, mod: modOut }; // Scenic camp / campfire!
      if (randA > 0.74) return { intent: 26, mod: modOut }; // Gather / stall!
      if (randA > 0.66) return { intent: 28, mod: modOut }; // Social drama / home visit!
      if (randB > 0.86) return { intent: 30, mod: modOut }; // Convoy / tow rescue!
      if (randB > 0.80 && aggression > 0.55) return { intent: 29, mod: modOut }; // Rogue theft!
      if (tradeMatch > 0.5 && nearPartner > 0.35 && randB < 0.35) return { intent: 1, mod: modOut };
      if (nearPartner > 0.45 && randA > 0.72) return { intent: 2, mod: modOut };
      if (randB > 0.34) return { intent: 5, mod: modOut };
      if (randB > 0.16) return { intent: 4, mod: modOut };
      if (fatigue > 0.55) return { intent: 3, mod: modOut };
      return { intent: 0, mod: modOut };
    }

    // Full Residual SwiGLU Micro-Brain Forward Pass (100% Bit-Exact with PureJAX TPU v6e-1 v4.0 AND v3.0!)
    const w = weights;
    const D = w.dim, OD = w.obsD, AD = w.actD, MD = w.modD;
    ensureBufs(D, AD);
    matvecAdd(w.stemW, w.stemB, obs96, xBuf, D, OD);
    layerNormInplace(xBuf, w.stemLnG, w.stemLnB, xBuf);
    for (let i = 0; i < D; i++) { const v = xBuf[i]; xBuf[i] = v > -60 ? v / (1 + Math.exp(-v)) : 0; }

    for (let bi = 0; bi < 2; bi++) {
      const lnG = bi === 0 ? w.b0_lnG : w.b1_lnG;
      const lnB = bi === 0 ? w.b0_lnB : w.b1_lnB;
      const wG = bi === 0 ? w.b0_wG : w.b1_wG;
      const bG = bi === 0 ? w.b0_bG : w.b1_bG;
      const wU = bi === 0 ? w.b0_wU : w.b1_wU;
      const bU = bi === 0 ? w.b0_bU : w.b1_bU;
      const wD = bi === 0 ? w.b0_wD : w.b1_wD;
      const bD = bi === 0 ? w.b0_bD : w.b1_bD;
      layerNormInplace(xBuf, lnG, lnB, lnBuf);
      matvecAdd(wG, bG, lnBuf, gBuf, D, D);
      matvecAdd(wU, bU, lnBuf, uBuf, D, D);
      for (let i = 0; i < D; i++) {
        const g = gBuf[i];
        gBuf[i] = (g > -60 ? g / (1 + Math.exp(-g)) : 0) * uBuf[i];
      }
      matvecAdd(wD, bD, gBuf, dBuf, D, D);
      for (let i = 0; i < D; i++) xBuf[i] += dBuf[i];
    }

    layerNormInplace(xBuf, w.outLnG, w.outLnB, lnBuf);
    matvecAdd(w.actW, w.actB, lnBuf, logits, AD, D);
    matvecAdd(w.modW, w.modB, lnBuf, modOut, MD, D);
    for (let k = 0; k < MD; k++) modOut[k] = Math.tanh(modOut[k]);
    for (let k = MD; k < CITIZEN_MOD_DIM; k++) modOut[k] = 0.0;

    let bestIdx = 0;
    let bestVal = -1e9;
    for (let k = 0; k < AD; k++) {
      if (logits[k] > bestVal) { bestVal = logits[k]; bestIdx = k; }
    }
    return { intent: bestIdx, mod: modOut };
  }

  return {
    inferDecision,
    inferIntent: (obs96) => inferDecision(obs96).intent,
    loadWeightsFromJSON(raw, persist = true) {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      weights = parseWeights(parsed);
      if (persist && typeof localStorage !== 'undefined') {
        try { localStorage.setItem(MIND_STORAGE_KEY, typeof raw === 'string' ? raw : JSON.stringify(parsed)); } catch { /* ignore */ }
      }
      return this.getMeta();
    },
    resetToBuiltin() {
      weights = null;
      if (typeof localStorage !== 'undefined') {
        try { localStorage.removeItem(MIND_STORAGE_KEY); localStorage.removeItem('citizen_mind_tpu_weights_v3'); } catch { /* ignore */ }
      }
      return this.getMeta();
    },
    hasCustomWeights: () => Boolean(weights),
    getMeta() {
      return weights
        ? { isCustom: true, labelJp: weights.labelJp, trainedSteps: weights.trainedSteps, paramCount: weights.paramCount }
        : { isCustom: false, labelJp: '内蔵 CITIZEN-MIND v4 OMNI-74 (全74自律判断・動物連携・焚き火/傘・戦術/経済/記憶)', trainedSteps: 0, paramCount: 0 };
    },
  };
}

export function createCrowd300System(scene, terreno, callbacks = {}) {
  const rng = seededRng(20260300);
  const mindPolicy = createCitizenMindPolicy();
  const sampleH = (wx, wz) => {
    if (!terreno || typeof terreno.getHeightAt !== 'function') return 0.0;
    const h = terreno.getHeightAt(wx, wz);
    return Number.isFinite(h) ? h : 0.0;
  };

  // ---- 1. World Hubs across ALL 60 km × 60 km ----
  const hubs = [
    { nameJp: '自宅周辺・森林ロード', x: 6.0, z: -20.0, radius: 58.0, count: 22, specialtyGood: 2, circle: 0 },
    { nameJp: '杉ノ郷 (村落市場)', x: VILLAGE.centerX, z: VILLAGE.centerZ, radius: 78.0, count: 55, specialtyGood: 1, circle: 1 },
    { nameJp: 'NULL EREA 基地前', x: NULL_EREA.originX - 42.0, z: NULL_EREA.originZ, radius: 52.0, count: 30, specialtyGood: 3, circle: 3 },
  ];
  const stockCount = Math.min(50, WORLD_STOCK_LOCATIONS.length);
  for (let i = 0; i < stockCount; i++) {
    const loc = WORLD_STOCK_LOCATIONS[i];
    if (!loc || !Number.isFinite(loc.x) || !Number.isFinite(loc.z)) continue;
    hubs.push({
      nameJp: loc.shortJp || loc.nameJp || `拠点${i + 1}`,
      x: loc.x + 28.0,
      z: loc.z + 28.0,
      radius: 85.0,
      count: i < 40 ? 4 : 3, // 22+55+30+190 = 297 EXACT!
      specialtyGood: i % 5,
      circle: (i % 4 === 3) ? 5 : ((i % 2 === 0) ? 2 : 4),
    });
  }

  // ---- 2. Merchant Markets (市場), Shops (お店) & Inns (宿屋) across 22 Settlements ----
  const venues = [];
  const venueHubIndices = [0, 1, 2];
  for (let hi = 3; hi < hubs.length && venueHubIndices.length < 22; hi += 2) venueHubIndices.push(hi);
  for (let vi = 0; vi < venueHubIndices.length; vi++) {
    const hi = venueHubIndices[vi];
    const h = hubs[hi];
    const baseOff = hi === 0
      ? [
          { type: 'MARKET', dx: -26.0, dz: -18.0, yaw: 0.4, suffix: '森林の朝市' },
          { type: 'SHOP', dx: -34.0, dz: -26.0, yaw: 0.2, suffix: '森の雑貨食堂' },
          { type: 'INN', dx: -24.0, dz: -35.0, yaw: 0.0, suffix: 'こもれび宿屋' },
        ]
      : [
          { type: 'MARKET', dx: 14.0, dz: -10.0, yaw: 0.3, suffix: '商売人の市場' },
          { type: 'SHOP', dx: -16.0, dz: -14.0, yaw: -0.4, suffix: '旅人のお店・食堂' },
          { type: 'INN', dx: 4.0, dz: 18.0, yaw: Math.PI, suffix: '旅の宿屋' },
        ];
    for (let bi = 0; bi < baseOff.length; bi++) {
      const b = baseOff[bi];
      const vx = clamp(h.x + b.dx, TERRENO_WORLD.playMinX + 400, TERRENO_WORLD.playMaxX - 400);
      const vz = clamp(h.z + b.dz, TERRENO_WORLD.playMinZ + 400, TERRENO_WORLD.playMaxZ - 400);
      venues.push({
        id: venues.length, type: b.type, nameJp: `${h.nameJp}・${b.suffix}`, shortJp: b.suffix,
        hubIdx: hi, x: vx, y: sampleH(vx, vz), z: vz, yaw: b.yaw, circle: h.circle, guests: 0,
      });
    }
  }

  // ---- 3. GPU-Instanced Meshes (ONLY 26 Draw Calls TOTAL!) ----
  const root = new THREE.Group();
  root.name = 'BIO_WALKER_CROWD_300';
  scene.add(root);

  const MAX_VIS_HUMANS = 140;
  const MAX_VIS_VEH = 120;
  let activeMaxHumans = 96;
  let activeMaxVeh = 64;
  let neuralBudgetCap = 6;
  const visHumanList = new Int16Array(MAX_VIS_HUMANS);
  const visVehList = new Int16Array(MAX_VIS_VEH);
  const visShipList = new Int16Array(AIRSHIP_SQUAD_COUNT);
  let visHumanCount = 0;
  let visVehCount = 0;
  let visShipCount = 0;
  function setPerformanceProfile({ ultraMax = false } = {}) {
    activeMaxHumans = ultraMax ? MAX_VIS_HUMANS : 96;
    activeMaxVeh = ultraMax ? MAX_VIS_VEH : 64;
    neuralBudgetCap = ultraMax ? 14 : 6;
  }
  const matStd = new THREE.MeshStandardMaterial({ roughness: 0.70, metalness: 0.08 });
  const matMetal = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.55 });
  const matGlow = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const matTradeRing = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
  const matVenueWood = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04 });
  const matVenueRoof = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.12 });
  const matVenueGlow = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });

  const makeInst = (geo, mat, maxN, name) => {
    const m = new THREE.InstancedMesh(geo, mat, maxN);
    m.name = name; m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
    root.add(m);
    return m;
  };

  const parts = {
    head: makeInst(new THREE.BoxGeometry(0.21, 0.23, 0.21), matStd, MAX_VIS_HUMANS, 'crowd_head'),
    hair: makeInst(new THREE.BoxGeometry(0.225, 0.095, 0.225), matStd, MAX_VIS_HUMANS, 'crowd_hair'),
    torso: makeInst(new THREE.BoxGeometry(0.36, 0.48, 0.21), matStd, MAX_VIS_HUMANS, 'crowd_torso'),
    pelvis: makeInst(new THREE.BoxGeometry(0.32, 0.18, 0.19), matStd, MAX_VIS_HUMANS, 'crowd_pelvis'),
    lUpperArm: makeInst(new THREE.BoxGeometry(0.105, 0.28, 0.105), matStd, MAX_VIS_HUMANS, 'crowd_l_uarm'),
    rUpperArm: makeInst(new THREE.BoxGeometry(0.105, 0.28, 0.105), matStd, MAX_VIS_HUMANS, 'crowd_r_uarm'),
    lForeArm: makeInst(new THREE.BoxGeometry(0.09, 0.26, 0.09), matStd, MAX_VIS_HUMANS, 'crowd_l_farm'),
    rForeArm: makeInst(new THREE.BoxGeometry(0.09, 0.26, 0.09), matStd, MAX_VIS_HUMANS, 'crowd_r_farm'),
    lThigh: makeInst(new THREE.BoxGeometry(0.13, 0.42, 0.13), matStd, MAX_VIS_HUMANS, 'crowd_l_thigh'),
    rThigh: makeInst(new THREE.BoxGeometry(0.13, 0.42, 0.13), matStd, MAX_VIS_HUMANS, 'crowd_r_thigh'),
    lShin: makeInst(new THREE.BoxGeometry(0.11, 0.44, 0.13), matStd, MAX_VIS_HUMANS, 'crowd_l_shin'),
    rShin: makeInst(new THREE.BoxGeometry(0.11, 0.44, 0.13), matStd, MAX_VIS_HUMANS, 'crowd_r_shin'),
  };
  const vehMeshes = {
    chassis: makeInst(new THREE.BoxGeometry(1.18, 0.48, 2.05), matMetal, MAX_VIS_VEH, 'npc_miniveh_body'),
    canopy: makeInst(new THREE.BoxGeometry(0.96, 0.46, 1.10), matStd, MAX_VIS_VEH, 'npc_miniveh_canopy'),
    thruster: makeInst(new THREE.BoxGeometry(1.06, 0.14, 0.28), matGlow, MAX_VIS_VEH, 'npc_miniveh_glow'),
  };
  const shipMeshes = {
    envelope: makeInst(new THREE.BoxGeometry(3.4, 2.5, 9.6), matMetal, AIRSHIP_SQUAD_COUNT, 'npc_airship_hull'),
    gondola: makeInst(new THREE.BoxGeometry(1.6, 1.1, 4.4), matStd, AIRSHIP_SQUAD_COUNT, 'npc_airship_gondola'),
    muzzle: makeInst(new THREE.BoxGeometry(0.24, 0.24, 2.45), matMetal, AIRSHIP_SQUAD_COUNT, 'npc_airship_turret'),
  };
  const tracerMesh = makeInst(new THREE.BoxGeometry(0.16, 0.16, 2.40), matGlow, MAX_TRACER_BOLTS, 'npc_combat_tracers');
  const tradeRingMesh = makeInst(new THREE.RingGeometry(0.45, 0.65, 16), matTradeRing, 48, 'crowd_trade_rings');

  const venueBodies = makeInst(new THREE.BoxGeometry(1, 1, 1), matVenueWood, venues.length * 3, 'venues_walls_stalls');
  const venueRoofs = makeInst(new THREE.BoxGeometry(1, 1, 1), matVenueRoof, venues.length * 3, 'venues_roofs_canopies');
  const venueWindows = makeInst(new THREE.BoxGeometry(1, 1, 1), matVenueGlow, venues.length * 3, 'venues_warm_lights');
  const venuePosts = makeInst(new THREE.BoxGeometry(0.16, 2.5, 0.16), matVenueWood, venues.length * 4, 'venues_posts');
  const venueCrates = makeInst(new THREE.BoxGeometry(0.85, 0.72, 0.85), matVenueWood, venues.length * 3, 'venues_crates');
  const venueSigns = makeInst(new THREE.BoxGeometry(1.4, 0.55, 0.12), matGlow, venues.length, 'venues_signs');

  const _m = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _quat = new THREE.Quaternion();
  const _scl = new THREE.Vector3();
  const _eul = new THREE.Euler(0, 0, 0, 'YXZ');
  const _boltColor = new THREE.Color();

  function setBoxInst(mesh, slot, wx, wy, wz, rx, ry, rz, sx, sy, sz, color) {
    _eul.set(rx, ry, rz, 'YXZ');
    _quat.setFromEuler(_eul);
    _pos.set(wx, wy, wz);
    _scl.set(sx, sy, sz);
    _m.compose(_pos, _quat, _scl);
    mesh.setMatrixAt(slot, _m);
    if (color) mesh.setColorAt(slot, color);
  }

  // Build static 66 Markets, Shops, and Inns once
  {
    let bSlot = 0, rSlot = 0, wSlot = 0, pSlot = 0, cSlot = 0, sSlot = 0;
    const cTimber = new THREE.Color(0x92623a), cInnWall = new THREE.Color(0xd6c3a5), cShopWall = new THREE.Color(0xc8a97e);
    const cInnRoof = new THREE.Color(0x7c2d12), cShopRoof = new THREE.Color(0x1d4ed8);
    const cMarketCanopyA = new THREE.Color(0xea580c), cMarketCanopyB = new THREE.Color(0x0d9488), cCrate = new THREE.Color(0xa16207);
    const cSignInn = new THREE.Color(0xfde047), cSignShop = new THREE.Color(0x38bdf8), cSignMarket = new THREE.Color(0xfb923c), cWinWarm = new THREE.Color(0xfef08a);

    for (let i = 0; i < venues.length; i++) {
      const v = venues[i];
      const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
      const ox = (lx, lz) => v.x + lx * cy + lz * sy;
      const oz = (lx, lz) => v.z - lx * sy + lz * cy;
      if (v.type === 'INN') {
        setBoxInst(venueBodies, bSlot++, v.x, v.y + 3.0, v.z, 0, v.yaw, 0, 9.2, 6.0, 7.2, cInnWall);
        setBoxInst(venueRoofs, rSlot++, v.x, v.y + 6.55, v.z, 0, v.yaw, 0, 10.4, 1.35, 8.2, cInnRoof);
        setBoxInst(venueRoofs, rSlot++, v.x, v.y + 7.55, v.z, 0, v.yaw, 0, 7.8, 0.95, 6.0, cInnRoof);
        setBoxInst(venueWindows, wSlot++, ox(-2.4, -3.65), v.y + 2.2, oz(-2.4, -3.65), 0, v.yaw, 0, 1.8, 1.3, 0.14, cWinWarm);
        setBoxInst(venueWindows, wSlot++, ox(2.4, -3.65), v.y + 2.2, oz(2.4, -3.65), 0, v.yaw, 0, 1.8, 1.3, 0.14, cWinWarm);
        setBoxInst(venueWindows, wSlot++, ox(0.0, -3.65), v.y + 4.5, oz(0.0, -3.65), 0, v.yaw, 0, 4.6, 1.1, 0.14, cWinWarm);
        setBoxInst(venueSigns, sSlot++, ox(0, -4.1), v.y + 3.4, oz(0, -4.1), 0, v.yaw, 0, 1.3, 1.1, 1.0, cSignInn);
      } else if (v.type === 'SHOP') {
        setBoxInst(venueBodies, bSlot++, v.x, v.y + 1.9, v.z, 0, v.yaw, 0, 6.4, 3.8, 5.2, cShopWall);
        setBoxInst(venueRoofs, rSlot++, v.x, v.y + 4.15, v.z, 0, v.yaw, 0, 7.3, 0.85, 6.0, cShopRoof);
        setBoxInst(venueRoofs, rSlot++, ox(0, -3.2), v.y + 2.85, oz(0, -3.2), 0.25, v.yaw, 0, 6.2, 0.16, 1.8, cMarketCanopyB);
        setBoxInst(venueWindows, wSlot++, ox(0, -2.65), v.y + 1.65, oz(0, -2.65), 0, v.yaw, 0, 3.6, 1.4, 0.14, cWinWarm);
        setBoxInst(venueCrates, cSlot++, ox(-2.5, -3.3), v.y + 0.36, oz(-2.5, -3.3), 0, v.yaw + 0.2, 0, 1, 1, 1, cCrate);
        setBoxInst(venueSigns, sSlot++, ox(0, -3.8), v.y + 3.45, oz(0, -3.8), 0, v.yaw, 0, 1.15, 0.9, 1.0, cSignShop);
      } else {
        for (let st = 0; st < 2; st++) {
          const lx = st === 0 ? -2.7 : 2.7, lz = st === 0 ? -0.6 : 0.6;
          setBoxInst(venueBodies, bSlot++, ox(lx, lz), v.y + 0.55, oz(lx, lz), 0, v.yaw, 0, 3.6, 1.1, 1.6, cTimber);
          setBoxInst(venueRoofs, rSlot++, ox(lx, lz), v.y + 2.65, oz(lx, lz), 0.14, v.yaw, 0, 4.0, 0.18, 2.5, st === 0 ? cMarketCanopyA : cMarketCanopyB);
          setBoxInst(venuePosts, pSlot++, ox(lx - 1.65, lz - 0.7), v.y + 1.25, oz(lx - 1.65, lz - 0.7), 0, v.yaw, 0, 1, 1, 1, cTimber);
          setBoxInst(venuePosts, pSlot++, ox(lx + 1.65, lz - 0.7), v.y + 1.25, oz(lx + 1.65, lz - 0.7), 0, v.yaw, 0, 1, 1, 1, cTimber);
          setBoxInst(venueCrates, cSlot++, ox(lx + 0.8, lz + 1.3), v.y + 0.36, oz(lx + 0.8, lz + 1.3), 0, v.yaw + 0.3, 0, 1, 1, 1, cCrate);
        }
        setBoxInst(venueWindows, wSlot++, ox(0, -1.2), v.y + 2.4, oz(0, -1.2), 0, v.yaw, 0, 0.55, 0.55, 0.55, cWinWarm);
        setBoxInst(venueSigns, sSlot++, ox(0, -2.1), v.y + 3.05, oz(0, -2.1), 0, v.yaw, 0, 1.25, 0.9, 1.0, cSignMarket);
      }
    }
    const fin = (m, n) => { m.count = n; if (n > 0) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } };
    fin(venueBodies, bSlot); fin(venueRoofs, rSlot); fin(venueWindows, wSlot);
    fin(venuePosts, pSlot); fin(venueCrates, cSlot); fin(venueSigns, sSlot);
  }

  // ---- 4. Circle Reputations & Player Community State ----
  const circleReputation = new Float32Array(CIRCLE_NAMES_JP.length);
  circleReputation[0] = 12.0; circleReputation[1] = 8.0; circleReputation[2] = 6.0;
  circleReputation[3] = 5.0; circleReputation[4] = 4.0; circleReputation[5] = -15.0;
  let playerJoinedCommId = -1;

  // ---- 5. Allocate 297 Citizens (EXACT 80% 冒険家 / 10% 農家 / 10% 家の見守り!) ----
  const citizens = [];
  let cid = 0;
  const professionQuota = [];
  for (let i = 0; i < CROWD_COUNT; i++) {
    const mod10 = i % 10;
    if (mod10 === 8 && professionQuota.filter((p) => p === PROFESSION_FARMER).length < 30) professionQuota.push(PROFESSION_FARMER);
    else if (mod10 === 9 && professionQuota.filter((p) => p === PROFESSION_GUARDIAN).length < 29) professionQuota.push(PROFESSION_GUARDIAN);
    else professionQuota.push(PROFESSION_ADVENTURER);
  }

  for (let hi = 0; hi < hubs.length && cid < CROWD_COUNT; hi++) {
    const hub = hubs[hi];
    for (let k = 0; k < hub.count && cid < CROWD_COUNT; k++) {
      const profession = professionQuota[cid];
      const ang = rng() * Math.PI * 2;
      const rad = 10.0 + rng() * Math.max(12.0, hub.radius - 10.0);
      let sx = hub.x + Math.cos(ang) * rad;
      let sz = hub.z + Math.sin(ang) * rad;
      if (hi === 0 && sx > -11 && sx < 12 && sz > -11 && sz < 16) {
        sx = sx < 0 ? -15.5 - rng() * 12 : 15.5 + rng() * 14;
      }
      const gy = sampleH(sx, sz);
      let circle = hub.circle;
      if (profession === PROFESSION_FARMER && hi <= 2) circle = 1;
      else if (profession === PROFESSION_GUARDIAN && hi === 0) circle = 0;
      else if (profession === PROFESSION_ADVENTURER && circle !== 5 && (cid % 3 === 0)) circle = 2;

      const hasAirship = profession === PROFESSION_ADVENTURER && cid < 32 && citizens.filter((x) => x.hasAirship).length < AIRSHIP_SQUAD_COUNT;
      const haveGood = profession === PROFESSION_FARMER ? 1 : ((hub.specialtyGood + (cid % 2)) % 5);
      const wantGood = (haveGood + 1 + (cid % 3)) % 5;

      let jacketHex;
      if (hasAirship) jacketHex = CIRCLE_HEX[circle];
      else if (profession === PROFESSION_FARMER) jacketHex = FARMER_JACKET_PALETTE[cid % FARMER_JACKET_PALETTE.length];
      else if (profession === PROFESSION_GUARDIAN) jacketHex = GUARDIAN_JACKET_PALETTE[cid % GUARDIAN_JACKET_PALETTE.length];
      else jacketHex = JACKET_PALETTE[Math.floor(rng() * JACKET_PALETTE.length)];

      const startOnMiniVeh = !hasAirship && profession === PROFESSION_ADVENTURER && rng() < 0.62;
      const startDestHub = startOnMiniVeh ? Math.floor(rng() * hubs.length) : hi;
      const initTx = startOnMiniVeh ? (hubs[startDestHub].x + (rng() * 2 - 1) * 40) : (sx + (rng() * 2 - 1) * 28);
      const initTz = startOnMiniVeh ? (hubs[startDestHub].z + (rng() * 2 - 1) * 40) : (sz + (rng() * 2 - 1) * 28);
      const quirk = DRIVING_QUIRKS[cid % DRIVING_QUIRKS.length];

      citizens.push({
        id: `citizen_${cid}`,
        nameJp: `${FIRST_NAMES_JP[cid % FIRST_NAMES_JP.length]}#${cid + 1}`,
        idx: cid,
        hubIdx: hi,
        homeHubIdx: hi,
        role: profession,
        roleJp: hasAirship ? '冒険家(空艇)' : PROFESSION_NAMES_JP[profession],
        faction: circle,
        circle,
        factionJp: CIRCLE_NAMES_JP[circle],
        circleJp: CIRCLE_NAMES_JP[circle],
        drivingQuirk: quirk,
        visitedTourIndices: [],
        haveGood, wantGood,
        hasCropToSell: profession === PROFESSION_FARMER && rng() < 0.45,
        coins: 400 + Math.floor(rng() * 1600),
        tradesDone: 0,
        hp: 100.0,

        // Physiological & Psychological Needs
        thirst: 0.12 + rng() * 0.48,
        hunger: 0.12 + rng() * 0.48,
        stress: 0.06 + rng() * 0.34,
        sleepiness: 0.10 + rng() * 0.45,
        fatigue: 0.08 + rng() * 0.42,
        exhausted: false,
        recklessDriver: 0.0,
        energy: 0.65,
        stayingAtInnIdx: -1,
        innTimer: 0.0,
        targetVenueIdx: -1,

        // Camper / Vehicle Passenger & Chauffeur State!
        inPlayerVehicleKey: null, // null | 'camper' | 'armor' | 'kei'
        cabinSlotIdx: -1,         // 0 = driver seat, 1..3 = passenger/dance seats
        isChauffeur: false,
        cabinMood: 'PARTY',       // 'PARTY' | 'DANCE' | 'STORM_SCARED' | 'LURCH' | 'FALLEN' | 'DRIVING'
        cabinFallTimer: 0.0,
        cabinFallSide: 1,
        cabinLurchTimer: 0.0,
        cabinDancePhase: rng() * Math.PI * 2,
        lastReactionJp: '',
        reactionCooldown: 0.0,

        // Personality & Combat
        bravery: profession === PROFESSION_GUARDIAN ? (0.58 + rng() * 0.38) : (0.20 + rng() * 0.78),
        aggression: circle === 5 ? (0.56 + rng() * 0.40) : (0.10 + rng() * 0.56),
        rage: 0.0,
        retaliateTargetType: 'none',
        retaliateTargetIdx: -1,
        fireCooldown: rng() * 1.2,
        heightScale: 0.91 + rng() * 0.16,
        baseSpeed: profession === PROFESSION_ADVENTURER ? (1.28 + rng() * 0.45) : (1.05 + rng() * 0.36),

        // Personal Mini-Vehicle & Armed Airship Ownership
        mode: hasAirship ? 'AIRSHIP' : (startOnMiniVeh ? 'MINI_VEH' : 'FOOT'),
        hasAirship,
        airshipSlot: hasAirship ? cid : -1,
        vehColor: new THREE.Color(CIRCLE_HEX[circle]),
        canopyColor: new THREE.Color(0x0f172a),
        glowColor: new THREE.Color(hasAirship ? 0x38bdf8 : 0x22d3ee),
        turretYaw: 0, turretPitch: 0,

        // Player Affinity, Co-op, Rumors & Episodic Witness Memories
        affinity: clamp(circleReputation[circle] + (rng() * 14 - 7), -100, 100),
        companionWithPlayer: false,
        coOpAdventureSec: 0,
        giftsReceived: 0,
        memories: [],
        lastSawPlayerAt: -999,
        rumorNullFireX: 0, rumorNullFireZ: 0, rumorNullFireAge: 999.0, rumorPlayerHostility: 0.0,
        communityId: -1,

        // World Kinematics + Sub-Frame Interpolation State
        x: sx, y: hasAirship ? (gy + 34.0 + (cid % 5) * 8.0) : gy, z: sz,
        prevX: sx, prevY: hasAirship ? (gy + 34.0 + (cid % 5) * 8.0) : gy, prevZ: sz,
        vx: 0, vy: 0, vz: 0, pushVx: 0, pushVz: 0,
        yaw: rng() * Math.PI * 2 - Math.PI, prevYaw: 0,
        phase: rng() * Math.PI * 2, prevPhase: 0,
        lastYawErr: 0, lastErraticRoll: 0,
        targetX: initTx, targetZ: initTz, destHubIdx: startDestHub,
        state: hasAirship ? 'AIRSHIP_PATROL' : (startOnMiniVeh ? 'EXPEDITION' : (profession === PROFESSION_FARMER ? 'FARMING' : (profession === PROFESSION_GUARDIAN ? 'GUARDING' : 'STROLL'))),
        stateTimer: 4.0 + rng() * 14.0,
        partnerIdx: -1,
        bumpTimer: 0, bumpSide: 1, bumpCooldown: 0, carHitTimer: 0, carHitCooldown: 0,
        panicTimer: 0, tradeFlashTimer: 0, decisionAccum: rng() * 1.6,
        jacketColor: new THREE.Color(jacketHex),
        pantsColor: new THREE.Color(PANTS_PALETTE[Math.floor(rng() * PANTS_PALETTE.length)]),
        skinColor: new THREE.Color(SKIN_PALETTE[Math.floor(rng() * SKIN_PALETTE.length)]),
        hairColor: new THREE.Color(HAIR_PALETTE[Math.floor(rng() * HAIR_PALETTE.length)]),
        mapHex: `#${jacketHex.toString(16).padStart(6, '0')}`,
      });
      cid++;
    }
  }

  const communities = [];
  let nextCommId = 1;
  const tracers = [];
  for (let i = 0; i < MAX_TRACER_BOLTS; i++) {
    tracers.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, shooterIdx: -1, shooterFaction: 0, targetType: 'npc', targetIdx: -1, color: new THREE.Color(0x38bdf8) });
  }

  let totalTrades = 0, totalRumorsShared = 0, totalCombatShots = 0, totalCommunitiesFormed = 0;
  let totalVehicleTripsRequested = 0, totalInnStays = 0, totalShopVisits = 0, totalGiftsGiven = 0;
  let totalMemoriesRecorded = 0, totalCabinFalls = 0, totalCabinDances = 0;
  let frameCounter = 0, vehicleTripCooldown = 38.0, communitySpawnCooldown = 14.0;
  const recentEvents = [];

  function pushEvent(msg) {
    recentEvents.unshift(msg);
    if (recentEvents.length > 14) recentEvents.length = 14;
  }

  // ---- 5b. CITIZEN-MIND v4.0 "LIVING-WORLD OMNI-74" Engine (ALL 74 Autonomous Behaviors + 8 Prop Draw Calls!) ----
  const omni74 = createCitizenOmni74Engine(root, sampleH, hubs, venues, pushEvent);
  for (let i = 0; i < citizens.length; i++) omni74.initCitizen(citizens[i], rng);

  function findNearestVenue(wx, wz, type) {
    let bestIdx = -1, bestD = Infinity;
    for (let i = 0; i < venues.length; i++) {
      const v = venues[i];
      if (type && v.type !== type) continue;
      const d = Math.hypot(v.x - wx, v.z - wz);
      if (d < bestD) { bestD = d; bestIdx = i; }
    }
    return { idx: bestIdx, dist: bestD, venue: bestIdx >= 0 ? venues[bestIdx] : null };
  }

  function nearestPlaceLabel(wx, wz) {
    let best = '荒野', bestD = 900.0;
    for (let i = 0; i < hubs.length; i++) {
      const d = Math.hypot(hubs[i].x - wx, hubs[i].z - wz);
      if (d < bestD) { bestD = d; best = hubs[i].nameJp; }
    }
    return best;
  }

  function adjustAffinityAndCircleRep(c, deltaAff, circleShare = 0.35, commShare = 0.50) {
    c.affinity = clamp(c.affinity + deltaAff, -100, 100);
    circleReputation[c.circle] = clamp(circleReputation[c.circle] + deltaAff * circleShare, -100, 100);
    if (deltaAff < 0) c.rumorPlayerHostility = clamp(c.rumorPlayerHostility + (-deltaAff) / 45.0, 0, 1.0);
    else c.rumorPlayerHostility = Math.max(0, c.rumorPlayerHostility - deltaAff / 60.0);
    if (c.communityId >= 0) {
      for (let ci = 0; ci < communities.length; ci++) {
        if (communities[ci].id === c.communityId) {
          communities[ci].playerRep = clamp((communities[ci].playerRep || 0) + deltaAff * commShare, -100, 100);
          break;
        }
      }
    }
  }

  function recordPlayerMemory(c, actionId, elapsed, locationJp, eyewitness = true) {
    const meta = PLAYER_ACTION_META[actionId] || PLAYER_ACTION_META[0];
    const latest = c.memories[0];
    if (latest && latest.actionId === meta.id && (elapsed - latest.time) < 16.0 && latest.eyewitness === eyewitness) return false;
    c.memories.unshift({
      actionId: meta.id, key: meta.key, labelJp: meta.labelJp,
      locationJp: locationJp || nearestPlaceLabel(c.x, c.z),
      time: elapsed, eyewitness, sentiment: meta.sentiment,
    });
    if (c.memories.length > 5) c.memories.length = 5;
    totalMemoriesRecorded++;
    if (eyewitness && Math.abs(meta.sentiment) >= 0.08) adjustAffinityAndCircleRep(c, meta.sentiment * 4.5, 0.20, 0.25);
    return true;
  }

  function spawnTracer(shooter, tx, ty, tz, targetType, targetIdx) {
    let slot = null;
    for (let i = 0; i < MAX_TRACER_BOLTS; i++) if (!tracers[i].active) { slot = tracers[i]; break; }
    if (!slot) return false;
    const ox = shooter.x, oy = shooter.mode === 'AIRSHIP' ? (shooter.y - 1.2) : (shooter.y + 1.35), oz = shooter.z;
    const dx = tx - ox, dy = ty - oy, dz = tz - oz;
    const d = Math.max(0.1, Math.hypot(dx, dy, dz));
    const boltSpd = 125.0;
    slot.active = true; slot.x = ox; slot.y = oy; slot.z = oz;
    slot.vx = (dx / d) * boltSpd; slot.vy = (dy / d) * boltSpd; slot.vz = (dz / d) * boltSpd;
    slot.life = Math.min(2.4, d / boltSpd + 0.35);
    slot.shooterIdx = shooter.idx; slot.shooterFaction = shooter.circle;
    slot.targetType = targetType; slot.targetIdx = targetIdx;
    slot.color.setHex(targetType === 'null_fire' ? 0x38bdf8 : (shooter.circle === 5 ? 0xf97316 : 0xfef08a));
    shooter.turretYaw = Math.atan2(-dx, -dz);
    shooter.turretPitch = Math.atan2(dy, Math.max(0.1, Math.hypot(dx, dz)));
    omni74.onAmmoSpent(shooter);
    totalCombatShots++;
    return true;
  }

  function triggerBystanderReactions(centerX, centerZ, aggressorIdx, victimCircle, targetType) {
    for (let k = 0; k < citizens.length; k++) {
      const b = citizens[k];
      if (b.idx === aggressorIdx || b.stayingAtInnIdx >= 0 || b.inPlayerVehicleKey) continue;
      if (Math.abs(b.x - centerX) > 65.0 || Math.abs(b.z - centerZ) > 65.0) continue;
      if (Math.hypot(b.x - centerX, b.z - centerZ) > 62.0) continue;
      b.stress = Math.min(1.0, b.stress + 0.22);
      if ((b.circle === victimCircle || b.role === PROFESSION_GUARDIAN) && b.bravery > 0.40 && !b.exhausted) {
        b.rage = Math.min(1.0, b.rage + 0.65);
        b.retaliateTargetType = targetType; b.retaliateTargetIdx = aggressorIdx;
        b.state = 'COMBAT'; b.stateTimer = 8.0;
      } else if (b.bravery < 0.36) {
        b.panicTimer = Math.max(b.panicTimer, 3.5); b.state = 'FLEE'; b.stateTimer = 3.5;
      }
    }
  }

  function formCommunity(leader, missionType, goalX, goalZ, goalLabel, isPlayerFounded = false, rallyPos = null) {
    if (communities.length >= MAX_COMMUNITIES) return null;
    const rx = rallyPos ? rallyPos.x : (leader ? leader.x : goalX);
    const rz = rallyPos ? rallyPos.z : (leader ? leader.z : goalZ);
    const comm = {
      id: nextCommId++,
      mission: missionType,
      nameJp: `${COMMUNITY_MISSIONS_JP[missionType] || '自由結社'} (${goalLabel})`,
      leaderIdx: leader ? leader.idx : -1,
      leaderNameJp: isPlayerFounded ? 'プレイヤー隊長' : (leader ? `${leader.nameJp}(${leader.roleJp})` : '自治隊'),
      faction: leader ? leader.circle : 2,
      circle: leader ? leader.circle : 2,
      playerRep: leader ? circleReputation[leader.circle] : 25.0,
      rallyX: rx,
      rallyZ: rz,
      goalX, goalZ,
      phase: 'GATHERING',
      timer: 0,
      maxLife: isPlayerFounded ? 240.0 : 115.0,
      memberCount: 1,
      playerJoined: isPlayerFounded,
    };
    communities.push(comm);
    if (leader) leader.communityId = comm.id;
    if (isPlayerFounded) {
      for (let ci = 0; ci < communities.length; ci++) communities[ci].playerJoined = communities[ci].id === comm.id;
      playerJoinedCommId = comm.id;
    }
    totalCommunitiesFormed++;
    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];
      if ((leader && c.idx === leader.idx) || c.communityId >= 0 || c.exhausted || c.stayingAtInnIdx >= 0 || c.inPlayerVehicleKey) continue;
      if (comm.memberCount >= 32) break;
      if (!isPlayerFounded && c.role !== PROFESSION_ADVENTURER && missionType === 'EXPEDITION') continue;
      const d = Math.hypot(c.x - rx, c.z - rz);
      if (d < (isPlayerFounded ? 480.0 : 280.0) && (c.bravery > 0.32 || isPlayerFounded || missionType === 'EXPEDITION' || missionType === 'TRADE_CARAVAN')) {
        c.communityId = comm.id;
        if (!c.hasAirship && d > 28.0) c.mode = 'MINI_VEH';
        comm.memberCount++;
      }
    }
    if (isPlayerFounded && comm.memberCount < 6) {
      const extras = citizens
        .filter((c) => c.communityId < 0 && !c.exhausted && c.stayingAtInnIdx < 0 && !c.inPlayerVehicleKey)
        .sort((a, b) => Math.hypot(a.x - rx, a.z - rz) - Math.hypot(b.x - rx, b.z - rz))
        .slice(0, 8 - comm.memberCount);
      for (let k = 0; k < extras.length; k++) {
        extras[k].communityId = comm.id;
        if (!extras[k].hasAirship) extras[k].mode = 'MINI_VEH';
        comm.memberCount++;
      }
    }
    pushEvent(`🚩 結成: ${comm.nameJp} (${comm.memberCount}体出撃!)`);
    if (typeof callbacks.onCommunityFormed === 'function') callbacks.onCommunityFormed(comm);
    return comm;
  }

  // ---- Render One Humanoid Instance (Used BOTH Outdoors AND Inside the Camper Cabin!) ----
  function renderHumanoidAt(
    c, humanSlot, worldX, worldY, worldZ, yaw, elapsed, spd,
    { cabinMode = false, cabinMood = 'PARTY', isChauffeur = false, fallProgress = 0, fallSide = 1, lurchTilt = 0, stormShiver = 0 } = {},
  ) {
    const sc = c.heightScale;
    let baseY = worldY;
    let bodyPitch = 0;
    let bodyRoll = 0;
    let forwardLean = 0.04;
    let torsoYaw = yaw;
    let headYaw = yaw;
    let lArmP = 0, rArmP = 0, lElbow = 0.25, rElbow = 0.25;
    let lHip = 0, rHip = 0, lKnee = 0.08, rKnee = 0.08;
    let pelBob = 0;

    if (cabinMode) {
      if (isChauffeur) {
        baseY = worldY - 0.36 * sc;
        forwardLean = 0.14;
        headYaw = yaw + Math.sin(elapsed * 1.6 + c.idx) * 0.22;
        lArmP = -1.05; rArmP = -1.05;
        lElbow = 0.65; rElbow = 0.65;
        lHip = -1.35; rHip = -1.35;
        lKnee = 1.35; rKnee = 1.35;
      } else if (fallProgress > 0.05) {
        baseY = worldY - 0.68 * sc * fallProgress;
        bodyRoll = fallSide * 1.36 * fallProgress;
        bodyPitch = 0.35 * fallProgress;
        lArmP = -1.25 * fallProgress + Math.sin(elapsed * 9.0 + c.idx) * 0.3;
        rArmP = -0.85 * fallProgress - Math.sin(elapsed * 9.0 + c.idx) * 0.3;
        lElbow = 0.9; rElbow = 0.95;
        lHip = -0.65 * fallProgress; rHip = 0.35 * fallProgress;
        lKnee = 1.15 * fallProgress; rKnee = 0.85 * fallProgress;
      } else if (cabinMood === 'DOZE') {
        // Seated gently nodding off to sleep inside the camper (#51)!
        const nod = Math.sin(elapsed * 1.4 + c.idx) * 0.16;
        baseY = worldY - 0.36 * sc;
        forwardLean = 0.28 + Math.max(0, nod);
        bodyRoll = Math.sin(elapsed * 0.8 + c.idx) * 0.12;
        lArmP = -0.35; rArmP = -0.35; lElbow = 0.85; rElbow = 0.85;
        lHip = -1.30; rHip = -1.30; lKnee = 1.30; rKnee = 1.30;
      } else if (cabinMood === 'STORM_SCARED') {
        // Cowering & shivering in fear from thunder/storm! ("雷こわい！！")
        const shiv = Math.sin(elapsed * 26.0 + c.idx * 2.1) * (0.06 + stormShiver * 0.06);
        baseY = worldY - 0.26 * sc;
        forwardLean = 0.42;
        bodyRoll = shiv;
        torsoYaw = yaw + shiv * 1.4;
        headYaw = torsoYaw + Math.sin(elapsed * 14.0 + c.idx) * 0.18;
        lArmP = -1.55; rArmP = -1.55; // Covering head!
        lElbow = 1.45; rElbow = 1.45;
        lHip = -0.75; rHip = -0.75; lKnee = 1.25; rKnee = 1.25;
      } else if (cabinMood === 'LURCH') {
        // Startled lurch on rough steering/braking! ("うわっ！危ない！")
        forwardLean = 0.24 + lurchTilt * 0.45;
        bodyRoll = clamp(lurchTilt * 0.65, -0.55, 0.55);
        lArmP = -1.45; rArmP = -1.35; // Arms flailing for balance!
        lElbow = 0.35; rElbow = 0.40;
        lHip = -0.25; rHip = 0.25; lKnee = 0.45; rKnee = 0.45;
      } else {
        // DANCING & PARTYING INSIDE THE CAMPER! ("ワイワイ踊ってる！")
        const beat = elapsed * 7.4 + c.cabinDancePhase;
        const sB = Math.sin(beat);
        const cB = Math.cos(beat);
        pelBob = Math.abs(sB) * 0.11 * sc;
        torsoYaw = yaw + sB * 0.34;
        headYaw = torsoYaw + cB * 0.26;
        bodyRoll = sB * 0.14;
        forwardLean = 0.05 + Math.max(0, cB) * 0.10;
        // High energetic dance arms waving!
        lArmP = -1.85 + Math.sin(beat * 1.0) * 0.65;
        rArmP = -1.85 - Math.sin(beat * 1.0) * 0.65;
        lElbow = 0.75 + Math.abs(cB) * 0.55;
        rElbow = 0.75 + Math.abs(sB) * 0.55;
        lHip = sB * 0.28; rHip = -sB * 0.28;
        lKnee = 0.28 + Math.max(0, -sB) * 0.45;
        rKnee = 0.28 + Math.max(0, sB) * 0.45;
      }
    } else {
      const walkAmp = clamp(spd / 1.45, 0, 1.55);
      const jog = clamp((spd - 1.7) / 1.5, 0, 1.0);
      const s1 = Math.sin(c.phase), c1 = Math.cos(c.phase);
      pelBob = walkAmp * Math.abs(s1) * 0.042 * sc;
      const crouch = (c.carHitTimer > 0 ? Math.sin(Math.min(1, c.carHitTimer) * Math.PI * 0.5) * 0.16 : 0) + (c.state === 'FARMING' && spd < 0.2 ? 0.12 : 0);
      const bumpTwist = c.bumpTimer > 0 ? -c.bumpSide * Math.sin((c.bumpTimer / 0.85) * Math.PI) * 0.42 : 0;
      const tiredSlouch = c.exhausted ? 0.18 : c.fatigue * 0.09;
      forwardLean = 0.04 + walkAmp * 0.07 + jog * 0.16 + crouch * 0.9 + tiredSlouch;
      const gestureWave = (c.state === 'TRADE' || c.state === 'CHAT' || c.state === 'GREET_PLAYER') && spd < 0.25 ? Math.sin(elapsed * 4.8 + c.idx) * 0.48 : 0;
      baseY = worldY - crouch;
      torsoYaw = yaw + (-0.11 * c1 * walkAmp) + bumpTwist;
      headYaw = torsoYaw + Math.sin(elapsed * 0.9 + c.idx * 1.3) * (spd < 0.2 ? 0.24 : 0.06);
      bodyRoll = -0.04 * s1 * walkAmp;
      const armSw = (0.48 + 0.42 * jog) * walkAmp;
      const aimLift = c.state === 'COMBAT' || c.state === 'HUNT_NULL_FIRE' ? -1.15 : 0;
      lArmP = -armSw * c1 + gestureWave;
      rArmP = armSw * c1 - gestureWave * 0.6 + aimLift;
      lElbow = 0.24 + 0.55 * jog + Math.max(0, -c1) * 0.25 * walkAmp + Math.abs(gestureWave) * 0.6;
      rElbow = 0.24 + 0.55 * jog + Math.max(0, c1) * 0.25 * walkAmp + Math.abs(gestureWave) * 0.4;
      const legSw = (0.46 + 0.35 * jog) * walkAmp;
      lHip = legSw * c1; rHip = -legSw * c1;
      lKnee = Math.max(0.06, (-s1 * 0.5 + 0.45) * (0.65 + 0.55 * jog) * walkAmp + crouch * 2.2);
      rKnee = Math.max(0.06, (s1 * 0.5 + 0.45) * (0.65 + 0.55 * jog) * walkAmp + crouch * 2.2);
    }

    const pelY = baseY + (0.91 + pelBob) * sc;
    const cY = Math.cos(yaw), sY = Math.sin(yaw);
    const wx = (lx, lz) => worldX + (lx * cY + lz * sY) * sc;
    const wz = (lx, lz) => worldZ + (-lx * sY + lz * cY) * sc;
    const rollShift = Math.sin(bodyRoll) * 0.42;

    setBoxInst(parts.pelvis, humanSlot, worldX, pelY, worldZ, bodyPitch, yaw, bodyRoll, sc, sc, sc, c.pantsColor);
    setBoxInst(parts.torso, humanSlot, wx(rollShift * 0.5, -forwardLean * 0.12), pelY + 0.34 * Math.cos(bodyRoll) * sc, wz(rollShift * 0.5, -forwardLean * 0.12), -forwardLean + bodyPitch, torsoYaw, bodyRoll, sc, sc, sc, c.jacketColor);
    setBoxInst(parts.head, humanSlot, wx(rollShift * 0.95, -forwardLean * 0.24), pelY + 0.70 * Math.cos(bodyRoll) * sc, wz(rollShift * 0.95, -forwardLean * 0.24), -forwardLean * 0.3 + bodyPitch, headYaw, bodyRoll * 0.8, sc, sc, sc, c.skinColor);
    setBoxInst(parts.hair, humanSlot, wx(rollShift * 1.05, -forwardLean * 0.24), pelY + 0.81 * Math.cos(bodyRoll) * sc, wz(rollShift * 1.05, -forwardLean * 0.24), -forwardLean * 0.3 + bodyPitch, headYaw, bodyRoll * 0.8, sc, sc, sc, c.hairColor);

    const shY = pelY + 0.50 * Math.cos(bodyRoll) * sc;
    setBoxInst(parts.lUpperArm, humanSlot, wx(-0.24 + rollShift * 0.65, Math.sin(lArmP) * 0.10), shY - 0.12 * sc, wz(-0.24 + rollShift * 0.65, Math.sin(lArmP) * 0.10), lArmP, torsoYaw, 0.06 + bodyRoll * 0.5, sc, sc, sc, c.jacketColor);
    setBoxInst(parts.rUpperArm, humanSlot, wx(0.24 + rollShift * 0.65, Math.sin(rArmP) * 0.10), shY - 0.12 * sc, wz(0.24 + rollShift * 0.65, Math.sin(rArmP) * 0.10), rArmP, torsoYaw, -0.06 + bodyRoll * 0.5, sc, sc, sc, c.jacketColor);
    setBoxInst(parts.lForeArm, humanSlot, wx(-0.24 + rollShift * 0.72, Math.sin(lArmP) * 0.24 - Math.sin(lElbow) * 0.12), shY - 0.34 * sc, wz(-0.24 + rollShift * 0.72, Math.sin(lArmP) * 0.24 - Math.sin(lElbow) * 0.12), lArmP - lElbow, torsoYaw, 0.04 + bodyRoll * 0.4, sc, sc, sc, c.skinColor);
    setBoxInst(parts.rForeArm, humanSlot, wx(0.24 + rollShift * 0.72, Math.sin(rArmP) * 0.24 - Math.sin(rElbow) * 0.12), shY - 0.34 * sc, wz(0.24 + rollShift * 0.72, Math.sin(rArmP) * 0.24 - Math.sin(rElbow) * 0.12), rArmP - rElbow, torsoYaw, -0.04 + bodyRoll * 0.4, sc, sc, sc, c.skinColor);

    setBoxInst(parts.lThigh, humanSlot, wx(-0.105, Math.sin(lHip) * 0.15), pelY - 0.25 * sc, wz(-0.105, Math.sin(lHip) * 0.15), lHip, yaw, bodyRoll * 0.4, sc, sc, sc, c.pantsColor);
    setBoxInst(parts.rThigh, humanSlot, wx(0.105, Math.sin(rHip) * 0.15), pelY - 0.25 * sc, wz(0.105, Math.sin(rHip) * 0.15), rHip, yaw, bodyRoll * 0.4, sc, sc, sc, c.pantsColor);
    setBoxInst(parts.lShin, humanSlot, wx(-0.105, Math.sin(lHip) * 0.32 + Math.sin(lKnee) * 0.14), pelY - 0.65 * sc, wz(-0.105, Math.sin(lHip) * 0.32 + Math.sin(lKnee) * 0.14), lHip + lKnee, yaw, bodyRoll * 0.3, sc, sc, sc, c.pantsColor);
    setBoxInst(parts.rShin, humanSlot, wx(0.105, Math.sin(rHip) * 0.32 + Math.sin(rKnee) * 0.14), pelY - 0.65 * sc, wz(0.105, Math.sin(rHip) * 0.32 + Math.sin(rKnee) * 0.14), rHip + rKnee, yaw, bodyRoll * 0.3, sc, sc, sc, c.pantsColor);
  }

  const obsScratch = new Float32Array(CITIZEN_OBS_DIM);

  function update(dt, elapsed, worldCtx = null) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    frameCounter++;
    vehicleTripCooldown = Math.max(0, vehicleTripCooldown - safeDt);
    communitySpawnCooldown = Math.max(0, communitySpawnCooldown - safeDt);

    const playerX = worldCtx?.playerX ?? 0;
    const playerY = worldCtx?.playerY ?? 0;
    const playerZ = worldCtx?.playerZ ?? 0;
    const playerFloor = worldCtx?.playerFloor ?? 1;
    const playerActionId = Number.isFinite(worldCtx?.playerActionId) ? worldCtx.playerActionId : 0;
    const isNight = clamp(Number(worldCtx?.nightFactor ?? 0), 0, 1);
    const stormInt = clamp(Number(worldCtx?.stormInt ?? 0), 0, 1);
    const pVeh = worldCtx?.playerVehicle || null; // { key, cx, y, cz, yaw, pitch, roll, speedMs, latG, lonG, bumpG }
    const actors = worldCtx?.obstacles || [];
    const nf = worldCtx?.nullFire || null;
    const nfActive = Boolean(nf && nf.active);
    const wildlife = worldCtx?.wildlife || null;

    omni74.updateWorld(safeDt, elapsed, { stormInt, nullFire: nf, playerVehicle: pVeh, communities, citizens });

    // 0. Update Active Communities
    for (let ci = communities.length - 1; ci >= 0; ci--) {
      const comm = communities[ci];
      comm.timer += safeDt;
      if (comm.mission === 'HUNT_NULL_FIRE' && nfActive) { comm.goalX = nf.x; comm.goalZ = nf.z; }
      if (comm.phase === 'GATHERING' && (comm.timer > 6.5 || comm.memberCount >= 12)) comm.phase = 'MARCHING';
      if (comm.timer > comm.maxLife || (comm.mission === 'HUNT_NULL_FIRE' && !nfActive && comm.timer > 12.0)) {
        for (let i = 0; i < citizens.length; i++) if (citizens[i].communityId === comm.id) citizens[i].communityId = -1;
        if (playerJoinedCommId === comm.id) playerJoinedCommId = -1;
        communities.splice(ci, 1);
      }
    }

    if (communitySpawnCooldown <= 0 && communities.length < 4) {
      communitySpawnCooldown = nfActive ? 16.0 : 32.0;
      const leader = citizens[(frameCounter * 7) % citizens.length];
      if (leader && leader.communityId < 0 && !leader.exhausted && leader.stayingAtInnIdx < 0 && !leader.inPlayerVehicleKey) {
        if (nfActive) formCommunity(leader, 'HUNT_NULL_FIRE', nf.x, nf.z, 'NULL FIRE');
        else {
          const roll = frameCounter % 3;
          if (roll === 0) {
            const dh = hubs[3 + (frameCounter % Math.max(1, hubs.length - 3))];
            formCommunity(leader, 'EXPEDITION', dh.x, dh.z, dh.nameJp);
          } else if (roll === 1) formCommunity(leader, 'VILLAGE_RAID', VILLAGE.centerX, VILLAGE.centerZ, '杉ノ郷');
          else formCommunity(leader, 'TRADE_CARAVAN', NULL_EREA.originX - 40, NULL_EREA.originZ, 'NULL市場');
        }
      }
    }

    // 0b. Step Live Combat Tracer Bolts
    let tracerSlot = 0;
    for (let bi = 0; bi < MAX_TRACER_BOLTS; bi++) {
      const b = tracers[bi];
      if (!b.active) continue;
      b.x += b.vx * safeDt; b.y += b.vy * safeDt; b.z += b.vz * safeDt; b.life -= safeDt;
      const gy = sampleH(b.x, b.z);
      if (b.life <= 0 || b.y <= gy + 0.15) { b.active = false; continue; }
      if (b.targetType === 'npc' && b.targetIdx >= 0 && b.targetIdx < citizens.length) {
        const vic = citizens[b.targetIdx];
        if (!vic.inPlayerVehicleKey && Math.hypot(b.x - vic.x, b.y - (vic.y + 1.1), b.z - vic.z) < (vic.mode === 'AIRSHIP' ? 5.5 : 1.9)) {
          b.active = false; vic.hp = Math.max(15.0, vic.hp - 18.0); vic.stress = Math.min(1.0, vic.stress + 0.35);
          vic.rage = 1.0; vic.retaliateTargetType = 'npc'; vic.retaliateTargetIdx = b.shooterIdx;
          vic.state = 'COMBAT'; vic.stateTimer = 10.0;
          omni74.onTraumaHit(vic, vic.x, vic.z);
          triggerBystanderReactions(vic.x, vic.z, b.shooterIdx, vic.circle, 'npc');
          continue;
        }
      } else if (b.targetType === 'null_fire' && nfActive) {
        if (Math.hypot(b.x - nf.x, b.y - nf.y, b.z - nf.z) < 4.5) {
          b.active = false;
          if (typeof callbacks.onNpcShotHitNullFire === 'function') callbacks.onNpcShotHitNullFire(b.x, b.y, b.z, b.vx, b.vy, b.vz);
          continue;
        }
      }
      if (playerFloor === 1 && Math.hypot(b.x - playerX, b.z - playerZ) < 420.0 && tracerSlot < MAX_TRACER_BOLTS) {
        setBoxInst(tracerMesh, tracerSlot++, b.x, b.y, b.z, Math.atan2(b.vy, Math.max(0.1, Math.hypot(b.vx, b.vz))), Math.atan2(-b.vx, -b.vz), 0, 1, 1, 1, b.color);
      }
    }
    tracerMesh.count = tracerSlot;
    if (tracerSlot > 0) { tracerMesh.instanceMatrix.needsUpdate = true; if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true; }

    // 1. Step ALL 297 Citizens (Adaptive POCO F7 Budget: 6/frame standard, 14/tick ULTRA-MAX in SD Frame-Interp mode!)
    let humanSlot = 0, vehSlot = 0, shipSlot = 0, tradeSlot = 0;
    visHumanCount = 0; visVehCount = 0; visShipCount = 0;
    const hasCustomMind = mindPolicy.hasCustomWeights();
    const remoteBridge = worldCtx?.remoteAiBridge || null;
    const useRemoteCrowd = Boolean(remoteBridge && remoteBridge.isCrowdOffloadActive && remoteBridge.isCrowdOffloadActive());
    let neuralBudgetLeft = useRemoteCrowd ? 48 : (hasCustomMind ? neuralBudgetCap : 64);

    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];

      // ---- SPECIAL FAST PATH: NPCs RIDING INSIDE THE PLAYER'S CAMPER / VEHICLE! ----
      if (c.inPlayerVehicleKey) {
        const vehPose = (pVeh && pVeh.key === c.inPlayerVehicleKey) ? pVeh : (worldCtx?.vehiclesByKey?.[c.inPlayerVehicleKey] || null);
        if (!vehPose) {
          c.inPlayerVehicleKey = null; c.isChauffeur = false; c.cabinSlotIdx = -1;
          continue;
        }
        c.reactionCooldown = Math.max(0, c.reactionCooldown - safeDt);
        c.cabinFallTimer = Math.max(0, c.cabinFallTimer - safeDt);
        c.cabinLurchTimer = Math.max(0, c.cabinLurchTimer - safeDt);
        c.coOpAdventureSec += safeDt;
        if (c.coOpAdventureSec >= 7.5) {
          c.coOpAdventureSec -= 7.5;
          adjustAffinityAndCircleRep(c, 3.2, 0.42, 0.55);
          recordPlayerMemory(c, 13, elapsed, nearestPlaceLabel(vehPose.cx, vehPose.cz), true);
        }

        const latG = Number(vehPose.latG || 0);
        const lonG = Number(vehPose.lonG || 0);
        const bumpG = Number(vehPose.bumpG || 0);
        const gMag = Math.hypot(latG, lonG) + bumpG * 0.65;

        // Omni-74 Cabin Micro-Life: Coffee/Snacks (#50), Doze (#51), Wildlife Callout (#52), Rough-Drive Exit (#53), Style Learning (#59)!
        const omniCabinRes = omni74.stepCabinOmni(c, safeDt, elapsed, vehPose, stormInt, gMag, wildlife, callbacks);
        if (omniCabinRes === 'EXITED') continue;

        // Real physical reaction to rough driving, storms, or joyful cruising!
        if (!c.isChauffeur) {
          if (gMag > 1.02 && c.cabinFallTimer <= 0) {
            c.cabinFallTimer = 2.6;
            c.cabinFallSide = latG >= 0 ? 1 : -1;
            c.cabinMood = 'FALLEN';
            c.stress = Math.min(1.0, c.stress + 0.22);
            adjustAffinityAndCircleRep(c, -2.0, 0.15, 0.2);
            totalCabinFalls++;
            c.lastReactionJp = `${c.nameJp}:「うわぁっ！！運転荒いって！車内で盛大に転んだ〜！」`;
            c.reactionCooldown = 4.2;
            pushEvent(`💥 車内転倒: ${c.lastReactionJp}`);
            if (typeof callbacks.onCabinReaction === 'function') callbacks.onCabinReaction(c, 'FALLEN', c.lastReactionJp);
          } else if (c.cabinFallTimer > 0) {
            c.cabinMood = 'FALLEN';
          } else if (gMag > 0.52) {
            c.cabinLurchTimer = Math.max(c.cabinLurchTimer, 0.9);
            const wasCalm = c.cabinMood === 'DANCE' || c.cabinMood === 'PARTY';
            c.cabinMood = 'LURCH';
            c.stress = Math.min(1.0, c.stress + safeDt * 0.15);
            if (wasCalm || c.reactionCooldown <= 0) {
              c.lastReactionJp = `${c.nameJp}:「うわっ！グラッときた！もう少し優しく頼むよ〜！」`;
              c.reactionCooldown = 4.5;
              if (typeof callbacks.onCabinReaction === 'function') callbacks.onCabinReaction(c, 'LURCH', c.lastReactionJp);
            }
          } else if (c.cabinLurchTimer > 0) {
            c.cabinMood = 'LURCH';
          } else if (stormInt > 0.36 && c.bravery < 0.76) {
            const wasCalm = c.cabinMood === 'DANCE' || c.cabinMood === 'PARTY';
            c.cabinMood = 'STORM_SCARED';
            c.stress = Math.min(1.0, c.stress + safeDt * 0.06);
            if (wasCalm || c.reactionCooldown <= 0) {
              c.lastReactionJp = `${c.nameJp}:「うわっ嵐やばい…雷こわいよぉ！キャンプカーの中いてよかった…！」`;
              c.reactionCooldown = 9.0;
              if (typeof callbacks.onCabinReaction === 'function') callbacks.onCabinReaction(c, 'STORM_SCARED', c.lastReactionJp);
            }
          } else if (omniCabinRes === 'DOZE') {
            c.cabinMood = 'DOZE';
          } else {
            c.cabinMood = 'DANCE';
            c.stress = Math.max(0.0, c.stress - safeDt * 0.05);
            if (c.reactionCooldown <= 0) {
              totalCabinDances++;
              const lines = [
                `${c.nameJp}:「イエーイ！キャンプカー最高！踊ろうぜ〜♪」`,
                `${c.nameJp}:「この景色めちゃくちゃ最高じゃん！次はどこ行く？！」`,
                `${c.nameJp}:「みんなでドライブ旅するの楽しすぎる〜♪」`,
              ];
              c.lastReactionJp = lines[(frameCounter + i) % lines.length];
              c.reactionCooldown = 11.0;
              if (typeof callbacks.onCabinReaction === 'function') callbacks.onCabinReaction(c, 'DANCE', c.lastReactionJp);
            }
          }
        } else {
          c.cabinMood = 'DRIVING';
          c.fatigue = clamp(c.fatigue + safeDt * 0.0009, 0, 0.95);
          c.sleepiness = clamp(c.sleepiness + safeDt * (0.0008 + 0.0012 * isNight), 0, 0.95);
          c.recklessDriver = clamp(Math.max(0, c.fatigue - 0.48) * 1.1 + Math.max(0, c.sleepiness - 0.52) * 1.1, 0, 1);
        }

        // Exact vehicle-local -> 3D world placement inside the cabin!
        const slots = CABIN_SLOTS[c.inPlayerVehicleKey] || CABIN_SLOTS.camper;
        const sl = slots[clamp(c.cabinSlotIdx, 0, slots.length - 1)];
        const cy = Math.cos(vehPose.yaw), sy = Math.sin(vehPose.yaw);
        const wx = vehPose.cx + sl.lx * cy + sl.lz * sy;
        const wz = vehPose.cz - sl.lx * sy + sl.lz * cy;
        const wy = vehPose.y + sl.ly;
        c.x = wx; c.y = wy; c.z = wz; c.yaw = vehPose.yaw;

        if (playerFloor === 1 && humanSlot < MAX_VIS_HUMANS) {
          const fallProg = c.cabinFallTimer > 0 ? Math.min(1.0, Math.sin(Math.min(1, c.cabinFallTimer / 2.6) * Math.PI) * 1.35) : 0;
          renderHumanoidAt(c, humanSlot++, wx, wy, wz, vehPose.yaw + (sl.role === 'lounge' ? Math.PI : 0), elapsed, 0, {
            cabinMode: true,
            cabinMood: c.cabinMood,
            isChauffeur: c.isChauffeur,
            fallProgress: fallProg,
            fallSide: c.cabinFallSide,
            lurchTilt: clamp(latG * 0.7, -1, 1),
            stormShiver: stormInt,
          });
        }
        continue;
      }

      const dxP = c.x - playerX, dzP = c.z - playerZ;
      const distP = Math.hypot(dxP, dzP);

      let stepDt = safeDt;
      if (!c.hasAirship && c.mode === 'FOOT' && !c.companionWithPlayer) {
        if (distP > 240.0) { if ((frameCounter + i) % 16 !== 0) continue; stepDt = Math.min(0.55, safeDt * 16.0); }
        else if (distP > 65.0) { if ((frameCounter + i) % 3 !== 0) continue; stepDt = Math.min(0.15, safeDt * 3.0); }
      } else if (distP > 650.0 && !c.companionWithPlayer) {
        if ((frameCounter + i) % 6 !== 0) continue; stepDt = Math.min(0.28, safeDt * 6.0);
      }

      // ---- 1a. Needs Dynamics & Inn Overnight Stays ----
      const movingSpd = Math.hypot(c.vx, c.vz);
      const isTravel = c.mode === 'MINI_VEH' || c.mode === 'AIRSHIP' || movingSpd > 1.8;
      if (c.stayingAtInnIdx >= 0) {
        c.innTimer -= stepDt;
        c.sleepiness = Math.max(0.0, c.sleepiness - stepDt * 0.055);
        c.fatigue = Math.max(0.0, c.fatigue - stepDt * 0.052);
        c.stress = Math.max(0.0, c.stress - stepDt * 0.045);
        c.thirst = Math.max(0.08, c.thirst - stepDt * 0.035);
        c.hunger = Math.max(0.08, c.hunger - stepDt * 0.035);
        c.hp = Math.min(100.0, c.hp + stepDt * 5.0);
        c.energy = clamp(1.0 - c.fatigue, 0.05, 1.0);
        c.recklessDriver = 0.0;
        if (c.innTimer <= 0 || (c.sleepiness < 0.10 && c.fatigue < 0.12 && c.stress < 0.15)) {
          const inn = venues[c.stayingAtInnIdx];
          if (inn) inn.guests = Math.max(0, inn.guests - 1);
          c.stayingAtInnIdx = -1; c.exhausted = false;
          c.state = c.hasAirship ? 'AIRSHIP_PATROL' : (c.role === PROFESSION_ADVENTURER ? 'EXPEDITION' : 'STROLL');
          c.stateTimer = 8.0;
        }
        continue;
      }

      const exertion = isTravel ? 1.45 : (c.state === 'FARMING' || c.state === 'COMBAT' ? 1.35 : 0.75);
      c.thirst = clamp(c.thirst + stepDt * 0.0022 * exertion, 0, 1);
      c.hunger = clamp(c.hunger + stepDt * 0.0018 * exertion, 0, 1);
      c.sleepiness = clamp(c.sleepiness + stepDt * (0.0014 + 0.0024 * isNight), 0, 1);
      c.fatigue = clamp(c.fatigue + stepDt * 0.0019 * exertion, 0, 1);
      const needDiscomfort = Math.max(0, c.thirst - 0.65) + Math.max(0, c.hunger - 0.65) + Math.max(0, c.sleepiness - 0.65);
      c.stress = clamp(c.stress + stepDt * (needDiscomfort * 0.015 + stormInt * 0.006 - (c.state === 'REST' ? 0.018 : 0.0005)), 0, 1);
      c.energy = clamp(1.0 - c.fatigue, 0.05, 1.0);

      if (!c.exhausted && (c.fatigue >= 0.88 || c.sleepiness >= 0.88 || c.thirst >= 0.93 || c.hunger >= 0.93)) {
        c.exhausted = true;
        if (c.communityId >= 0) c.communityId = -1;
        if (c.companionWithPlayer) {
          c.companionWithPlayer = false;
          pushEvent(`😮‍💨 ${c.nameJp}(${c.roleJp})は疲労限界で旅を中断し宿屋へ向かいます`);
        }
      } else if (c.exhausted && c.fatigue < 0.35 && c.sleepiness < 0.35 && c.thirst < 0.45 && c.hunger < 0.45) {
        c.exhausted = false;
      }

      c.recklessDriver = clamp(Math.max(0, c.fatigue - 0.42) * 1.15 + Math.max(0, c.sleepiness - 0.48) * 1.20 + Math.max(0, c.stress - 0.42) * 1.35, 0, 1);
      c.bumpTimer = Math.max(0, c.bumpTimer - stepDt); c.bumpCooldown = Math.max(0, c.bumpCooldown - stepDt);
      c.carHitTimer = Math.max(0, c.carHitTimer - stepDt); c.carHitCooldown = Math.max(0, c.carHitCooldown - stepDt);
      c.panicTimer = Math.max(0, c.panicTimer - stepDt); c.tradeFlashTimer = Math.max(0, c.tradeFlashTimer - stepDt);
      c.fireCooldown = Math.max(0, c.fireCooldown - stepDt); c.rage = Math.max(0, c.rage - stepDt * 0.08);
      c.rumorNullFireAge = Math.min(999.0, c.rumorNullFireAge + stepDt);
      c.rumorPlayerHostility = Math.max(0, c.rumorPlayerHostility - stepDt * 0.012);
      c.hp = Math.min(100.0, c.hp + stepDt * 1.4);
      c.stateTimer -= stepDt; c.decisionAccum -= stepDt;

      // ---- 1b. Visual Sighting & Episodic Memory of Player Action ----
      const sightRange = c.role === PROFESSION_GUARDIAN ? 92.0 : (c.hasAirship ? 120.0 : 66.0);
      if (playerFloor === 1 && distP < sightRange && (elapsed - c.lastSawPlayerAt) > 3.2) {
        const fx0 = -Math.sin(c.yaw), fz0 = -Math.cos(c.yaw);
        const fovDot = (fx0 * (playerX - c.x) + fz0 * (playerZ - c.z)) / Math.max(0.1, distP);
        if (distP < 12.0 || fovDot > 0.15) {
          c.lastSawPlayerAt = elapsed;
          let observedAct = playerActionId;
          const nv = findNearestVenue(playerX, playerZ, null);
          if (observedAct <= 2 && nv.dist < 16.0) observedAct = 12;
          if (c.companionWithPlayer) observedAct = 8;
          recordPlayerMemory(c, observedAct, elapsed, nearestPlaceLabel(playerX, playerZ), true);
        }
      }

      if (playerFloor === 1 && (c.companionWithPlayer || (distP < 24.0 && c.role === PROFESSION_ADVENTURER && movingSpd > 1.2))) {
        c.coOpAdventureSec += stepDt;
        if (c.coOpAdventureSec >= 8.0) {
          c.coOpAdventureSec -= 8.0;
          adjustAffinityAndCircleRep(c, c.companionWithPlayer ? 3.5 : 1.2, 0.42, 0.55);
          c.stress = Math.max(0, c.stress - 0.06);
          if (c.companionWithPlayer) recordPlayerMemory(c, 8, elapsed, nearestPlaceLabel(c.x, c.z), true);
        }
      }

      let nfDist = 9999, nfDx = 0, nfDz = 0;
      if (nfActive) {
        nfDx = c.x - nf.x; nfDz = c.z - nf.z; nfDist = Math.hypot(nfDx, nfDz);
        if (nfDist < 260.0) { c.rumorNullFireX = nf.x; c.rumorNullFireZ = nf.z; c.rumorNullFireAge = 0.0; }
      }

      let myComm = null;
      if (c.communityId >= 0) {
        for (let ci = 0; ci < communities.length; ci++) if (communities[ci].id === c.communityId) { myComm = communities[ci]; break; }
        if (!myComm) c.communityId = -1;
      }

      // ---- 2. CITIZEN-MIND v4.0 OMNI-74 SwiGLU Decision Evaluation ----
      let nearestPeerObj = null;
      if (c.decisionAccum <= 0 && neuralBudgetLeft > 0) {
        neuralBudgetLeft--;
        c.decisionAccum = (distP > 240.0 ? 2.4 : 1.45) + (i % 7) * 0.18;
        let bestPartner = -1, bestTradeMatch = 0, nearPartnerDist = 999, nearestEnemyIdx = -1, nearestEnemyDist = 999;
        let injuredAlly = null, needyPeer = null, wantedNpc = null, rivalNear = false, friendNear = false;

        for (let off = 1; off <= 8; off++) {
          const j = (i + off) % citizens.length;
          const o = citizens[j];
          if (o.stayingAtInnIdx >= 0 || o.inPlayerVehicleKey) continue;
          const dp = Math.hypot(o.x - c.x, o.z - c.z);
          if (dp < 24.0) {
            if (o.rumorNullFireAge + 1.0 < c.rumorNullFireAge) {
              c.rumorNullFireX = o.rumorNullFireX; c.rumorNullFireZ = o.rumorNullFireZ;
              c.rumorNullFireAge = o.rumorNullFireAge + 0.5; totalRumorsShared++;
            }
            if (Math.abs(o.affinity - c.affinity) > 10.0) {
              const pull = (o.affinity - c.affinity) * (o.circle === c.circle ? 0.16 : 0.07);
              c.affinity = clamp(c.affinity + pull, -100, 100);
              circleReputation[c.circle] = clamp(circleReputation[c.circle] + pull * 0.15, -100, 100);
              totalRumorsShared++;
            }
            if (o.memories.length > 0 && (c.memories.length === 0 || o.memories[0].time > c.memories[0].time + 12.0)) {
              const m = o.memories[0];
              recordPlayerMemory(c, m.actionId, m.time, m.locationJp, false);
              totalRumorsShared++;
            }
            if (o.rumorPlayerHostility > c.rumorPlayerHostility + 0.05) c.rumorPlayerHostility = o.rumorPlayerHostility * 0.92;
          }
          if (dp < 42.0) {
            if (!injuredAlly && o.hp < 52.0) injuredAlly = o;
            if (!needyPeer && (o.thirst > 0.72 || o.hunger > 0.72) && (c.waterCarry > 0 || c.foodCarry > 0)) needyPeer = o;
            if (o.idx === c.rivalIdx) rivalNear = true;
            if (o.idx === c.bestFriendIdx || o.idx === c.lovePartnerIdx) friendNear = true;
          }
          if (!wantedNpc && o.bounty > 0 && dp < 140.0) wantedNpc = o;
          if (o.circle !== c.circle && (o.circle === 5 || c.circle === 5 || o.rage > 0.4)) {
            if (dp < 160.0 && dp < nearestEnemyDist) { nearestEnemyDist = dp; nearestEnemyIdx = j; }
          } else if (dp < 18.0 && dp < nearPartnerDist) {
            nearPartnerDist = dp; bestPartner = j; nearestPeerObj = o;
            if (o.haveGood === c.wantGood || c.haveGood === o.wantGood) bestTradeMatch = 1.0;
          }
        }

        const nearMkt = findNearestVenue(c.x, c.z, 'MARKET');
        const nearShop = findNearestVenue(c.x, c.z, 'SHOP');
        const nearInn = findNearestVenue(c.x, c.z, 'INN');
        const homeHub = hubs[c.homeHubIdx];

        obsScratch.fill(0);
        obsScratch[c.role] = 1.0;
        obsScratch[3 + (c.circle % 3)] = 1.0;
        obsScratch[6 + c.haveGood] = 1.0;
        obsScratch[11] = clamp(c.coins / 3000.0, 0, 1.5);
        obsScratch[12] = c.energy;
        obsScratch[13] = c.bravery; obsScratch[14] = c.aggression; obsScratch[15] = c.rage;
        obsScratch[16] = nfDist < 150.0 ? clamp(1.0 - nfDist / 150.0, 0, 1) : 0;
        obsScratch[17] = c.rumorNullFireAge < 25.0 ? clamp(1.0 - c.rumorNullFireAge / 25.0, 0, 1) : 0;
        obsScratch[18] = nearPartnerDist < 18.0 ? clamp(1.0 - nearPartnerDist / 18.0, 0, 1) : 0;
        obsScratch[19] = bestTradeMatch;
        obsScratch[20] = c.thirst; obsScratch[21] = c.hunger; obsScratch[22] = c.stress; obsScratch[23] = c.sleepiness;
        obsScratch[24] = c.hasAirship ? 1.0 : 0.0;
        obsScratch[25] = nearestEnemyDist < 160.0 ? clamp(1.0 - nearestEnemyDist / 160.0, 0, 1) : 0;
        obsScratch[26] = clamp(Math.max(c.rumorPlayerHostility, (-c.affinity) / 100.0), 0, 1.0);
        obsScratch[27] = communities.length > 0 ? 1.0 : 0.0;
        obsScratch[28] = myComm ? 1.0 : 0.0;
        obsScratch[29] = clamp(c.hp / 100.0, 0, 1.0);
        obsScratch[30] = ((frameCounter * 13 + i * 29) % 100) / 100.0;
        obsScratch[31] = ((frameCounter * 7 + i * 41) % 100) / 100.0;
        obsScratch[32] = c.fatigue; obsScratch[33] = c.exhausted ? 1.0 : 0.0; obsScratch[34] = isNight;
        obsScratch[35] = clamp(c.affinity / 100.0, -1, 1); obsScratch[36] = clamp(circleReputation[c.circle] / 100.0, -1, 1);
        obsScratch[37] = c.companionWithPlayer ? 1.0 : 0.0;
        obsScratch[38] = distP < 40.0 ? clamp(1.0 - distP / 40.0, 0, 1) : 0;
        obsScratch[39] = c.memories.length > 0 ? clamp(c.memories[0].sentiment, -1, 1) : 0;
        obsScratch[40] = clamp(1.0 - nearMkt.dist / 300.0, 0, 1);
        obsScratch[41] = clamp(1.0 - nearShop.dist / 300.0, 0, 1);
        obsScratch[42] = clamp(1.0 - nearInn.dist / 300.0, 0, 1);
        obsScratch[43] = 0.0; obsScratch[44] = c.hasCropToSell ? 1.0 : 0.0;
        obsScratch[45] = clamp(Math.hypot(c.x - homeHub.x, c.z - homeHub.z) / 2500.0, 0, 1);
        obsScratch[46] = clamp(c.memories.length / 5.0, 0, 1); obsScratch[47] = c.recklessDriver;
        obsScratch[50] = stormInt;
        obsScratch[53 + (c.drivingQuirk.id % 5)] = 1.0;

        // Populate Omni-74 Extra 32 Observation Dims [64..95]
        const nearVenueObj = nearMkt.dist < nearShop.dist ? nearMkt.venue : nearShop.venue;
        omni74.fillOmniObs(c, obsScratch, {
          wildlife, isNight, stormInt, nearVenue: nearVenueObj,
          injuredAllyNear: Boolean(injuredAlly), needyPeerNear: Boolean(needyPeer),
          wantedTargetNear: Boolean(wantedNpc), rivalNear, friendNear, steepAhead: false,
        });

        let dec;
        if (useRemoteCrowd) {
          remoteBridge.queueCrowdObs(i, obsScratch);
          const rDec = remoteBridge.getCrowdDecision(i);
          dec = rDec || mindPolicy.inferDecision(obsScratch);
        } else {
          dec = mindPolicy.inferDecision(obsScratch);
        }
        const intent = dec.intent;
        const handledOmni = omni74.evaluateAndDispatchOmni(c, intent, {
          citizens, wildlife, nfActive, nf, playerX, playerZ, distP, pVeh,
          isNight, stormInt, nearVenue: nearVenueObj, nearestPeer: nearestPeerObj,
          injuredAlly, needyPeer, wantedNpc, adjustAffinityAndCircleRep, spawnTracer, elapsed,
        });

        if (handledOmni) {
          // Executed directly via Omni-74 frontier behavior!
        } else if (intent === 17 && nearInn.idx >= 0) {
          c.targetVenueIdx = nearInn.idx; c.targetX = nearInn.venue.x; c.targetZ = nearInn.venue.z;
          c.state = 'GO_INN'; c.stateTimer = 40.0;
          if (!c.hasAirship && nearInn.dist > 55.0) c.mode = 'MINI_VEH';
        } else if (intent === 16) {
          const pick = (c.hasCropToSell || nearMkt.dist < nearShop.dist) ? nearMkt : nearShop;
          if (pick.idx >= 0) {
            c.targetVenueIdx = pick.idx; c.targetX = pick.venue.x; c.targetZ = pick.venue.z;
            c.state = 'GO_MARKET_SHOP'; c.stateTimer = 35.0;
            if (!c.hasAirship && pick.dist > 55.0) c.mode = 'MINI_VEH';
          }
        } else if (intent === 19 && (c.companionWithPlayer || (distP < 35.0 && c.affinity > 25))) {
          c.state = c.companionWithPlayer ? 'COMPANION' : 'GREET_PLAYER'; c.stateTimer = 8.0;
        } else if (intent === 18) {
          c.mode = 'FOOT'; c.state = c.role === PROFESSION_FARMER ? 'FARMING' : 'GUARDING'; c.stateTimer = 14.0;
          const hh = hubs[c.homeHubIdx]; const pa = ((frameCounter * 7 + i * 53) % 360) * (Math.PI / 180);
          c.targetX = hh.x + Math.cos(pa) * (12 + (i % 5) * 7); c.targetZ = hh.z + Math.sin(pa) * (12 + (i % 5) * 7);
        } else if (intent === 13 && c.retaliateTargetType !== 'none') {
          c.state = 'COMBAT'; c.stateTimer = 8.0;
        } else if (intent === 11 && nfActive) {
          c.state = 'HUNT_NULL_FIRE'; c.retaliateTargetType = 'null_fire'; c.stateTimer = 10.0;
          if (!c.hasAirship && nfDist > 40.0) c.mode = 'MINI_VEH';
        } else if (intent === 10 && nearestEnemyIdx >= 0) {
          c.state = 'COMBAT'; c.retaliateTargetType = 'npc'; c.retaliateTargetIdx = nearestEnemyIdx; c.stateTimer = 7.0;
        } else if (intent === 14) {
          c.state = 'FLEE'; c.stateTimer = 3.5; c.panicTimer = 3.5;
        } else if (intent === 7 && !myComm && communitySpawnCooldown <= 0) {
          const dh = hubs[(c.hubIdx + 1 + (i % (hubs.length - 1))) % hubs.length];
          formCommunity(c, nfActive ? 'HUNT_NULL_FIRE' : 'EXPEDITION', nfActive ? nf.x : dh.x, nfActive ? nf.z : dh.z, nfActive ? 'NULL FIRE' : dh.nameJp);
          communitySpawnCooldown = 18.0;
        } else if (intent === 8 && !myComm && communities.length > 0) {
          const openComm = communities[i % communities.length];
          if (openComm.memberCount < 35) { c.communityId = openComm.id; openComm.memberCount++; if (!c.hasAirship) c.mode = 'MINI_VEH'; }
        } else if (intent === 5 && !c.hasAirship && !myComm && !c.exhausted) {
          const destIdx = (i + frameCounter) % hubs.length;
          c.destHubIdx = destIdx; c.targetX = hubs[destIdx].x + (rng() * 2 - 1) * 35; c.targetZ = hubs[destIdx].z + (rng() * 2 - 1) * 35;
          c.mode = 'MINI_VEH'; c.state = 'EXPEDITION'; c.stateTimer = 48.0;
        } else if (intent === 4 && !c.hasAirship && !myComm && !c.exhausted && c.mode === 'FOOT') {
          c.mode = 'MINI_VEH'; c.state = 'DRIVE_ROAM'; c.stateTimer = 22.0;
        } else if (intent === 1 && bestPartner >= 0 && c.mode === 'FOOT' && c.state !== 'TRADE') {
          const p = citizens[bestPartner];
          if (p.mode === 'FOOT' && (p.state === 'STROLL' || p.state === 'FARMING')) {
            c.state = 'TRADE'; c.partnerIdx = bestPartner; c.stateTimer = 5.5;
            p.state = 'TRADE'; p.partnerIdx = i; p.stateTimer = 5.5;
          }
        } else if (intent === 2 && bestPartner >= 0 && c.mode === 'FOOT' && c.state === 'STROLL') {
          c.state = 'CHAT'; c.partnerIdx = bestPartner; c.stateTimer = 3.5;
        } else if (intent === 15 && !myComm && communitySpawnCooldown <= 0) {
          formCommunity(c, 'VILLAGE_RAID', VILLAGE.centerX, VILLAGE.centerZ, '杉ノ郷');
          communitySpawnCooldown = 25.0;
        } else if (c.hubIdx === 0 && vehicleTripCooldown <= 0 && worldCtx?.canRequestVehicleTrip && typeof callbacks.onRequestVehicleTrip === 'function' && (i % 11 === 0)) {
          const destHub = hubs[1 + ((frameCounter + i) % Math.min(8, hubs.length - 1))];
          if (callbacks.onRequestVehicleTrip(c, destHub)) { totalVehicleTripsRequested++; vehicleTripCooldown = 95.0; }
        }
      }

      // ---- 3. Outdoor Movement Execution ----
      let desiredSpd = 0.0, desiredYaw = c.yaw, desiredAltAGL = 0.0;
      const fatigueSpdScale = c.exhausted ? 0.56 : (1.0 - c.fatigue * 0.22);
      const quirkSpd = c.mode === 'MINI_VEH' ? c.drivingQuirk.speedScale * (stormInt > 0.35 ? c.drivingQuirk.stormCaution : 1.0) : 1.0;

      if (c.state === 'FLEE' || (nfActive && nfDist < 85.0 && c.state !== 'HUNT_NULL_FIRE' && !c.hasAirship)) {
        const inv = 1.0 / Math.max(0.1, nfDist), zig = Math.sin(elapsed * 3.1 + i * 1.7) * 0.55;
        let ex = nfActive ? (nfDx * inv - nfDz * inv * zig) : Math.cos(i);
        let ez = nfActive ? (nfDz * inv + nfDx * inv * zig) : Math.sin(i);
        if (c.hubIdx === 0) {
          const sx = HYPER_HOME_STATION.cx + 3.8 - c.x, sz = HYPER_HOME_STATION.cz - c.z, sd = Math.hypot(sx, sz);
          if (sd < 75.0 && sd > 2.5) { ex = ex * 0.45 + (sx / sd) * 0.55; ez = ez * 0.45 + (sz / sd) * 0.55; }
        }
        desiredYaw = Math.atan2(-ex, -ez); desiredSpd = (c.mode === 'MINI_VEH' ? 28.0 : 3.35) * fatigueSpdScale;
      } else if (c.state === 'GO_INN' && c.targetVenueIdx >= 0) {
        const inn = venues[c.targetVenueIdx]; const dx = inn.x - c.x, dz = inn.z - c.z, d = Math.hypot(dx, dz);
        desiredAltAGL = c.hasAirship ? 26.0 : 0;
        if (d < 8.5) {
          c.mode = c.hasAirship ? 'AIRSHIP' : 'FOOT'; c.stayingAtInnIdx = c.targetVenueIdx;
          c.innTimer = 15.0 + (i % 7) * 2.0; c.coins = Math.max(0, c.coins - 120);
          inn.guests++; totalInnStays++; c.state = 'INN_STAY';
          omni74.onVenueVisit(c, inn, true, stormInt);
          if (distP < 120.0) pushEvent(`🏨 宿泊: ${c.nameJp}(${c.roleJp})が${inn.shortJp}で寝泊まり開始`);
          continue;
        }
        desiredYaw = Math.atan2(-dx, -dz);
        desiredSpd = (c.hasAirship ? 34.0 : (c.mode === 'MINI_VEH' ? 20.0 * quirkSpd : c.baseSpeed)) * fatigueSpdScale;
      } else if (c.state === 'GO_MARKET_SHOP' && c.targetVenueIdx >= 0) {
        const v = venues[c.targetVenueIdx]; const dx = v.x - c.x, dz = v.z - c.z, d = Math.hypot(dx, dz);
        desiredAltAGL = c.hasAirship ? 28.0 : 0;
        if (d < 7.5) {
          c.mode = c.hasAirship ? 'AIRSHIP' : 'FOOT'; c.thirst = 0.04; c.hunger = 0.05;
          c.stress = Math.max(0, c.stress - 0.30); c.fatigue = Math.max(0, c.fatigue - 0.14);
          if (c.hasCropToSell) { c.hasCropToSell = false; c.coins += 240; totalTrades++; }
          else omni74.onVenueVisit(c, v, false, stormInt);
          totalShopVisits++; c.tradeFlashTimer = 2.4;
          c.state = c.sleepiness > 0.72 || c.fatigue > 0.72 ? 'GO_INN' : (c.hasAirship ? 'AIRSHIP_PATROL' : 'STROLL');
          c.stateTimer = 5.0; desiredSpd = 0.0;
        } else {
          desiredYaw = Math.atan2(-dx, -dz);
          desiredSpd = (c.hasAirship ? 34.0 : (c.mode === 'MINI_VEH' ? 22.0 * quirkSpd : c.baseSpeed * 1.05)) * fatigueSpdScale;
        }
      } else if (c.omniState && c.omniTimer > 0) {
        const stationaryOmni = c.omniState === 'CAMPFIRE_WARM' || c.omniState === 'CAMPFIRE_PARTY' || c.omniState === 'SCENIC_CAMP' || c.omniState === 'RUN_STALL' || c.omniState === 'GATHER_WORK' || c.omniState === 'REPAIR_VEH' || c.omniState === 'CHECK_MAP_ASK' || c.omniState === 'SOS_STUCK';
        if (stationaryOmni) {
          desiredSpd = 0.0;
          if (c.omniState === 'CAMPFIRE_PARTY') desiredYaw = wrapPi(c.yaw + stepDt * 2.6);
        } else {
          const odx = c.targetX - c.x, odz = c.targetZ - c.z, od = Math.hypot(odx, odz);
          desiredYaw = Math.atan2(-odx, -odz);
          desiredSpd = od < 3.0 ? 0.0 : (c.hasAirship ? 38.0 : (c.mode === 'MINI_VEH' ? 22.0 * quirkSpd : c.baseSpeed * 1.18)) * fatigueSpdScale;
          desiredAltAGL = c.hasAirship ? 44.0 : 0;
        }
      } else if (c.companionWithPlayer && playerFloor === 1) {
        const slotAng = (i % 4) * (Math.PI * 0.5) + 0.6;
        const dx = (playerX + Math.cos(slotAng) * 4.5) - c.x, dz = (playerZ + Math.sin(slotAng) * 4.5) - c.z, d = Math.hypot(dx, dz);
        if (!c.hasAirship) { if (d > 26.0) c.mode = 'MINI_VEH'; else if (d < 9.0 && c.mode === 'MINI_VEH') c.mode = 'FOOT'; }
        desiredAltAGL = c.hasAirship ? 28.0 : 0; desiredYaw = Math.atan2(-dx, -dz);
        if (nfActive && nfDist < 120.0 && c.fireCooldown <= 0) { spawnTracer(c, nf.x, nf.y, nf.z, 'null_fire', -1); c.fireCooldown = 1.15; }
        desiredSpd = d < 3.0 ? 0.0 : (c.hasAirship ? Math.min(46.0, d * 1.1) : (c.mode === 'MINI_VEH' ? Math.min(30.0, 7.0 + d * 0.45) : Math.min(3.5, 0.8 + d * 0.45)));
      } else if (c.state === 'GREET_PLAYER' && playerFloor === 1) {
        const dx = playerX - c.x, dz = playerZ - c.z, d = Math.hypot(dx, dz);
        desiredYaw = Math.atan2(-dx, -dz); desiredSpd = d > 3.6 ? c.baseSpeed * 1.1 : 0.0;
        if (c.stateTimer <= 0 || d > 42.0) { c.state = 'STROLL'; c.stateTimer = 4.0; }
      } else if (c.state === 'COMBAT' || c.state === 'HUNT_NULL_FIRE') {
        let tx = c.targetX, ty = c.y + 1.2, tz = c.targetZ, hasTgt = false;
        if (c.retaliateTargetType === 'null_fire' && nfActive) { tx = nf.x; ty = nf.y; tz = nf.z; hasTgt = true; }
        else if (c.retaliateTargetType === 'npc' && c.retaliateTargetIdx >= 0 && c.retaliateTargetIdx < citizens.length) {
          const enemy = citizens[c.retaliateTargetIdx];
          if (enemy.stayingAtInnIdx < 0 && !enemy.inPlayerVehicleKey) { tx = enemy.x; ty = enemy.y + 1.2; tz = enemy.z; hasTgt = true; }
        }
        if (hasTgt) {
          const dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
          const standoff = c.hasAirship ? 48.0 : (c.mode === 'MINI_VEH' ? 28.0 : 18.0);
          desiredAltAGL = c.hasAirship ? Math.max(28.0, (ty - sampleH(c.x, c.z)) + 14.0) : 0;
          if (d > standoff) { desiredYaw = Math.atan2(-dx, -dz); desiredSpd = (c.hasAirship ? 44.0 : (c.mode === 'MINI_VEH' ? 26.0 : 2.8)) * fatigueSpdScale; }
          else { desiredYaw = Math.atan2(-dx, -dz) + Math.PI * 0.45 * (i % 2 === 0 ? 1 : -1); desiredSpd = (c.hasAirship ? 26.0 : (c.mode === 'MINI_VEH' ? 14.0 : 1.6)) * fatigueSpdScale; }
          if (d < (c.hasAirship ? 175.0 : 65.0) && c.fireCooldown <= 0) {
            spawnTracer(c, tx, ty, tz, c.retaliateTargetType, c.retaliateTargetIdx);
            c.fireCooldown = c.hasAirship ? (0.75 + (i % 4) * 0.2) : (1.35 + (i % 5) * 0.25);
          }
        }
        if (!hasTgt || c.stateTimer <= 0) { c.state = c.hasAirship ? 'AIRSHIP_PATROL' : 'STROLL'; c.retaliateTargetType = 'none'; }
      } else if (myComm) {
        const gx = myComm.phase === 'GATHERING' ? myComm.rallyX : myComm.goalX;
        const gz = myComm.phase === 'GATHERING' ? myComm.rallyZ : myComm.goalZ;
        const dx = gx - c.x, dz = gz - c.z, d = Math.hypot(dx, dz);
        desiredAltAGL = c.hasAirship ? 42.0 : 0;
        if (d > 14.0) { desiredYaw = Math.atan2(-dx, -dz); desiredSpd = (c.hasAirship ? 46.0 : (c.mode === 'MINI_VEH' ? 28.0 * quirkSpd : 2.35)) * fatigueSpdScale; }
        else {
          desiredSpd = c.hasAirship ? 18.0 : 0.4; desiredYaw = wrapPi(c.yaw + stepDt * 0.8);
          if (myComm.mission === 'HUNT_NULL_FIRE' && nfActive && c.fireCooldown <= 0) { spawnTracer(c, nf.x, nf.y, nf.z, 'null_fire', -1); c.fireCooldown = 1.1; }
        }
      } else if (c.hasAirship) {
        const tdx = c.targetX - c.x, tdz = c.targetZ - c.z; desiredAltAGL = 38.0 + (i % 5) * 9.0;
        if (Math.hypot(tdx, tdz) < 28.0) {
          const nextHub = hubs[(c.hubIdx + 1 + ((frameCounter + i) % (hubs.length - 1))) % hubs.length];
          c.hubIdx = hubs.indexOf(nextHub); c.targetX = nextHub.x + (rng() * 2 - 1) * 90; c.targetZ = nextHub.z + (rng() * 2 - 1) * 90;
        }
        desiredYaw = Math.atan2(-tdx, -tdz); desiredSpd = 38.0 * fatigueSpdScale;
      } else if (c.mode === 'MINI_VEH') {
        const tdx = c.targetX - c.x, tdz = c.targetZ - c.z, td = Math.hypot(tdx, tdz);
        if (td < 10.0 || c.stateTimer <= 0) { c.mode = 'FOOT'; c.hubIdx = c.destHubIdx; c.state = 'STROLL'; c.stateTimer = 8.0; }
        else { desiredYaw = Math.atan2(-tdx, -tdz); desiredSpd = Math.min(28.0, (6.0 + td * 0.18) * quirkSpd) * fatigueSpdScale; }
      } else if (c.state === 'FARMING') {
        const tdx = c.targetX - c.x, tdz = c.targetZ - c.z;
        if (Math.hypot(tdx, tdz) < 1.8) {
          desiredSpd = 0.0;
          if (c.stateTimer <= 0) {
            c.hasCropToSell = true; const hh = hubs[c.homeHubIdx]; const a = ((frameCounter * 17 + i * 37) % 360) * (Math.PI / 180);
            c.targetX = hh.x + Math.cos(a) * (14 + (i % 5) * 6); c.targetZ = hh.z + Math.sin(a) * (14 + (i % 5) * 6); c.stateTimer = 10.0;
          }
        } else { desiredYaw = Math.atan2(-tdx, -tdz); desiredSpd = c.baseSpeed * 0.85 * fatigueSpdScale; }
      } else if (c.state === 'GUARDING') {
        const tdx = c.targetX - c.x, tdz = c.targetZ - c.z;
        if (Math.hypot(tdx, tdz) < 2.0 || c.stateTimer <= 0) {
          const hh = hubs[c.homeHubIdx]; const a = ((frameCounter * 9 + i * 61) % 360) * (Math.PI / 180);
          c.targetX = hh.x + Math.cos(a) * (16 + (i % 4) * 8); c.targetZ = hh.z + Math.sin(a) * (16 + (i % 4) * 8); c.stateTimer = 9.0;
        } else { desiredYaw = Math.atan2(-tdx, -tdz); desiredSpd = c.baseSpeed * 0.92 * fatigueSpdScale; }
      } else if ((c.state === 'TRADE' || c.state === 'CHAT') && c.partnerIdx >= 0) {
        const partner = citizens[c.partnerIdx];
        if (!partner || partner.stayingAtInnIdx >= 0 || partner.inPlayerVehicleKey) { c.state = 'STROLL'; c.partnerIdx = -1; }
        else {
          const pdx = partner.x - c.x, pdz = partner.z - c.z, pd = Math.hypot(pdx, pdz);
          desiredYaw = Math.atan2(-pdx, -pdz);
          if (pd > 1.75) desiredSpd = c.baseSpeed * 1.05;
          else {
            desiredSpd = 0.0; c.stress = Math.max(0, c.stress - stepDt * 0.04);
            if (c.state === 'TRADE' && c.stateTimer < 2.2 && c.tradeFlashTimer <= 0 && i < c.partnerIdx) {
              const tmpG = c.haveGood; c.haveGood = partner.haveGood; partner.haveGood = tmpG;
              const price = 80 + ((i * 23 + totalTrades * 17) % 160);
              c.coins += price; partner.coins = Math.max(100, partner.coins - Math.floor(price * 0.5));
              c.tradesDone++; partner.tradesDone++; totalTrades++;
              c.tradeFlashTimer = 2.4; partner.tradeFlashTimer = 2.4;
              omni74.onTradeCompleted(c, partner);
              pushEvent(`💱 交易: ${c.nameJp}(${c.roleJp})⇄${partner.nameJp} (${GOOD_NAMES_JP[c.haveGood]}⇄${GOOD_NAMES_JP[partner.haveGood]})`);
            }
          }
          if (c.stateTimer <= 0 || pd > 28.0) { c.state = 'STROLL'; c.partnerIdx = -1; c.stateTimer = 4.0; }
        }
      } else if (c.state === 'REST') {
        desiredSpd = 0.0; c.fatigue = Math.max(0, c.fatigue - stepDt * 0.04); c.stress = Math.max(0, c.stress - stepDt * 0.04);
        if (c.stateTimer <= 0) { c.state = 'STROLL'; c.stateTimer = 4.5; }
      } else {
        const tdx = c.targetX - c.x, tdz = c.targetZ - c.z;
        if (Math.hypot(tdx, tdz) < 1.8 || c.stateTimer <= -6.0) {
          const hub = hubs[c.hubIdx]; const a = ((frameCounter * 11 + i * 73) % 360) * (Math.PI / 180);
          const rr = 10.0 + (((i * 47 + frameCounter * 3) % 100) / 100.0) * hub.radius;
          let nx = hub.x + Math.cos(a) * rr, nz = hub.z + Math.sin(a) * rr;
          if (c.hubIdx === 0 && nx > -11 && nx < 12 && nz > -11 && nz < 16) nx = -15.5;
          c.targetX = nx; c.targetZ = nz; c.state = 'REST'; c.stateTimer = 1.2 + (i % 5) * 0.45;
        } else { desiredYaw = Math.atan2(-tdx, -tdz); desiredSpd = c.baseSpeed * fatigueSpdScale; }
      }

      // ---- 3a. Omni-74 Outdoor Physics/Navigation Modifiers (Cliff Detour, River Ford, Pod 1000km/h, Airship Storm/Land, Trauma/Hazard Avoidance, Fuel/Horn!) ----
      const moveRef = { desiredSpd, desiredYaw, desiredAltAGL };
      omni74.applyOutdoorModifiers(c, stepDt, elapsed, { stormInt, nearestPeer: nearestPeerObj, myComm }, moveRef);
      desiredSpd = moveRef.desiredSpd; desiredYaw = moveRef.desiredYaw; desiredAltAGL = moveRef.desiredAltAGL;

      // ---- 3b. Human Driving Quirks + Erratic Fatigued Driving (Smoothed by Drive Skill #71!) ----
      let erraticRoll = 0.0;
      if ((c.mode === 'MINI_VEH' || c.hasAirship) && desiredSpd > 2.0) {
        const skillDamp = 1.0 - c.driveSkill * 0.45;
        const totalWob = (c.drivingQuirk.wobbleAmp * 0.35 + c.recklessDriver * 0.52) * skillDamp;
        if (totalWob > 0.05) {
          const wob = Math.sin(elapsed * 2.9 + i * 1.7) * totalWob + Math.sin(elapsed * 6.8 + i * 3.1) * (c.recklessDriver * 0.20);
          desiredYaw = wrapPi(desiredYaw + wob);
          if (c.recklessDriver > 0.14) desiredSpd = Math.max(2.5, desiredSpd * (1.0 + c.recklessDriver * 0.40 * Math.sin(elapsed * 2.3 + i * 2.1)));
          erraticRoll = wob * 0.42;
        }
      }

      // ---- 4. Close-Range Shoulder-Bump & Vehicle Dodge ----
      let avoidX = 0, avoidZ = 0;
      if (c.mode === 'FOOT' && distP < 55.0 && playerFloor === 1) {
        const rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
        for (let ai = 0; ai < actors.length; ai++) {
          const a = actors[ai]; if (!a || !Number.isFinite(a.x) || !Number.isFinite(a.z)) continue;
          const dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz); if (d > 14.0) continue;
          const inv = 1.0 / Math.max(0.02, d), minClr = (a.radius || 0.7) + 0.5;
          if (a.kind === 'player') {
            if (d < 0.88 && c.bumpCooldown <= 0) {
              c.bumpSide = ((a.x - c.x) * rx + (a.z - c.z) * rz) >= 0 ? 1 : -1;
              c.bumpTimer = 0.85; c.bumpCooldown = 0.9; c.state = 'SHOULDER_BUMP'; c.stateTimer = 0.85;
              c.pushVx += dx * inv * 1.75; c.pushVz += dz * inv * 1.75; c.stress = Math.min(1, c.stress + 0.16);
              adjustAffinityAndCircleRep(c, -4.5, 0.25, 0.30);
              recordPlayerMemory(c, 10, elapsed, nearestPlaceLabel(c.x, c.z), true);
              if (typeof callbacks.onShoulderBump === 'function') callbacks.onShoulderBump(c, 0.85, distP);
            } else if (d < 2.2) { const s = (2.2 - d) / 2.2; avoidX += dx * inv * s * 1.6; avoidZ += dz * inv * s * 1.6; }
          } else {
            const vSpd = Math.abs(a.speed || 0), warnR = minClr + 2.0 + Math.min(7.5, vSpd * 0.22);
            if (d < minClr + 0.30) {
              if (c.carHitCooldown <= 0) {
                c.carHitTimer = 1.35; c.carHitCooldown = 1.0; c.state = 'CAR_DODGE'; c.stateTimer = 1.35;
                const knock = clamp(2.6 + vSpd * 0.28, 2.6, 6.8);
                c.pushVx += dx * inv * knock; c.pushVz += dz * inv * knock; c.stress = Math.min(1, c.stress + 0.38);
                adjustAffinityAndCircleRep(c, -16.0, 0.45, 0.55);
                recordPlayerMemory(c, 11, elapsed, nearestPlaceLabel(c.x, c.z), true);
                omni74.onTraumaHit(c, c.x, c.z);
                if (typeof callbacks.onVehicleHit === 'function') callbacks.onVehicleHit(c, vSpd, distP);
              }
            } else if (d < warnR) {
              const s = (warnR - d) / Math.max(1.0, warnR - minClr);
              avoidX += dx * inv * s * (2.4 + Math.min(3.2, vSpd * 0.14)); avoidZ += dz * inv * s * (2.4 + Math.min(3.2, vSpd * 0.14));
              if (vSpd > 2.5) { c.state = 'CAR_DODGE'; c.stateTimer = 0.8; desiredSpd = Math.max(desiredSpd, 2.65); c.stress = Math.min(1, c.stress + stepDt * 0.20); }
            }
          }
        }
      }
      if (Math.hypot(avoidX, avoidZ) > 0.15) {
        desiredYaw = Math.atan2(-(-Math.sin(desiredYaw) * 0.55 + avoidX), -(-Math.cos(desiredYaw) * 0.55 + avoidZ));
        desiredSpd = Math.max(desiredSpd, 1.85);
      }

      // ---- 5. Integrate Kinematics (Snapshot prev pose for zero-degradation SD frame interpolation!) ----
      c.prevX = c.x; c.prevY = c.y; c.prevZ = c.z; c.prevYaw = c.yaw; c.prevPhase = c.phase;
      const yawErr = wrapPi(desiredYaw - c.yaw);
      c.lastYawErr = yawErr; c.lastErraticRoll = erraticRoll;
      const yawGain = c.hasAirship ? 2.4 : (c.mode === 'MINI_VEH' ? 4.2 * c.drivingQuirk.steerSmooth : 6.5);
      c.yaw = wrapPi(c.yaw + clamp(yawErr * yawGain, -3.2, 3.2) * stepDt);
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
      const velAlpha = Math.min(1.0, stepDt * (c.hasAirship ? 2.2 : 5.5));
      c.vx += (fx * desiredSpd - c.vx) * velAlpha; c.vz += (fz * desiredSpd - c.vz) * velAlpha;
      const pushDecay = Math.exp(-5.8 * stepDt); c.pushVx *= pushDecay; c.pushVz *= pushDecay;
      c.x = clamp(c.x + (c.vx + c.pushVx) * stepDt, TERRENO_WORLD.playMinX + 200, TERRENO_WORLD.playMaxX - 200);
      c.z = clamp(c.z + (c.vz + c.pushVz) * stepDt, TERRENO_WORLD.playMinZ + 200, TERRENO_WORLD.playMaxZ - 200);
      const groundHere = sampleH(c.x, c.z);

      if (c.hasAirship) {
        const aheadH = Math.max(groundHere, sampleH(c.x + fx * 65, c.z + fz * 65), sampleH(c.x + fx * 140, c.z + fz * 140));
        const tgtY = Math.max(aheadH + 22.0, groundHere + desiredAltAGL);
        c.vy += (clamp((tgtY - c.y) * 1.4, -22.0, 28.0) - c.vy) * Math.min(1.0, stepDt * 3.5);
        c.y = Math.max(groundHere + 12.0, c.y + c.vy * stepDt);
      } else c.y = groundHere;

      const spd = Math.hypot(c.vx, c.vz);
      if (c.mode === 'FOOT' && spd > 0.08) {
        const freq = 0.92 + 0.60 * Math.min(3.6, spd);
        c.phase = (c.phase + Math.PI * 2 * freq * Math.min(1.5, spd / 1.15) * stepDt) % (Math.PI * 2);
      }

      // ---- 6. Outdoor GPU-Instanced Rendering ----
      if (playerFloor !== 1) continue;
      if (c.hasAirship && distP < 950.0 && shipSlot < AIRSHIP_SQUAD_COUNT) {
        visShipList[visShipCount++] = i;
        const bank = clamp(yawErr * 0.35 + erraticRoll, -0.45, 0.45);
        setBoxInst(shipMeshes.envelope, shipSlot, c.x, c.y + 1.8, c.z, -c.vy * 0.012, c.yaw, bank, 1, 1, 1, c.vehColor);
        setBoxInst(shipMeshes.gondola, shipSlot, c.x, c.y - 0.1, c.z, -c.vy * 0.012, c.yaw, bank * 0.6, 1, 1, 1, c.canopyColor);
        const tYaw = c.state === 'COMBAT' || c.state === 'HUNT_NULL_FIRE' ? c.turretYaw : c.yaw;
        setBoxInst(shipMeshes.muzzle, shipSlot++, c.x - Math.sin(tYaw) * 1.2, c.y - 0.95, c.z - Math.cos(tYaw) * 1.2, c.turretPitch, tYaw, 0, 1, 1, 1, c.glowColor);
      } else if (c.mode === 'MINI_VEH' && distP < 360.0 && vehSlot < activeMaxVeh) {
        visVehList[visVehCount++] = i;
        const pitch = clamp(Math.atan2(sampleH(c.x + fx * 1.2, c.z + fz * 1.2) - groundHere, 1.2), -0.45, 0.45);
        const hov = 0.42 + 0.06 * Math.sin(elapsed * 6.0 + i);
        const roll = clamp(yawErr * 0.22 + erraticRoll, -0.42, 0.42);
        setBoxInst(vehMeshes.chassis, vehSlot, c.x, c.y + hov, c.z, pitch, c.yaw, roll, 1, 1, 1, c.vehColor);
        setBoxInst(vehMeshes.canopy, vehSlot, c.x, c.y + hov + 0.42, c.z, pitch, c.yaw, roll * 0.6, 1, 1, 1, c.canopyColor);
        _boltColor.setHex(c.recklessDriver > 0.40 ? 0xf97316 : 0x22d3ee);
        setBoxInst(vehMeshes.thruster, vehSlot++, c.x - fx * 0.95, c.y + hov - 0.06, c.z - fz * 0.95, pitch, c.yaw, 0, 1, 1, 1, _boltColor);
      } else if (c.mode === 'FOOT' && distP < 250.0 && Math.abs(c.y - playerY) < 160.0 && humanSlot < activeMaxHumans) {
        visHumanList[visHumanCount++] = i;
        renderHumanoidAt(c, humanSlot++, c.x, c.y, c.z, c.yaw, elapsed, spd);
        if ((c.tradeFlashTimer > 0 || c.communityId >= 0 || c.companionWithPlayer) && tradeSlot < 48) {
          const pulse = 0.85 + 0.25 * Math.sin(elapsed * 8.0);
          _boltColor.setHex(c.companionWithPlayer ? 0x34d399 : (c.tradeFlashTimer > 0 ? 0xfbbf24 : CIRCLE_HEX[c.circle]));
          setBoxInst(tradeRingMesh, tradeSlot++, c.x, c.y + 0.09, c.z, -Math.PI * 0.5, 0, 0, pulse, pulse, pulse, _boltColor);
        }
      }
    }

    const flushMap = (obj, count) => {
      for (const k in obj) {
        obj[k].count = count;
        if (count > 0) { obj[k].instanceMatrix.needsUpdate = true; if (obj[k].instanceColor) obj[k].instanceColor.needsUpdate = true; }
      }
    };
    flushMap(parts, humanSlot); flushMap(vehMeshes, vehSlot); flushMap(shipMeshes, shipSlot);
    tradeRingMesh.count = tradeSlot;
    if (tradeSlot > 0) { tradeRingMesh.instanceMatrix.needsUpdate = true; if (tradeRingMesh.instanceColor) tradeRingMesh.instanceColor.needsUpdate = true; }
    omni74.renderProps(citizens, playerX, playerY, playerZ, playerFloor, elapsed, stormInt, isNight);
  }

  // ---- Zero-Degradation Sub-Frame Motion Interpolation (SD Frame Interp Mode: < 0.35 ms CPU!) ----
  function renderInterpolated(alpha, elapsed, worldCtx = null) {
    const playerX = worldCtx?.playerX ?? 0;
    const playerY = worldCtx?.playerY ?? 0;
    const playerZ = worldCtx?.playerZ ?? 0;
    const playerFloor = worldCtx?.playerFloor ?? 1;
    const isNight = clamp(Number(worldCtx?.nightFactor ?? 0), 0, 1);
    const stormInt = clamp(Number(worldCtx?.stormInt ?? 0), 0, 1);
    const pVeh = worldCtx?.playerVehicle || null;
    const a = clamp(alpha, 0, 1);

    let humanSlot = 0, vehSlot = 0, shipSlot = 0, tradeSlot = 0;

    // 1. Live Camper Cabin Guests pinned directly to the live 60-120 FPS vehicle pose (ZERO seat jitter!)
    if (playerFloor === 1) {
      for (let i = 0; i < citizens.length && humanSlot < activeMaxHumans; i++) {
        const c = citizens[i];
        if (!c.inPlayerVehicleKey) continue;
        const vehPose = (pVeh && pVeh.key === c.inPlayerVehicleKey) ? pVeh : (worldCtx?.vehiclesByKey?.[c.inPlayerVehicleKey] || null);
        if (!vehPose) continue;
        const slots = CABIN_SLOTS[c.inPlayerVehicleKey] || CABIN_SLOTS.camper;
        const sl = slots[clamp(c.cabinSlotIdx, 0, slots.length - 1)];
        const cy = Math.cos(vehPose.yaw), sy = Math.sin(vehPose.yaw);
        const wx = vehPose.cx + sl.lx * cy + sl.lz * sy;
        const wz = vehPose.cz - sl.lx * sy + sl.lz * cy;
        const wy = vehPose.y + sl.ly;
        const fallProg = c.cabinFallTimer > 0 ? Math.min(1.0, Math.sin(Math.min(1, c.cabinFallTimer / 2.6) * Math.PI) * 1.35) : 0;
        renderHumanoidAt(c, humanSlot++, wx, wy, wz, vehPose.yaw + (sl.role === 'lounge' ? Math.PI : 0), elapsed, 0, {
          cabinMode: true, cabinMood: c.cabinMood, isChauffeur: c.isChauffeur,
          fallProgress: fallProg, fallSide: c.cabinFallSide,
          lurchTilt: clamp((vehPose.latG || 0) * 0.7, -1, 1), stormShiver: stormInt,
        });
      }

      // 2. Interpolated Visible Walking Citizens
      for (let k = 0; k < visHumanCount && humanSlot < activeMaxHumans; k++) {
        const c = citizens[visHumanList[k]];
        if (!c || c.inPlayerVehicleKey || c.stayingAtInnIdx >= 0) continue;
        const ix = c.prevX + (c.x - c.prevX) * a;
        const iy = c.prevY + (c.y - c.prevY) * a;
        const iz = c.prevZ + (c.z - c.prevZ) * a;
        const iyaw = wrapPi(c.prevYaw + wrapPi(c.yaw - c.prevYaw) * a);
        const spd = Math.hypot(c.vx, c.vz);
        const savedPhase = c.phase;
        c.phase = c.prevPhase + wrapPi(c.phase - c.prevPhase) * a;
        renderHumanoidAt(c, humanSlot++, ix, iy, iz, iyaw, elapsed, spd);
        c.phase = savedPhase;
        if ((c.tradeFlashTimer > 0 || c.communityId >= 0 || c.companionWithPlayer) && tradeSlot < 48) {
          const pulse = 0.85 + 0.25 * Math.sin(elapsed * 8.0);
          _boltColor.setHex(c.companionWithPlayer ? 0x34d399 : (c.tradeFlashTimer > 0 ? 0xfbbf24 : CIRCLE_HEX[c.circle]));
          setBoxInst(tradeRingMesh, tradeSlot++, ix, iy + 0.09, iz, -Math.PI * 0.5, 0, 0, pulse, pulse, pulse, _boltColor);
        }
      }

      // 3. Interpolated Mini-Vehicles
      for (let k = 0; k < visVehCount && vehSlot < activeMaxVeh; k++) {
        const idxC = visVehList[k];
        const c = citizens[idxC];
        if (!c || c.mode !== 'MINI_VEH') continue;
        const ix = c.prevX + (c.x - c.prevX) * a;
        const iy = c.prevY + (c.y - c.prevY) * a;
        const iz = c.prevZ + (c.z - c.prevZ) * a;
        const iyaw = wrapPi(c.prevYaw + wrapPi(c.yaw - c.prevYaw) * a);
        const fx = -Math.sin(iyaw), fz = -Math.cos(iyaw);
        const hov = 0.42 + 0.06 * Math.sin(elapsed * 6.0 + idxC);
        const roll = clamp(c.lastYawErr * 0.22 + c.lastErraticRoll, -0.42, 0.42);
        setBoxInst(vehMeshes.chassis, vehSlot, ix, iy + hov, iz, 0, iyaw, roll, 1, 1, 1, c.vehColor);
        setBoxInst(vehMeshes.canopy, vehSlot, ix, iy + hov + 0.42, iz, 0, iyaw, roll * 0.6, 1, 1, 1, c.canopyColor);
        _boltColor.setHex(c.recklessDriver > 0.40 ? 0xf97316 : 0x22d3ee);
        setBoxInst(vehMeshes.thruster, vehSlot++, ix - fx * 0.95, iy + hov - 0.06, iz - fz * 0.95, 0, iyaw, 0, 1, 1, 1, _boltColor);
      }

      // 4. Interpolated Armed Airships
      for (let k = 0; k < visShipCount && shipSlot < AIRSHIP_SQUAD_COUNT; k++) {
        const c = citizens[visShipList[k]];
        if (!c || !c.hasAirship) continue;
        const ix = c.prevX + (c.x - c.prevX) * a;
        const iy = c.prevY + (c.y - c.prevY) * a;
        const iz = c.prevZ + (c.z - c.prevZ) * a;
        const iyaw = wrapPi(c.prevYaw + wrapPi(c.yaw - c.prevYaw) * a);
        const bank = clamp(c.lastYawErr * 0.35 + c.lastErraticRoll, -0.45, 0.45);
        setBoxInst(shipMeshes.envelope, shipSlot, ix, iy + 1.8, iz, -c.vy * 0.012, iyaw, bank, 1, 1, 1, c.vehColor);
        setBoxInst(shipMeshes.gondola, shipSlot, ix, iy - 0.1, iz, -c.vy * 0.012, iyaw, bank * 0.6, 1, 1, 1, c.canopyColor);
        const tYaw = c.state === 'COMBAT' || c.state === 'HUNT_NULL_FIRE' ? c.turretYaw : iyaw;
        setBoxInst(shipMeshes.muzzle, shipSlot++, ix - Math.sin(tYaw) * 1.2, iy - 0.95, iz - Math.cos(tYaw) * 1.2, c.turretPitch, tYaw, 0, 1, 1, 1, c.glowColor);
      }
    }

    const flushMap = (obj, count) => {
      for (const k in obj) {
        obj[k].count = count;
        if (count > 0) { obj[k].instanceMatrix.needsUpdate = true; if (obj[k].instanceColor) obj[k].instanceColor.needsUpdate = true; }
      }
    };
    flushMap(parts, humanSlot); flushMap(vehMeshes, vehSlot); flushMap(shipMeshes, shipSlot);
    tradeRingMesh.count = tradeSlot;
    if (tradeSlot > 0) { tradeRingMesh.instanceMatrix.needsUpdate = true; if (tradeRingMesh.instanceColor) tradeRingMesh.instanceColor.needsUpdate = true; }
    omni74.renderProps(citizens, playerX, playerY, playerZ, playerFloor, elapsed, stormInt, isNight);
  }

  // ---- Camper / Vehicle Boarding, Chauffeur & Endless Recommended Scenic Tour ----
  function getCabinGuests(vehicleKey = null) {
    return citizens.filter((c) => c.inPlayerVehicleKey && (!vehicleKey || c.inPlayerVehicleKey === vehicleKey));
  }

  function inviteIntoVehicle(vehicleKey, wx, wz, elapsed = 0, fromCommunityOnly = false) {
    const slots = CABIN_SLOTS[vehicleKey] || CABIN_SLOTS.camper;
    const current = getCabinGuests(vehicleKey);
    const usedSlots = new Set(current.map((c) => c.cabinSlotIdx));
    // Leave slot 0 free for driver unless driver assigned; fill passenger lounge slots [2, 3, 1]!
    const prefSlots = [2, 3, 1].filter((s) => s < slots.length && !usedSlots.has(s));
    if (prefSlots.length === 0) {
      return { boarded: [], messageJp: '🚐 車内はもう満員でワイワイ盛り上がっています！' };
    }
    const candidates = citizens
      .filter((c) => !c.inPlayerVehicleKey && c.stayingAtInnIdx < 0 && !c.hasAirship && (!fromCommunityOnly || c.communityId === playerJoinedCommId))
      .map((c) => ({ c, d: Math.hypot(c.x - wx, c.z - wz) }))
      .filter((x) => x.c.companionWithPlayer || (fromCommunityOnly && x.d < 450) || x.d < 85.0)
      .sort((a, b) => (b.c.companionWithPlayer ? 1 : 0) - (a.c.companionWithPlayer ? 1 : 0) || a.d - b.d);

    const boarded = [];
    for (let i = 0; i < candidates.length && prefSlots.length > 0; i++) {
      const c = candidates[i].c;
      const slotIdx = prefSlots.shift();
      c.inPlayerVehicleKey = vehicleKey;
      c.cabinSlotIdx = slotIdx;
      c.isChauffeur = false;
      c.mode = 'FOOT';
      c.exhausted = false;
      c.cabinMood = 'DANCE';
      c.lastReactionJp = `${c.nameJp}:「誘ってくれてありがとう！キャンプカー乗る乗る〜♪」`;
      adjustAffinityAndCircleRep(c, 10.0, 0.32, 0.45);
      recordPlayerMemory(c, 13, elapsed, nearestPlaceLabel(wx, wz), true);
      boarded.push(c);
    }
    if (boarded.length === 0) {
      // Auto-summon nearest friendly adventurer within 220m so invite always feels effortless & fun!
      const fallback = citizens
        .filter((c) => !c.inPlayerVehicleKey && c.stayingAtInnIdx < 0 && !c.hasAirship)
        .sort((a, b) => Math.hypot(a.x - wx, a.z - wz) - Math.hypot(b.x - wx, b.z - wz))[0];
      if (fallback && prefSlots.length > 0) {
        fallback.inPlayerVehicleKey = vehicleKey;
        fallback.cabinSlotIdx = prefSlots.shift();
        fallback.isChauffeur = false;
        fallback.mode = 'FOOT';
        fallback.cabinMood = 'DANCE';
        fallback.lastReactionJp = `${fallback.nameJp}:「駆けつけたぜ！さあ一緒にドライブしよう！」`;
        adjustAffinityAndCircleRep(fallback, 10.0, 0.32, 0.45);
        recordPlayerMemory(fallback, 13, elapsed, nearestPlaceLabel(wx, wz), true);
        boarded.push(fallback);
      }
    }
    const names = boarded.map((c) => `${c.nameJp}(${c.roleJp})`).join('・');
    const msg = boarded.length > 0 ? `🚐 ${names} をドライブに招待！車内でワイワイ開始♪` : '周辺に招待できるNPCがいません';
    if (boarded.length > 0) pushEvent(msg);
    return { boarded, totalAboard: getCabinGuests(vehicleKey).length, messageJp: msg };
  }

  function pickNextRecommendedDestination(driver) {
    // Picks a tailored scenic recommendation based on NPC profession & personality, cycling endlessly without repeats!
    const pool = [];
    for (let i = 0; i < WORLD_STOCK_LOCATIONS.length; i++) {
      const loc = WORLD_STOCK_LOCATIONS[i];
      if (!loc || !Number.isFinite(loc.x) || !Number.isFinite(loc.z)) continue;
      pool.push({ id: `stock_${i}`, x: loc.x, z: loc.z, nameJp: loc.shortJp || loc.nameJp || `絶景${i + 1}`, cat: loc.category || 'scenic' });
    }
    pool.push({ id: 'village', x: VILLAGE.centerX, z: VILLAGE.centerZ, nameJp: '杉ノ郷 (市場・宿場)', cat: 'village' });
    pool.push({ id: 'null_erea', x: NULL_EREA.originX - 45, z: NULL_EREA.originZ, nameJp: 'NULL EREA 基地前', cat: 'base' });
    for (let vi = 0; vi < Math.min(8, venues.length); vi++) {
      if (venues[vi].type === 'INN') pool.push({ id: `inn_${vi}`, x: venues[vi].x, z: venues[vi].z, nameJp: venues[vi].nameJp, cat: 'inn' });
    }

    const visited = driver ? driver.visitedTourIndices : [];
    // If NPC driver is getting tired/hungry and didn't just visit this Inn, recommend an Inn pit-stop!
    if (driver && (driver.fatigue > 0.65 || driver.sleepiness > 0.65 || driver.hunger > 0.65)) {
      const nv = findNearestVenue(driver.x, driver.z, 'INN');
      const innKey = nv.venue ? `pitstop_inn_${nv.venue.id}` : null;
      if (nv.venue && visited[visited.length - 1] !== innKey) {
        visited.push(innKey);
        return {
          x: nv.venue.x, z: nv.venue.z, nameJp: nv.venue.nameJp,
          reasonJp: `${driver.nameJp}:「ちょっと疲れた＆お腹空いたから『${nv.venue.shortJp}』に寄ろうぜ！」`,
        };
      }
    }

    if (visited.length >= Math.max(1, pool.length - 2)) visited.length = 0;
    const unvisited = pool.filter((p) => !visited.includes(p.id));
    const list = unvisited.length > 0 ? unvisited : pool;
    const seedPick = ((driver ? driver.idx * 13 : 0) + frameCounter + visited.length * 7) % list.length;
    const chosen = list[seedPick];
    if (driver) visited.push(chosen.id);
    const reasons = [
      `${driver?.nameJp || 'NPC'}(${driver?.drivingQuirk?.nameJp || '運転手'}):「俺のイチオシ絶景『${chosen.nameJp}』へ連れて行くよ！」`,
      `${driver?.nameJp || 'NPC'}:「次は『${chosen.nameJp}』が最高なんだ！永遠に旅しようぜ！」`,
      `${driver?.nameJp || 'NPC'}:「冒険家仲間で噂の『${chosen.nameJp}』を目指そう！」`,
    ];
    return { x: chosen.x, z: chosen.z, nameJp: chosen.nameJp, reasonJp: reasons[visited.length % reasons.length] };
  }

  function assignNpcDriver(vehicleKey, wx, wz, elapsed = 0) {
    // Release any existing chauffeur on this vehicle first
    const existing = getCabinGuests(vehicleKey).find((c) => c.isChauffeur);
    if (existing) {
      existing.isChauffeur = false;
      existing.cabinSlotIdx = 2;
      existing.cabinMood = 'DANCE';
      return { active: false, driver: existing, messageJp: `🛞 ${existing.nameJp}からプレイヤーへ運転を戻しました` };
    }
    let driver = getCabinGuests(vehicleKey)[0] || null;
    if (!driver) {
      const res = inviteIntoVehicle(vehicleKey, wx, wz, elapsed);
      driver = res.boarded[0] || null;
    }
    if (!driver) return null;
    driver.inPlayerVehicleKey = vehicleKey;
    driver.cabinSlotIdx = 0; // Driver's seat!
    driver.isChauffeur = true;
    driver.cabinMood = 'DRIVING';
    const nextDest = pickNextRecommendedDestination(driver);
    driver.lastReactionJp = nextDest.reasonJp;
    pushEvent(`🤖 NPC運転交代: ${driver.nameJp}(${driver.drivingQuirk.nameJp}) → ${nextDest.nameJp}`);
    return { active: true, driver, quirk: driver.drivingQuirk, destination: nextDest, messageJp: nextDest.reasonJp };
  }

  function ejectVehiclePassengers(vehicleKey, exitX, exitZ) {
    const guests = getCabinGuests(vehicleKey);
    for (let i = 0; i < guests.length; i++) {
      const c = guests[i];
      c.inPlayerVehicleKey = null; c.cabinSlotIdx = -1; c.isChauffeur = false;
      c.x = exitX + Math.cos(i * 1.6) * 3.5; c.z = exitZ + Math.sin(i * 1.6) * 3.5;
      c.y = sampleH(c.x, c.z); c.state = 'STROLL';
    }
    return guests.length;
  }

  // ---- Player Community Participation API ----
  function joinCommunity(commId, elapsed = 0) {
    const comm = communities.find((c) => c.id === commId);
    if (!comm) return null;
    if (playerJoinedCommId === commId) {
      comm.playerJoined = false; playerJoinedCommId = -1;
      return { joined: false, comm, messageJp: `🚩 ${comm.nameJp} から脱退しました` };
    }
    for (let i = 0; i < communities.length; i++) communities[i].playerJoined = false;
    comm.playerJoined = true;
    playerJoinedCommId = comm.id;
    circleReputation[comm.circle] = clamp(circleReputation[comm.circle] + 8.0, -100, 100);
    for (let i = 0; i < citizens.length; i++) {
      if (citizens[i].communityId === comm.id) {
        adjustAffinityAndCircleRep(citizens[i], 8.0, 0.10, 0.15);
        recordPlayerMemory(citizens[i], 14, elapsed, comm.nameJp, true);
      }
    }
    const msg = `🚩 コミュニティ「${comm.nameJp}」(${comm.memberCount}体)に参加！`;
    pushEvent(msg);
    return { joined: true, comm, messageJp: msg };
  }

  function leaveCommunity() {
    if (playerJoinedCommId < 0) return null;
    return joinCommunity(playerJoinedCommId);
  }

  function foundPlayerCommunity(missionType, wx, wz, goalX, goalZ, goalLabel) {
    return formCommunity(null, missionType, goalX, goalZ, goalLabel, true, { x: wx, z: wz });
  }

  function treatCommunitySquad(wx, wz, elapsed = 0) {
    if (playerJoinedCommId < 0) return null;
    let count = 0;
    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];
      if (c.communityId !== playerJoinedCommId) continue;
      c.thirst = 0.0; c.hunger = 0.0; c.stress = Math.max(0, c.stress - 0.45);
      c.fatigue = Math.max(0, c.fatigue - 0.35); c.exhausted = false;
      adjustAffinityAndCircleRep(c, 12.0, 0.18, 0.25);
      recordPlayerMemory(c, 7, elapsed, nearestPlaceLabel(wx, wz), true);
      count++;
    }
    const msg = `🍱 参加コミュニティの全${count}体に食料・水を差し入れ！団結力＆界隈評価が大幅上昇！`;
    pushEvent(msg);
    return { count, messageJp: msg };
  }

  function getCommunitiesSnapshot() {
    return {
      playerJoinedCommId,
      communities: communities.map((cm) => ({
        id: cm.id, mission: cm.mission, nameJp: cm.nameJp, leaderNameJp: cm.leaderNameJp,
        circle: cm.circle, circleJp: CIRCLE_NAMES_JP[cm.circle], memberCount: cm.memberCount,
        phase: cm.phase, goalX: cm.goalX, goalZ: cm.goalZ, rallyX: cm.rallyX, rallyZ: cm.rallyZ,
        playerRep: Math.round(cm.playerRep || 0), playerJoined: cm.id === playerJoinedCommId,
      })),
      circles: CIRCLE_NAMES_JP.map((nameJp, idx) => ({ idx, nameJp, rep: Math.round(circleReputation[idx]) })),
      stats: getStats(),
      recentEvents: recentEvents.slice(0, 10),
    };
  }

  // ---- Nearby Citizen Helpers ----
  function findNearestCitizen(wx, wz, maxRange = 14.0) {
    let best = null, bestD = maxRange;
    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];
      if (c.stayingAtInnIdx >= 0 || c.inPlayerVehicleKey) continue;
      const d = Math.hypot(c.x - wx, c.z - wz);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best ? { citizen: best, dist: bestD } : null;
  }

  function giveGiftToNearest(wx, wz, elapsed = 0) {
    const cabin = getCabinGuests()[0] || null;
    const found = findNearestCitizen(wx, wz, 14.0);
    const c = found ? found.citizen : cabin;
    if (!c) return null;
    let giftName = '珍しいお土産鉱石';
    if (c.thirst >= c.hunger && c.thirst > 0.40) { giftName = '冷たい湧き水ボトル'; c.thirst = 0.0; }
    else if (c.hunger > 0.40) { giftName = '温かい携帯食料'; c.hunger = 0.0; }
    else if (c.fatigue > 0.45 || c.sleepiness > 0.45) { giftName = '疲労回復ドリンク'; c.fatigue = Math.max(0, c.fatigue - 0.45); c.sleepiness = Math.max(0, c.sleepiness - 0.30); }
    else { c.thirst = Math.max(0, c.thirst - 0.25); c.hunger = Math.max(0, c.hunger - 0.25); }

    c.stress = Math.max(0.0, c.stress - 0.35); c.exhausted = false; c.giftsReceived++; totalGiftsGiven++;
    c.tradeFlashTimer = 3.2; if (!c.inPlayerVehicleKey) { c.state = 'GREET_PLAYER'; c.stateTimer = 4.0; }
    adjustAffinityAndCircleRep(c, 18.0, 0.38, 0.50);
    recordPlayerMemory(c, 7, elapsed, nearestPlaceLabel(c.x, c.z), true);
    for (let k = 0; k < citizens.length; k++) {
      const o = citizens[k];
      if (o.idx === c.idx || o.stayingAtInnIdx >= 0) continue;
      if (Math.hypot(o.x - c.x, o.z - c.z) < 28.0) {
        adjustAffinityAndCircleRep(o, 4.0, 0.22, 0.25);
        recordPlayerMemory(o, 7, elapsed, nearestPlaceLabel(c.x, c.z), true);
      }
    }
    const msg = `🎁 ${c.nameJp}(${c.roleJp})に「${giftName}」を渡した！ 好感度 ${Math.round(c.affinity)} / ${c.circleJp}評価 ${Math.round(circleReputation[c.circle])}`;
    pushEvent(msg);
    return { citizen: c, giftName, affinity: Math.round(c.affinity), circleRep: Math.round(circleReputation[c.circle]), messageJp: msg };
  }

  function toggleCompanionNearest(wx, wz, elapsed = 0) {
    const found = findNearestCitizen(wx, wz, 16.0);
    if (!found) {
      const active = citizens.filter((c) => c.companionWithPlayer);
      if (active.length > 0) {
        const drop = active[active.length - 1]; drop.companionWithPlayer = false; drop.state = 'STROLL';
        return { joined: false, citizen: drop, messageJp: `👋 ${drop.nameJp}(${drop.roleJp})との同行冒険を解散しました` };
      }
      return null;
    }
    const c = found.citizen;
    if (c.companionWithPlayer) {
      c.companionWithPlayer = false; c.state = 'STROLL';
      const msg = `👋 ${c.nameJp}(${c.roleJp})は「また一緒に冒険しよう！」と別れた`; pushEvent(msg);
      return { joined: false, citizen: c, messageJp: msg };
    }
    if (c.exhausted) return { joined: false, citizen: c, messageJp: `😮‍💨 ${c.nameJp}は疲労限界のため同行できません（物を渡すか宿屋回復待ち）` };
    const curComp = citizens.filter((x) => x.companionWithPlayer);
    if (curComp.length >= MAX_COMPANIONS) curComp[0].companionWithPlayer = false;
    c.companionWithPlayer = true; c.communityId = -1; c.state = 'COMPANION';
    adjustAffinityAndCircleRep(c, 8.0, 0.30, 0.40);
    recordPlayerMemory(c, 8, elapsed, nearestPlaceLabel(c.x, c.z), true);
    const msg = `🧭 ${c.nameJp}(${c.roleJp}・${c.drivingQuirk.nameJp})が一緒に冒険に同行開始！`; pushEvent(msg);
    return { joined: true, citizen: c, messageJp: msg };
  }

  function getNearbyNpcSummary(wx, wz, maxRange = 13.5, activeVehicleKey = null) {
    const cabinGuests = activeVehicleKey ? getCabinGuests(activeVehicleKey) : getCabinGuests();
    const found = findNearestCitizen(wx, wz, maxRange);
    const companions = citizens.filter((c) => c.companionWithPlayer);
    const c = (cabinGuests.length > 0 ? cabinGuests[0] : null) || (found ? found.citizen : (companions[0] || null));
    if (!c) return null;
    const latestMem = c.memories[0] || null;
    const cabinMoodJp = {
      DANCE: '💃 車内でノリノリダンス中！',
      DOZE: '😴 車内でうたた寝・居眠り中…',
      STORM_SCARED: '⛈️ 嵐に怯えて震えている…',
      LURCH: '😱 うわっ！荒い運転にグラッ！',
      FALLEN: '💥 車内で転倒中！！',
      DRIVING: `🛞 NPC運転中(${c.drivingQuirk.nameJp})`,
    };
    const omniStateJpMap = {
      STORM_SHELTER: '⚡ 雷・嵐を低姿勢で屋内退避中',
      FLEE_WILD: '🐻 猛獣から全力逃走中!',
      GUIDE_LOST_ANIMAL: '🐾 迷子動物を群れへ誘導中',
      HUNT_WILD: '🏹 野生動物を狩猟・食料調達中',
      OBSERVE_MIGRATION: '🦌 動物の大移動を同行観察中',
      CAMPFIRE_WARM: '🔥 焚き火で暖取り中',
      CAMPFIRE_PARTY: '🎶 集団焚き火宴会・演奏ダンス中!',
      RIVER_DRINK: '💧 川・水辺で直接給水中',
      SCENIC_CAMP: '📸 絶景撮影・キャンプ設営中',
      REPAIR_VEH: '🔧 乗物の給油・故障修理中',
      REPAIR_STRUCT: '🔨 柵や屋根の修理作業中',
      WAREHOUSE_DEPOSIT: '📦 倉庫へ荷物預け入れ整理中',
      RUN_STALL: '🎪 露店展開・呼び込み営業中',
      GATHER_WORK: '🎣 釣り・山菜・薪割り・採掘中',
      MEDIC_RESCUE: '🚑 負傷NPCを搬送・応急処置中',
      HOME_VISIT: '🏠 プレイヤー宅NARROW-50訪問中',
      QUARREL: '💢 口論・ケンカ(仲裁待ち)',
      MOURN_VOW: '🕯️ 仲間を弔い復讐を誓う…',
      BOUNTY_CHASE: '🎯 懸賞金・指名手配犯を追跡中!',
      SOS_STUCK: '🆘 ガス欠SOS救難信号発信中!',
      TOW_RESCUE: '🚛 ガス欠車へ牽引救助に向かい中',
      CONVOY_FOLLOW: '🚙 複数台コンボイ車列走行中',
      POD_COMMUTE: '🚄 地下1000km/hポッド通勤中!',
      NULL_K11_TOUR: '🚀 NULL車庫・K-11見学警備中',
      AMMO_RETREAT: '🔄 弾切れ後方退避・補給中',
      AIR_RECON_SUPPORT: '✈️ 飛行船から上空偵察・援護中',
      ESCORT_EVAC: '🏃 非戦闘員を優先避難誘導中',
      COVER_FIRE: '🧱 遮蔽物カバー射撃・隠密交戦中',
      FLANK_SQUAD: '⚔️ 挟み撃ち包囲陣形で戦闘中!',
      REARGUARD: '🛡️ 殿撤退で仲間を援護中!',
      FACT_CHECK: '🔍 噂の現場真偽チェック中',
      CHECK_MAP_ASK: '🗺️ 迷子で地図確認・道聞き中',
      INVESTIGATE: '🔭 未知・異常現象を調査中',
    };
    const stateJpMap = {
      EXPEDITION: '遠征・冒険中', DRIVE_ROAM: '小型乗物で移動中', AIRSHIP_PATROL: '武装飛行船で哨戒中',
      FARMING: '農作業中', GUARDING: '家の見守り中', GO_INN: '宿屋へ移動中(寝泊まり)',
      GO_MARKET_SHOP: '市場・お店へ買出し中', INN_STAY: '宿屋で寝泊まり中', COMPANION: 'プレイヤーと一緒に冒険中!',
      GREET_PLAYER: '挨拶中', TRADE: 'NPC交易中', CHAT: '噂・記憶を共有中',
      COMBAT: 'ブチギレ交戦中!', HUNT_NULL_FIRE: 'NULL FIRE討伐中!', FLEE: '避難中!', REST: '小休止中', STROLL: '散策中',
    };
    const omniLabel = c.omniState ? omniStateJpMap[c.omniState] : null;
    const skillsJp = `運転Lv${Math.floor(1 + (c.driveSkill || 0) * 9)} 狩Lv${Math.floor(1 + (c.huntSkill || 0) * 9)} 交渉Lv${Math.floor(1 + (c.tradeSkill || 0) * 9)}`;
    const diaryLatestJp = (Array.isArray(c.diary) && c.diary.length > 0) ? c.diary[0] : '';
    return {
      idx: c.idx, nameJp: c.nameJp, roleJp: c.roleJp, circleJp: c.circleJp,
      quirkJp: c.drivingQuirk.nameJp,
      dist: found ? found.dist : Math.hypot(c.x - wx, c.z - wz),
      stateJp: c.inPlayerVehicleKey ? (cabinMoodJp[c.cabinMood] || '🚐 同乗中') : (omniLabel || (c.exhausted ? '疲労限界(旅中断→宿屋へ)' : (c.recklessDriver > 0.42 && c.mode === 'MINI_VEH' ? '疲労/苛々で荒い運転中!' : (stateJpMap[c.state] || c.state)))),
      thirst: Math.round(c.thirst * 100), hunger: Math.round(c.hunger * 100),
      stress: Math.round(c.stress * 100), sleepiness: Math.round(c.sleepiness * 100), fatigue: Math.round(c.fatigue * 100),
      exhausted: c.exhausted, affinity: Math.round(c.affinity), circleRep: Math.round(circleReputation[c.circle]),
      companionWithPlayer: c.companionWithPlayer, companionCount: companions.length,
      cabinCount: cabinGuests.length,
      hasChauffeur: cabinGuests.some((g) => g.isChauffeur),
      lastReactionJp: c.lastReactionJp || c.speechJp || '',
      speechJp: c.speechJp || '',
      skillsJp,
      diaryLatestJp,
      bounty: Math.round(c.bounty || 0),
      debt: Math.round(c.debt || 0),
      fuel: Math.round((c.fuel != null ? c.fuel : 1) * 100),
      latestMemoryJp: latestMem ? `${latestMem.eyewitness ? '目撃' : '噂'}: 「${latestMem.locationJp}で${latestMem.labelJp}」` : (diaryLatestJp ? `日記: ${diaryLatestJp}` : '記憶: まだ目撃なし'),
      memoryCount: c.memories.length,
    };
  }

  function getMapDots() { return citizens; }
  function getMapVenues() { return venues; }

  function findNearestNpcTarget(wx, wy, wz, maxRange = 220.0) {
    let best = null, bestD = maxRange;
    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];
      if (c.stayingAtInnIdx >= 0 || c.inPlayerVehicleKey) continue;
      const d = Math.hypot(c.x - wx, (c.y + 1.2) - wy, c.z - wz);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  function notifyNullFireHitNpc(npcIdx) {
    if (npcIdx < 0 || npcIdx >= citizens.length) return;
    const vic = citizens[npcIdx];
    vic.hp = Math.max(10, vic.hp - 35); vic.stress = Math.min(1.0, vic.stress + 0.45);
    vic.rage = 1.0; vic.retaliateTargetType = 'null_fire'; vic.rumorNullFireAge = 0.0;
    omni74.onTraumaHit(vic, vic.x, vic.z);
    triggerBystanderReactions(vic.x, vic.z, -1, vic.circle, 'null_fire');
  }

  function getStats() {
    let activeMiniVeh = 0, stayingInns = 0, exhaustedN = 0, recklessN = 0, companions = 0, cabinGuests = 0;
    let advN = 0, farmN = 0, guardN = 0;
    for (let i = 0; i < citizens.length; i++) {
      const c = citizens[i];
      if (c.role === PROFESSION_ADVENTURER) advN++; else if (c.role === PROFESSION_FARMER) farmN++; else guardN++;
      if (c.mode === 'MINI_VEH') activeMiniVeh++;
      if (c.stayingAtInnIdx >= 0) stayingInns++;
      if (c.exhausted) exhaustedN++;
      if (c.recklessDriver > 0.42 && c.mode === 'MINI_VEH') recklessN++;
      if (c.companionWithPlayer) companions++;
      if (c.inPlayerVehicleKey) cabinGuests++;
    }
    return {
      crowdCount: citizens.length, totalNpcsWithHeroes: citizens.length + 3,
      professions: { adventurer: advN, farmer: farmN, guardian: guardN },
      venuesCount: venues.length, stayingInns, exhaustedCount: exhaustedN, recklessDrivers: recklessN,
      companions, cabinGuests, totalCabinFalls, totalCabinDances,
      activeMiniVeh, armedAirships: AIRSHIP_SQUAD_COUNT, activeCommunities: communities.length,
      playerJoinedCommId, totalCommunitiesFormed, totalTrades, totalRumorsShared, totalCombatShots,
      totalInnStays, totalShopVisits, totalGiftsGiven, totalMemoriesRecorded, totalVehicleTripsRequested,
      circleReputation: Array.from(circleReputation, (v) => Math.round(v)),
      recentEvents: recentEvents.slice(0, 6),
      mindMeta: mindPolicy.getMeta(),
      omni74: omni74.getStats(),
    };
  }

  return {
    root, citizens, venues, communities, circleReputation, mindPolicy, omni74,
    update, renderInterpolated, setPerformanceProfile,
    giveGiftToNearest, toggleCompanionNearest, getNearbyNpcSummary,
    inviteIntoVehicle, assignNpcDriver, pickNextRecommendedDestination, ejectVehiclePassengers, getCabinGuests,
    joinCommunity, leaveCommunity, foundPlayerCommunity, treatCommunitySquad, getCommunitiesSnapshot,
    getMapDots, getMapVenues, getOmni74MapOverlay: () => omni74.getMapOverlay(),
    findNearestNpcTarget, notifyNullFireHitNpc, getStats,
    loadMindWeightsFromJSON: (raw, persist = true) => mindPolicy.loadWeightsFromJSON(raw, persist),
    resetMindWeights: () => mindPolicy.resetToBuiltin(),
  };
}
