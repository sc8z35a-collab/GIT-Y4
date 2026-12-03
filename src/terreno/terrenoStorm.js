import * as THREE from 'three';
import { TERRENO_WORLD, evalMainRiver } from './terrenoConfig.js';

/**
 * TERRENO Severe Mountain Storm, Catastrophic Flash-Flood, Dynamic Landslide & Hydroplaning Engine.
 *   - 3,600-streak GPU diagonal wind-driven torrential rain curtain (1 draw call, zero GC)
 *   - Dynamic sky darkening, fierce wind gusts, multi-flicker volumetric lightning flashes & thunder callback
 *   - Massive 19km river flash-flooding (+7.5m water surge inundating low banks & valley roads!)
 *   - 8 active mountain landslide zones spawning tumbling debris plumes + real physical 3D mud/boulder mounds
 *   - Real surface traction/grip degradation (0.96 dry -> 0.18..0.34 storm mud/flood hydroplaning!)
 */

export const LANDSLIDE_SITES = [
  { id: 'ls_1', x: -185, z:  -430,  radius: 11.5, peakH: 1.05, slopeDirX: 0.85,  slopeDirZ: 0.25 },
  { id: 'ls_2', x: -185, z: -1260,  radius: 12.0, peakH: 1.15, slopeDirX: 0.88,  slopeDirZ: -0.20 },
  { id: 'ls_3', x: -685, z: -5560,  radius: 12.5, peakH: 1.20, slopeDirX: 0.76,  slopeDirZ: 0.42 },
  { id: 'ls_4', x:  435, z: -16510, radius: 12.5, peakH: 1.20, slopeDirX: -0.82, slopeDirZ: 0.30 },
  { id: 'ls_5', x:  425, z:   850,  radius: 11.5, peakH: 1.05, slopeDirX: 0.90,  slopeDirZ: 0.15 },
  { id: 'ls_6', x:  250, z:  3210,  radius: 12.0, peakH: 1.15, slopeDirX: 0.86,  slopeDirZ: 0.22 },
  { id: 'ls_7', x: -290, z:  5810,  radius: 12.5, peakH: 1.20, slopeDirX: 0.80,  slopeDirZ: -0.32 },
  { id: 'ls_8', x: -1290, z: 14810, radius: 13.0, peakH: 1.25, slopeDirX: 0.84,  slopeDirZ: 0.28 },
];

const RAIN_VERT = /* glsl */ `
  attribute vec3 aSeed;   // x, y, z normalized wrap coords [0..1]
  attribute vec2 aQuad;   // corner (-1..+1, 0..1)

  uniform vec3 uCamPos;
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uWind;
  uniform vec2 uWindOffset; // incrementally integrated wind displacement mod box.xz (prevents Mach-speed gust sweep!)

  varying float vAlpha;
  #ifdef USE_LOGDEPTHBUF
    varying float vFragDepth;
    varying float vIsPerspective;
  #endif

  void main() {
    if (uIntensity < 0.02) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vAlpha = 0.0;
      #ifdef USE_LOGDEPTHBUF
        vFragDepth = 1.0 + gl_Position.w;
        vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
      #endif
      return;
    }

    // Strict 6m × 6m × 6m dynamic rain bubble around player!
    vec3 box = vec3(6.0, 6.0, 6.0);
    float fallSpeed = 24.0 + aSeed.x * 9.0;
    vec3 worldOffset = vec3(
      fract(aSeed.x + uWindOffset.x / box.x - uCamPos.x / box.x) - 0.5,
      fract(aSeed.y - (fallSpeed * uTime) / box.y - uCamPos.y / box.y) - 0.5,
      fract(aSeed.z + uWindOffset.y / box.z - uCamPos.z / box.z) - 0.5
    ) * box;

    vec3 basePos = uCamPos + worldOffset;
    // Raindrop velocity vector (diagonal howling storm streaks!) with zero-length / collinear NaN guards!
    vec3 velRaw = vec3(uWind.x, -fallSpeed, uWind.z);
    vec3 vel = velRaw / max(length(velRaw), 1e-4);
    vec3 toCamRaw = uCamPos - basePos;
    vec3 toCam = toCamRaw / max(length(toCamRaw), 1e-4);
    vec3 rightRaw = cross(vel, toCam);
    float rLen = length(rightRaw);
    vec3 right = rLen > 1e-4 ? (rightRaw / rLen) : vec3(1.0, 0.0, 0.0);

    float streakLen = (0.32 + uIntensity * 0.32) * (0.7 + aSeed.z * 0.6);
    float streakW = 0.008 + uIntensity * 0.005;
    vec3 pos = basePos + right * (aQuad.x * streakW) + vel * (aQuad.y * streakLen);

    float dist = length(worldOffset);
    float distFade = (1.0 - smoothstep(2.2, 3.0, max(max(abs(worldOffset.x), abs(worldOffset.y)), abs(worldOffset.z)))) * smoothstep(0.45, 1.0, dist);
    vAlpha = distFade * uIntensity * (1.0 - abs(aQuad.y - 0.5) * 1.4) * 0.52;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    #ifdef USE_LOGDEPTHBUF
      vFragDepth = 1.0 + gl_Position.w;
      vIsPerspective = float( projectionMatrix[ 2 ][ 3 ] == - 1.0 );
    #endif
  }
`;

const RAIN_FRAG = /* glsl */ `
  precision highp float;
  uniform float uLightning;
  varying float vAlpha;
  #include <logdepthbuf_pars_fragment>
  void main() {
    if (vAlpha < 0.01) discard;
    vec3 col = mix(vec3(0.68, 0.76, 0.86), vec3(0.96, 0.98, 1.0), clamp(uLightning, 0.0, 1.0));
    gl_FragColor = vec4(col, vAlpha);
    #include <logdepthbuf_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buildRainMesh(count = 3600) {
  const verts = count * 4;
  const tris = count * 2;
  const positions = new Float32Array(verts * 3);
  const seeds = new Float32Array(verts * 3);
  const quads = new Float32Array(verts * 2);
  const indices = new Uint32Array(tris * 3);

  let s = 918273;
  const rng = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296.0;
  };

  const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
  for (let i = 0; i < count; i++) {
    const sx = rng(), sy = rng(), sz = rng();
    const v0 = i * 4;
    for (let k = 0; k < 4; k++) {
      const vi = v0 + k;
      seeds[vi * 3] = sx;
      seeds[vi * 3 + 1] = sy;
      seeds[vi * 3 + 2] = sz;
      quads[vi * 2] = corners[k][0];
      quads[vi * 2 + 1] = corners[k][1];
    }
    const i0 = i * 6;
    indices[i0] = v0;
    indices[i0 + 1] = v0 + 1;
    indices[i0 + 2] = v0 + 2;
    indices[i0 + 3] = v0;
    indices[i0 + 4] = v0 + 2;
    indices[i0 + 5] = v0 + 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aQuad', new THREE.BufferAttribute(quads, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: RAIN_VERT,
    fragmentShader: RAIN_FRAG,
    uniforms: {
      uCamPos: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uWind: { value: new THREE.Vector3(-9.5, 0, 5.2) },
      uWindOffset: { value: new THREE.Vector2(0, 0) },
      uLightning: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 25;
  return { mesh, geo, mat };
}

export function createTerrenoStorm(geomorph, water, atmoUniforms) {
  const group = new THREE.Group();
  group.name = 'TERRENO_SevereStormSystem';
  group.visible = false;

  // 1. GPU Diagonal Torrential Rain Curtain
  const rain = buildRainMesh(3600);
  group.add(rain.mesh);

  // 2. 8 Dynamic 3D Landslide Mounds, Fallen Granite Boulders, & Active Tumbling Rock Debris!
  const mudMat = new THREE.MeshStandardMaterial({ color: 0x3b2d22, roughness: 0.72, metalness: 0.08 });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x52565c, roughness: 0.84, metalness: 0.06 });
  // Share ONE unit dodecahedron across all 96 landslide debris meshes (prevents 96 duplicate GPU VBOs!)
  const unitRockGeo = new THREE.DodecahedronGeometry(1.0, 0);
  const moundGeos = [];
  const landslides = [];

  LANDSLIDE_SITES.forEach((site, idx) => {
    const baseY = geomorph.getHeightAt(site.x, site.z);
    // Compute true local downhill direction from real terrain normal (prevents boulders rolling uphill!)
    let sdx = site.slopeDirX;
    let sdz = site.slopeDirZ;
    if (typeof geomorph.getNormalAt === 'function') {
      const nrm = geomorph.getNormalAt(site.x, site.z, 6.0);
      const horizLen = Math.hypot(nrm.x, nrm.z);
      if (horizLen > 0.05) {
        sdx = nrm.x / horizLen;
        sdz = nrm.z / horizLen;
      } else {
        const dLen = Math.hypot(sdx, sdz) || 1.0;
        sdx /= dLen; sdz /= dLen;
      }
    }

    const lsGroup = new THREE.Group();
    lsGroup.position.set(site.x, baseY, site.z);
    lsGroup.visible = false;
    group.add(lsGroup);

    // Sculpted wet mudslide lobe conformed vertex-by-vertex to real sloped terrain (ZERO downhill floating / uphill burial!)
    const moundGeo = new THREE.ConeGeometry(site.radius * 0.92, site.peakH * 2.0, 18, 2);
    const pos = moundGeo.attributes.position;
    const invConeH = 1.0 / Math.max(0.01, site.peakH * 2.0);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const uH = Math.max(0.0, Math.min(1.0, py * invConeH + 0.5));
      const hLocal = geomorph.getHeightAt(site.x + px, site.z + pz) - baseY;
      const n = Math.sin(px * 0.55 + idx) * Math.cos(pz * 0.48 - idx * 2) * 0.20;
      pos.setY(i, hLocal - 0.35 + uH * (site.peakH * 1.15 + 0.35) + n * uH);
    }
    moundGeo.computeVertexNormals();
    moundGeos.push(moundGeo);
    const mound = new THREE.Mesh(moundGeo, mudMat);
    mound.receiveShadow = true;
    lsGroup.add(mound);

    // 7 Fallen jagged granite boulders resting on the terrain-conformed mudslide lobe (with real dynamic colliders!)
    const colliders = [];
    const tumblingRocks = [];
    for (let b = 0; b < 7; b++) {
      const ang = (b / 7) * Math.PI * 2 + idx * 0.7;
      const dist = (0.18 + ((b * 37) % 10) * 0.06) * site.radius;
      const bx = Math.cos(ang) * dist;
      const bz = Math.sin(ang) * dist;
      const br = 0.65 + (b % 3) * 0.42;
      const bMesh = new THREE.Mesh(unitRockGeo, rockMat);
      const bGroundLocal = geomorph.getHeightAt(site.x + bx, site.z + bz) - baseY;
      const localH = Math.max(0.05, site.peakH * (1 - dist / site.radius));
      bMesh.position.set(bx, bGroundLocal + localH * 0.65 + br * 0.25, bz);
      bMesh.rotation.set(b * 0.8, b * 1.3, b * 0.5);
      bMesh.scale.set(br * 1.15, br * 0.78, br * 0.95);
      lsGroup.add(bMesh);
      colliders.push({
        x: site.x + bx,
        z: site.z + bz,
        r: br * 0.85,
        kind: 'landslide_rock',
        height: br * 1.15,
        isLandslide: true,
      });
    }

    // 5 animated tumbling debris boulders parented directly to root group with uniform scale (ZERO parent non-uniform shear!)
    for (let t = 0; t < 5; t++) {
      const trRad = 0.42 + (t % 2) * 0.24;
      const tr = new THREE.Mesh(unitRockGeo, rockMat);
      tr.scale.set(trRad, trRad, trRad);
      tr.visible = false;
      group.add(tr);
      tumblingRocks.push({ mesh: tr, rad: trRad, phase: t * 0.2, offsetSide: (t - 2) * 2.4, lastCyc: t * 0.2 });
    }

    landslides.push({
      ...site,
      slopeDirX: sdx,
      slopeDirZ: sdz,
      baseY,
      group: lsGroup,
      colliders,
      tumblingRocks,
      progress: 0.0, // 0 = dormant, 1 = fully slumped mudslide blocking slope
    });
  });

  // 3. Lightning Bolt Visual Flash Sheet in Distance
  const boltGeo = new THREE.BufferGeometry();
  const boltVerts = new Float32Array(12 * 3);
  boltGeo.setAttribute('position', new THREE.BufferAttribute(boltVerts, 3));
  const boltMat = new THREE.LineBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.0 });
  const boltLine = new THREE.Line(boltGeo, boltMat);
  boltLine.frustumCulled = false;
  group.add(boltLine);

  // Baseline calm atmosphere snapshot (synced on setTimeOfDay via captureBaseAtmosphere!)
  const calmSnap = {
    sunIntensity: atmoUniforms.uSunIntensity.value,
    hemiIntensity: atmoUniforms.uHemiIntensity.value,
    skyZenith: atmoUniforms.uSkyZenith.value.clone(),
    skyHorizon: atmoUniforms.uSkyHorizon.value.clone(),
    skyGlow: atmoUniforms.uSkyGlow.value.clone(),
    valleyFogColor: atmoUniforms.uValleyFogColor.value.clone(),
    aerialFogColor: atmoUniforms.uAerialFogColor.value.clone(),
    valleyFogDensity: atmoUniforms.uValleyFogDensity.value,
    aerialDensity: atmoUniforms.uAerialDensity.value,
    cloudBrightness: atmoUniforms.uCloudBrightness.value,
  };

  function captureBaseAtmosphere() {
    calmSnap.sunIntensity = atmoUniforms.uSunIntensity.value;
    calmSnap.hemiIntensity = atmoUniforms.uHemiIntensity.value;
    calmSnap.skyZenith.copy(atmoUniforms.uSkyZenith.value);
    calmSnap.skyHorizon.copy(atmoUniforms.uSkyHorizon.value);
    calmSnap.skyGlow.copy(atmoUniforms.uSkyGlow.value);
    calmSnap.valleyFogColor.copy(atmoUniforms.uValleyFogColor.value);
    calmSnap.aerialFogColor.copy(atmoUniforms.uAerialFogColor.value);
    calmSnap.valleyFogDensity = atmoUniforms.uValleyFogDensity.value;
    calmSnap.aerialDensity = atmoUniforms.uAerialDensity.value;
    calmSnap.cloudBrightness = atmoUniforms.uCloudBrightness.value;
  }

  let stormEnabled = false;
  let intensity = 0.0;       // 0..1 smooth storm severity
  let floodRise = 0.0;       // 0..7.5 m river water surge
  let lightningFlash = 0.0;
  let nextLightningTimer = 2.8;
  let thunderCallback = null;
  let rainWindOffX = 0.0;
  let rainWindOffZ = 0.0;
  const windVec = new THREE.Vector3(0.0, 0.0, 0.0);

  function triggerLightning(camPos) {
    if (!camPos || !Number.isFinite(camPos.x) || !Number.isFinite(camPos.z)) return;
    lightningFlash = 1.0;
    const ang = Math.random() * Math.PI * 2;
    const dist = 160 + Math.random() * 480;
    const bx = camPos.x + Math.cos(ang) * dist;
    const bz = camPos.z + Math.sin(ang) * dist;
    const groundY = geomorph.getHeightAt(bx, bz);
    const arr = boltGeo.attributes.position.array;
    for (let i = 0; i < 12; i++) {
      const f = i / 11;
      const jitter = (1 - f) * 18;
      arr[i * 3] = bx + (Math.random() - 0.5) * jitter;
      arr[i * 3 + 1] = groundY + (1 - f) * 420;
      arr[i * 3 + 2] = bz + (Math.random() - 0.5) * jitter;
    }
    boltGeo.attributes.position.needsUpdate = true;
    if (thunderCallback) thunderCallback(dist);
  }

  const stormSkyZenith = new THREE.Color(0.035, 0.055, 0.088);
  const stormSkyHorizon = new THREE.Color(0.14, 0.19, 0.24);
  const stormSkyGlow = new THREE.Color(0.24, 0.30, 0.36);
  const stormValleyFog = new THREE.Color(0.16, 0.20, 0.24);
  const stormAerialFog = new THREE.Color(0.13, 0.18, 0.23);

  function _lerpColorOrVec(dst, a, b, t) {
    if (dst.lerpColors) {
      dst.lerpColors(a, b, t);
    } else if (dst.lerpVectors) {
      dst.lerpVectors(a, b, t);
    }
  }

  function _applyStormAtmosphere() {
    const s = intensity;
    const flashBoost = lightningFlash * 2.4;
    atmoUniforms.uSunIntensity.value = calmSnap.sunIntensity * (1.0 - s * 0.72) + flashBoost;
    atmoUniforms.uHemiIntensity.value = calmSnap.hemiIntensity * (1.0 - s * 0.42) + flashBoost * 0.45;
    _lerpColorOrVec(atmoUniforms.uSkyZenith.value, calmSnap.skyZenith, stormSkyZenith, s);
    _lerpColorOrVec(atmoUniforms.uSkyHorizon.value, calmSnap.skyHorizon, stormSkyHorizon, s);
    _lerpColorOrVec(atmoUniforms.uSkyGlow.value, calmSnap.skyGlow, stormSkyGlow, s);
    _lerpColorOrVec(atmoUniforms.uValleyFogColor.value, calmSnap.valleyFogColor, stormValleyFog, s);
    _lerpColorOrVec(atmoUniforms.uAerialFogColor.value, calmSnap.aerialFogColor, stormAerialFog, s);
    atmoUniforms.uValleyFogDensity.value = calmSnap.valleyFogDensity + s * 0.0022;
    atmoUniforms.uAerialDensity.value = calmSnap.aerialDensity + s * 0.00055;
    atmoUniforms.uCloudBrightness.value = calmSnap.cloudBrightness * (1.0 - s * 0.68) + flashBoost * 0.3;
  }

  // Smoothly layers storm darkening, dense fog, and lightning ON TOP of weather-modulated atmosphere (ZERO binary flashes!)
  function applyOverlayAtmosphere() {
    const s = intensity;
    const flashBoost = lightningFlash * 2.4;
    if (s <= 1e-4 && flashBoost <= 1e-4) return;
    atmoUniforms.uSunIntensity.value = atmoUniforms.uSunIntensity.value * (1.0 - s * 0.72) + flashBoost;
    atmoUniforms.uHemiIntensity.value = atmoUniforms.uHemiIntensity.value * (1.0 - s * 0.42) + flashBoost * 0.45;
    _lerpColorOrVec(atmoUniforms.uSkyZenith.value, atmoUniforms.uSkyZenith.value, stormSkyZenith, s);
    _lerpColorOrVec(atmoUniforms.uSkyHorizon.value, atmoUniforms.uSkyHorizon.value, stormSkyHorizon, s);
    _lerpColorOrVec(atmoUniforms.uSkyGlow.value, atmoUniforms.uSkyGlow.value, stormSkyGlow, s);
    _lerpColorOrVec(atmoUniforms.uValleyFogColor.value, atmoUniforms.uValleyFogColor.value, stormValleyFog, s);
    _lerpColorOrVec(atmoUniforms.uAerialFogColor.value, atmoUniforms.uAerialFogColor.value, stormAerialFog, s);
    atmoUniforms.uValleyFogDensity.value += s * 0.0022;
    atmoUniforms.uAerialDensity.value += s * 0.00055;
    atmoUniforms.uCloudBrightness.value = atmoUniforms.uCloudBrightness.value * (1.0 - s * 0.68) + flashBoost * 0.3;
  }

  let anyActiveLandslide = false;
  const ZERO_LANDSLIDE = Object.freeze({ heightAdd: 0, mudFactor: 0 });

  function setStormEnabled(enabled, instant = false) {
    stormEnabled = Boolean(enabled);
    if (instant) {
      intensity = stormEnabled ? 1.0 : 0.0;
      floodRise = stormEnabled ? 7.5 : 0.0;
      lightningFlash = 0.0;
      boltMat.opacity = 0.0;
      windVec.set(stormEnabled ? -11.5 : 0.0, 0.0, stormEnabled ? 6.2 : 0.0);
      anyActiveLandslide = stormEnabled;
      group.visible = stormEnabled;
      rain.mat.uniforms.uIntensity.value = intensity;
      rain.mat.uniforms.uLightning.value = 0.0;
      landslides.forEach((ls) => {
        ls.progress = stormEnabled ? 1.0 : 0.0;
        ls.group.visible = stormEnabled;
        ls.group.position.y = ls.baseY - (1.0 - ls.progress) * (ls.peakH + 1.45);
        for (let t = 0; t < ls.tumblingRocks.length; t++) {
          ls.tumblingRocks[t].mesh.visible = false;
        }
      });
      if (water && water.setFlood) water.setFlood(floodRise, intensity);
      _applyStormAtmosphere();
    }
    return stormEnabled;
  }

  function update(cameraPos, dt, elapsed, freezingLocalY = 1e6) {
    const safeDt = Number.isFinite(dt) ? Math.max(0.0, Math.min(0.1, dt)) : 0.016;
    const safeElapsed = Number.isFinite(elapsed) ? elapsed : 0.0;
    const targetI = stormEnabled ? 1.0 : 0.0;
    if (Math.abs(intensity - targetI) > 0.001) {
      intensity += (targetI - intensity) * Math.min(1, safeDt * (stormEnabled ? 0.55 : 0.85));
      if (Math.abs(intensity - targetI) < 0.004) intensity = targetI;
    }

    // Keep stepping until floodRise, landslides, AND lightning ALL fully decay to zero (prevents permanent +1.05m flood!)
    const stillActive = stormEnabled || intensity > 0.005 || floodRise > 0.005 || anyActiveLandslide || lightningFlash > 0.001;
    if (!stillActive) {
      if (group.visible || floodRise !== 0 || intensity !== 0 || lightningFlash !== 0 || windVec.lengthSq() > 0) {
        intensity = 0.0;
        floodRise = 0.0;
        lightningFlash = 0.0;
        boltMat.opacity = 0.0;
        windVec.set(0.0, 0.0, 0.0);
        anyActiveLandslide = false;
        group.visible = false;
        rain.mat.uniforms.uIntensity.value = 0.0;
        rain.mat.uniforms.uLightning.value = 0.0;
        for (let i = 0; i < landslides.length; i++) {
          const ls = landslides[i];
          ls.progress = 0.0;
          ls.group.visible = false;
          for (let t = 0; t < ls.tumblingRocks.length; t++) ls.tumblingRocks[t].mesh.visible = false;
        }
        if (water && water.setFlood) water.setFlood(0.0, 0.0);
        _applyStormAtmosphere();
      }
      return;
    }
    group.visible = true;

    // Floodwater rises dramatically up to +7.5m during extreme storm and drains cleanly back to 0.0m!
    const targetFlood = intensity * 7.5;
    floodRise += (targetFlood - floodRise) * Math.min(1, safeDt * (stormEnabled ? 0.42 : 0.85));
    if (!stormEnabled && floodRise < 0.008) floodRise = 0.0;
    if (water && water.setFlood) {
      water.setFlood(floodRise, intensity);
    }

    // Howling shifting storm wind gusts + smooth incremental wrap advection (zero Mach-speed sweep!)
    const gust = 1.0 + Math.sin(safeElapsed * 1.4) * 0.35 + Math.cos(safeElapsed * 3.1) * 0.20;
    windVec.set(-11.5 * intensity * gust, 0, 6.2 * intensity * gust);
    rainWindOffX = (rainWindOffX + windVec.x * safeDt) % 6.0;
    rainWindOffZ = (rainWindOffZ + windVec.z * safeDt) % 6.0;

    // Lightning cadence & decay
    if (intensity > 0.45 && cameraPos) {
      nextLightningTimer -= safeDt;
      if (nextLightningTimer <= 0) {
        triggerLightning(cameraPos);
        nextLightningTimer = 4.2 + Math.random() * 7.5;
      }
    }
    lightningFlash = Math.max(0, lightningFlash - safeDt * 4.2);
    boltMat.opacity = lightningFlash > 0.2 ? lightningFlash * 0.95 : 0.0;

    // Rain shader uniforms — smoothly hand off liquid storm rain to alpine snow above freezing level!
    let liquidRainScale = 1.0;
    if (cameraPos && Number.isFinite(cameraPos.x) && Number.isFinite(cameraPos.y) && Number.isFinite(cameraPos.z)) {
      rain.mat.uniforms.uCamPos.value.copy(cameraPos);
      if (Number.isFinite(freezingLocalY) && cameraPos.y > freezingLocalY - 35.0) {
        const ft = Math.max(0.0, Math.min(1.0, (cameraPos.y - (freezingLocalY - 35.0)) / 50.0));
        liquidRainScale = 1.0 - ft * ft * (3.0 - 2.0 * ft);
      }
    }
    rain.mat.uniforms.uTime.value = safeElapsed;
    rain.mat.uniforms.uIntensity.value = intensity * liquidRainScale;
    rain.mat.uniforms.uWind.value.copy(windVec);
    rain.mat.uniforms.uWindOffset.value.set(rainWindOffX, rainWindOffZ);
    rain.mat.uniforms.uLightning.value = lightningFlash;

    // Landslide slump progression (vertical terrain-conformed shift, NEVER non-uniform scale.y!) & live debris
    const bub = atmoUniforms && atmoUniforms.uPlayerBubbleCenter ? atmoUniforms.uPlayerBubbleCenter.value : cameraPos;
    let activeLs = false;
    for (let i = 0; i < landslides.length; i++) {
      const ls = landslides[i];
      const targetP = intensity > 0.25 ? Math.min(1.0, (intensity - 0.25) / 0.55) : 0.0;
      ls.progress += (targetP - ls.progress) * Math.min(1, safeDt * (stormEnabled ? 0.45 : 0.85));
      if (!stormEnabled && ls.progress < 0.008) ls.progress = 0.0;
      const isVis = ls.progress > 0.02;
      if (isVis) activeLs = true;
      ls.group.visible = isVis;
      if (isVis) {
        ls.group.position.y = ls.baseY - (1.0 - ls.progress) * (ls.peakH + 1.45);
        const nearLs = cameraPos
          && Math.abs(ls.x - cameraPos.x) <= 26.0 + ls.radius
          && Math.abs(ls.z - cameraPos.z) <= 26.0 + ls.radius;
        for (let t = 0; t < ls.tumblingRocks.length; t++) {
          const tr = ls.tumblingRocks[t];
          if (!nearLs || intensity <= 0.35) {
            tr.mesh.visible = false;
            continue;
          }
          // Compute world-space boulder position; incrementally advance ONLY inside 3D 6m player bubble (ZERO jump!)
          const upDist0 = (1.0 - tr.lastCyc) * 18.0;
          const downDist0 = tr.lastCyc * ls.radius * 0.9;
          const ox0 = -ls.slopeDirX * upDist0 + ls.slopeDirX * downDist0 - ls.slopeDirZ * tr.offsetSide;
          const oz0 = -ls.slopeDirZ * upDist0 + ls.slopeDirZ * downDist0 + ls.slopeDirX * tr.offsetSide;
          const rx0 = ls.x + ox0;
          const rz0 = ls.z + oz0;
          const ry0 = geomorph.getHeightAt(rx0, rz0) + 0.35 + Math.sin(tr.lastCyc * Math.PI * 6) * 0.25;
          const in6mRock = bub
            && Math.abs(rx0 - bub.x) <= 3.0
            && Math.abs(ry0 - bub.y) <= 3.0
            && Math.abs(rz0 - bub.z) <= 3.0;
          if (in6mRock) {
            tr.lastCyc = (tr.lastCyc + safeDt * 0.48) % 1.0;
            tr.mesh.rotation.x += safeDt * 4.2;
            tr.mesh.rotation.z += safeDt * 3.1;
          }
          const cyc = tr.lastCyc;
          const upDist = (1.0 - cyc) * 18.0;
          const downDist = cyc * ls.radius * 0.9;
          const ox = -ls.slopeDirX * upDist + ls.slopeDirX * downDist - ls.slopeDirZ * tr.offsetSide;
          const oz = -ls.slopeDirZ * upDist + ls.slopeDirZ * downDist + ls.slopeDirX * tr.offsetSide;
          const rx = ls.x + ox;
          const rz = ls.z + oz;
          const wy = geomorph.getHeightAt(rx, rz);
          tr.mesh.position.set(rx, wy + 0.35 + Math.sin(cyc * Math.PI * 6) * 0.25, rz);
          tr.mesh.visible = true;
        }
      } else {
        for (let t = 0; t < ls.tumblingRocks.length; t++) {
          ls.tumblingRocks[t].mesh.visible = false;
        }
      }
    }
    anyActiveLandslide = activeLs;

    _applyStormAtmosphere();
  }

  /**
   * Exact flood depth & true meander-tangent hydrodynamic current push at world (wx, wz).
   */
  function getFloodInfoAt(wx, wz) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) {
      return { depth: 0, submerged: false, currentX: 0, currentZ: 0, waterY: 0 };
    }
    const rv = evalMainRiver(wz);
    const effectiveWaterY = rv.waterY + floodRise;
    const bHit = geomorph.queryBridgeAt ? geomorph.queryBridgeAt(wx, wz) : null;
    if (bHit && bHit.onBridge && bHit.deckY > effectiveWaterY - 0.15) {
      return { depth: 0, submerged: false, currentX: 0, currentZ: 0, waterY: effectiveWaterY, onBridge: true };
    }
    const effectiveHalfW = rv.halfWidth + floodRise * 11.2;
    const distRiv = Math.abs(wx - rv.x);
    if (distRiv > effectiveHalfW + 12.0) {
      return { depth: 0, submerged: false, currentX: 0, currentZ: 0, waterY: effectiveWaterY };
    }
    const groundY = geomorph.getHeightAt(wx, wz);
    const depth = Math.max(0, effectiveWaterY - groundY);
    if (depth <= 0.02) {
      return { depth: 0, submerged: false, currentX: 0, currentZ: 0, waterY: effectiveWaterY };
    }
    // River flows North (-Z) -> South (+Z) along true downstream meander tangent (NEVER outward-exploding X!)
    const rvPrev = evalMainRiver(wz - 20.0);
    const rvNext = evalMainRiver(wz + 20.0);
    const dtx = rvNext.x - rvPrev.x;
    const dtz = 40.0;
    const tLen = Math.hypot(dtx, dtz) || 1.0;
    const speed = (1.4 + floodRise * 0.85) * Math.min(1.0, depth / 0.8);
    return {
      depth,
      submerged: depth > 0.12,
      currentX: (dtx / tLen) * speed,
      currentZ: (dtz / tLen) * speed,
      waterY: effectiveWaterY,
    };
  }

  /**
   * Zero-allocation scalar height delta from active storm landslides at (wx, wz).
   */
  function getLandslideHeightAddAt(wx, wz) {
    if (!anyActiveLandslide || !Number.isFinite(wx) || !Number.isFinite(wz)) return 0.0;
    let heightAdd = 0.0;
    for (let i = 0; i < landslides.length; i++) {
      const ls = landslides[i];
      if (ls.progress <= 0.05) continue;
      const dx = wx - ls.x;
      const dz = wz - ls.z;
      const d2 = dx * dx + dz * dz;
      const r2 = ls.radius * ls.radius;
      if (d2 < r2) {
        const t = 1.0 - Math.sqrt(d2) / ls.radius;
        const h = t * t * ls.peakH * ls.progress;
        if (h > heightAdd) heightAdd = h;
      }
    }
    return heightAdd;
  }

  /**
   * Extra terrain height and mud/rock hazard info from active landslides at (wx, wz).
   */
  function getLandslideInfoAt(wx, wz) {
    if (!anyActiveLandslide || !Number.isFinite(wx) || !Number.isFinite(wz)) return ZERO_LANDSLIDE;
    let heightAdd = 0;
    let mudFactor = 0;
    for (let i = 0; i < landslides.length; i++) {
      const ls = landslides[i];
      if (ls.progress <= 0.05) continue;
      const d = Math.hypot(wx - ls.x, wz - ls.z);
      if (d < ls.radius) {
        const t = 1.0 - d / ls.radius;
        heightAdd = Math.max(heightAdd, t * t * ls.peakH * ls.progress);
        mudFactor = Math.max(mudFactor, t * ls.progress);
      }
    }
    return { heightAdd, mudFactor };
  }

  function getActiveLandslideColliders() {
    if (!anyActiveLandslide) return [];
    const out = [];
    for (let i = 0; i < landslides.length; i++) {
      const ls = landslides[i];
      if (ls.progress > 0.30) {
        for (let j = 0; j < ls.colliders.length; j++) out.push(ls.colliders[j]);
      }
    }
    return out;
  }

  /**
   * Physical tire traction coefficient μ ∈ [0.18 .. 0.96] for authentic wet mud / hydroplaning slip!
   */
  function getSurfaceGripAt(wx, wz) {
    const baseDry = 0.96;
    if (intensity <= 0.01) return baseDry;
    const flood = getFloodInfoAt(wx, wz);
    const ls = getLandslideInfoAt(wx, wz);
    // Rain-slicked gravel/mud drops traction sharply; standing floodwater & fresh mudslides cause severe hydroplaning!
    let grip = baseDry - intensity * 0.56;
    if (flood.depth > 0.08) grip -= Math.min(0.22, flood.depth * 0.14);
    if (ls.mudFactor > 0.05) grip -= ls.mudFactor * 0.24;
    return Math.max(0.18, Math.min(0.96, grip));
  }

  function dispose() {
    rain.geo.dispose();
    rain.mat.dispose();
    for (let i = 0; i < moundGeos.length; i++) moundGeos[i].dispose();
    unitRockGeo.dispose();
    mudMat.dispose();
    rockMat.dispose();
    boltGeo.dispose();
    boltMat.dispose();
    group.clear();
  }

  return {
    group,
    landslides,
    setStormEnabled,
    captureBaseAtmosphere,
    applyOverlayAtmosphere,
    isStormEnabled: () => stormEnabled,
    hasActiveLandslides: () => anyActiveLandslide,
    getIntensity: () => intensity,
    getFloodRise: () => floodRise,
    getWind: () => windVec,
    getLightningFlash: () => lightningFlash,
    setThunderCallback: (cb) => { thunderCallback = cb; },
    update,
    dispose,
    getFloodInfoAt,
    getLandslideHeightAddAt,
    getLandslideInfoAt,
    getActiveLandslideColliders,
    getSurfaceGripAt,
  };
}
