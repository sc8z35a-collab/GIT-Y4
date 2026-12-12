import { VEHICLE_CONTACT_GLSL, contactUniforms } from '../vehicleContact.js';
import { createCrownTexture } from './terrenoCrowns.js';
import { TERRENO_RELIEF_GLSL } from './terrenoReliefGlsl.js';
import * as THREE from 'three';
import woodlandUrl from './surfaces/woodland.webp?url';
import bedrockUrl from './surfaces/bedrock.webp?url';
import riverbedUrl from './surfaces/riverbed.webp?url';
import snowUrl from './surfaces/snow.webp?url';
import meadowUrl from './surfaces/meadow.webp?url';
import { TERRENO_WORLD, SUBTERRANEAN_PORTALS, NATURAL_FORDS } from './terrenoConfig.js';
import { fastNoiseLUT } from './terrenoGeologyEngine.js';
import { isDevLiteActive } from '../devLiteMode.js';
import {
  TERRENO_ATMO_UNIFORMS_GLSL,
  TERRENO_ATMO_FUNCTIONS_GLSL,
} from './terrenoAtmosphereGlsl.js';

/**
 * TERRENO 10.0 Engine — Ultra-Fast Reversed-Z Early-Z Geometry Clipmap Renderer
 */

const CLIPMAP_LEVELS = 14; // 0.75m underfoot -> ~98 km radius horizon + distant mountain skirt across 150×200km!

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function samplePeriodicNoise(u, v, freq, offX, offY) {
  const gx = u * freq;
  const gy = v * freq;
  const xi = Math.floor(gx);
  const yi = Math.floor(gy);
  const fx = gx - xi;
  const fy = gy - yi;
  const ux = fx * fx * (3.0 - 2.0 * fx);
  const uy = fy * fy * (3.0 - 2.0 * fy);
  const x0 = ((xi % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y0 = ((yi % freq) + freq) % freq;
  const y1 = (y0 + 1) % freq;
  const a = fastNoiseLUT(x0 + offX, y0 + offY);
  const b = fastNoiseLUT(x1 + offX, y0 + offY);
  const c = fastNoiseLUT(x0 + offX, y1 + offY);
  const d = fastNoiseLUT(x1 + offX, y1 + offY);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function makeLiteTerrainStub(kind) {
  const rgb = kind === 'forest' ? [48, 76, 34]
    : (kind === 'rock' ? [92, 96, 102]
      : (kind === 'meadow' ? [74, 108, 42] : [112, 108, 100]));
  const tex = new THREE.DataTexture(new Uint8Array([rgb[0], rgb[1], rgb[2], 128]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  tex.userData._isDevLiteStub = true;
  return tex;
}

/**
 * Ultra-fast 128×128 Seamless Toroidal PBR Albedo(RGB) + MicroHeight(A) Generator (< 1ms each!)
 * Uses exact per-octave periodic wrapping -> bit-exact 0.000 edge seams across all 4 octaves!
 */
function createSeamlessPbrTextureFast(kind, forceFull = false) {
  if (!forceFull && isDevLiteActive()) {
    return makeLiteTerrainStub(kind);
  }
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const seedOff = kind === 'forest' ? 11 : (kind === 'rock' ? 73 : (kind === 'meadow' ? 139 : 197));

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Strictly periodic modulo-wrapped octaves (8, 16, 32, 64) -> 100% seamless tile!
      const n1 = samplePeriodicNoise(u, v, 8, seedOff, seedOff + 3);
      const n2 = samplePeriodicNoise(u, v, 16, seedOff + 19, seedOff + 37);
      const n3 = samplePeriodicNoise(u, v, 32, seedOff + 53, seedOff + 71);
      const n4 = samplePeriodicNoise(u, v, 64, seedOff + 89, seedOff + 107);
      const fbm = n1 * 0.34 + n2 * 0.28 + n3 * 0.22 + n4 * 0.16;

      let r = 0, g = 0, b = 0, h = fbm;
      if (kind === 'forest') {
        const mossPatch = clamp01((n1 * 0.50 + n2 * 0.35 + n3 * 0.15 - 0.38) * 3.1);
        const needleMat = clamp01((n3 * 0.58 + n4 * 0.42 - 0.50) * 3.2);
        const grain = (n4 - 0.5) * 30.0;
        const soilR = 44 + fbm * 30 + grain * 0.65;
        const soilG = 37 + fbm * 24 + grain * 0.55;
        const soilB = 25 + fbm * 16 + grain * 0.40;
        const mossR = 32 + n2 * 24 + grain * 0.45;
        const mossG = 66 + n1 * 38 + n3 * 18 + grain * 0.70;
        const mossB = 24 + n2 * 14 + grain * 0.35;
        r = soilR * (1 - mossPatch) + mossR * mossPatch + needleMat * 38;
        g = soilG * (1 - mossPatch) + mossG * mossPatch + needleMat * 22;
        b = soilB * (1 - mossPatch) + mossB * mossPatch + needleMat * 8;
        h = clamp01(fbm * 0.52 + mossPatch * 0.28 + needleMat * 0.14 + n4 * 0.12);
      } else if (kind === 'rock') {
        const ridge = 1.0 - Math.abs(n2 * 2.0 - 1.0);
        const c1 = 1.0 - Math.abs(n3 * 2.0 - 1.0);
        const crack1 = c1 * c1 * c1 * c1;
        const strata = Math.sin((v * 8.0 + n1 * 0.65 + n2 * 0.30) * 6.2831853) * 0.5 + 0.5;
        const base = 72 + fbm * 56 + strata * 30 - crack1 * 62;
        const quartz = (n4 - 0.5) * 44;
        const lichen = Math.max(0, (n1 * 0.55 + n3 * 0.45 - 0.68) * 3.0);
        r = base + quartz + lichen * 20;
        g = base + quartz * 0.96 + 3 + lichen * 32;
        b = base + quartz * 0.92 + 6 + lichen * 12;
        h = clamp01(0.42 + ridge * 0.36 + strata * 0.18 - crack1 * 0.52 + (n4 - 0.5) * 0.14);
      } else if (kind === 'meadow') {
        const blade = (1.0 - Math.abs(n3 * 2.0 - 1.0)) * 0.55 + n4 * 0.45;
        const dryThatch = clamp01((n1 * 0.52 + n3 * 0.48 - 0.58) * 3.0);
        const grain = (n4 - 0.5) * 26;
        r = 56 + blade * 28 + dryThatch * 46 + grain * 0.55;
        g = 88 + blade * 42 + dryThatch * 22 + grain * 0.72;
        b = 32 + blade * 14 + dryThatch * 10 + grain * 0.35;
        h = clamp01(0.24 + blade * 0.54 + fbm * 0.22);
      } else if (kind === 'snow') {
        r = 168 + fbm * 72;
        g = r + 5;
        b = r + 13;
      } else {
        // Angular river cobbles & scree gravel
        const cobble = (1.0 - Math.abs(n3 * 2.0 - 1.0)) * 0.58 + n4 * 0.42;
        const base = 84 + (n1 * 0.5 + n2 * 0.5) * 34 + (cobble - 0.42) * 92 + (n4 - 0.5) * 34;
        r = base + 6;
        g = base + 4;
        b = base - 2;
        h = clamp01(0.24 + cobble * 0.68 + n1 * 0.08);
      }

      const idx = (row + x) << 2;
      data[idx] = r < 0 ? 0 : (r > 255 ? 255 : r | 0);
      data[idx + 1] = g < 0 ? 0 : (g > 255 ? 255 : g | 0);
      data[idx + 2] = b < 0 ? 0 : (b > 255 ? 255 : b | 0);
      data[idx + 3] = (h * 255) | 0;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build a zero-overlap watertight clipmap ring geometry.
 * Hollow rings omit the exact [-half/2, +half/2 + 1) square (17×17 cells) so inner ring L-1
 * plus a parity-aligned 1-cell L-trim partition [-half/2, +half/2 + 1) with ZERO coplanar Z-fighting
 * and ZERO cracks!
 */
function buildClipmapRingGeometry(half, solid) {
  const holeMin = -(half >> 1);
  const holeMax = (half >> 1) + 1;

  const positions = [];
  const indices = [];
  const span = half * 2 + 1;
  const vMap = new Int32Array(span * span).fill(-1);

  const getVert = (gx, gz) => {
    const key = (gz + half) * span + (gx + half);
    let idx = vMap[key];
    if (idx === -1) {
      idx = positions.length / 3;
      positions.push(gx, 0, gz);
      vMap[key] = idx;
    }
    return idx;
  };

  for (let gz = -half; gz < half; gz++) {
    for (let gx = -half; gx < half; gx++) {
      if (!solid && gx >= holeMin && gx < holeMax && gz >= holeMin && gz < holeMax) continue;
      const a = getVert(gx, gz);
      const b = getVert(gx + 1, gz);
      const c = getVert(gx, gz + 1);
      const d = getVert(gx + 1, gz + 1);
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Build the 1-cell parity-aligned L-shaped interior trim (pure translation -> 100% CCW FrontSide winding):
 *   - Vertical strip (position.y = 1): gx ∈ [0, 1], gz ∈ [-half/2, +half/2 + 1] (shifted by aTrimShift.xy)
 *   - Horizontal strip (position.y = 2): gx ∈ [-half/2, +half/2], gz ∈ [0, 1] (shifted by aTrimShift.zw)
 */
function buildClipmapTrimGeometry(half) {
  const innerHalf = half >> 1;
  const positions = [];
  const indices = [];

  const pushQuad = (x0, z0, x1, z1, stripId) => {
    const base = positions.length / 3;
    positions.push(
      x0, stripId, z0,
      x1, stripId, z0,
      x0, stripId, z1,
      x1, stripId, z1,
    );
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  };

  // Vertical 1-cell strip (17 cells when half=16)
  for (let gz = -innerHalf; gz <= innerHalf; gz++) {
    pushQuad(0, gz, 1, gz + 1, 1.0);
  }
  // Horizontal 1-cell strip (16 cells when half=16)
  for (let gx = -innerHalf; gx < innerHalf; gx++) {
    pushQuad(gx, 0, gx + 1, 1, 2.0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

const TERRAIN_VERTEX_SHADER = /* glsl */ `
precision highp float;

#include <shadowmap_pars_vertex>

attribute vec4 aRingData;  // xy = ringOriginXZ, z = gridStep, w = morphEnable
attribute vec4 aTrimShift; // xy = vertical L-trim offset, zw = horizontal L-trim offset

uniform sampler2D uGeoMap;
uniform sampler2D uNormalMap;
uniform sampler2D uHorizonMap;
uniform sampler2D uMicroNoiseTex;
uniform vec2 uWorldMin;
uniform vec2 uWorldMax;
uniform vec2 uWorldSize;
uniform vec2 uAtlasSize;
uniform vec2 uEcoAtlasSize;
uniform float uHalfExtent;
uniform vec2 uCompoundCenter;
uniform float uCompoundFlatR;
uniform float uCompoundBlendR;
uniform float uCompoundGroundY;
uniform vec2 uVillageCenter;
uniform float uVillageFlatR;
uniform float uVillageBlendR;
uniform float uVillageGroundY;
uniform vec4 uSouthRect;
uniform float uSouthRectY;
uniform float uSouthRectBlend;
uniform float uMinSurfaceLocalY;
uniform float uMaxSurfaceLocalY;
uniform vec2 uFords[8]; // x = z, y = halfLen
uniform vec4 uBraidedIslands[12]; // xy = center, z = waterY, w = active

varying vec3 vWorldPos;
varying vec3 vRelative;
varying vec4 vGeo;
varying float vOutRim;
varying float vCamDist;
varying float vCanopyLift;
varying float vRivSup;
#ifdef USE_LOGDEPTHBUF
  varying float vFragDepth;
  varying float vIsPerspective;
#endif

// 1:1 BIT-IDENTICAL to CPU sampleSharedMicroLut!
float sampleMicroLut(vec2 p) {
  return texture2D(uMicroNoiseTex, (p + 0.5) / 256.0).r;
}

float quinticSmoothstep(float e0, float e1, float x) {
  float t = clamp((x - e0) / max(abs(e1 - e0), 1e-6), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// 1:1 BIT-IDENTICAL to CPU evalMainRiver(z) in terrenoConfig.js!
vec4 evalMainRiverGLSL(float z) {
  float t = clamp((z - uWorldMin.y) / uWorldSize.y, 0.0, 1.0);
  float rx = 340.0
    + sin(z * 0.00016 + 0.18) * 2800.0
    + sin(z * 0.00042 - 0.55) * 950.0
    + cos(z * 0.00009 + 0.35) * 1150.0
    - 1205.0 * exp(-((z * z) / (2600.0 * 2600.0)));
  float bedY = 22.0 * (1.0 - t) - 24.0 * t - 4.2;
  float halfWidth = 18.0 + 38.0 * pow(max(t, 1e-6), 0.92) + sin(z * 0.00085) * 5.0;
  float waterDepth = 2.1 + 2.4 * t;
  return vec4(rx, bedY, bedY + waterDepth, halfWidth);
}

float evalFordFactorGLSL(float z) {
  float best = 0.0;
  for (int i = 0; i < 8; i++) {
    float hl = uFords[i].y;
    if (hl > 0.5) {
      float dz = abs(z - uFords[i].x);
      if (dz < hl * 2.2) {
        float w = 1.0 - quinticSmoothstep(hl * 0.55, hl * 2.2, dz);
        best = max(best, w);
      }
    }
  }
  return best;
}

${TERRENO_RELIEF_GLSL}

float evalSouthRectWeight(vec2 xz) {
  vec2 d = max(max(uSouthRect.xz - xz, xz - uSouthRect.yw), vec2(0.0));
  float dist = length(d);
  float t = clamp(dist / max(uSouthRectBlend, 0.001), 0.0, 1.0);
  return 1.0 - t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

vec4 sampleGeoBilinear(vec2 xz) {
  vec2 gridPos = ((xz - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0);
  gridPos = clamp(gridPos, vec2(0.0), uAtlasSize - 1.0001);
#ifdef USE_HW_FLOAT_LINEAR
  return texture2D(uGeoMap, (gridPos + 0.5) / uAtlasSize);
#else
  vec2 i0 = floor(gridPos);
  vec2 f = gridPos - i0;
  vec2 invS = 1.0 / uAtlasSize;
  vec4 c00 = texture2D(uGeoMap, (i0 + vec2(0.5, 0.5)) * invS);
  vec4 c10 = texture2D(uGeoMap, (i0 + vec2(1.5, 0.5)) * invS);
  vec4 c01 = texture2D(uGeoMap, (i0 + vec2(0.5, 1.5)) * invS);
  vec4 c11 = texture2D(uGeoMap, (i0 + vec2(1.5, 1.5)) * invS);
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
#endif
}

void main() {
  // 1. Crack-Free Outer 22% Odd-Vertex Horizontal Geomorphing + L-Trim Parity Alignment!
  vec2 g = position.xz;
  if (position.y > 0.5) {
    g += (position.y < 1.5) ? aTrimShift.xy : aTrimShift.zw;
  }
  float edgeFrac = max(abs(g.x), abs(g.y)) / uHalfExtent;
  float morph = smoothstep(0.76, 0.995, edgeFrac) * aRingData.w;
  vec2 odd = abs(mod(g, 2.0));
  vec2 gMorphed = g - odd * morph;

  vec2 xz = aRingData.xy + gMorphed * aRingData.z;
  vec2 atlasUv = clamp((((xz - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0) + 0.5) / uAtlasSize, 0.0005, 0.9995);
  vec2 ecoUv = clamp((((xz - uWorldMin) / uWorldSize) * (uEcoAtlasSize - 1.0) + 0.5) / uEcoAtlasSize, 0.001, 0.999);

  // 2. Sample Geomorphology + Pre-Baked Macro Slope + 1:1 Analytical River/Ford/Settlement Parity!
  vec4 geo = sampleGeoBilinear(xz);
  vec4 nrmPack = texture2D(uNormalMap, atlasUv);
  float macroSlope = nrmPack.b / 0.45;

  float dComp = length(xz - uCompoundCenter);
  float dVill = length(xz - uVillageCenter);
  float compW = dComp < uCompoundBlendR ? (1.0 - quinticSmoothstep(uCompoundFlatR, uCompoundBlendR, dComp)) : 0.0;
  float villW = dVill < uVillageBlendR ? (1.0 - quinticSmoothstep(uVillageFlatR, uVillageBlendR, dVill)) : 0.0;
  float southW = evalSouthRectWeight(xz);

  // Analytical sub-grid Kurosugi River, 8 Natural Fords & Braided Islands (1:1 parity with CPU getTerrainHeightAt!)
  vec4 rv = evalMainRiverGLSL(xz.y);
  float dxRiv = abs(xz.x - rv.x);
  float rivCarveOuter = rv.w + 52.0;
  float rivW = 0.0;
  float rivSup = 0.0;
  float targetRivY = 0.0;
  if (dxRiv < rivCarveOuter) {
    float fordW = evalFordFactorGLSL(xz.y);
    float effBed = rv.y + fordW * max(0.0, (rv.z - 0.42) - rv.y);
    float bankBenchY = rv.z + 2.15;
    if (dxRiv <= rv.w * 0.78) {
      targetRivY = effBed;
    } else if (dxRiv <= rv.w + 16.0) {
      float bankT = quinticSmoothstep(rv.w * 0.78, rv.w + 16.0, dxRiv);
      targetRivY = mix(effBed, bankBenchY, bankT);
    } else {
      targetRivY = bankBenchY + (dxRiv - (rv.w + 16.0)) * 0.08;
    }
    if (fordW < 0.99 && dxRiv < rv.w + 8.0) {
      float islMask = 1.0 - fordW;
      for (int bi = 0; bi < 12; bi++) {
        vec4 bIsl = uBraidedIslands[bi];
        if (bIsl.w > 0.5) {
          float bdz = xz.y - bIsl.y;
          float abdz = abs(bdz);
          if (abdz < 120.0) {
            float bdx = (xz.x - (rv.x + bIsl.x)) * (1.0 / 7.0);
            float bdzN = bdz * (1.0 / 64.0);
            float zEnv = 1.0 - quinticSmoothstep(70.0, 120.0, abdz);
            float islMound = (zEnv * islMask) / (1.0 + bdx * bdx + bdzN * bdzN);
            targetRivY = max(targetRivY, rv.z - 0.5 + islMound * 2.45);
          }
        }
      }
    }
    rivW = 1.0 - quinticSmoothstep(rv.w + 14.0, rivCarveOuter, dxRiv);
    rivSup = 1.0 - quinticSmoothstep(rv.w * 0.75, rv.w + 24.0, dxRiv);
  }

  float sup = max(max(geo.a, max(compW, villW)), max(southW, rivSup));
  float y = geo.r + terrainRelief(uMicroNoiseTex, xz, macroSlope, sup, geo.r);
  if (rivW > 0.0) y = mix(y, targetRivY, rivW);
  if (compW > 0.0) y = mix(y, uCompoundGroundY, compW);
  if (villW > 0.0) y = mix(y, uVillageGroundY, villW);
  if (southW > 0.0) y = mix(y, uSouthRectY, southW);
  y = clamp(y, uMinSurfaceLocalY, uMaxSurfaceLocalY);

  // 3. Majestic Distant Mountain Horizon Skirt beyond 150 km × 200 km world rim (respects 1,500m ceiling!)
  vec2 over = max(vec2(0.0), max(uWorldMin - xz, xz - uWorldMax));
  float outDist = length(over);
  if (outDist > 0.0) {
    float farRange = (abs(sin(xz.x * 0.00024 + 0.7) * cos(xz.y * 0.00022 - 0.4)) * 220.0
                    + abs(sin((xz.x - xz.y) * 0.00017)) * 140.0) * smoothstep(0.0, 4600.0, outDist);
    float skirtDrop = smoothstep(5500.0, 26000.0, outDist) * 260.0;
    y = min(uMaxSurfaceLocalY, y + farRange - skirtDrop);
  }

  // 4. PLUSH VOLUMETRIC DISTANT MOUNTAIN CANOPY SILHOUETTE LIFT (> 260m):
  //    Lifts forested ridges by actual mature tree-crown height (+14..+24m) with pillowy
  //    treetop billows, strictly suppressed over settlements, NULL EREA & Kurosugi River!
  float camDist = length(vec3(xz.x, y, xz.y) - cameraPosition);
  float canopyClear = (1.0 - max(compW, villW)) * (1.0 - southW) * (1.0 - rivSup);
  float canopyDens = texture2D(uHorizonMap, ecoUv).a * canopyClear * (1.0 - smoothstep(0.0, 1400.0, outDist) * 0.35);
  float farCanopyDist = smoothstep(240.0, 620.0, camDist);
  float billow = sampleMicroLut(xz * 0.032) * 0.65 + sampleMicroLut(xz * 0.085) * 0.35;
  float canopyLift = farCanopyDist * canopyDens * (10.0 + billow * 16.0);
  y += canopyLift;

  vec3 worldPos = vec3(xz.x, y, xz.y);
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * vec4(worldPos, 1.0);
  #endif
  vWorldPos = worldPos;
  vRelative = worldPos - cameraPosition;
  vGeo = geo;
  vOutRim = smoothstep(0.0, 1400.0, outDist);
  vCamDist = camDist;
  vCanopyLift = canopyLift;
  vRivSup = rivSup;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  #ifdef USE_LOGDEPTHBUF
    vFragDepth = 1.0 + gl_Position.w;
    vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
  #endif
}
`;

const TERRAIN_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uNormalMap;
uniform sampler2D uHorizonMap;
uniform sampler2D uLithoMap;
uniform sampler2D uSoilEcoMap;
uniform sampler2D uMicroNoiseTex;
uniform sampler2D uTexForest;
uniform sampler2D uTexRock;
uniform sampler2D uTexGravel;
uniform sampler2D uTexMeadow;
uniform sampler2D uTexSnow;
uniform sampler2D uCrowns;
${VEHICLE_CONTACT_GLSL}

${TERRENO_RELIEF_GLSL}

uniform vec2 uWorldMin;
uniform vec2 uWorldSize;
uniform vec2 uAtlasSize;
uniform vec2 uEcoAtlasSize;
uniform vec2 uCompoundCenter;
uniform vec2 uVillageCenter;
uniform float uBaseElevationASL;
uniform vec4 uSouthRect;
uniform float uSouthRectBlend;
uniform vec4 uSubPortals[6]; // xy = center, z = cutout radius, w = active
uniform float uDevLite;

${TERRENO_ATMO_UNIFORMS_GLSL}

varying vec3 vWorldPos;
varying vec3 vRelative;
varying vec4 vGeo;
varying float vOutRim;
varying float vCamDist;
varying float vCanopyLift;
varying float vRivSup;
#include <common>
#include <packing>
#include <shadowmap_pars_fragment>
#include <logdepthbuf_pars_fragment>

float lutNoise(vec2 p) {
  return texture2D(uMicroNoiseTex, (p + 0.5) / 256.0).r;
}

vec3 toLinear(vec3 srgb) {
  return srgb * srgb; // Fast gamma approximation (~4× faster than pow(x, 2.2) on mobile/SwiftShader!)
}

float evalSouthRectWeight(vec2 xz) {
  vec2 d = max(max(uSouthRect.xz - xz, xz - uSouthRect.yw), vec2(0.0));
  float dist = length(d);
  return 1.0 - smoothstep(0.0, max(uSouthRectBlend, 0.001), dist);
}

// Smooth 3-Axis Triplanar Cliff Rock Strata (eliminates 45-degree X/Z mipmap derivative stripes!)
vec4 sampleTriplanarCliffFast(vec3 wp, vec3 N, float scale) {
  vec3 aN = abs(N);
  vec3 wTri = aN * aN;
  wTri = wTri * wTri;
  wTri /= max(wTri.x + wTri.y + wTri.z, 1e-4);
  float tiltY = wp.y + wp.x * 0.14 - wp.z * 0.08;
  vec4 sX   = texture2D(uTexRock, vec2(wp.z, tiltY) * scale);
  vec4 sZ   = texture2D(uTexRock, vec2(wp.x, tiltY) * scale);
  vec4 sTop = texture2D(uTexRock, wp.xz * scale);
  vec4 rock = sX * wTri.x + sTop * wTri.y + sZ * wTri.z;
  rock.rgb = toLinear(rock.rgb);

  vec4 mic = texture2D(uMicroNoiseTex, (wp.xz * 0.025 + 0.5) / 256.0);
  float strata = sin(tiltY * 0.42 + mic.r * 3.8) * 0.5 + 0.5;
  float crack = smoothstep(0.25, 0.78, mic.g);
  rock.rgb *= (0.50 + 0.48 * strata + 0.26 * crack);
  return rock;
}

${TERRENO_ATMO_FUNCTIONS_GLSL}

void main() {
  float dist = vCamDist;
  // 0. Exact Basement, NULL EREA Silo & Natural Subterranean (-1,900m) Portal Cutouts (synced to 420m visibility!)
  if (dist < 280.0) {
    if (vWorldPos.x > -0.16 && vWorldPos.x < 5.16 && vWorldPos.z > -0.16 && vWorldPos.z < 10.16) discard;
    if (vWorldPos.x > -10.02 && vWorldPos.x < 10.02 && vWorldPos.z > 29888.98 && vWorldPos.z < 29931.02) discard;
    if (vWorldPos.x > -26.22 && vWorldPos.x < -23.78 && vWorldPos.z > 29908.78 && vWorldPos.z < 29911.22) discard;
    if (vWorldPos.x > -8.42 && vWorldPos.x < -5.58 && vWorldPos.z > -9.92 && vWorldPos.z < -7.08) discard;
    if (vWorldPos.x > -101.42 && vWorldPos.x < -98.58 && vWorldPos.z > 29908.58 && vWorldPos.z < 29911.42) discard;
  }

  // DEV HYPER-LITE FAST PATH: 1 texture tap (vs 24!), zero triplanar/canopy/cloud/flashlight ALU (~12x cheaper!)
  if (uDevLite > 0.5) {
    vec2 xzL = vWorldPos.xz;
    vec2 aUv = clamp((((xzL - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0) + 0.5) / uAtlasSize, 0.0005, 0.9995);
    vec4 nP = texture2D(uNormalMap, aUv);
    vec2 nXZL = nP.rg * 2.0 - 1.0;
    vec3 NL = normalize(vec3(nXZL.x, sqrt(max(0.01, 1.0 - dot(nXZL, nXZL))), nXZL.y));
    float aslL = uBaseElevationASL + vWorldPos.y;
    vec3 baseCol = mix(vec3(0.06, 0.11, 0.04), vec3(0.16, 0.16, 0.15), smoothstep(0.35, 0.72, nP.b * 2.22));
    baseCol = mix(baseCol, vec3(0.76, 0.82, 0.88), smoothstep(1290.0, 1435.0, aslL));
    float ndlL = max(0.0, dot(NL, normalize(uSunDir)));
    vec3 litL = baseCol * (uSunColor * (uSunIntensity * ndlL * 0.85) + mix(uHemiGroundColor, uHemiSkyColor, NL.y * 0.5 + 0.5) * uHemiIntensity);
    float fogT = clamp(dist * 0.0007, 0.0, 0.82);
    gl_FragColor = vec4(mix(litL, uAerialFogColor, fogT), 1.0);
    #include <logdepthbuf_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }

  if (dist < 420.0) {
    for (int pi = 0; pi < 6; pi++) {
      vec4 sp = uSubPortals[pi];
      if (sp.w > 0.5) {
        vec2 dp = vWorldPos.xz - sp.xy;
        if (dot(dp, dp) < sp.z * sp.z) discard;
      }
    }
  }

  vec2 xz = vWorldPos.xz;
  vec3 toCam = cameraPosition - vWorldPos;
  vec3 V = toCam / max(length(toCam), 1e-4);
  vec3 sunDir = uSunDir / max(length(uSunDir), 1e-4);

  // 1. SINGLE-FETCH PRE-BAKED NORMAL + SLOPE + CURVATURE ATLAS (512² normal/litho, 256² horizon/eco)
  vec2 atlasUv = clamp((((xz - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0) + 0.5) / uAtlasSize, 0.0005, 0.9995);
  vec2 ecoUv = clamp((((xz - uWorldMin) / uWorldSize) * (uEcoAtlasSize - 1.0) + 0.5) / uEcoAtlasSize, 0.001, 0.999);
  vec4 nrmPack = texture2D(uNormalMap, atlasUv);
  vec4 horz = texture2D(uHorizonMap, ecoUv);
  vec4 litho = texture2D(uLithoMap, atlasUv);
  vec4 eco = texture2D(uSoilEcoMap, ecoUv);

  vec2 nXZ = nrmPack.rg * 2.0 - 1.0;
  float nY = sqrt(max(0.01, 1.0 - dot(nXZ, nXZ)));
  vec3 N = normalize(vec3(nXZ.x, nY, nXZ.y));

  float macroSlope = nrmPack.b * 2.2222222;
  float curv = nrmPack.a; // <0.48 = concave gully/hollow, >0.54 = convex ridge/crest!
  float skyViewAO = horz.b;
  float canopyDensity = horz.a * (1.0 - vOutRim * 0.35);
  float soilDepth = eco.r;
  float climTemp = eco.g;
  float wetness = max(vGeo.g, litho.a * 0.72);
  float standCohort = eco.a;
  float asl = uBaseElevationASL + vWorldPos.y - vCanopyLift;

  // Resolve the river banks and rock ledges that are smaller than an atlas cell.
  // Use the smooth baked normal for distant triangles.
  vec3 dpdx = dFdx(vRelative);
  vec3 dpdy = dFdy(vRelative);
  vec3 face = cross(dpdx, dpdy);
  face *= sign(face.y);
  // Transition from triangle normals to a continuous erosion gradient.
  // Differentiating the same spur height used to displace the vertices
  // keeps the snow line stable as the clipmap changes resolution.
  float shoulder = max(smoothstep(0.12, 0.56, macroSlope), smoothstep(570.0, 990.0, vGeo.r));
  float folds = spurHeight(uMicroNoiseTex, xz);
  vec2 grad = (vec2(spurHeight(uMicroNoiseTex, xz + vec2(4.0, 0.0)),
                    spurHeight(uMicroNoiseTex, xz + vec2(0.0, 4.0))) - folds) * 0.25;
  N.xz -= grad * (N.y * shoulder * (1.0 - vGeo.a));
  float faceWeight = 0.94 * (1.0 - smoothstep(12.0, 78.0, dist));
  N = normalize(mix(N, face / max(length(face), 1e-12), faceWeight));
  vec2 ledgeUV = vec2(xz.x * 0.8 + xz.y * 0.6, xz.y * 0.8 - xz.x * 0.6);
  ledgeUV.y += vWorldPos.y * 0.68;
  vec4 fractures = texture2D(uMicroNoiseTex, (ledgeUV * vec2(0.051, 0.018) + 0.5) / 256.0);
  vec4 debris = texture2D(uMicroNoiseTex, (ledgeUV * 0.14 + fractures.rg * 1.6 + 0.5) / 256.0);
  float exposed = max(smoothstep(0.10, 0.46, macroSlope), smoothstep(940.0, 1270.0, asl));
  float outcrop = fractures.r * 0.54 + fractures.g * 0.22 + debris.g * 0.24;
  vec2 cragSlope = (fractures.rb - 0.5) * 0.68 + (debris.gr - 0.5) * 0.40;
  N = normalize(N + vec3(cragSlope.x, 0.0, cragSlope.y) * exposed * smoothstep(10.0, 75.0, dist));
  vec4 micFast = texture2D(uMicroNoiseTex, (xz * 0.028 + 0.5) / 256.0);
  // Read the relief of a weathered face at outcrop scale. Height controls
  // snow adhesion and cavity shade as well as the apparent rake of the bed.
  vec2 cliffUV = (ledgeUV + 8.0 * fractures.rg) * vec2(0.009, 0.005);
  vec4 cliff = texture2D(uTexRock, cliffUV);
  float erosion = (cliff.a - 0.66) * 1.45 + (cliff.g - 0.41) * 1.75;
  float cliffLOD = exposed * smoothstep(18.0, 85.0, dist);
  vec2 rockSlope = vec2(cliff.a - texture2D(uTexRock, cliffUV + vec2(0.004, 0.0)).a,
                        cliff.a - texture2D(uTexRock, cliffUV + vec2(0.0, 0.004)).a);
  N = normalize(N + vec3(rockSlope.x, 0.0, rockSlope.y) * cliffLOD * 3.6);
  float slopeRad = acos(clamp(N.y, 0.0, 1.0));
  float macroVar = texture2D(uMicroNoiseTex, (xz * 0.0022 + 0.5) / 256.0).r;
  float microVar = micFast.r;

  // 3. Demand-Gated Smoothly Crossfaded Distance-LOD Ground PBR Composition
  // Skips unnecessary uTexGravel & uTexMeadow taps when those weights are zero (~3-5 fewer taps/pixel!)
  float gVarFar = 0.86 + 0.28 * microVar;
  vec3 farForestRgb = vec3(0.042, 0.068, 0.026) * gVarFar;
  vec3 farGravelRgb = vec3(0.145, 0.140, 0.130) * gVarFar;
  vec3 farMeadowRgb = vec3(0.068, 0.115, 0.032) * gVarFar;
  vec3 texForestRgb = farForestRgb;
  vec3 texGravelRgb = farGravelRgb;
  vec3 texMeadowRgb = farMeadowRgb;
  float meadowPatch = micFast.g * 0.62 + macroVar * 0.38;
  float meadowW = smoothstep(0.32, 0.72, meadowPatch) * (1.0 - wetness * 0.70)
    * (1.0 - canopyDensity * 0.60) * (1.0 - vRivSup);
  float abyssalFloor = 1.0 - smoothstep(-760.0, -560.0, asl);
  float talusMask = (1.0 - smoothstep(0.36, 0.50, curv)) * smoothstep(0.32, 0.52, slopeRad) * (1.0 - smoothstep(0.58, 0.78, slopeRad)) * smoothstep(580.0, 960.0, asl);
  float riverCobble = max(smoothstep(0.60, 0.92, wetness), vRivSup);
  bool needGravel = (abyssalFloor > 0.01 || litho.r > 0.08 || litho.g > 0.08 || litho.b > 0.06 || talusMask > 0.01 || riverCobble > 0.01);
  float surfaceHeight = 0.0;
  if (dist < 275.0) {
    // The photographs cover about two metres. A continuous domain warp breaks
    // up tile boundaries without ghosting the individual stones or leaves.
    // Rebase whole texture periods at the camera for distant parts of the world.
    vec2 origin = floor(cameraPosition.xz / 20.0) * 20.0;
    vec2 groundUV = vRelative.xz + (cameraPosition.xz - origin) + (micFast.rg - 0.5) * 1.4;
    float farMix = smoothstep(110.0, 275.0, dist);
    vec4 floorSample = texture2D(uTexForest, groundUV * 0.50);
    texForestRgb = mix(toLinear(floorSample.rgb) * vec3(0.61, 0.72, 0.61), farForestRgb, farMix);
    surfaceHeight = floorSample.a * 0.022;
    if (meadowW > 0.015) {
      vec4 grass = texture2D(uTexMeadow, groundUV * 0.65);
      texMeadowRgb = mix(toLinear(grass.rgb) * vec3(0.40, 0.72, 0.51), farMeadowRgb, farMix);
      surfaceHeight = mix(surfaceHeight, grass.a * 0.032, meadowW);
    }
    if (needGravel) {
      vec4 pebbles = texture2D(uTexGravel, groundUV * 0.50);
      texGravelRgb = mix(toLinear(pebbles.rgb), farGravelRgb, farMix);
      surfaceHeight = mix(surfaceHeight, pebbles.a * 0.070, max(talusMask, riverCobble));
    }
  }

  // Rich curvature-driven forest floor: damp mossy humus in gullies vs warm needle-duff/meadow on sunlit spurs!
  float gullyHumus = 1.0 - smoothstep(0.36, 0.52, curv);
  vec3 humusCol = texForestRgb * vec3(0.54, 0.66, 0.42);
  vec3 spurMeadow = texMeadowRgb * vec3(0.80, 0.88, 0.50);
  vec3 albedo = mix(texForestRgb * vec3(0.92, 0.96, 0.88), spurMeadow, meadowW);
  albedo = mix(albedo, humusCol, gullyHumus * 0.48);

  // Sunken Cloud-Fern Ravines (-640m..-100m) -> Deep Abyssal Brine/Obsidian Floor (-800m..-560m)!
  float cloudFernBelt = (1.0 - smoothstep(-340.0, 40.0, asl)) * smoothstep(-740.0, -580.0, asl);
  albedo = mix(albedo, albedo * vec3(0.56, 0.82, 0.72), cloudFernBelt * 0.56);
  if (abyssalFloor > 0.01) {
    vec3 colObsidianFloor = texGravelRgb * vec3(0.14, 0.16, 0.21);
    vec3 colBrineSalt = texGravelRgb * vec3(0.52, 0.62, 0.64) * (0.85 + 0.25 * micFast.g);
    float flatBrine = (1.0 - smoothstep(0.14, 0.36, slopeRad)) * smoothstep(0.32, 0.74, macroVar);
    albedo = mix(albedo, mix(colObsidianFloor, colBrineSalt, flatBrine), abyssalFloor * 0.90);
  }

  // Alpine Flower Tundra & Heather Bench (+1,180m .. +1,380m ASL before summit snowfields)
  float alpineTundra = smoothstep(1160.0, 1260.0, asl) * (1.0 - smoothstep(1340.0, 1420.0, asl)) * (1.0 - smoothstep(0.42, 0.68, slopeRad));
  if (alpineTundra > 0.01) {
    vec3 colTundra = mix(vec3(0.092, 0.12, 0.052), vec3(0.18, 0.13, 0.066), macroVar);
    colTundra *= mix(0.45 + texForestRgb * 3.9, vec3(1.0), smoothstep(25.0, 115.0, dist));
    albedo = mix(albedo, colTundra * (0.82 + 0.36 * microVar), alpineTundra * 0.78);
  }

  if (litho.a > 0.06) {
    vec3 colPeat = mix(vec3(0.016, 0.034, 0.018), texForestRgb * vec3(0.38, 0.48, 0.26), 0.48 + 0.32 * microVar);
    albedo = mix(albedo, colPeat, smoothstep(0.10, 0.72, litho.a) * (1.0 - smoothstep(0.32, 0.60, slopeRad)) * 0.74);
  }
  if (litho.b > 0.06) {
    vec3 colOchre = texGravelRgb * vec3(0.68, 0.44, 0.25);
    vec3 colSulfur = texGravelRgb * vec3(0.84, 0.78, 0.50);
    albedo = mix(albedo, mix(colOchre, colSulfur, smoothstep(0.24, 0.68, litho.g)), smoothstep(0.14, 0.76, litho.b) * 0.86);
  }
  if (litho.g > 0.08 && litho.b < 0.55) {
    albedo = mix(albedo, texGravelRgb * vec3(0.82, 0.80, 0.72), smoothstep(0.28, 0.82, litho.g) * 0.56);
  }
  if (litho.r > 0.08) {
    albedo = mix(albedo, texGravelRgb * vec3(0.20, 0.19, 0.22), smoothstep(0.22, 0.82, litho.r) * 0.84);
  }

  // Automatic Alpine Talus / Scree Boulder Aprons (ガレ場) at concave foot of steep cliffs!
  if (talusMask > 0.01) {
    float screeSpeck = 0.72 + 0.52 * micFast.b;
    vec3 colTalus = texGravelRgb * vec3(0.50, 0.48, 0.46) * screeSpeck;
    albedo = mix(albedo, colTalus, talusMask * 0.76);
  }

  // Wet River, Dendritic Brook & Stream Cobble Banks
  float wetShore = 0.0;
  if (riverCobble > 0.01) {
    wetShore = smoothstep(0.78, 0.96, wetness);
    vec3 colCobble = texGravelRgb * vec3(0.40, 0.42, 0.40) * mix(1.0, 0.48, wetShore);
    albedo = mix(albedo, colCobble, riverCobble * 0.82);
  }

  // Dramatic 75°–88° Multi-Lithology Stratified Exposed Rock Cliffs (real cliffs >32°, high-alpine >1,180m, or deep abyss <-580m!)
  float bareRockMask = smoothstep(
    0.56,
    0.80,
    slopeRad + (outcrop - 0.5) * exposed * 0.58 + (1.0 - smoothstep(0.08, 0.34, soilDepth)) * 0.45 + smoothstep(1180.0, 1360.0, asl) * 0.30 + (1.0 - smoothstep(-760.0, -580.0, asl)) * 0.36
  );
  float wetSeep = 0.0;
  if (bareRockMask > 0.01) {
    // Metre-scale rock grain dissolves into tilted strata, then large
    // escarpments. Avoid a hard material change at the old 180 m boundary.
    float bedding = vWorldPos.y * 0.22 + xz.x * 0.023 - xz.y * 0.017 + fractures.b * 3.4;
    float layers = (0.90 + 0.10 * sin(bedding)) * (0.42 + 1.25 * cliff.r);
    layers *= clamp(1.0 + erosion * 1.42, 0.25, 1.8);
    vec3 rockRgb = vec3(0.18, 0.177, 0.17) * (0.40 + 1.18 * outcrop) * layers;
    if (dist < 280.0) {
      vec4 rock = sampleTriplanarCliffFast(vWorldPos, N, 0.37);
      rockRgb = mix(rock.rgb, rockRgb, smoothstep(65.0, 280.0, dist));
      surfaceHeight = mix(surfaceHeight, rock.a * 0.12, bareRockMask);
    }
    // 1) Alpine Fractured Granite (default) with subtle pale alpine lichen on convex faces
    float lichen = smoothstep(0.54, 0.78, curv) * smoothstep(0.55, 0.86, micFast.a) * (1.0 - smoothstep(1260.0, 1420.0, asl));
    vec3 colCliff = rockRgb * mix(vec3(0.43, 0.45, 0.49), vec3(0.49, 0.54, 0.46), lichen * 0.35);
    // 2) Columnar Volcanic Basalt (organic broken basalt vertical columns!)
    float colFlute = 0.76 + 0.30 * (0.5 + 0.5 * sin((xz.x * 0.22 + xz.y * 0.17) + micFast.g * 5.2 + macroVar * 4.0));
    colCliff = mix(colCliff, rockRgb * vec3(0.20, 0.21, 0.25) * colFlute, smoothstep(0.18, 0.72, litho.r));
    // 3) Karst Limestone & Travertine (organic warped pale fractured calcite!)
    float karstBed = 0.84 + 0.22 * (micFast.r * 0.6 + micFast.b * 0.4);
    colCliff = mix(colCliff, rockRgb * vec3(0.66, 0.63, 0.55) * karstBed, smoothstep(0.22, 0.75, litho.g) * (1.0 - smoothstep(0.3, 0.7, litho.r)));
    // 4) Cross-Bedded Red-Ochre Sandstone / Volcanic Tuff!
    float tuffBand = 0.80 + 0.28 * sin(vWorldPos.y * 0.08 + xz.x * 0.015 + micFast.b * 5.5 + macroVar * 6.0);
    colCliff = mix(colCliff, rockRgb * vec3(0.58, 0.36, 0.22) * tuffBand, smoothstep(0.24, 0.76, litho.b));
    // 5) Dark glossy vertical water seepage streaks down damp canyon walls
    wetSeep = smoothstep(0.30, 0.76, wetness) * smoothstep(0.42, 0.78, slopeRad) * smoothstep(0.35, 0.75, micFast.b);
    colCliff *= mix(1.0, 0.46, max(wetSeep, smoothstep(0.30, 0.80, litho.a) * smoothstep(0.35, 0.75, slopeRad) * 0.85));
    // 6) Emerald alpine moss gripping north-facing horizontal rock ledges
    float ledgeMoss = smoothstep(0.54, 0.84, N.y) * (0.65 + 0.35 * clamp(-N.z, 0.0, 1.0)) * (1.0 - smoothstep(1060.0, 1260.0, asl)) * smoothstep(0.36, 0.74, microVar);
    colCliff = mix(colCliff, vec3(0.020, 0.050, 0.018), ledgeMoss * 0.62);
    albedo = mix(albedo, colCliff, bareRockMask * 0.96);
  }

  // High-Alpine Wind-Sculpted Snowdrifts, 1,500m Summit Snowfields + Dynamic Weather Snowfall Dusting!
  float northAspect = clamp(-N.z * 0.55 + 0.35, 0.0, 1.0);
  float hollowDrift = clamp((0.52 - curv) * 180.0, -75.0, 95.0);
  float drift = (0.5 - outcrop) * 96.0 + (micFast.g - 0.5) * 60.0;
  float snowAlt = smoothstep(1235.0, 1340.0, asl + hollowDrift + (macroVar - 0.5) * 110.0 + northAspect * 58.0 + drift);
  float snowSlope = 1.0 - smoothstep(0.32, 0.83, slopeRad + (outcrop - 0.5) * 0.55 + erosion * 0.43);
  float weatherSnow = uWeatherSnowAccum * (1.0 - smoothstep(0.46, 0.86, slopeRad)) * (0.62 + 0.38 * micFast.g);
  float snowMask = max(smoothstep(0.24, 0.83, snowAlt * snowSlope), weatherSnow * 0.94);
  vec3 colSnow = mix(vec3(0.35, 0.45, 0.56), vec3(0.68, 0.73, 0.78), outcrop);
  if (snowMask > 0.005 && dist < 220.0) {
    vec2 snowUV = (xz + (fractures.rg - 0.5) * 1.3) * 0.32;
    vec4 snow = texture2D(uTexSnow, snowUV);
    float grains = dot(toLinear(snow.rgb), vec3(0.30, 0.55, 0.15));
    colSnow *= mix(clamp(0.91 + (grains - 0.42) * 1.9, 0.46, 1.25), 1.0, smoothstep(80.0, 220.0, dist));
    surfaceHeight = mix(surfaceHeight, snow.a * 0.085, snowMask);
  }
  colSnow *= 0.95 + 0.19 * erosion;
  albedo = mix(albedo, colSnow, snowMask);

  // Dynamic Rain Wetness darkening on porous earth & rock!
  if (uWeatherWetness > 0.02) {
    float rainWet = uWeatherWetness * (1.0 - snowMask * 0.85);
    albedo *= mix(1.0, 0.68, rainWet * 0.72);
  }

  // 4. 6-BELT ORGANIC PLUSH VOLUMETRIC MOUNTAIN CANOPY CARPET (-700m .. +1,280m — 2-tap fused billows!)
  float dComp = length(xz - uCompoundCenter);
  float dVill = length(xz - uVillageCenter);
  float isSettledPad = max(1.0 - smoothstep(20.0, 32.0, dComp), 1.0 - smoothstep(38.0, 54.0, dVill));
  float isNullPad = evalSouthRectWeight(xz);
  float farCanopyBlend = smoothstep(115.0, 310.0, dist) * canopyDensity
    * (1.0 - bareRockMask * 0.94) * (1.0 - snowAlt * snowSlope * 0.95) * (1.0 - talusMask * 0.65)
    * (1.0 - isSettledPad) * (1.0 - isNullPad) * (1.0 - vRivSup) * (1.0 - riverCobble * 0.95);

  float plushWrap = 0.0;
  if (farCanopyBlend > 0.01) {
    vec2 warp = (micFast.rg - 0.5) * 12.0 + (debris.bg - 0.5) * 2.8;
    vec4 crown = texture2D(uCrowns, (xz + warp) / 256.0);
    float cavityAO = smoothstep(0.03, 0.87, crown.b);
    float palette = 0.56 * crown.a + 0.44 * macroVar;

    vec3 colCloudFern  = vec3(0.011, 0.042, 0.025); // Sunken Cloud-Fern & Laurel Gorge (-700m..-150m)
    vec3 colDeepCedar  = vec3(0.013, 0.037, 0.016); // Valley Sugi/Hinoki
    vec3 colBunaBeech  = vec3(0.030, 0.062, 0.018); // Mid-elevation Buna beech
    vec3 colSubalpine  = vec3(0.010, 0.030, 0.019); // Subalpine Shirabiso fir (+880..+1,120m)
    vec3 colHaimatsu   = vec3(0.020, 0.042, 0.022); // Timberline dwarf Haimatsu pine (+1,120..+1,260m)
    vec3 colRedPine    = vec3(0.022, 0.046, 0.019); // Sunlit dry Akamatsu pine spur
    vec3 colWarmBroad  = vec3(0.016, 0.044, 0.015); // Lowland warm broadleaf

    vec3 standCol = mix(colDeepCedar, colBunaBeech, smoothstep(0.36, 0.64, standCohort));
    standCol = mix(standCol, colRedPine, smoothstep(0.68, 0.88, standCohort) * (1.0 - wetness * 0.7));
    standCol = mix(standCol, colWarmBroad, smoothstep(0.68, 0.88, climTemp) * 0.60);
    standCol = mix(standCol, colCloudFern, (1.0 - smoothstep(-450.0, -100.0, asl)) * 0.85);
    standCol = mix(standCol, colSubalpine, smoothstep(880.0, 1120.0, asl));
    standCol = mix(standCol, colHaimatsu, smoothstep(1120.0, 1260.0, asl));

    vec3 foliage = standCol * mix(vec3(0.85, 0.94, 0.95), vec3(1.8, 1.42, 0.80), palette);
    vec3 plushCol = foliage * mix(0.26, 1.32, cavityAO) * (0.83 + 0.34 * debris.g);
    if (uWeatherSnowAccum > 0.05) {
      plushCol = mix(plushCol, vec3(0.76, 0.82, 0.90), uWeatherSnowAccum * cavityAO * 0.65);
    }
    albedo = mix(albedo, plushCol, farCanopyBlend * 0.96);

    vec2 crownSlope = crown.rg * 2.0 - 1.0;
    N = normalize(N + vec3(crownSlope.x, 0.0, crownSlope.y) * farCanopyBlend * 0.86);
    plushWrap = farCanopyBlend;
  }

  // 5. Mountain Horizon Self-Shadowing + Gated 3D Cloud Ground Shadows + Soft Wrap Lighting!
  float horizonSin = mix(horz.g, horz.r, uUseEastHorizon);
  float horizonShadow = mix(1.0, smoothstep(horizonSin - 0.045, horizonSin + 0.095, sunDir.y), uHorizonShadowBlend);

  float cloudShadow = 1.0;
  float cloudDeckDelta = max(0.0, 1180.0 - vWorldPos.y);
  if (uCloudCoverage > 0.14 && cloudDeckDelta > 1.0) {
    float belowCloudDeck = smoothstep(0.0, 260.0, cloudDeckDelta);
    vec2 cShadPos = (xz - uCloudWindOffset + sunDir.xz / max(sunDir.y, 0.25) * cloudDeckDelta) * 0.00018;
    float cShadNoise = lutNoise(cShadPos * 256.0) * 0.65 + lutNoise(cShadPos * 512.0 + vec2(17.3, -9.1)) * 0.35;
    float cloudOcc = smoothstep(0.76 - uCloudCoverage * 0.52, 0.92 - uCloudCoverage * 0.32, cShadNoise) * smoothstep(0.14, 0.52, uCloudCoverage) * belowCloudDeck;
    cloudShadow = 1.0 - cloudOcc * 0.44;
  }

  // Surface gradient in world units. The same captured displacement lights
  // correctly from either side and fades as snow fills the small depressions.
  float dhdx = dFdx(surfaceHeight);
  float dhdy = dFdy(surfaceHeight);
  vec3 tangentX = cross(dpdy, N);
  vec3 tangentY = cross(N, dpdx);
  float det = dot(dpdx, tangentX);
  float reliefWeight = 1.0 - smoothstep(12.0, 62.0, dist);
  if (reliefWeight > 0.0 && abs(det) > 1e-10) {
    vec3 gradient = (dhdx * tangentX + dhdy * tangentY) / det;
    N = normalize(N - gradient * (reliefWeight / max(1.0, length(gradient) * 1.14)));
  }

  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    if (dist < 160.0) {
      DirectionalLightShadow caster = directionalLightShadows[0];
      float localShadow = getShadow(directionalShadowMap[0], caster.shadowMapSize,
        caster.shadowIntensity, caster.shadowBias, caster.shadowRadius, vDirectionalShadowCoord[0]);
      horizonShadow *= mix(localShadow, 1.0, smoothstep(120.0, 160.0, dist));
    }
  #endif
  // Sky occlusion near steep mountain recesses. Keep sunlight on the
  // exposed side and cooler diffuse bounce in the cut.
  float recess = (1.0 - smoothstep(0.28, 0.54, curv)) * exposed;
  horizonShadow *= 1.0 - recess * 0.38;
  float dapple = evalKomorebiDapple(vWorldPos, canopyDensity * (1.0 - isSettledPad), sunDir, dist);
  float NdotL = max(0.0, dot(N, sunDir));
  float wrapAmt = 0.28 * plushWrap;
  float wrapNdotL = max(0.0, (dot(N, sunDir) + wrapAmt) / (1.0 + wrapAmt));
  vec3 directLight = uSunColor * (uSunIntensity * wrapNdotL * horizonShadow * cloudShadow * dapple * 0.43);

  float fres = max(0.0, 1.0 - abs(dot(N, V)));
  vec3 canopyVelvet = uSunColor * vec3(0.18, 0.30, 0.10) * (plushWrap * fres * fres * horizonShadow * cloudShadow * 0.35);

  float hemiMix = N.y * 0.5 + 0.5;
  vec3 ambientLight = mix(uHemiGroundColor, uHemiSkyColor, hemiMix) * (uHemiIntensity * (0.40 + 0.60 * skyViewAO) * 0.68);

  float specStr = (0.02 + 0.08 * bareRockMask + 0.28 * wetShore + 0.34 * wetSeep + 0.05 * snowMask + 0.32 * uWeatherWetness * (1.0 - snowMask)) * (1.0 - plushWrap * 0.92);
  float spec = 0.0;
  if (specStr > 0.015 && NdotL > 0.01) {
    vec3 hSum = sunDir + V;
    float hLen = length(hSum);
    vec3 H = hLen > 1e-4 ? (hSum / hLen) : N;
    float sp = max(0.0, dot(N, H));
    float sp2 = sp * sp;
    float sp4 = sp2 * sp2;
    float sp16 = sp4 * sp4 * sp4 * sp4;
    spec = sp16 * sp4 * specStr * horizonShadow * cloudShadow * smoothstep(0.0, 0.12, NdotL);
  }

  vec3 litColor = albedo * (directLight + ambientLight) + canopyVelvet + uSunColor * (spec * uSunIntensity * 0.28);
  // Crevices receive less diffuse skylight. Ease it out in the distance.
  litColor *= mix(1.0, 0.64 + 0.46 * outcrop, exposed * (1.0 - plushWrap));
  if (uFlashIntensity > 0.01) {
    litColor += evalTerrenoFlashlight(vWorldPos, N, albedo);
  }

  litColor *= vehicleContact(vWorldPos, dist);

  // 6. Volumetric Sea-of-Clouds Valley Mist & Rayleigh/Mie Aerial Perspective
  vec3 finalColor = applyTerrenoAtmosphere(litColor, vWorldPos, cameraPosition);

  gl_FragColor = vec4(finalColor, 1.0);
  #include <logdepthbuf_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SKY_VERTEX_SHADER = /* glsl */ `
precision highp float;
varying vec3 vRayDir;
void main() {
  vRayDir = normalize(position);
  vec4 clip = projectionMatrix * viewMatrix * vec4(cameraPosition + position * 120.0, 1.0);
  #ifdef USE_REVERSEDEPTHBUF
    gl_Position = vec4(clip.xy, clip.w * 0.000005, clip.w);
  #else
    gl_Position = vec4(clip.xy, clip.w * 0.999995, clip.w);
  #endif
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyGlow;
uniform vec3 uAerialFogColor;
uniform float uMieStrength;
uniform float uStarIntensity;
uniform float uCloudBrightness;
uniform float uDevLite;
uniform sampler2D uMicroNoiseTex;

varying vec3 vRayDir;

float fastCloudNoise(vec2 p) {
  return texture2D(uMicroNoiseTex, (p + 0.5) / 256.0).r;
}

float cloudFbmFast(vec2 p) {
  float v = fastCloudNoise(p) * 0.54;
  p = mat2(0.80, 0.60, -0.60, 0.80) * p * 2.08 + vec2(11.3, 7.9);
  v += fastCloudNoise(p) * 0.30;
  p = mat2(0.80, 0.60, -0.60, 0.80) * p * 2.08 + vec2(-7.1, 13.4);
  v += fastCloudNoise(p) * 0.16;
  return v;
}

void main() {
  vec3 dir = vRayDir / max(length(vRayDir), 1e-4);
  float elev = clamp(dir.y, 0.0, 1.0);
  if (uDevLite > 0.5) {
    float hb = (1.0 - elev) * (1.0 - elev);
    vec3 skyL = dir.y < 0.0 ? uAerialFogColor : mix(uSkyZenith, uSkyHorizon, hb);
    gl_FragColor = vec4(skyL, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }

  vec3 sunDir = uSunDir / max(length(uSunDir), 1e-4);

  float horizonBlend = elev < 0.9999 ? pow(max(1.0 - elev, 1e-4), 2.8) : 0.0;
  vec3 sky = mix(uSkyZenith, uSkyHorizon, horizonBlend);
  if (dir.y < 0.0) {
    sky = mix(uSkyHorizon, uAerialFogColor, 1.0 - smoothstep(-0.22, 0.0, dir.y));
  }

  float cosSun = max(0.0, dot(dir, sunDir));
  if (cosSun > 1e-4) {
    sky += uSkyGlow * (pow(cosSun, 4.5) * 0.44 + pow(cosSun, 36.0) * 0.72) * uMieStrength
         + uSunColor * smoothstep(0.9988, 0.9995, cosSun) * 2.6;
  }

  // Delicate starfield during clear nights / aurora skies
  if (uStarIntensity > 0.05 && dir.y > 0.04) {
    vec2 starUv = dir.xz / (dir.y + 0.35) * 95.0;
    float sVal = fastCloudNoise(starUv);
    float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + starUv.x * 12.0);
    float sSt = smoothstep(0.92, 0.995, sVal);
    float star = sSt * sSt * sSt * smoothstep(0.04, 0.25, dir.y) * uStarIntensity * twinkle;
    sky += vec3(0.86, 0.92, 1.0) * star * 1.45;
  }

  // Subtle stratospheric high-altitude haze wisps behind the true 3D floating volumetric clouds
  if (dir.y > 0.03) {
    vec2 cloudUV = dir.xz / (dir.y + 0.18) * 1.35 + vec2(uTime * 0.0022, uTime * 0.0010);
    float cBase = cloudFbmFast(cloudUV);
    float density = smoothstep(0.56, 0.86, cBase);
    float mask = density * smoothstep(0.03, 0.20, dir.y) * (1.0 - smoothstep(0.50, 0.98, dir.y));
    if (mask > 0.005) {
      vec3 cLit = mix(vec3(0.94, 0.96, 1.0), uSkyGlow * 1.15, 0.45) * (0.30 + 0.78 * uCloudBrightness);
      sky = mix(sky, mix(uSkyHorizon, cLit, smoothstep(0.03, 0.25, dir.y)), clamp(mask * 0.32, 0.0, 0.35));
    }
  }

  gl_FragColor = vec4(sky, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createTerrenoClipmap(geomorph, atmoUniforms, vehicleUniforms) {
  const group = new THREE.Group();
  group.name = 'TERRENO_Clipmap_6_QuadCulled';

  // A full-size ring resolves the silhouette of narrow spurs in distant ranges.
  const halfExtent = isDevLiteActive() ? 16 : 32;
  const surfaces = [
    { uniform: 'uTexForest', kind: 'forest', url: woodlandUrl },
    { uniform: 'uTexRock', kind: 'rock', url: bedrockUrl },
    { uniform: 'uTexGravel', kind: 'gravel', url: riverbedUrl },
    { uniform: 'uTexSnow', kind: 'snow', url: snowUrl },
    { uniform: 'uTexMeadow', kind: 'meadow', url: meadowUrl },
  ];
  const surfaceUniforms = Object.fromEntries(surfaces.map(({ uniform, kind }) =>
    [uniform, { value: createSeamlessPbrTextureFast(kind) }]));
  let requestedSurfaces = false;
  let disposed = false;
  let anisotropy = 4;
  function loadSurfaceMaps() {
    if (requestedSurfaces || typeof document === 'undefined') return;
    requestedSurfaces = true;
    const loader = new THREE.TextureLoader();
    for (const { uniform, url } of surfaces) {
      loader.load(url, (texture) => {
        if (disposed) { texture.dispose(); return; }
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = anisotropy;
        // The shader decodes RGB. Alpha stores linear displacement.
        surfaceUniforms[uniform].value.dispose();
        surfaceUniforms[uniform].value = texture;
      }, undefined, () => { /* Keep the procedural material available offline. */ });
    }
  }

  // 1 Solid Center Ring (L0) + 1 Instanced Hollow Ring Mesh (L1..L11) + 1 Parity L-Trim (L1..L11) -> ZERO Z-fighting!
  const solidRingGeo = buildClipmapRingGeometry(halfExtent, true);
  const hollowRingGeo = buildClipmapRingGeometry(halfExtent, false);
  const trimRingGeo = buildClipmapTrimGeometry(halfExtent);

  const solidRingData = new Float32Array(4);
  const solidTrimData = new Float32Array(4);
  const hollowRingData = new Float32Array((CLIPMAP_LEVELS - 1) * 4);
  const hollowTrimData = new Float32Array((CLIPMAP_LEVELS - 1) * 4);
  const trimShiftData = new Float32Array((CLIPMAP_LEVELS - 1) * 4);

  const solidRingAttr = new THREE.InstancedBufferAttribute(solidRingData, 4);
  solidRingAttr.setUsage(THREE.DynamicDrawUsage);
  solidRingGeo.setAttribute('aRingData', solidRingAttr);
  solidRingGeo.setAttribute('aTrimShift', new THREE.InstancedBufferAttribute(solidTrimData, 4));

  const hollowRingAttr = new THREE.InstancedBufferAttribute(hollowRingData, 4);
  hollowRingAttr.setUsage(THREE.DynamicDrawUsage);
  hollowRingGeo.setAttribute('aRingData', hollowRingAttr);
  hollowRingGeo.setAttribute('aTrimShift', new THREE.InstancedBufferAttribute(hollowTrimData, 4));

  const trimShiftAttr = new THREE.InstancedBufferAttribute(trimShiftData, 4);
  trimShiftAttr.setUsage(THREE.DynamicDrawUsage);
  // Share hollowRingAttr directly on trimRingGeo so origins & steps stay 1:1 synced!
  trimRingGeo.setAttribute('aRingData', hollowRingAttr);
  trimRingGeo.setAttribute('aTrimShift', trimShiftAttr);

  // Pack subterranean natural portal cutouts (up to 6)
  const subPortalsUniform = [];
  for (let i = 0; i < 6; i++) {
    const p = SUBTERRANEAN_PORTALS[i];
    if (p) subPortalsUniform.push(new THREE.Vector4(p.x, p.z, p.radius * 0.92, 1.0));
    else subPortalsUniform.push(new THREE.Vector4(0, 0, 0, 0));
  }

  // Pack 8 Natural Fords for 1:1 CPU/GPU river-bed & ford vertex height parity
  const fordsUniform = [];
  for (let i = 0; i < 8; i++) {
    const f = NATURAL_FORDS[i];
    if (f) fordsUniform.push(new THREE.Vector2(f.z, f.halfLen));
    else fordsUniform.push(new THREE.Vector2(0, 0));
  }

  // Pack up to 12 Braided River Islands for 1:1 CPU/GPU river-island vertex height parity
  const braidedSrc = Array.isArray(geomorph.braidedIslands) ? geomorph.braidedIslands : [];
  const braidedUniform = [];
  for (let i = 0; i < 12; i++) {
    const b = braidedSrc[i];
    if (b) braidedUniform.push(new THREE.Vector4(Number.isFinite(b.offX) ? b.offX : 0.0, b.z, b.waterY, 1.0));
    else braidedUniform.push(new THREE.Vector4(0, 0, 0, 0));
  }

  const initLite = isDevLiteActive() ? 1.0 : 0.0;
  const sr = TERRENO_WORLD.southRect;
  const baseUniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    ...atmoUniforms,
    uGeoMap: { value: geomorph.geoTexture },
    uNormalMap: { value: geomorph.normalTexture },
    uHorizonMap: { value: geomorph.horizonTexture },
    uLithoMap: { value: geomorph.lithoTexture },
    uSoilEcoMap: { value: geomorph.soilEcoTexture },
    uMicroNoiseTex: { value: geomorph.microNoiseTexture },
    ...surfaceUniforms,
    uCrowns: { value: initLite ? null : createCrownTexture() },
    ...contactUniforms(vehicleUniforms),
    uWorldMin: { value: new THREE.Vector2(TERRENO_WORLD.minX, TERRENO_WORLD.minZ) },
    uWorldMax: { value: new THREE.Vector2(TERRENO_WORLD.maxX, TERRENO_WORLD.maxZ) },
    uWorldSize: { value: new THREE.Vector2(TERRENO_WORLD.width, TERRENO_WORLD.depth) },
    uAtlasSize: { value: new THREE.Vector2(geomorph.W, geomorph.H) },
    uEcoAtlasSize: { value: new THREE.Vector2(geomorph.ecoW || 256, geomorph.ecoH || 256) },
    uCompoundCenter: { value: new THREE.Vector2(TERRENO_WORLD.compoundCenterX, TERRENO_WORLD.compoundCenterZ) },
    uCompoundFlatR: { value: TERRENO_WORLD.compoundFlatRadius },
    uCompoundBlendR: { value: TERRENO_WORLD.compoundBlendRadius },
    uCompoundGroundY: { value: TERRENO_WORLD.compoundGroundY },
    uVillageCenter: { value: new THREE.Vector2(TERRENO_WORLD.villageCenterX, TERRENO_WORLD.villageCenterZ) },
    uVillageFlatR: { value: TERRENO_WORLD.villageFlatRadius },
    uVillageBlendR: { value: TERRENO_WORLD.villageBlendRadius },
    uVillageGroundY: { value: TERRENO_WORLD.villageGroundY },
    uBaseElevationASL: { value: TERRENO_WORLD.baseElevationASL },
    uSouthRect: { value: new THREE.Vector4(sr.minX, sr.maxX, sr.minZ, sr.maxZ) },
    uSouthRectY: { value: geomorph.southRectY },
    uSouthRectBlend: { value: sr.blend },
    uMinSurfaceLocalY: { value: TERRENO_WORLD.minSurfaceASL - TERRENO_WORLD.baseElevationASL },
    uMaxSurfaceLocalY: { value: TERRENO_WORLD.maxSurfaceASL - TERRENO_WORLD.baseElevationASL },
    uHalfExtent: { value: halfExtent },
    uSubPortals: { value: subPortalsUniform },
    uFords: { value: fordsUniform },
    uBraidedIslands: { value: braidedUniform },
    uDevLite: { value: initLite },
  };

  const clipDefines = geomorph.hasFloatLinear ? { USE_HW_FLOAT_LINEAR: 1 } : {};
  const sharedTerrainMat = new THREE.ShaderMaterial({
    lights: true,
    defines: clipDefines,
    uniforms: baseUniforms,
    vertexShader: TERRAIN_VERTEX_SHADER,
    fragmentShader: TERRAIN_FRAGMENT_SHADER,
    side: THREE.FrontSide,
  });

  const idMat = new THREE.Matrix4();
  const solidMesh = new THREE.InstancedMesh(solidRingGeo, sharedTerrainMat, 1);
  solidMesh.setMatrixAt(0, idMat);
  solidMesh.instanceMatrix.needsUpdate = true;
  solidMesh.receiveShadow = true;
  solidMesh.frustumCulled = false;
  solidMesh.renderOrder = 0;
  solidMesh.matrixAutoUpdate = false;
  solidMesh.updateMatrix();
  solidMesh.name = 'TERRENO_Clipmap_Center_L0';
  group.add(solidMesh);

  const hollowMesh = new THREE.InstancedMesh(hollowRingGeo, sharedTerrainMat, CLIPMAP_LEVELS - 1);
  for (let k = 0; k < CLIPMAP_LEVELS - 1; k++) hollowMesh.setMatrixAt(k, idMat);
  hollowMesh.instanceMatrix.needsUpdate = true;
  hollowMesh.receiveShadow = true;
  hollowMesh.frustumCulled = false;
  hollowMesh.renderOrder = 1;
  hollowMesh.matrixAutoUpdate = false;
  hollowMesh.updateMatrix();
  hollowMesh.count = initLite > 0.5 ? 5 : (CLIPMAP_LEVELS - 1);
  hollowMesh.name = 'TERRENO_Clipmap_Rings_L1_L11';
  group.add(hollowMesh);

  const trimMesh = new THREE.InstancedMesh(trimRingGeo, sharedTerrainMat, CLIPMAP_LEVELS - 1);
  for (let k = 0; k < CLIPMAP_LEVELS - 1; k++) trimMesh.setMatrixAt(k, idMat);
  trimMesh.instanceMatrix.needsUpdate = true;
  trimMesh.receiveShadow = true;
  trimMesh.frustumCulled = false;
  trimMesh.renderOrder = 1;
  trimMesh.matrixAutoUpdate = false;
  trimMesh.updateMatrix();
  trimMesh.count = initLite > 0.5 ? 5 : (CLIPMAP_LEVELS - 1);
  trimMesh.name = 'TERRENO_Clipmap_LTrim_L1_L11';
  group.add(trimMesh);

  const rings = [];
  for (let L = 0; L < CLIPMAP_LEVELS; L++) {
    const step = 0.75 * Math.pow(2, L);
    const morph = L < CLIPMAP_LEVELS - 1 ? 1.0 : 0.0;
    if (L === 0) {
      solidRingData[2] = step;
      solidRingData[3] = morph;
    } else {
      const o4 = (L - 1) * 4;
      hollowRingData[o4 + 2] = step;
      hollowRingData[o4 + 3] = morph;
    }
    rings.push({
      level: L,
      step,
      snap: step * 2.0,
      originX: 1e9,
      originZ: 1e9,
    });
  }

  const skyGeo = new THREE.SphereGeometry(1.0, 24, 14);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { ...atmoUniforms, uMicroNoiseTex: { value: geomorph.microNoiseTexture }, uDevLite: { value: initLite } },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
  skyDome.matrixAutoUpdate = false;
  skyDome.updateMatrix();
  skyDome.name = 'TERRENO_SkyDome_90km';
  group.add(skyDome);

  function setSurfaceSuper(enabled, maxAniso = 8) {
    anisotropy = enabled ? Math.min(16, maxAniso) : Math.min(4, maxAniso);
    for (const { value } of Object.values(surfaceUniforms)) {
      value.anisotropy = anisotropy;
      value.needsUpdate = true;
    }
  }

  function setDevLite(enabled) {
    const on = Boolean(enabled);
    baseUniforms.uDevLite.value = on ? 1.0 : 0.0;
    skyMat.uniforms.uDevLite.value = on ? 1.0 : 0.0;
    hollowMesh.count = on ? 5 : (CLIPMAP_LEVELS - 1);
    trimMesh.count = on ? 5 : (CLIPMAP_LEVELS - 1);
    if (!on) {
      baseUniforms.uCrowns.value ??= createCrownTexture();
      for (const { uniform, kind } of surfaces) {
        const slot = surfaceUniforms[uniform];
        if (slot.value.userData._isDevLiteStub) {
          slot.value.dispose();
          slot.value = createSeamlessPbrTextureFast(kind, true);
          slot.value.anisotropy = anisotropy;
        }
      }
      loadSurfaceMaps();
    }
  }
  if (!initLite) loadSurfaceMaps();

  const innerHalf = halfExtent >> 1;

  function update(cameraPos) {
    if (!cameraPos || !Number.isFinite(cameraPos.x) || !Number.isFinite(cameraPos.z)) return;
    const cx = cameraPos.x;
    const cz = cameraPos.z;
    let solidDirty = false;
    let hollowDirty = false;
    const activeLevels = baseUniforms.uDevLite.value > 0.5 ? 6 : CLIPMAP_LEVELS;

    for (let L = 0; L < activeLevels; L++) {
      const r = rings[L];
      const ox = Math.floor(cx / r.snap) * r.snap;
      const oz = Math.floor(cz / r.snap) * r.snap;
      if (ox !== r.originX || oz !== r.originZ) {
        r.originX = ox;
        r.originZ = oz;
        if (L === 0) {
          solidRingData[0] = ox;
          solidRingData[1] = oz;
          solidDirty = true;
        } else {
          const o4 = (L - 1) * 4;
          hollowRingData[o4] = ox;
          hollowRingData[o4 + 1] = oz;
          hollowDirty = true;
        }
      }
    }

    if (solidDirty || hollowDirty) {
      for (let L = 1; L < activeLevels; L++) {
        const inner = rings[L - 1];
        const outer = rings[L];
        const sx = Math.round((inner.originX - outer.originX) / outer.step) > 0 ? 1 : 0;
        const sz = Math.round((inner.originZ - outer.originZ) / outer.step) > 0 ? 1 : 0;
        const o4 = (L - 1) * 4;
        trimShiftData[o4] = sx === 0 ? innerHalf : -innerHalf;
        trimShiftData[o4 + 1] = 0.0;
        trimShiftData[o4 + 2] = sx === 0 ? 0.0 : 1.0;
        trimShiftData[o4 + 3] = sz === 0 ? innerHalf : -innerHalf;
      }
      trimShiftAttr.needsUpdate = true;
    }

    if (solidDirty) solidRingAttr.needsUpdate = true;
    if (hollowDirty) hollowRingAttr.needsUpdate = true;
  }

  function dispose() {
    disposed = true;
    baseUniforms.uCrowns.value?.dispose();
    for (const { value } of Object.values(surfaceUniforms)) value.dispose();
    solidRingGeo.dispose();
    hollowRingGeo.dispose();
    trimRingGeo.dispose();
    skyGeo.dispose();
    sharedTerrainMat.dispose();
    skyMat.dispose();
    solidMesh.dispose();
    hollowMesh.dispose();
    trimMesh.dispose();
    group.clear();
  }

  return {
    group,
    rings,
    rockUniform: surfaceUniforms.uTexRock,
    gravelUniform: surfaceUniforms.uTexGravel,
    skyDome,
    setSurfaceSuper,
    setDevLite,
    update,
    dispose,
  };
}

