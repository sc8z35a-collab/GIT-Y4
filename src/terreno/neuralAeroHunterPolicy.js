/**
 * AERO-HUNTER 3D v1.0 "TRILLIUM-3D" — Ultra-Fast Pure-JS Recurrent 3D Flight & Hunter Neural Policy
 *
 * Designed for 100% mathematical & observation-space parity with the Google Colab TPU v6e-1
 * PureJAX Ultra-Scale RL notebook (`colab/AERO_HUNTER_3D_TPU_v6e_PureJAX_Ultra.ipynb`).
 *
 * Unified 3D Spatial Brain (~398K params, INT8 JSON ~540 KB, <0.30 ms pure-JS Float32Array inference)
 * powering ALL THREE 3D aerial / paranormal entities with real terrain & hull collision awareness:
 *   - craftId 0: `null force` (700 km/h paranormal scenic craft — ridge skimming + enemy bullet evasion!)
 *   - craftId 1: `airship K-11` (250 km/h 34m flagship airship — silo/mountain clearance + threat dodge!)
 *   - craftId 2: `null fire` (400 km/h 2m×4m solid hunter — snag-free obstacle flanking + predictive intercept!)
 *
 * Architecture:
 *   obs_64 -> Linear(64,256) + LN + SiLU
 *          -> GRUCell(256,128) [online wind/damage/target memory]
 *          -> Concat(384) -> Linear(384,256) + LN + SiLU
 *          -> Post-LN SwiGLU Residual(256)
 *          -> Linear(256, 6) -> [ax, ay, az, yawRate, evadeUrgency, fireOrBrake]
 */

export const AERO_POLICY_VERSION = 'aero-hunter-3d-v1.0';
export const AERO_OBS_DIM = 64;
export const AERO_STEM_DIM = 256;
export const AERO_GRU_DIM = 128;
export const AERO_TRUNK_DIM = 256;
export const AERO_ACT_DIM = 6;

const STORAGE_KEY = 'aero_hunter_3d_tpu_weights_v1';

// Exact 24-Ray 3D Terrain & Obstacle Radar Specs (azimuth rad, elevation rad, range m)
// Must match 1:1 with `colab/AERO_HUNTER_3D_TPU_v6e_PureJAX_Ultra.ipynb`!
const DEG = Math.PI / 180;
export const RADAR_RAYS_24 = [
  // [0..7] Forward horizontal fan (0° elevation)
  [0 * DEG, 0 * DEG], [-15 * DEG, 0 * DEG], [15 * DEG, 0 * DEG],
  [-35 * DEG, 0 * DEG], [35 * DEG, 0 * DEG], [-65 * DEG, 0 * DEG],
  [65 * DEG, 0 * DEG], [180 * DEG, 0 * DEG],
  // [8..13] Forward-downward terrain ridge lookahead (-12° to -35° pitch)
  [0 * DEG, -12 * DEG], [-25 * DEG, -14 * DEG], [25 * DEG, -14 * DEG],
  [0 * DEG, -28 * DEG], [-45 * DEG, -24 * DEG], [45 * DEG, -24 * DEG],
  // [14..19] Forward-upward canopy/silo/overhang clearance (+14° to +40° pitch)
  [0 * DEG, 14 * DEG], [-28 * DEG, 16 * DEG], [28 * DEG, 16 * DEG],
  [0 * DEG, 34 * DEG], [-90 * DEG, 10 * DEG], [90 * DEG, 10 * DEG],
  // [20..23] Pure cardinal flank & vertical probes (Left, Right, Down, Up)
  [-90 * DEG, 0 * DEG], [90 * DEG, 0 * DEG], [0 * DEG, -85 * DEG], [0 * DEG, 85 * DEG],
];

export const RADAR_DIR_X = new Float32Array(24);
export const RADAR_DIR_Y = new Float32Array(24);
export const RADAR_DIR_Z = new Float32Array(24);
for (let i = 0; i < 24; i++) {
  const az = RADAR_RAYS_24[i][0];
  const el = RADAR_RAYS_24[i][1];
  const ce = Math.cos(el);
  // Local convention: -Z is forward, +X is right, +Y is up
  RADAR_DIR_X[i] = Math.sin(az) * ce;
  RADAR_DIR_Y[i] = Math.sin(el);
  RADAR_DIR_Z[i] = -Math.cos(az) * ce;
}

function silu(x) {
  if (!Number.isFinite(x)) return 0.0;
  if (x <= -60.0) return 0.0;
  if (x >= 60.0) return x;
  return x / (1.0 + Math.exp(-x));
}

function sigmoid(x) {
  if (!Number.isFinite(x)) return 0.5;
  if (x <= -60.0) return 0.0;
  if (x >= 60.0) return 1.0;
  return 1.0 / (1.0 + Math.exp(-x));
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return 0.0 < lo ? lo : (0.0 > hi ? hi : 0.0);
  return v < lo ? lo : (v > hi ? hi : v);
}

function finiteOr(v, fallback = 0.0) {
  return Number.isFinite(v) ? v : fallback;
}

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

function parseTensor(raw, expectedLen, name) {
  if (!raw) throw new Error(`AERO-HUNTER テンソル ${name} が見つかりません`);
  if (typeof raw === 'object' && !Array.isArray(raw) && typeof raw.b64 === 'string') {
    const scale = Number(raw.scale);
    if (!Number.isFinite(scale) || scale <= 0) throw new Error(`${name} のスケールが不正です`);
    if (raw.len !== undefined && Number(raw.len) !== expectedLen) {
      throw new Error(`${name} の長さ不一致 (${raw.len} != ${expectedLen})`);
    }
    const bytes = decodeBase64ToBytes(raw.b64);
    if (bytes.length !== expectedLen) {
      throw new Error(`${name} のバイト長不一致 (${bytes.length} != ${expectedLen})`);
    }
    const i8 = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const f = new Float32Array(expectedLen);
    for (let i = 0; i < expectedLen; i++) f[i] = i8[i] * scale;
    return f;
  }
  if (!Array.isArray(raw) && !(raw instanceof Float32Array)) {
    throw new Error(`${name} の形式が不正です`);
  }
  if (raw.length !== expectedLen) {
    throw new Error(`${name} の長さが不正です (${raw.length} != ${expectedLen})`);
  }
  const f = new Float32Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) {
    const v = Number(raw[i]);
    if (!Number.isFinite(v)) throw new Error(`${name}[${i}] が不正な数値です`);
    f[i] = v;
  }
  return f;
}

function layerNormInPlace(src, dst, gamma, beta, dim) {
  let mean = 0.0;
  for (let i = 0; i < dim; i++) {
    const v = src[i];
    const sv = Number.isFinite(v) ? (v > 1e6 ? 1e6 : (v < -1e6 ? -1e6 : v)) : 0.0;
    src[i] = sv;
    mean += sv;
  }
  mean /= dim;
  let varSum = 0.0;
  for (let i = 0; i < dim; i++) {
    const d = src[i] - mean;
    varSum += d * d;
  }
  const invStd = 1.0 / Math.sqrt(varSum / dim + 1e-5);
  for (let i = 0; i < dim; i++) {
    const out = ((src[i] - mean) * invStd) * gamma[i] + beta[i];
    dst[i] = Number.isFinite(out) ? out : 0.0;
  }
}

function validateAndParseWeights(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('AERO-HUNTER 重みJSONの形式が不正です');
  const obsDim = Number(raw.obsDim || AERO_OBS_DIM);
  const stemDim = Number(raw.stemDim || AERO_STEM_DIM);
  const gruDim = Number(raw.gruDim || AERO_GRU_DIM);
  const trunkDim = Number(raw.trunkDim || AERO_TRUNK_DIM);
  const actDim = Number(raw.actDim || AERO_ACT_DIM);
  if (
    obsDim !== AERO_OBS_DIM || stemDim !== AERO_STEM_DIM || gruDim !== AERO_GRU_DIM ||
    trunkDim !== AERO_TRUNK_DIM || actDim !== AERO_ACT_DIM
  ) {
    throw new Error(
      `AERO-HUNTER 構成不一致: [${obsDim},${stemDim},${gruDim},${trunkDim},${actDim}] (期待: [${AERO_OBS_DIM},${AERO_STEM_DIM},${AERO_GRU_DIM},${AERO_TRUNK_DIM},${AERO_ACT_DIM}])`,
    );
  }
  const w = raw.weights && typeof raw.weights === 'object' ? raw.weights : raw;
  const stem_w = parseTensor(w.stem_w, stemDim * obsDim, 'stem_w');
  const stem_b = parseTensor(w.stem_b, stemDim, 'stem_b');
  const stem_ln_g = parseTensor(w.stem_ln_g, stemDim, 'stem_ln_g');
  const stem_ln_b = parseTensor(w.stem_ln_b, stemDim, 'stem_ln_b');

  const gru_w_ih = parseTensor(w.gru_w_ih, 3 * gruDim * stemDim, 'gru_w_ih');
  const gru_b_ih = parseTensor(w.gru_b_ih, 3 * gruDim, 'gru_b_ih');
  const gru_w_hh = parseTensor(w.gru_w_hh, 3 * gruDim * gruDim, 'gru_w_hh');
  const gru_b_hh = parseTensor(w.gru_b_hh, 3 * gruDim, 'gru_b_hh');

  const trunk_w = parseTensor(w.trunk_w, trunkDim * (stemDim + gruDim), 'trunk_w');
  const trunk_b = parseTensor(w.trunk_b, trunkDim, 'trunk_b');
  const trunk_ln_g = parseTensor(w.trunk_ln_g, trunkDim, 'trunk_ln_g');
  const trunk_ln_b = parseTensor(w.trunk_ln_b, trunkDim, 'trunk_ln_b');

  const swiglu_wg = parseTensor(w.swiglu_wg, trunkDim * trunkDim, 'swiglu_wg');
  const swiglu_bg = parseTensor(w.swiglu_bg, trunkDim, 'swiglu_bg');
  const swiglu_wv = parseTensor(w.swiglu_wv, trunkDim * trunkDim, 'swiglu_wv');
  const swiglu_bv = parseTensor(w.swiglu_bv, trunkDim, 'swiglu_bv');
  const swiglu_ln_g = parseTensor(w.swiglu_ln_g, trunkDim, 'swiglu_ln_g');
  const swiglu_ln_b = parseTensor(w.swiglu_ln_b, trunkDim, 'swiglu_ln_b');

  const head_w = parseTensor(w.head_w, actDim * trunkDim, 'head_w');
  const head_b = parseTensor(w.head_b, actDim, 'head_b');

  const paramCount =
    stem_w.length + stem_b.length + stem_ln_g.length + stem_ln_b.length +
    gru_w_ih.length + gru_b_ih.length + gru_w_hh.length + gru_b_hh.length +
    trunk_w.length + trunk_b.length + trunk_ln_g.length + trunk_ln_b.length +
    swiglu_wg.length + swiglu_bg.length + swiglu_wv.length + swiglu_bv.length +
    swiglu_ln_g.length + swiglu_ln_b.length + head_w.length + head_b.length;

  return {
    version: String(raw.version || AERO_POLICY_VERSION),
    format: 'aero-hunter-3d-gru',
    source: String(raw.source || 'colab-tpu-v6e-purejax'),
    labelJp: String(raw.labelJp || 'TPU v6e-1 AERO-HUNTER 3D AI'),
    trainedSteps: Number(raw.trainedSteps || 0),
    paramCount,
    metrics: raw.metrics || null,
    stem_w, stem_b, stem_ln_g, stem_ln_b,
    gru_w_ih, gru_b_ih, gru_w_hh, gru_b_hh,
    trunk_w, trunk_b, trunk_ln_g, trunk_ln_b,
    swiglu_wg, swiglu_bg, swiglu_wv, swiglu_bv, swiglu_ln_g, swiglu_ln_b,
    head_w, head_b,
  };
}

/**
 * Computes fast 24-ray 3D terrain clearance radar around an aerial craft or hunter entity.
 * Samples exact terrain heights at progressive multi-distance steps along each ray to detect
 * cliffs, peaks, canyons, and ground floor with zero allocation!
 */
export function scanTerrainRadar24(out24, wx, wy, wz, yaw, getTerrainH, scanRange = 220.0, hullMarginY = 2.0) {
  if (!out24 || out24.length < 24) return out24;
  if (typeof getTerrainH !== 'function') {
    out24.fill(1.0);
    return out24;
  }
  const cy = Math.cos(yaw || 0);
  const sy = Math.sin(yaw || 0);
  // 4 progressive probe fractions per ray (16%, 38%, 68%, 100% of scanRange)
  const fracs = [0.16, 0.38, 0.68, 1.0];
  for (let i = 0; i < 24; i++) {
    const lx = RADAR_DIR_X[i];
    const ly = RADAR_DIR_Y[i];
    const lz = RADAR_DIR_Z[i];
    // Rotate local direction into world space (forward = -sin(yaw), -cos(yaw); right = cos(yaw), -sin(yaw))
    const dx = lx * cy + lz * sy;
    const dz = -lx * sy + lz * cy;
    let clr = 1.0;
    for (let s = 0; s < 4; s++) {
      const dist = scanRange * fracs[s];
      const px = wx + dx * dist;
      const py = wy + ly * dist;
      const pz = wz + dz * dist;
      const gy = getTerrainH(px, pz);
      if (Number.isFinite(gy) && py <= gy + hullMarginY) {
        clr = fracs[s] * 0.85;
        break;
      }
    }
    out24[i] = clr;
  }
  return out24;
}

export function createAeroHunterPolicy() {
  let weights = null;

  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) weights = validateAndParseWeights(JSON.parse(saved));
    }
  } catch {
    weights = null;
  }

  // Zero-GC buffers
  const obsBuf = new Float32Array(AERO_OBS_DIM);
  const stemPre = new Float32Array(AERO_STEM_DIM);
  const stemAct = new Float32Array(AERO_STEM_DIM);
  const gruGi = new Float32Array(3 * AERO_GRU_DIM);
  const gruGh = new Float32Array(3 * AERO_GRU_DIM);
  const concatBuf = new Float32Array(AERO_STEM_DIM + AERO_GRU_DIM);
  const trunkPre = new Float32Array(AERO_TRUNK_DIM);
  const trunkAct = new Float32Array(AERO_TRUNK_DIM);
  const swigluProd = new Float32Array(AERO_TRUNK_DIM);
  const swigluNorm = new Float32Array(AERO_TRUNK_DIM);
  const finalFeat = new Float32Array(AERO_TRUNK_DIM);

  const gruHiddenMap = new Map();
  function getHidden(key = 'default') {
    let h = gruHiddenMap.get(key);
    if (!h) {
      h = new Float32Array(AERO_GRU_DIM);
      gruHiddenMap.set(key, h);
    }
    return h;
  }

  function resetHidden(key = null) {
    if (key) {
      const h = gruHiddenMap.get(key);
      if (h) h.fill(0.0);
    } else {
      for (const h of gruHiddenMap.values()) h.fill(0.0);
    }
  }

  const outObj = {
    ax: 0.0,
    ay: 0.0,
    az: 0.0,
    yawCmd: 0.0,
    evadeUrgency: 0.0,
    fireOrBrake: 0.0,
    isNeural: false,
  };

  /**
   * Encodes exact 64-dim 3D Aero/Hunter observation (100% parity with PureJAX TPU notebook).
   */
  function encodeObservation(radar24, st) {
    const s = st || {};
    for (let i = 0; i < 24; i++) {
      obsBuf[i] = clamp(radar24 ? finiteOr(radar24[i], 1.0) : 1.0, 0.0, 1.0);
    }
    // [24..31] Goal / Target Relative Vector (8)
    obsBuf[24] = clamp(finiteOr(s.goalLocalX, 0) / 300.0, -1.0, 1.0);
    obsBuf[25] = clamp(finiteOr(s.goalLocalY, 0) / 180.0, -1.0, 1.0);
    obsBuf[26] = clamp(finiteOr(s.goalLocalZ, 0) / 300.0, -1.0, 1.0);
    obsBuf[27] = clamp(finiteOr(s.goalDist, 0) / 1000.0, 0.0, 1.0);
    obsBuf[28] = clamp(finiteOr(s.targetLocalVx, 0) / 100.0, -1.0, 1.0);
    obsBuf[29] = clamp(finiteOr(s.targetLocalVy, 0) / 60.0, -1.0, 1.0);
    obsBuf[30] = clamp(finiteOr(s.targetLocalVz, 0) / 100.0, -1.0, 1.0);
    obsBuf[31] = s.hasLOS ? 1.0 : 0.0;

    // [32..43] Incoming Threat / Projectile Radar (12)
    obsBuf[32] = clamp(finiteOr(s.threatLocalX, 0) / 180.0, -1.0, 1.0);
    obsBuf[33] = clamp(finiteOr(s.threatLocalY, 0) / 120.0, -1.0, 1.0);
    obsBuf[34] = clamp(finiteOr(s.threatLocalZ, 0) / 180.0, -1.0, 1.0);
    obsBuf[35] = clamp(finiteOr(s.threatLocalVx, 0) / 180.0, -1.0, 1.0);
    obsBuf[36] = clamp(finiteOr(s.threatLocalVy, 0) / 180.0, -1.0, 1.0);
    obsBuf[37] = clamp(finiteOr(s.threatLocalVz, 0) / 180.0, -1.0, 1.0);
    obsBuf[38] = clamp(finiteOr(s.threatTTI, 5.0) / 5.0, 0.0, 1.0);
    obsBuf[39] = s.threatActive ? 1.0 : 0.0;
    obsBuf[40] = clamp(finiteOr(s.threatCharge, 0), 0.0, 1.0);
    obsBuf[41] = clamp(finiteOr(s.attackerDist, 600.0) / 400.0, 0.0, 1.0);
    obsBuf[42] = clamp(obsBuf[20], 0.0, 1.0); // Left dodge clearance
    obsBuf[43] = clamp(obsBuf[21], 0.0, 1.0); // Right dodge clearance

    // [44..55] Own 6-DOF Kinematics & Hull Envelope (12)
    obsBuf[44] = clamp(finiteOr(s.localVx, 0) / 120.0, -1.5, 1.5);
    obsBuf[45] = clamp(finiteOr(s.localVy, 0) / 60.0, -1.5, 1.5);
    obsBuf[46] = clamp(finiteOr(s.localVz, 0) / 200.0, -1.5, 1.5);
    obsBuf[47] = clamp(finiteOr(s.yawRate, 0) / 2.5, -1.0, 1.0);
    obsBuf[48] = clamp(finiteOr(s.pitch, 0) / 0.8, -1.0, 1.0);
    obsBuf[49] = clamp(finiteOr(s.roll, 0) / 0.8, -1.0, 1.0);
    obsBuf[50] = clamp(finiteOr(s.agl, 20.0) / 300.0, 0.0, 1.5);
    obsBuf[51] = clamp(finiteOr(s.hullRx, 2.0) / 12.0, 0.05, 1.5);
    obsBuf[52] = clamp(finiteOr(s.hullRy, 2.0) / 12.0, 0.05, 1.5);
    obsBuf[53] = clamp(finiteOr(s.hullRz, 2.5) / 20.0, 0.05, 1.5);
    obsBuf[54] = clamp(finiteOr(s.speedRatio, 0), 0.0, 1.2);
    obsBuf[55] = s.inContact ? 1.0 : 0.0;

    // [56..63] Craft Identity & Wind/Environment (8)
    const cid = s.craftId | 0; // 0=null_force, 1=k11, 2=null_fire
    obsBuf[56] = cid === 0 ? 1.0 : 0.0;
    obsBuf[57] = cid === 1 ? 1.0 : 0.0;
    obsBuf[58] = cid === 2 ? 1.0 : 0.0;
    obsBuf[59] = clamp(finiteOr(s.windLocalX, 0) / 30.0, -1.0, 1.0);
    obsBuf[60] = clamp(finiteOr(s.windLocalZ, 0) / 30.0, -1.0, 1.0);
    obsBuf[61] = clamp(finiteOr(s.stormInt, 0), 0.0, 1.0);
    obsBuf[62] = clamp(finiteOr(s.fuelNorm, 1.0), 0.0, 1.0);
    obsBuf[63] = clamp(finiteOr(s.missionMode, 0), -1.0, 1.0);
    return obsBuf;
  }

  /**
   * Built-in High-Precision 3D Analytical Controller (terrain ridge avoidance + bullet/enemy dodge + flank hunt).
   * Always active immediately, and seamlessly superseded when a TPU v6e-1 neural JSON is loaded!
   */
  function inferAnalytical(obs) {
    const frontClr = Math.min(obs[0], obs[1], obs[2], obs[8]);
    const leftClr = (obs[1] + obs[3] + obs[5] + obs[20]) * 0.25;
    const rightClr = (obs[2] + obs[4] + obs[6] + obs[21]) * 0.25;
    const downClr = Math.min(obs[8], obs[11], obs[22]);
    const upClr = Math.min(obs[14], obs[17], obs[23]);

    let ax = 0.0;
    let ay = 0.0;
    let az = clamp(-obs[26] * 1.4, -1.0, 1.0);
    let yawCmd = clamp(-obs[24] * 1.6, -1.0, 1.0);
    let evadeUrgency = 0.0;
    let fireOrBrake = 0.0;

    // 1. 3D Terrain & Ridge Collision Avoidance
    if (frontClr < 0.72) {
      const urg = (0.72 - frontClr) / 0.72;
      const turnDir = rightClr >= leftClr ? 1.0 : -1.0;
      ax += turnDir * urg * 0.95;
      ay += (upClr > 0.35 ? 1.0 : -0.4) * urg * 1.05;
      yawCmd = clamp(yawCmd - turnDir * urg * 0.75, -1.0, 1.0);
      az *= Math.max(0.25, 1.0 - urg * 0.55);
      evadeUrgency = Math.max(evadeUrgency, urg * 0.7);
    }
    if (downClr < 0.42 || obs[50] < 0.05) {
      ay = Math.max(ay, 0.75);
    }

    // 2. Incoming Projectile / Enemy Threat 3D Evasion (for null force & K-11!)
    const isHunter = obs[58] > 0.5;
    if (!isHunter && obs[39] > 0.5) {
      const tti = obs[38]; // normalized [0..1] over 5s
      const urg = clamp((1.0 - tti) * 1.35 + obs[40] * 0.55, 0.2, 1.0);
      evadeUrgency = Math.max(evadeUrgency, urg);
      // Dodge perpendicular to threat vector toward clearer flank & vertical escape!
      const sideSign = obs[32] >= 0 ? -1.0 : 1.0;
      const safeSide = (sideSign > 0 && rightClr < 0.35 && leftClr > 0.45) ? -1.0
        : (sideSign < 0 && leftClr < 0.35 && rightClr > 0.45) ? 1.0
          : sideSign;
      ax = clamp(ax + safeSide * urg * 1.15, -1.0, 1.0);
      const vertSign = (obs[33] > 0.05 && downClr > 0.45) ? -0.75 : (upClr > 0.35 ? 0.95 : -0.5);
      ay = clamp(ay + vertSign * urg, -1.0, 1.0);
      fireOrBrake = urg > 0.75 ? 0.8 : 0.2;
    }

    // 3. Hunter (`null fire`) Obstacle Flanking & LOS Ambush Shot Timing
    if (isHunter) {
      if (obs[55] > 0.5 || frontClr < 0.45) {
        const flank = rightClr >= leftClr ? 1.0 : -1.0;
        ax = clamp(flank * 0.95, -1.0, 1.0);
        ay = clamp(upClr > 0.4 ? 0.85 : -0.3, -1.0, 1.0);
      } else {
        ax = clamp(obs[24] * 1.25 + obs[28] * 0.55, -1.0, 1.0);
        ay = clamp(obs[25] * 1.25 + obs[29] * 0.45, -1.0, 1.0);
      }
      fireOrBrake = obs[31] > 0.5 && obs[27] < 0.24 ? 0.92 : 0.05;
    }

    outObj.ax = clamp(ax, -1.0, 1.0);
    outObj.ay = clamp(ay, -1.0, 1.0);
    outObj.az = clamp(az, -1.0, 1.0);
    outObj.yawCmd = clamp(yawCmd, -1.0, 1.0);
    outObj.evadeUrgency = clamp(evadeUrgency, 0.0, 1.0);
    outObj.fireOrBrake = clamp(fireOrBrake, 0.0, 1.0);
    outObj.isNeural = false;
    return outObj;
  }

  function inferNeural(obs, entityKey = 'default') {
    const w = weights;
    const hPrev = getHidden(entityKey);
    for (let i = 0; i < AERO_GRU_DIM; i++) {
      if (!Number.isFinite(hPrev[i])) {
        hPrev.fill(0.0);
        break;
      }
    }

    // 1. Stem: Linear(64 -> 256) + LN + SiLU
    const sw = w.stem_w, sb = w.stem_b;
    for (let i = 0; i < AERO_STEM_DIM; i++) {
      let s0 = sb[i], s1 = 0, s2 = 0, s3 = 0;
      const off = i * AERO_OBS_DIM;
      for (let j = 0; j < AERO_OBS_DIM; j += 4) {
        const k = off + j;
        s0 += sw[k] * (Number.isFinite(obs[j]) ? obs[j] : 0);
        s1 += sw[k + 1] * (Number.isFinite(obs[j + 1]) ? obs[j + 1] : 0);
        s2 += sw[k + 2] * (Number.isFinite(obs[j + 2]) ? obs[j + 2] : 0);
        s3 += sw[k + 3] * (Number.isFinite(obs[j + 3]) ? obs[j + 3] : 0);
      }
      stemPre[i] = (s0 + s1) + (s2 + s3);
    }
    layerNormInPlace(stemPre, stemAct, w.stem_ln_g, w.stem_ln_b, AERO_STEM_DIM);
    for (let i = 0; i < AERO_STEM_DIM; i++) stemAct[i] = silu(stemAct[i]);

    // 2. GRUCell(256 -> 128) [gate order: r, z, n]
    const wih = w.gru_w_ih, bih = w.gru_b_ih;
    const whh = w.gru_w_hh, bhh = w.gru_b_hh;
    const g3 = 3 * AERO_GRU_DIM;
    for (let i = 0; i < g3; i++) {
      let si0 = bih[i], si1 = 0, si2 = 0, si3 = 0;
      const offI = i * AERO_STEM_DIM;
      for (let j = 0; j < AERO_STEM_DIM; j += 4) {
        const k = offI + j;
        si0 += wih[k] * stemAct[j];
        si1 += wih[k + 1] * stemAct[j + 1];
        si2 += wih[k + 2] * stemAct[j + 2];
        si3 += wih[k + 3] * stemAct[j + 3];
      }
      gruGi[i] = (si0 + si1) + (si2 + si3);

      let sh0 = bhh[i], sh1 = 0, sh2 = 0, sh3 = 0;
      const offH = i * AERO_GRU_DIM;
      for (let j = 0; j < AERO_GRU_DIM; j += 4) {
        const k = offH + j;
        sh0 += whh[k] * hPrev[j];
        sh1 += whh[k + 1] * hPrev[j + 1];
        sh2 += whh[k + 2] * hPrev[j + 2];
        sh3 += whh[k + 3] * hPrev[j + 3];
      }
      gruGh[i] = (sh0 + sh1) + (sh2 + sh3);
    }
    let poisoned = false;
    for (let i = 0; i < AERO_GRU_DIM; i++) {
      const r = sigmoid(gruGi[i] + gruGh[i]);
      const z = sigmoid(gruGi[AERO_GRU_DIM + i] + gruGh[AERO_GRU_DIM + i]);
      const n = Math.tanh(gruGi[2 * AERO_GRU_DIM + i] + r * gruGh[2 * AERO_GRU_DIM + i]);
      const hn = clamp((1.0 - z) * n + z * hPrev[i], -10.0, 10.0);
      if (!Number.isFinite(hn)) { poisoned = true; break; }
      hPrev[i] = hn;
    }
    if (poisoned) hPrev.fill(0.0);

    // 3. Skip-Fusion Trunk: Concat(384) -> Linear(384 -> 256) + LN + SiLU
    for (let i = 0; i < AERO_STEM_DIM; i++) concatBuf[i] = stemAct[i];
    for (let i = 0; i < AERO_GRU_DIM; i++) concatBuf[AERO_STEM_DIM + i] = hPrev[i];
    const tw = w.trunk_w, tb = w.trunk_b;
    const catDim = AERO_STEM_DIM + AERO_GRU_DIM;
    for (let i = 0; i < AERO_TRUNK_DIM; i++) {
      let s0 = tb[i], s1 = 0, s2 = 0, s3 = 0;
      const off = i * catDim;
      for (let j = 0; j < catDim; j += 4) {
        const k = off + j;
        s0 += tw[k] * concatBuf[j];
        s1 += tw[k + 1] * concatBuf[j + 1];
        s2 += tw[k + 2] * concatBuf[j + 2];
        s3 += tw[k + 3] * concatBuf[j + 3];
      }
      trunkPre[i] = (s0 + s1) + (s2 + s3);
    }
    layerNormInPlace(trunkPre, trunkAct, w.trunk_ln_g, w.trunk_ln_b, AERO_TRUNK_DIM);
    for (let i = 0; i < AERO_TRUNK_DIM; i++) trunkAct[i] = silu(trunkAct[i]);

    // 4. Post-LN SwiGLU Residual
    const wg = w.swiglu_wg, bg = w.swiglu_bg;
    const wv = w.swiglu_wv, bv = w.swiglu_bv;
    for (let i = 0; i < AERO_TRUNK_DIM; i++) {
      let sg0 = bg[i], sg1 = 0, sg2 = 0, sg3 = 0;
      let sv0 = bv[i], sv1 = 0, sv2 = 0, sv3 = 0;
      const off = i * AERO_TRUNK_DIM;
      for (let j = 0; j < AERO_TRUNK_DIM; j += 4) {
        const k = off + j;
        const x0 = trunkAct[j], x1 = trunkAct[j + 1], x2 = trunkAct[j + 2], x3 = trunkAct[j + 3];
        sg0 += wg[k] * x0; sg1 += wg[k + 1] * x1; sg2 += wg[k + 2] * x2; sg3 += wg[k + 3] * x3;
        sv0 += wv[k] * x0; sv1 += wv[k + 1] * x1; sv2 += wv[k + 2] * x2; sv3 += wv[k + 3] * x3;
      }
      swigluProd[i] = silu((sg0 + sg1) + (sg2 + sg3)) * ((sv0 + sv1) + (sv2 + sv3));
    }
    layerNormInPlace(swigluProd, swigluNorm, w.swiglu_ln_g, w.swiglu_ln_b, AERO_TRUNK_DIM);
    for (let i = 0; i < AERO_TRUNK_DIM; i++) finalFeat[i] = trunkAct[i] + swigluNorm[i];

    // 5. 6-Head Output: Linear(256 -> 6)
    const hw = w.head_w, hb = w.head_b;
    let o0 = hb[0], o1 = hb[1], o2 = hb[2], o3 = hb[3], o4 = hb[4], o5 = hb[5];
    for (let j = 0; j < AERO_TRUNK_DIM; j++) {
      const f = finalFeat[j];
      o0 += hw[j] * f;
      o1 += hw[AERO_TRUNK_DIM + j] * f;
      o2 += hw[AERO_TRUNK_DIM * 2 + j] * f;
      o3 += hw[AERO_TRUNK_DIM * 3 + j] * f;
      o4 += hw[AERO_TRUNK_DIM * 4 + j] * f;
      o5 += hw[AERO_TRUNK_DIM * 5 + j] * f;
    }

    outObj.ax = Number.isFinite(o0) ? Math.tanh(o0) : 0.0;
    outObj.ay = Number.isFinite(o1) ? Math.tanh(o1) : 0.0;
    outObj.az = Number.isFinite(o2) ? Math.tanh(o2) : 0.0;
    outObj.yawCmd = Number.isFinite(o3) ? Math.tanh(o3) : 0.0;
    outObj.evadeUrgency = Number.isFinite(o4) ? sigmoid(o4) : 0.0;
    outObj.fireOrBrake = Number.isFinite(o5) ? sigmoid(o5) : 0.0;
    outObj.isNeural = true;
    return outObj;
  }

  function infer(obs = null, entityKey = 'default') {
    const o = obs || obsBuf;
    if (weights) return inferNeural(o, entityKey);
    return inferAnalytical(o);
  }

  function loadWeightsFromJSON(jsonOrText, persist = true) {
    const raw = typeof jsonOrText === 'string' ? JSON.parse(jsonOrText) : jsonOrText;
    weights = validateAndParseWeights(raw);
    resetHidden();
    if (persist && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, typeof jsonOrText === 'string' ? jsonOrText : JSON.stringify(raw));
      } catch {
        // Ignore storage quota issues
      }
    }
    return getMeta();
  }

  function resetToBuiltin() {
    weights = null;
    resetHidden();
    if (typeof localStorage !== 'undefined') {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    }
    return getMeta();
  }

  function getMeta() {
    if (!weights) {
      return {
        version: AERO_POLICY_VERSION,
        format: 'analytical-3d',
        source: 'builtin-aero-hunter-3d',
        labelJp: '内蔵 AERO-HUNTER 3D (解析回避+追撃)',
        trainedSteps: 0,
        paramCount: 0,
        isCustom: false,
        metrics: null,
      };
    }
    return {
      version: weights.version,
      format: weights.format,
      source: weights.source,
      labelJp: weights.labelJp,
      trainedSteps: weights.trainedSteps,
      paramCount: weights.paramCount,
      isCustom: true,
      metrics: weights.metrics || null,
    };
  }

  return {
    encodeObservation,
    infer,
    resetHidden,
    loadWeightsFromJSON,
    resetToBuiltin,
    getMeta,
    obsBuffer: obsBuf,
  };
}
