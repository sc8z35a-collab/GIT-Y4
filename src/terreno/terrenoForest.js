import * as THREE from 'three';
import { TERRENO_WORLD, SUBTERRANEAN_PORTALS, TRIBUTARIES, evalMainRiver } from './terrenoConfig.js';
import { isInsideSouthRect, evalClosestTributary } from './terrenoGeomorphology.js';
import { isInsideVillageClearing, isInsideVillagePaving } from '../villageData.js';
import {
  TERRENO_ATMO_UNIFORMS_GLSL,
  TERRENO_ATMO_FUNCTIONS_GLSL,
} from './terrenoAtmosphereGlsl.js';
import {
  MASTER_BOTANICAL_UV,
  getMasterBotanicalAtlas,
  getBotanicalBarkTexture,
  getBirchBarkTexture,
  getPineBarkTexture,
  getBambooCulmTexture,
  getSakuraBarkTexture,
  disposeBotanicalAtlases,
} from './terrenoBotanicalAtlas.js';
import {
  ARCHETYPE_COUNT,
  ALL_TREE_SPECIES_28,
  buildForestArchetypes,
  pickPhytosociologicalSpecies,
} from './terrenoForestSpeciesV4.js';
import {
  REAL_ENGINE_FOLIAGE_UNIFORMS_GLSL,
  REAL_ENGINE_FOLIAGE_DEFLECT_GLSL,
} from '../physics/realEngine.js';
import { isDevLiteActive } from '../devLiteMode.js';

/**
 * TERRENO 6.0 & REAL ENGINE 1.0 — Mega-Batched Ecological Japanese Forest & Plush Canopy Engine
 *
 * Revolutionary Architecture (v6.0):
 *   1. Draw-Call Collapse (`65 → 17` draw calls!):
 *      All 28 Japanese tree species render through 6 sculpted deep-rooted botanical archetypes
 *      using ONE unified 1024×1024 Master Botanical Atlas (`aUvRect` instanced attribute) + ONE
 *      unified Multi-Bark PBR shader (`aBarkMode` instanced attribute)!
 *   2. Time-Sliced LRU Tile Streaming + Predictive Ahead Pre-Bake + Partial UpdateRange GPU Upload:
 *      Near (64m), Ground (32m) & Mid-Distance Plush Canopy (160m) tiles stream smoothly within a
 *      strict per-frame CPU/GPU budget with boundary hysteresis and exact used-instance sub-buffer uploads!
 *   3. True Japanese Phytosociology & Soil-Climate Zoning:
 *      Uses `geomorph.getSoilEcoAt(wx, wz)` -> ZERO trees on bare cliffs/rock/lava/snow (`soilDepth < 0.22`),
 *      coherent 4–8 km regional forest stands (75%–90% pure/bi-dominant communities), calm filmic colors,
 *      4-story height stratification (`3 m .. 58 m`), and `2.5×–3.2×` rich crown fullness variation!
 *   4. Zero Floating Roots on Slopes & 0.1 mm Exact Trunk Profiles:
 *      Buttress root collars extend to `y = -0.34` and anchor below the downhill slope footprint minimum;
 *      every tree collider carries a 16-slice vertex-measured `trunkLut` + exact world lean axis!
 *   5. ZERO Ground-Leaf / Shrub Solid Colliders + REAL ENGINE 1.0 GPU Interactive Foliage Physics:
 *      Walking or driving physically parts grass, ferns, shrubs & low branches around the player capsule
 *      and exact 3D vehicle OBB hulls (zero clipping!) with persistent harmonic spring recovery wake!
 *   6. Plush Fluffy Distant Mountain Canopy Blanket ("モフモフ"):
 *      Overlapping multi-crown pillowy dome cloud clusters (135m..1,800m) + clipmap GPU canopy carpet!
 */

const NEAR_TILE_SIZE = 64.0;
const NEAR_TILE_RADIUS = 2;     // 5×5 tiles = ±160m full 3D 28-species forest (circular 172m)
const DETAIL_TILE_RADIUS = 1;   // 3×3 tiles = ±96m understory shrubs, ferns, boulders, logs & colliders
const GROUND_TILE_SIZE = 32.0;
const GROUND_TILE_RADIUS = 1;   // 3×3 micro-tiles = ±48m interactive grass & Kumazasa carpet
const MID_TILE_SIZE = 160.0;
const MID_TILE_RADIUS = 6;      // Circular 135m..960m plush multi-crown mountain canopy clouds (hands off cleanly to GPU plush carpet!)

// Precompute conservative world-space AABBs for all tributaries so tiles far from tributaries skip 12-tributary loops!
const TRIBUTARY_BOUNDS = (TRIBUTARIES || []).map((tr) => {
  const rv = evalMainRiver(tr.z0);
  const x0 = rv.x;
  const z0 = tr.z0;
  const x1 = x0 + tr.dirX * tr.len;
  const z1 = z0 + tr.dirZ * tr.len;
  // Max meander (160+52=212) + channel width + safety pad = 420m
  const pad = 420.0 + (tr.width || 60.0);
  return {
    minX: Math.min(x0, x1) - pad,
    maxX: Math.max(x0, x1) + pad,
    minZ: Math.min(z0, z1) - pad,
    maxZ: Math.max(z0, z1) + pad,
  };
});

function tileMayHitTributary(x0, z0, size) {
  const x1 = x0 + size;
  const z1 = z0 + size;
  for (let i = 0; i < TRIBUTARY_BOUNDS.length; i++) {
    const b = TRIBUTARY_BOUNDS[i];
    if (x1 >= b.minX && x0 <= b.maxX && z1 >= b.minZ && z0 <= b.maxZ) return true;
  }
  return false;
}

const UV_FERN  = MASTER_BOTANICAL_UV.fern;
const UV_SASA  = MASTER_BOTANICAL_UV.sasa;
const UV_SHRUB = MASTER_BOTANICAL_UV.shrub;
const UV_GRASS = MASTER_BOTANICAL_UV.grass;

function makeTileRng(tx, tz, salt) {
  let h = Math.imul(tx, 374761393) ^ Math.imul(tz, 668265263) ^ Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  let s = (h ^ (h >>> 16)) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296.0;
  };
}

function mergeGeometriesFull(geos) {
  let totalVerts = 0, totalIndices = 0;
  const hasUv = geos.every((g) => Boolean(g.attributes.uv));
  const hasMeta = geos.every((g) => Boolean(g.attributes.aMeta));
  const items = geos.map((g) => {
    const pos = g.attributes.position, norm = g.attributes.normal;
    const uv = hasUv ? g.attributes.uv : null;
    const meta = hasMeta ? g.attributes.aMeta : null;
    const idx = g.index;
    const vc = pos.count, ic = idx ? idx.count : vc;
    totalVerts += vc; totalIndices += ic;
    return { pos, norm, uv, meta, idx, vc, ic };
  });
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;
  const metas = hasMeta ? new Float32Array(totalVerts * 2) : null;
  const indices = new Uint32Array(totalIndices);
  let vo = 0, io = 0;
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    positions.set(it.pos.array, vo * 3);
    normals.set(it.norm.array, vo * 3);
    if (uvs && it.uv) uvs.set(it.uv.array, vo * 2);
    if (metas && it.meta) metas.set(it.meta.array, vo * 2);
    if (it.idx) {
      const s = it.idx.array;
      for (let i = 0; i < s.length; i++) indices[io + i] = s[i] + vo;
    } else {
      for (let i = 0; i < it.vc; i++) indices[io + i] = i + vo;
    }
    vo += it.vc; io += it.ic;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (metas) out.setAttribute('aMeta', new THREE.BufferAttribute(metas, 2));
  out.setIndex(new THREE.BufferAttribute(indices, 1));
  geos.forEach((g) => g.dispose());
  return out;
}

// ============================================================================
// LEAN ORGANIC GEOMETRIES FOR UNDERSTORY, GROUNDCOVER, BOULDERS & PLUSH CLOUDS
// ============================================================================
function buildUnderstoryRosetteGeo() {
  // 5 graceful outward-arching curved botanical fronds (10 tris/instance, unit [0..1] UV!)
  const parts = [];
  for (let i = 0; i < 5; i++) {
    const yaw = (i / 5) * Math.PI * 2.0 + (i % 2) * 0.25;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const pitch = 0.42 + (i % 2) * 0.22;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const hw = 0.46, len = 0.96, droop = 0.26;
    const fx = sy * cp, fy = sp, fz = cy * cp;
    const rx = cy, rz = -sy;
    const pos = [
      -rx * hw * 0.65, 0.00, -rz * hw * 0.65,
       rx * hw * 0.65, 0.00,  rz * hw * 0.65,
      fx * len - rx * hw, fy * len - droop, fz * len - rz * hw,
      fx * len + rx * hw, fy * len - droop, fz * len + rz * hw,
    ];
    const nrm = [
      sy * 0.35, 0.92, cy * 0.35,
      sy * 0.35, 0.92, cy * 0.35,
      sy * 0.50, 0.85, cy * 0.50,
      sy * 0.50, 0.85, cy * 0.50,
    ];
    const uv = [0, 0, 1, 0, 0, 1, 1, 1];
    const meta = [0.38, 0.05, 0.38, 0.05, 1.14, 1.0, 1.14, 1.0];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    parts.push(g);
  }
  return mergeGeometriesFull(parts);
}

function buildGroundClumpUnitGeo() {
  // 2 crossed splayed blades (4 tris/clump, unit [0..1] UV -> 1 draw call for BOTH Grass & Kumazasa!)
  const parts = [];
  for (let p = 0; p < 2; p++) {
    const ang = p * Math.PI * 0.5 + 0.32;
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    const hw = 0.52, h = 0.72, lean = 0.12;
    const lx = -sinA * h * lean, lz = cosA * h * lean;
    const pos = [
      -hw * cosA, -0.05, -hw * sinA,
       hw * cosA, -0.05,  hw * sinA,
      -hw * cosA + lx, h, -hw * sinA + lz,
       hw * cosA + lx, h,  hw * sinA + lz,
    ];
    const nrm = [
      -sinA * 0.25, 0.96, cosA * 0.25,
      -sinA * 0.25, 0.96, cosA * 0.25,
      -sinA * 0.34, 0.93, cosA * 0.34,
      -sinA * 0.34, 0.93, cosA * 0.34,
    ];
    const uv = [0, 0, 1, 0, 0, 1, 1, 1];
    const meta = [0.40, 0.0, 0.40, 0.0, 1.14, 1.0, 1.14, 1.0];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    parts.push(g);
  }
  return mergeGeometriesFull(parts);
}

/**
 * Plush Multi-Crown Fluffy Mountain Canopy Cloud Cluster (6 tris/instance!):
 * 3 intersecting broad dome-normal botanical planes forming a lush, velvety, touchably soft
 * treetop cluster covering 32m–60m of mountain hillside with ZERO bald gaps!
 */
function buildPlushCanopyCloudGeo() {
  const parts = [];
  // 2 vertical crossed broad dome cards + 1 gently arched overhead canopy cap card (6 tris total!)
  for (let p = 0; p < 2; p++) {
    const ang = p * Math.PI * 0.5 + 0.24;
    const c = Math.cos(ang), s = Math.sin(ang);
    const hwB = 0.62, hwT = 0.44, y0 = 0.02, y1 = 1.00;
    const pos = [
      -hwB * c, y0, -hwB * s,
       hwB * c, y0,  hwB * s,
      -hwT * c, y1, -hwT * s,
       hwT * c, y1,  hwT * s,
    ];
    // Pillowy hemisphere normals -> soft velvety sunlit crowns!
    const nrm = [
      -c * 0.65, 0.52, -s * 0.65,
       c * 0.65, 0.52,  s * 0.65,
      -c * 0.38, 0.90, -s * 0.38,
       c * 0.38, 0.90,  s * 0.38,
    ];
    const uv = [0, 0, 1, 0, 0, 1, 1, 1];
    const meta = [0.42, 0.0, 0.42, 0.0, 1.15, 0.25, 1.15, 0.25];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    parts.push(g);
  }
  // Overhead horizontal-angled crown pillow plane (makes mountains look completely carpeted from above too!)
  const cap = new THREE.BufferGeometry();
  cap.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.56, 0.72, -0.56,
     0.56, 0.78, -0.56,
    -0.56, 0.78,  0.56,
     0.56, 0.82,  0.56,
  ], 3));
  cap.setAttribute('normal', new THREE.Float32BufferAttribute([
    -0.25, 0.94, -0.25,
     0.25, 0.94, -0.25,
    -0.25, 0.94,  0.25,
     0.25, 0.94,  0.25,
  ], 3));
  cap.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  cap.setAttribute('aMeta', new THREE.Float32BufferAttribute([0.92, 0.2, 0.98, 0.2, 0.98, 0.2, 1.16, 0.2], 2));
  cap.setIndex([0, 1, 2, 1, 3, 2]);
  parts.push(cap);
  return mergeGeometriesFull(parts);
}

function buildBoulderGeo() {
  // Organic 80-tri perturbed granite boulder (5× fewer tris than v5's 384-tri smooth sphere!)
  const rock = new THREE.IcosahedronGeometry(1.0, 1);
  rock.scale(1.26, 0.50, 1.04);
  const pos = rock.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n1 = Math.sin(x * 4.3 + y * 2.9 + z * 4.7 + 191);
    const n2 = Math.cos(x * 5.7 - y * 3.3 + z * 3.1 + 325);
    const n3 = Math.sin(x * 3.1 + y * 5.1 - z * 3.9 + 439);
    pos.setXYZ(i, x + n1 * 0.18, y + n2 * 0.08, z + n3 * 0.18);
  }
  rock.computeVertexNormals();
  rock.translate(0, 0.10, 0);
  return rock;
}

function buildNurseLogGeo() {
  const log = new THREE.CylinderGeometry(0.20, 0.28, 4.2, 6, 2);
  log.rotateZ(Math.PI * 0.5);
  log.translate(0, 0.15, 0);
  return log;
}

// ============================================================================
// SAFE FALLBACK REAL-ENGINE UNIFORMS (if created standalone without realEngine)
// ============================================================================
function createFallbackRealUniforms() {
  const px = new Uint8Array([128, 128, 128, 255]);
  const tex = new THREE.DataTexture(px, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.needsUpdate = true;
  return {
    uRealPlayerPosRad: { value: new THREE.Vector4(0, -1000, 0, 0.42) },
    uRealPlayerVel: { value: new THREE.Vector4(0, 0, 0, 1.72) },
    uRealObbPos: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, -1000, 0, 0)) },
    uRealObbFwd: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, -1, 2.5)) },
    uRealObbRight: { value: Array.from({ length: 5 }, () => new THREE.Vector4(1, 0, 0, 1.2)) },
    uRealObbUp: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 1, 0, 1.5)) },
    uRealObbVel: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uRealK11Downwash: { value: new THREE.Vector4(0, -1000, 0, 0) },
    uRealTrailTex: { value: tex },
    uRealTrailBounds: { value: new THREE.Vector4(0, 0, 32.0, 1.0 / 32.0) },
  };
}

// ============================================================================
// UNIFIED BOTANICAL FOLIAGE MATERIAL (ATLAS UV REMAP + REAL ENGINE 1.0 PHYSICS!)
// ============================================================================
function createUnifiedFoliageMaterial(geomorph, atmoUniforms, masterAtlas, realUniforms, opts) {
  const {
    swayAmp = 0.016,
    flutterAmp = 0.012,
    isMidImpostor = false,
    fadeStart = 0.0,
    fadeEnd = 0.0,
    sssStrength = 0.36,
    useKomorebi = false,
    enableRealPhysics = true,
    crownCenterY = 0.62,
  } = opts;

  const vert = /* glsl */ `
    precision highp float;

    attribute vec2 aMeta;      // x = baked crown AO, y = flutter / cantilever height factor
    attribute vec4 aUvRect;    // xy = uvMin, zw = uvSize (per-instance species cell in Master Atlas!)
    attribute vec4 aTreeMeta;  // x = crownDensityScale, y = bendFlex, z = crownCenterY, w = unused

    uniform float uTime;
    uniform vec3 uWeatherWind;
    uniform vec3 uPlayerBubbleCenter;
    uniform float uAnimBubbleHalf;
    uniform float uSwayAmp;
    uniform float uFlutterAmp;
    uniform float uIsMidImpostor;
    uniform float uFadeStart;
    uniform float uFadeEnd;
    uniform float uEnableRealPhys;
    ${enableRealPhysics ? REAL_ENGINE_FOLIAGE_UNIFORMS_GLSL : ''}

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec2 vUv;
    varying vec3 vColor;
    varying float vAo;
    varying float vCamDist;
    #ifdef USE_LOGDEPTHBUF
      varying float vFragDepth;
      varying float vIsPerspective;
    #endif

    ${enableRealPhysics ? REAL_ENGINE_FOLIAGE_DEFLECT_GLSL : ''}

    void main() {
      vec3 localPos = position;
      // Per-instance crown fullness/density variation (puffs foliage around crown center!)
      float cDens = max(0.25, aTreeMeta.x);
      if (abs(cDens - 1.0) > 0.005 && uIsMidImpostor < 0.5) {
        vec3 cCenter = vec3(0.0, aTreeMeta.z, 0.0);
        localPos = cCenter + (localPos - cCenter) * vec3(cDens, 0.72 + 0.28 * cDens, cDens);
      }

      vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      // TERRENO 9.0 Ultra-Lightweight Strict 6m × 6m × 6m Player-Bubble Dynamic Animation Gate!
      vec3 dBub = abs(instOrigin - uPlayerBubbleCenter);
      float in6mAnim = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBub.x, dBub.y), dBub.z));

      if (in6mAnim > 0.005) {
        float windMag = clamp(0.65 + uWeatherWind.y * 1.45, 0.65, 3.6);
        float phase = instOrigin.x * 0.13 + instOrigin.z * 0.17 + uTime * (1.42 + uWeatherWind.y * 0.85);
        if (uSwayAmp > 0.0001) {
          float hFactor = clamp(localPos.y, 0.0, 1.3);
          float gust = sin(phase) * 0.65 + sin(phase * 2.25 + 1.4) * 0.35;
          localPos.x += (gust * uSwayAmp * windMag + uWeatherWind.x * uSwayAmp * 0.06) * hFactor * hFactor * in6mAnim;
          localPos.z += (cos(phase * 0.82) * uSwayAmp * 0.65 * windMag + uWeatherWind.z * uSwayAmp * 0.06) * hFactor * hFactor * in6mAnim;
        }
        if (uFlutterAmp > 0.0001) {
          float flPhase = uTime * (3.6 + uWeatherWind.y * 1.4) + (localPos.x * 19.0 + localPos.z * 23.0) + instOrigin.x * 0.5;
          localPos.y += sin(flPhase) * uFlutterAmp * windMag * aMeta.y * in6mAnim;
          localPos.x += cos(flPhase * 1.15) * uFlutterAmp * 0.7 * windMag * aMeta.y * in6mAnim;
        }
      }

      vec4 wp = modelMatrix * instanceMatrix * vec4(localPos, 1.0);

      // REAL ENGINE 1.0 — Exact 3D Vehicle OBB Non-Penetration + Player Capsule Parting + Trail Wake!
      ${enableRealPhysics ? `
      if (uEnableRealPhys > 0.5) {
        float bendFlex = max(0.0, aTreeMeta.y);
        if (bendFlex > 0.01) {
          wp.xyz += evalRealEngineFoliageDisplacement(wp.xyz, instOrigin, bendFlex, aMeta.y);
        }
      }
      ` : ''}

      float camDist = length(wp.xyz - cameraPosition);
      if (uIsMidImpostor > 0.5) {
        // Compute fade from instOrigin so 60m clouds scale uniformly & fade cleanly inside diagonal 802m loaded boundary!
        float midDist = length(instOrigin - cameraPosition);
        float fadeIn = smoothstep(125.0, 185.0, midDist);
        float fadeOut = 1.0 - smoothstep(640.0, 790.0, midDist);
        wp.xyz = mix(instOrigin, wp.xyz, fadeIn * fadeOut);
        camDist = midDist;
      } else if (uFadeEnd > 1.0) {
        float fadeOut = 1.0 - smoothstep(uFadeStart, uFadeEnd, camDist);
        wp.xyz = mix(instOrigin, wp.xyz, fadeOut);
      }

      vWorldPos = wp.xyz;
      // Exact inverse-transpose normal transform for non-uniform instance scale (sx, sy, sz)!
      mat3 im3 = mat3(instanceMatrix);
      vec3 invScale2 = 1.0 / max(vec3(dot(im3[0], im3[0]), dot(im3[1], im3[1]), dot(im3[2], im3[2])), vec3(1e-8));
      vec3 worldN = mat3(modelMatrix) * (im3 * (normal * invScale2));
      vWorldNormal = worldN / max(length(worldN), 1e-4);
      // Per-instance species UV remapping inside Unified Master Botanical Atlas!
      vUv = aUvRect.xy + uv * aUvRect.zw;
      vAo = aMeta.x;
      vCamDist = camDist;
      #ifdef USE_INSTANCING_COLOR
        vColor = instanceColor;
      #else
        vColor = vec3(1.0);
      #endif

      gl_Position = projectionMatrix * viewMatrix * wp;
      #ifdef USE_LOGDEPTHBUF
        vFragDepth = 1.0 + gl_Position.w;
        vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
      #endif
    }
  `;

  const frag = /* glsl */ `
    precision highp float;

    uniform sampler2D uFoliageAtlas;
    uniform sampler2D uHorizonMap;
    uniform vec2 uWorldMin;
    uniform vec2 uWorldSize;
    uniform vec2 uAtlasSize;
    uniform float uIsMidImpostor;
    uniform float uFadeEnd;
    uniform float uSssStrength;
    uniform float uUseKomorebi;

    ${TERRENO_ATMO_UNIFORMS_GLSL}

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec2 vUv;
    varying vec3 vColor;
    varying float vAo;
    varying float vCamDist;
    #include <logdepthbuf_pars_fragment>

    ${TERRENO_ATMO_FUNCTIONS_GLSL}

    void main() {
      if (uIsMidImpostor > 0.5 && (vCamDist < 125.0 || vCamDist > 795.0)) discard;
      if (uFadeEnd > 1.0 && vCamDist > uFadeEnd) discard;

      vec4 tex = texture2D(uFoliageAtlas, vUv);
      float alphaCut = uIsMidImpostor > 0.5
        ? 0.22
        : mix(0.44, 0.24, smoothstep(16.0, 125.0, vCamDist));
      // Sub-pixel derivative-sharpened organic leaf margin (ZERO jagged pixel blocks at close range!)
      float fw = max(fwidth(tex.a), 0.04);
      float microEdge = (sin(vUv.x * 520.0 + vUv.y * 340.0) * cos(vUv.y * 480.0 - vUv.x * 290.0)) * 0.045 * (1.0 - smoothstep(4.0, 22.0, vCamDist));
      float sharpA = clamp((tex.a + microEdge - alphaCut) / fw + 0.5, 0.0, 1.0);
      if (sharpA < 0.48) discard;

      vec3 texLinear = tex.rgb * tex.rgb;
      // Subtle high-frequency cellular leaf-cuticle variation when inspected up close (< 18m)
      float closeDetail = 1.0 + (sin(vUv.x * 680.0) * cos(vUv.y * 680.0)) * 0.045 * (1.0 - smoothstep(3.0, 18.0, vCamDist));
      vec3 albedo = texLinear * vColor * vAo * closeDetail;
      // Shade leaf clusters as a whole and soften the saturated greens.
      float leafValue = dot(albedo, vec3(0.28, 0.58, 0.14));
      albedo = mix(albedo, vec3(leafValue), 0.21) * vec3(1.08, 0.94, 0.89);

      vec3 N = vWorldNormal / max(length(vWorldNormal), 1e-4);
      vec3 sunDir = uSunDir / max(length(uSunDir), 1e-4);
      vec3 toCam = cameraPosition - vWorldPos;
      vec3 V = toCam / max(length(toCam), 1e-4);

      vec2 horizonUV = (((vWorldPos.xz - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0) + 0.5) / uAtlasSize;
      vec4 horz = texture2D(uHorizonMap, clamp(horizonUV, 0.001, 0.999));
      float horizonSin = mix(horz.g, horz.r, uUseEastHorizon);
      float horizonShadow = mix(1.0, smoothstep(horizonSin - 0.045, horizonSin + 0.095, sunDir.y), uHorizonShadowBlend);
      float skyViewAO = horz.b;
      float canopyDensity = horz.a;

      float komorebi = (uUseKomorebi > 0.5 && vCamDist < 95.0)
        ? evalKomorebiDapple(vWorldPos, canopyDensity, sunDir, vCamDist)
        : 1.0;

      float ndl = max(0.0, (dot(N, sunDir) + 0.36) / 1.36);
      vec3 direct = uSunColor * (uSunIntensity * ndl * horizonShadow * komorebi * 0.92);

      // Subtle waxy leaf cuticle specular highlight + warm sunlit leaf translucency
      vec3 hSum = sunDir + V;
      float hLen = length(hSum);
      vec3 H = hLen > 1e-4 ? (hSum / hLen) : N;
      float ndh = max(0.0, dot(N, H));
      float leafSpec = (ndh > 1e-4 ? pow(ndh, 18.0) : 0.0) * 0.14 * horizonShadow * komorebi;
      float bs = max(0.0, dot(-V, sunDir));
      float backScatter = (bs * bs * bs) * (0.35 + 0.65 * clamp(vAo, 0.2, 1.2));
      vec3 sssTint = mix(vec3(0.58, 0.90, 0.28), vec3(1.05, 0.58, 0.24), clamp((vColor.r - vColor.g) * 3.5, 0.0, 1.0));
      direct += uSunColor * (sssTint * (backScatter * uSunIntensity * horizonShadow * komorebi * uSssStrength) + vec3(leafSpec));

      float hemiT = N.y * 0.5 + 0.5;
      vec3 ambient = mix(uHemiGroundColor, uHemiSkyColor, hemiT) * (uHemiIntensity * (0.44 + 0.56 * skyViewAO) * 0.98);

      vec3 lit = albedo * (direct + ambient);
      if (uFlashIntensity > 0.01) lit += evalTerrenoFlashlight(vWorldPos, N, albedo);

      vec3 finalCol = applyTerrenoAtmosphereFast(lit, vWorldPos, cameraPosition);
      gl_FragColor = vec4(finalCol, 1.0);
      #include <logdepthbuf_fragment>
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms: {
      ...atmoUniforms,
      ...(enableRealPhysics ? realUniforms : {}),
      uFoliageAtlas: { value: masterAtlas },
      uHorizonMap: { value: geomorph.horizonTexture },
      uWorldMin: { value: new THREE.Vector2(TERRENO_WORLD.minX, TERRENO_WORLD.minZ) },
      uWorldSize: { value: new THREE.Vector2(TERRENO_WORLD.width, TERRENO_WORLD.depth) },
      uAtlasSize: { value: new THREE.Vector2(geomorph.ecoW || geomorph.horizonW || geomorph.W, geomorph.ecoH || geomorph.horizonH || geomorph.H) },
      uSwayAmp: { value: swayAmp },
      uFlutterAmp: { value: flutterAmp },
      uIsMidImpostor: { value: isMidImpostor ? 1.0 : 0.0 },
      uFadeStart: { value: fadeStart },
      uFadeEnd: { value: fadeEnd },
      uSssStrength: { value: sssStrength },
      uUseKomorebi: { value: useKomorebi ? 1.0 : 0.0 },
      uEnableRealPhys: { value: enableRealPhysics ? 1.0 : 0.0 },
      uDefaultCrownY: { value: crownCenterY },
    },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.DoubleSide,
  });
}

// ============================================================================
// UNIFIED MULTI-BARK & ROCK SOLID MATERIAL (ALL 5 BARK STYLES IN 1 SHADER!)
// ============================================================================
function createUnifiedSolidMaterial(geomorph, atmoUniforms, barks, opts) {
  const { isRock = false, swayAmp = 0.004 } = opts;

  const vert = /* glsl */ `
    precision highp float;
    attribute float aBarkMode; // 0=Fluted Cedar/Beech, 1=White Birch, 2=Red Pine, 3=Bamboo, 4=Sakura

    uniform float uTime;
    uniform vec3 uWeatherWind;
    uniform vec3 uPlayerBubbleCenter;
    uniform float uAnimBubbleHalf;
    uniform float uSwayAmp;

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec2 vUv;
    varying vec3 vColor;
    varying float vLocalY;
    varying float vCamDist;
    varying float vBarkMode;
    #ifdef USE_LOGDEPTHBUF
      varying float vFragDepth;
      varying float vIsPerspective;
    #endif

    void main() {
      vec3 localPos = position;
      vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      // Strict 6m × 6m × 6m player-bubble gate + exact wind phase parity with tree foliage!
      if (uSwayAmp > 0.0001) {
        vec3 dBub = abs(instOrigin - uPlayerBubbleCenter);
        float in6mAnim = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBub.x, dBub.y), dBub.z));
        if (in6mAnim > 0.005) {
          float hFactor = clamp(localPos.y, 0.0, 1.2);
          float windMag = clamp(0.65 + uWeatherWind.y * 1.45, 0.65, 3.6);
          float phase = instOrigin.x * 0.13 + instOrigin.z * 0.17 + uTime * (1.42 + uWeatherWind.y * 0.85);
          float gust = sin(phase) * 0.65 + sin(phase * 2.25 + 1.4) * 0.35;
          localPos.x += (gust * uSwayAmp * windMag + uWeatherWind.x * uSwayAmp * 0.06) * hFactor * hFactor * in6mAnim;
          localPos.z += (cos(phase * 0.82) * uSwayAmp * 0.65 * windMag + uWeatherWind.z * uSwayAmp * 0.06) * hFactor * hFactor * in6mAnim;
        }
      }

      vec4 wp = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
      vWorldPos = wp.xyz;
      // Exact inverse-transpose normal transform for non-uniform trunk/boulder scale!
      mat3 im3 = mat3(instanceMatrix);
      vec3 invScale2 = 1.0 / max(vec3(dot(im3[0], im3[0]), dot(im3[1], im3[1]), dot(im3[2], im3[2])), vec3(1e-8));
      vec3 worldN = mat3(modelMatrix) * (im3 * (normal * invScale2));
      vWorldNormal = worldN / max(length(worldN), 1e-4);
      vUv = uv;
      vLocalY = localPos.y;
      vCamDist = length(wp.xyz - cameraPosition);
      vBarkMode = aBarkMode;
      #ifdef USE_INSTANCING_COLOR
        vColor = instanceColor;
      #else
        vColor = vec3(1.0);
      #endif

      gl_Position = projectionMatrix * viewMatrix * wp;
      #ifdef USE_LOGDEPTHBUF
        vFragDepth = 1.0 + gl_Position.w;
        vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
      #endif
    }
  `;

  const frag = /* glsl */ `
    precision highp float;

    uniform sampler2D uBarkFluted;
    uniform sampler2D uRock;
    uniform sampler2D uBarkBirch;
    uniform sampler2D uBarkPine;
    uniform sampler2D uBarkBamboo;
    uniform sampler2D uBarkSakura;
    uniform sampler2D uHorizonMap;
    uniform vec2 uWorldMin;
    uniform vec2 uWorldSize;
    uniform vec2 uAtlasSize;
    uniform float uIsRock;

    ${TERRENO_ATMO_UNIFORMS_GLSL}

    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec2 vUv;
    varying vec3 vColor;
    varying float vLocalY;
    varying float vCamDist;
    varying float vBarkMode;
    #include <logdepthbuf_pars_fragment>

    ${TERRENO_ATMO_FUNCTIONS_GLSL}

    void main() {
      vec3 N = vWorldNormal / max(length(vWorldNormal), 1e-4);
      vec3 sunDir = uSunDir / max(length(uSunDir), 1e-4);

      vec2 horizonUV = (((vWorldPos.xz - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0) + 0.5) / uAtlasSize;
      vec4 horz = texture2D(uHorizonMap, clamp(horizonUV, 0.001, 0.999));
      float horizonSin = mix(horz.g, horz.r, uUseEastHorizon);
      float horizonShadow = mix(1.0, smoothstep(horizonSin - 0.045, horizonSin + 0.095, sunDir.y), uHorizonShadowBlend);
      float skyViewAO = horz.b;
      float canopyDensity = horz.a;

      vec3 albedo = vColor;
      if (uIsRock > 0.5) {
        vec2 rUv = vWorldPos.xz * 0.58 + vWorldPos.y * vec2(0.36, 0.51);
        vec4 stone = texture2D(uRock, rUv);
        float exposed = smoothstep(0.26, 0.78, N.y + (stone.a - 0.5) * 0.65);
        float moss = exposed * canopyDensity * (1.0 - smoothstep(630.0, 860.0, vWorldPos.y));
        vec3 granite = albedo * (0.10 + stone.rgb * stone.rgb * vec3(2.3, 3.3, 5.0));
        albedo = mix(granite, vec3(0.022, 0.037, 0.012) * (0.42 + stone.a), moss * 0.83);
        float frost = max(uWeatherSnowAccum, smoothstep(925.0, 1070.0, vWorldPos.y));
        albedo = mix(albedo, vec3(0.26, 0.31, 0.36), frost * exposed);
        albedo *= mix(0.28, 1.0, smoothstep(0.16, 0.55, vLocalY));
      } else {
        vec2 bUv = vec2(vUv.x * 2.2, vLocalY * 6.5);
        vec4 bTex;
        float mossAmt = 0.68;
        if (vBarkMode > 3.5) {
          bTex = texture2D(uBarkSakura, vec2(vUv.x * 2.2, vLocalY * 6.0));
          mossAmt = 0.28;
        } else if (vBarkMode > 2.5) {
          bTex = texture2D(uBarkBamboo, vec2(vUv.x * 1.5, vLocalY * 9.0));
          mossAmt = 0.12;
        } else if (vBarkMode > 1.5) {
          bTex = texture2D(uBarkPine, vec2(vUv.x * 2.0, vLocalY * 5.2));
          mossAmt = 0.36;
        } else if (vBarkMode > 0.5) {
          bTex = texture2D(uBarkBirch, vec2(vUv.x * 2.4, vLocalY * 6.0));
          mossAmt = 0.22;
        } else {
          bTex = texture2D(uBarkFluted, bUv);
          mossAmt = 0.70;
        }
        vec3 bLin = bTex.rgb * bTex.rgb;
        float barkAO = mix(0.48, 1.06, clamp((vLocalY + 0.10) * 1.6, 0.0, 1.0));
        albedo = albedo * (0.45 + 1.35 * bLin) * barkAO;
        float trunkMoss = (1.0 - smoothstep(0.00, 0.22, vLocalY)) * smoothstep(0.30, 0.68, bTex.a);
        albedo = mix(albedo, vec3(0.016, 0.044, 0.015), trunkMoss * mossAmt);
      }

      float komorebi = evalKomorebiDapple(vWorldPos, canopyDensity, sunDir, vCamDist);
      float ndl = max(0.0, (dot(N, sunDir) + 0.08) / 1.08);
      vec3 direct = uSunColor * (uSunIntensity * ndl * horizonShadow * komorebi * 0.90);
      float hemiT = N.y * 0.5 + 0.5;
      vec3 ambient = mix(uHemiGroundColor, uHemiSkyColor, hemiT) * (uHemiIntensity * (0.44 + 0.56 * skyViewAO) * 0.95);

      vec3 lit = albedo * (direct + ambient);
      lit += evalTerrenoFlashlight(vWorldPos, N, albedo);
      vec3 finalCol = applyTerrenoAtmosphereFast(lit, vWorldPos, cameraPosition);
      gl_FragColor = vec4(finalCol, 1.0);
      #include <logdepthbuf_fragment>
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `;

  return new THREE.ShaderMaterial({
    uniforms: {
      ...atmoUniforms,
      uBarkFluted: { value: barks.fluted },
      uRock: opts.rockUniform || { value: barks.fluted },
      uBarkBirch: { value: barks.birch },
      uBarkPine: { value: barks.pine },
      uBarkBamboo: { value: barks.bamboo },
      uBarkSakura: { value: barks.sakura },
      uHorizonMap: { value: geomorph.horizonTexture },
      uWorldMin: { value: new THREE.Vector2(TERRENO_WORLD.minX, TERRENO_WORLD.minZ) },
      uWorldSize: { value: new THREE.Vector2(TERRENO_WORLD.width, TERRENO_WORLD.depth) },
      uAtlasSize: { value: new THREE.Vector2(geomorph.ecoW || geomorph.horizonW || geomorph.W, geomorph.ecoH || geomorph.horizonH || geomorph.H) },
      uSwayAmp: { value: swayAmp },
      uIsRock: { value: isRock ? 1.0 : 0.0 },
    },
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.FrontSide,
  });
}

function isInsideSubPortal(x, z, pad = 6.0) {
  for (let i = 0; i < SUBTERRANEAN_PORTALS.length; i++) {
    const p = SUBTERRANEAN_PORTALS[i];
    const r = p.radius + pad;
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

function isInsideCompoundClearing(x, z, extraMargin = 0.0) {
  if (x > -12.5 - extraMargin && x < 26.5 + extraMargin && z > -16.5 - extraMargin && z < 20.5 + extraMargin) return true;
  if (x > -6.0 - extraMargin && x < 23.0 + extraMargin && z > -28.0 - extraMargin && z <= -15.5) return true;
  if (isInsideVillageClearing(x, z, extraMargin)) return true;
  return false;
}

function isInsideCompoundPaving(x, z) {
  if (x > -9.6 && x < 23.4 && z > -11.5 && z < 16.5) return true;
  if (x > -4.6 && x < 19.8 && z > -16.5 && z <= -11.0) return true;
  if (x > -4.6 && x < 5.6 && z > -12.8 && z <= -5.0) return true;
  if (isInsideVillagePaving(x, z)) return true;
  return false;
}

// Helper to add per-instance attributes to InstancedMesh geometries cleanly
function attachInstanceAttr(geo, name, itemSize, cap, fillVal = null) {
  const arr = new Float32Array(cap * itemSize);
  if (fillVal) {
    for (let i = 0; i < cap; i++) {
      for (let k = 0; k < itemSize; k++) arr[i * itemSize + k] = fillVal[k];
    }
  }
  const attr = new THREE.InstancedBufferAttribute(arr, itemSize);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, attr);
  return attr;
}

export function createTerrenoForest(geomorph, atmoUniforms, realEngine = null, rockUniform = null) {
  const group = new THREE.Group();
  group.name = 'TERRENO_v6_MegaBatchedEcologicalForest';

  let masterAtlas = getMasterBotanicalAtlas();
  const barks = {
    fluted: getBotanicalBarkTexture(),
    birch: getBirchBarkTexture(),
    pine: getPineBarkTexture(),
    bamboo: getBambooCulmTexture(),
    sakura: getSakuraBarkTexture(),
  };
  let fallbackTrailTex = null;
  const realUniforms = realEngine?.uniforms || (() => {
    const fb = createFallbackRealUniforms();
    fallbackTrailTex = fb.uRealTrailTex.value;
    return fb;
  })();

  // Build all 6 sculpted deep-rooted botanical archetypes + 0.1 mm exact 16-slice Trunk LUTs!
  const archetypes = buildForestArchetypes();

  // Unified Materials (1 Bark + 1 Tree Foliage + 1 Understory + 1 Ground + 1 Rock + 1 Plush Mid Canopy)
  const matUnifiedBark = createUnifiedSolidMaterial(geomorph, atmoUniforms, barks, { isRock: false, swayAmp: 0.004 });
  const matUnifiedRock = createUnifiedSolidMaterial(geomorph, atmoUniforms, barks, { isRock: true, swayAmp: 0.0, rockUniform });
  const matTreeFoliage = createUnifiedFoliageMaterial(geomorph, atmoUniforms, masterAtlas, realUniforms, {
    swayAmp: 0.016, flutterAmp: 0.012, sssStrength: 0.36, enableRealPhysics: true,
  });
  // Align understory (3×3 × 64m -> min edge dist 64m) & groundcover (3×3 × 32m -> min edge dist 32m) fade inside loaded rings!
  const matUnderstory = createUnifiedFoliageMaterial(geomorph, atmoUniforms, masterAtlas, realUniforms, {
    swayAmp: 0.052, flutterAmp: 0.026, fadeStart: 44.0, fadeEnd: 62.0, sssStrength: 0.44, useKomorebi: true, enableRealPhysics: true,
  });
  const matGroundCover = createUnifiedFoliageMaterial(geomorph, atmoUniforms, masterAtlas, realUniforms, {
    swayAmp: 0.088, flutterAmp: 0.034, fadeStart: 20.0, fadeEnd: 31.0, sssStrength: 0.44, useKomorebi: true, enableRealPhysics: true,
  });
  const matPlushMid = createUnifiedFoliageMaterial(geomorph, atmoUniforms, masterAtlas, realUniforms, {
    swayAmp: 0.0, flutterAmp: 0.0, isMidImpostor: true, sssStrength: 0.24, enableRealPhysics: false,
  });

  const ownedGeos = [];
  const ownedMeshes = [];
  const ownedMats = [matUnifiedBark, matUnifiedRock, matTreeFoliage, matUnderstory, matGroundCover, matPlushMid];

  function makeFoliageInstanced(geo, mat, cap, name, disposeSrc = true) {
    const g = geo.clone();
    if (disposeSrc) geo.dispose();
    const uvAttr = attachInstanceAttr(g, 'aUvRect', 4, cap, [0, 0, 0.25, 0.25]);
    const metaAttr = attachInstanceAttr(g, 'aTreeMeta', 4, cap, [1.0, 0.65, 0.62, 0.0]);
    const im = new THREE.InstancedMesh(g, mat, cap);
    im.count = 0;
    im.frustumCulled = false;
    im.name = name;
    const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < cap; i++) im.setColorAt(i, c);
    im.instanceColor.needsUpdate = true;
    group.add(im);
    ownedGeos.push(g);
    ownedMeshes.push(im);
    return { mesh: im, uvAttr, metaAttr, cap };
  }

  function makeSolidInstanced(geo, mat, cap, name, disposeSrc = true) {
    const g = geo.clone();
    if (disposeSrc) geo.dispose();
    const barkAttr = attachInstanceAttr(g, 'aBarkMode', 1, cap, [0.0]);
    const im = new THREE.InstancedMesh(g, mat, cap);
    im.count = 0;
    im.frustumCulled = false;
    im.name = name;
    const c = new THREE.Color(1, 1, 1);
    for (let i = 0; i < cap; i++) im.setColorAt(i, c);
    im.instanceColor.needsUpdate = true;
    group.add(im);
    ownedGeos.push(g);
    ownedMeshes.push(im);
    return { mesh: im, barkAttr, cap };
  }

  // 6 Mega-Batched Tree Archetypes with headroom for dense single-species stands (ZERO missing tree canopies!)
  const ARCH_CAPS = [900, 820, 640, 720, 360, 420];
  const ARCH_NAMES = ['ConiferSpire', 'BroadleafDome', 'MultiStem', 'SculpturalPine', 'PendulousCurtain', 'BambooGrove'];
  const archMeshes = archetypes.map((arch, i) => ({
    arch,
    trunk: makeSolidInstanced(arch.trunkGeo, matUnifiedBark, ARCH_CAPS[i], `ECO_v6_Trunk_${ARCH_NAMES[i]}`, true),
    leaf: makeFoliageInstanced(arch.foliageGeo, matTreeFoliage, ARCH_CAPS[i], `ECO_v6_Leaf_${ARCH_NAMES[i]}`, true),
  }));

  // 1 Combined Understory (Shrubs + Wood-Ferns), 1 Combined Ground (Grass + Kumazasa), 1 Boulder, 1 Log, 1 Plush Mid Canopy
  const CAP_UNDERSTORY = 640;
  const CAP_GROUND = 2200;
  const CAP_BOULDER = 260;
  const CAP_LOG = 80;
  const CAP_MID_CLOUD = 3000;

  const imUnderstory = makeFoliageInstanced(buildUnderstoryRosetteGeo(), matUnderstory, CAP_UNDERSTORY, 'ECO_v6_Understory_ShrubFern', true);
  const imGround = makeFoliageInstanced(buildGroundClumpUnitGeo(), matGroundCover, CAP_GROUND, 'ECO_v6_Ground_GrassSasa', true);
  const imBoulder = makeSolidInstanced(buildBoulderGeo(), matUnifiedRock, CAP_BOULDER, 'ECO_v6_Mossy_Boulders', true);
  const imLog = makeSolidInstanced(buildNurseLogGeo(), matUnifiedBark, CAP_LOG, 'ECO_v6_Nurse_Logs', true);
  const imMidCloud = makeFoliageInstanced(buildPlushCanopyCloudGeo(), matPlushMid, CAP_MID_CLOUD, 'ECO_v6_Plush_Mountain_Canopy', true);

  // Pre-sorted center-outward tile offsets across ALL 3 distance rings so nearest instances ALWAYS get priority!
  const NEAR_TILE_OFFSETS = [];
  for (let dtz = -NEAR_TILE_RADIUS; dtz <= NEAR_TILE_RADIUS; dtz++) {
    for (let dtx = -NEAR_TILE_RADIUS; dtx <= NEAR_TILE_RADIUS; dtx++) {
      const r2 = dtx * dtx + dtz * dtz;
      // Include full 5×5 (r2 <= 8, min diagonal border 128m) so near trees hand off cleanly into 125..185m mid clouds!
      if (r2 > NEAR_TILE_RADIUS * NEAR_TILE_RADIUS * 2) continue;
      NEAR_TILE_OFFSETS.push({ dtx, dtz, r2 });
    }
  }
  NEAR_TILE_OFFSETS.sort((a, b) => a.r2 - b.r2);

  const GROUND_TILE_OFFSETS = [];
  for (let dgz = -GROUND_TILE_RADIUS; dgz <= GROUND_TILE_RADIUS; dgz++) {
    for (let dgx = -GROUND_TILE_RADIUS; dgx <= GROUND_TILE_RADIUS; dgx++) {
      GROUND_TILE_OFFSETS.push({ dgx, dgz, r2: dgx * dgx + dgz * dgz });
    }
  }
  GROUND_TILE_OFFSETS.sort((a, b) => a.r2 - b.r2);

  const MID_TILE_OFFSETS = [];
  for (let dmz = -MID_TILE_RADIUS; dmz <= MID_TILE_RADIUS; dmz++) {
    for (let dmx = -MID_TILE_RADIUS; dmx <= MID_TILE_RADIUS; dmx++) {
      const r2 = dmx * dmx + dmz * dmz;
      // Include center tile (r2 === 0, corner up to 226m) so shader fadeIn (125..185m) handles inner handoff with zero pop-in hole!
      if (r2 > MID_TILE_RADIUS * MID_TILE_RADIUS + 4) continue;
      MID_TILE_OFFSETS.push({ dmx, dmz, r2 });
    }
  }
  MID_TILE_OFFSETS.sort((a, b) => a.r2 - b.r2);

  // Scratch Matrix4 & Normal builders (zero-alloc during tile generation)
  const dummyObj = new THREE.Object3D();
  const _tmpNrm = { x: 0, y: 1, z: 0, slope: 0 };

  // Expanded LRU Tile Caches prevent re-baking when backtracking or circling (~0ms warm hits!)
  const nearTileCache = new Map();   // key "tx,tz" -> pre-baked tile pack
  const groundTileCache = new Map(); // key "gx,gz" -> pre-baked ground pack
  const midTileCache = new Map();    // key "mx,mz" -> pre-baked plush cloud pack
  const MAX_NEAR_CACHE = 240;
  const MAX_GROUND_CACHE = 160;
  const MAX_MID_CACHE = 720;

  function putLru(map, key, val, maxCap) {
    if (map.size >= maxCap && !map.has(key)) {
      map.delete(map.keys().next().value);
    }
    map.set(key, val);
  }

  function markAttrRange(attr, count, stride) {
    if (!attr || count <= 0) return;
    if (typeof attr.clearUpdateRanges === 'function' && typeof attr.addUpdateRange === 'function') {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * stride);
    }
    attr.needsUpdate = true;
  }

  function computeTileWithHysteresis(pos, tileSize, curIdx) {
    const raw = Math.floor(pos / tileSize);
    if (curIdx === 999999 || raw === curIdx) return raw;
    const center = (curIdx + 0.5) * tileSize;
    // 6% deadband beyond tile edge prevents rapid boundary ping-pong while staying inside fade rings
    if (Math.abs(pos - center) < tileSize * 0.56) return curIdx;
    return raw;
  }

  let lastNearTx = 999999, lastNearTz = 999999;
  let lastColTx = 999999, lastColTz = 999999;
  let lastGroundTx = 999999, lastGroundTz = 999999;
  let lastMidTx = 999999, lastMidTz = 999999;
  let localColliders = [];

  const stats = {
    totalTreeSpecies: ALL_TREE_SPECIES_28.length,
    sugi: 0, hinoki: 0, abies: 0, buna: 0, maple: 0, birch: 0, pine: 0, willow: 0,
    extendedTreesTotal: 0,
    extendedSpecies: {},
    shrubs: 0, ferns: 0, grass: 0, sasa: 0, boulders: 0, logs: 0,
    midConifers: 0, midBroad: 0, midMaple: 0, midPine: 0, midPlushClouds: 0,
    totalTreesVisible: 0,
  };

  function getGroundY(wx, wz) {
    return typeof geomorph.getTerrainHeightAt === 'function'
      ? geomorph.getTerrainHeightAt(wx, wz)
      : geomorph.getHeightAt(wx, wz);
  }

  function getSoilEco(wx, wz) {
    if (typeof geomorph.getSoilEcoAt === 'function') return geomorph.getSoilEcoAt(wx, wz);
    return { soilDepth: 0.72, temp: 0.55, moisture: 0.58, stand: 0.35 };
  }

  // ============================================================================
  // LRU NEAR TILE GENERATOR (CACHES PRE-BAKED MATRICES + 0.1mm EXACT COLLIDERS!)
  // ============================================================================
  function getOrBuildNearTile(tx, tz) {
    const key = `${tx},${tz}`;
    let cached = nearTileCache.get(key);
    if (cached) {
      // Refresh LRU recency so active camera tiles are never FIFO-evicted!
      nearTileCache.delete(key);
      nearTileCache.set(key, cached);
      return cached;
    }

    const tileX0 = tx * NEAR_TILE_SIZE;
    const tileZ0 = tz * NEAR_TILE_SIZE;
    const empty = {
      arch: Array.from({ length: ARCHETYPE_COUNT }, () => ({ count: 0, mat: [], fCol: [], tCol: [], uv: [], meta: [], bark: [], spIds: [] })),
      under: { count: 0, mat: [], col: [], uv: [], meta: [], nShrub: 0, nFern: 0 },
      boulders: { count: 0, mat: [], col: [] },
      logs: { count: 0, mat: [], col: [] },
      colliders: [],
    };
    if (
      tileX0 + NEAR_TILE_SIZE < TERRENO_WORLD.minX || tileX0 > TERRENO_WORLD.maxX ||
      tileZ0 + NEAR_TILE_SIZE < TERRENO_WORLD.minZ || tileZ0 > TERRENO_WORLD.maxZ
    ) {
      putLru(nearTileCache, key, empty, MAX_NEAR_CACHE);
      return empty;
    }

    const rng = makeTileRng(tx, tz, 9061);
    const mayTrib = tileMayHitTributary(tileX0, tileZ0, NEAR_TILE_SIZE);

    // --- 1. Multi-Story Ecological Forest Trees (46 candidates / 64m×64m tile) ---
    for (let c = 0; c < 46; c++) {
      const wx = tileX0 + rng() * NEAR_TILE_SIZE;
      const wz = tileZ0 + rng() * NEAR_TILE_SIZE;
      if (wx < TERRENO_WORLD.minX + 16 || wx > TERRENO_WORLD.maxX - 16 || wz < TERRENO_WORLD.minZ + 16 || wz > TERRENO_WORLD.maxZ - 16) continue;
      if (isInsideCompoundClearing(wx, wz, 1.2) || isInsideSouthRect(wx, wz, 3.0) || isInsideSubPortal(wx, wz, 8.0)) continue;
      if (geomorph.isNaturallyBarrenOrSubmerged && geomorph.isNaturallyBarrenOrSubmerged(wx, wz)) continue;

      const rv = evalMainRiver(wz);
      const distMainRiv = Math.abs(wx - rv.x);
      if (distMainRiv < rv.halfWidth * 1.15 + 1.8) continue;
      const trib = mayTrib ? evalClosestTributary(wx, wz) : null;
      if (trib && trib.dist < trib.width * 0.52 + 1.2) continue;

      const eco = getSoilEco(wx, wz);
      // Fast strict ecological soil reject BEFORE normal query!
      if (eco.soilDepth < 0.22) continue;

      const y = getGroundY(wx, wz);
      const elevASL = TERRENO_WORLD.baseElevationASL + y;
      if (elevASL > 1320 || elevASL < -800) continue;

      const nrm = geomorph.getNormalAt(wx, wz, 2.2, _tmpNrm);
      if (nrm.slope > 0.64) continue;

      // Natural density thinning near alpine treeline & rocky ledges
      const treelineKeep = elevASL > 1120 ? Math.max(0.18, 1.0 - (elevASL - 1120) / 220.0) : 1.0;
      const soilKeep = Math.min(1.0, (eco.soilDepth - 0.20) * 2.4);
      if (rng() > treelineKeep * soilKeep * 0.92) continue;

      // Keep sightline window slightly airy directly in front of NARROW-50 terrace
      const inVista = wx > -9.0 && wx < 13.0 && wz >= 10.0 && wz < 46.0;
      if (inVista && rng() < 0.45) continue;

      const onRiverBank =
        (distMainRiv < rv.halfWidth * 1.5 + 9.5) ||
        (trib && trib.dist < trib.width * 0.55 + 7.5);
      const lfHit = geomorph.queryLandformAt ? geomorph.queryLandformAt(wx, wz, 14) : null;
      const spIdx = pickPhytosociologicalSpecies(wx, wz, elevASL, nrm.slope, onRiverBank, eco, lfHit?.landform?.kind || null, rng());
      if (spIdx < 0) continue;

      const spec = ALL_TREE_SPECIES_28[spIdx];
      const archObj = archetypes[spec.arch];
      const bucket = empty.arch[spec.arch];

      // 4-Story Vertical Stratification (Emergent Old-Growth Giants up to 58m down to 3m Saplings!)
      const stratumRoll = rng();
      let stratumMul;
      if (stratumRoll < 0.09) stratumMul = 1.25 + rng() * 0.35;      // 9% Emergent Giants!
      else if (stratumRoll < 0.56) stratumMul = 0.84 + rng() * 0.32; // 47% Mature Main Canopy
      else if (stratumRoll < 0.82) stratumMul = 0.52 + rng() * 0.28; // 26% Sub-Canopy
      else stratumMul = 0.28 + rng() * 0.22;                         // 18% Saplings / Understory

      const alpineShrink = elevASL > 980 ? Math.max(0.32, 1.0 - (elevASL - 980) / 360.0) : 1.0;
      let h = (spec.minH + rng() * (spec.maxH - spec.minH)) * stratumMul * alpineShrink;
      if (inVista) h *= 0.52;
      h = Math.max(2.8, Math.min(58.0, h));

      const rS = h * spec.radRatio * (0.86 + rng() * 0.28);
      const crownDens = spec.density[0] + rng() * (spec.density[1] - spec.density[0]);
      const yaw = onRiverBank && spec.arch === 4
        ? Math.atan2(rv.x - wx, (rng() - 0.5) * 6.0) + (rng() - 0.5) * 0.6
        : rng() * Math.PI * 2.0;
      // Subtle phototropic natural lean (downslope slight sweep + wind exposure)
      const leanX = (rng() - 0.5) * 0.055;
      const leanZ = (rng() - 0.5) * 0.055;

      // ZERO FLOATING ROOTS ON SLOPES: anchor tree below downhill slope footprint minimum!
      const baseFootprintR = Math.max(0.35, rS * 0.068);
      const downhillDrop = nrm.slope * (baseFootprintR * 2.6 + 0.50);
      const yAnchor = y - Math.max(0.28, downhillDrop + 0.14);

      dummyObj.position.set(wx, yAnchor, wz);
      dummyObj.rotation.set(leanX, yaw, leanZ);
      dummyObj.scale.set(rS, h, rS);
      dummyObj.updateMatrix();
      const me = dummyObj.matrix.elements;
      for (let m = 0; m < 16; m++) bucket.mat.push(me[m]);

      const localIdx = bucket.count;
      const vCol = rng();
      const fc = spec.colorFn(vCol);
      const tc = spec.trunkColorFn(vCol);
      bucket.fCol.push(fc[0], fc[1], fc[2]);
      bucket.tCol.push(tc[0], tc[1], tc[2]);
      bucket.uv.push(spec.uv[0], spec.uv[1], spec.uv[2] - spec.uv[0], spec.uv[3] - spec.uv[1]);
      bucket.meta.push(crownDens, spec.flex, archObj.crownCenterY, 0.0);
      bucket.bark.push(spec.barkMode);
      bucket.spIds.push(spIdx);
      bucket.count++;

      // EXACT 0.1 mm Trunk Collider with pre-measured 16-slice LUT & exact world lean slope!
      // Column 1 of dummyObj.matrix `(me[4], me[5], me[6])` is local +Y axis in world space!
      const invUpY = 1.0 / Math.max(0.001, me[5]);
      const leanDirX = me[4] * invUpY;
      const leanDirZ = me[6] * invUpY;
      const breastHeightR = Math.max(0.14, archObj.trunkLut[2] * rS);
      empty.colliders.push({
        x: wx,
        z: wz,
        baseY: yAnchor,
        height: h,
        radScale: rS,
        r: breastHeightR,
        leanDirX,
        leanDirZ,
        trunkLut: archObj.trunkLut,
        kind: 'tree',
        archId: spec.arch,
        localIdx,
      });
    }

    // --- 2. Understory Shrubs & Wood-Ferns (ZERO SOLID COLLISION — pure REAL ENGINE physics!) ---
    for (let u = 0; u < 62; u++) {
      const wx = tileX0 + rng() * NEAR_TILE_SIZE;
      const wz = tileZ0 + rng() * NEAR_TILE_SIZE;
      if (isInsideCompoundPaving(wx, wz) || isInsideSouthRect(wx, wz, 2.0) || isInsideSubPortal(wx, wz, 6.0)) continue;
      if (geomorph.isNaturallyBarrenOrSubmerged && geomorph.isNaturallyBarrenOrSubmerged(wx, wz)) continue;
      const eco = getSoilEco(wx, wz);
      if (eco.soilDepth < 0.24) continue;
      const rv = evalMainRiver(wz);
      const distMainRiv = Math.abs(wx - rv.x);
      const y = getGroundY(wx, wz);
      const elevASL = TERRENO_WORLD.baseElevationASL + y;
      if (elevASL > 1180 || elevASL < -800) continue;
      // Only check river water elevation when actually near Kurosugi River (fixes global lowland wipeout!)
      if (distMainRiv < rv.halfWidth * 1.14 || (distMainRiv < rv.halfWidth + 10.0 && y < rv.waterY + 0.30)) continue;
      const trib = mayTrib ? evalClosestTributary(wx, wz) : null;
      if (trib && trib.dist < trib.width * 0.50 + 1.5) continue;
      const nrm = geomorph.getNormalAt(wx, wz, 1.5, _tmpNrm);
      if (nrm.slope > 0.62) continue;

      const isShrub = u < 24;
      const sc = isShrub ? (0.80 + rng() * 1.12) : (0.68 + rng() * 0.96);
      const scY = sc * (0.78 + rng() * 0.44);
      const rotY = rng() * Math.PI * 2;
      dummyObj.position.set(wx, y - 0.08, wz);
      // Apply yaw around vertical FIRST, then world X/Z slope tilt ('XZY') so plants tilt with slope normal!
      dummyObj.rotation.set(nrm.z * 0.24, rotY, -nrm.x * 0.24, 'XZY');
      dummyObj.scale.set(sc, scY, sc);
      dummyObj.updateMatrix();
      dummyObj.rotation.order = 'XYZ';
      const me = dummyObj.matrix.elements;
      for (let m = 0; m < 16; m++) empty.under.mat.push(me[m]);

      const v = rng();
      if (isShrub) {
        empty.under.col.push(0.15 + v * 0.09, 0.19 + v * 0.09, 0.12 + v * 0.06);
        empty.under.uv.push(UV_SHRUB[0], UV_SHRUB[1], UV_SHRUB[2] - UV_SHRUB[0], UV_SHRUB[3] - UV_SHRUB[1]);
        empty.under.meta.push(1.0, 1.15, 0.45, 0.0);
        empty.under.nShrub++;
      } else {
        empty.under.col.push(0.13 + v * 0.09, 0.17 + v * 0.09, 0.11 + v * 0.06);
        empty.under.uv.push(UV_FERN[0], UV_FERN[1], UV_FERN[2] - UV_FERN[0], UV_FERN[3] - UV_FERN[1]);
        empty.under.meta.push(1.0, 1.35, 0.25, 0.0);
        empty.under.nFern++;
      }
      empty.under.count++;
      // NO solid collider emitted for shrubs or ferns! REAL ENGINE bends them cleanly around legs & cars!
    }

    // --- 3. Deeply Embedded Mossy Granite Boulders ---
    for (let b = 0; b < 24; b++) {
      const wx = tileX0 + rng() * NEAR_TILE_SIZE;
      const wz = tileZ0 + rng() * NEAR_TILE_SIZE;
      if (isInsideCompoundClearing(wx, wz, 1.8) || isInsideSouthRect(wx, wz, 3.0) || isInsideSubPortal(wx, wz, 7.0)) continue;
      const y = getGroundY(wx, wz);
      if (geomorph.getNaturalWaterYAt && geomorph.getNaturalWaterYAt(wx, wz) > y - 0.1) continue;

      const rv = evalMainRiver(wz);
      const distRiv = Math.abs(wx - rv.x);
      // Reject boulders inside active Kurosugi River & tributary channels (prevents blocking river fords!)
      if (distRiv < rv.halfWidth * 0.95) continue;
      const trib = mayTrib ? evalClosestTributary(wx, wz) : null;
      if (trib && trib.dist < trib.halfWidth * 0.95) continue;

      const nrm = geomorph.getNormalAt(wx, wz, 2.2, _tmpNrm);
      if (nrm.slope > 0.56) continue;
      const nearWater = distRiv >= rv.halfWidth * 0.95 && distRiv < rv.halfWidth * 1.55 + 14.0;
      if (!nearWater && nrm.slope < 0.28 && rng() > 0.28) continue;

      const rScale = nearWater ? (1.0 + rng() * 1.8) : (0.68 + rng() * 1.35);
      const scaleY = rScale * (0.60 + rng() * 0.38);
      const scaleZ = rScale * (0.82 + rng() * 0.34);
      const rotY = rng() * Math.PI * 2;
      const bv = 0.088 + rng() * 0.045;

      // Embed proportionally to boulder vertical height (buildBoulderGeo apex ≈ +0.59*scaleY) so rocks visibly protrude!
      const embed = scaleY * 0.24;
      dummyObj.position.set(wx, y - embed, wz);
      dummyObj.rotation.set((rng() - 0.5) * 0.22, rotY, (rng() - 0.5) * 0.22);
      dummyObj.scale.set(rScale, scaleY, scaleZ);
      dummyObj.updateMatrix();
      const me = dummyObj.matrix.elements;
      for (let m = 0; m < 16; m++) empty.boulders.mat.push(me[m]);
      empty.boulders.col.push(bv, bv * 1.03, bv * 1.06);
      const localIdx = empty.boulders.count;
      empty.boulders.count++;

      const protrudeH = 0.59 * scaleY - embed;
      if (protrudeH > 0.16) {
        const rx = 1.10 * rScale * 0.88;
        const rz = 0.92 * scaleZ * 0.88;
        empty.colliders.push({
          x: wx, z: wz, r: Math.max(rx, rz), rx, rz, yaw: rotY, kind: 'boulder', height: protrudeH, localIdx,
        });
      }
    }

    // --- 4. Fallen Mossy Nurse Logs ---
    for (let l = 0; l < 4; l++) {
      const wx = tileX0 + rng() * NEAR_TILE_SIZE;
      const wz = tileZ0 + rng() * NEAR_TILE_SIZE;
      if (isInsideCompoundClearing(wx, wz, 3.0) || isInsideSouthRect(wx, wz, 4.0) || isInsideSubPortal(wx, wz, 8.0)) continue;
      if (geomorph.isNaturallyBarrenOrSubmerged && geomorph.isNaturallyBarrenOrSubmerged(wx, wz)) continue;
      const eco = getSoilEco(wx, wz);
      if (eco.soilDepth < 0.32) continue;
      const rv = evalMainRiver(wz);
      if (Math.abs(wx - rv.x) < rv.halfWidth * 1.4 + 6.0) continue;
      const trib = mayTrib ? evalClosestTributary(wx, wz) : null;
      if (trib && trib.dist < trib.width * 0.55 + 4.0) continue;
      const y = getGroundY(wx, wz);
      if (TERRENO_WORLD.baseElevationASL + y > 1060) continue;
      const nrm = geomorph.getNormalAt(wx, wz, 2.0, _tmpNrm);
      if (nrm.slope > 0.32) continue;

      const sc = 0.72 + rng() * 0.78;
      const logYaw = rng() * Math.PI * 2;
      const lv = 0.056 + rng() * 0.028;
      dummyObj.position.set(wx, y - 0.05, wz);
      dummyObj.rotation.set(0, logYaw, (rng() - 0.5) * 0.10);
      dummyObj.scale.set(sc, sc, sc);
      dummyObj.updateMatrix();
      const me = dummyObj.matrix.elements;
      for (let m = 0; m < 16; m++) empty.logs.mat.push(me[m]);
      empty.logs.col.push(lv, lv * 0.72, lv * 0.48);
      const localIdx = empty.logs.count;
      empty.logs.count++;

      const halfLen = 2.04 * sc;
      const cosY = Math.cos(logYaw), sinY = Math.sin(logYaw);
      empty.colliders.push({
        x: wx, z: wz,
        ax: wx - cosY * halfLen, az: wz + sinY * halfLen,
        bx: wx + cosY * halfLen, bz: wz - sinY * halfLen,
        r: sc * 0.27, kind: 'log', height: sc * 0.42, localIdx,
      });
    }

    // Freeze compact Float32Arrays for ultra-fast bulk `.set()` upload!
    for (let a = 0; a < ARCHETYPE_COUNT; a++) {
      const b = empty.arch[a];
      b.mat = new Float32Array(b.mat);
      b.fCol = new Float32Array(b.fCol);
      b.tCol = new Float32Array(b.tCol);
      b.uv = new Float32Array(b.uv);
      b.meta = new Float32Array(b.meta);
      b.bark = new Float32Array(b.bark);
    }
    empty.under.mat = new Float32Array(empty.under.mat);
    empty.under.col = new Float32Array(empty.under.col);
    empty.under.uv = new Float32Array(empty.under.uv);
    empty.under.meta = new Float32Array(empty.under.meta);
    empty.boulders.mat = new Float32Array(empty.boulders.mat);
    empty.boulders.col = new Float32Array(empty.boulders.col);
    empty.logs.mat = new Float32Array(empty.logs.mat);
    empty.logs.col = new Float32Array(empty.logs.col);

    putLru(nearTileCache, key, empty, MAX_NEAR_CACHE);
    return empty;
  }

  // ============================================================================
  // LRU GROUND COVER TILE GENERATOR (GRASS & KUMAZASA — 0 SOLID COLLISION!)
  // ============================================================================
  function getOrBuildGroundTile(gx, gz) {
    const key = `${gx},${gz}`;
    let cached = groundTileCache.get(key);
    if (cached) {
      groundTileCache.delete(key);
      groundTileCache.set(key, cached);
      return cached;
    }

    const tileX0 = gx * GROUND_TILE_SIZE;
    const tileZ0 = gz * GROUND_TILE_SIZE;
    const pack = { count: 0, nGrass: 0, nSasa: 0, mat: [], col: [], uv: [], meta: [] };
    if (
      tileX0 + GROUND_TILE_SIZE < TERRENO_WORLD.minX || tileX0 > TERRENO_WORLD.maxX ||
      tileZ0 + GROUND_TILE_SIZE < TERRENO_WORLD.minZ || tileZ0 > TERRENO_WORLD.maxZ
    ) {
      putLru(groundTileCache, key, pack, MAX_GROUND_CACHE);
      return pack;
    }

    const rng = makeTileRng(gx, gz, 55109);
    const mayTrib = tileMayHitTributary(tileX0, tileZ0, GROUND_TILE_SIZE);
    for (let i = 0; i < 220; i++) {
      const wx = tileX0 + rng() * GROUND_TILE_SIZE;
      const wz = tileZ0 + rng() * GROUND_TILE_SIZE;
      if (isInsideCompoundPaving(wx, wz) || isInsideSouthRect(wx, wz, 1.5) || isInsideSubPortal(wx, wz, 5.0)) continue;
      if (geomorph.isNaturallyBarrenOrSubmerged && geomorph.isNaturallyBarrenOrSubmerged(wx, wz)) continue;
      const eco = getSoilEco(wx, wz);
      if (eco.soilDepth < 0.22) continue;

      const rv = evalMainRiver(wz);
      const distMainRiv = Math.abs(wx - rv.x);
      const y = getGroundY(wx, wz);
      const elevASL = TERRENO_WORLD.baseElevationASL + y;
      if (elevASL > 1240 || elevASL < -800) continue;
      // Only gate water elevation inside the river corridor (fixes global lowland grass wipeout!)
      if (distMainRiv < rv.halfWidth * 1.12 || (distMainRiv < rv.halfWidth + 8.0 && y < rv.waterY + 0.16)) continue;
      const trib = mayTrib ? evalClosestTributary(wx, wz) : null;
      if (trib && trib.dist < trib.width * 0.48 + 1.0) continue;
      const nrm = geomorph.getNormalAt(wx, wz, 1.2, _tmpNrm);
      if (nrm.slope > 0.60) continue;

      const isSasa = i >= 165 && elevASL < 1020;
      const inYard = isInsideCompoundClearing(wx, wz, 1.5);
      if (isSasa && inYard) continue;

      const scXZ = isSasa ? (0.80 + rng() * 0.85) : (inYard ? (0.45 + rng() * 0.40) : (0.64 + rng() * 0.78));
      const scY = isSasa ? scXZ * (0.85 + rng() * 0.45) : (inYard ? (0.34 + rng() * 0.32) : (0.36 + rng() * 0.62));
      dummyObj.position.set(wx, y - 0.05, wz);
      dummyObj.rotation.set(nrm.z * 0.34, rng() * Math.PI * 2.0, -nrm.x * 0.34, 'XZY');
      dummyObj.scale.set(scXZ, scY, scXZ);
      dummyObj.updateMatrix();
      dummyObj.rotation.order = 'XYZ';
      const me = dummyObj.matrix.elements;
      for (let m = 0; m < 16; m++) pack.mat.push(me[m]);

      const v = rng();
      if (isSasa) {
        pack.col.push(0.15 + v * 0.10, 0.19 + v * 0.10, 0.12 + v * 0.06);
        pack.uv.push(UV_SASA[0], UV_SASA[1], UV_SASA[2] - UV_SASA[0], UV_SASA[3] - UV_SASA[1]);
        pack.meta.push(1.0, 1.25, 0.35, 0.0);
        pack.nSasa++;
      } else {
        const straw = Math.max(0, Math.min(1, (elevASL - 760) / 410 + (v - 0.5) * 0.8));
        pack.col.push(0.17 + v * 0.09 + 0.19 * straw, 0.19 + v * 0.10, 0.12 + v * 0.04);
        pack.uv.push(UV_GRASS[0], UV_GRASS[1], UV_GRASS[2] - UV_GRASS[0], UV_GRASS[3] - UV_GRASS[1]);
        pack.meta.push(1.0, 1.55, 0.25, 0.0);
        pack.nGrass++;
      }
      pack.count++;
    }

    pack.mat = new Float32Array(pack.mat);
    pack.col = new Float32Array(pack.col);
    pack.uv = new Float32Array(pack.uv);
    pack.meta = new Float32Array(pack.meta);

    putLru(groundTileCache, key, pack, MAX_GROUND_CACHE);
    return pack;
  }

  // ============================================================================
  // LRU PLUSH MULTI-CROWN DISTANT MOUNTAIN CANOPY TILE GENERATOR ("モフモフ"!)
  // ============================================================================
  function getOrBuildMidTile(mx, mz) {
    const key = `${mx},${mz}`;
    let cached = midTileCache.get(key);
    if (cached) {
      midTileCache.delete(key);
      midTileCache.set(key, cached);
      return cached;
    }

    const tileX0 = mx * MID_TILE_SIZE;
    const tileZ0 = mz * MID_TILE_SIZE;
    const pack = { count: 0, mat: [], col: [], uv: [], meta: [] };
    if (
      tileX0 + MID_TILE_SIZE < TERRENO_WORLD.minX || tileX0 > TERRENO_WORLD.maxX ||
      tileZ0 + MID_TILE_SIZE < TERRENO_WORLD.minZ || tileZ0 > TERRENO_WORLD.maxZ
    ) {
      putLru(midTileCache, key, pack, MAX_MID_CACHE);
      return pack;
    }

    const rng = makeTileRng(mx, mz, 4461);
    for (let k = 0; k < 14; k++) {
      const wx = tileX0 + rng() * MID_TILE_SIZE;
      const wz = tileZ0 + rng() * MID_TILE_SIZE;
      if (wx < TERRENO_WORLD.minX + 16 || wx > TERRENO_WORLD.maxX - 16 || wz < TERRENO_WORLD.minZ + 16 || wz > TERRENO_WORLD.maxZ - 16) continue;
      if (isInsideCompoundClearing(wx, wz, 4.0) || isInsideSouthRect(wx, wz, 6.0) || isInsideSubPortal(wx, wz, 16.0)) continue;
      if (geomorph.isNaturallyBarrenOrSubmerged && geomorph.isNaturallyBarrenOrSubmerged(wx, wz)) continue;

      const eco = getSoilEco(wx, wz);
      if (eco.soilDepth < 0.23) continue;

      const rv = evalMainRiver(wz);
      if (Math.abs(wx - rv.x) < rv.halfWidth * 1.45 + 6.0) continue;

      const y = getGroundY(wx, wz);
      const elevASL = TERRENO_WORLD.baseElevationASL + y;
      if (elevASL > 1300 || elevASL < -800) continue;

      const nrm = geomorph.getNormalAt(wx, wz, 5.0, _tmpNrm);
      if (nrm.slope > 0.62) continue;

      const spIdx = pickPhytosociologicalSpecies(wx, wz, elevASL, nrm.slope, false, eco, null, rng());
      if (spIdx < 0) continue;
      const spec = ALL_TREE_SPECIES_28[spIdx];

      const alpineShrink = elevASL > 1020 ? Math.max(0.42, 1.0 - (elevASL - 1020) / 320.0) : 1.0;
      const h = (24.0 + rng() * 20.0) * alpineShrink;
      const wS = (38.0 + rng() * 30.0) * alpineShrink;
      const yBase = y - Math.max(3.5, nrm.slope * wS * 0.42);

      dummyObj.position.set(wx, yBase, wz);
      dummyObj.rotation.set(0, rng() * Math.PI * 2, 0);
      dummyObj.scale.set(wS, h, wS);
      dummyObj.updateMatrix();
      const me = dummyObj.matrix.elements;
      for (let m = 0; m < 16; m++) pack.mat.push(me[m]);

      const fc = spec.colorFn(rng());
      pack.col.push(fc[0], fc[1], fc[2]);
      pack.uv.push(spec.uv[0], spec.uv[1], spec.uv[2] - spec.uv[0], spec.uv[3] - spec.uv[1]);
      pack.meta.push(1.0, 0.0, 0.60, 0.0);
      pack.count++;
    }

    pack.mat = new Float32Array(pack.mat);
    pack.col = new Float32Array(pack.col);
    pack.uv = new Float32Array(pack.uv);
    pack.meta = new Float32Array(pack.meta);

    putLru(midTileCache, key, pack, MAX_MID_CACHE);
    return pack;
  }

  // ============================================================================
  // ULTRA-FAST BULK TYPED-ARRAY STREAMING REBUILDERS + PARTIAL UPDATE RANGES!
  // ============================================================================
  function rebuildNearForest(centerTx, centerTz) {
    const aCounts = new Uint32Array(ARCHETYPE_COUNT);
    const tileArchTakes = new Uint32Array(ARCHETYPE_COUNT);
    let nUnder = 0, nShrub = 0, nFern = 0, nBould = 0, nLog = 0;
    const newColliders = [];
    const spCounts = new Uint32Array(ALL_TREE_SPECIES_28.length);

    // Stream center-outward so nearest tiles ALWAYS populate first and colliders stay 1:1 with rendered instances!
    for (let oi = 0; oi < NEAR_TILE_OFFSETS.length; oi++) {
      const { dtx, dtz } = NEAR_TILE_OFFSETS[oi];
      const tx = centerTx + dtx, tz = centerTz + dtz;
      const tile = getOrBuildNearTile(tx, tz);
      const isDetail = Math.abs(dtx) <= DETAIL_TILE_RADIUS && Math.abs(dtz) <= DETAIL_TILE_RADIUS;

      // 1. Bulk-copy cached tree instances per archetype!
      for (let a = 0; a < ARCHETYPE_COUNT; a++) {
        const src = tile.arch[a];
        if (src.count === 0) { tileArchTakes[a] = 0; continue; }
        const dst = archMeshes[a];
        const cur = aCounts[a];
        const take = Math.min(src.count, dst.trunk.cap - cur);
        tileArchTakes[a] = take;
        if (take <= 0) continue;

        dst.trunk.mesh.instanceMatrix.array.set(take === src.count ? src.mat : src.mat.subarray(0, take * 16), cur * 16);
        dst.leaf.mesh.instanceMatrix.array.set(take === src.count ? src.mat : src.mat.subarray(0, take * 16), cur * 16);
        dst.trunk.mesh.instanceColor.array.set(take === src.count ? src.tCol : src.tCol.subarray(0, take * 3), cur * 3);
        dst.leaf.mesh.instanceColor.array.set(take === src.count ? src.fCol : src.fCol.subarray(0, take * 3), cur * 3);
        dst.leaf.uvAttr.array.set(take === src.count ? src.uv : src.uv.subarray(0, take * 4), cur * 4);
        dst.leaf.metaAttr.array.set(take === src.count ? src.meta : src.meta.subarray(0, take * 4), cur * 4);
        dst.trunk.barkAttr.array.set(take === src.count ? src.bark : src.bark.subarray(0, take), cur);
        for (let k = 0; k < take; k++) spCounts[src.spIds[k]]++;
        aCounts[a] = cur + take;
      }

      if (!isDetail) continue;

      // 2. Bulk-copy understory shrubs & ferns (detail radius only!)
      if (tile.under.count > 0) {
        const take = Math.min(tile.under.count, CAP_UNDERSTORY - nUnder);
        if (take > 0) {
          imUnderstory.mesh.instanceMatrix.array.set(take === tile.under.count ? tile.under.mat : tile.under.mat.subarray(0, take * 16), nUnder * 16);
          imUnderstory.mesh.instanceColor.array.set(take === tile.under.count ? tile.under.col : tile.under.col.subarray(0, take * 3), nUnder * 3);
          imUnderstory.uvAttr.array.set(take === tile.under.count ? tile.under.uv : tile.under.uv.subarray(0, take * 4), nUnder * 4);
          imUnderstory.metaAttr.array.set(take === tile.under.count ? tile.under.meta : tile.under.meta.subarray(0, take * 4), nUnder * 4);
          nUnder += take;
          // Shrubs are emitted first (u < 24) and ferns second -> exact truncated count!
          const takeShrub = Math.min(take, tile.under.nShrub);
          nShrub += takeShrub;
          nFern += take - takeShrub;
        }
      }
      // 3. Bulk-copy boulders & nurse logs
      let bouldTake = 0;
      if (tile.boulders.count > 0) {
        bouldTake = Math.min(tile.boulders.count, CAP_BOULDER - nBould);
        if (bouldTake > 0) {
          imBoulder.mesh.instanceMatrix.array.set(bouldTake === tile.boulders.count ? tile.boulders.mat : tile.boulders.mat.subarray(0, bouldTake * 16), nBould * 16);
          imBoulder.mesh.instanceColor.array.set(bouldTake === tile.boulders.count ? tile.boulders.col : tile.boulders.col.subarray(0, bouldTake * 3), nBould * 3);
          nBould += bouldTake;
        }
      }
      let logTake = 0;
      if (tile.logs.count > 0) {
        logTake = Math.min(tile.logs.count, CAP_LOG - nLog);
        if (logTake > 0) {
          imLog.mesh.instanceMatrix.array.set(logTake === tile.logs.count ? tile.logs.mat : tile.logs.mat.subarray(0, logTake * 16), nLog * 16);
          imLog.mesh.instanceColor.array.set(logTake === tile.logs.count ? tile.logs.col : tile.logs.col.subarray(0, logTake * 3), nLog * 3);
          nLog += logTake;
        }
      }
      // 4. Append exact 0.1mm colliders ONLY for rendered instances (ZERO phantom invisible walls!)
      for (let k = 0; k < tile.colliders.length; k++) {
        const col = tile.colliders[k];
        if (col.kind === 'tree') {
          if (col.localIdx >= tileArchTakes[col.archId]) continue;
        } else if (col.kind === 'boulder') {
          if (col.localIdx >= bouldTake) continue;
        } else if (col.kind === 'log') {
          if (col.localIdx >= logTake) continue;
        }
        newColliders.push(col);
      }
    }

    // Commit GPU uploads using tight active-instance ranges (cuts bufferSubData by 60–80%!)
    let totalVisible = 0;
    for (let a = 0; a < ARCHETYPE_COUNT; a++) {
      const dst = archMeshes[a];
      const cnt = aCounts[a];
      totalVisible += cnt;
      dst.trunk.mesh.count = cnt;
      dst.leaf.mesh.count = cnt;
      dst.trunk.mesh.visible = cnt > 0;
      dst.leaf.mesh.visible = cnt > 0;
      if (cnt > 0) {
        markAttrRange(dst.trunk.mesh.instanceMatrix, cnt, 16);
        markAttrRange(dst.trunk.mesh.instanceColor, cnt, 3);
        markAttrRange(dst.trunk.barkAttr, cnt, 1);
        markAttrRange(dst.leaf.mesh.instanceMatrix, cnt, 16);
        markAttrRange(dst.leaf.mesh.instanceColor, cnt, 3);
        markAttrRange(dst.leaf.uvAttr, cnt, 4);
        markAttrRange(dst.leaf.metaAttr, cnt, 4);
      }
    }
    imUnderstory.mesh.count = nUnder; imUnderstory.mesh.visible = nUnder > 0;
    if (nUnder > 0) {
      markAttrRange(imUnderstory.mesh.instanceMatrix, nUnder, 16);
      markAttrRange(imUnderstory.mesh.instanceColor, nUnder, 3);
      markAttrRange(imUnderstory.uvAttr, nUnder, 4);
      markAttrRange(imUnderstory.metaAttr, nUnder, 4);
    }
    imBoulder.mesh.count = nBould; imBoulder.mesh.visible = nBould > 0;
    if (nBould > 0) {
      markAttrRange(imBoulder.mesh.instanceMatrix, nBould, 16);
      markAttrRange(imBoulder.mesh.instanceColor, nBould, 3);
    }
    imLog.mesh.count = nLog; imLog.mesh.visible = nLog > 0;
    if (nLog > 0) {
      markAttrRange(imLog.mesh.instanceMatrix, nLog, 16);
      markAttrRange(imLog.mesh.instanceColor, nLog, 3);
    }

    localColliders = newColliders;
    lastColTx = centerTx;
    lastColTz = centerTz;

    // Update telemetry stats (abies = species #15 Momi Fir, NOT #1 Hinoki Cypress!)
    stats.totalTreesVisible = totalVisible;
    stats.sugi = spCounts[0];
    stats.hinoki = spCounts[1];
    stats.abies = spCounts[15];
    stats.buna = spCounts[2];
    stats.maple = spCounts[3];
    stats.birch = spCounts[4];
    stats.pine = spCounts[5];
    stats.willow = spCounts[6];
    let extTot = 0;
    const extObj = {};
    for (let s = 7; s < ALL_TREE_SPECIES_28.length; s++) {
      extTot += spCounts[s];
      extObj[ALL_TREE_SPECIES_28[s].id] = spCounts[s];
    }
    stats.extendedTreesTotal = extTot;
    stats.extendedSpecies = extObj;
    stats.shrubs = nShrub;
    stats.ferns = nFern;
    stats.boulders = nBould;
    stats.logs = nLog;
  }

  function rebuildGroundCover(centerGx, centerGz) {
    let nTot = 0, nGrass = 0, nSasa = 0;
    // Stream center-outward so closest tiles ALWAYS populate first!
    for (let oi = 0; oi < GROUND_TILE_OFFSETS.length; oi++) {
      const { dgx, dgz } = GROUND_TILE_OFFSETS[oi];
      const pack = getOrBuildGroundTile(centerGx + dgx, centerGz + dgz);
      if (pack.count === 0) continue;
      const take = Math.min(pack.count, CAP_GROUND - nTot);
      if (take <= 0) break;
      imGround.mesh.instanceMatrix.array.set(take === pack.count ? pack.mat : pack.mat.subarray(0, take * 16), nTot * 16);
      imGround.mesh.instanceColor.array.set(take === pack.count ? pack.col : pack.col.subarray(0, take * 3), nTot * 3);
      imGround.uvAttr.array.set(take === pack.count ? pack.uv : pack.uv.subarray(0, take * 4), nTot * 4);
      imGround.metaAttr.array.set(take === pack.count ? pack.meta : pack.meta.subarray(0, take * 4), nTot * 4);
      nTot += take;
      // Grass is emitted first (i < 165) and sasa second -> exact truncated count!
      const takeGrass = Math.min(take, pack.nGrass);
      nGrass += takeGrass;
      nSasa += take - takeGrass;
    }
    imGround.mesh.count = nTot;
    imGround.mesh.visible = nTot > 0;
    if (nTot > 0) {
      markAttrRange(imGround.mesh.instanceMatrix, nTot, 16);
      markAttrRange(imGround.mesh.instanceColor, nTot, 3);
      markAttrRange(imGround.uvAttr, nTot, 4);
      markAttrRange(imGround.metaAttr, nTot, 4);
    }
    stats.grass = nGrass;
    stats.sasa = nSasa;
  }

  function rebuildMidImpostors(centerMx, centerMz) {
    let nCloud = 0;
    // Stream center-outward so nearest mountain slopes ALWAYS populate first!
    for (let oi = 0; oi < MID_TILE_OFFSETS.length; oi++) {
      const { dmx, dmz } = MID_TILE_OFFSETS[oi];
      const pack = getOrBuildMidTile(centerMx + dmx, centerMz + dmz);
      if (pack.count === 0) continue;
      const take = Math.min(pack.count, CAP_MID_CLOUD - nCloud);
      if (take <= 0) break;
      imMidCloud.mesh.instanceMatrix.array.set(take === pack.count ? pack.mat : pack.mat.subarray(0, take * 16), nCloud * 16);
      imMidCloud.mesh.instanceColor.array.set(take === pack.count ? pack.col : pack.col.subarray(0, take * 3), nCloud * 3);
      imMidCloud.uvAttr.array.set(take === pack.count ? pack.uv : pack.uv.subarray(0, take * 4), nCloud * 4);
      imMidCloud.metaAttr.array.set(take === pack.count ? pack.meta : pack.meta.subarray(0, take * 4), nCloud * 4);
      nCloud += take;
    }
    imMidCloud.mesh.count = nCloud;
    imMidCloud.mesh.visible = nCloud > 0;
    if (nCloud > 0) {
      markAttrRange(imMidCloud.mesh.instanceMatrix, nCloud, 16);
      markAttrRange(imMidCloud.mesh.instanceColor, nCloud, 3);
      markAttrRange(imMidCloud.uvAttr, nCloud, 4);
      markAttrRange(imMidCloud.metaAttr, nCloud, 4);
    }
    stats.midConifers = nCloud;
    stats.midPlushClouds = nCloud;
  }

  function bakeMissingForLayer(centerX, centerZ, offsets, cache, buildFn, maxNew, deadline, dxKey, dzKey, builtState) {
    let builtHere = 0;
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      const tx = centerX + off[dxKey];
      const tz = centerZ + off[dzKey];
      const key = `${tx},${tz}`;
      if (!cache.has(key)) {
        if ((builtState.total > 0 || builtHere > 0) && performance.now() >= deadline) return false;
        buildFn(tx, tz);
        builtHere++;
        builtState.total++;
        if (builtHere >= maxNew) {
          for (let j = i + 1; j < offsets.length; j++) {
            const o2 = offsets[j];
            if (!cache.has(`${centerX + o2[dxKey]},${centerZ + o2[dzKey]}`)) return false;
          }
          return true;
        }
      }
    }
    return true;
  }

  function prefetchOneAheadTile(centerX, centerZ, stepX, stepZ, offsets, cache, buildFn, dxKey, dzKey) {
    if (stepX === 0 && stepZ === 0) return false;
    const nextX = centerX + stepX;
    const nextZ = centerZ + stepZ;
    for (let i = 0; i < offsets.length; i++) {
      const off = offsets[i];
      const tx = nextX + off[dxKey];
      const tz = nextZ + off[dzKey];
      const key = `${tx},${tz}`;
      if (!cache.has(key)) {
        buildFn(tx, tz);
        return true;
      }
    }
    return false;
  }

  // ============================================================================
  // OFF-THREAD FOREST MID-CANOPY WEB WORKER (ZERO-COPY TRANSFERABLE FLOAT32!)
  // ============================================================================
  let midWorker = null;
  let midWorkerReady = false;
  const midWorkerPendingKeys = new Set();

  function initMidWorkerIfNeeded() {
    if (midWorker || isDevLiteActive() || typeof Worker === 'undefined' || !geomorph.heights) return;
    try {
      const srcW = geomorph.W || 2048;
      const srcH = geomorph.H || 2048;
      const dstW = Math.min(512, srcW);
      const dstH = Math.min(512, srcH);
      const dsHeights = new Float32Array(dstW * dstH);
      const dsSlope = new Float32Array(dstW * dstH);
      const dsBasin = new Float32Array(dstW * dstH);
      const stepX = (srcW - 1) / Math.max(1, dstW - 1);
      const stepZ = (srcH - 1) / Math.max(1, dstH - 1);
      for (let z = 0; z < dstH; z++) {
        const sz = Math.min(srcH - 1, Math.round(z * stepZ));
        const sRow = sz * srcW;
        const dRow = z * dstW;
        for (let x = 0; x < dstW; x++) {
          const sx = Math.min(srcW - 1, Math.round(x * stepX));
          const si = sRow + sx;
          const di = dRow + x;
          dsHeights[di] = geomorph.heights[si];
          dsSlope[di] = geomorph.slopeArr ? geomorph.slopeArr[si] : 0;
          dsBasin[di] = geomorph.basinWaterY ? geomorph.basinWaterY[si] : -1e6;
        }
      }
      const ecoCopy = geomorph.soilEcoRGBA ? new Uint8Array(geomorph.soilEcoRGBA) : new Uint8Array(4);
      const w = new Worker(new URL('./terrenoForestWorker.js', import.meta.url), { type: 'module' });
      w.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'ready') {
          midWorkerReady = true;
          return;
        }
        if (msg.type === 'midBatchDone' && Array.isArray(msg.results)) {
          for (let i = 0; i < msg.results.length; i++) {
            const { key, pack } = msg.results[i];
            midWorkerPendingKeys.delete(key);
            if (!midTileCache.has(key)) {
              putLru(midTileCache, key, pack, MAX_MID_CACHE);
            }
          }
        }
      };
      w.onerror = () => {
        midWorkerReady = false;
        midWorkerPendingKeys.clear();
        try { w.terminate(); } catch (_) {}
        midWorker = null;
      };
      w.postMessage(
        {
          type: 'init',
          W: dstW,
          H: dstH,
          ecoW: geomorph.ecoW || 256,
          ecoH: geomorph.ecoH || 256,
          heights: dsHeights,
          slopeArr: dsSlope,
          soilEcoRGBA: ecoCopy,
          basinWaterY: dsBasin,
        },
        [dsHeights.buffer, dsSlope.buffer, ecoCopy.buffer, dsBasin.buffer],
      );
      midWorker = w;
    } catch (_) {
      midWorker = null;
    }
  }

  function dispatchMissingMidTilesToWorker(centerX, centerZ, maxDispatch = 12) {
    if (!midWorker || !midWorkerReady) return false;
    const batch = [];
    let allCached = true;
    for (let i = 0; i < MID_TILE_OFFSETS.length; i++) {
      const off = MID_TILE_OFFSETS[i];
      const mx = centerX + off.dmx;
      const mz = centerZ + off.dmz;
      const key = `${mx},${mz}`;
      if (!midTileCache.has(key)) {
        allCached = false;
        if (!midWorkerPendingKeys.has(key) && batch.length < maxDispatch) {
          midWorkerPendingKeys.add(key);
          batch.push([mx, mz]);
        }
      }
    }
    if (batch.length > 0) {
      midWorker.postMessage({ type: 'bakeMidBatch', tiles: batch });
    }
    return allCached;
  }

  function update(cameraPos, frameBudget = null) {
    if (isDevLiteActive()) return; // DEV HYPER-LITE: 0ms forest CPU & 0 instance rebuilds!
    if (!cameraPos || !Number.isFinite(cameraPos.x) || !Number.isFinite(cameraPos.z)) return;
    if (!midWorker) initMidWorkerIfNeeded();

    const isInitial = lastNearTx === 999999 || lastGroundTx === 999999 || lastMidTx === 999999;
    const forceSync = isInitial || Boolean(frameBudget && frameBudget.forceSync);

    if (forceSync) {
      const ntx = Math.floor(cameraPos.x / NEAR_TILE_SIZE);
      const ntz = Math.floor(cameraPos.z / NEAR_TILE_SIZE);
      if (ntx !== lastNearTx || ntz !== lastNearTz) {
        lastNearTx = ntx;
        lastNearTz = ntz;
        rebuildNearForest(ntx, ntz);
      }
      const gtx = Math.floor(cameraPos.x / GROUND_TILE_SIZE);
      const gtz = Math.floor(cameraPos.z / GROUND_TILE_SIZE);
      if (gtx !== lastGroundTx || gtz !== lastGroundTz) {
        lastGroundTx = gtx;
        lastGroundTz = gtz;
        rebuildGroundCover(gtx, gtz);
      }
      if (isInitial) {
        const mtx = Math.floor(cameraPos.x / MID_TILE_SIZE);
        const mtz = Math.floor(cameraPos.z / MID_TILE_SIZE);
        if (mtx !== lastMidTx || mtz !== lastMidTz) {
          lastMidTx = mtx;
          lastMidTz = mtz;
          rebuildMidImpostors(mtx, mtz);
        }
      }
      return;
    }

    const now = performance.now();
    const deadline = (frameBudget && Number.isFinite(frameBudget.deadline)) ? frameBudget.deadline : (now + 1.4);
    const budget = frameBudget || { deadline, committedLayer: false, velX: 0, velZ: 0 };

    const ntx = computeTileWithHysteresis(cameraPos.x, NEAR_TILE_SIZE, lastNearTx);
    const ntz = computeTileWithHysteresis(cameraPos.z, NEAR_TILE_SIZE, lastNearTz);
    const gtx = computeTileWithHysteresis(cameraPos.x, GROUND_TILE_SIZE, lastGroundTx);
    const gtz = computeTileWithHysteresis(cameraPos.z, GROUND_TILE_SIZE, lastGroundTz);
    const mtx = computeTileWithHysteresis(cameraPos.x, MID_TILE_SIZE, lastMidTx);
    const mtz = computeTileWithHysteresis(cameraPos.z, MID_TILE_SIZE, lastMidTz);

    const nearDirty = ntx !== lastNearTx || ntz !== lastNearTz;
    const groundDirty = gtx !== lastGroundTx || gtz !== lastGroundTz;
    const midDirty = mtx !== lastMidTx || mtz !== lastMidTz;

    const builtState = { total: 0 };
    let nearReady = !nearDirty;
    let groundReady = !groundDirty;
    let midReady = !midDirty;

    // 1. Time-sliced baking of missing near/ground tiles + off-thread Worker baking for mid-canopy tiles!
    if (nearDirty) {
      nearReady = bakeMissingForLayer(ntx, ntz, NEAR_TILE_OFFSETS, nearTileCache, getOrBuildNearTile, 2, deadline, 'dtx', 'dtz', builtState);
    }
    if (groundDirty && (builtState.total === 0 || performance.now() < deadline)) {
      groundReady = bakeMissingForLayer(gtx, gtz, GROUND_TILE_OFFSETS, groundTileCache, getOrBuildGroundTile, 2, deadline, 'dgx', 'dgz', builtState);
    }
    if (midDirty) {
      if (midWorker && midWorkerReady) {
        midReady = dispatchMissingMidTilesToWorker(mtx, mtz, 16);
      } else if (builtState.total === 0 || performance.now() < deadline) {
        midReady = bakeMissingForLayer(mtx, mtz, MID_TILE_OFFSETS, midTileCache, getOrBuildMidTile, 4, deadline, 'dmx', 'dmz', builtState);
      }
    }

    // 2. Staggered GPU commit: upload AT MOST ONE layer per frame to prevent multi-layer bufferSubData spikes!
    if (!budget.committedLayer) {
      if (nearDirty && nearReady) {
        lastNearTx = ntx;
        lastNearTz = ntz;
        rebuildNearForest(ntx, ntz);
        budget.committedLayer = true;
      } else if (groundDirty && groundReady) {
        lastGroundTx = gtx;
        lastGroundTz = gtz;
        rebuildGroundCover(gtx, gtz);
        budget.committedLayer = true;
      } else if (midDirty && midReady) {
        lastMidTx = mtx;
        lastMidTz = mtz;
        rebuildMidImpostors(mtx, mtz);
        budget.committedLayer = true;
      }
    }

    // 3. Idle predictive ahead prefetching along movement velocity (mid-canopy routed to Web Worker!)
    if (!nearDirty && !groundDirty && !midDirty && builtState.total === 0 && performance.now() < deadline - 0.35) {
      const vx = budget.velX || 0;
      const vz = budget.velZ || 0;
      const speed = Math.hypot(vx, vz);
      if (speed > 0.25) {
        const invS = 1.0 / speed;
        const stepX = Math.round(vx * invS);
        const stepZ = Math.round(vz * invS);
        if (
          !prefetchOneAheadTile(lastNearTx, lastNearTz, stepX, stepZ, NEAR_TILE_OFFSETS, nearTileCache, getOrBuildNearTile, 'dtx', 'dtz') &&
          !prefetchOneAheadTile(lastGroundTx, lastGroundTz, stepX, stepZ, GROUND_TILE_OFFSETS, groundTileCache, getOrBuildGroundTile, 'dgx', 'dgz')
        ) {
          if (midWorker && midWorkerReady) {
            dispatchMissingMidTilesToWorker(lastMidTx + stepX, lastMidTz + stepZ, 8);
          } else {
            prefetchOneAheadTile(lastMidTx, lastMidTz, stepX, stepZ, MID_TILE_OFFSETS, midTileCache, getOrBuildMidTile, 'dmx', 'dmz');
          }
        }
      }
    }
  }

  function buildCollidersForTileCenter(ntx, ntz) {
    if (isDevLiteActive()) return [];
    const cols = [];
    for (let dz = -DETAIL_TILE_RADIUS; dz <= DETAIL_TILE_RADIUS; dz++) {
      for (let dx = -DETAIL_TILE_RADIUS; dx <= DETAIL_TILE_RADIUS; dx++) {
        const tile = getOrBuildNearTile(ntx + dx, ntz + dz);
        for (let i = 0; i < tile.colliders.length; i++) cols.push(tile.colliders[i]);
      }
    }
    return cols;
  }

  function getCollidersNear(wx, wz) {
    if (isDevLiteActive()) return [];
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return localColliders;
    const ntx = Math.floor(wx / NEAR_TILE_SIZE);
    const ntz = Math.floor(wz / NEAR_TILE_SIZE);
    if (ntx === lastColTx && ntz === lastColTz) {
      return localColliders;
    }
    return buildCollidersForTileCenter(ntx, ntz);
  }

  function ensureCollidersAt(wx, wz) {
    if (isDevLiteActive()) return [];
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return localColliders;
    const ntx = Math.floor(wx / NEAR_TILE_SIZE);
    const ntz = Math.floor(wz / NEAR_TILE_SIZE);
    if (ntx !== lastColTx || ntz !== lastColTz) {
      localColliders = buildCollidersForTileCenter(ntx, ntz);
      lastColTx = ntx;
      lastColTz = ntz;
    }
    return localColliders;
  }

  function setSurfaceSuper(enabled, maxAniso = 8) {
    const aniso = enabled ? Math.min(16, maxAniso) : 4;
    [masterAtlas, barks.fluted, barks.birch, barks.pine, barks.bamboo, barks.sakura].forEach((t) => {
      if (t) { t.anisotropy = aniso; t.needsUpdate = true; }
    });
  }

  function setDevLite(enabled) {
    if (enabled && midWorker) {
      try { midWorker.terminate(); } catch (_) {}
      midWorker = null;
      midWorkerReady = false;
      midWorkerPendingKeys.clear();
    } else if (!enabled) {
      // Refresh real botanical/bark textures if booted in DEV HYPER-LITE with 1x1 stubs
      if (masterAtlas && masterAtlas.userData?._isDevLiteStub) {
        masterAtlas = getMasterBotanicalAtlas();
        barks.fluted = getBotanicalBarkTexture();
        barks.birch = getBirchBarkTexture();
        barks.pine = getPineBarkTexture();
        barks.bamboo = getBambooCulmTexture();
        barks.sakura = getSakuraBarkTexture();
        for (let i = 0; i < ownedMats.length; i++) {
          const u = ownedMats[i]?.uniforms;
          if (!u) continue;
          if (u.uFoliageAtlas) u.uFoliageAtlas.value = masterAtlas;
          if (u.uBarkFluted) u.uBarkFluted.value = barks.fluted;
          if (u.uBarkBirch) u.uBarkBirch.value = barks.birch;
          if (u.uBarkPine) u.uBarkPine.value = barks.pine;
          if (u.uBarkBamboo) u.uBarkBamboo.value = barks.bamboo;
          if (u.uBarkSakura) u.uBarkSakura.value = barks.sakura;
        }
      }
      initMidWorkerIfNeeded();
    }
  }

  function getLocalColliders() {
    if (isDevLiteActive()) return [];
    return localColliders;
  }

  function getWarmupMeshes() {
    if (isDevLiteActive()) return [];
    return [
      archMeshes[0]?.trunk?.mesh,
      archMeshes[0]?.leaf?.mesh,
      imUnderstory.mesh,
      imGround.mesh,
      imBoulder.mesh,
      imMidCloud.mesh,
    ].filter(Boolean);
  }

  function getStats() {
    return { ...stats };
  }

  function dispose() {
    if (midWorker) {
      try { midWorker.terminate(); } catch (_) {}
      midWorker = null;
      midWorkerReady = false;
      midWorkerPendingKeys.clear();
    }
    for (let i = 0; i < ownedMeshes.length; i++) ownedMeshes[i].dispose();
    for (let i = 0; i < ownedGeos.length; i++) ownedGeos[i].dispose();
    for (let i = 0; i < ownedMats.length; i++) ownedMats[i].dispose();
    if (fallbackTrailTex) { fallbackTrailTex.dispose(); fallbackTrailTex = null; }
    disposeBotanicalAtlases();
    nearTileCache.clear();
    groundTileCache.clear();
    midTileCache.clear();
    localColliders = [];
    group.clear();
  }

  return {
    group,
    update,
    ensureCollidersAt,
    getCollidersNear,
    setSurfaceSuper,
    setDevLite,
    getLocalColliders,
    getWarmupMeshes,
    getStats,
    dispose,
    archetypes,
  };
}
