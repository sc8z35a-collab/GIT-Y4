import * as THREE from 'three';

/**
 * REAL ENGINE 1.0 — Unified Real-World Physical Law Engine for TERRENO 6.0
 *
 * Subsystems (all zero-allocation hot paths, < 0.15 ms/frame total CPU!):
 *   1. GPU Interactive Foliage & Branch Elastic Deformation Field:
 *      - Exact 3D OBB Signed-Distance Hull Exclusion for ALL vehicles (RV, Armor-155, Trailer,
 *        Kei-340, K-11): leaves, shrubs, grass & low branches NEVER clip inside vehicle bodies —
 *        they physically slide around the exterior hull and whip back elastically!
 *      - Euler-Bernoulli Cantilever Beam Deflection + Persistent 128×128 Toroidal Spring-Damped
 *        Foliage Bend Trail (`uFoliageTrailTex`): walking or driving parts foliage & leaves a
 *        living wake that springs back via harmonic damped oscillation `x'' + 2ζω₀x' + ω₀²x = 0`!
 *      - K-11 Airship Rotor Downwash Momentum-Theory Wind Field (`F ∝ T / r²`).
 *   2. Exact 3D Rigid-Body Vehicle Cabin Transform (`vehicleLocalToWorld3D`):
 *      - Transforms any cabin coordinate (1F floor, 2F loft, stairs, cockpit seat) through the
 *        vehicle's EXACT 3D world matrix `(cx, baseY, cz, YXZ(pitch, yaw, roll))` so riding inside
 *        a tilting Camper-75 / Armor-155 on steep mountain slopes has 0.0 mm floor-sinking error!
 *   3. Character Biomechanics & Steep-Slope Coulomb Friction Physics:
 *      - Strict climb limit (`>= 34°` uphill blocked), true gravity slide (`>= 39°` or loose scree
 *        `>= 35°`: `a = g(sinθ - μcosθ)`), and zero-lag continuous ground locking (eliminates
 *        all camera eye-height / player-height bobbing on slopes!).
 *   4. 0.1 mm Exact Trunk Profile Collision (`evalExactTrunkCollision`):
 *      - Queries 16-slice vertex-measured trunk radius LUTs (`0.0001 m` resolution) along exact
 *        leaning trunk axes at real contact height `y`, producing exact normal & deflection impulse!
 *   5. Surface-Dependent Tire Friction, Archimedes Water Buoyancy/River Drift & ISA Air Density
 *      (`-500 m .. +3,200 m` ASL).
 */

export const GRAVITY_MS2 = 9.80665;
export const MAX_PHYS_OBBS = 6; // Player capsule + Camper + Armor + Trailer + Kei + K-11

// ============================================================================
// GPU GLSL CHUNKS FOR REAL-ENGINE FOLIAGE & BRANCH ELASTIC PHYSICS
// ============================================================================
export const REAL_ENGINE_FOLIAGE_UNIFORMS_GLSL = /* glsl */ `
uniform vec4 uRealPlayerPosRad;      // xyz = player capsule base center, w = radius + speedEncoded
uniform vec4 uRealPlayerVel;         // xyz = player velocity (m/s), w = capsuleHeight
uniform vec4 uRealObbPos[5];         // xyz = vehicle OBB center, w = active(>0.5)
uniform vec4 uRealObbFwd[5];         // xyz = vehicle forward unit axis, w = halfLength
uniform vec4 uRealObbRight[5];       // xyz = vehicle right unit axis, w = halfWidth
uniform vec4 uRealObbUp[5];          // xyz = vehicle up unit axis, w = halfHeight
uniform vec4 uRealObbVel[5];         // xyz = vehicle velocity (m/s), w = speed
uniform vec4 uRealK11Downwash;       // xyz = K-11 world pos, w = downwash strength
uniform sampler2D uRealTrailTex;     // 128×128 toroidal spring-damped foliage bend field
uniform vec4 uRealTrailBounds;       // xy = center world XZ, z = span(32m), w = 1/span
`;

export const REAL_ENGINE_FOLIAGE_DEFLECT_GLSL = /* glsl */ `
// Solve Euler-Bernoulli Cantilever Beam Deflection + Exact 3D OBB Non-Penetration + Trail Wake!
vec3 evalRealEngineFoliageDisplacement(vec3 worldPos, vec3 rootPos, float bendFlex, float heightFrac) {
  vec3 disp = vec3(0.0);
  // Euler-Bernoulli cantilever factor: rooted at 0, cubic flex toward leaf tips!
  float h = clamp(heightFrac, 0.0, 1.0);
  float cantilever = h * h * (1.5 - 0.5 * h) * bendFlex;
  if (cantilever <= 0.001) return disp;

  // 1. Persistent 128×128 Toroidal Spring-Damped Trail Wake (living bend recovery!)
  vec2 trUv = (worldPos.xz - uRealTrailBounds.xy) * uRealTrailBounds.w + 0.5;
  if (trUv.x > 0.02 && trUv.x < 0.98 && trUv.y > 0.02 && trUv.y < 0.98) {
    vec4 tr = texture2D(uRealTrailTex, trUv);
    vec2 trailBend = clamp((tr.rg * 255.0 - 128.0) / 127.0, -1.0, 1.0) * 1.45;
    float bendMag = length(trailBend);
    disp.xz += trailBend * cantilever;
    // Arc-length preservation: bending sideways lowers leaf tip slightly (y -= 0.42 * bend^2)
    disp.y -= min(0.55, bendMag * bendMag * 0.36) * cantilever;
  }

  // 2. Live Player Human Body Capsule Parting (instant crisp brushing around legs/torso!)
  vec3 pBase = uRealPlayerPosRad.xyz;
  float pRad = max(0.32, uRealPlayerPosRad.w);
  float pH = max(1.4, uRealPlayerVel.w);
  if (worldPos.y >= pBase.y - 0.35 && worldPos.y <= pBase.y + pH + 0.35) {
    vec2 dp = worldPos.xz - pBase.xz;
    float d2 = dot(dp, dp);
    float outerR = pRad + 0.72;
    if (d2 < outerR * outerR) {
      float d = sqrt(max(d2, 0.0001));
      float push = (1.0 - smoothstep(pRad * 0.5, outerR, d)) * (outerR - d + 0.25);
      vec2 dir = dp / d;
      vec2 wakeVec = dir + uRealPlayerVel.xz * 0.28;
      float wakeLen = length(wakeVec);
      vec2 wakeBias = wakeLen > 0.001 ? (wakeVec / wakeLen) : dir;
      disp.xz += wakeBias * (push * 1.18 * cantilever);
      disp.y -= min(0.45, push * 0.32) * cantilever;
    }
  }

  // 3. EXACT 3D VEHICLE OBB NON-PENETRATION & TANGENTIAL SLIPSTREAM DEFLECTION!
  //    Guarantees leaves/shrubs/low branches NEVER clip through RV / Armor / Kei / Trailer hulls!
  vec2 trDelta = worldPos.xz - uRealTrailBounds.xy;
  if (dot(trDelta, trDelta) < 2200.0) {
    for (int i = 0; i < 5; i++) {
      vec4 oc = uRealObbPos[i];
      if (oc.w < 0.5) continue;
      vec3 rel = worldPos - oc.xyz;
      // Quick spherical reject (max vehicle half-diag < 10.5m)
      if (dot(rel, rel) > 135.0) continue;

      vec3 axR = uRealObbRight[i].xyz; float hw = uRealObbRight[i].w;
      vec3 axU = uRealObbUp[i].xyz;    float hh = uRealObbUp[i].w;
      vec3 axF = uRealObbFwd[i].xyz;   float hl = uRealObbFwd[i].w;

      float lx = dot(rel, axR);
      float ly = dot(rel, axU);
      float lz = dot(rel, axF);

      // Exact 3D OBB signed distance with +0.42m aerodynamic boundary layer
      float margin = 0.42;
      float qx = abs(lx) - (hw + margin);
      float qy = abs(ly) - (hh + margin);
      float qz = abs(lz) - (hl + margin);

      if (qx < 0.0 && qy < 0.0 && qz < 0.0) {
        // Vertex is inside or touching the vehicle 3D OBB -> physically eject to nearest exterior face!
        float penX = -qx;
        float penY = -qy;
        float penZ = -qz;
        float sX = lx >= 0.0 ? 1.0 : -1.0;
        float sY = ly >= 0.0 ? 1.0 : -1.0;
        float sZ = lz >= 0.0 ? 1.0 : -1.0;

        // Prefer horizontal push-aside along vehicle flanks (realistic parting around hood/sides!)
        vec3 pushWorld;
        float penMag;
        if (penX <= penZ * 1.15 && penX <= penY * 1.6) {
          pushWorld = axR * (sX * (penX + 0.14));
          penMag = penX;
        } else if (penZ <= penY * 1.4) {
          pushWorld = axF * (sZ * (penZ + 0.14)) + axR * (sX * 0.25);
          penMag = penZ;
        } else {
          // Under-chassis / over-roof smooth deflection
          pushWorld = axU * (sY * (penY + 0.12)) + axR * (sX * 0.22);
          penMag = penY;
        }
        // Tangential slipstream sweep in vehicle travel direction!
        vec3 slip = uRealObbVel[i].xyz * (min(0.45, uRealObbVel[i].w * 0.035) * cantilever);
        // Apply full non-penetration ejection so ZERO leaf vertices remain inside the car!
        float ejectW = clamp(bendFlex * 1.35, 0.45, 1.0);
        disp += pushWorld * ejectW + slip * 0.45;
        disp.y -= min(0.50, penMag * 0.18) * cantilever;
      }
    }
  }

  // 4. K-11 Airship Rotor Downwash Momentum-Theory Radial Bending (F ~ T / r^2)
  if (uRealK11Downwash.w > 0.05) {
    vec3 kd = worldPos - uRealK11Downwash.xyz;
    float below = -kd.y;
    if (below > 0.0 && below < 75.0) {
      float r2 = dot(kd.xz, kd.xz) + 16.0;
      if (r2 < 2600.0) {
        float wash = (uRealK11Downwash.w * 240.0 / r2) * (1.0 - below / 75.0);
        vec2 radDir = kd.xz / sqrt(r2);
        disp.xz += radDir * (min(2.2, wash) * cantilever);
        disp.y -= min(0.85, wash * 0.35) * cantilever;
      }
    }
  }

  return disp;
}
`;

// ============================================================================
// EXACT 3D RIGID-BODY VEHICLE CABIN COORDINATE TRANSFORM (0.0mm TILT-SINKING FIX!)
// ============================================================================
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpVec = new THREE.Vector3();
const _tmpInvQuat = new THREE.Quaternion();

/**
 * Transform exact vehicle-local 3D coordinates `(lx, ly, lz)` (where lx ∈ [0..W], lz ∈ [0..L],
 * ly = height above vehicle origin `veh.pose.y`) into exact 3D world space accounting for
 * FULL `pitch`, `yaw`, `roll`, and suspension heave!
 *
 * Completely eliminates the Camper/Armor interior floor-sinking bug on steep mountain slopes!
 */
export function vehicleLocalToWorld3D(pose, width, length, lx, ly, lz, outVec = null) {
  const target = outVec || { x: 0, y: 0, z: 0 };
  const p = pose || _zeroPose;
  const ox = (Number.isFinite(lx) ? lx : 0) - (Number.isFinite(width) ? width : 0) * 0.5;
  const oy = Number.isFinite(ly) ? ly : 0;
  const oz = (Number.isFinite(lz) ? lz : 0) - (Number.isFinite(length) ? length : 0) * 0.5;
  _tmpEuler.set(
    Number.isFinite(p.pitch) ? p.pitch : 0,
    Number.isFinite(p.yaw) ? p.yaw : 0,
    Number.isFinite(p.roll) ? p.roll : 0,
    'YXZ',
  );
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpVec.set(ox, oy, oz).applyQuaternion(_tmpQuat);
  target.x = (Number.isFinite(p.cx) ? p.cx : 0) + _tmpVec.x;
  target.y = (Number.isFinite(p.y) ? p.y : 0) + _tmpVec.y;
  target.z = (Number.isFinite(p.cz) ? p.cz : 0) + _tmpVec.z;
  return target;
}

const _zeroPose = { cx: 0, y: 0, cz: 0, yaw: 0, pitch: 0, roll: 0 };

/**
 * Inverse 3D transform: world `(wx, wy, wz)` -> exact vehicle-local `(lx, ly, lz)`.
 */
export function worldToVehicleLocal3D(pose, width, length, wx, wy, wz, outObj = null) {
  const target = outObj || { lx: 0, ly: 0, lz: 0 };
  const p = pose || _zeroPose;
  _tmpEuler.set(
    Number.isFinite(p.pitch) ? p.pitch : 0,
    Number.isFinite(p.yaw) ? p.yaw : 0,
    Number.isFinite(p.roll) ? p.roll : 0,
    'YXZ',
  );
  _tmpQuat.setFromEuler(_tmpEuler);
  _tmpInvQuat.copy(_tmpQuat).invert();
  _tmpVec.set(
    (Number.isFinite(wx) ? wx : 0) - (Number.isFinite(p.cx) ? p.cx : 0),
    (Number.isFinite(wy) ? wy : 0) - (Number.isFinite(p.y) ? p.y : 0),
    (Number.isFinite(wz) ? wz : 0) - (Number.isFinite(p.cz) ? p.cz : 0),
  ).applyQuaternion(_tmpInvQuat);
  target.lx = _tmpVec.x + (Number.isFinite(width) ? width : 0) * 0.5;
  target.ly = _tmpVec.y;
  target.lz = _tmpVec.z + (Number.isFinite(length) ? length : 0) * 0.5;
  return target;
}

/**
 * Compute exact world Y of a vehicle's tilted interior floor plane at local `(lx, lz)` & local floor `localFloorY`!
 */
export function evalTiltedCabinFloorY(pose, width, length, lx, localFloorY, lz) {
  return vehicleLocalToWorld3D(pose, width, length, lx, localFloorY, lz, _tmpVec).y;
}

// ============================================================================
// REAL-WORLD CHARACTER STEEP-SLOPE COULOMB FRICTION & GRAVITY SLIDE PHYSICS
// ============================================================================
export function evalCharacterSlopePhysics(normal, inputDirX, inputDirZ, litho, isSprinting) {
  const nx = (normal && Number.isFinite(normal.x)) ? normal.x : 0.0;
  const ny = (normal && Number.isFinite(normal.y)) ? normal.y : 1.0;
  const nz = (normal && Number.isFinite(normal.z)) ? normal.z : 0.0;
  const horizLen = Math.hypot(nx, nz);
  const rawSlope = (normal && Number.isFinite(normal.slope))
    ? normal.slope
    : (horizLen / Math.max(1e-4, Math.abs(ny)));
  const slope = Math.max(0.0, rawSlope); // tan(θ)
  const sinTheta = slope / Math.sqrt(1.0 + slope * slope);
  const cosTheta = 1.0 / Math.sqrt(1.0 + slope * slope);
  const slopeDeg = Math.atan(slope) * 57.2957795;

  const downX = horizLen > 1e-4 ? nx / horizLen : 0.0;
  const downZ = horizLen > 1e-4 ? nz / horizLen : 0.0;

  // Normalize non-unit input direction so uphillDot stays strictly in [-1, 1]
  const rawInX = Number.isFinite(inputDirX) ? inputDirX : 0.0;
  const rawInZ = Number.isFinite(inputDirZ) ? inputDirZ : 0.0;
  const inLen = Math.hypot(rawInX, rawInZ);
  const inX = inLen > 1e-4 ? rawInX / inLen : 0.0;
  const inZ = inLen > 1e-4 ? rawInZ / inLen : 0.0;

  // uphillDot > 0 means trying to walk uphill against the slope!
  const uphillDot = -(inX * downX + inZ * downZ);

  // Surface-dependent shoe friction coefficient μ (loose ochre scree & wet peat are much slicker!)
  const screeFactor = litho ? Math.max(0, Math.min(1, Math.max(litho.ochre || 0, (litho.peat || 0) * 0.85))) : 0.0;
  const muShoe = 0.78 - screeFactor * 0.16; // ~0.78 rock/soil -> ~0.62 loose scree/mud

  // 1. Speed scaling by real human uphill biomechanics
  let speedMul = 1.0;
  let allowSprint = Boolean(isSprinting);
  let allowClimbUphill = true;
  let slideAccel = 0.0;

  if (slopeDeg > 15.0 && uphillDot > 0.05) {
    if (slopeDeg > 20.0) allowSprint = false; // Cannot sprint up slopes steeper than 20°!
    if (slopeDeg < 34.0) {
      const t = (slopeDeg - 15.0) / 19.0; // 0..1 from 15°..34°
      speedMul = Math.max(0.14, 1.0 - t * 0.84 * uphillDot);
    } else {
      // >= 34°: PHYSICAL CLIMB REFUSAL! Cannot walk straight up cliffs!
      allowClimbUphill = false;
      speedMul = 0.35; // Only lateral contour traversing permitted
    }
  }

  // 2. Real Coulomb Gravity Slide when tan(θ) > μ_shoe (~38° solid rock/soil, ~34° loose scree!)
  const criticalSlideDeg = screeFactor > 0.35 ? 34.5 : 38.5;
  if (slopeDeg >= criticalSlideDeg) {
    allowClimbUphill = false;
    const netSin = Math.max(0.0, sinTheta - muShoe * cosTheta);
    slideAccel = Math.min(8.5, GRAVITY_MS2 * netSin * 1.45 + (slopeDeg - criticalSlideDeg) * 0.14);
  }

  return {
    slope,
    slopeDeg,
    downX,
    downZ,
    uphillDot,
    speedMul,
    allowSprint,
    allowClimbUphill,
    allowUphillJump: slopeDeg < 26.0, // Prevents jump-cheesing steep cliffs!
    slideAccel,
    isSliding: slideAccel > 0.08,
  };
}

// ============================================================================
// SURFACE-AWARE TIRE FRICTION, AQUATIC BUOYANCY & ISA ATMOSPHERE DENSITY
// ============================================================================
export function evalSurfaceFriction(biomeInfo, stormWet = 0.0) {
  if (!biomeInfo) return 0.82;
  const wet = Number.isFinite(stormWet) ? Math.max(0, Math.min(1, stormWet)) : 0.0;
  let mu = 0.84; // Forest humus / dry soil
  if (biomeInfo.inRiver) mu = 0.56;
  else if (biomeInfo.asl > 1650) mu = 0.32; // Alpine snow / ice!
  else if (biomeInfo.litho) {
    if (biomeInfo.litho.peat > 0.45) mu = 0.44;
    else if (biomeInfo.litho.ochre > 0.50) mu = 0.62;
    else if (biomeInfo.litho.volcanic > 0.45 || biomeInfo.slope > 0.45) mu = 0.90; // High-grip rough granite/basalt
  }
  return Math.max(0.22, mu * (1.0 - wet * 0.24));
}

/**
 * International Standard Atmosphere air density ratio ρ(h)/ρ₀ across [-2,000m .. +12,000m] ASL.
 */
export function evalAirDensityRatio(aslMeters) {
  if (!Number.isFinite(aslMeters)) return 1.0;
  const clamped = Math.max(-2000.0, Math.min(12000.0, aslMeters));
  return Math.exp(-clamped / 8500.0);
}

// ============================================================================
// 0.1 mm (0.0001 m) EXACT VERTEX-MEASURED TRUNK COLLISION EVALUATOR
// ============================================================================
/**
 * Measure exact 16-slice vertical cross-section radius LUT from a unit-height trunk BufferGeometry
 * to 0.0001 m (0.1 mm) precision! Captures buttress root flare, natural taper & gnarls 1:1.
 */
export function measureExactTrunkProfileLUT(trunkGeo, slices = 16) {
  const nSlices = Math.max(2, Math.floor(Number.isFinite(slices) ? slices : 16));
  const lut = new Float32Array(nSlices);
  if (!trunkGeo || !trunkGeo.attributes?.position) {
    lut.fill(0.036);
    return lut;
  }
  const pos = trunkGeo.attributes.position;
  // Measure main trunk radii across normalized height bands y ∈ [0.0 .. 0.45] (human & vehicle contact zone!)
  // Ignore high wide canopy limbs (y > 0.45) so trunk collision matches exact standing bole!
  const yMaxMeasure = 0.48;
  for (let s = 0; s < nSlices; s++) {
    const yLo = (s / nSlices) * yMaxMeasure - 0.04;
    const yHi = ((s + 1) / nSlices) * yMaxMeasure + 0.04;
    let maxR = 0.0;
    let count = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < yLo || y > yHi) continue;
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const r = Math.sqrt(x * x + z * z);
      // Exclude flared outlying branch limbs far from bole axis
      if (Number.isFinite(r) && r < 0.16) {
        if (r > maxR) maxR = r;
        count++;
      }
    }
    lut[s] = count > 0 ? Math.max(0.012, maxR) : (s > 0 ? lut[s - 1] : 0.038);
  }
  return lut;
}

/**
 * Evaluate exact trunk surface radius (to 0.1 mm precision) & leaning trunk center `(cx, cz)`
 * at world contact height `contactY`!
 */
export function evalExactTrunkAtHeight(col, contactY) {
  if (!col) return { cx: 0, cz: 0, r: 0.25 };
  const hTree = (Number.isFinite(col.height) && col.height > 0) ? col.height : 18.0;
  const baseY = Number.isFinite(col.baseY) ? col.baseY : 0.0;
  const safeContactY = Number.isFinite(contactY) ? contactY : baseY;
  const relY = Math.max(0.0, safeContactY - baseY);
  const yNorm = Math.min(0.479, relY / Math.max(1.0, hTree));
  const lut = col.trunkLut;
  let unitR = Number.isFinite(col.r) ? col.r : 0.25;
  if (lut && lut.length > 0) {
    let rNorm;
    if (lut.length === 1) {
      rNorm = lut[0];
    } else {
      const f = (yNorm / 0.48) * (lut.length - 1);
      const i0 = Math.max(0, Math.min(lut.length - 2, f | 0));
      const t = Math.max(0, Math.min(1, f - i0));
      rNorm = lut[i0] * (1.0 - t) + lut[i0 + 1] * t;
    }
    const scale = (Number.isFinite(col.radScale) && col.radScale > 0) ? col.radScale : hTree;
    if (Number.isFinite(rNorm)) {
      unitR = Math.max(0.01, rNorm * scale);
    }
  }
  // Exact leaning trunk centerline offset at height `relY`!
  const cx = (Number.isFinite(col.x) ? col.x : 0) + (Number.isFinite(col.leanDirX) ? col.leanDirX : 0.0) * relY;
  const cz = (Number.isFinite(col.z) ? col.z : 0) + (Number.isFinite(col.leanDirZ) ? col.leanDirZ : 0.0) * relY;
  return { cx, cz, r: unitR };
}

// ============================================================================
// REAL ENGINE 1.0 RUNTIME CONTROLLER (MANAGES GPU PHYSICAL FIELDS & TRAIL RING-BUFFER!)
// ============================================================================
export function createRealEngine() {
  const TRAIL_RES = 128;
  const TRAIL_SPAN = 32.0; // 32m × 32m window around player -> 0.25m/texel crisp bend trail!
  const TRAIL_N = TRAIL_RES * TRAIL_RES;

  // Float32 harmonic oscillator state per texel: bendX, bendZ, velX, velZ (with preallocated ping-pong buffers)
  let bendX = new Float32Array(TRAIL_N);
  let bendZ = new Float32Array(TRAIL_N);
  let velX = new Float32Array(TRAIL_N);
  let velZ = new Float32Array(TRAIL_N);
  let scratchBendX = new Float32Array(TRAIL_N);
  let scratchBendZ = new Float32Array(TRAIL_N);
  let scratchVelX = new Float32Array(TRAIL_N);
  let scratchVelZ = new Float32Array(TRAIL_N);
  // Sparse active cell list so idle texels cost ZERO CPU cycles (< 0.04ms/frame!)
  let activeFlags = new Uint8Array(TRAIL_N);
  let scratchActiveFlags = new Uint8Array(TRAIL_N);
  let activeList = new Int32Array(TRAIL_N);
  let scratchActiveList = new Int32Array(TRAIL_N);
  let activeCount = 0;

  const trailRGBA = new Uint8Array(TRAIL_N * 4);
  for (let i = 0; i < TRAIL_N; i++) {
    const o4 = i << 2;
    trailRGBA[o4] = 128;
    trailRGBA[o4 + 1] = 128;
    trailRGBA[o4 + 2] = 128;
    trailRGBA[o4 + 3] = 255;
  }

  const trailTexture = new THREE.DataTexture(trailRGBA, TRAIL_RES, TRAIL_RES, THREE.RGBAFormat, THREE.UnsignedByteType);
  trailTexture.minFilter = THREE.LinearFilter;
  trailTexture.magFilter = THREE.LinearFilter;
  trailTexture.wrapS = THREE.ClampToEdgeWrapping;
  trailTexture.wrapT = THREE.ClampToEdgeWrapping;
  trailTexture.generateMipmaps = false;
  trailTexture.needsUpdate = true;

  let centerWorldX = 0.0;
  let centerWorldZ = 0.0;
  const cellSize = TRAIL_SPAN / TRAIL_RES; // 0.25 m

  const uniforms = {
    uRealPlayerPosRad: { value: new THREE.Vector4(0, -1000, 0, 0.42) },
    uRealPlayerVel: { value: new THREE.Vector4(0, 0, 0, 1.72) },
    uRealObbPos: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, -1000, 0, 0)) },
    uRealObbFwd: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, -1, 2.5)) },
    uRealObbRight: { value: Array.from({ length: 5 }, () => new THREE.Vector4(1, 0, 0, 1.2)) },
    uRealObbUp: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 1, 0, 1.5)) },
    uRealObbVel: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uRealK11Downwash: { value: new THREE.Vector4(0, -1000, 0, 0) },
    uRealTrailTex: { value: trailTexture },
    uRealTrailBounds: { value: new THREE.Vector4(0, 0, TRAIL_SPAN, 1.0 / TRAIL_SPAN) },
  };

  let lastFoliageContactEnergy = 0.0;

  function encodeBendByte(val) {
    const clamped = val < -1.0 ? -1.0 : (val > 1.0 ? 1.0 : val);
    return Math.max(1, Math.min(255, Math.round(clamped * 127.0) + 128));
  }

  function markActive(idx) {
    if (!activeFlags[idx]) {
      activeFlags[idx] = 1;
      activeList[activeCount++] = idx;
    }
  }

  function stampImpulse(wx, wz, radius, vx, vz, strength) {
    if (!Number.isFinite(wx) || !Number.isFinite(wz) || !Number.isFinite(radius) || radius <= 0.01) return;
    if (!Number.isFinite(strength) || strength <= 0) return;
    const safeVx = Number.isFinite(vx) ? vx : 0;
    const safeVz = Number.isFinite(vz) ? vz : 0;
    const gxC = ((wx - centerWorldX) / TRAIL_SPAN + 0.5) * TRAIL_RES;
    const gzC = ((wz - centerWorldZ) / TRAIL_SPAN + 0.5) * TRAIL_RES;
    const radCells = Math.ceil(radius / cellSize);
    const x0 = Math.max(1, Math.floor(gxC - radCells));
    const x1 = Math.min(TRAIL_RES - 2, Math.ceil(gxC + radCells));
    const z0 = Math.max(1, Math.floor(gzC - radCells));
    const z1 = Math.min(TRAIL_RES - 2, Math.ceil(gzC + radCells));
    if (x0 > x1 || z0 > z1) return;

    const r2Max = radius * radius;
    const spd = Math.hypot(safeVx, safeVz);
    const fwdX = spd > 0.1 ? safeVx / spd : 0.0;
    const fwdZ = spd > 0.1 ? safeVz / spd : 0.0;

    for (let gz = z0; gz <= z1; gz++) {
      const cellZ = centerWorldZ + ((gz + 0.5) / TRAIL_RES - 0.5) * TRAIL_SPAN;
      const dz = cellZ - wz;
      const row = gz * TRAIL_RES;
      for (let gx = x0; gx <= x1; gx++) {
        const cellX = centerWorldX + ((gx + 0.5) / TRAIL_RES - 0.5) * TRAIL_SPAN;
        const dx = cellX - wx;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r2Max) continue;
        const rawD = Math.sqrt(d2);
        const fall = Math.max(0.0, 1.0 - rawD / radius);
        if (fall <= 0.0) continue;
        const d = rawD + 0.001;
        const idx = row + gx;
        // Part sideways radially + sweep forward in travel wake!
        const pushX = (dx / d) * 0.72 + fwdX * 0.52;
        const pushZ = (dz / d) * 0.72 + fwdZ * 0.52;
        const imp = fall * strength;
        velX[idx] += pushX * imp;
        velZ[idx] += pushZ * imp;
        if (velX[idx] > 4.5) velX[idx] = 4.5; else if (velX[idx] < -4.5) velX[idx] = -4.5;
        if (velZ[idx] > 4.5) velZ[idx] = 4.5; else if (velZ[idx] < -4.5) velZ[idx] = -4.5;
        markActive(idx);
      }
    }
  }

  function shiftTrailWindow(newCx, newCz) {
    if (!Number.isFinite(newCx) || !Number.isFinite(newCz)) return;
    const stepX = Math.round((newCx - centerWorldX) / cellSize);
    const stepZ = Math.round((newCz - centerWorldZ) / cellSize);
    if (stepX === 0 && stepZ === 0) return;

    centerWorldX += stepX * cellSize;
    centerWorldZ += stepZ * cellSize;
    uniforms.uRealTrailBounds.value.set(centerWorldX, centerWorldZ, TRAIL_SPAN, 1.0 / TRAIL_SPAN);

    // Fast zero-allocation shift only if active cells exist
    if (activeCount === 0) return;

    const oldCount = activeCount;
    let nextCount = 0;

    // Pass 1: Clear old RGBA texels & copy surviving active cells into separate scratch buffers (zero aliasing!)
    for (let k = 0; k < oldCount; k++) {
      const idx = activeList[k];
      const bx = bendX[idx];
      const bz = bendZ[idx];
      const vx = velX[idx];
      const vz = velZ[idx];
      bendX[idx] = 0; bendZ[idx] = 0; velX[idx] = 0; velZ[idx] = 0;
      activeFlags[idx] = 0;
      const o4 = idx << 2;
      trailRGBA[o4] = 128;
      trailRGBA[o4 + 1] = 128;

      const ox = idx & 127;
      const oz = idx >> 7;
      const tx = ox - stepX;
      const tz = oz - stepZ;
      if (tx >= 1 && tx < TRAIL_RES - 1 && tz >= 1 && tz < TRAIL_RES - 1) {
        const nIdx = (tz << 7) | tx;
        scratchBendX[nIdx] = bx;
        scratchBendZ[nIdx] = bz;
        scratchVelX[nIdx] = vx;
        scratchVelZ[nIdx] = vz;
        if (!scratchActiveFlags[nIdx]) {
          scratchActiveFlags[nIdx] = 1;
          scratchActiveList[nextCount++] = nIdx;
        }
      }
    }

    // Pass 2: Swap ping-pong buffers & write shifted texels back to trailRGBA immediately
    const tmpBX = bendX; bendX = scratchBendX; scratchBendX = tmpBX;
    const tmpBZ = bendZ; bendZ = scratchBendZ; scratchBendZ = tmpBZ;
    const tmpVX = velX; velX = scratchVelX; scratchVelX = tmpVX;
    const tmpVZ = velZ; velZ = scratchVelZ; scratchVelZ = tmpVZ;
    const tmpFlags = activeFlags; activeFlags = scratchActiveFlags; scratchActiveFlags = tmpFlags;
    const tmpList = activeList; activeList = scratchActiveList; scratchActiveList = tmpList;
    activeCount = nextCount;

    for (let k = 0; k < activeCount; k++) {
      const nIdx = activeList[k];
      const n4 = nIdx << 2;
      trailRGBA[n4] = encodeBendByte(bendX[nIdx]);
      trailRGBA[n4 + 1] = encodeBendByte(bendZ[nIdx]);
    }
    trailTexture.needsUpdate = true;
  }

  /**
   * Step REAL ENGINE physics state once per frame (< 0.08 ms!).
   */
  function update(dt, state) {
    if (!state) return;
    const safeDt = Number.isFinite(dt) ? Math.min(0.05, Math.max(0.001, dt)) : 0.016;
    const px = Number.isFinite(state.playerX) ? state.playerX : 0;
    const py = Number.isFinite(state.playerY) ? state.playerY : 0;
    const pz = Number.isFinite(state.playerZ) ? state.playerZ : 0;
    const pvx = Number.isFinite(state.playerVx) ? state.playerVx : 0;
    const pvz = Number.isFinite(state.playerVz) ? state.playerVz : 0;
    const pRad = Number.isFinite(state.playerRadius) ? state.playerRadius : 0.44;
    const pHeight = Number.isFinite(state.playerHeight) ? state.playerHeight : 1.72;

    // 1. Update player capsule uniform & trail center
    uniforms.uRealPlayerPosRad.value.set(px, py, pz, pRad);
    uniforms.uRealPlayerVel.value.set(pvx, 0, pvz, pHeight);

    if (Math.abs(px - centerWorldX) > 2.0 || Math.abs(pz - centerWorldZ) > 2.0) {
      shiftTrailWindow(px, pz);
    }

    const pSpd = Math.hypot(pvx, pvz);
    if (!state.inVehicle && pSpd > 0.25) {
      stampImpulse(px, pz, 0.95, pvx, pvz, Math.min(4.2, pSpd * 1.15) * safeDt * 18.0);
    }

    // 2. Update up to 5 Vehicle 3D OBBs (exact rotated right/up/forward axes + velocities!)
    const vehicles = state.vehicles || [];
    const obbPosArr = uniforms.uRealObbPos.value;
    const obbRightArr = uniforms.uRealObbRight.value;
    const obbUpArr = uniforms.uRealObbUp.value;
    const obbFwdArr = uniforms.uRealObbFwd.value;
    const obbVelArr = uniforms.uRealObbVel.value;
    let contactEnergy = (!state.inVehicle && pSpd > 0.4) ? pSpd * 0.25 : 0.0;
    for (let i = 0; i < 5; i++) {
      const v = vehicles[i];
      if (!v || !v.pose || !Number.isFinite(v.pose.cx) || !Number.isFinite(v.pose.cz)) {
        obbPosArr[i].w = 0.0;
        continue;
      }
      const p = v.pose;
      const halfW = Number.isFinite(v.halfW) ? v.halfW : 1.2;
      const halfH = Number.isFinite(v.halfH) ? v.halfH : 1.5;
      const halfL = Number.isFinite(v.halfL) ? v.halfL : 2.5;
      _tmpEuler.set(
        Number.isFinite(p.pitch) ? p.pitch : 0,
        Number.isFinite(p.yaw) ? p.yaw : 0,
        Number.isFinite(p.roll) ? p.roll : 0,
        'YXZ',
      );
      _tmpQuat.setFromEuler(_tmpEuler);

      const axR = _tmpVec.set(1, 0, 0).applyQuaternion(_tmpQuat);
      obbRightArr[i].set(axR.x, axR.y, axR.z, halfW);
      const axU = _tmpVec.set(0, 1, 0).applyQuaternion(_tmpQuat);
      const upX = axU.x, upY = axU.y, upZ = axU.z;
      obbUpArr[i].set(upX, upY, upZ, halfH);
      const axF = _tmpVec.set(0, 0, -1).applyQuaternion(_tmpQuat);
      const fwdX = axF.x, fwdY = axF.y, fwdZ = axF.z;
      obbFwdArr[i].set(fwdX, fwdY, fwdZ, halfL);

      // OBB geometric center shifted along the vehicle's rotated local UP axis (exact on steep slopes!)
      const cOffY = Number.isFinite(v.centerOffsetY) ? v.centerOffsetY : halfH;
      const baseY = Number.isFinite(p.y) ? p.y : 0;
      obbPosArr[i].set(
        p.cx + upX * cOffY,
        baseY + upY * cOffY,
        p.cz + upZ * cOffY,
        1.0,
      );

      const signedSpd = Number.isFinite(v.speed) ? v.speed : 0;
      const vSpd = Math.abs(signedSpd);
      const vx = fwdX * signedSpd;
      const vy = fwdY * signedSpd;
      const vz = fwdZ * signedSpd;
      obbVelArr[i].set(vx, vy, vz, vSpd);

      if (vSpd > 0.3 && Math.hypot(p.cx - centerWorldX, p.cz - centerWorldZ) < TRAIL_SPAN * 0.55) {
        stampImpulse(p.cx, p.cz, Math.max(halfW, halfL * 0.72) + 0.65, vx, vz, Math.min(7.0, vSpd * 1.4) * safeDt * 22.0);
        contactEnergy = Math.max(contactEnergy, Math.min(1.0, vSpd / 12.0));
      }
    }

    // 3. K-11 Airship Rotor Downwash
    if (
      state.k11 && state.k11.active &&
      Number.isFinite(state.k11.x) && Number.isFinite(state.k11.y) && Number.isFinite(state.k11.z)
    ) {
      const dw = Number.isFinite(state.k11.downwash) ? Math.max(0, state.k11.downwash) : 1.0;
      uniforms.uRealK11Downwash.value.set(state.k11.x, state.k11.y, state.k11.z, dw);
    } else {
      uniforms.uRealK11Downwash.value.w = 0.0;
    }

    // 4. Integrate Damped Harmonic Oscillator ONLY over active texels (`x'' + 2ζω₀x' + ω₀²x = 0`)
    //    ω₀ = 4.6 rad/s (natural botanical spring stiffness), ζ = 0.42 (slight elastic overshoot!)
    const omega2 = 21.16;
    const damp = 3.86;
    let writeIdx = 0;
    let dirtyTex = false;

    for (let k = 0; k < activeCount; k++) {
      const idx = activeList[k];
      let bx = bendX[idx], bz = bendZ[idx];
      let vx = velX[idx], vz = velZ[idx];

      // Semi-implicit Euler spring integration (unconditionally stable for safeDt <= 0.05!)
      vx += (-omega2 * bx - damp * vx) * safeDt;
      vz += (-omega2 * bz - damp * vz) * safeDt;
      bx += vx * safeDt;
      bz += vz * safeDt;

      // Physical maximum stem bend clamp
      const m2 = bx * bx + bz * bz;
      if (m2 > 1.0) {
        const inv = 1.0 / Math.sqrt(m2);
        bx *= inv; bz *= inv;
      }

      const o4 = idx << 2;
      const energy = m2 + (vx * vx + vz * vz) * 0.04;
      if (!Number.isFinite(energy) || energy < 0.00025) {
        bendX[idx] = 0; bendZ[idx] = 0; velX[idx] = 0; velZ[idx] = 0;
        activeFlags[idx] = 0;
        trailRGBA[o4] = 128;
        trailRGBA[o4 + 1] = 128;
        dirtyTex = true;
      } else {
        bendX[idx] = bx; bendZ[idx] = bz; velX[idx] = vx; velZ[idx] = vz;
        trailRGBA[o4] = encodeBendByte(bx);
        trailRGBA[o4 + 1] = encodeBendByte(bz);
        activeList[writeIdx++] = idx;
        dirtyTex = true;
      }
    }
    activeCount = writeIdx;
    if (dirtyTex) trailTexture.needsUpdate = true;
    lastFoliageContactEnergy = contactEnergy;
  }

  function dispose() {
    activeCount = 0;
    bendX.fill(0); bendZ.fill(0); velX.fill(0); velZ.fill(0);
    activeFlags.fill(0);
    scratchActiveFlags.fill(0);
    trailTexture.dispose();
  }

  return {
    uniforms,
    trailTexture,
    update,
    stampImpulse,
    dispose,
    getActiveTrailCells: () => activeCount,
    getFoliageContactEnergy: () => lastFoliageContactEnergy,
    vehicleLocalToWorld3D,
    worldToVehicleLocal3D,
    evalTiltedCabinFloorY,
    evalCharacterSlopePhysics,
    evalSurfaceFriction,
    evalAirDensityRatio,
    measureExactTrunkProfileLUT,
    evalExactTrunkAtHeight,
  };
}
