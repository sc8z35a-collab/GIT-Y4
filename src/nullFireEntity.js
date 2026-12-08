import * as THREE from 'three';
import { TERRENO_WORLD } from './terreno/terrenoConfig.js';

/**
 * 超常物体「null fire」— Red Elliptical Paranormal Hunter Entity
 *
 * Specifications:
 *  - Suddenly manifests at 3,000m altitude directly above the player (上空3000mに突如出現)
 *  - Relentlessly pursues the player until killing them (プレイヤーを倒すまで追いかけまわす)
 *  - Continuously accelerates up to 400 km/h (111.111 m/s) max pursuit speed
 *  - Fires high-velocity crimson rounds; 2 hits kill the player (弾が二発当たればプレイヤーは死ぬ)
 *  - Even after the player dies and respawns, it can suddenly manifest again (死んでも突如現れることがある)
 */

export const NULL_FIRE_CONFIG = Object.freeze({
  name: 'null fire',
  spawnAltitudeM: 3000.0,
  maxSpeedKmh: 400.0,
  maxSpeedMs: 400.0 / 3.6, // 111.1111... m/s
  longRangeAccelMs2: 24.0, // Reaches 400 km/h in ~4.6s during 3,000m plunge / long pursuit
  closeRangeAccelMs2: 52.0, // Agile predatory swoop & vehicle interception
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
  bulletMaxLifeSec: 4.6,
  bulletMaxDistM: 680.0,
  emberCount: 96,
  ellipsoidRadii: Object.freeze({ x: 2.35, y: 4.10, z: 2.35 }),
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
const _vProj = new THREE.Vector3();
const _vCamFwd = new THREE.Vector3();
const _vCamRight = new THREE.Vector3();
const _vCamUp = new THREE.Vector3();
const _vLookTarget = new THREE.Vector3();

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function randRange(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

const CORE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uCharge;
  uniform float uSpeedNorm;
  varying vec3 vNormalW;
  varying vec3 vPosLocal;
  varying vec3 vWorldPos;

  void main() {
    vec3 p = position;
    // Paranormal elliptical heat-tremor & void pulse
    float waveA = sin(p.y * 5.2 - uTime * 7.5 + p.x * 3.1);
    float waveB = cos(p.z * 6.0 + uTime * 9.2 - p.y * 4.4);
    float tremor = (0.022 + uCharge * 0.068 + uSpeedNorm * 0.024) * (waveA * 0.65 + waveB * 0.35);
    // Subtle glitch slice pulse during shot lock-on
    float glitch = step(0.88, fract(sin(floor(p.y * 9.0 + uTime * 18.0) * 91.7) * 43758.5453)) * uCharge * 0.08;
    p += normal * (tremor + glitch);

    vPosLocal = p;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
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

  float plasmaField(vec3 p, float t) {
    float v = 0.0;
    v += sin(p.x * 4.2 + t * 2.8) * cos(p.y * 3.6 - t * 3.4);
    v += 0.55 * sin(p.y * 7.8 + p.z * 5.4 - t * 6.2);
    v += 0.35 * cos(p.z * 11.2 - p.x * 8.6 + t * 8.1);
    return v * 0.5 + 0.5;
  }

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.15);

    float field = plasmaField(vPosLocal * 1.45, uTime);
    float veins = smoothstep(0.56, 0.90, field);
    float heartPulse = 0.5 + 0.5 * sin(uTime * (4.2 + uCharge * 18.0));

    // Deep void-crimson interior -> arterial scarlet -> incandescent fire veins
    vec3 voidCore = vec3(0.14, 0.005, 0.012);
    vec3 crimsonMid = vec3(0.86, 0.045, 0.055);
    vec3 scarletFire = vec3(1.45, 0.22, 0.07);
    vec3 chargeHot = vec3(1.95, 0.72, 0.35);

    vec3 col = mix(voidCore, crimsonMid, smoothstep(0.14, 0.76, field));
    col = mix(col, scarletFire, veins * (0.68 + heartPulse * 0.32));
    col += scarletFire * fresnel * (1.35 + uSpeedNorm * 0.55 + uManifest * 1.4);
    col = mix(col, chargeHot, clamp(uCharge * (0.45 + fresnel * 0.75 + veins * 0.4), 0.0, 1.0));

    // Keep crimson entity burning clearly through 3,000m atmosphere
    float dist = length(cameraPosition - vWorldPos);
    float farBoost = 1.0 + smoothstep(450.0, 2800.0, dist) * 0.85;
    gl_FragColor = vec4(col * farBoost, 1.0);
  }
`;

const CORONA_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uCharge;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 p = position;
    float flame = sin(p.y * 6.5 - uTime * 11.0 + p.x * 4.0) * 0.055 + cos(p.z * 7.2 - uTime * 8.5) * 0.04;
    p += normal * (flame + uCharge * 0.14);
    vLocalPos = p;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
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

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.85);
    float lick = 0.55 + 0.45 * sin(vLocalPos.y * 8.0 - uTime * 12.5 + vLocalPos.x * 5.0);
    float alpha = clamp(rim * (0.58 + lick * 0.36 + uCharge * 0.45 + uManifest * 0.45), 0.0, 0.92);
    vec3 col = mix(vec3(0.95, 0.05, 0.04), vec3(1.5, 0.38, 0.12), lick * 0.65 + uCharge * 0.55);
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

  // Outer crimson elliptical halo
  ctx.save();
  ctx.translate(128, 128);
  ctx.scale(0.68, 1.0);
  const outer = ctx.createRadialGradient(0, 0, 4, 0, 0, 122);
  outer.addColorStop(0.0, 'rgba(255, 225, 195, 0.95)');
  outer.addColorStop(0.14, 'rgba(255, 68, 38, 0.88)');
  outer.addColorStop(0.36, 'rgba(225, 18, 28, 0.52)');
  outer.addColorStop(0.68, 'rgba(140, 5, 16, 0.16)');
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

    this.dormantTimer = randRange(NULL_FIRE_CONFIG.initialDormantMinSec, NULL_FIRE_CONFIG.initialDormantMaxSec);
    this.manifestTimer = 0;
    this.encounterElapsed = 0;
    this.orbitAngle = Math.random() * Math.PI * 2;
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeFlipTimer = 4.5;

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

    // Cached screen projection for directional HUD pointer (zero per-frame allocations)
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

    // 1. Entity body group (positioned at this.pos)
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    const { x: rx, y: ry, z: rz } = NULL_FIRE_CONFIG.ellipsoidRadii;

    // Core Red Paranormal Ellipsoid
    const coreGeo = new THREE.SphereGeometry(1.0, 32, 24);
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
    this.coreMesh.scale.set(rx, ry, rz);
    this.coreMesh.frustumCulled = false;
    this.bodyGroup.add(this.coreMesh);

    // Outer Fiery Crimson Corona Shell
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
    this.coronaMesh.scale.set(rx * 1.28, ry * 1.24, rz * 1.28);
    this.coronaMesh.frustumCulled = false;
    this.bodyGroup.add(this.coronaMesh);

    // High-Altitude Elliptical Crimson Glow Sprite (clearly visible at 3,000m!)
    const glowTex = createEllipticalGlowTexture();
    if (glowTex) this._disposables.push(glowTex);
    this.flareMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xff2222,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this._disposables.push(this.flareMat);
    this.flareSprite = new THREE.Sprite(this.flareMat);
    this.flareSprite.scale.set(11.0, 16.5, 1.0);
    this.flareSprite.frustumCulled = false;
    this.bodyGroup.add(this.flareSprite);

    // Pre-Shot Lock-On Telegraph Ring
    const ringGeo = new THREE.TorusGeometry(1.0, 0.085, 8, 36);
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

    // Proximity Crimson PointLight (culled automatically beyond 85m)
    this.glowLight = new THREE.PointLight(0xff1e27, 0.0, 68.0, 1.55);
    this.glowLight.visible = false;
    this.bodyGroup.add(this.glowLight);

    // 2. Crimson Ember & Trail Particle System (World Space, zero-alloc ring buffer)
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
      size: 2.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this._disposables.push(this.emberMat);
    this.emberPoints = new THREE.Points(emberGeo, this.emberMat);
    this.emberPoints.frustumCulled = false;
    this.root.add(this.emberPoints);

    // 3. Pooled Crimson Tracer Bullets (Zero per-shot allocations)
    const bulletCoreGeo = new THREE.SphereGeometry(0.16, 10, 8);
    bulletCoreGeo.scale(1.0, 1.0, 8.5); // Sleek elongated bullet bolt along +Z
    const bulletHaloGeo = new THREE.SphereGeometry(0.36, 10, 8);
    bulletHaloGeo.scale(1.0, 1.0, 7.2);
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

    // 4. Pooled Impact Flash Bursts (for bullet strikes on ground or near hits)
    this.impacts = [];
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.SpriteMaterial({
        map: sparkTex,
        color: 0xff2c1a,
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
      this.impacts.push({ active: false, sprite: sp, mat, age: 0, maxAge: 0.32, baseScale: 3.4 });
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
      this._emberPositions[i3] = x + randRange(-2.5, 2.5);
      this._emberPositions[i3 + 1] = y + randRange(-4.0, 4.0);
      this._emberPositions[i3 + 2] = z + randRange(-2.5, 2.5);
      this._emberVel[i3] = randRange(-4, 4);
      this._emberVel[i3 + 1] = randRange(-4, 4);
      this._emberVel[i3 + 2] = randRange(-4, 4);
      this._emberAge[i] = randRange(0, 0.8);
      this._emberLife[i] = randRange(0.55, 1.35);
    }
    this._emberPosAttr.needsUpdate = true;
  }

  _spawnImpact(x, y, z, scale = 3.6) {
    for (let i = 0; i < this.impacts.length; i++) {
      const imp = this.impacts[i];
      if (!imp.active) {
        imp.active = true;
        imp.age = 0;
        imp.maxAge = 0.34;
        imp.baseScale = scale;
        imp.sprite.position.set(x, y, z);
        imp.sprite.scale.set(scale * 0.5, scale * 0.5, 1);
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
   * Immediately manifests 「null fire」 at 3,000m directly above the player (or custom altitude for testing).
   */
  spawn(playerPos, getTerrainHeight = null, opts = {}) {
    if (!playerPos) return false;
    const altOffset = Number.isFinite(opts.altitudeOffsetM)
      ? Math.max(12.0, Math.min(8000.0, opts.altitudeOffsetM))
      : NULL_FIRE_CONFIG.spawnAltitudeM;

    const px = Number.isFinite(playerPos.x) ? playerPos.x : 0;
    const py = Number.isFinite(playerPos.y) ? playerPos.y : 1.5;
    const pz = Number.isFinite(playerPos.z) ? playerPos.z : 0;

    // Slight horizontal offset near player so looking up reveals the burning crimson ellipsoid plunging from the sky
    const horizDist = Number.isFinite(opts.horizOffsetM)
      ? Math.max(0, opts.horizOffsetM)
      : (altOffset >= 500 ? randRange(18.0, 92.0) : randRange(18.0, 32.0));
    const spawnAngle = Number.isFinite(opts.angleRad)
      ? opts.angleRad
      : (Number.isFinite(opts.playerYaw)
        ? (opts.playerYaw + Math.PI + randRange(-0.75, 0.75))
        : (Math.random() * Math.PI * 2));

    const sx = clamp(px + Math.sin(spawnAngle) * horizDist, TERRENO_WORLD.playMinX, TERRENO_WORLD.playMaxX);
    const sz = clamp(pz + Math.cos(spawnAngle) * horizDist, TERRENO_WORLD.playMinZ, TERRENO_WORLD.playMaxZ);
    const terrY = typeof getTerrainHeight === 'function' ? getTerrainHeight(sx, sz) : 0;
    const refBaseY = Math.max(py, Number.isFinite(terrY) ? terrY : py);
    const sy = refBaseY + altOffset;

    this.pos.set(sx, sy, sz);
    this.vel.set(0, -6.0, 0);
    this.speedMs = 6.0;
    this.speedKmh = this.speedMs * 3.6;
    this.maxReachedKmh = this.speedKmh;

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
    this.spawnAltitudeActual = altOffset;
    this.distToPlayer = Math.hypot(sx - px, sy - py, sz - pz);
    this.altAbovePlayer = sy - py;
    this.orbitAngle = Math.atan2(sz - pz, sx - px);
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;

    this._clearBulletsAndImpacts();
    this.bodyGroup.position.copy(this.pos);
    this._resetEmbersAt(sx, sy, sz);
    this.root.visible = true;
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
    this.distToPlayer = Infinity;
    this.altAbovePlayer = 0;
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

  _fireBullet(playerPos, playerVel, distM, camera, onFire) {
    let slot = null;
    for (let i = 0; i < this.bullets.length; i++) {
      if (!this.bullets[i].active) {
        slot = this.bullets[i];
        break;
      }
    }
    if (!slot) return false;

    const pSpeed = Math.hypot(playerVel.x || 0, playerVel.y || 0, playerVel.z || 0);
    // High-speed crimson round that outpaces even K-11 (250 km/h = 69.4 m/s) while staying visually trackable
    const bulletSpeed = clamp(Math.max(106.0, pSpeed + 74.0), 106.0, 196.0);
    const tof = Math.min(1.55, distM / bulletSpeed);

    // Partial predictive lead so standing/straight-line running gets hit, while sharp evasive dodging can evade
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

    // Subtle organic accuracy dispersion
    const spread = distM < 45 ? 0.011 : 0.017;
    _vDir.x += randRange(-spread, spread);
    _vDir.y += randRange(-spread * 0.75, spread * 0.75);
    _vDir.z += randRange(-spread, spread);
    _vDir.normalize();

    slot.active = true;
    slot.age = 0;
    slot.travelDist = 0;
    slot.whizzed = false;
    slot.pos.copy(this.pos).addScaledVector(_vDir, 2.6);
    slot.vel.copy(_vDir).multiplyScalar(bulletSpeed);
    slot.mesh.position.copy(slot.pos);
    _vLookTarget.copy(slot.pos).add(slot.vel);
    slot.mesh.lookAt(_vLookTarget);
    slot.mesh.visible = true;

    this.shotsFired += 1;

    if (typeof onFire === 'function') {
      const pan = this._computeStereoPan(this.pos, camera);
      onFire(distM, pan);
    }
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
      // Screen-space angle where +X is right, +Y is down (for CSS rotation)
      si.angleRad = Math.atan2(-uy, ux);
    }
  }

  _updateEmbers(dt, elapsed) {
    const count = NULL_FIRE_CONFIG.emberCount;
    const speedNorm = clamp(this.speedMs / NULL_FIRE_CONFIG.maxSpeedMs, 0, 1);

    // Emit fresh trailing embers proportionally to speed & charge
    const emitRate = 28 + speedNorm * 68 + this.chargeProgress * 45;
    this._emberEmitAccum += dt * emitRate;
    const toEmit = Math.min(12, Math.floor(this._emberEmitAccum));
    this._emberEmitAccum -= toEmit;

    for (let k = 0; k < toEmit; k++) {
      const idx = this._emberCursor;
      this._emberCursor = (this._emberCursor + 1) % count;
      const i3 = idx * 3;
      const theta = Math.random() * Math.PI * 2;
      const phi = randRange(-1.2, 1.2);
      const rScale = randRange(0.75, 1.35);
      const { x: rx, y: ry, z: rz } = NULL_FIRE_CONFIG.ellipsoidRadii;
      this._emberPositions[i3] = this.pos.x + Math.cos(theta) * Math.cos(phi) * rx * rScale;
      this._emberPositions[i3 + 1] = this.pos.y + Math.sin(phi) * ry * rScale;
      this._emberPositions[i3 + 2] = this.pos.z + Math.sin(theta) * Math.cos(phi) * rz * rScale;

      // Trailing wake opposite flight vector + paranormal crimson updraft
      this._emberVel[i3] = -this.vel.x * 0.14 + randRange(-3.2, 3.2);
      this._emberVel[i3 + 1] = -this.vel.y * 0.14 + randRange(0.6, 4.4);
      this._emberVel[i3 + 2] = -this.vel.z * 0.14 + randRange(-3.2, 3.2);
      this._emberAge[idx] = 0;
      this._emberLife[idx] = randRange(0.45, 1.15);
    }

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      this._emberAge[i] += dt;
      if (this._emberAge[i] >= this._emberLife[i]) {
        // Park expired particles inside the ellipsoid core so zero stray dots remain
        this._emberPositions[i3] = this.pos.x;
        this._emberPositions[i3 + 1] = this.pos.y;
        this._emberPositions[i3 + 2] = this.pos.z;
        continue;
      }
      const drag = Math.exp(-1.9 * dt);
      this._emberVel[i3] *= drag;
      this._emberVel[i3 + 1] *= drag;
      this._emberVel[i3 + 2] *= drag;
      this._emberPositions[i3] += this._emberVel[i3] * dt;
      this._emberPositions[i3 + 1] += this._emberVel[i3 + 1] * dt;
      this._emberPositions[i3 + 2] += this._emberVel[i3 + 2] * dt;
    }
    this._emberPosAttr.needsUpdate = true;

    // Scale ember point size gently with distance so the 3000m dive leaves a blazing scarlet streak in the sky
    const farScale = clamp(this.distToPlayer / 450.0, 0.0, 1.0);
    this.emberMat.size = 2.0 + farScale * 14.0 + Math.sin(elapsed * 9.0) * 0.25;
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
      const sc = imp.baseScale * (0.45 + u * 1.45);
      imp.sprite.scale.set(sc, sc, 1);
      imp.mat.opacity = (1.0 - u) * (1.0 - u);
    }
  }

  update(dt, elapsed, ctx = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return this.getState();

    const {
      playerPos = null,
      playerVel = { x: 0, y: 0, z: 0 },
      playerYaw = 0,
      playerHitRadius = 0.72,
      isUnderground = false,
      isIndoors = false,
      isPaused = false,
      playerDead = false,
      getTerrainHeight = null,
      camera = null,
      onSpawn = null,
      onCharge = null,
      onFire = null,
      onWhiz = null,
      onPlayerHit = null,
      onPlayerDeath = null,
    } = ctx;

    // 1. DORMANT: Countdown to sudden manifestation at 3,000m altitude
    if (this.state === 'DORMANT') {
      if (this.enabled && !playerDead && !isPaused && playerPos) {
        this.dormantTimer -= dt;
        if (this.dormantTimer <= 0) {
          this.spawn(playerPos, getTerrainHeight, { playerYaw });
          if (typeof onSpawn === 'function') onSpawn(this.getState());
        }
      }
      return this.getState();
    }

    // While 2D map modal is open, keep visuals gently pulsing & update impacts, but freeze pursuit/bullets fairly
    if (isPaused) {
      this.coreMat.uniforms.uTime.value = elapsed;
      this.coronaMat.uniforms.uTime.value = elapsed;
      this._updateScreenProjection(camera);
      return this.getState();
    }

    if (this.hitGraceTimer > 0) {
      this.hitGraceTimer = Math.max(0, this.hitGraceTimer - dt);
    }

    // 2. POST_KILL: Player has been killed; eerie crimson victory hover/ascension until player respawns
    if (this.state === 'POST_KILL' || playerDead) {
      this.state = 'POST_KILL';
      this.charging = false;
      this.chargeProgress = 0;
      this.chargeRing.visible = false;
      this.vel.lerp(_vDesiredVel.set(0, 4.5, 0), Math.min(1, dt * 1.8));
      this.pos.addScaledVector(this.vel, dt);
      this.speedMs = this.vel.length();
      this.speedKmh = this.speedMs * 3.6;
      if (playerPos) {
        this.distToPlayer = Math.hypot(this.pos.x - playerPos.x, this.pos.y - playerPos.y, this.pos.z - playerPos.z);
        this.altAbovePlayer = this.pos.y - playerPos.y;
      }
      this.bodyGroup.position.copy(this.pos);
      this.bodyGroup.rotation.y += dt * 0.9;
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

    // 3. MANIFESTING -> CHASING: Relentless 400 km/h accelerating pursuit!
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
    const maxSpeedMs = NULL_FIRE_CONFIG.maxSpeedMs; // EXACT 400 km/h = 111.111... m/s

    // Periodically reverse predatory strafe direction so chase feels uncanny & alive
    this.strafeFlipTimer -= dt;
    if (this.strafeFlipTimer <= 0) {
      this.strafeFlipTimer = randRange(4.2, 8.5);
      if (Math.random() < 0.65) this.orbitDir *= -1;
    }

    // Compute desired pursuit velocity (strictly capped at 400 km/h!)
    if (dist > 85.0) {
      // High-altitude plunge & long-range chase: exact intercept guidance at up to 400 km/h!
      let leadSec = 0.0;
      if (playerSpeed > 1.0) {
        const rx = playerPos.x - this.pos.x;
        const ry = playerPos.y - this.pos.y;
        const rz = playerPos.z - this.pos.z;
        const rDotV = rx * pVx + ry * pVy + rz * pVz;
        const a = Math.max(25.0, maxSpeedMs * maxSpeedMs - playerSpeed * playerSpeed);
        const disc = Math.max(0.0, rDotV * rDotV + a * (rx * rx + ry * ry + rz * rz));
        leadSec = clamp((rDotV + Math.sqrt(disc)) / a, 0.0, 26.0);
      }
      _vGoal.set(
        playerPos.x + pVx * leadSec,
        playerPos.y + pVy * leadSec + (isIndoors || isUnderground ? 1.8 : 9.0),
        playerPos.z + pVz * leadSec,
      );
      _vDesiredVel.copy(_vGoal).sub(this.pos);
      const dLen = _vDesiredVel.length();
      if (dLen > 1e-4) {
        // Taper slightly only when entering the 85..150m transition band so it doesn't overshoot wildly
        const desiredSpd = dist < 150.0
          ? Math.max(playerSpeed + 28.0, maxSpeedMs * clamp((dist - 40.0) / 110.0, 0.45, 1.0))
          : maxSpeedMs;
        _vDesiredVel.multiplyScalar(Math.min(maxSpeedMs, desiredSpd) / dLen);
      }
    } else {
      // Predatory combat chase & orbital weave around the player / speeding vehicle
      this.orbitAngle += dt * this.orbitDir * (0.48 + 0.16 * Math.sin(elapsed * 0.8));
      const standoffR = isIndoors ? 5.2 : (playerSpeed > 14.0 ? 24.0 : 18.5);
      const standoffY = (isIndoors || isUnderground)
        ? (1.35 + Math.sin(elapsed * 1.6) * 0.45)
        : (6.2 + Math.sin(elapsed * 1.25) * 2.4);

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
      // Match player / vehicle velocity so even K-11 at 250 km/h cannot outrun null fire (400 km/h max!)
      _vDesiredVel.x += pVx;
      _vDesiredVel.y += pVy;
      _vDesiredVel.z += pVz;
      const dSpd = _vDesiredVel.length();
      if (dSpd > maxSpeedMs) {
        _vDesiredVel.multiplyScalar(maxSpeedMs / dSpd);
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
    const curSpd = this.vel.length();
    if (curSpd > maxSpeedMs) {
      this.vel.multiplyScalar(maxSpeedMs / curSpd);
      this.speedMs = maxSpeedMs;
    } else {
      this.speedMs = curSpd;
    }
    this.speedKmh = this.speedMs * 3.6;
    if (this.speedKmh > this.maxReachedKmh) {
      this.maxReachedKmh = this.speedKmh;
    }

    // Integrate position within world bounds
    this.pos.addScaledVector(this.vel, dt);
    this.pos.x = clamp(this.pos.x, TERRENO_WORLD.minX + 10, TERRENO_WORLD.maxX - 10);
    this.pos.z = clamp(this.pos.z, TERRENO_WORLD.minZ + 10, TERRENO_WORLD.maxZ - 10);

    // Outdoor terrain clearance (when player is outdoors; indoors/underground it phases paranormally!)
    if (!isUnderground && !isIndoors && typeof getTerrainHeight === 'function') {
      const terrY = getTerrainHeight(this.pos.x, this.pos.z);
      if (Number.isFinite(terrY)) {
        const minClearY = terrY + 4.8;
        if (this.pos.y < minClearY) {
          this.pos.y = minClearY;
          if (this.vel.y < 0) this.vel.y *= -0.25;
        }
      }
    }

    // Recompute exact distance after movement
    this.distToPlayer = Math.hypot(this.pos.x - playerPos.x, this.pos.y - playerPos.y, this.pos.z - playerPos.z);
    this.altAbovePlayer = this.pos.y - playerPos.y;

    // 4. Weapon Charge & Bullet Firing (within 220m engagement envelope)
    if (this.state === 'CHASING' && this.distToPlayer <= NULL_FIRE_CONFIG.fireRangeM) {
      if (!this.charging) {
        this.fireCooldown -= dt;
        if (this.fireCooldown <= 0) {
          this.charging = true;
          this.chargeTimer = NULL_FIRE_CONFIG.chargeDurationSec;
          this.chargeProgress = 0;
          if (typeof onCharge === 'function') onCharge(this.distToPlayer);
        }
      } else {
        this.chargeTimer -= dt;
        this.chargeProgress = clamp(1.0 - this.chargeTimer / NULL_FIRE_CONFIG.chargeDurationSec, 0, 1);
        if (this.chargeTimer <= 0) {
          this._fireBullet(playerPos, playerVel, this.distToPlayer, camera, onFire);
          this.charging = false;
          this.chargeTimer = 0;
          this.chargeProgress = 0;
          // Slightly tighter cadence up close for heightened tension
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

    // 5. Update Active Bullets & Exact Swept Segment-Sphere Hit Detection (Anti-Tunneling!)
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

      // Exact closest point on swept segment [_vPrev, b.pos] to playerPos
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

      if (hitDist <= playerHitRadius) {
        // DIRECT HIT ON PLAYER!
        b.active = false;
        b.mesh.visible = false;
        this._spawnImpact(_vClosest.x, _vClosest.y, _vClosest.z, 2.8);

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

      // Terrain impact check (skip while player is underground so underground chases still work cleanly)
      if (!isUnderground && typeof getTerrainHeight === 'function') {
        const gY = getTerrainHeight(b.pos.x, b.pos.z);
        if (Number.isFinite(gY) && b.pos.y <= gY + 0.12) {
          this._spawnImpact(b.pos.x, gY + 0.35, b.pos.z, 3.8);
          b.active = false;
          b.mesh.visible = false;
          continue;
        }
      }

      // Despawn expired or far bullets
      if (b.age >= NULL_FIRE_CONFIG.bulletMaxLifeSec || b.travelDist >= NULL_FIRE_CONFIG.bulletMaxDistM) {
        b.active = false;
        b.mesh.visible = false;
      }
    }

    // 6. Update Visuals (Ellipsoid Attitude, Shaders, High-Altitude Flare, Charge Ring, Light, Embers)
    this.bodyGroup.position.copy(this.pos);

    // Subtle sinister lean into flight direction while keeping vertical ellipsoid silhouette unmistakable
    const speedNorm = clamp(this.speedMs / maxSpeedMs, 0, 1);
    const leanPitch = clamp(-this.vel.z / maxSpeedMs, -1, 1) * 0.28;
    const leanRoll = clamp(this.vel.x / maxSpeedMs, -1, 1) * 0.28;
    this.bodyGroup.rotation.x += (leanPitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 6);
    this.bodyGroup.rotation.z += (leanRoll - this.bodyGroup.rotation.z) * Math.min(1, dt * 6);
    this.bodyGroup.rotation.y += dt * (0.7 + speedNorm * 1.4 + this.chargeProgress * 5.0);

    // Core & corona shaders
    this.coreMat.uniforms.uTime.value = elapsed;
    this.coreMat.uniforms.uCharge.value = this.chargeProgress;
    this.coreMat.uniforms.uManifest.value = manifestGlow;
    this.coreMat.uniforms.uSpeedNorm.value = speedNorm;
    this.coronaMat.uniforms.uTime.value = elapsed;
    this.coronaMat.uniforms.uCharge.value = this.chargeProgress;
    this.coronaMat.uniforms.uManifest.value = manifestGlow;

    // Distance-adaptive elliptical crimson flare so it burns visibly in the sky from 3,000m down to close quarters!
    const distScale = 1.0 + clamp(this.distToPlayer / 320.0, 0.0, 8.2);
    const pulse = 1.0 + 0.12 * Math.sin(elapsed * 6.5) + this.chargeProgress * 0.65 + manifestGlow * 1.4;
    this.flareSprite.scale.set(9.8 * distScale * pulse, 14.8 * distScale * pulse, 1.0);
    this.flareMat.opacity = clamp(0.74 + this.chargeProgress * 0.26 + manifestGlow * 0.25, 0.55, 1.0);

    // Shrinking crimson targeting ring during pre-shot telegraph
    if (this.chargeProgress > 0.02) {
      this.chargeRing.visible = true;
      const rSc = 6.2 * (1.0 - this.chargeProgress * 0.68);
      this.chargeRing.scale.set(rSc, rSc * 1.35, rSc);
      if (camera) this.chargeRing.lookAt(camera.position);
      this.chargeRingMat.opacity = 0.25 + this.chargeProgress * 0.75;
    } else {
      this.chargeRing.visible = false;
    }

    // Dynamic proximity red PointLight (strictly disabled beyond 85m for mobile GPU perf)
    if (this.distToPlayer < 85.0) {
      this.glowLight.visible = true;
      const prox = 1.0 - this.distToPlayer / 85.0;
      this.glowLight.intensity = (2.8 + this.chargeProgress * 5.2 + Math.sin(elapsed * 9.0) * 0.5) * (0.35 + prox * 0.65);
    } else {
      this.glowLight.visible = false;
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
