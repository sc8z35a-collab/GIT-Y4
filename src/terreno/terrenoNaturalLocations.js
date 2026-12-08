import * as THREE from 'three';
import { TERRENO_WORLD } from './terrenoConfig.js';
import { GEOLOGY_PROCESS_CATALOG_230 } from './terrenoGeologyEngine.js';
import {
  TERRENO_ATMO_UNIFORMS_GLSL,
  TERRENO_ATMO_FUNCTIONS_GLSL,
} from './terrenoAtmosphereGlsl.js';

/**
 * TERRENO 6.0 — Zero-Artificiality Natural Basin Water Table & Geothermal Vapor Layer
 * (100% synced to TERRENO 6.0 CPU/GPU `evalSharedCliffAndStrataRelief`, ZERO artificial primitives!)
 */

function createTerrainClippedBasinWaterMaterial(geomorph, atmoUniforms, opts = {}) {
  const deepCol = opts.deepCol || new THREE.Color(0.03, 0.17, 0.28);
  const shallowCol = opts.shallowCol || new THREE.Color(0.14, 0.44, 0.48);
  const absorb = opts.absorb || new THREE.Vector3(0.75, 0.28, 0.22);
  const maxOpacity = opts.maxOpacity ?? 0.94;

  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      ...atmoUniforms,
      uGeoMap: { value: geomorph.geoTexture },
      uNormalMap: { value: geomorph.normalTexture },
      uMicroNoiseTex: { value: geomorph.microNoiseTexture },
      uWorldMin: { value: new THREE.Vector2(TERRENO_WORLD.minX, TERRENO_WORLD.minZ) },
      uWorldSize: { value: new THREE.Vector2(TERRENO_WORLD.width, TERRENO_WORLD.depth) },
      uAtlasSize: { value: new THREE.Vector2(geomorph.W, geomorph.H) },
      uDeepCol: { value: deepCol },
      uShallowCol: { value: shallowCol },
      uAbsorb: { value: absorb },
      uMaxOpacity: { value: maxOpacity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBaseWaterY;
      #ifdef USE_LOGDEPTHBUF
        varying float vFragDepth;
        varying float vIsPerspective;
      #endif
      uniform float uTime;
      uniform vec3 uPlayerBubbleCenter;
      uniform float uAnimBubbleHalf;
      void main() {
        vUv = uv;
        vBaseWaterY = modelMatrix[3].y;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 dBub = abs(wp.xyz - uPlayerBubbleCenter);
        float in6m = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBub.x, dBub.y), dBub.z));
        // Scale wave amplitude (never uTime) by in6m to prevent spatial phase-compression ridges!
        wp.y += sin(dot(wp.xz, vec2(0.24, 0.17)) + uTime * 1.45) * 0.018 * in6m;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #ifdef USE_LOGDEPTHBUF
          vFragDepth = 1.0 + gl_Position.w;
          vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
        #endif
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vBaseWaterY;
      #include <logdepthbuf_pars_fragment>

      uniform sampler2D uGeoMap;
      uniform sampler2D uNormalMap;
      uniform sampler2D uMicroNoiseTex;
      uniform vec2 uWorldMin;
      uniform vec2 uWorldSize;
      uniform vec2 uAtlasSize;
      uniform vec3 uDeepCol;
      uniform vec3 uShallowCol;
      uniform vec3 uAbsorb;
      uniform float uMaxOpacity;

      ${TERRENO_ATMO_UNIFORMS_GLSL}

      float sampleMicroLut(vec2 p) {
        return texture2D(uMicroNoiseTex, (p + 0.5) / 256.0).r;
      }

      float evalSharedCliffAndStrataRelief(vec2 xz, float macroSlope, float suppressFactor, float macroH) {
        if (suppressFactor >= 0.999) return 0.0;
        vec4 m0 = texture2D(uMicroNoiseTex, (xz * 0.024 + 0.5) / 256.0);
        float micro = (m0.r - 0.5) * 1.15 + (m0.g - 0.5) * 0.52 + (m0.b - 0.5) * 0.22;
        if (macroSlope > 0.34) {
          float cliffT = clamp((macroSlope - 0.34) * 1.66666667, 0.0, 1.0);
          float cliffSmooth = cliffT * cliffT * (3.0 - 2.0 * cliffT);
          vec4 m1 = texture2D(uMicroNoiseTex, (xz * 0.056 + vec2(7.4, -3.9) + 0.5) / 256.0);
          float d1 = m1.r * 2.0 - 1.0;
          float ridge1 = 1.0 - d1 * d1;
          float d2 = m1.b * 2.0 - 1.0;
          float ridge2 = 1.0 - d2 * d2;
          float crag = (ridge1 * ridge1 - 0.50) * 6.0 + (ridge2 * ridge2 - 0.50) * 2.1;
          float sp = fract(macroH * 0.105 + (m0.r - 0.5) * 1.35);
          float uTri = 1.0 - abs(sp * 2.0 - 1.0);
          float sWave = uTri * uTri * (3.0 - 2.0 * uTri);
          micro += (crag + (sWave * sWave * 2.0 - 0.65) * 2.35) * cliffSmooth;
        }
        return micro * (1.0 - suppressFactor);
      }

      // Samples bilinear terrain height + elevation-matched enclosed-basin containment mask (prevents overlapping double water sheets!)
      vec4 sampleGeoAndBasinMask(vec2 xz, float baseWaterY, out float basinMask) {
        vec2 gridPos = ((xz - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0);
        gridPos = clamp(gridPos, vec2(0.0), uAtlasSize - 1.0001);
        vec2 i0 = floor(gridPos);
        vec2 f = gridPos - i0;
        vec2 invS = 1.0 / uAtlasSize;
        vec4 c00 = texture2D(uGeoMap, (i0 + vec2(0.5, 0.5)) * invS);
        vec4 c10 = texture2D(uGeoMap, (i0 + vec2(1.5, 0.5)) * invS);
        vec4 c01 = texture2D(uGeoMap, (i0 + vec2(0.5, 1.5)) * invS);
        vec4 c11 = texture2D(uGeoMap, (i0 + vec2(1.5, 1.5)) * invS);
        float m00 = step(-100000.0, c00.b) * (1.0 - smoothstep(0.5, 2.5, abs(c00.b - baseWaterY)));
        float m10 = step(-100000.0, c10.b) * (1.0 - smoothstep(0.5, 2.5, abs(c10.b - baseWaterY)));
        float m01 = step(-100000.0, c01.b) * (1.0 - smoothstep(0.5, 2.5, abs(c01.b - baseWaterY)));
        float m11 = step(-100000.0, c11.b) * (1.0 - smoothstep(0.5, 2.5, abs(c11.b - baseWaterY)));
        basinMask = mix(mix(m00, m10, f.x), mix(m01, m11, f.x), f.y);
        return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
      }

      vec3 evalLakeNormal(vec2 wp2, float tVal) {
        float w1 = sin(dot(wp2, vec2(0.53, 0.31)) + tVal * 1.75);
        float w2 = sin(dot(wp2, vec2(-0.41, 0.77)) - tVal * 1.42 + w1 * 0.42);
        float w3 = sin(dot(wp2, vec2(0.97, -0.63)) + tVal * 2.35 + w2 * 0.32);
        float fineRip = (sampleMicroLut(wp2 * 0.85 + vec2(tVal * 0.35, -tVal * 0.28)) - 0.5) * 0.04;
        return normalize(vec3(
          (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.045 + fineRip,
          1.0,
          (w2 * 0.45 - w3 * 0.35 + w1 * 0.20) * 0.045 - fineRip
        ));
      }

      ${TERRENO_ATMO_FUNCTIONS_GLSL}

      void main() {
        float edgeMask = smoothstep(0.0, 0.07, vUv.x) * (1.0 - smoothstep(0.93, 1.0, vUv.x))
                       * smoothstep(0.0, 0.07, vUv.y) * (1.0 - smoothstep(0.93, 1.0, vUv.y));
        if (edgeMask < 0.01) discard;

        float basinMask = 0.0;
        vec4 geo = sampleGeoAndBasinMask(vWorldPos.xz, vBaseWaterY, basinMask);
        // Strictly confine lake rendering to verified post-Pass-3 enclosed basin cells matching this lake's elevation!
        float basinFade = smoothstep(0.05, 0.45, basinMask);
        if (basinFade < 0.01) discard;

        vec2 atlasUv = clamp((((vWorldPos.xz - uWorldMin) / uWorldSize) * (uAtlasSize - 1.0) + 0.5) / uAtlasSize, 0.0005, 0.9995);
        float macroSlope = texture2D(uNormalMap, atlasUv).b / 0.45;
        float terrainY = geo.r + evalSharedCliffAndStrataRelief(vWorldPos.xz, macroSlope, geo.a, geo.r);
        float depth = vWorldPos.y - terrainY;
        if (depth <= 0.01) discard;

        vec3 dBub = abs(vWorldPos - uPlayerBubbleCenter);
        float in6m = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBub.x, dBub.y), dBub.z));
        vec3 nrm;
        if (in6m <= 0.001) {
          nrm = evalLakeNormal(vWorldPos.xz, 0.0);
        } else if (in6m >= 0.999) {
          nrm = evalLakeNormal(vWorldPos.xz, uTime);
        } else {
          nrm = normalize(mix(evalLakeNormal(vWorldPos.xz, 0.0), evalLakeNormal(vWorldPos.xz, uTime), in6m));
        }

        vec3 toCam = cameraPosition - vWorldPos;
        vec3 viewDir = toCam / max(length(toCam), 1e-4);
        vec3 sunDir = uSunDir / max(length(uSunDir), 1e-4);

        // Mountain Horizon Self-Shadowing & Gorge Sky-View AO matching river & clipmap terrain!
        vec2 hUV = (((vWorldPos.xz - uAtmoWorldMin) / uAtmoWorldSize) * (uAtmoAtlasSize - 1.0) + 0.5) / uAtmoAtlasSize;
        vec4 horz = texture2D(uAtmoHorizonMap, clamp(hUV, 0.001, 0.999));
        float horzSin = mix(horz.g, horz.r, uUseEastHorizon);
        float horizonShadow = mix(1.0, smoothstep(horzSin - 0.04, horzSin + 0.09, sunDir.y), uHorizonShadowBlend);
        float skyViewAO = horz.b;

        float ndv = clamp(dot(viewDir, nrm), 0.02, 1.0);
        float omv = 1.0 - ndv;
        float fresnel = 0.02 + 0.98 * (omv > 1e-4 ? pow(omv, 4.2) : 0.0);

        // Physically lit Beer-Lambert lake body (matches time-of-day sun/moon, canyon horizon shadow & sky-view AO!)
        vec3 trans = exp(-uAbsorb * max(0.0, depth));
        vec3 waterAlbedo = mix(uDeepCol, uShallowCol, clamp((trans.r + trans.g + trans.b) * 0.33, 0.0, 1.0));
        float ndl = max(0.0, dot(nrm, sunDir));
        vec3 lakeLight = uSunColor * (uSunIntensity * horizonShadow * (0.24 + 0.56 * ndl))
                       + mix(uHemiGroundColor, uHemiSkyColor, 0.72) * (uHemiIntensity * (0.48 + 0.52 * skyViewAO) * 1.15);
        vec3 waterBody = waterAlbedo * lakeLight;

        // Shared sky horizon/zenith Fresnel reflection + horizon-shadowed solar/lunar specular glint
        vec3 reflDir = reflect(-viewDir, nrm);
        float reflY = clamp(reflDir.y, 0.0, 1.0);
        vec3 skyRefl = mix(uSkyHorizon * 0.82, uSkyZenith * 1.06, reflY > 1e-4 ? pow(reflY, 0.68) : 0.0);
        vec3 hSum = sunDir + viewDir;
        float hLen = length(hSum);
        vec3 hVec = hLen > 1e-4 ? (hSum / hLen) : nrm;
        float ndh = max(0.0, dot(nrm, hVec));
        float spec = (ndh > 1e-4 ? pow(ndh, 160.0) : 0.0) * 0.72 * uSunIntensity * horizonShadow;
        vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.76, 0.0, 0.78)) + uSunColor * spec;
        if (uFlashIntensity > 0.01) {
          col += evalTerrenoFlashlight(vWorldPos, nrm, waterAlbedo);
        }

        // Exact shared TERRENO Volumetric Sea-of-Clouds + Rayleigh/Mie Aerial Perspective
        col = applyTerrenoAtmosphere(col, vWorldPos, cameraPosition);

        // Razor-natural shoreline feathering right where water meets soil/cobbles
        float shoreAlpha = smoothstep(0.01, 0.52, depth);
        float alpha = shoreAlpha * edgeMask * basinFade * mix(0.68, uMaxOpacity, smoothstep(0.25, 3.5, depth));
        if (alpha < 0.02) discard;

        gl_FragColor = vec4(col, alpha);
        #include <logdepthbuf_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function createGeothermalVaporMaterial(atmoUniforms) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      ...atmoUniforms,
      uColor: { value: new THREE.Color(0.92, 0.94, 0.95) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      #ifdef USE_LOGDEPTHBUF
        varying float vFragDepth;
        varying float vIsPerspective;
      #endif
      uniform float uTime;
      uniform vec3 uPlayerBubbleCenter;
      uniform float uAnimBubbleHalf;
      void main() {
        vUv = uv;
        vec4 wpBase = modelMatrix * vec4(position, 1.0);
        vec3 dBub = abs(wpBase.xyz - uPlayerBubbleCenter);
        float in6m = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBub.x, dBub.y), dBub.z));
        vec3 p = position;
        // Strict 6m player-bubble dynamic animation gating (amplitude-scaled, zero phase wall!)
        p.x += sin(uv.y * 3.8 + uTime * 0.75) * 1.4 * uv.y * in6m;
        p.z += cos(uv.y * 3.2 - uTime * 0.62) * 1.1 * uv.y * in6m;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #ifdef USE_LOGDEPTHBUF
          vFragDepth = 1.0 + gl_Position.w;
          vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
        #endif
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColor;
      ${TERRENO_ATMO_UNIFORMS_GLSL}
      ${TERRENO_ATMO_FUNCTIONS_GLSL}
      void main() {
        vec2 c = vUv * 2.0 - 1.0;
        float rad2 = dot(c, c);
        if (rad2 >= 0.999) discard;
        // Strict quadratic radial fade -> ZERO quad edges ever visible!
        float softDisk = pow(max(1.0 - rad2, 1e-4), 2.4);
        vec3 dBub = abs(vWorldPos - uPlayerBubbleCenter);
        float in6m = 1.0 - smoothstep(uAnimBubbleHalf - 0.35, uAnimBubbleHalf, max(max(dBub.x, dBub.y), dBub.z));
        float wispStatic = 0.5 + 0.5 * sin(vUv.x * 6.0) * cos(vUv.y * 5.0);
        float wispAnim = 0.5 + 0.5 * sin(vUv.x * 6.0 + uTime * 0.65) * cos(vUv.y * 5.0 - uTime * 0.95);
        float wisp = mix(wispStatic, wispAnim, in6m);
        float a = softDisk * (0.35 + 0.65 * wisp) * 0.16;
        if (a < 0.008) discard;
        // Physically modulate vapor brightness by sun & hemisphere sky (no glowing white steam at night!)
        vec3 vaporLight = uSunColor * (uSunIntensity * 0.34) + uHemiSkyColor * (uHemiIntensity * 0.78) + vec3(0.03);
        vec3 col = applyTerrenoAtmosphere(uColor * vaporLight, vWorldPos, cameraPosition);
        gl_FragColor = vec4(col, a);
        #include <logdepthbuf_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export function createTerrenoNaturalLocations(geomorph, atmoUniforms) {
  const root = new THREE.Group();
  root.name = 'TERRENO_NaturalBasinWaters';

  const geoState = geomorph.geologyState || {};
  const waterBasins = geoState.emergentWaterBasins || [];
  // Filter out any subterranean sites just in case legacy metadata slips through
  const vaporSites = (geoState.emergentVaporSites || []).filter(
    (v) => v && !v.isSubterranean && !(typeof v.kind === 'string' && v.kind.startsWith('sub_')),
  );

  // Lazy-compiled shared physical water palettes keyed by real hydrological lake genesis (0ms boot cost!)
  const WATER_PALETTES = {
    caldera: { deepCol: new THREE.Color(0.02, 0.10, 0.28), shallowCol: new THREE.Color(0.10, 0.34, 0.50), absorb: new THREE.Vector3(0.62, 0.24, 0.14), maxOpacity: 0.96 },
    tarn:    { deepCol: new THREE.Color(0.04, 0.28, 0.38), shallowCol: new THREE.Color(0.22, 0.60, 0.64), absorb: new THREE.Vector3(0.82, 0.24, 0.20), maxOpacity: 0.94 },
    maar:    { deepCol: new THREE.Color(0.02, 0.15, 0.22), shallowCol: new THREE.Color(0.10, 0.34, 0.36), absorb: new THREE.Vector3(0.76, 0.30, 0.24), maxOpacity: 0.95 },
    oxbow:   { deepCol: new THREE.Color(0.05, 0.18, 0.17), shallowCol: new THREE.Color(0.18, 0.36, 0.30), absorb: new THREE.Vector3(0.95, 0.42, 0.38), maxOpacity: 0.93 },
    dammed:  { deepCol: new THREE.Color(0.03, 0.20, 0.26), shallowCol: new THREE.Color(0.16, 0.48, 0.48), absorb: new THREE.Vector3(0.84, 0.28, 0.26), maxOpacity: 0.94 },
    kettle:  { deepCol: new THREE.Color(0.04, 0.16, 0.18), shallowCol: new THREE.Color(0.15, 0.36, 0.34), absorb: new THREE.Vector3(0.90, 0.38, 0.34), maxOpacity: 0.92 },
    bog:     { deepCol: new THREE.Color(0.06, 0.12, 0.10), shallowCol: new THREE.Color(0.18, 0.26, 0.20), absorb: new THREE.Vector3(1.15, 0.65, 0.58), maxOpacity: 0.90 },
    oasis:   { deepCol: new THREE.Color(0.03, 0.34, 0.36), shallowCol: new THREE.Color(0.18, 0.70, 0.62), absorb: new THREE.Vector3(0.88, 0.22, 0.24), maxOpacity: 0.95 },
    alkali:  { deepCol: new THREE.Color(0.05, 0.30, 0.44), shallowCol: new THREE.Color(0.32, 0.68, 0.72), absorb: new THREE.Vector3(0.74, 0.22, 0.18), maxOpacity: 0.96 },
  };
  const waterMats = {};
  function getWaterMat(kind) {
    const key = WATER_PALETTES[kind] ? kind : 'dammed';
    if (!waterMats[key]) {
      waterMats[key] = createTerrainClippedBasinWaterMaterial(geomorph, atmoUniforms, WATER_PALETTES[key]);
    }
    return waterMats[key];
  }

  let vaporMat = null;
  let sharedVaporGeo = null;
  function getVaporMat() {
    if (!vaporMat) vaporMat = createGeothermalVaporMaterial(atmoUniforms);
    return vaporMat;
  }
  function getSharedVaporGeo() {
    if (!sharedVaporGeo) sharedVaporGeo = new THREE.PlaneGeometry(34, 14, 2, 2);
    return sharedVaporGeo;
  }

  const getGround = (wx, wz) => (
    typeof geomorph.getTerrainHeightAt === 'function'
      ? geomorph.getTerrainHeightAt(wx, wz)
      : geomorph.getHeightAt(wx, wz)
  );

  // Lazy visibility entries — build geometry + shader ONLY when player approaches within range!
  const visEntries = [];
  for (let i = 0; i < waterBasins.length; i++) {
    const b = waterBasins[i];
    const maxVisDist = Math.min(3400, Math.max(2000, Math.hypot(b.spanX, b.spanZ) * 4.2));
    visEntries.push({
      type: 'water',
      data: b,
      x: b.cx,
      z: b.cz,
      maxVisDist2: maxVisDist * maxVisDist,
      obj: null,
      geo: null,
    });
  }
  for (let i = 0; i < vaporSites.length; i++) {
    const v = vaporSites[i];
    visEntries.push({
      type: 'vapor',
      data: v,
      idx: i,
      x: v.x,
      z: v.z,
      maxVisDist2: 2400 * 2400,
      obj: null,
      geo: null,
    });
  }

  function ensureEntryBuilt(e) {
    if (e.obj) return e.obj;
    if (e.type === 'water') {
      const b = e.data;
      const mat = getWaterMat(b.lakeKind);
      const segsX = Math.max(8, Math.min(28, Math.round(b.spanX / 50)));
      const segsZ = Math.max(8, Math.min(28, Math.round(b.spanZ / 50)));
      const geo = new THREE.PlaneGeometry(b.spanX, b.spanZ, segsX, segsZ);
      geo.rotateX(-Math.PI * 0.5);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `NATURAL_WATER_${b.id}`;
      mesh.position.set(b.cx, b.waterY, b.cz);
      mesh.renderOrder = 3;
      root.add(mesh);
      mesh.updateMatrixWorld(true);
      e.obj = mesh;
      e.geo = geo;
      return mesh;
    }
    const v = e.data;
    const g = new THREE.Group();
    g.name = `GEOTHERMAL_VAPOR_${v.id}`;
    const mat = getVaporMat();
    const planeGeo = getSharedVaporGeo();
    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI + (e.idx * 0.7);
      const ox = Math.cos(ang) * (v.radius * 0.22);
      const oz = Math.sin(ang) * (v.radius * 0.22);
      const wy = getGround(v.x + ox, v.z + oz);
      const plane = new THREE.Mesh(planeGeo, mat);
      plane.position.set(v.x + ox, wy + 5.2, v.z + oz);
      plane.rotation.y = ang;
      plane.renderOrder = 5;
      g.add(plane);
    }
    root.add(g);
    g.updateMatrixWorld(true);
    e.obj = g;
    return g;
  }

  let warmupGeo = null;
  let warmupMeshes = null;
  function getWarmupMeshes() {
    if (!warmupMeshes) {
      warmupGeo = new THREE.PlaneGeometry(0.01, 0.01, 1, 1);
      const wmWater = new THREE.Mesh(warmupGeo, getWaterMat('dammed'));
      wmWater.name = 'WARMUP_NATURAL_WATER';
      wmWater.visible = false;
      const wmVapor = new THREE.Mesh(warmupGeo, getVaporMat());
      wmVapor.name = 'WARMUP_GEOTHERMAL_VAPOR';
      wmVapor.visible = false;
      warmupMeshes = [wmWater, wmVapor];
    }
    return warmupMeshes;
  }

  function update(cameraPos, forceSync = false) {
    if (!cameraPos || !Number.isFinite(cameraPos.x) || !Number.isFinite(cameraPos.z)) return;
    let builtThisFrame = 0;
    for (let i = 0; i < visEntries.length; i++) {
      const e = visEntries[i];
      const dx = cameraPos.x - e.x;
      const dz = cameraPos.z - e.z;
      const inRange = (dx * dx + dz * dz) < e.maxVisDist2;
      if (inRange) {
        if (!e.obj) {
          if (!forceSync && builtThisFrame >= 1) continue;
          ensureEntryBuilt(e);
          builtThisFrame++;
        }
        e.obj.visible = true;
      } else if (e.obj) {
        e.obj.visible = false;
      }
    }
  }

  function dispose() {
    for (let i = 0; i < visEntries.length; i++) {
      if (visEntries[i].geo) {
        visEntries[i].geo.dispose();
        visEntries[i].geo = null;
      }
      visEntries[i].obj = null;
    }
    if (sharedVaporGeo) {
      sharedVaporGeo.dispose();
      sharedVaporGeo = null;
    }
    if (warmupGeo) {
      warmupGeo.dispose();
      warmupGeo = null;
    }
    warmupMeshes = null;
    for (const key in waterMats) {
      if (waterMats[key]) waterMats[key].dispose();
      delete waterMats[key];
    }
    if (vaporMat) {
      vaporMat.dispose();
      vaporMat = null;
    }
    root.clear();
  }

  return {
    group: root,
    locations: GEOLOGY_PROCESS_CATALOG_230,
    waterBasins,
    vaporSites,
    update,
    getWarmupMeshes,
    dispose,
    getStats: () => ({
      totalLandforms: GEOLOGY_PROCESS_CATALOG_230.length,
      newLandformsV5: GEOLOGY_PROCESS_CATALOG_230.filter((l) => l.isNewV5).length,
      newLandformsV6: GEOLOGY_PROCESS_CATALOG_230.filter((l) => l.isNewV6).length,
      newLandformsV7: GEOLOGY_PROCESS_CATALOG_230.filter((l) => l.isNewV7).length,
      newLandformsV8: GEOLOGY_PROCESS_CATALOG_230.filter((l) => l.isNewV8).length,
      newLandformsV9: GEOLOGY_PROCESS_CATALOG_230.filter((l) => l.isNewV9).length,
      curatedWorldLocations: (geoState.curatedWorldLocations || []).length,
      activeProcessCount: geoState.activeProcessCount || 0,
      multiOccurrenceFeatures: (geoState.features || []).length,
      naturalWaterBasins: waterBasins.length,
      geothermalVaporSites: vaporSites.length,
      primitivePropsCount: 0,
    }),
  };
}

