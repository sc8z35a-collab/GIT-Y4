import * as THREE from 'three';
import {
  TERRENO_WORLD,
  TRIBUTARIES,
  NATURAL_FORDS,
  evalMainRiver,
} from './terrenoConfig.js';
import {
  TERRENO_ATMO_UNIFORMS_GLSL,
  TERRENO_ATMO_FUNCTIONS_GLSL,
} from './terrenoAtmosphereGlsl.js';

/**
 * TERRENO Engine v2 — Breakthrough TR-HYDRO v2:
 * Photorealistic Kamikochi-Grade Crystal-Clear Emerald Mountain River (黒杉川) & 12 Cascading Tributaries!
 *   - True Refracted Underwater Mossy Granite Cobble Bed + Dual-Layer Animated Voronoi Caustics
 *   - Physical Beer-Lambert RGB Spectral Extinction (exp(-vec3(0.98, 0.24, 0.30) * opticalPath))
 *   - 3-Octave Analytical Directional Wavelets + Distance-Filtered Variance-to-Roughness GGX Sparkle
 *   - True F0=0.02 Schlick Fresnel with Deep Gorge Forest Canopy + Sky Horizon Reflection
 *   - Mountain Horizon Self-Shadowing & Streaky Advected Aerated Whitewater Rapids Ribbons
 *   - Exact Shared TERRENO Volumetric Sea-of-Clouds (雲海) + Rayleigh/Mie Aerial Perspective
 */

function quinticSmoothstepJS(e0, e1, x) {
  const span = e1 - e0;
  if (Math.abs(span) < 1e-9) return x >= e1 ? 1.0 : 0.0;
  let t = (x - e0) / span;
  if (t < 0.0) t = 0.0; else if (t > 1.0) t = 1.0;
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

const WATER_VERTEX_SHADER = /* glsl */ `
precision highp float;

attribute vec4 aWaterMeta; // x: flowDist(m), y: crossT(-1..+1), z: depth(m), w: slope
attribute vec3 aWaterAux;  // x: floodScale (1.0 main, 0.22..1.0 trib), y: halfWidth(m), z: mouthAlpha (0..1)

uniform float uTime;
uniform float uFlowPhase;
uniform float uFloodRise;
uniform float uFloodMud;
uniform vec3 uPlayerBubbleCenter;
uniform float uAnimBubbleHalf;

varying vec3 vWorldPos;
varying vec4 vWaterMeta;
varying vec3 vFlowTangent;
varying float vFloodScale;
varying float vCrossM;
varying float vMouthAlpha;
#ifdef USE_LOGDEPTHBUF
  varying float vFragDepth;
  varying float vIsPerspective;
#endif

void main() {
  vec3 pos = position;
  vec3 ft = normal / max(length(normal), 1e-4);
  vec3 bankRaw = vec3(-ft.z, 0.0, ft.x);
  vec3 bankDir = bankRaw / max(length(bankRaw), 1e-4);
  float midFactor = 1.0 - abs(aWaterMeta.y);
  vec3 dBub = abs(pos - uPlayerBubbleCenter);
  float in6m = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBub.x, dBub.y), dBub.z));
  float fScale = aWaterAux.x;
  float fRise = uFloodRise * fScale;
  float floodWave = 1.0 + uFloodMud * 2.4;
  // Monotonically integrated CPU uFlowPhase prevents storm-ramp phase strobing; amplitude-gated by in6m!
  float heave = (sin(aWaterMeta.x * 0.42 - uFlowPhase * 3.8) * 0.048 * floodWave
              + cos(aWaterMeta.x * 0.95 + aWaterMeta.y * 5.2 - uFlowPhase * 5.1) * 0.022 * floodWave) * in6m;
  pos.y += fRise + heave * midFactor * clamp((aWaterMeta.z + fRise) * 0.5, 0.0, 1.4);
  pos.xz += bankDir.xz * (aWaterMeta.y * fRise * 10.5);

  vWorldPos = pos;
  vWaterMeta = aWaterMeta;
  vFlowTangent = ft;
  vFloodScale = fScale;
  vCrossM = aWaterMeta.y * (aWaterAux.y + fRise * 10.5);
  vMouthAlpha = aWaterAux.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  #ifdef USE_LOGDEPTHBUF
    vFragDepth = 1.0 + gl_Position.w;
    vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
  #endif
}
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uGeoMap;
uniform vec2 uGeoAtlasSize;
uniform vec2 uFords[8];
uniform float uFlowPhase;
uniform float uFloodRise;
uniform float uFloodMud;

${TERRENO_ATMO_UNIFORMS_GLSL}

varying vec3 vWorldPos;
varying vec4 vWaterMeta;
varying vec3 vFlowTangent;
varying float vFloodScale;
varying float vCrossM;
varying float vMouthAlpha;
#include <logdepthbuf_pars_fragment>

float wHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 wHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

vec3 wNoiseDeriv(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  float a = wHash(i);
  float b = wHash(i + vec2(1.0, 0.0));
  float c = wHash(i + vec2(0.0, 1.0));
  float d = wHash(i + vec2(1.0, 1.0));

  float k0 = a;
  float k1 = b - a;
  float k2 = c - a;
  float k4 = a - b - c + d;
  return vec3(k0 + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * vec2(k1 + k4 * u.y, k2 + k4 * u.x));
}

float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
    mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float wFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * wNoise(p);
    p = m * p * 2.05 + vec2(13.7, 29.1);
    a *= 0.48;
  }
  return v;
}

float wQuintic(float e0, float e1, float x) {
  float t = clamp((x - e0) / max(abs(e1 - e0), 1e-6), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

vec4 evalMainRiverWater(float z) {
  float t = clamp((z - uAtmoWorldMin.y) / uAtmoWorldSize.y, 0.0, 1.0);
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

// 4-Tap Bilinear Terrain Bed Sampler using 512² uGeoAtlasSize + exact analytical river/ford bed parity!
float sampleBedMacro(vec2 xz) {
  vec2 gp = clamp(((xz - uAtmoWorldMin) / uAtmoWorldSize) * (uGeoAtlasSize - 1.0), vec2(0.0), uGeoAtlasSize - 1.0001);
  vec2 i0 = floor(gp);
  vec2 f = gp - i0;
  vec2 invS = 1.0 / uGeoAtlasSize;
  float h00 = texture2D(uGeoMap, (i0 + vec2(0.5, 0.5)) * invS).r;
  float h10 = texture2D(uGeoMap, (i0 + vec2(1.5, 0.5)) * invS).r;
  float h01 = texture2D(uGeoMap, (i0 + vec2(0.5, 1.5)) * invS).r;
  float h11 = texture2D(uGeoMap, (i0 + vec2(1.5, 1.5)) * invS).r;
  float h = mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);

  vec4 rv = evalMainRiverWater(xz.y);
  float dxRiv = abs(xz.x - rv.x);
  float outer = rv.w + 52.0;
  if (dxRiv < outer) {
    float fordW = 0.0;
    for (int i = 0; i < 8; i++) {
      float hl = uFords[i].y;
      if (hl > 0.5) {
        float dz = abs(xz.y - uFords[i].x);
        if (dz < hl * 2.2) {
          fordW = max(fordW, 1.0 - wQuintic(hl * 0.55, hl * 2.2, dz));
        }
      }
    }
    float effBed = rv.y + fordW * max(0.0, (rv.z - 0.42) - rv.y);
    float bankBenchY = rv.z + 2.15;
    float targetRivY;
    if (dxRiv <= rv.w * 0.78) {
      targetRivY = effBed;
    } else if (dxRiv <= rv.w + 16.0) {
      targetRivY = mix(effBed, bankBenchY, wQuintic(rv.w * 0.78, rv.w + 16.0, dxRiv));
    } else {
      targetRivY = bankBenchY + (dxRiv - (rv.w + 16.0)) * 0.08;
    }
    float rivW = 1.0 - wQuintic(rv.w + 14.0, outer, dxRiv);
    h = mix(h, targetRivY, rivW);
  }
  return h;
}

// Returns vec2(minDist, cellHash) — fast 2x2 rounded river cobble cell search
vec2 wVoronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md = 8.0;
  float id = 0.0;
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j)) - step(f, vec2(0.5));
      vec2 o = wHash2(n + g) * 0.72 + 0.14;
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md = d; id = o.x; }
    }
  }
  return vec2(sqrt(md), id);
}

float ggxSpec(vec3 N, vec3 V, vec3 L, float roughness) {
  vec3 hSum = L + V;
  float hLen = length(hSum);
  vec3 H = hLen > 1e-4 ? (hSum / hLen) : N;
  float ndh = max(0.0, dot(N, H));
  float ndv = max(0.001, dot(N, V));
  float ndl = max(0.0, dot(N, L));
  float a = roughness * roughness;
  float a2 = a * a;
  float denom = ndh * ndh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * denom * denom + 0.0001);
  float k = (roughness + 1.0);
  k = (k * k) * 0.125;
  float G = (ndv / (ndv * (1.0 - k) + k)) * (ndl / (ndl * (1.0 - k) + k));
  return (D * G) / (4.0 * ndv * ndl + 0.001) * ndl;
}

const mat2 rotW1  = mat2( 0.8988, -0.4384,  0.4384, 0.8988);
const mat2 rotW1T = mat2( 0.8988,  0.4384, -0.4384, 0.8988);
const mat2 rotW2  = mat2( 0.8572,  0.5150, -0.5150, 0.8572);
const mat2 rotW2T = mat2( 0.8572, -0.5150,  0.5150, 0.8572);
const mat2 rotW3  = mat2( 0.4695, -0.8829,  0.8829, 0.4695);
const mat2 rotW3T = mat2( 0.4695,  0.8829, -0.8829, 0.4695);

// Evaluates isotropic flowing wave height (x,y) and tangent-frame gradient (z,w) at a scalar flow phase
vec4 evalWaterWavesAtPhase(vec2 pMetric, float phaseVal, float midFade, float microFade) {
  float adv1 = phaseVal * 1.24;
  float adv2 = phaseVal * 2.04;
  float adv3 = phaseVal * 2.96;
  vec2 uvW1 = rotW1 * (pMetric - vec2(0.0, adv1)) * 0.78;
  vec2 uvW2 = rotW2 * (pMetric - vec2(0.0, adv2)) * 2.10 + vec2(7.3, -11.4);
  vec2 uvW3 = rotW3 * (pMetric - vec2(0.0, adv3)) * 5.10 + vec2(-15.2, 4.9);
  vec3 d1 = wNoiseDeriv(uvW1);
  vec3 d2 = midFade   > 0.01 ? wNoiseDeriv(uvW2) : vec3(0.5, 0.0, 0.0);
  vec3 d3 = microFade > 0.01 ? wNoiseDeriv(uvW3) : vec3(0.5, 0.0, 0.0);
  vec2 gradBT = rotW1T * d1.yz * 0.14
              + rotW2T * d2.yz * (0.12 * midFade)
              + rotW3T * d3.yz * (0.085 * microFade);
  return vec4(d1.x, d2.x, gradBT.x, gradBT.y);
}

${TERRENO_ATMO_FUNCTIONS_GLSL}

void main() {
  float crossT = vWaterMeta.y;
  float localSlope = vWaterMeta.w;

  // Per-pixel smooth riverbed depth on main Kurosugi River, while preserving baked gorge depth on steep tributaries!
  float geoBedY = sampleBedMacro(vWorldPos.xz);
  float pixelDepth = max(0.0, vWorldPos.y - geoBedY);
  float mainDepth = mix(mix(vWaterMeta.z, pixelDepth, 0.65), pixelDepth, clamp(uFloodMud * 1.2, 0.0, 1.0));
  float tribDepth = max(0.0, vWaterMeta.z + uFloodRise * vFloodScale);
  float mainMix = smoothstep(0.35, 0.85, vFloodScale);
  float depth = mix(tribDepth, mainDepth, mainMix);

  float edgeFade = (1.0 - smoothstep(0.88, 1.0, abs(crossT))) * vMouthAlpha;
  float shoreAlpha = smoothstep(0.02, 0.30, depth) * edgeFade;
  if (shoreAlpha <= 0.01) discard;

  vec3 toCam = cameraPosition - vWorldPos;
  float camDist = length(toCam);
  vec3 V = toCam / max(camDist, 0.0001);
  vec3 sunDir = uSunDir / max(length(uSunDir), 1e-4);

  // Mountain Horizon Shadowing + Gorge Sky-View AO directly on the river (256² uAtmoAtlasSize)!
  vec2 hUV = (((vWorldPos.xz - uAtmoWorldMin) / uAtmoWorldSize) * (uAtmoAtlasSize - 1.0) + 0.5) / uAtmoAtlasSize;
  vec4 horz = texture2D(uAtmoHorizonMap, clamp(hUV, 0.001, 0.999));
  float horzSin = mix(horz.g, horz.r, uUseEastHorizon);
  float horizonShadow = mix(1.0, smoothstep(horzSin - 0.04, horzSin + 0.09, sunDir.y), uHorizonShadowBlend);
  float skyViewAO = horz.b;

  vec3 tRaw = vec3(vFlowTangent.x, 0.0, vFlowTangent.z);
  vec3 T = tRaw / max(length(tRaw), 1e-4);
  vec3 bRaw = vec3(-T.z, 0.0, T.x);
  vec3 B = bRaw / max(length(bRaw), 1e-4);

  // 1. CRISP CHANNEL-INTRINSIC STREAM RIPPLES (pMetric = cross-bank m × arc-length m -> ZERO bend shear!)
  //    Spatially uniform monotonic uFlowPhase eliminates storm-ramp strobing & slope phase shear!
  vec3 dBubW = abs(vWorldPos - uPlayerBubbleCenter);
  float in6mW = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBubW.x, dBubW.y), dBubW.z));
  vec2 pMetric = vec2(vCrossM, vWaterMeta.x);

  float midFade   = 1.0 - smoothstep(38.0, 220.0, camDist);
  float microFade = 1.0 - smoothstep(12.0, 68.0, camDist);

  vec4 waveOut;
  if (in6mW <= 0.001) {
    waveOut = evalWaterWavesAtPhase(pMetric, 0.0, midFade, microFade);
  } else if (in6mW >= 0.999) {
    waveOut = evalWaterWavesAtPhase(pMetric, uFlowPhase, midFade, microFade);
  } else {
    vec4 wStat = evalWaterWavesAtPhase(pMetric, 0.0, midFade, microFade);
    vec4 wAnim = evalWaterWavesAtPhase(pMetric, uFlowPhase, midFade, microFade);
    waveOut = mix(wStat, wAnim, in6mW);
  }
  float d1x = waveOut.x;
  float d2x = waveOut.y;
  vec2 gradBT = waveOut.zw;

  float turbBoost = (1.0 + clamp(localSlope * 20.0, 0.0, 1.55) + (1.0 - smoothstep(0.05, 0.60, depth)) * 0.38) * (1.0 + uFloodMud * 0.85);
  vec3 N = normalize(vec3(0.0, 1.0, 0.0) - B * (gradBT.x * turbBoost) - T * (gradBT.y * turbBoost));

  float roughness = mix(0.058, 0.21, 1.0 - microFade * 0.72) + clamp(localSlope * 1.8, 0.0, 0.12) + uFloodMud * 0.14;

  // 2. ROUNDED ORGANIC KAMIKOCHI RIVER COBBLES + DOMAIN-WARPED UNDERWATER CAUSTICS!
  vec3 ambient = mix(uHemiGroundColor, uHemiSkyColor, 0.72) * (uHemiIntensity * (0.48 + 0.52 * skyViewAO));
  vec3 bedColor = vec3(0.018, 0.034, 0.028);
  float bedFade = (1.0 - smoothstep(42.0, 155.0, camDist)) * (1.0 - uFloodMud * 0.88);
  float adv1Anim = uFlowPhase * 1.24;
  float adv2Anim = uFlowPhase * 2.04;

  if (bedFade > 0.01 && depth < 4.4) {
    vec2 refrXZ = vWorldPos.xz + N.xz * clamp(depth * 0.42, 0.03, 0.95);
    float siltN = wFbm(refrXZ * 1.35);
    vec3 substrate = mix(vec3(0.024, 0.030, 0.026), vec3(0.032, 0.056, 0.030), smoothstep(0.35, 0.78, siltN));

    vec2 cobBig = wVoronoi(refrXZ * 4.6 + vec2(siltN * 0.35));
    vec2 cobSm  = wVoronoi(refrXZ * 10.8 + vec2(11.3, -7.2));
    float stoneMaskBig = 1.0 - smoothstep(0.14, 0.42, cobBig.x);
    float stoneMaskSm  = 1.0 - smoothstep(0.16, 0.44, cobSm.x);
    vec3 colBigStone = mix(vec3(0.055, 0.058, 0.055), vec3(0.165, 0.158, 0.142), cobBig.y) * (0.62 + 0.55 * stoneMaskBig);
    vec3 colSmStone  = mix(vec3(0.048, 0.050, 0.048), vec3(0.135, 0.130, 0.118), cobSm.y) * (0.65 + 0.48 * stoneMaskSm);

    vec3 pebbleBase = mix(substrate, colSmStone, stoneMaskSm * 0.72);
    pebbleBase = mix(pebbleBase, colBigStone, stoneMaskBig * 0.82);

    vec2 cWarp = vec2(wNoise(pMetric * 1.45), wNoise(pMetric * 1.45 + vec2(9.2, -6.7))) * 0.58;
    float cVal;
    if (in6mW <= 0.001) {
      float cv1 = wVoronoi(pMetric * 1.25 + cWarp + N.xz * 0.55).x;
      float cv2 = wVoronoi(rotW2 * pMetric * 1.85 - cWarp * 0.7 - N.xz * 0.40).x;
      cVal = clamp(cv1 * 0.54 + cv2 * 0.46, 0.0, 1.0);
    } else if (in6mW >= 0.999) {
      float cv1 = wVoronoi((pMetric - vec2(0.0, adv1Anim * 0.75)) * 1.25 + cWarp + N.xz * 0.55).x;
      float cv2 = wVoronoi(rotW2 * (pMetric - vec2(0.0, adv2Anim * 0.55)) * 1.85 - cWarp * 0.7 - N.xz * 0.40).x;
      cVal = clamp(cv1 * 0.54 + cv2 * 0.46, 0.0, 1.0);
    } else {
      float cv1s = wVoronoi(pMetric * 1.25 + cWarp + N.xz * 0.55).x;
      float cv2s = wVoronoi(rotW2 * pMetric * 1.85 - cWarp * 0.7 - N.xz * 0.40).x;
      float cv1a = wVoronoi((pMetric - vec2(0.0, adv1Anim * 0.75)) * 1.25 + cWarp + N.xz * 0.55).x;
      float cv2a = wVoronoi(rotW2 * (pMetric - vec2(0.0, adv2Anim * 0.55)) * 1.85 - cWarp * 0.7 - N.xz * 0.40).x;
      cVal = clamp(mix(cv1s * 0.54 + cv2s * 0.46, cv1a * 0.54 + cv2a * 0.46, in6mW), 0.0, 1.0);
    }
    float causticNet = (cVal > 1e-4 ? pow(cVal, 3.6) : 0.0) * 4.8;
    float causticDepthFade = smoothstep(0.03, 0.24, depth) * exp(-depth * 0.50);

    vec3 bedDirect = uSunColor * (uSunIntensity * horizonShadow * (0.50 + causticNet * causticDepthFade * 1.85));
    bedColor = pebbleBase * (bedDirect + ambient * 0.90);
  } else {
    bedColor *= (uSunColor * (uSunIntensity * horizonShadow * 0.35) + ambient);
  }

  // 3. PHYSICAL BEER-LAMBERT SPECTRAL EXTINCTION (Emerald-Jade calm -> Turbid Muddy Ochre Flash-Flood!)
  float cosViewUp = clamp(V.y, 0.28, 1.0);
  float opticalPath = depth / cosViewUp;
  vec3 extCoeff = mix(vec3(0.86, 0.21, 0.26), vec3(1.65, 1.85, 2.35), uFloodMud);
  vec3 transmittance = exp(-extCoeff * opticalPath);

  float ndl = max(0.0, dot(N, sunDir));
  vec3 calmScatter = vec3(0.006, 0.064, 0.058);
  vec3 floodScatter = vec3(0.088, 0.066, 0.042);
  vec3 waterScatterAlbedo = mix(calmScatter, floodScatter, uFloodMud);
  vec3 volumeScatter = waterScatterAlbedo * (uSunColor * (uSunIntensity * horizonShadow * (0.28 + 0.58 * ndl)) + ambient * 1.25);
  vec3 refractedCol = bedColor * transmittance + volumeScatter * (1.0 - transmittance);

  // 4. TRUE F0=0.02 SCHLICK FRESNEL + DEEP GORGE FOREST CANOPY & SKY REFLECTION
  float cosV = clamp(dot(N, V), 0.0, 1.0);
  float omc = 1.0 - cosV;
  float omc2 = omc * omc;
  float fresnel = 0.02 + 0.98 * (omc2 * omc2 * omc);
  vec3 R = reflect(-V, N);
  float reflY = clamp(R.y, 0.0, 1.0);

  vec3 skyRefl = mix(uSkyHorizon * 0.80, uSkyZenith * 1.08, reflY > 1e-4 ? pow(reflY, 0.68) : 0.0);
  vec3 gorgeCanopyRefl = vec3(0.011, 0.028, 0.016) * (0.55 + uHemiIntensity * 1.20)
                       + uSunColor * (uSunIntensity * horizonShadow * 0.016);
  float wallMask = 1.0 - smoothstep(0.14, 0.42, reflY + (1.0 - abs(crossT)) * 0.12);
  vec3 envRefl = mix(skyRefl, gorgeCanopyRefl, wallMask * 0.82);

  vec3 col = mix(refractedCol, envRefl, clamp(fresnel * (0.86 - uFloodMud * 0.34), 0.02, 0.84));

  // 5. Crisp GGX Solar / Lunar Diamond Water Sparkle across flowing wavelets!
  float specGgx = ggxSpec(N, V, sunDir, roughness);
  col += uSunColor * (uSunIntensity * horizonShadow * specGgx * (0.92 - uFloodMud * 0.45));

  // 6. ISOTROPIC ORGANIC AERATED WHITEWATER FOAM (Raging Silt Foam during Flood!)
  float foamCell;
  if (in6mW <= 0.001) {
    foamCell = wFbm(rotW1 * pMetric * 0.72) * 0.65 + wNoise(rotW2 * pMetric * 1.85) * 0.35;
  } else if (in6mW >= 0.999) {
    foamCell = wFbm(rotW1 * (pMetric - vec2(0.0, adv1Anim * 0.9)) * 0.72) * 0.65
             + wNoise(rotW2 * (pMetric - vec2(0.0, adv2Anim * 0.7)) * 1.85) * 0.35;
  } else {
    float fcS = wFbm(rotW1 * pMetric * 0.72) * 0.65 + wNoise(rotW2 * pMetric * 1.85) * 0.35;
    float fcA = wFbm(rotW1 * (pMetric - vec2(0.0, adv1Anim * 0.9)) * 0.72) * 0.65
              + wNoise(rotW2 * (pMetric - vec2(0.0, adv2Anim * 0.7)) * 1.85) * 0.35;
    foamCell = mix(fcS, fcA, in6mW);
  }
  float shoreEdge = (1.0 - smoothstep(0.04, 0.42, depth)) * smoothstep(0.48, 0.80, foamCell);
  float rapidPatch = smoothstep(0.015, 0.062, localSlope + uFloodMud * 0.03) * smoothstep(0.42, 0.78, foamCell * 0.72 + d2x * 0.28);
  float crestCap   = smoothstep(0.70, 0.92, d1x * 0.5 + d2x * 0.5) * clamp((localSlope * 18.0) + uFloodMud * 0.65, 0.0, 0.75);
  float foamMask   = clamp(max(shoreEdge * 0.75, max(rapidPatch * 0.88, crestCap)), 0.0, 0.90) * edgeFade * smoothstep(0.02, 0.14, depth);

  vec3 foamTint = mix(vec3(0.68, 0.73, 0.75), vec3(0.76, 0.70, 0.58), uFloodMud);
  vec3 foamLit = (uSunColor * (uSunIntensity * horizonShadow * (0.38 + 0.46 * ndl)) + uHemiSkyColor * (uHemiIntensity * 0.88)) * foamTint;
  col = mix(col, foamLit, foamMask);

  col += evalTerrenoFlashlight(vWorldPos, N, mix(vec3(0.18, 0.34, 0.30), vec3(0.85, 0.90, 0.92), foamMask));

  // 7. Exact Shared TERRENO Volumetric Sea-of-Clouds (雲海) + Rayleigh/Mie Aerial Perspective!
  col = applyTerrenoAtmosphere(col, vWorldPos, cameraPosition);

  float edgeNoise = smoothstep(0.02, 0.32, depth + (d1x - 0.5) * 0.14);
  float depthOpacity = 1.0 - exp(-depth * 2.2);
  float finalAlpha = clamp(max(shoreAlpha * edgeNoise * (0.52 + 0.46 * depthOpacity + fresnel * 0.40), foamMask * 0.90), 0.0, 0.98) * vMouthAlpha;
  gl_FragColor = vec4(col, finalAlpha);
  #include <logdepthbuf_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildUnifiedHydrologyGeometry(geomorph) {
  const segsZ = 1280; // 46.8m spacing -> follows tight Kurosugi meanders cleanly without chord clipping
  const segsX = 6;
  const zMin = TERRENO_WORLD.minZ + 20;
  const zMax = TERRENO_WORLD.maxZ - 20;
  const dz = (zMax - zMin) / segsZ;
  const rawH = geomorph.getTerrainHeightAt || geomorph.getHeightAt;

  // Pre-calculate exact vertex & index capacities across Main River + all 12 Tributaries -> ZERO reallocation!
  const tribSegs = 160; // ~63m segments along 10km tributaries -> conforms cleanly to gorge topography!
  const tribSegsX = 3;
  const mainVerts = (segsZ + 1) * (segsX + 1);
  const tribVertsEach = (tribSegs + 1) * (tribSegsX + 1);
  const totalVerts = mainVerts + TRIBUTARIES.length * tribVertsEach;
  const mainTris = segsZ * segsX * 2;
  const tribTrisEach = tribSegs * tribSegsX * 2;
  const totalIdx = (mainTris + TRIBUTARIES.length * tribTrisEach) * 3;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const metas = new Float32Array(totalVerts * 4);
  const auxData = new Float32Array(totalVerts * 3); // [floodScale, halfWidth, mouthAlpha]
  const indices = new Uint32Array(totalIdx);

  let vCursor = 0;
  let iCursor = 0;

  // 1. Main River Kurosugigawa
  const centerPts = new Array(segsZ + 1);
  let accumDist = 0.0;
  for (let i = 0; i <= segsZ; i++) {
    const z = zMin + i * dz;
    const rv = evalMainRiver(z);
    if (i > 0) {
      const prev = centerPts[i - 1];
      accumDist += Math.hypot(rv.x - prev.x, z - prev.z);
    }
    centerPts[i] = { x: rv.x, z, waterY: rv.waterY, halfWidth: rv.halfWidth, flowDist: accumDist };
  }

  const mainBaseV = vCursor;
  for (let i = 0; i <= segsZ; i++) {
    const p = centerPts[i];
    const pPrev = centerPts[i > 0 ? i - 1 : 0];
    const pNext = centerPts[i < segsZ ? i + 1 : segsZ];
    const tx = pNext.x - pPrev.x;
    const tz = pNext.z - pPrev.z;
    const tLen = Math.hypot(tx, tz) || 1.0;
    const ftx = tx / tLen;
    const ftz = tz / tLen;
    const bx = -ftz;
    const bz = ftx;
    const slope = Math.max(0.002, (pPrev.waterY - pNext.waterY) / Math.max(1.0, pNext.flowDist - pPrev.flowDist));

    // Wide bank apron covers both broad southern valleys and narrow northern reaches without hard clip seams!
    const ribbonHW = Math.max(p.halfWidth * 1.38, p.halfWidth + 16.0);
    // Use exact hydraulic surface elevation (ZERO artificial +40cm floating hump over the 8 Natural Fords!)
    const safeWaterY = p.waterY;

    for (let j = 0; j <= segsX; j++) {
      const crossT = (j / segsX) * 2.0 - 1.0;
      const wx = p.x + bx * crossT * ribbonHW;
      const wz = p.z + bz * crossT * ribbonHW;
      const bedY = rawH(wx, wz);
      const depth = Math.max(0.0, safeWaterY - bedY);

      const p3 = vCursor * 3;
      const p4 = vCursor * 4;
      positions[p3] = wx; positions[p3 + 1] = safeWaterY; positions[p3 + 2] = wz;
      normals[p3] = ftx; normals[p3 + 1] = 0.0; normals[p3 + 2] = ftz;
      metas[p4] = p.flowDist; metas[p4 + 1] = crossT; metas[p4 + 2] = depth; metas[p4 + 3] = slope;
      auxData[p3] = 1.0; auxData[p3 + 1] = ribbonHW; auxData[p3 + 2] = 1.0;
      vCursor++;
    }
  }

  const mainStride = segsX + 1;
  for (let i = 0; i < segsZ; i++) {
    for (let j = 0; j < segsX; j++) {
      const a = mainBaseV + i * mainStride + j;
      const b = a + 1;
      const c = a + mainStride;
      const d = c + 1;
      indices[iCursor++] = a; indices[iCursor++] = c; indices[iCursor++] = b;
      indices[iCursor++] = b; indices[iCursor++] = c; indices[iCursor++] = d;
    }
  }

  // 2. All 12 Mountain Tributaries merged directly into the same unified BufferGeometry (13 -> 1 draw call!)
  const tribStride = tribSegsX + 1;
  for (let ti = 0; ti < TRIBUTARIES.length; ti++) {
    const tr = TRIBUTARIES[ti];
    const rv0 = evalMainRiver(tr.z0);
    const startLen = tr.len * 0.72;
    const pts = new Array(tribSegs + 1);
    let tAccum = 0.0;
    const perpX = -tr.dirZ;
    const perpZ = tr.dirX;

    for (let i = 0; i <= tribSegs; i++) {
      const u = 1.0 - i / tribSegs;
      const along = u * startLen;
      // Exact 1:1 mouth meander taper matching terrenoGeomorphology.js so confluence hits Kurosugi centerline!
      const mouthTaper = quinticSmoothstepJS(0.0, 420.0, along);
      const meander = (Math.sin(along * 0.0014 + ti * 2.1) * 160.0 + Math.cos(along * 0.0036) * 52.0) * mouthTaper;
      const wx = rv0.x + tr.dirX * along + perpX * meander;
      const wz = tr.z0 + tr.dirZ * along + perpZ * meander;
      const terrainY = rawH(wx, wz);
      if (i > 0) tAccum += Math.hypot(wx - pts[i - 1].x, wz - pts[i - 1].z);
      const hw = Math.max(5.5, tr.width * 0.16 * (1.25 - 0.55 * u));
      pts[i] = { x: wx, z: wz, groundY: terrainY, y: terrainY + 0.42, hw, along, flowDist: tAccum };
    }

    // Smoothly blend stream elevation & flood response into Kurosugi River waterY over the mouth 550m!
    const smoothedY = new Float32Array(pts.length);
    const mouthBlends = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const yPrev = pts[i > 0 ? i - 1 : 0].y;
      const yCurr = pts[i].y;
      const yNext = pts[i < pts.length - 1 ? i + 1 : pts.length - 1].y;
      const sY = yPrev * 0.25 + yCurr * 0.50 + yNext * 0.25;
      // Keep stream faithfully hugging its gorge floor (never >1.35m floating or buried deep underground)
      const clampedY = Math.max(pts[i].groundY - 0.15, Math.min(pts[i].groundY + 1.35, sY));
      const mouthBlend = 1.0 - quinticSmoothstepJS(0.0, 550.0, pts[i].along);
      mouthBlends[i] = mouthBlend;
      smoothedY[i] = clampedY * (1.0 - mouthBlend) + (rv0.waterY - 0.06) * mouthBlend;
    }
    for (let i = 0; i < pts.length; i++) pts[i].y = smoothedY[i];

    const tribBaseV = vCursor;
    for (let i = 0; i <= tribSegs; i++) {
      const p = pts[i];
      const pPrev = pts[i > 0 ? i - 1 : 0];
      const pNext = pts[i < tribSegs ? i + 1 : tribSegs];
      const tx = pNext.x - pPrev.x;
      const tz = pNext.z - pPrev.z;
      const tLen = Math.hypot(tx, tz) || 1.0;
      const ftx = tx / tLen;
      const ftz = tz / tLen;
      const bx = -ftz;
      const bz = ftx;
      const slope = Math.max(0.010, Math.abs(pPrev.y - pNext.y) / Math.max(1.0, pNext.flowDist - pPrev.flowDist));
      // Blend confluence flood scale to 1.0 (eliminates 5.91m storm-flood step!) & fade alpha inside main channel!
      const fScale = 0.22 + 0.78 * mouthBlends[i];
      const mouthAlpha = quinticSmoothstepJS(rv0.halfWidth * 0.45, rv0.halfWidth * 1.25, p.along);

      for (let j = 0; j <= tribSegsX; j++) {
        const crossT = (j / tribSegsX) * 2.0 - 1.0;
        const wx = p.x + bx * crossT * p.hw;
        const wz = p.z + bz * crossT * p.hw;
        const bedY = rawH(wx, wz);
        const depth = Math.max(0.0, p.y - bedY + (1.0 - Math.abs(crossT)) * 0.35);
        const p3 = vCursor * 3;
        const p4 = vCursor * 4;
        positions[p3] = wx; positions[p3 + 1] = p.y; positions[p3 + 2] = wz;
        normals[p3] = ftx; normals[p3 + 1] = 0.0; normals[p3 + 2] = ftz;
        metas[p4] = p.flowDist; metas[p4 + 1] = crossT; metas[p4 + 2] = depth; metas[p4 + 3] = slope;
        auxData[p3] = fScale; auxData[p3 + 1] = p.hw; auxData[p3 + 2] = mouthAlpha;
        vCursor++;
      }
    }

    for (let i = 0; i < tribSegs; i++) {
      for (let j = 0; j < tribSegsX; j++) {
        const a = tribBaseV + i * tribStride + j;
        const b = a + 1;
        const c = a + tribStride;
        const d = c + 1;
        indices[iCursor++] = a; indices[iCursor++] = c; indices[iCursor++] = b;
        indices[iCursor++] = b; indices[iCursor++] = c; indices[iCursor++] = d;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aWaterMeta', new THREE.BufferAttribute(metas, 4));
  geo.setAttribute('aWaterAux', new THREE.BufferAttribute(auxData, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

export function createTerrenoWater(geomorph, atmoUniforms) {
  const group = new THREE.Group();
  group.name = 'TERRENO_Hydrology_60km';

  const fordsUniform = [];
  for (let i = 0; i < 8; i++) {
    const f = NATURAL_FORDS[i];
    if (f) fordsUniform.push(new THREE.Vector2(f.z, f.halfLen));
    else fordsUniform.push(new THREE.Vector2(0, 0));
  }

  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      ...atmoUniforms,
      uGeoMap: { value: geomorph.geoTexture },
      uGeoAtlasSize: { value: new THREE.Vector2(geomorph.W, geomorph.H) },
      uFords: { value: fordsUniform },
      uFlowPhase: { value: 0.0 },
      uFloodRise: { value: 0.0 },
      uFloodMud: { value: 0.0 },
    },
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const unifiedWaterGeo = buildUnifiedHydrologyGeometry(geomorph);
  const unifiedWaterMesh = new THREE.Mesh(unifiedWaterGeo, waterMat);
  unifiedWaterMesh.name = 'TERRENO_UnifiedRivers_Kurosugigawa';
  unifiedWaterMesh.renderOrder = 2;
  unifiedWaterMesh.frustumCulled = false;
  unifiedWaterMesh.matrixAutoUpdate = false;
  unifiedWaterMesh.updateMatrix();
  group.add(unifiedWaterMesh);

  let flowPhase = 0.0;
  let currentMud = 0.0;

  function setFlood(riseMeters, mudMix) {
    const r = Number.isFinite(riseMeters) ? Math.max(0, riseMeters) : 0;
    const m = Number.isFinite(mudMix) ? Math.max(0, Math.min(1, mudMix)) : 0;
    currentMud = m;
    waterMat.uniforms.uFloodRise.value = r;
    waterMat.uniforms.uFloodMud.value = m;
  }

  function update(dt) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.1, dt) : 0;
    if (safeDt > 0) {
      flowPhase += safeDt * (1.0 + currentMud * 1.65);
      waterMat.uniforms.uFlowPhase.value = flowPhase;
    }
  }

  function dispose() {
    unifiedWaterGeo.dispose();
    waterMat.dispose();
    group.clear();
  }

  return {
    group,
    material: waterMat,
    setFlood,
    update,
    dispose,
  };
}

