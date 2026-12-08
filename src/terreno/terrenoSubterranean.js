import * as THREE from 'three';
import { TERRENO_WORLD, SUBTERRANEAN_PORTALS } from './terrenoConfig.js';
import { fastNoiseLUT } from './terrenoGeologyEngine.js';

/**
 * TERRENO 6.0 — Deep Subterranean Multi-Strata Natural World (-801 m .. -1,900 m ASL)
 *
 * ZERO Artificial Primitive Structures:
 *   All subterranean spaces are generated as continuous organically displaced rock-strata
 *   cavern vaults, spiral natural descent ledges, sinuous basalt lava tubes, underground
 *   aquifer pools, and deep geothermal mineral fissures extending all the way to -1,900 m!
 *
 * 3 Continuous Geological Depth Strata:
 *   1. Upper Karst Epiphreatic Zone (-801 m .. -1,150 m): Pale fractured limestone halls, dripstone
 *      fluting, natural skylight tiankeng shafts & clear subterranean turquoise aquifers.
 *   2. Mid-Crustal Lava-Tube & Tectonic Breccia Zone (-1,150 m .. -1,520 m): Dark columnar basalt
 *      arches, wide fault-rift corridors & mineral calcite rimstone terraces.
 *   3. Abyssal Geothermal & Crystal Zone (-1,520 m .. -1,900 m): Deep mantle-warmed basaltic/quartz
 *      cathedral caverns with glowing deep thermal veins & superheated subterranean pools down to -1,900m!
 *
 * Performance:
 *   - 0 draw calls when player is on the surface away from portals (`group.visible = false`).
 *   - Only 2–3 draw calls total when actively exploring underground!
 */

const CAVE_ROCK_VERT = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vDepthASL;
#ifdef USE_LOGDEPTHBUF
  varying float vFragDepth;
  varying float vIsPerspective;
#endif

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vec3 wn = mat3(modelMatrix) * normal;
  vWorldNormal = wn / max(length(wn), 1e-4);
  vDepthASL = wp.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #ifdef USE_LOGDEPTHBUF
    vFragDepth = 1.0 + gl_Position.w;
    vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
  #endif
}
`;

const CAVE_ROCK_FRAG = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uFlashPos;
uniform vec3 uFlashDir;
uniform float uFlashIntensity;
uniform float uBaseElevationASL;
uniform vec3 uPortalCenter;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vDepthASL;
#include <logdepthbuf_pars_fragment>

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
    f.z
  );
}

void main() {
  vec3 wp = vWorldPos;
  vec3 nBase = gl_FrontFacing ? vWorldNormal : -vWorldNormal;
  vec3 N = nBase / max(length(nBase), 1e-4);
  vec3 toCam = cameraPosition - wp;
  float camD = length(toCam);
  vec3 V = toCam / max(camD, 1e-4);
  float asl = uBaseElevationASL + wp.y;
  float depthBelowSea = clamp((-asl - 801.0) / 1099.0, 0.0, 1.0);

  // Photorealistic multi-octave fractured basalt & stratified sedimentary bedding
  vec3 wWarp = wp * 0.085 + vec3(noise3(wp * 0.045), noise3(wp * 0.045 + 11.7), noise3(wp * 0.045 - 8.3)) * 1.8;
  float strata = sin(wp.y * 0.55 + noise3(wp * 0.055) * 4.2 + noise3(wp * 0.16) * 1.4) * 0.5 + 0.5;
  float macroRock = noise3(wWarp * 0.85);
  float midRock = noise3(wp * 0.32 + vec3(macroRock * 1.6));
  float fineGrain = noise3(wp * 1.45) * 0.65 + noise3(wp * 3.8) * 0.35;
  float jcBase = clamp(1.0 - abs(noise3(wWarp * 1.65) * 2.0 - 1.0), 0.0, 1.0);
  float jointCrevice = jcBase > 1e-4 ? pow(jcBase, 4.5) : 0.0;

  // Subtle wet normal perturbation for realistic jagged rock shadows & specular dampness
  vec3 nPerturb = vec3(
    noise3(wp * 0.72 + vec3(0.3, 0.0, 0.0)) - noise3(wp * 0.72 - vec3(0.3, 0.0, 0.0)),
    noise3(wp * 0.72 + vec3(0.0, 0.3, 0.0)) - noise3(wp * 0.72 - vec3(0.0, 0.3, 0.0)),
    noise3(wp * 0.72 + vec3(0.0, 0.0, 0.3)) - noise3(wp * 0.72 - vec3(0.0, 0.0, 0.3))
  );
  vec3 nDetRaw = N + nPerturb * 0.95;
  vec3 Ndet = nDetRaw / max(length(nDetRaw), 1e-4);

  // Depth-driven photorealistic lithology (-801m .. -1,900m ASL):
  //   Upper Karst (-801..-1,150m): weathered ochre limestone & damp calcite flowstone
  //   Mid Crust (-1,150..-1,520m): dark wet volcanic basalt & fractured slate
  //   Deep Abyss (-1,520..-1,900m): dark obsidian-gabbro with crystalline quartz & geothermal ember fissures
  vec3 colKarst = mix(vec3(0.28, 0.25, 0.20), vec3(0.46, 0.42, 0.34), strata * 0.7 + midRock * 0.3);
  vec3 colBasalt = mix(vec3(0.06, 0.07, 0.09), vec3(0.16, 0.17, 0.20), strata * 0.5 + midRock * 0.5);
  vec3 colAbyss = mix(vec3(0.045, 0.048, 0.058), vec3(0.14, 0.125, 0.135), strata * 0.45 + midRock * 0.55);

  vec3 rockCol = mix(colKarst, colBasalt, smoothstep(0.18, 0.44, depthBelowSea));
  rockCol = mix(rockCol, colAbyss, smoothstep(0.58, 0.86, depthBelowSea));
  // Darken deep cracks and add fine rock mineral grain
  rockCol *= (0.55 + 0.65 * fineGrain) * (0.72 + 0.38 * macroRock) * (1.0 - jointCrevice * 0.68);
  // Subtle damp calcite/iron staining on downward-sloping wet cavern walls
  float dampWet = smoothstep(0.35, 0.82, midRock) * (1.0 - abs(Ndet.y) * 0.45);
  rockCol *= mix(1.0, 0.78, dampWet);

  // Skylight shaft illumination leaking naturally down from the surface opening!
  float dShaft = length(wp.xz - uPortalCenter.xz);
  float shaftDrop = max(0.0, uPortalCenter.y - wp.y);
  float skylight = exp(-shaftDrop * 0.011) * exp(-dShaft * 0.018) * (0.45 + 0.55 * max(0.0, Ndet.y));
  vec3 ambient = vec3(0.024, 0.032, 0.044) + vec3(0.35, 0.48, 0.62) * skylight;

  // Deep geothermal ambiance & rare hairline warm ember fissures ONLY along deep floor rifts
  float deepT = smoothstep(0.62, 0.96, depthBelowSea);
  float emberMask = smoothstep(0.76, 0.95, macroRock) * smoothstep(0.55, 0.92, jointCrevice) * smoothstep(-0.1, 0.85, N.y);
  float hairlineEmber = (emberMask > 1e-4 ? pow(emberMask, 2.2) : 0.0) * deepT;
  float mSpkBase = smoothstep(0.78, 0.96, fineGrain);
  float mineralSpark = (mSpkBase > 1e-4 ? pow(mSpkBase, 3.2) : 0.0) * dampWet * deepT;
  vec3 thermalGlow = vec3(0.95, 0.24, 0.04) * hairlineEmber * (0.75 + 0.25 * sin(uTime * 1.4 + wp.x * 0.08))
                   + vec3(0.16, 0.34, 0.46) * mineralSpark * 0.32;
  ambient += vec3(0.09, 0.045, 0.032) * deepT * (0.35 + 0.65 * max(0.0, -Ndet.y));

  // Flashlight / Vehicle Headlamp illumination + wet basalt specular glint!
  vec3 lightCol = ambient;
  vec3 specCol = vec3(0.0);
  if (uFlashIntensity > 0.01) {
    vec3 toFrag = wp - uFlashPos;
    float d = length(toFrag);
    vec3 L = -toFrag / max(d, 0.001);
    vec3 fDir = uFlashDir / max(length(uFlashDir), 1e-4);
    float spot = smoothstep(0.52, 0.93, dot(-L, fDir));
    float atten = 1.0 / (1.0 + d * d * 0.00055);
    float ndl = max(0.04, dot(Ndet, L));
    lightCol += vec3(1.0, 0.95, 0.87) * (uFlashIntensity * spot * atten * ndl * 1.45);
    vec3 hSum = L + V;
    float hLen = length(hSum);
    vec3 H = hLen > 1e-4 ? (hSum / hLen) : Ndet;
    float ndh = max(0.0, dot(Ndet, H));
    float spec = (ndh > 1e-4 ? pow(ndh, 28.0) : 0.0) * dampWet;
    specCol += vec3(0.75, 0.80, 0.86) * (uFlashIntensity * spot * atten * spec * 0.38);
  }

  // Soft personal headlamp rim fill so massive abyssal basalt arches remain atmospheric & legible
  float nearLamp = 1.0 / (1.0 + camD * camD * 0.00095);
  float ndv = max(0.0, dot(Ndet, V));
  lightCol += vec3(0.36, 0.44, 0.54) * nearLamp * (0.28 + 0.72 * ndv);
  float rimSpec = ndv > 1e-4 ? pow(ndv, 18.0) : 0.0;
  specCol += vec3(0.28, 0.36, 0.44) * rimSpec * nearLamp * dampWet * 0.25;

  vec3 finalCol = rockCol * lightCol + specCol + thermalGlow;

  // Atmospheric subterranean cave mist (cool indigo-slate abyssal air with faint deep geothermal warmth)
  float fogT = 1.0 - exp(-camD * 0.0052);
  vec3 caveFog = mix(vec3(0.018, 0.026, 0.038), vec3(0.035, 0.022, 0.020), deepT);
  finalCol = mix(finalCol, caveFog, clamp(fogT, 0.0, 0.90));

  gl_FragColor = vec4(finalCol, 1.0);
  #include <logdepthbuf_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0.0;
  return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v);
}

function smoothstepJS(e0, e1, x) {
  const t = clamp01((x - e0) / Math.max(1e-6, e1 - e0));
  return t * t * (3.0 - 2.0 * t);
}

/**
 * Shared analytical drifted centerline & chamber radius profile used identically by
 * mesh generation, physics floor queries, and deep-underground culling!
 */
function evalPortalSection(portal, surfaceY, depthFrac) {
  const t = clamp01(depthFrac);
  const targetLocalY = portal.targetDepthM - TERRENO_WORLD.baseElevationASL;
  const totalDrop = Math.max(120.0, surfaceY - targetLocalY);
  const tPow = t > 0.0 ? Math.pow(t, 0.75) : 0.0;
  const driftX = Math.sin(t * Math.PI * 3.2 + portal.x * 0.001) * 42.0 * tPow;
  const driftZ = Math.cos(t * Math.PI * 2.6 + portal.z * 0.001) * 42.0 * tPow;
  const tierChamber =
    Math.exp(-Math.pow((t - 0.28) / 0.10, 2.0)) * 32.0 +
    Math.exp(-Math.pow((t - 0.62) / 0.12, 2.0)) * 46.0 +
    Math.exp(-Math.pow((t - 0.94) / 0.09, 2.0)) * 68.0;
  const baseRad = portal.radius * (1.0 - t * 0.18) + tierChamber;
  return {
    cx: portal.x + driftX,
    cz: portal.z + driftZ,
    driftX,
    driftZ,
    baseRad,
    targetLocalY,
    totalDrop,
    wy: surfaceY - t * totalDrop,
  };
}

/**
 * Build a continuous organically displaced vertical-to-horizontal natural cave shaft & multi-tier
 * spiral chamber complex connecting surface terrain rim down to targetDepthM (up to -1,900m ASL!).
 */
function buildNaturalSubterraneanPortalMesh(portal, surfaceY, geomorph) {
  const targetLocalY = portal.targetDepthM - TERRENO_WORLD.baseElevationASL;
  const totalDrop = Math.max(120.0, surfaceY - targetLocalY);
  const segR = 28;
  const segH = 96; // High vertical resolution along the spiral shaft + lower cathedral cavern!

  const positions = [];
  const indices = [];

  // Pre-sample real terrain elevation around the surface mouth rim so each column descends monotonically (ZERO upward rim folds!)
  const rimGroundY = new Float32Array(segR + 1);
  const hasTerrainH = Boolean(geomorph && typeof geomorph.getTerrainHeightAt === 'function');
  const rimSec0 = evalPortalSection(portal, surfaceY, 0.0);
  const rimR0 = Math.max(12.0, portal.radius * 0.99);
  for (let ir = 0; ir <= segR; ir++) {
    const a = (ir === segR ? 0.0 : (ir / segR) * Math.PI * 2.0);
    const rx = rimSec0.cx + Math.cos(a) * rimR0;
    const rz = rimSec0.cz + Math.sin(a) * rimR0;
    rimGroundY[ir] = hasTerrainH ? geomorph.getTerrainHeightAt(rx, rz) : surfaceY;
  }

  for (let iy = 0; iy <= segH; iy++) {
    const t = iy / segH; // 0 = surface rim -> 1 = deepest abyssal hall (-1,900m!)
    const sec = evalPortalSection(portal, surfaceY, t);
    const rimFactor = 1.0 - smoothstepJS(0.0, 0.08, t);

    for (let ir = 0; ir <= segR; ir++) {
      const a = (ir === segR ? 0.0 : (ir / segR) * Math.PI * 2.0);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Organic rock fracture wall displacement damped smoothly to 0 at mouth rim (ZERO terrain cutout gaps!)
      const n1 = fastNoiseLUT(ca * 2.4 + t * 14.0 + portal.x * 0.01, sa * 2.4 + t * 14.0) - 0.5;
      const n2 = fastNoiseLUT(ca * 5.8 - t * 28.0, sa * 5.8 + t * 24.0) - 0.5;
      // Match physics spiral handedness: increasing t (descending) advances ledge along +a!
      const spiralPhase = ((a - t * Math.PI * 16.0) % (Math.PI * 2.0) + Math.PI * 2.0) % (Math.PI * 2.0);
      const ledgeIndent = Math.exp(-Math.pow((spiralPhase - Math.PI) * 1.8, 2.0)) * 6.5 * (1.0 - Math.pow(t, 6.0));
      const wallReliefScale = 1.0 - rimFactor;
      let r = Math.max(12.0, sec.baseRad * (1.0 + (n1 * 0.34 + n2 * 0.14) * wallReliefScale) - ledgeIndent * wallReliefScale);
      // Overlap Clipmap 0.92*R portal cutout cleanly around the entire surface rim!
      if (rimFactor > 0.001) {
        const minRimR = portal.radius * 0.99;
        if (r < minRimR) r = r * (1.0 - rimFactor) + minRimR * rimFactor;
      }

      const vx = sec.cx + ca * r;
      const vz = sec.cz + sa * r;
      // Conform top mouth rim to real sloped terrain while guaranteeing strictly monotonic descent on downhill sides!
      const rimCapY = rimGroundY[ir] + 0.55;
      const rimAnchoredY = rimCapY - t * totalDrop;
      let vy = sec.wy * (1.0 - rimFactor) + rimAnchoredY * rimFactor;
      if (iy > 0 && vy > rimCapY) vy = rimCapY;

      positions.push(vx, vy, vz);
    }
  }

  // Close the abyssal cavern floor organically at t=1
  const floorCenterIdx = positions.length / 3;
  const botSec = evalPortalSection(portal, surfaceY, 1.0);
  positions.push(botSec.cx, surfaceY - totalDrop - 2.0, botSec.cz);

  const stride = segR + 1;
  for (let iy = 0; iy < segH; iy++) {
    for (let ir = 0; ir < segR; ir++) {
      const a = iy * stride + ir;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Verified inward-facing CCW winding: (c - a) × (b - a) points toward shaft axis!
      indices.push(a, c, b, b, c, d);
    }
  }

  // Verified upward-facing abyssal floor cap triangles
  const botRow = segH * stride;
  for (let ir = 0; ir < segR; ir++) {
    indices.push(botRow + ir, floorCenterIdx, botRow + ir + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld seam normals across ir = 0 and ir = segR to eliminate vertical seam crease!
  const nrmAttr = geo.getAttribute('normal');
  const nArr = nrmAttr.array;
  for (let iy = 0; iy <= segH; iy++) {
    const i0 = (iy * stride) * 3;
    const i1 = (iy * stride + segR) * 3;
    const nx = nArr[i0] + nArr[i1];
    const ny = nArr[i0 + 1] + nArr[i1 + 1];
    const nz = nArr[i0 + 2] + nArr[i1 + 2];
    const len = Math.hypot(nx, ny, nz) || 1.0;
    const ux = nx / len, uy = ny / len, uz = nz / len;
    nArr[i0] = ux; nArr[i0 + 1] = uy; nArr[i0 + 2] = uz;
    nArr[i1] = ux; nArr[i1 + 1] = uy; nArr[i1 + 2] = uz;
  }
  nrmAttr.needsUpdate = true;

  return {
    geo,
    surfaceY,
    floorY: surfaceY - totalDrop,
    botX: botSec.cx,
    botZ: botSec.cz,
  };
}

export function createTerrenoSubterranean(geomorph, atmoUniforms) {
  const group = new THREE.Group();
  group.name = 'TERRENO_Subterranean_1500m';
  group.visible = false;

  const portalMeshes = [];
  const portalCenterUniform = { value: new THREE.Vector3(0, 0, 0) };

  const caveMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: atmoUniforms.uTime,
      uFlashPos: atmoUniforms.uFlashPos,
      uFlashDir: atmoUniforms.uFlashDir,
      uFlashIntensity: atmoUniforms.uFlashIntensity,
      uBaseElevationASL: { value: TERRENO_WORLD.baseElevationASL },
      uPortalCenter: portalCenterUniform,
    },
    vertexShader: CAVE_ROCK_VERT,
    fragmentShader: CAVE_ROCK_FRAG,
    side: THREE.DoubleSide,
  });

  // Lazily construct each portal cavern mesh ONLY when player approaches within visibility radius (0ms startup boot cost!)
  const portalStates = SUBTERRANEAN_PORTALS.map((p) => ({
    portal: p,
    surfaceY: geomorph.getTerrainHeightAt(p.x, p.z),
    mesh: null,
    meta: null,
  }));

  function ensurePortalBuilt(st) {
    if (st.mesh) return st;
    const built = buildNaturalSubterraneanPortalMesh(st.portal, st.surfaceY, geomorph);
    const mesh = new THREE.Mesh(built.geo, caveMat);
    mesh.name = `SUB_CAVERN_${st.portal.id}`;
    mesh.visible = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    mesh.updateMatrixWorld(true);
    st.mesh = mesh;
    st.meta = built;
    portalMeshes.push(mesh);
    return st;
  }

  let activePortalState = null;

  function findPortalNear(wx, wz, pad = 0.0) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
    for (let i = 0; i < portalStates.length; i++) {
      const st = portalStates[i];
      const p = st.portal;
      const d = Math.hypot(wx - p.x, wz - p.z);
      if (d <= p.radius + pad) {
        return { portal: p, dist: d, surfaceY: st.surfaceY, state: st };
      }
    }
    return null;
  }

  function evalSubterraneanElevation(wx, wz, currentLocalY) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
    const hit = findPortalNear(wx, wz, 165.0);
    if (!hit) return null;
    const p = hit.portal;
    const surfY = hit.surfaceY;
    const localSurfaceY = geomorph && typeof geomorph.getTerrainHeightAt === 'function'
      ? geomorph.getTerrainHeightAt(wx, wz)
      : surfY;
    const curY = Number.isFinite(currentLocalY) ? currentLocalY : localSurfaceY;
    const targetFloorLocalY = p.targetDepthM - TERRENO_WORLD.baseElevationASL;
    const totalDrop = Math.max(120.0, surfY - targetFloorLocalY);
    const depthFrac = clamp01((surfY - curY) / totalDrop);
    const sec = evalPortalSection(p, surfY, depthFrac);

    const dx = wx - sec.cx;
    const dz = wz - sec.cz;
    const angle = Math.atan2(dz, dx);
    const dDrifted = Math.hypot(dx, dz);
    const dMouth = hit.dist;
    // Compare against BOTH local overhead terrain and portal-center surfY (never drops outdoor downhill walkers!),
    // and expand alcove containment beyond 1.24*baseRad wall noise so alcoves never teleport players back to surface!
    const maxCavernRad = Math.max(sec.baseRad * 1.26, sec.baseRad + 18.0);
    const alreadyUnderground = curY < localSurfaceY - 2.0 && curY < surfY - 2.0 && dDrifted <= maxCavernRad;
    const insideMouth = dMouth <= p.radius * 0.92;
    const inShaft = alreadyUnderground || insideMouth;

    let floorY = null;
    if (inShaft) {
      if (dDrifted < sec.baseRad * 0.52 || curY <= targetFloorLocalY + 6.0 || depthFrac >= 0.96) {
        // Open central vertical plunge & flat bottom cathedral cavern floor
        floorY = targetFloorLocalY;
      } else if (insideMouth && !alreadyUnderground) {
        // Smooth rim entry from local terrain height (eliminates 80–277m azimuth-dependent entry cliff!)
        const entryDrop = Math.max(1.5, (1.0 - dMouth / (p.radius * 0.92)) * 8.0);
        floorY = Math.max(targetFloorLocalY, Math.min(localSurfaceY, surfY) - entryDrop);
      } else {
        // Walkable continuous 8-turn spiral rock ramp with unclamped nearest-branch winding (zero wrap cliff!)
        const normAng = (angle < 0 ? angle + Math.PI * 2.0 : angle) / (Math.PI * 2.0);
        const turnPitch = totalDrop / 8.0;
        const rawTurns = Math.max(0.0, (surfY - curY) / turnPitch);
        const k = Math.round(rawTurns - normAng);
        const spiralT = clamp01((k + normAng) / 8.0);
        floorY = Math.max(targetFloorLocalY, surfY - spiralT * totalDrop);
      }
    }

    return {
      portal: p,
      inShaft,
      dist: dMouth,
      driftedDist: dDrifted,
      localRadius: sec.baseRad,
      surfaceY: surfY,
      deepestFloorY: targetFloorLocalY,
      deepestASL: p.targetDepthM,
      currentASL: TERRENO_WORLD.baseElevationASL + curY,
      floorY,
      angle,
      state: hit.state,
    };
  }

  /**
   * Public contract used by scene3d.js (`queryPortalAt(x, z, this.floorY)`):
   * returns `{ portal, dist, surfaceY, state, floorY }` where `floorY` is local world Y inside
   * the portal mouth or drifted underground cavern (or `null` when outdoors on surface terrain).
   */
  function queryPortalAt(wx, wz, currentLocalY) {
    const res = evalSubterraneanElevation(wx, wz, currentLocalY);
    if (!res || !res.inShaft) return null;
    return {
      portal: res.portal,
      dist: res.dist,
      surfaceY: res.surfaceY,
      state: res.state,
      floorY: res.floorY,
      deepestFloorY: res.deepestFloorY,
    };
  }

  function getFloorYAt(wx, wz, currentLocalY = -1400) {
    const res = evalSubterraneanElevation(wx, wz, currentLocalY);
    return res && res.floorY !== null ? res.floorY : null;
  }

  function isDeepUnderground(cameraPos) {
    if (!cameraPos || !Number.isFinite(cameraPos.x) || !Number.isFinite(cameraPos.y) || !Number.isFinite(cameraPos.z)) {
      return false;
    }
    // Must be genuinely below the LOCAL surface terrain directly overhead (eliminates outdoor slope blackouts!)
    const localSurfaceY = geomorph && typeof geomorph.getTerrainHeightAt === 'function'
      ? geomorph.getTerrainHeightAt(cameraPos.x, cameraPos.z)
      : 0.0;
    if (cameraPos.y >= localSurfaceY - 25.0) return false;

    const hit = findPortalNear(cameraPos.x, cameraPos.z, 175.0);
    if (!hit) return false;
    const p = hit.portal;
    const targetFloorLocalY = p.targetDepthM - TERRENO_WORLD.baseElevationASL;
    const totalDrop = Math.max(120.0, hit.surfaceY - targetFloorLocalY);
    const depthFrac = clamp01((hit.surfaceY - cameraPos.y) / totalDrop);
    const sec = evalPortalSection(p, hit.surfaceY, depthFrac);
    const dDrifted = Math.hypot(cameraPos.x - sec.cx, cameraPos.z - sec.cz);
    const maxCavernRad = Math.max(sec.baseRad * 1.26, sec.baseRad + 18.0);
    return cameraPos.y < hit.surfaceY - 25.0 && dDrifted <= maxCavernRad;
  }

  function update(cameraPos) {
    if (!cameraPos || !Number.isFinite(cameraPos.x) || !Number.isFinite(cameraPos.z)) return;
    let nearest = null;
    let nearestD = 1e9;
    for (let i = 0; i < portalStates.length; i++) {
      const st = portalStates[i];
      const d = Math.hypot(cameraPos.x - st.portal.x, cameraPos.z - st.portal.z);
      if (d < nearestD) { nearestD = d; nearest = st; }
    }

    // Activate cavern mesh BEFORE the Clipmap's 420m fragment cutout reaches the near rim (closes 31–44m sky-void gap!)
    const active = nearest && nearestD < (420.0 + nearest.portal.radius + 25.0);
    group.visible = Boolean(active);
    if (!active) {
      activePortalState = null;
      return;
    }

    ensurePortalBuilt(nearest);
    for (let i = 0; i < portalStates.length; i++) {
      if (portalStates[i].mesh) portalStates[i].mesh.visible = (portalStates[i] === nearest);
    }
    activePortalState = nearest;
    portalCenterUniform.value.set(nearest.portal.x, nearest.surfaceY, nearest.portal.z);
  }

  let warmupGeo = null;
  let warmupMeshes = null;
  function getWarmupMeshes() {
    if (!warmupMeshes) {
      warmupGeo = new THREE.BufferGeometry();
      warmupGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
      warmupGeo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      const m = new THREE.Mesh(warmupGeo, caveMat);
      m.name = 'WARMUP_SUB_CAVERN';
      m.visible = false;
      warmupMeshes = [m];
    }
    return warmupMeshes;
  }

  function dispose() {
    for (let i = 0; i < portalStates.length; i++) {
      if (portalStates[i].meta && portalStates[i].meta.geo) {
        portalStates[i].meta.geo.dispose();
        portalStates[i].meta = null;
      }
      portalStates[i].mesh = null;
    }
    if (warmupGeo) {
      warmupGeo.dispose();
      warmupGeo = null;
    }
    warmupMeshes = null;
    portalMeshes.length = 0;
    caveMat.dispose();
    group.clear();
  }

  return {
    group,
    portals: SUBTERRANEAN_PORTALS,
    topDepthM: TERRENO_WORLD.subterraneanTopASL,       // -801 m ASL!
    maxDepthM: TERRENO_WORLD.maxSubterraneanDepthM,    // -1,900 m ASL!
    queryPortalAt,
    evalSubterraneanElevation,
    getFloorYAt,
    isDeepUnderground,
    getPortalMeta: (id) => {
      const st = portalStates.find((s) => s.portal.id === id) || portalStates[0];
      if (!st) return null;
      ensurePortalBuilt(st);
      return st.meta;
    },
    getStats: () => ({
      portalCount: SUBTERRANEAN_PORTALS.length,
      topDepthM: TERRENO_WORLD.subterraneanTopASL,
      maxDepthM: TERRENO_WORLD.maxSubterraneanDepthM,
      activePortalId: activePortalState?.portal?.id || null,
    }),
    getWarmupMeshes,
    update,
    dispose,
    getActivePortal: () => activePortalState?.portal || null,
  };
}

