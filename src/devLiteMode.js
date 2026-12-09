import * as THREE from 'three';
import { TEXTURE_AVG_COLORS } from './texturePalette.js';

export const STORAGE_DEV_LITE_KEY = 'narrow50_dev_lite';

// Secret Developer Ultra-Ultra-Light Mode keyboard shortcuts (strictly using 1-9 & a-h, zero WASD/E/F/C conflict!):
//   1) Simultaneous chord: Hold [7] + [g] + [h]
//   2) Sequential code:    Press [1] -> [3] -> [7] -> [g] -> [h] within 2.8 seconds
export const DEV_LITE_CHORD_KEYS = ['7', 'g', 'h'];
export const DEV_LITE_SEQ = '137gh';

function detectInitialDevLite() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('devlite');
    if (q === '1' || q === 'true') {
      try { localStorage.setItem(STORAGE_DEV_LITE_KEY, '1'); } catch (_) {}
      return true;
    }
    if (q === '0' || q === 'false') {
      try { localStorage.setItem(STORAGE_DEV_LITE_KEY, '0'); } catch (_) {}
      return false;
    }
    return localStorage.getItem(STORAGE_DEV_LITE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

let _devLiteActive = detectInitialDevLite();
let _devLiteBooted = _devLiteActive;
const _listeners = new Set();

export function isDevLiteActive() {
  return _devLiteActive;
}

export function wasBootedInDevLite() {
  return _devLiteBooted;
}

export function onDevLiteChange(fn) {
  if (typeof fn === 'function') _listeners.add(fn);
  return () => _listeners.delete(fn);
}

export function setDevLiteActive(enabled, persist = true) {
  const next = Boolean(enabled);
  const changed = next !== _devLiteActive;
  _devLiteActive = next;
  if (persist && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_DEV_LITE_KEY, next ? '1' : '0');
    } catch (_) {}
  }
  if (changed) {
    for (const fn of _listeners) {
      try { fn(next); } catch (_) {}
    }
  }
  return next;
}

/**
 * Lightweight Material Swapper for DEV HYPER-LITE Mode:
 * Replaces heavy PBR MeshStandardMaterial / MeshPhysicalMaterial (GGX + NormalMap + 13 Lights + PCF Shadows)
 * with ultra-fast flat-shaded/Lambert materials carrying exact precomputed average albedo colors (ZERO texture
 * fetches, ZERO normal maps, ~5-6x fewer fragment ALU ops!), and cleanly restores original materials on exit!
 */
export class DevLiteMaterialSwapper {
  constructor() {
    this._liteCache = new WeakMap();
    this._savedOrig = new WeakMap();
    this._swappedMeshes = new Set();
    this._active = false;
  }

  _toLiteMaterial(orig) {
    if (!orig) return orig;
    if (orig.isShaderMaterial || orig.isRawShaderMaterial || orig.isPointsMaterial || orig.isLineBasicMaterial || orig.isSpriteMaterial) {
      return orig;
    }
    const cached = this._liteCache.get(orig);
    if (cached) return cached;

    let baseCol = orig.color ? orig.color.clone() : new THREE.Color(0xcccccc);
    const texName = orig.map?.userData?.texName || orig.userData?.batchTex?.name || null;
    if (texName && TEXTURE_AVG_COLORS[texName]) {
      const [r, g, b] = TEXTURE_AVG_COLORS[texName];
      const texCol = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
      baseCol.multiply(texCol);
    }

    const lite = new THREE.MeshLambertMaterial({
      color: baseCol,
      vertexColors: Boolean(orig.vertexColors),
      transparent: Boolean(orig.transparent),
      opacity: Number.isFinite(orig.opacity) ? orig.opacity : 1.0,
      side: orig.side ?? THREE.FrontSide,
      depthWrite: orig.depthWrite ?? true,
      depthTest: orig.depthTest ?? true,
      alphaTest: orig.alphaTest || 0,
      emissive: orig.emissive ? orig.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: Number.isFinite(orig.emissiveIntensity) ? orig.emissiveIntensity : 0,
      fog: orig.fog !== false,
    });
    lite.userData._isDevLiteMat = true;
    this._liteCache.set(orig, lite);
    return lite;
  }

  applyToSubtree(root, enabled) {
    this._active = Boolean(enabled);
    if (!root) return;
    if (this._active) {
      root.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        if (!this._savedOrig.has(obj)) {
          this._savedOrig.set(obj, obj.material);
          this._swappedMeshes.add(obj);
        }
        const orig = this._savedOrig.get(obj);
        if (Array.isArray(orig)) {
          obj.material = orig.map((m) => this._toLiteMaterial(m));
        } else {
          obj.material = this._toLiteMaterial(orig);
        }
      });
    } else {
      for (const obj of this._swappedMeshes) {
        const orig = this._savedOrig.get(obj);
        if (orig) obj.material = orig;
      }
      this._swappedMeshes.clear();
    }
  }
}

/**
 * Installs global Developer Secret Key Trigger (1-9, a-h combinations only):
 *  - Chord:    Hold [7] + [g] + [h]
 *  - Sequence: Type [1][3][7][g][h] within 2.8 seconds
 */
export function installDevLiteKeyTrigger(onToggle) {
  if (typeof window === 'undefined') return () => {};
  const held = new Set();
  let chordLatched = false;
  let seqBuf = '';
  let seqLastTs = 0;

  const isTypingTarget = (ev) => {
    const t = ev.target;
    if (!t) return false;
    const tag = (t.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(t.isContentEditable);
  };

  const normalizeKey = (ev) => {
    const k = String(ev.key || '').toLowerCase();
    if (/^[1-9a-h]$/.test(k)) return k;
    const c = String(ev.code || '');
    if (c.startsWith('Digit') && c.length === 6 && c[5] >= '1' && c[5] <= '9') return c[5];
    if (c.startsWith('Key') && c.length === 4) {
      const ch = c[3].toLowerCase();
      if (ch >= 'a' && ch <= 'h') return ch;
    }
    return '';
  };

  const onKeyDown = (ev) => {
    if (isTypingTarget(ev)) return;
    const k = normalizeKey(ev);
    if (!k) {
      if (!ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey) seqBuf = '';
      return;
    }
    held.add(k);

    // 1) Simultaneous chord check: [7] + [g] + [h]
    if (!chordLatched && DEV_LITE_CHORD_KEYS.every((req) => held.has(req))) {
      chordLatched = true;
      seqBuf = '';
      ev.preventDefault?.();
      onToggle('chord:7+g+h');
      return;
    }

    // 2) Sequential code check: [1] -> [3] -> [7] -> [g] -> [h]
    if (!ev.repeat) {
      const now = performance.now();
      if (now - seqLastTs > 2800) seqBuf = '';
      seqLastTs = now;
      seqBuf = (seqBuf + k).slice(-DEV_LITE_SEQ.length);
      if (seqBuf === DEV_LITE_SEQ) {
        seqBuf = '';
        onToggle('seq:137gh');
      }
    }
  };

  const onKeyUp = (ev) => {
    const k = normalizeKey(ev);
    if (k) held.delete(k);
    if (!DEV_LITE_CHORD_KEYS.every((req) => held.has(req))) {
      chordLatched = false;
    }
  };

  const onBlur = () => {
    held.clear();
    chordLatched = false;
    seqBuf = '';
  };

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);

  return () => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
  };
}
