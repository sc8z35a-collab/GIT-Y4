import * as THREE from 'three';
import { TERRENO_WORLD } from './terreno/terrenoConfig.js';
import {
  stepNullFireRigidBody,
  sweepSegmentAgainstWorld,
} from './nullFirePhysics.js';
import { scanTerrainRadar24 } from './terreno/neuralAeroHunterPolicy.js';

/**
 * 超常物体「null fire」— Futuristic 2m × 4m Solid Red Ellipsoidal Hunter Entity
 *
 * Specifications:
 *  - Physical solid futuristic red ellipsoid (~2.0m × 4.0m, semi-axes rx=1.0m, ry=2.0m, rz=1.0m)
 *  - Precision 3D rigid-body anti-tunneling collision against buildings, walls, slabs, gable roofs,
 *    closed doors/shutters, trees, boulders, vehicles, terrain cliffs, and player body (zero clipping,
 *    zero glitchy physics — can realistically get snagged/caught on houses and obstacles!)
 *  - Suddenly manifests at 3,000m altitude directly above the player (上空3000mに突如出現)
 *  - Relentlessly pursues the player until killing them (プレイヤーを倒すまで追いかけまわす)
 *  - Continuously accelerates up to 400 km/h (111.111 m/s) max pursuit speed
 *  - Fires high-velocity crimson rounds (physically blocked by cover); 2 hits kill the player
 *  - Even after the player dies and respawns, it can suddenly manifest again (死んでも突如現れることがある)
 */

export const NULL_FIRE_CONFIG = Object.freeze({
  name: 'null fire',
  spawnAltitudeM: 3000.0,
  maxSpeedKmh: 400.0,
  maxSpeedMs: 400.0 / 3.6, // 111.1111... m/s
  longRangeAccelMs2: 24.0, // Reaches 400 km/h in ~4.6s during 3,000m plunge / long pursuit
  closeRangeAccelMs2: 46.0, // Crisp predatory swoop & vehicle interception
  maxPlayerHits: 2,
  hitGraceSec: 0.45,
  initialDormantMinSec: 26.0,
  initialDormantMaxSec: 56.0,
  postDeathDormantMinSec: 30.0,
  postDeathDormantMaxSec: 82.0,
  manifestDurationSec: 1.15,
  fireRangeM: 220.0,
  chargeDurationSec: 0.44,
  fireCooldownMinSec: 1.45,
  fireCooldownMaxSec: 2.25,
  bulletPoolSize: 24,
  bulletRadius: 0.14, // Real physical solid sphere radius (matches 0.13m glowing projectile core)
  bulletMaxLifeSec: 4.6,
  bulletMaxDistM: 680.0,
  emberCount: 96,
  // Exact 2.0m × 4.0m × 2.0m solid futuristic ellipsoid (semi-axes 1.0m × 2.0m × 1.0m)
  ellipsoidRadii: Object.freeze({ x: 1.00, y: 2.00, z: 1.00 }),
});

// Reusable zero-allocation math scratch vectors
const _vToPlayer = new THREE.Vector3();
const _vGoal = new THREE.Vector3();
const _vDesiredVel = new THREE.Vector3();
const _vDv = new THREE.Vector3();
const _vAim = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vSeg = new THREE.Vector3();
const _vToPt = new THREE.Vector3();
const _vClosest = new THREE.Vector3();
const _vPrev = new THREE.Vector3();
const _vMuzzle = new THREE.Vector3();
const _vProj = new THREE.Vector3();
const _vCamFwd = new THREE.Vector3();
const _vCamRight = new THREE.Vector3();
const _vCamUp = new THREE.Vector3();
const _vLookTarget = new THREE.Vector3();
const _contactReport = {
  hitCount: 0,
  maxImpactSpeed: 0,
  nx: 0,
  ny: 0,
  nz: 0,
  contactX: 0,
  contactY: 0,
  contactZ: 0,
  hitTag: '',
};
const _worldRayHit = { t: 1.0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, tag: '' };

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function randRange(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

function wrapAnglePi(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Futuristic Anodized Crimson Tech-Armor + Glowing Plasma Seam Shader (Full logarithmicDepthBuffer support!)
const CORE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uCharge;
  varying vec3 vNormalW;
  varying vec3 vPosLocal;
  varying vec3 vWorldPos;
  #include <common>
  #include <logdepthbuf_pars_vertex>

  void main() {
    // Keep outer surface strictly inside the physical 2m × 4m collision hull (zero visual clipping!)
    vec3 p = position;
    vPosLocal = p;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vec3 nView = normalize(normalMatrix * normal);
    vNormalW = normalize((vec4(nView, 0.0) * viewMatrix).xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }
`;

const CORE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uCharge;
  uniform float uManifest;
  uniform float uSpeedNorm;
  varying vec3 vNormalW;
  varying vec3 vPosLocal;
  varying vec3 vWorldPos;
  #include <common>
  #include <logdepthbuf_pars_fragment>

  void main() {
    #include <logdepthbuf_fragment>
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.35);

    // Spherical coordinates on unit ellipsoid for crisp futuristic sci-fi armor paneling
    vec3 u = normalize(vPosLocal);
    float lat = asin(clamp(u.y, -1.0, 1.0)); // -PI/2 .. +PI/2
    float lon = atan(u.x, u.z);              // -PI .. +PI

    // Latitudinal & longitudinal recessed tech panel seams
    float latGrid = abs(fract((lat * 2.546) + 0.5) - 0.5);
    float lonGrid = abs(fract((lon * 1.273) + 0.5) - 0.5);
    float equatorBand = 1.0 - smoothstep(0.06, 0.13, abs(u.y));
    float seamLat = 1.0 - smoothstep(0.015, 0.042, latGrid);
    float seamLon = (1.0 - smoothstep(0.012, 0.036, lonGrid)) * smoothstep(0.18, 0.45, 1.0 - abs(u.y));
    float seamMask = clamp(max(max(seamLat, seamLon), equatorBand * 0.75), 0.0, 1.0);

    // Animated crimson energy scan wave flowing through futuristic panel seams
    float scanWave = 0.5 + 0.5 * sin(u.y * 10.5 - uTime * (4.5 + uSpeedNorm * 6.0) + lon * 2.0);
    float plasmaPulse = 0.55 + 0.45 * sin(uTime * (3.8 + uCharge * 18.0));

    // Glossy anodized deep-crimson metallic hull + directional rim specular
    vec3 lightDir = normalize(vec3(0.45, 0.80, 0.38));
    vec3 H = normalize(lightDir + V);
    float diff = clamp(dot(N, lightDir) * 0.5 + 0.5, 0.0, 1.0);
    float spec = pow(clamp(dot(N, H), 0.0, 1.0), 42.0);

    vec3 armorDark = vec3(0.18, 0.012, 0.020);
    vec3 armorRuby = vec3(0.76, 0.045, 0.062);
    vec3 seamFire = vec3(1.55, 0.18, 0.06);
    vec3 chargeHot = vec3(2.10, 0.78, 0.42);

    vec3 hullCol = mix(armorDark, armorRuby, 0.35 + diff * 0.65);
    hullCol += vec3(1.15, 0.36, 0.32) * spec * 0.72;
    hullCol += vec3(1.20, 0.14, 0.08) * fresnel * (0.95 + uSpeedNorm * 0.45 + uManifest * 1.1);

    float seamEnergy = seamMask * (0.68 + scanWave * 0.52) * (0.75 + plasmaPulse * 0.35);
    vec3 col = mix(hullCol, seamFire, clamp(seamEnergy, 0.0, 1.0));
    col = mix(col, chargeHot, clamp(uCharge * (0.35 + seamMask * 0.85 + fresnel * 0.65), 0.0, 1.0));

    // Keep crimson entity burning clearly through 3,000m atmosphere
    float dist = length(cameraPosition - vWorldPos);
    float farBoost = 1.0 + smoothstep(350.0, 2600.0, dist) * 1.15;
    gl_FragColor = vec4(col * farBoost, 1.0);
  }
`;

const CORONA_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uCharge;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  #include <common>
  #include <logdepthbuf_pars_vertex>

  void main() {
    vec3 p = position;
    vLocalPos = p;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vec3 nView = normalize(normalMatrix * normal);
    vNormalW = normalize((vec4(nView, 0.0) * viewMatrix).xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }
`;

const CORONA_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uCharge;
  uniform float uManifest;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  #include <common>
  #include <logdepthbuf_pars_fragment>

  void main() {
    #include <logdepthbuf_fragment>
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.35);
    float lick = 0.55 + 0.45 * sin(vLocalPos.y * 9.5 - uTime * 11.5 + vLocalPos.x * 5.5);
    float alpha = clamp(rim * (0.38 + lick * 0.28 + uCharge * 0.45 + uManifest * 0.5), 0.0, 0.85);
    vec3 col = mix(vec3(0.95, 0.06, 0.05), vec3(1.55, 0.42, 0.14), lick * 0.55 + uCharge * 0.6);
    gl_FragColor = vec4(col, alpha);
  }
`;

function createEllipticalGlowTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  ctx.save();
  ctx.translate(128, 128);
  ctx.scale(0.55, 1.0);
  const outer = ctx.createRadialGradient(0, 0, 4, 0, 0, 122);
  outer.addColorStop(0.0, 'rgba(255, 225, 195, 0.92)');
  outer.addColorStop(0.15, 'rgba(255, 62, 38, 0.82)');
  outer.addColorStop(0.38, 'rgba(225, 18, 28, 0.46)');
  outer.addColorStop(0.70, 'rgba(140, 5, 16, 0.14)');
  outer.addColorStop(1.0, 'rgba(70, 0, 8, 0.0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, 122, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSparkTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0.0, 'rgba(255, 235, 200, 1.0)');
  g.addColorStop(0.28, 'rgba(255, 58, 36, 0.90)');
  g.addColorStop(0.65, 'rgba(185, 10, 22, 0.35)');
  g.addColorStop(1.0, 'rgba(80, 0, 8, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class NullFireEntity {
  constructor(scene) {
    this.scene = scene;
    this.enabled = true;
    this.state = 'DORMANT'; // 'DORMANT' | 'MANIFESTING' | 'CHASING' | 'POST_KILL'

    this.pos = new THREE.Vector3(0, 3000, 0);
    this.vel = new THREE.Vector3(0, 0, 0);
    this.speedMs = 0;
    this.speedKmh = 0;
    this.maxReachedKmh = 0;
    this.facingYaw = 0;

    this.dormantTimer = randRange(NULL_FIRE_CONFIG.initialDormantMinSec, NULL_FIRE_CONFIG.initialDormantMaxSec);
    this.manifestTimer = 0;
    this.encounterElapsed = 0;
    this.orbitAngle = Math.random() * Math.PI * 2;
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeFlipTimer = 4.5;

    // Solid rigid-body contact & snagging state
    this.inContact = false;
    this.snagged = false;
    this.snagTimer = 0;
    this.lastContactTag = '';
    this.collisionSparkCooldown = 0;
    this.lastContactNormal = { x: 0, y: 0, z: 0 };

    // Combat & 2-hit lethality state
    this.hitsTaken = 0;
    this.hitGraceTimer = 0;
    this.deathCount = 0;
    this.encounterCount = 0;
    this.shotsFired = 0;
    this.shotsDodged = 0;
    this.fireCooldown = 1.6;
    this.charging = false;
    this.chargeTimer = 0;
    this.chargeProgress = 0;
    this.distToPlayer = Infinity;
    this.altAbovePlayer = 0;
    this.spawnAltitudeActual = NULL_FIRE_CONFIG.spawnAltitudeM;

    this._screenInfo = {
      onScreen: false,
      inFront: false,
      nx: 0,
      ny: 0,
      angleRad: 0,
    };

    this._disposables = [];
    this._buildVisuals();
  }

  _buildVisuals() {
    this.root = new THREE.Group();
    this.root.name = 'NULL_FIRE_ENTITY_ROOT';
    this.root.visible = false;
    this.scene.add(this.root);

    // 1. Futuristic 2m × 4m Solid Red Ellipsoidal Body Group (strictly within rx=1.0, ry=2.0, rz=1.0!)
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    const { x: rx, y: ry, z: rz } = NULL_FIRE_CONFIG.ellipsoidRadii; // 1.0m × 2.0m × 1.0m

    // 1a. Primary Futuristic Armored Crimson Ellipsoid Hull (diameter 1.96m × 3.96m)
    const coreGeo = new THREE.SphereGeometry(1.0, 36, 28);
    this._disposables.push(coreGeo);
    this.coreMat = new THREE.ShaderMaterial({
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCharge: { value: 0 },
        uManifest: { value: 0 },
        uSpeedNorm: { value: 0 },
      },
      fog: false,
    });
    this._disposables.push(this.coreMat);
    this.coreMesh = new THREE.Mesh(coreGeo, this.coreMat);
    this.coreMesh.scale.set(rx * 0.98, ry * 0.99, rz * 0.98);
    this.coreMesh.frustumCulled = false;
    this.bodyGroup.add(this.coreMesh);

    // 1b. Futuristic Dark-Titanium Mechanical Accents (Recessed inside exact 2m × 4m collision hull!)
    const darkTiMat = new THREE.MeshStandardMaterial({
      color: 0x1a0e12,
      roughness: 0.22,
      metalness: 0.92,
      emissive: new THREE.Color(0x2a0308),
      emissiveIntensity: 0.45,
    });
    const crimsonEmitMat = new THREE.MeshBasicMaterial({
      color: 0xff2424,
      fog: false,
    });
    this.eyeCoreMat = new THREE.MeshBasicMaterial({
      color: 0xff5a45,
      fog: false,
    });
    this._disposables.push(darkTiMat, crimsonEmitMat, this.eyeCoreMat);

    // Equatorial Rotating Gimbal Collar Ring (outer radius 0.99m <= rx=1.0m!)
    const eqRingGeo = new THREE.TorusGeometry(0.92, 0.068, 12, 40);
    const eqGlowGeo = new THREE.TorusGeometry(0.955, 0.022, 8, 40);
    this._disposables.push(eqRingGeo, eqGlowGeo);
    this.gimbalGroup = new THREE.Group();
    const eqRing = new THREE.Mesh(eqRingGeo, darkTiMat);
    eqRing.rotation.x = Math.PI * 0.5;
    const eqGlow = new THREE.Mesh(eqGlowGeo, crimsonEmitMat);
    eqGlow.rotation.x = Math.PI * 0.5;
    this.gimbalGroup.add(eqRing, eqGlow);

    // 4 Sleek Recessed Equatorial Fin Cowlings (strictly within r=0.99m)
    const finGeo = new THREE.BoxGeometry(0.12, 0.72, 0.24);
    this._disposables.push(finGeo);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) * 0.5 + Math.PI * 0.25;
      const fin = new THREE.Mesh(finGeo, darkTiMat);
      fin.position.set(Math.sin(a) * 0.87, 0, Math.cos(a) * 0.87);
      fin.rotation.y = a;
      this.gimbalGroup.add(fin);
    }
    this.bodyGroup.add(this.gimbalGroup);

    // Upper & Lower Polar Gravitic Field Caps + Luminous Rings (within y = ±1.96m <= ry=2.0m!)
    const capGeo = new THREE.CylinderGeometry(0.24, 0.48, 0.24, 24);
    const poleRingGeo = new THREE.TorusGeometry(0.47, 0.024, 8, 28);
    this._disposables.push(capGeo, poleRingGeo);
    for (const sign of [-1, 1]) {
      const cap = new THREE.Mesh(capGeo, darkTiMat);
      cap.position.y = sign * 1.78;
      if (sign < 0) cap.rotation.x = Math.PI;
      this.bodyGroup.add(cap);

      const pr = new THREE.Mesh(poleRingGeo, crimsonEmitMat);
      pr.rotation.x = Math.PI * 0.5;
      pr.position.y = sign * 1.66;
      this.bodyGroup.add(pr);
    }

    // Two Vertical Futuristic Meridian Armor Ribs (sleek curved metallic keel bands strictly <= 0.991m × 1.982m)
    const ribGeo = new THREE.TorusGeometry(0.965, 0.026, 8, 40);
    this._disposables.push(ribGeo);
    const ribA = new THREE.Mesh(ribGeo, darkTiMat);
    ribA.scale.set(1.0, ry / rx, 1.0);
    const ribB = new THREE.Mesh(ribGeo, darkTiMat);
    ribB.scale.set(1.0, ry / rx, 1.0);
    ribB.rotation.y = Math.PI * 0.5;
    this.bodyGroup.add(ribA, ribB);

    // Forward Flush Crimson Optical Weapon Lens (tracks player cleanly along +Z local face!)
    const lensBezelGeo = new THREE.TorusGeometry(0.24, 0.042, 10, 24);
    const lensCoreGeo = new THREE.SphereGeometry(0.19, 16, 12);
    this._disposables.push(lensBezelGeo, lensCoreGeo);
    const lensBezel = new THREE.Mesh(lensBezelGeo, darkTiMat);
    lensBezel.position.set(0, 0.34, 0.92);
    lensBezel.rotation.x = -0.14;
    const lensCore = new THREE.Mesh(lensCoreGeo, this.eyeCoreMat);
    lensCore.scale.set(1.0, 1.0, 0.45);
    lensCore.position.set(0, 0.34, 0.91);
    this.bodyGroup.add(lensBezel, lensCore);

    // 1c. Tight Outer Crimson Energy Rim (exact 1.00 × 2.00 × 1.00 boundary — zero overhang!)
    const coronaGeo = new THREE.SphereGeometry(1.0, 24, 18);
    this._disposables.push(coronaGeo);
    this.coronaMat = new THREE.ShaderMaterial({
      vertexShader: CORONA_VERT,
      fragmentShader: CORONA_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCharge: { value: 0 },
        uManifest: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      fog: false,
    });
    this._disposables.push(this.coronaMat);
    this.coronaMesh = new THREE.Mesh(coronaGeo, this.coronaMat);
    this.coronaMesh.scale.set(rx * 1.02, ry * 1.01, rz * 1.02);
    this.coronaMesh.frustumCulled = false;
    this.bodyGroup.add(this.coronaMesh);

    // 1d. Distance-Adaptive High-Altitude Crimson Flare (subtle up close, blazing beacon at 3,000m!)
    const glowTex = createEllipticalGlowTexture();
    if (glowTex) this._disposables.push(glowTex);
    this.flareMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xff2222,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this._disposables.push(this.flareMat);
    this.flareSprite = new THREE.Sprite(this.flareMat);
    this.flareSprite.scale.set(3.2, 6.2, 1.0);
    this.flareSprite.frustumCulled = false;
    this.bodyGroup.add(this.flareSprite);

    // 1e. Pre-Shot Lock-On Telegraph Ring
    const ringGeo = new THREE.TorusGeometry(1.0, 0.065, 8, 36);
    this._disposables.push(ringGeo);
    this.chargeRingMat = new THREE.MeshBasicMaterial({
      color: 0xff4433,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this._disposables.push(this.chargeRingMat);
    this.chargeRing = new THREE.Mesh(ringGeo, this.chargeRingMat);
    this.chargeRing.visible = false;
    this.chargeRing.frustumCulled = false;
    this.bodyGroup.add(this.chargeRing);

    // 1f. Proximity Crimson PointLight (culled automatically beyond 75m)
    this.glowLight = new THREE.PointLight(0xff1e27, 0.0, 56.0, 1.6);
    this.glowLight.visible = false;
    this.bodyGroup.add(this.glowLight);

    // 2. Crimson Ember & Plasma Wake Particle System (World Space, zero-alloc ring buffer)
    const count = NULL_FIRE_CONFIG.emberCount;
    this._emberPositions = new Float32Array(count * 3);
    this._emberVel = new Float32Array(count * 3);
    this._emberAge = new Float32Array(count);
    this._emberLife = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this._emberLife[i] = 0.0;
      this._emberAge[i] = 1.0;
    }
    this._emberCursor = 0;
    this._emberEmitAccum = 0;

    const emberGeo = new THREE.BufferGeometry();
    this._emberPosAttr = new THREE.BufferAttribute(this._emberPositions, 3);
    this._emberPosAttr.setUsage(THREE.DynamicDrawUsage);
    emberGeo.setAttribute('position', this._emberPosAttr);
    this._disposables.push(emberGeo);

    const sparkTex = createSparkTexture();
    if (sparkTex) this._disposables.push(sparkTex);
    this.emberMat = new THREE.PointsMaterial({
      map: sparkTex,
      color: 0xff3b28,
      size: 1.35,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this._disposables.push(this.emberMat);
    this.emberPoints = new THREE.Points(emberGeo, this.emberMat);
    this.emberPoints.frustumCulled = false;
    this.root.add(this.emberPoints);

    // 3. Pooled Crimson Tracer Bullets (Zero per-shot allocations)
    const bulletCoreGeo = new THREE.SphereGeometry(0.13, 10, 8);
    bulletCoreGeo.scale(1.0, 1.0, 7.5);
    const bulletHaloGeo = new THREE.SphereGeometry(0.28, 10, 8);
    bulletHaloGeo.scale(1.0, 1.0, 6.4);
    this._disposables.push(bulletCoreGeo, bulletHaloGeo);

    const bulletCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffdfd4,
      fog: false,
    });
    const bulletHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff161e,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this._disposables.push(bulletCoreMat, bulletHaloMat);

    this.bullets = [];
    for (let i = 0; i < NULL_FIRE_CONFIG.bulletPoolSize; i++) {
      const grp = new THREE.Group();
      const core = new THREE.Mesh(bulletCoreGeo, bulletCoreMat);
      const halo = new THREE.Mesh(bulletHaloGeo, bulletHaloMat);
      core.frustumCulled = false;
      halo.frustumCulled = false;
      grp.add(core, halo);
      grp.visible = false;
      grp.frustumCulled = false;
      this.root.add(grp);
      this.bullets.push({
        active: false,
        mesh: grp,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        travelDist: 0,
        whizzed: false,
      });
    }

    // 4. Pooled Impact / Collision Spark Bursts
    this.impacts = [];
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({
        map: sparkTex,
        color: 0xff3b22,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      this._disposables.push(mat);
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      sp.frustumCulled = false;
      this.root.add(sp);
      this.impacts.push({ active: false, sprite: sp, mat, age: 0, maxAge: 0.30, baseScale: 2.8 });
    }
  }

  _clearBulletsAndImpacts() {
    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      b.active = false;
      b.mesh.visible = false;
    }
    for (let i = 0; i < this.impacts.length; i++) {
      const imp = this.impacts[i];
      imp.active = false;
      imp.sprite.visible = false;
    }
  }

  _resetEmbersAt(x, y, z) {
    const count = NULL_FIRE_CONFIG.emberCount;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      this._emberPositions[i3] = x + randRange(-1.1, 1.1);
      this._emberPositions[i3 + 1] = y + randRange(-2.0, 2.0);
      this._emberPositions[i3 + 2] = z + randRange(-1.1, 1.1);
      this._emberVel[i3] = randRange(-2.5, 2.5);
      this._emberVel[i3 + 1] = randRange(-2.5, 2.5);
      this._emberVel[i3 + 2] = randRange(-2.5, 2.5);
      this._emberAge[i] = randRange(0, 0.8);
      this._emberLife[i] = randRange(0.45, 1.15);
    }
    this._emberPosAttr.needsUpdate = true;
  }

  _spawnImpact(x, y, z, scale = 2.8) {
    for (let i = 0; i < this.impacts.length; i++) {
      const imp = this.impacts[i];
      if (!imp.active) {
        imp.active = true;
        imp.age = 0;
        imp.maxAge = 0.30;
        imp.baseScale = scale;
        imp.sprite.position.set(x, y, z);
        imp.sprite.scale.set(scale * 0.45, scale * 0.45, 1);
        imp.mat.opacity = 1.0;
        imp.sprite.visible = true;
        return;
      }
    }
  }

  setEnabled(enabled) {
    const next = Boolean(enabled);
    if (this.enabled === next) return this.enabled;
    this.enabled = next;
    if (!this.enabled) {
      this.dismiss(false);
    } else if (this.state === 'DORMANT') {
      this.dormantTimer = randRange(NULL_FIRE_CONFIG.initialDormantMinSec, NULL_FIRE_CONFIG.initialDormantMaxSec);
    }
    return this.enabled;
  }

  /**
   * Immediately manifests 「null fire」 at +3,000m altitude in the high sky ahead of the player
   * (visible within camera pitch range & clearly separated on 2D/3D maps, never clipping mountains/roofs).
   */
  spawn(playerPos, getTerrainHeight = null, opts = {}) {
    if (!playerPos) return false;
    const altOffset = Number.isFinite(opts.altitudeOffsetM)
      ? Math.max(4.5, Math.min(8000.0, opts.altitudeOffsetM))
      : NULL_FIRE_CONFIG.spawnAltitudeM;

    const px = Number.isFinite(playerPos.x) ? playerPos.x : 0;
    const py = Number.isFinite(playerPos.y) ? playerPos.y : 1.5;
    const pz = Number.isFinite(playerPos.z) ? playerPos.z : 0;

    // Dramatic high-sky forward angle (~79.1..83.2° elevation at 3,000m, strictly inside camera 83.6° pitch limit!):
    // clearly visible looking up into the sky, distinct on 2D/3D maps, and arcs cleanly into pursuit!
    const horizDist = Number.isFinite(opts.horizOffsetM)
      ? Math.max(0, opts.horizOffsetM)
      : (altOffset >= 500 ? randRange(360.0, 580.0) : randRange(16.0, 28.0));

    let fwdAngle;
    if (Number.isFinite(opts.angleRad)) {
      fwdAngle = opts.angleRad;
    } else if (Number.isFinite(opts.forwardX) && Number.isFinite(opts.forwardZ) && Math.hypot(opts.forwardX, opts.forwardZ) > 0.05) {
      fwdAngle = Math.atan2(opts.forwardX, opts.forwardZ) + randRange(-0.42, 0.42);
    } else if (Number.isFinite(opts.playerYaw)) {
      // Three.js camera forward vector is (-sin(yaw), -cos(yaw)) = (sin(yaw + PI), cos(yaw + PI))
      fwdAngle = opts.playerYaw + Math.PI + randRange(-0.42, 0.42);
    } else {
      fwdAngle = Math.random() * Math.PI * 2;
    }

    const sx = clamp(px + Math.sin(fwdAngle) * horizDist, TERRENO_WORLD.playMinX + 40, TERRENO_WORLD.playMaxX - 40);
    const sz = clamp(pz + Math.cos(fwdAngle) * horizDist, TERRENO_WORLD.playMinZ + 40, TERRENO_WORLD.playMaxZ - 40);
    const terrY = typeof getTerrainHeight === 'function' ? getTerrainHeight(sx, sz) : 0;
    const safeTerrY = Number.isFinite(terrY) ? terrY : 0;
    const refBaseY = Math.max(py, safeTerrY);
    const sy = refBaseY + altOffset;

    this.pos.set(sx, sy, sz);
    this.vel.set(0, -6.0, 0);
    this.speedMs = 6.0;
    this.speedKmh = this.speedMs * 3.6;
    this.maxReachedKmh = this.speedKmh;
    this.facingYaw = Math.atan2(px - sx, pz - sz);

    this.state = 'MANIFESTING';
    this.manifestTimer = NULL_FIRE_CONFIG.manifestDurationSec;
    this.encounterElapsed = 0;
    this.encounterCount += 1;
    this.shotsFired = 0;
    this.shotsDodged = 0;
    this.hitsTaken = 0;
    this.hitGraceTimer = 0;
    this.charging = false;
    this.chargeTimer = 0;
    this.chargeProgress = 0;
    this.fireCooldown = 1.1;
    this.inContact = false;
    this.snagged = false;
    this.snagTimer = 0;
    this.lastContactTag = '';
    this.collisionSparkCooldown = 0;
    this.spawnAltitudeActual = altOffset;
    this.distToPlayer = Math.hypot(sx - px, sy - py, sz - pz);
    this.altAbovePlayer = sy - py;
    this.orbitAngle = Math.atan2(sz - pz, sx - px);
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;

    this._clearBulletsAndImpacts();
    this.bodyGroup.position.copy(this.pos);
    this.bodyGroup.rotation.order = 'YXZ';
    this.bodyGroup.rotation.set(0, this.facingYaw, 0);
    this.bodyGroup.updateMatrixWorld(true);

    // Immediately size high-altitude beacon flare on frame 0 so spawn is instantaneously visible!
    const farFrac = clamp((this.distToPlayer - 80.0) / 360.0, 0.0, 8.5);
    const pulse = 2.4;
    this.flareSprite.scale.set((2.8 + farFrac * 6.8) * pulse, (5.4 + farFrac * 12.2) * pulse, 1.0);
    this.flareMat.opacity = clamp(0.65 + Math.min(0.31, farFrac * 0.16), 0.45, 0.96);
    this.glowLight.intensity = 0;
    this.glowLight.visible = false;

    this._resetEmbersAt(sx, sy, sz);
    this.root.visible = true;
    if (opts.camera) {
      this._updateScreenProjection(opts.camera);
    }
    return true;
  }

  dismiss(reschedule = true) {
    this.state = 'DORMANT';
    this.vel.set(0, 0, 0);
    this.speedMs = 0;
    this.speedKmh = 0;
    this.charging = false;
    this.chargeTimer = 0;
    this.chargeProgress = 0;
    this.hitsTaken = 0;
    this.hitGraceTimer = 0;
    this.inContact = false;
    this.snagged = false;
    this.snagTimer = 0;
    this.lastContactTag = '';
    this.distToPlayer = Infinity;
    this.altAbovePlayer = 0;
    this.glowLight.intensity = 0;
    this.glowLight.visible = false;
    this.chargeRing.visible = false;
    this.root.visible = false;
    this._clearBulletsAndImpacts();
    if (reschedule) {
      this.dormantTimer = randRange(NULL_FIRE_CONFIG.postDeathDormantMinSec, NULL_FIRE_CONFIG.postDeathDormantMaxSec);
    }
  }

  /**
   * Called after player respawns from death: vanishes & schedules a fresh sudden appearance
   * ("死んでも突如現れることがある").
   */
  onPlayerRespawn() {
    this.dismiss(true);
  }

  isActive() {
    return this.state === 'MANIFESTING' || this.state === 'CHASING' || this.state === 'POST_KILL';
  }

  _hasLineOfSight(playerPos, worldCol, dynCtx, drivingVehicle) {
    if (!worldCol && !dynCtx) return true;
    const len = Math.hypot(playerPos.x - this.pos.x, playerPos.y - this.pos.y, playerPos.z - this.pos.z);
    if (len < 1.2) return true;
    // Start ray strictly from entity center (0.0m offset!) so thin 0.15m walls touching the hull are NEVER skipped!
    // Allow locking onto the player's occupied vehicle exterior so bullets fire & physically spark off the vehicle hull.
    const blocked = sweepSegmentAgainstWorld(this.pos, playerPos, worldCol, dynCtx, _worldRayHit, {
      ignoreVehicleKey: drivingVehicle || null,
      radius: 0.08,
      isLosCheck: true,
    });
    return !blocked;
  }

  _fireBullet(playerPos, playerVel, distM, camera, onFire, worldCol, dynCtx, onBulletImpact) {
    let slot = null;
    for (let i = 0; i < this.bullets.length; i++) {
      if (!this.bullets[i].active) {
        slot = this.bullets[i];
        break;
      }
    }
    if (!slot) return false;

    const pSpeed = Math.hypot(playerVel.x || 0, playerVel.y || 0, playerVel.z || 0);
    const bulletSpeed = clamp(Math.max(106.0, pSpeed + 74.0), 106.0, 210.0);
    const tof = Math.min(1.55, distM / bulletSpeed);

    const lead = 0.66;
    _vAim.set(
      playerPos.x + (playerVel.x || 0) * tof * lead,
      playerPos.y + (playerVel.y || 0) * tof * lead,
      playerPos.z + (playerVel.z || 0) * tof * lead,
    );

    _vDir.copy(_vAim).sub(this.pos);
    const len = _vDir.length();
    if (len < 1e-4) _vDir.set(0, -1, 0);
    else _vDir.multiplyScalar(1 / len);

    const spread = distM < 45 ? 0.011 : 0.017;
    _vDir.x += randRange(-spread, spread);
    _vDir.y += randRange(-spread * 0.75, spread * 0.75);
    _vDir.z += randRange(-spread, spread);
    _vDir.normalize();

    this.shotsFired += 1;
    if (typeof onFire === 'function') {
      const pan = this._computeStereoPan(this.pos, camera);
      onFire(distM, pan);
    }

    // Physical anti-clip muzzle check: sweep [this.pos -> muzzlePos] with ZERO vehicle/wall bypass!
    // Guarantees a bullet NEVER spawns on the far side of a 0.15m wall or inside a vehicle hull!
    _vMuzzle.copy(this.pos).addScaledVector(_vDir, 1.05);
    const muzzleBlocked = sweepSegmentAgainstWorld(this.pos, _vMuzzle, worldCol, dynCtx, _worldRayHit, {
      ignoreVehicleKey: null,
      radius: NULL_FIRE_CONFIG.bulletRadius,
      isLosCheck: false,
    });
    if (muzzleBlocked) {
      this._spawnImpact(_worldRayHit.x, _worldRayHit.y, _worldRayHit.z, 2.4);
      if (typeof onBulletImpact === 'function') {
        const pan = this._computeStereoPan(_worldRayHit, camera);
        onBulletImpact(_worldRayHit.tag, pan, distM);
      }
      return true;
    }

    slot.active = true;
    slot.age = 0;
    slot.travelDist = 0;
    slot.whizzed = false;
    slot.pos.copy(_vMuzzle);
    slot.vel.copy(_vDir).multiplyScalar(bulletSpeed);
    slot.mesh.position.copy(slot.pos);
    _vLookTarget.copy(slot.pos).add(slot.vel);
    slot.mesh.lookAt(_vLookTarget);
    slot.mesh.visible = true;
    return true;
  }

  _computeStereoPan(worldPt, camera) {
    if (!camera) return 0;
    _vCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _vToPt.copy(worldPt).sub(camera.position);
    const len = _vToPt.length();
    if (len < 1e-4) return 0;
    return clamp(_vToPt.dot(_vCamRight) / len, -1, 1);
  }

  _updateScreenProjection(camera) {
    const si = this._screenInfo;
    if (!camera || !this.isActive()) {
      si.onScreen = false;
      si.inFront = false;
      si.nx = 0;
      si.ny = 0;
      si.angleRad = 0;
      return;
    }

    camera.getWorldDirection(_vCamFwd);
    _vCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _vCamUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();

    _vToPt.copy(this.pos).sub(camera.position);
    const dotFwd = _vToPt.dot(_vCamFwd);
    si.inFront = dotFwd > 0.05;

    _vProj.copy(this.pos).project(camera);
    if (si.inFront && Math.abs(_vProj.x) <= 0.92 && Math.abs(_vProj.y) <= 0.88) {
      si.onScreen = true;
      si.nx = _vProj.x;
      si.ny = _vProj.y;
      si.angleRad = Math.atan2(-_vProj.y, _vProj.x);
    } else {
      si.onScreen = false;
      const sx = _vToPt.dot(_vCamRight);
      const sy = _vToPt.dot(_vCamUp);
      const m = Math.hypot(sx, sy);
      const ux = m > 1e-5 ? sx / m : 0;
      const uy = m > 1e-5 ? sy / m : (dotFwd < 0 ? -1 : 1);
      si.nx = ux;
      si.ny = uy;
      si.angleRad = Math.atan2(-uy, ux);
    }
  }

  _updateEmbers(dt, elapsed) {
    const count = NULL_FIRE_CONFIG.emberCount;
    const speedNorm = clamp(this.speedMs / NULL_FIRE_CONFIG.maxSpeedMs, 0, 1);

    const emitRate = 24 + speedNorm * 68 + this.chargeProgress * 42 + (this.inContact ? 22 : 0);
    this._emberEmitAccum += dt * emitRate;
    const toEmit = Math.min(12, Math.floor(this._emberEmitAccum));
    this._emberEmitAccum -= toEmit;

    const { x: rx, y: ry, z: rz } = NULL_FIRE_CONFIG.ellipsoidRadii;
    for (let k = 0; k < toEmit; k++) {
      const idx = this._emberCursor;
      this._emberCursor = (this._emberCursor + 1) % count;
      const i3 = idx * 3;
      const theta = Math.random() * Math.PI * 2;
      const phi = randRange(-1.1, 1.1);
      const rScale = randRange(0.70, 0.98);
      this._emberPositions[i3] = this.pos.x + Math.cos(theta) * Math.cos(phi) * rx * rScale;
      this._emberPositions[i3 + 1] = this.pos.y + Math.sin(phi) * ry * rScale;
      this._emberPositions[i3 + 2] = this.pos.z + Math.sin(theta) * Math.cos(phi) * rz * rScale;

      this._emberVel[i3] = -this.vel.x * 0.14 + randRange(-2.2, 2.2);
      this._emberVel[i3 + 1] = -this.vel.y * 0.14 + randRange(0.4, 3.0);
      this._emberVel[i3 + 2] = -this.vel.z * 0.14 + randRange(-2.2, 2.2);
      this._emberAge[idx] = 0;
      this._emberLife[idx] = randRange(0.38, 0.95);
    }

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      this._emberAge[i] += dt;
      if (this._emberAge[i] >= this._emberLife[i]) {
        this._emberPositions[i3] = this.pos.x;
        this._emberPositions[i3 + 1] = this.pos.y;
        this._emberPositions[i3 + 2] = this.pos.z;
        continue;
      }
      const drag = Math.exp(-2.2 * dt);
      this._emberVel[i3] *= drag;
      this._emberVel[i3 + 1] *= drag;
      this._emberVel[i3 + 2] *= drag;
      this._emberPositions[i3] += this._emberVel[i3] * dt;
      this._emberPositions[i3 + 1] += this._emberVel[i3 + 1] * dt;
      this._emberPositions[i3 + 2] += this._emberVel[i3 + 2] * dt;
    }
    this._emberPosAttr.needsUpdate = true;

    const farScale = clamp(this.distToPlayer / 450.0, 0.0, 1.0);
    this.emberMat.size = 1.25 + farScale * 13.0 + Math.sin(elapsed * 9.0) * 0.16;
  }

  _updateImpacts(dt) {
    for (let i = 0; i < this.impacts.length; i++) {
      const imp = this.impacts[i];
      if (!imp.active) continue;
      imp.age += dt;
      if (imp.age >= imp.maxAge) {
        imp.active = false;
        imp.sprite.visible = false;
        continue;
      }
      const u = imp.age / imp.maxAge;
      const sc = imp.baseScale * (0.40 + u * 1.35);
      imp.sprite.scale.set(sc, sc, 1);
      imp.mat.opacity = (1.0 - u) * (1.0 - u);
    }
  }

  update(rawDt, elapsed, ctx = {}) {
    if (!Number.isFinite(rawDt) || rawDt <= 0) return this.getState();
    const dt = Math.min(rawDt, 0.05);

    const {
      playerPos = null,
      playerVel = { x: 0, y: 0, z: 0 },
      playerYaw = 0,
      playerHitRadius = 0.48,
      drivingVehicle = null,
      isUnderground = false,
      isIndoors = false,
      isPaused = false,
      playerDead = false,
      getTerrainHeight = null,
      worldColliders = null,
      dynamicColliders = null,
      camera = null,
      onSpawn = null,
      onCharge = null,
      onFire = null,
      onWhiz = null,
      onCollision = null,
      onBulletImpact = null,
      onPlayerHit = null,
      onPlayerDeath = null,
      aeroHunterPolicy = null,
    } = ctx;

    // 1. DORMANT: Countdown to sudden manifestation at +3,000m altitude
    if (this.state === 'DORMANT') {
      if (this.enabled && !playerDead && !isPaused && playerPos) {
        this.dormantTimer -= dt;
        if (this.dormantTimer <= 0) {
          let fx = null, fz = null;
          if (camera) {
            camera.getWorldDirection(_vCamFwd);
            fx = _vCamFwd.x;
            fz = _vCamFwd.z;
          }
          this.spawn(playerPos, getTerrainHeight, { playerYaw, forwardX: fx, forwardZ: fz, camera });
          if (typeof onSpawn === 'function') onSpawn(this.getState());
        }
      }
      return this.getState();
    }

    if (isPaused) {
      this.coreMat.uniforms.uTime.value = elapsed;
      this.coronaMat.uniforms.uTime.value = elapsed;
      this._updateScreenProjection(camera);
      return this.getState();
    }

    if (this.hitGraceTimer > 0) this.hitGraceTimer = Math.max(0, this.hitGraceTimer - dt);
    if (this.collisionSparkCooldown > 0) this.collisionSparkCooldown = Math.max(0, this.collisionSparkCooldown - dt);

    const { x: rx, y: ry, z: rz } = NULL_FIRE_CONFIG.ellipsoidRadii;
    const maxSpeedMs = NULL_FIRE_CONFIG.maxSpeedMs; // EXACT 400 km/h = 111.111... m/s

    // Assemble dynamic collision context cleanly (zero-alloc mutation of caller's object)
    const dynCtx = dynamicColliders || {};
    dynCtx.getTerrainHeight = getTerrainHeight;
    dynCtx.playerPos = playerPos;
    dynCtx.inVehicle = Boolean(drivingVehicle);
    dynCtx.inDeepUnderground = Boolean(isUnderground && this.pos.y < -4.0);

    // 2. POST_KILL: Player has been killed; eerie physical hover-ascension (still respects solid ceilings/roofs!)
    if (this.state === 'POST_KILL' || playerDead) {
      this.state = 'POST_KILL';
      this.charging = false;
      this.chargeProgress = 0;
      this.chargeRing.visible = false;
      this.vel.lerp(_vDesiredVel.set(0, 4.2, 0), Math.min(1, dt * 1.8));
      stepNullFireRigidBody(this.pos, this.vel, dt, rx, ry, rz, maxSpeedMs, worldColliders, dynCtx, _contactReport);
      this.speedMs = this.vel.length();
      this.speedKmh = this.speedMs * 3.6;
      if (playerPos) {
        this.distToPlayer = Math.hypot(this.pos.x - playerPos.x, this.pos.y - playerPos.y, this.pos.z - playerPos.z);
        this.altAbovePlayer = this.pos.y - playerPos.y;
      }
      this.bodyGroup.position.copy(this.pos);
      this.gimbalGroup.rotation.y += dt * 1.1;
      this.coreMat.uniforms.uTime.value = elapsed;
      this.coreMat.uniforms.uCharge.value = 0;
      this.coreMat.uniforms.uManifest.value = 0.25 + 0.15 * Math.sin(elapsed * 3.0);
      this.coreMat.uniforms.uSpeedNorm.value = 0.15;
      this.coronaMat.uniforms.uTime.value = elapsed;
      this.coronaMat.uniforms.uCharge.value = 0;
      this.coronaMat.uniforms.uManifest.value = 0.25;
      this._updateEmbers(dt, elapsed);
      this._updateImpacts(dt);
      this._updateScreenProjection(camera);
      return this.getState();
    }

    if (!playerPos) return this.getState();

    // 3. MANIFESTING -> CHASING: Solid Rigid-Body 400 km/h Accelerating Pursuit!
    this.encounterElapsed += dt;
    let manifestGlow = 0;
    if (this.state === 'MANIFESTING') {
      this.manifestTimer -= dt;
      manifestGlow = clamp(this.manifestTimer / NULL_FIRE_CONFIG.manifestDurationSec, 0, 1);
      if (this.manifestTimer <= 0) {
        this.manifestTimer = 0;
        this.state = 'CHASING';
      }
    }

    _vToPlayer.set(playerPos.x - this.pos.x, playerPos.y - this.pos.y, playerPos.z - this.pos.z);
    const dist = _vToPlayer.length();
    this.distToPlayer = dist;
    this.altAbovePlayer = this.pos.y - playerPos.y;

    const pVx = Number.isFinite(playerVel.x) ? playerVel.x : 0;
    const pVy = Number.isFinite(playerVel.y) ? playerVel.y : 0;
    const pVz = Number.isFinite(playerVel.z) ? playerVel.z : 0;
    const playerSpeed = Math.hypot(pVx, pVy, pVz);

    this.strafeFlipTimer -= dt;
    if (this.strafeFlipTimer <= 0) {
      this.strafeFlipTimer = randRange(4.2, 8.5);
      if (Math.random() < 0.65) this.orbitDir *= -1;
    }

    // Compute desired pursuit velocity (strictly capped at 400 km/h!)
    if (dist > 85.0) {
      // High-altitude plunge & long-range chase: exact quadratic intercept guidance at up to 400 km/h!
      let leadSec = 0.0;
      if (playerSpeed > 1.0) {
        const dx = playerPos.x - this.pos.x;
        const dy = playerPos.y - this.pos.y;
        const dz = playerPos.z - this.pos.z;
        const rDotV = dx * pVx + dy * pVy + dz * pVz;
        const a = Math.max(25.0, maxSpeedMs * maxSpeedMs - playerSpeed * playerSpeed);
        const disc = Math.max(0.0, rDotV * rDotV + a * (dx * dx + dy * dy + dz * dz));
        leadSec = clamp((rDotV + Math.sqrt(disc)) / a, 0.0, 26.0);
      }
      _vGoal.set(
        playerPos.x + pVx * leadSec,
        playerPos.y + pVy * leadSec + (isIndoors || isUnderground ? 2.2 : 7.5),
        playerPos.z + pVz * leadSec,
      );
      _vDesiredVel.copy(_vGoal).sub(this.pos);
      const dLen = _vDesiredVel.length();
      if (dLen > 1e-4) {
        const desiredSpd = dist < 150.0
          ? Math.max(playerSpeed + 28.0, maxSpeedMs * clamp((dist - 40.0) / 110.0, 0.45, 1.0))
          : maxSpeedMs;
        _vDesiredVel.multiplyScalar(Math.min(maxSpeedMs, desiredSpd) / dLen);
      }
    } else if (isIndoors || isUnderground) {
      // Player is inside a house / building / basement: null fire tries to press directly toward them
      // and naturally collides / slides / gets snagged on roofs, walls, eaves, doorways, and tight spaces!
      const probeSide = Math.sin(elapsed * 0.85) * (this.snagTimer > 0.6 ? 2.4 : 0.9);
      const sideX = -_vToPlayer.z / Math.max(0.1, dist);
      const sideZ = _vToPlayer.x / Math.max(0.1, dist);
      _vGoal.set(
        playerPos.x + sideX * probeSide,
        playerPos.y + 1.1 + (this.snagTimer > 1.2 ? Math.sin(elapsed * 1.4) * 1.2 : 0),
        playerPos.z + sideZ * probeSide,
      );
      _vDesiredVel.copy(_vGoal).sub(this.pos);
      const gDist = _vDesiredVel.length();
      if (gDist > 1e-4) {
        // Moderate close approach speed when navigating around architecture so collisions feel crisp & physical
        const capSpd = this.inContact ? 14.0 : Math.min(maxSpeedMs, Math.max(12.0, gDist * 2.1));
        _vDesiredVel.multiplyScalar(capSpd / gDist);
      }
    } else {
      // Predatory outdoor combat chase & orbital weave around the player / speeding vehicle
      this.orbitAngle += dt * this.orbitDir * (0.48 + 0.16 * Math.sin(elapsed * 0.8));
      const standoffR = playerSpeed > 14.0 ? 22.0 : 15.5;
      const standoffY = 4.6 + Math.sin(elapsed * 1.25) * 1.9;

      _vGoal.set(
        playerPos.x + Math.cos(this.orbitAngle) * standoffR,
        playerPos.y + standoffY,
        playerPos.z + Math.sin(this.orbitAngle) * standoffR,
      );

      _vDesiredVel.copy(_vGoal).sub(this.pos);
      const gDist = _vDesiredVel.length();
      if (gDist > 1e-4) {
        const pullSpd = Math.min(maxSpeedMs, gDist * 2.35);
        _vDesiredVel.multiplyScalar(pullSpd / gDist);
      }
      _vDesiredVel.x += pVx;
      _vDesiredVel.y += pVy;
      _vDesiredVel.z += pVz;
      const dSpd = _vDesiredVel.length();
      if (dSpd > maxSpeedMs) {
        _vDesiredVel.multiplyScalar(maxSpeedMs / dSpd);
      }
    }

    // AERO-HUNTER 3D Neural/Analytical Terrain-Skimming & Snag-Free Flank Guidance (TPU v6e-1 compatible!)
    if (aeroHunterPolicy) {
      if (!this._radar24) this._radar24 = new Float32Array(24);
      const nfYaw = Math.atan2(-(playerPos.x - this.pos.x), -(playerPos.z - this.pos.z));
      const cy = Math.cos(nfYaw);
      const sy = Math.sin(nfYaw);
      const scanRange = clamp(42.0 + this.speedMs * 1.65, 42.0, 220.0);
      scanTerrainRadar24(this._radar24, this.pos.x, this.pos.y, this.pos.z, nfYaw, getTerrainHeight, scanRange, ry + 0.8);

      const dx = playerPos.x - this.pos.x;
      const dy = playerPos.y - this.pos.y;
      const dz = playerPos.z - this.pos.z;
      const gLocalX = dx * cy - dz * sy;
      const gLocalZ = dx * sy + dz * cy;
      const tLocalVx = pVx * cy - pVz * sy;
      const tLocalVz = pVx * sy + pVz * cy;
      const myLocalVx = this.vel.x * cy - this.vel.z * sy;
      const myLocalVz = this.vel.x * sy + this.vel.z * cy;
      const surfHere = typeof getTerrainHeight === 'function' ? getTerrainHeight(this.pos.x, this.pos.z) : 0;

      const obs = aeroHunterPolicy.encodeObservation(this._radar24, {
        craftId: 2, // null_fire
        goalLocalX: gLocalX,
        goalLocalY: dy,
        goalLocalZ: gLocalZ,
        goalDist: dist,
        targetLocalVx: tLocalVx,
        targetLocalVy: pVy,
        targetLocalVz: tLocalVz,
        hasLOS: !this.inContact && dist < NULL_FIRE_CONFIG.fireRangeM,
        threatActive: false,
        localVx: myLocalVx,
        localVy: this.vel.y,
        localVz: myLocalVz,
        agl: Math.max(0, this.pos.y - (Number.isFinite(surfHere) ? surfHere : 0)),
        hullRx: rx,
        hullRy: ry,
        hullRz: rz,
        speedRatio: this.speedMs / maxSpeedMs,
        inContact: this.inContact || this.snagged,
        missionMode: isIndoors || isUnderground ? -1.0 : 1.0,
      });
      const ai = aeroHunterPolicy.infer(obs, 'null_fire');
      const frontClr = Math.min(this._radar24[0], this._radar24[1], this._radar24[2], this._radar24[8]);
      // Strongly blend neural/analytical flanking when TPU weights are loaded OR approaching cliff/building!
      const blendW = ai.isNeural ? 0.58 : ((this.inContact || this.snagged || frontClr < 0.55) ? 0.48 : 0.16);
      const steerScale = Math.min(maxSpeedMs, Math.max(24.0, this.speedMs + 26.0));
      const aiWorldVx = (ai.ax * cy + (-ai.az) * sy) * steerScale;
      const aiWorldVz = (-ai.ax * sy + (-ai.az) * cy) * steerScale;
      const aiWorldVy = ai.ay * Math.min(58.0, steerScale * 0.72);
      _vDesiredVel.x = _vDesiredVel.x * (1.0 - blendW) + aiWorldVx * blendW;
      _vDesiredVel.y = _vDesiredVel.y * (1.0 - blendW) + aiWorldVy * blendW;
      _vDesiredVel.z = _vDesiredVel.z * (1.0 - blendW) + aiWorldVz * blendW;
      const postSpd = _vDesiredVel.length();
      if (postSpd > maxSpeedMs) _vDesiredVel.multiplyScalar(maxSpeedMs / postSpd);
    }

    // If currently pressed against a solid wall/roof, strip inward acceleration component to eliminate wall jitter!
    if (this.inContact) {
      const cnx = this.lastContactNormal.x;
      const cny = this.lastContactNormal.y;
      const cnz = this.lastContactNormal.z;
      const intoWall = _vDesiredVel.x * cnx + _vDesiredVel.y * cny + _vDesiredVel.z * cnz;
      if (intoWall < 0) {
        // Keep only mild 12% contact pressure + smooth tangential slide (realistic snagging without vibration!)
        _vDesiredVel.x -= intoWall * 0.88 * cnx;
        _vDesiredVel.y -= intoWall * 0.88 * cny;
        _vDesiredVel.z -= intoWall * 0.88 * cnz;
      }
    }

    // Physical acceleration toward desired pursuit velocity
    const accelRate = dist > 95.0 ? NULL_FIRE_CONFIG.longRangeAccelMs2 : NULL_FIRE_CONFIG.closeRangeAccelMs2;
    _vDv.copy(_vDesiredVel).sub(this.vel);
    const dvLen = _vDv.length();
    const maxStep = accelRate * dt;
    if (dvLen > maxStep && dvLen > 1e-6) {
      _vDv.multiplyScalar(maxStep / dvLen);
    }
    this.vel.add(_vDv);

    // Hard speed ceiling: NEVER exceed 400 km/h (111.111... m/s)
    const preSpd = this.vel.length();
    if (preSpd > maxSpeedMs) {
      this.vel.multiplyScalar(maxSpeedMs / preSpd);
    }

    // Step solid 2m × 4m rigid body with anti-tunneling substeps & 4-pass Gauss-Seidel collision!
    stepNullFireRigidBody(this.pos, this.vel, dt, rx, ry, rz, maxSpeedMs, worldColliders, dynCtx, _contactReport);

    // World perimeter bounds clamp
    this.pos.x = clamp(this.pos.x, TERRENO_WORLD.minX + 10, TERRENO_WORLD.maxX - 10);
    this.pos.z = clamp(this.pos.z, TERRENO_WORLD.minZ + 10, TERRENO_WORLD.maxZ - 10);

    // Track physical contact, impact sparks & realistic snagging status
    this.inContact = _contactReport.hitCount > 0;
    if (this.inContact) {
      this.lastContactTag = _contactReport.hitTag || this.lastContactTag;
      this.lastContactNormal.x = _contactReport.nx;
      this.lastContactNormal.y = _contactReport.ny;
      this.lastContactNormal.z = _contactReport.nz;
      this.snagTimer = Math.min(10.0, this.snagTimer + dt);
      if (_contactReport.maxImpactSpeed > 5.5 && this.collisionSparkCooldown <= 0) {
        this.collisionSparkCooldown = 0.24;
        this._spawnImpact(_contactReport.contactX, _contactReport.contactY, _contactReport.contactZ, 2.2);
        if (typeof onCollision === 'function') {
          const impNorm = clamp(_contactReport.maxImpactSpeed / 36.0, 0.2, 1.0);
          onCollision(impNorm, _contactReport.hitTag, this._computeStereoPan(this.pos, camera));
        }
      }
    } else {
      this.snagTimer = Math.max(0, this.snagTimer - dt * 2.5);
    }
    this.snagged = this.inContact && this.snagTimer > 0.35 && this.vel.length() < 5.5;

    this.speedMs = this.vel.length();
    this.speedKmh = this.speedMs * 3.6;
    if (this.speedKmh > this.maxReachedKmh) {
      this.maxReachedKmh = this.speedKmh;
    }

    // Recompute exact distance after solid collision resolution
    this.distToPlayer = Math.hypot(this.pos.x - playerPos.x, this.pos.y - playerPos.y, this.pos.z - playerPos.z);
    this.altAbovePlayer = this.pos.y - playerPos.y;

    // 4. Weapon Charge & Bullet Firing (requires clear line-of-sight to initiate lock-on!)
    if (this.state === 'CHASING' && this.distToPlayer <= NULL_FIRE_CONFIG.fireRangeM) {
      if (!this.charging) {
        this.fireCooldown -= dt;
        if (this.fireCooldown <= 0) {
          if (this._hasLineOfSight(playerPos, worldColliders, dynCtx, drivingVehicle)) {
            this.charging = true;
            this.chargeTimer = NULL_FIRE_CONFIG.chargeDurationSec;
            this.chargeProgress = 0;
            if (typeof onCharge === 'function') onCharge(this.distToPlayer);
          } else {
            // Obstructed by wall/roof/tree — retry quickly while maneuvering around obstacle
            this.fireCooldown = 0.32;
          }
        }
      } else {
        this.chargeTimer -= dt;
        this.chargeProgress = clamp(1.0 - this.chargeTimer / NULL_FIRE_CONFIG.chargeDurationSec, 0, 1);
        if (this.chargeTimer <= 0) {
          this._fireBullet(playerPos, playerVel, this.distToPlayer, camera, onFire, worldColliders, dynCtx, onBulletImpact);
          this.charging = false;
          this.chargeTimer = 0;
          this.chargeProgress = 0;
          const closeScale = clamp(this.distToPlayer / 160.0, 0.72, 1.05);
          this.fireCooldown = randRange(
            NULL_FIRE_CONFIG.fireCooldownMinSec,
            NULL_FIRE_CONFIG.fireCooldownMaxSec,
          ) * closeScale;
        }
      }
    } else {
      this.charging = false;
      this.chargeTimer = 0;
      this.chargeProgress = Math.max(0, this.chargeProgress - dt * 4.0);
    }

    // 5. Update Active Bullets & Exact Swept-Sphere Physical Collision (NEVER penetrates walls, vehicles, aircraft, trees, or terrain!)
    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      if (!b.active) continue;

      _vPrev.copy(b.pos);
      const stepX = b.vel.x * dt;
      const stepY = b.vel.y * dt;
      const stepZ = b.vel.z * dt;
      b.pos.x += stepX;
      b.pos.y += stepY;
      b.pos.z += stepZ;
      b.age += dt;
      b.travelDist += Math.hypot(stepX, stepY, stepZ);

      b.mesh.position.copy(b.pos);

      // Swept solid-sphere collision (radius = 0.14m + moving-vehicle relative CCD) against ALL walls, roofs, closed doors, ALL cars & flying craft (NO bypass!), trees, boulders & terrain!
      const hitWorld = sweepSegmentAgainstWorld(_vPrev, b.pos, worldColliders, dynCtx, _worldRayHit, {
        ignoreVehicleKey: null,
        radius: NULL_FIRE_CONFIG.bulletRadius,
        isLosCheck: false,
        dt,
      });

      // Test exact closest point on swept segment [_vPrev, b.pos] to playerPos
      _vSeg.copy(b.pos).sub(_vPrev);
      const segLenSq = _vSeg.lengthSq();
      let tClosest = 0;
      if (segLenSq > 1e-8) {
        _vToPt.set(playerPos.x - _vPrev.x, playerPos.y - _vPrev.y, playerPos.z - _vPrev.z);
        tClosest = clamp(_vToPt.dot(_vSeg) / segLenSq, 0, 1);
      }
      _vClosest.copy(_vPrev).addScaledVector(_vSeg, tClosest);
      const hitDist = Math.hypot(
        playerPos.x - _vClosest.x,
        playerPos.y - _vClosest.y,
        playerPos.z - _vClosest.z,
      );

      // If ANY solid cover, car, flying craft, tree, boulder, or ground intercepted the bullet BEFORE/AT the player, stop dead on impact!
      if (hitWorld && (!(hitDist <= playerHitRadius) || _worldRayHit.t <= tClosest)) {
        const isMetal = _worldRayHit.tag === 'vehicle' || _worldRayHit.tag === 'aircraft' || _worldRayHit.tag === 'shutter' || _worldRayHit.tag === 'silo_roof';
        this._spawnImpact(_worldRayHit.x, _worldRayHit.y, _worldRayHit.z, isMetal ? 3.1 : 2.6);
        if (typeof onBulletImpact === 'function') {
          const impDist = Math.hypot(_worldRayHit.x - playerPos.x, _worldRayHit.y - playerPos.y, _worldRayHit.z - playerPos.z);
          onBulletImpact(_worldRayHit.tag, this._computeStereoPan(_worldRayHit, camera), impDist);
        }
        b.active = false;
        b.mesh.visible = false;
        continue;
      }

      if (hitDist <= playerHitRadius) {
        // DIRECT HIT ON EXPOSED PLAYER!
        b.active = false;
        b.mesh.visible = false;
        this._spawnImpact(_vClosest.x, _vClosest.y, _vClosest.z, 2.6);

        if (this.hitGraceTimer <= 0 && this.hitsTaken < NULL_FIRE_CONFIG.maxPlayerHits) {
          this.hitsTaken += 1;
          this.hitGraceTimer = NULL_FIRE_CONFIG.hitGraceSec;
          const isFatal = this.hitsTaken >= NULL_FIRE_CONFIG.maxPlayerHits;
          if (isFatal) {
            this.deathCount += 1;
            this.state = 'POST_KILL';
            this.charging = false;
            this.chargeProgress = 0;
            this._clearBulletsAndImpacts();
            if (typeof onPlayerDeath === 'function') {
              onPlayerDeath(this.getState());
            }
            break;
          } else if (typeof onPlayerHit === 'function') {
            onPlayerHit({
              hitsTaken: this.hitsTaken,
              maxHits: NULL_FIRE_CONFIG.maxPlayerHits,
              hpRemaining: NULL_FIRE_CONFIG.maxPlayerHits - this.hitsTaken,
              bulletDir: _vDir.copy(b.vel).normalize(),
              state: this.getState(),
            });
          }
        }
        continue;
      }

      // Near-miss supersonic bullet flyby whiz feedback
      if (!b.whizzed && hitDist < playerHitRadius + 4.2 && tClosest > 0.15 && tClosest < 0.99) {
        b.whizzed = true;
        this.shotsDodged += 1;
        if (typeof onWhiz === 'function') {
          onWhiz(this._computeStereoPan(_vClosest, camera));
        }
      }

      if (b.age >= NULL_FIRE_CONFIG.bulletMaxLifeSec || b.travelDist >= NULL_FIRE_CONFIG.bulletMaxDistM) {
        b.active = false;
        b.mesh.visible = false;
      }
    }

    // 6. Update Futuristic 2m × 4m Visuals (Player-Tracking Optical Lens, Gimbal Ring, Shaders, Flare)
    this.bodyGroup.position.copy(this.pos);

    const speedNorm = clamp(this.speedMs / maxSpeedMs, 0, 1);
    // Smoothly turn front optical lens toward player
    const desiredYaw = Math.atan2(playerPos.x - this.pos.x, playerPos.z - this.pos.z);
    const yawDiff = wrapAnglePi(desiredYaw - this.facingYaw);
    this.facingYaw = wrapAnglePi(this.facingYaw + yawDiff * Math.min(1, dt * 6.5));

    // Keep hull tilt subtle (<= 0.14 rad) so visual 2m × 4m mesh matches the vertical ellipsoid collider precisely!
    const leanPitch = clamp(-this.vel.z / maxSpeedMs, -1, 1) * 0.12;
    const leanRoll = clamp(this.vel.x / maxSpeedMs, -1, 1) * 0.12;
    this.bodyGroup.rotation.order = 'YXZ';
    this.bodyGroup.rotation.y = this.facingYaw;
    this.bodyGroup.rotation.x += (leanPitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 6);
    this.bodyGroup.rotation.z += (leanRoll - this.bodyGroup.rotation.z) * Math.min(1, dt * 6);
    this.bodyGroup.updateMatrixWorld();

    // Counter-rotating futuristic equatorial gimbal collar
    this.gimbalGroup.rotation.y += dt * (1.2 + speedNorm * 3.8 + this.chargeProgress * 9.0);
    this.eyeCoreMat.color.setRGB(1.0, 0.25 + this.chargeProgress * 0.75, 0.18 + this.chargeProgress * 0.72);

    this.coreMat.uniforms.uTime.value = elapsed;
    this.coreMat.uniforms.uCharge.value = this.chargeProgress;
    this.coreMat.uniforms.uManifest.value = manifestGlow;
    this.coreMat.uniforms.uSpeedNorm.value = speedNorm;
    this.coronaMat.uniforms.uTime.value = elapsed;
    this.coronaMat.uniforms.uCharge.value = this.chargeProgress;
    this.coronaMat.uniforms.uManifest.value = manifestGlow;

    // Subtle crisp aura up close (so futuristic 2m×4m craft reads clearly!), scaling up at high altitude (>120m..3000m)
    const farFrac = clamp((this.distToPlayer - 80.0) / 360.0, 0.0, 8.5);
    const pulse = 1.0 + 0.08 * Math.sin(elapsed * 6.5) + this.chargeProgress * 0.55 + manifestGlow * 1.4;
    const flareW = (2.8 + farFrac * 6.8) * pulse;
    const flareH = (5.4 + farFrac * 12.2) * pulse;
    this.flareSprite.scale.set(flareW, flareH, 1.0);
    this.flareMat.opacity = clamp(0.32 + Math.min(0.62, farFrac * 0.16) + this.chargeProgress * 0.42 + manifestGlow * 0.38, 0.28, 0.96);

    // Shrinking crimson lock-on ring during pre-shot charge
    if (this.chargeProgress > 0.02) {
      this.chargeRing.visible = true;
      const rSc = 2.9 * (1.0 - this.chargeProgress * 0.68);
      this.chargeRing.scale.set(rSc, rSc * 1.65, rSc);
      if (camera) this.chargeRing.lookAt(camera.position);
      this.chargeRingMat.opacity = 0.28 + this.chargeProgress * 0.72;
    } else {
      this.chargeRing.visible = false;
    }

    // Keep glowLight.visible = false ALWAYS so AdaptiveMobileEngine's fixed 4-slot GPU PointLight pool
    // handles its crimson illumination with ZERO Three.js NUM_POINT_LIGHTS shader recompiles!
    this.glowLight.visible = false;
    if (this.distToPlayer < 65.0) {
      const prox = 1.0 - this.distToPlayer / 65.0;
      this.glowLight.intensity = (2.4 + this.chargeProgress * 4.8 + Math.sin(elapsed * 9.0) * 0.4) * (0.35 + prox * 0.65);
    } else {
      this.glowLight.intensity = 0;
    }

    this._updateEmbers(dt, elapsed);
    this._updateImpacts(dt);
    this._updateScreenProjection(camera);

    return this.getState();
  }

  getState() {
    const active = this.isActive();
    return {
      name: NULL_FIRE_CONFIG.name,
      enabled: this.enabled,
      active,
      state: this.state,
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      vx: this.vel.x,
      vy: this.vel.y,
      vz: this.vel.z,
      speedMs: this.speedMs,
      speedKmh: this.speedKmh,
      maxSpeedKmh: NULL_FIRE_CONFIG.maxSpeedKmh,
      maxReachedKmh: this.maxReachedKmh,
      distM: Number.isFinite(this.distToPlayer) ? this.distToPlayer : null,
      altAbovePlayerM: this.altAbovePlayer,
      spawnAltitudeM: this.spawnAltitudeActual,
      dimensionsM: { w: NULL_FIRE_CONFIG.ellipsoidRadii.x * 2, h: NULL_FIRE_CONFIG.ellipsoidRadii.y * 2 },
      inContact: this.inContact,
      snagged: this.snagged,
      lastContactTag: this.lastContactTag,
      hitsTaken: this.hitsTaken,
      maxHits: NULL_FIRE_CONFIG.maxPlayerHits,
      hpRemaining: Math.max(0, NULL_FIRE_CONFIG.maxPlayerHits - this.hitsTaken),
      charging: this.charging,
      chargeProgress: this.chargeProgress,
      encounterElapsed: this.encounterElapsed,
      encounterCount: this.encounterCount,
      deathCount: this.deathCount,
      shotsFired: this.shotsFired,
      shotsDodged: this.shotsDodged,
      dormantRemainingSec: this.state === 'DORMANT' ? Math.max(0, this.dormantTimer) : 0,
      screen: active ? { ...this._screenInfo } : null,
    };
  }

  dispose() {
    this._clearBulletsAndImpacts();
    if (this.root && this.root.parent) {
      this.root.parent.remove(this.root);
    }
    for (let i = 0; i < this._disposables.length; i++) {
      const d = this._disposables[i];
      if (d && typeof d.dispose === 'function') {
        try { d.dispose(); } catch (_) {}
      }
    }
    this._disposables.length = 0;
  }
}
