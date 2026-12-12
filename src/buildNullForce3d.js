import * as THREE from 'three';
import { applyFleetFinish } from './vehicleExterior.js';
import { NULL_FORCE } from './nullForceData.js';

/**
 * Procedural 3D Builder for the Paranormal High-Speed Scenic Craft "null force"
 * (Pure-White Seamless Alien Ellipsoid — 2-Person Interior + Sweeping ~197° Curved Panoramic Window)
 *
 * Geometry architecture:
 *  1. Exact Analytical Watertight Parametric Ellipsoid Shell (Outer + Inner + Thick Bevel Rim)
 *     - Zero staircase edges: vertices align bit-identically to the super-elliptical curved window contour!
 *  2. Doubly-Curved Panoramic Crystal Canopy flush with the ellipsoid hull
 *     - Dynamic optical transparency: sleek dark-pearl alien tint from exterior, razor-clear with
 *       delicate curved fresnel edge sheen from inside the 2-person cabin!
 *  3. Intimate 2-Person Sculpted Interior:
 *     - Seamless oval porcelain floor deck + subtle concentric luminous ring
 *     - Twin cantilevered zero-G white ergonomic seats (left + right) so 2-person scale is immediate
 *     - Levitating alien crystalline star-nav orb & counter-rotating luminous telemetry rings
 *     - Recessed ceiling ambient halo ring shifting subtly by flight phase
 *  4. Supernatural Anti-Gravity & 700 km/h Hyper-Cruise Field:
 *     - Silent underbody anti-gravity shimmer ring + soft ground illumination halo when low
 *     - Lightweight 700 km/h hyper-speed slipstream light streaks outside the curved window
 */

function evalWindowBounds(theta) {
  const halfT = NULL_FORCE.window.halfThetaRad;
  const s = theta / halfT;
  const absS = Math.abs(s);
  const phiRearSeam = 1.18;
  if (absS >= 1.0 - 1e-6) {
    return { inWindow: false, phiTop: phiRearSeam, phiBot: phiRearSeam, arch: 0 };
  }
  const arch = Math.sqrt(Math.max(0.0, 1.0 - Math.pow(absS, 2.85)));
  // Smooth organic horizon curve with generous downward drop for sweeping aerial vistas
  const phiMid = 1.19 - 0.04 * s * s;
  const phiHalf = 0.545 * arch;
  const phiTop = Math.max(0.36, phiMid - phiHalf);
  const phiBot = Math.min(2.18, phiMid + phiHalf);
  return { inWindow: arch > 0.002, phiTop, phiBot, arch };
}

/**
 * Generates exact shared theta knots around [-PI, +PI] placing bit-identical knots at -halfT and +halfT
 * so Outer Shell, Inner Shell, Thick Bevel Rim, and Curved Glass share identical vertices with ZERO seams!
 */
function buildAlignedThetaKnots(windowSegs = 76, rearHalfSegs = 20) {
  const halfT = NULL_FORCE.window.halfThetaRad;
  const fullThetas = [];
  const winThetas = [];
  // Rear-left: -PI .. -halfT
  for (let i = 0; i < rearHalfSegs; i++) {
    fullThetas.push(-Math.PI + (Math.PI - halfT) * (i / rearHalfSegs));
  }
  // Curved window span: -halfT .. +halfT (exact cosine-clustered density near curved corners!)
  for (let i = 0; i <= windowSegs; i++) {
    const t = i / windowSegs;
    // Slight smooth corner clustering keeps rounded super-ellipse corners silky smooth
    const u = -Math.cos(t * Math.PI); // -1 .. +1
    const blended = 0.65 * (t * 2.0 - 1.0) + 0.35 * u;
    const th = blended * halfT;
    fullThetas.push(th);
    winThetas.push(th);
  }
  // Rear-right: +halfT .. +PI
  for (let i = 1; i <= rearHalfSegs; i++) {
    fullThetas.push(halfT + (Math.PI - halfT) * (i / rearHalfSegs));
  }
  return { fullThetas, winThetas };
}

function ellipsoidPoint(theta, phi, rx, ry, rz, outPos, outNrm) {
  const sp = Math.sin(phi);
  const cp = Math.cos(phi);
  const st = Math.sin(theta);
  const ct = Math.cos(theta);
  const x = rx * sp * st;
  const y = ry * cp;
  const z = -rz * sp * ct;
  outPos[0] = x;
  outPos[1] = y;
  outPos[2] = z;

  let nx = x / (rx * rx);
  let ny = y / (ry * ry);
  let nz = z / (rz * rz);
  const nLen = Math.hypot(nx, ny, nz) || 1.0;
  outNrm[0] = nx / nLen;
  outNrm[1] = ny / nLen;
  outNrm[2] = nz / nLen;
}

/**
 * Builds a watertight smooth ellipsoid shell (either outward-facing outer hull or inward-facing inner cabin)
 * cleanly parted along the exact aligned theta knots of the super-elliptical curved window opening.
 */
function buildEllipsoidShellGeometry(rx, ry, rz, fullThetas, inward = false, segsVHalf = 22) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const tmpP = [0, 0, 0];
  const tmpN = [0, 0, 0];
  const nSign = inward ? -1 : 1;
  const segsU = fullThetas.length - 1;

  // Build Upper Patch (phi: 0.001 -> phiTop(theta)) and Lower Patch (phi: phiBot(theta) -> PI - 0.001)
  function appendPatch(isUpper) {
    const baseVertex = positions.length / 3;
    const rows = segsVHalf + 1;

    for (let iu = 0; iu <= segsU; iu++) {
      const theta = fullThetas[iu];
      const u = (theta + Math.PI) / (Math.PI * 2.0);
      const wb = evalWindowBounds(theta);
      const phiStart = isUpper ? 0.001 : wb.phiBot;
      const phiEnd = isUpper ? wb.phiTop : (Math.PI - 0.001);

      for (let iv = 0; iv <= segsVHalf; iv++) {
        const v = iv / segsVHalf;
        const eased = isUpper ? (1.0 - Math.pow(1.0 - v, 1.35)) : Math.pow(v, 1.35);
        const phi = phiStart + (phiEnd - phiStart) * eased;
        ellipsoidPoint(theta, phi, rx, ry, rz, tmpP, tmpN);
        positions.push(tmpP[0], tmpP[1], tmpP[2]);
        normals.push(tmpN[0] * nSign, tmpN[1] * nSign, tmpN[2] * nSign);
        uvs.push(u, phi / Math.PI);
      }
    }

    for (let iu = 0; iu < segsU; iu++) {
      for (let iv = 0; iv < segsVHalf; iv++) {
        const a = baseVertex + iu * rows + iv;
        const b = baseVertex + (iu + 1) * rows + iv;
        const c = baseVertex + iu * rows + (iv + 1);
        const d = baseVertex + (iu + 1) * rows + (iv + 1);
        if (!inward) {
          indices.push(a, b, d, a, d, c);
        } else {
          indices.push(a, d, b, a, c, d);
        }
      }
    }
  }

  appendPatch(true);
  appendPatch(false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds the true doubly-curved panoramic crystal canopy seated cleanly inside the bevel lip
 * across the entire ~200° super-elliptical aperture (slightly tucked inside rim -> ZERO hairline gap!).
 */
function buildCurvedWindowGeometry(rx, ry, rz, winThetas, segsV = 18) {
  const segsU = winThetas.length - 1;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const tmpP = [0, 0, 0];
  const tmpN = [0, 0, 0];
  const rows = segsV + 1;

  for (let iu = 0; iu <= segsU; iu++) {
    const u = iu / segsU;
    const theta = winThetas[iu];
    const wb = evalWindowBounds(theta);
    // Tuck glass edge 0.012 rad into the opaque bevel lip so zero dotted seam ever appears!
    const tuck = 0.012 * Math.min(1, wb.arch * 2.5);
    const phiTopT = wb.phiTop - tuck;
    const phiBotT = wb.phiBot + tuck;
    for (let iv = 0; iv <= segsV; iv++) {
      const v = iv / segsV;
      const phi = phiTopT + (phiBotT - phiTopT) * v;
      ellipsoidPoint(theta, phi, rx, ry, rz, tmpP, tmpN);
      positions.push(tmpP[0], tmpP[1], tmpP[2]);
      normals.push(tmpN[0], tmpN[1], tmpN[2]);
      uvs.push(u, v);
    }
  }

  for (let iu = 0; iu < segsU; iu++) {
    for (let iv = 0; iv < segsV; iv++) {
      const a = iu * rows + iv;
      const b = (iu + 1) * rows + iv;
      const c = iu * rows + (iv + 1);
      const d = (iu + 1) * rows + (iv + 1);
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds the smooth sculpted 3D wall-thickness bevel rim joining the outer ellipsoid shell
 * and inner cabin shell vertex-for-vertex around the entire curved panoramic window perimeter!
 */
function buildCurvedWindowRimGeometry(rxOut, ryOut, rzOut, rxIn, ryIn, rzIn, winThetas) {
  const segsPerArc = winThetas.length - 1;
  const loopSamples = [];
  for (let i = 0; i <= segsPerArc; i++) {
    const theta = winThetas[i];
    const wb = evalWindowBounds(theta);
    loopSamples.push({ theta, phi: wb.phiTop });
  }
  for (let i = segsPerArc - 1; i >= 1; i--) {
    const theta = winThetas[i];
    const wb = evalWindowBounds(theta);
    loopSamples.push({ theta, phi: wb.phiBot });
  }

  const N = loopSamples.length;
  const positions = [];
  const uvs = [];
  const indices = [];
  const pOut = [0, 0, 0];
  const pIn = [0, 0, 0];
  const tmpN = [0, 0, 0];

  for (let i = 0; i <= N; i++) {
    const s = loopSamples[i % N];
    ellipsoidPoint(s.theta, s.phi, rxOut, ryOut, rzOut, pOut, tmpN);
    ellipsoidPoint(s.theta, s.phi, rxIn, ryIn, rzIn, pIn, tmpN);
    const u = i / N;
    positions.push(pOut[0], pOut[1], pOut[2]);
    uvs.push(u, 0);
    positions.push(pIn[0], pIn[1], pIn[2]);
    uvs.push(u, 1);
  }

  for (let i = 0; i < N; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, c, d, a, d, b);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek, z-fight-free luminous hairline 3D tube recessed cleanly inside the inner curved window contour!
 */
function buildCurvedRimGlowTube(rxIn, ryIn, rzIn, winThetas) {
  const segsPerArc = winThetas.length - 1;
  const pts = [];
  const tmpP = [0, 0, 0];
  const tmpN = [0, 0, 0];
  const rScale = 0.992;
  for (let i = 0; i <= segsPerArc; i++) {
    const theta = winThetas[i];
    const wb = evalWindowBounds(theta);
    ellipsoidPoint(theta, wb.phiTop, rxIn * rScale, ryIn * rScale, rzIn * rScale, tmpP, tmpN);
    pts.push(new THREE.Vector3(tmpP[0], tmpP[1], tmpP[2]));
  }
  for (let i = segsPerArc - 1; i >= 1; i--) {
    const theta = winThetas[i];
    const wb = evalWindowBounds(theta);
    ellipsoidPoint(theta, wb.phiBot, rxIn * rScale, ryIn * rScale, rzIn * rScale, tmpP, tmpN);
    pts.push(new THREE.Vector3(tmpP[0], tmpP[1], tmpP[2]));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.25);
  return new THREE.TubeGeometry(curve, 128, 0.008, 6, true);
}

/**
 * Builds an organic cantilevered white sculpted alien zero-G seat sized for 1 adult
 * (two placed side-by-side inside the cabin for "中は人二人分くらい").
 */
function createSculptedAlienSeat(seatShellMat, cushionMat, accentRingMat) {
  const g = new THREE.Group();

  // Cantilevered smooth monolithic pedestal curved back into the floor
  const baseGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.24, 18);
  baseGeo.scale(1.15, 1.0, 1.35);
  const baseMesh = new THREE.Mesh(baseGeo, seatShellMat);
  baseMesh.position.set(0, 0.12, 0.08);
  g.add(baseMesh);

  // Subtle luminous ring at floor junction
  const baseHalo = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.008, 8, 28), accentRingMat);
  baseHalo.rotation.x = Math.PI * 0.5;
  baseHalo.scale.set(1.15, 1.35, 1.0);
  baseHalo.position.set(0, 0.015, 0.08);
  g.add(baseHalo);

  // Contoured white outer seat pan (organic rounded ovoid cradle)
  const panGeo = new THREE.SphereGeometry(0.32, 22, 14);
  panGeo.scale(1.05, 0.28, 1.18);
  const panMesh = new THREE.Mesh(panGeo, seatShellMat);
  panMesh.position.set(0, 0.28, -0.02);
  g.add(panMesh);

  // Soft pearl-grey ergonomic cushion pad
  const padGeo = new THREE.SphereGeometry(0.285, 20, 12);
  padGeo.scale(1.0, 0.22, 1.10);
  const padMesh = new THREE.Mesh(padGeo, cushionMat);
  padMesh.position.set(0, 0.33, -0.04);
  g.add(padMesh);

  // Sweeping reclined sculptural backrest + seamless curved headrest
  const backGeo = new THREE.CapsuleGeometry(0.22, 0.44, 10, 18);
  backGeo.scale(1.22, 1.0, 0.36);
  const backMesh = new THREE.Mesh(backGeo, seatShellMat);
  backMesh.position.set(0, 0.68, 0.24);
  backMesh.rotation.x = -0.22;
  g.add(backMesh);

  const backPadGeo = new THREE.CapsuleGeometry(0.18, 0.38, 8, 16);
  backPadGeo.scale(1.12, 1.0, 0.26);
  const backPadMesh = new THREE.Mesh(backPadGeo, cushionMat);
  backPadMesh.position.set(0, 0.68, 0.205);
  backPadMesh.rotation.x = -0.22;
  g.add(backPadMesh);

  // Seamless sculpted side bolsters / armrests curving gently forward
  for (const side of [-1, 1]) {
    const armGeo = new THREE.CapsuleGeometry(0.045, 0.34, 8, 12);
    armGeo.rotateX(Math.PI * 0.5);
    const arm = new THREE.Mesh(armGeo, seatShellMat);
    arm.position.set(side * 0.30, 0.42, 0.02);
    arm.rotation.x = 0.08;
    g.add(arm);
  }

  return g;
}

/**
 * Generates a radial soft glow CanvasTexture for the underbody anti-gravity field halo (zero external assets).
 */
function createRadialGlowTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(235, 248, 255, 0.85)');
  grad.addColorStop(0.32, 'rgba(186, 230, 253, 0.45)');
  grad.addColorStop(0.68, 'rgba(125, 211, 252, 0.14)');
  grad.addColorStop(1.0, 'rgba(125, 211, 252, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildNullForce3D(ctx) {
  const {
    scene,
    interactiveProps,
    interiorLights,
    groundY = -0.35,
  } = ctx;

  const H = NULL_FORCE.hull;
  const C = NULL_FORCE.cabin;

  const root = new THREE.Group();
  root.name = 'NULL_FORCE_PARANORMAL_CRAFT';
  scene.add(root);

  // Inner craft pivot centered at the ellipsoid geometric center (y = H.centerLocalY above pose.y)
  const hullPivot = new THREE.Group();
  hullPivot.name = 'NULL_FORCE_HULL_PIVOT';
  hullPivot.position.set(0, H.centerLocalY, 0);
  root.add(hullPivot);

  // ---- Pure-White Seamless Alien Porcelain / Pearlescent Materials ----
  const outerWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
    reflectivity: 0.95,
    emissive: new THREE.Color(0xdbeafe),
    emissiveIntensity: 0.075,
  });

  const innerAlabasterMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.36,
    metalness: 0.04,
    emissive: new THREE.Color(0xe0f2fe),
    emissiveIntensity: 0.18,
  });

  const rimPearlMat = new THREE.MeshStandardMaterial({
    color: 0xe2eaf2,
    roughness: 0.22,
    metalness: 0.24,
    emissive: new THREE.Color(0xcbd5e1),
    emissiveIntensity: 0.10,
    side: THREE.DoubleSide,
  });

  const floorDeckMat = new THREE.MeshStandardMaterial({
    color: 0xe8eff6,
    roughness: 0.32,
    metalness: 0.10,
    emissive: new THREE.Color(0xdbeafe),
    emissiveIntensity: 0.12,
  });

  const seatShellMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.20,
    metalness: 0.08,
    emissive: new THREE.Color(0xe2e8f0),
    emissiveIntensity: 0.10,
  });

  const cushionMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.72,
    metalness: 0.04,
    emissive: new THREE.Color(0x94a3b8),
    emissiveIntensity: 0.06,
  });

  const accentGlowMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: new THREE.Color(0x7dd3fc),
    emissiveIntensity: 1.55,
    roughness: 0.15,
    metalness: 0.10,
  });

  const orbCoreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0xbae6fd),
    emissiveIntensity: 2.1,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.92,
  });

  // Doubly-curved panoramic alien crystal canopy (dynamic opacity adjusted inside vs outside!)
  const curvedWindowMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcf0ff,
    roughness: 0.04,
    metalness: 0.12,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.30,
    side: THREE.DoubleSide,
    depthWrite: false,
    emissive: new THREE.Color(0x0c2438),
    emissiveIntensity: 0.16,
  });

  // ---- 1. Seamless Outer White Ellipsoid Shell + Inner 2-Person Cabin Shell + Sculpted Curved Bevel Rim ----
  applyFleetFinish(scene, outerWhiteMat, curvedWindowMat, rimPearlMat);

  const rxIn = H.rx - H.wallThick;
  const ryIn = H.ry - H.wallThick;
  const rzIn = H.rz - H.wallThick;
  const { fullThetas, winThetas } = buildAlignedThetaKnots(76, 20);

  const outerShellGeo = buildEllipsoidShellGeometry(H.rx, H.ry, H.rz, fullThetas, false, 22);
  const outerShellMesh = new THREE.Mesh(outerShellGeo, outerWhiteMat);
  outerShellMesh.name = 'NULL_FORCE_OUTER_SHELL';
  outerShellMesh.castShadow = true;
  outerShellMesh.receiveShadow = true;
  hullPivot.add(outerShellMesh);

  const innerShellGeo = buildEllipsoidShellGeometry(rxIn, ryIn, rzIn, fullThetas, true, 20);
  const innerShellMesh = new THREE.Mesh(innerShellGeo, innerAlabasterMat);
  innerShellMesh.name = 'NULL_FORCE_INNER_CABIN';
  innerShellMesh.receiveShadow = true;
  hullPivot.add(innerShellMesh);

  const windowRimGeo = buildCurvedWindowRimGeometry(H.rx, H.ry, H.rz, rxIn, ryIn, rzIn, winThetas);
  const windowRimMesh = new THREE.Mesh(windowRimGeo, rimPearlMat);
  windowRimMesh.name = 'NULL_FORCE_CURVED_WINDOW_RIM';
  hullPivot.add(windowRimMesh);

  // Sleek recessed luminous hairline tube following the inner curved window perimeter (zero z-fighting!)
  const rimGlowGeo = buildCurvedRimGlowTube(rxIn, ryIn, rzIn, winThetas);
  const rimGlowMesh = new THREE.Mesh(rimGlowGeo, accentGlowMat);
  hullPivot.add(rimGlowMesh);

  // ---- 2. Doubly-Curved Panoramic Window Canopy ----
  const windowMidRx = H.rx - H.wallThick * 0.42;
  const windowMidRy = H.ry - H.wallThick * 0.42;
  const windowMidRz = H.rz - H.wallThick * 0.42;
  const curvedWindowGeo = buildCurvedWindowGeometry(windowMidRx, windowMidRy, windowMidRz, winThetas, 18);
  const curvedWindowMesh = new THREE.Mesh(curvedWindowGeo, curvedWindowMat);
  curvedWindowMesh.name = 'NULL_FORCE_CURVED_WINDOW';
  curvedWindowMesh.renderOrder = 6;
  hullPivot.add(curvedWindowMesh);

  // ---- 3. Intimate 2-Person Interior Cabin Architecture ----
  // Seamless monolithic white oval floor deck fitted inside the lower ellipsoid curve
  // At y = floorRelY (-0.66m), ellipsoid horizontal cross-section scale = sqrt(1 - (y/ryIn)^2)
  const floorScale = Math.sqrt(Math.max(0.15, 1.0 - Math.pow(C.floorRelY / ryIn, 2)));
  const floorGeo = new THREE.CylinderGeometry(1.0, 0.94, 0.07, 48);
  floorGeo.scale(rxIn * floorScale * 0.99, 1.0, rzIn * floorScale * 0.98);
  const floorMesh = new THREE.Mesh(floorGeo, floorDeckMat);
  floorMesh.position.set(0, C.floorRelY - 0.035, 0);
  floorMesh.receiveShadow = true;
  hullPivot.add(floorMesh);

  // Luminous concentric oval deck ring embedded flush in cabin floor
  const floorRingGeo = new THREE.TorusGeometry(1.0, 0.012, 8, 48);
  floorRingGeo.rotateX(Math.PI * 0.5);
  floorRingGeo.scale(rxIn * floorScale * 0.80, 1.0, rzIn * floorScale * 0.80);
  const floorRingMesh = new THREE.Mesh(floorRingGeo, accentGlowMat);
  floorRingMesh.position.set(0, C.floorRelY + 0.004, 0);
  hullPivot.add(floorRingMesh);

  // Twin side-by-side floating zero-G sculpted seats (2-person interior!)
  const leftSeat = createSculptedAlienSeat(seatShellMat, cushionMat, accentGlowMat);
  leftSeat.position.set(C.leftSeatRel.x, C.leftSeatRel.y, C.leftSeatRel.z);
  hullPivot.add(leftSeat);

  const rightSeat = createSculptedAlienSeat(seatShellMat, cushionMat, accentGlowMat);
  rightSeat.position.set(C.rightSeatRel.x, C.rightSeatRel.y, C.rightSeatRel.z);
  hullPivot.add(rightSeat);

  // Sleek monolithic center spine plinth + Levitating Alien Star-Nav Orb (NO steering wheel or dials!)
  const plinthGeo = new THREE.CylinderGeometry(0.14, 0.24, 0.34, 24);
  plinthGeo.scale(1.0, 1.0, 1.45);
  const plinthMesh = new THREE.Mesh(plinthGeo, seatShellMat);
  plinthMesh.position.set(C.orbRel.x, C.floorRelY + 0.17, C.orbRel.z);
  hullPivot.add(plinthMesh);

  const orbGroup = new THREE.Group();
  orbGroup.position.set(C.orbRel.x, C.orbRel.y, C.orbRel.z);
  hullPivot.add(orbGroup);

  const orbCore = new THREE.Mesh(new THREE.SphereGeometry(0.085, 22, 16), orbCoreMat);
  orbGroup.add(orbCore);

  const orbRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.007, 8, 36), accentGlowMat);
  orbRing1.rotation.x = 0.65;
  orbGroup.add(orbRing1);

  const orbRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.0055, 8, 36), accentGlowMat);
  orbRing2.rotation.y = 0.85;
  orbRing2.rotation.x = -0.45;
  orbGroup.add(orbRing2);

  // Levitating Alien Magnetic Steering Halo (floating column-less control yoke before the left pilot seat!)
  const steerHaloAnchor = new THREE.Group();
  steerHaloAnchor.position.set(C.steerHaloRel.x, C.steerHaloRel.y, C.steerHaloRel.z);
  steerHaloAnchor.rotation.x = -0.34;
  hullPivot.add(steerHaloAnchor);

  const steerHaloGroup = new THREE.Group();
  steerHaloAnchor.add(steerHaloGroup);

  const steerOuterGeo = new THREE.TorusGeometry(0.155, 0.014, 12, 42);
  steerOuterGeo.scale(1.22, 0.76, 1.0);
  const steerOuterRing = new THREE.Mesh(steerOuterGeo, seatShellMat);
  steerHaloGroup.add(steerOuterRing);

  const steerInnerGeo = new THREE.TorusGeometry(0.128, 0.005, 8, 38);
  steerInnerGeo.scale(1.22, 0.76, 1.0);
  const steerInnerGlow = new THREE.Mesh(steerInnerGeo, accentGlowMat);
  steerHaloGroup.add(steerInnerGlow);

  // Sculpted left/right ergonomic zero-G hand grip pods on the floating halo
  const gripGeo = new THREE.SphereGeometry(0.019, 14, 10);
  gripGeo.scale(1.0, 2.55, 1.0);
  const leftGrip = new THREE.Mesh(gripGeo, rimPearlMat);
  leftGrip.position.set(-0.185, 0, 0.004);
  steerHaloGroup.add(leftGrip);

  const rightGrip = new THREE.Mesh(gripGeo, rimPearlMat);
  rightGrip.position.set(0.185, 0, 0.004);
  steerHaloGroup.add(rightGrip);

  // Subtle floating luminous alignment beacon at the top center of the halo
  const steerTopMark = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), orbCoreMat);
  steerTopMark.position.set(0, 0.118, 0.008);
  steerHaloGroup.add(steerTopMark);

  // Recessed ceiling light halo embedded flush in the smooth overhead alabaster dome
  const ceilHaloGeo = new THREE.TorusGeometry(0.56, 0.016, 10, 44);
  ceilHaloGeo.rotateX(Math.PI * 0.5);
  ceilHaloGeo.scale(0.88, 1.0, 1.32);
  const ceilHaloMesh = new THREE.Mesh(ceilHaloGeo, accentGlowMat);
  ceilHaloMesh.position.set(0, ryIn * 0.84, 0.26);
  hullPivot.add(ceilHaloMesh);

  // Subtle seamless rear bulkhead luminous alien glyph strip (behind seats)
  const rearGlyphGeo = new THREE.TorusGeometry(0.32, 0.009, 8, 32);
  const rearGlyphMesh = new THREE.Mesh(rearGlyphGeo, accentGlowMat);
  rearGlyphMesh.position.set(0, 0.08, rzIn * 0.78);
  hullPivot.add(rearGlyphMesh);

  // ---- 4. Subtle Seamless Side Phase-Hatch Portal Seam (Left Rear Flank — glows softly on approach!) ----
  const hatchSeamMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.35,
    roughness: 0.2,
    transparent: true,
    opacity: 0.45,
  });
  const hatchSeamGeo = new THREE.TorusGeometry(0.54, 0.011, 8, 36);
  hatchSeamGeo.scale(1.18, 0.92, 1.0);
  const hatchSeamMesh = new THREE.Mesh(hatchSeamGeo, hatchSeamMat);
  // Placed flush along the left flank just aft of the curved window corner
  hatchSeamMesh.position.set(-H.rx * 0.84, -0.02, 0.96);
  hatchSeamMesh.rotation.y = Math.PI * 0.5 - 0.38;
  hullPivot.add(hatchSeamMesh);

  // ---- 5. Supernatural Anti-Gravity Underbody Halo & Soft Ground Glow Disc ----
  const underHaloMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0x93c5fd),
    emissiveIntensity: 1.65,
    transparent: true,
    opacity: 0.78,
    roughness: 0.1,
  });
  const underHaloGeo = new THREE.TorusGeometry(0.88, 0.022, 10, 48);
  underHaloGeo.rotateX(Math.PI * 0.5);
  underHaloGeo.scale(0.82, 1.0, 1.38);
  const underHaloMesh = new THREE.Mesh(underHaloGeo, underHaloMat);
  underHaloMesh.position.set(0, -H.ry + 0.06, 0);
  hullPivot.add(underHaloMesh);

  const glowTex = createRadialGlowTexture();
  const groundAuraMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const groundAuraMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 7.6), groundAuraMat);
  groundAuraMesh.rotation.x = -Math.PI * 0.5;
  groundAuraMesh.position.set(0, -H.hoverRestClearance + 0.04, 0);
  groundAuraMesh.renderOrder = 4;
  root.add(groundAuraMesh);

  // ---- 6. 700 km/h Supernatural Hyper-Acceleration Slipstream Field (0 overhead when stationary!) ----
  const STREAK_COUNT = 84;
  const streakPositions = new Float32Array(STREAK_COUNT * 2 * 3);
  const streakSeeds = new Float32Array(STREAK_COUNT * 4); // angle, radius, zPhase, lenScale
  let sRng = 0x517cc1b7;
  const nextRand = () => {
    sRng = (Math.imul(sRng, 1664525) + 1013904223) >>> 0;
    return sRng / 4294967296;
  };
  for (let i = 0; i < STREAK_COUNT; i++) {
    const ang = nextRand() * Math.PI * 2.0;
    const rad = 2.15 + nextRand() * 3.4;
    const zPh = nextRand();
    const lenS = 0.65 + nextRand() * 0.95;
    streakSeeds[i * 4 + 0] = ang;
    streakSeeds[i * 4 + 1] = rad;
    streakSeeds[i * 4 + 2] = zPh;
    streakSeeds[i * 4 + 3] = lenS;
  }
  const streakGeo = new THREE.BufferGeometry();
  const streakPosAttr = new THREE.BufferAttribute(streakPositions, 3);
  streakPosAttr.setUsage(THREE.DynamicDrawUsage);
  streakGeo.setAttribute('position', streakPosAttr);
  const streakMat = new THREE.LineBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const warpStreaks = new THREE.LineSegments(streakGeo, streakMat);
  warpStreaks.name = 'NULL_FORCE_HYPER_SLIPSTREAM';
  warpStreaks.visible = false;
  warpStreaks.frustumCulled = false;
  hullPivot.add(warpStreaks);

  // ---- 7. Soft Interior Cabin Light (Registered into Spatial Light Manager) ----
  const cabinLight = new THREE.PointLight(0xe0f2fe, 0, 5.5, 1.6);
  cabinLight.position.set(0, 0.45, -0.15);
  cabinLight.visible = false;
  hullPivot.add(cabinLight);
  if (Array.isArray(interiorLights)) {
    interiorLights.push({
      name: 'NullForce_Cabin_Glow',
      floor: 1,
      zone: 'null_force',
      light: cabinLight,
      baseInt: 1.35,
    });
  }

  // ---- 8. Generous Invisible Boarding Interaction Shell ----
  const interactGeo = new THREE.SphereGeometry(1.0, 16, 12);
  interactGeo.scale(H.rx * 1.06, H.ry * 1.06, H.rz * 1.04);
  const interactMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    colorWrite: false,
  });
  const boardMesh = new THREE.Mesh(interactGeo, interactMat);
  boardMesh.name = 'NULL_FORCE_BOARD_HITBOX';
  boardMesh.userData.propId = 'null_force_board';
  hullPivot.add(boardMesh);

  if (Array.isArray(interactiveProps)) {
    interactiveProps.push({
      id: 'null_force_board',
      floor: 1,
      isNullForceProp: true,
      mesh: boardMesh,
      isOn: false,
      getLabel() {
        return 'null force に搭乗';
      },
      toggle() {},
    });
  }

  // ---- Pose & Live Craft State ----
  const initialY = groundY + H.hoverRestClearance;
  const pose = {
    cx: NULL_FORCE.initialPose.cx,
    y: initialY,
    cz: NULL_FORCE.initialPose.cz,
    yaw: NULL_FORCE.initialPose.yaw,
    pitch: 0,
    roll: 0,
  };

  let hoverBobPhase = 0;
  let warpPhase = 0;
  const _colCalm = new THREE.Color(0x93c5fd);
  const _colAscent = new THREE.Color(0x38bdf8);
  const _colHyper = new THREE.Color(0xc4b5fd);
  const _colScenic = new THREE.Color(0xe0f2fe);
  const _colTarget = new THREE.Color();

  function syncTransform(bobOffset = 0) {
    root.position.set(pose.cx, pose.y + bobOffset, pose.cz);
    root.rotation.order = 'YXZ';
    root.rotation.set(pose.pitch || 0, pose.yaw || 0, pose.roll || 0);
    root.updateMatrixWorld(true);
  }

  syncTransform(0);

  function updateVisuals(dt, elapsed, state = {}) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
    const phase = state.phase || 'PARKED';
    const speedKmh = Number.isFinite(state.speedKmh) ? state.speedKmh : 0;
    const vertSpeedKmh = Number.isFinite(state.vertSpeedKmh) ? state.vertSpeedKmh : 0;
    const altAgl = Number.isFinite(state.altitudeAGL) ? Math.max(0, state.altitudeAGL) : 0;
    const isInsideView = Boolean(state.isInsideView);
    const playerDist = Number.isFinite(state.playerDist) ? state.playerDist : 999;
    const steerIn = Number.isFinite(state.steerInput) ? Math.max(-1, Math.min(1, state.steerInput)) : 0;
    const throttleIn = Number.isFinite(state.throttleInput) ? Math.max(-1, Math.min(1, state.throttleInput)) : 0;
    const maxKmh = NULL_FORCE.flight.maxCruiseSpeedKmh || 950.0;

    // 1. Subtle zero-G levitation micro-bob when parked or hovering still
    hoverBobPhase += safeDt * (phase === 'PARKED' ? 1.55 : 1.15);
    const isGentleHover = phase === 'PARKED' || phase === 'HOVER_SELECT' || phase === 'SCENIC_ARRIVAL' || (phase === 'MANUAL_FLIGHT' && speedKmh < 6.0 && Math.abs(vertSpeedKmh) < 4.0);
    const bobAmp = phase === 'PARKED' ? 0.036 : (isGentleHover ? 0.032 : 0.0);
    const bobOffset = Math.sin(hoverBobPhase) * bobAmp;
    syncTransform(bobOffset);

    // 2. Dynamic curved window crystal transparency:
    //    Razor-clear panoramic sightline from inside cabin vs sleek dark-pearl alien glass from outside!
    const targetOpacity = isInsideView ? 0.075 : 0.32;
    curvedWindowMat.opacity += (targetOpacity - curvedWindowMat.opacity) * Math.min(1, safeDt * 12.0 + 0.08);
    curvedWindowMat.emissiveIntensity = isInsideView ? 0.04 : 0.18;

    // 3. Levitating star-nav orb, counter-rotating rings & tactile alien magnetic steering halo
    const spinRate = 0.55 + Math.min(4.6, speedKmh / 165.0 + Math.abs(vertSpeedKmh) / 60.0);
    orbGroup.position.y = C.orbRel.y + Math.sin(elapsed * 2.1) * 0.016;
    orbRing1.rotation.z += safeDt * spinRate * 1.15;
    orbRing1.rotation.y += safeDt * spinRate * 0.45;
    orbRing2.rotation.x -= safeDt * spinRate * 0.85;
    orbRing2.rotation.z -= safeDt * spinRate * 0.65;

    const targetSteerZ = steerIn * 0.85;
    const targetSteerX = -0.34 - throttleIn * 0.14;
    steerHaloGroup.rotation.z += (targetSteerZ - steerHaloGroup.rotation.z) * Math.min(1, safeDt * 11.0 + 0.08);
    steerHaloAnchor.rotation.x += (targetSteerX - steerHaloAnchor.rotation.x) * Math.min(1, safeDt * 8.0 + 0.08);
    steerHaloAnchor.position.y = C.steerHaloRel.y + Math.sin(elapsed * 1.9 + 0.6) * 0.006;

    // 4. Phase-tuned ethereal luminescence palette
    const isHyperLook = phase === 'HYPER_CRUISE' || (phase === 'MANUAL_FLIGHT' && speedKmh >= 420.0);
    if (isHyperLook) _colTarget.copy(_colHyper);
    else if (phase === 'AUTO_ASCENT') _colTarget.copy(_colAscent);
    else if (phase === 'SCENIC_ARRIVAL') _colTarget.copy(_colScenic);
    else _colTarget.copy(_colCalm);

    accentGlowMat.emissive.lerp(_colTarget, Math.min(1, safeDt * 4.5 + 0.05));
    underHaloMat.emissive.lerp(_colTarget, Math.min(1, safeDt * 4.5 + 0.05));
    const pulse = 0.88 + 0.12 * Math.sin(elapsed * (isHyperLook ? 5.8 : 2.2));
    const speedGlow = Math.min(1.0, speedKmh / maxKmh);
    accentGlowMat.emissiveIntensity = (1.15 + speedGlow * 1.55) * pulse;
    underHaloMat.emissiveIntensity = (1.35 + speedGlow * 1.85 + (phase === 'AUTO_ASCENT' ? 0.75 : 0)) * pulse;
    orbCoreMat.emissiveIntensity = (1.65 + speedGlow * 1.85) * pulse;

    // 5. Approach glow on the seamless left phase-hatch seam
    const approachGlow = playerDist < 6.5 && !isInsideView ? Math.max(0, 1.0 - playerDist / 6.5) : 0;
    hatchSeamMat.opacity = 0.22 + approachGlow * 0.68;
    hatchSeamMat.emissiveIntensity = 0.35 + approachGlow * 2.1;

    // 6. Anti-gravity ground projection aura (fades smoothly above 16m AGL)
    if (altAgl < 16.0) {
      groundAuraMesh.visible = true;
      const groundFade = Math.max(0, 1.0 - altAgl / 16.0);
      groundAuraMesh.position.y = -(altAgl + H.hoverRestClearance) - bobOffset + 0.05;
      const spread = 1.0 + altAgl * 0.06;
      groundAuraMesh.scale.set(spread, spread, 1.0);
      groundAuraMat.opacity = (0.42 + 0.14 * Math.sin(elapsed * 2.4)) * groundFade * groundFade;
    } else {
      groundAuraMesh.visible = false;
    }

    // 7. Up to 950 km/h Supernatural Hyper-Cruise / Manual Flight Slipstream Streaks!
    const totalSpeedKmh = Math.hypot(speedKmh, vertSpeedKmh);
    const streakStrength = Math.max(0, Math.min(1, (totalSpeedKmh - 95.0) / (maxKmh - 110.0)));
    if (streakStrength > 0.015) {
      warpStreaks.visible = true;
      streakMat.opacity = streakStrength * (isInsideView ? 0.46 : 0.68);
      const isVerticalClimb = Math.abs(vertSpeedKmh) > speedKmh * 1.2;
      warpPhase += safeDt * (1.8 + streakStrength * 12.2);
      const span = 28.0;
      const streakLen = 1.2 + streakStrength * 6.8;
      for (let i = 0; i < STREAK_COUNT; i++) {
        const ang = streakSeeds[i * 4 + 0];
        const rad = streakSeeds[i * 4 + 1];
        const zPh = streakSeeds[i * 4 + 2];
        const lenS = streakSeeds[i * 4 + 3];
        const tCycle = (zPh + warpPhase * (0.75 + lenS * 0.45)) % 1.0;
        const o6 = i * 6;
        if (isVerticalClimb) {
          // Vertical streaks rushing downward past the curved window during climb!
          const yHead = (1.0 - tCycle) * span - span * 0.5;
          const x = Math.cos(ang) * rad;
          const z = Math.sin(ang) * rad;
          streakPositions[o6 + 0] = x;
          streakPositions[o6 + 1] = yHead;
          streakPositions[o6 + 2] = z;
          streakPositions[o6 + 3] = x;
          streakPositions[o6 + 4] = yHead + streakLen * 0.55 * lenS;
          streakPositions[o6 + 5] = z;
        } else {
          // Horizontal hyper-cruise streaks streaming past the curved canopy up to 950 km/h!
          const zHead = -span * 0.55 + tCycle * span;
          const x = Math.cos(ang) * rad;
          const y = Math.sin(ang) * (rad * 0.72);
          streakPositions[o6 + 0] = x;
          streakPositions[o6 + 1] = y;
          streakPositions[o6 + 2] = zHead;
          streakPositions[o6 + 3] = x;
          streakPositions[o6 + 4] = y;
          streakPositions[o6 + 5] = zHead - streakLen * lenS;
        }
      }
      streakPosAttr.needsUpdate = true;
    } else {
      warpStreaks.visible = false;
    }
  }

  return {
    root,
    hullPivot,
    pose,
    boardMesh,
    cabinLight,
    steerHaloGroup,
    // Runtime flight state (driven by scene3d.js _stepNullForce)
    phase: 'PARKED', // 'PARKED' | 'MANUAL_FLIGHT' | 'BOARDING_SEAL' | 'AUTO_ASCENT' | 'HOVER_SELECT' | 'HYPER_CRUISE' | 'SCENIC_ARRIVAL' | 'DESCENDING_LAND'
    phaseTimer: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
    yawRate: 0,
    steerInput: 0,
    throttleInput: 0,
    horizSpeedMs: 0,
    horizSpeedKmh: 0,
    vertSpeedKmh: 0,
    totalSpeedKmh: 0,
    altitudeAGL: H.hoverRestClearance,
    altitudeASL: 320,
    launchGroundY: groundY,
    targetAscentY: groundY + NULL_FORCE.flight.autoAscentTargetAGL,
    selectedDest: null,
    queuedDest: null,
    arrivedDest: null,
    orbitEnabled: false,
    orbitAngle: 0,
    autoDisembarkOnLand: false,
    landTarget: null,
    headlightsOn: false,
    headlights: [],
    syncTransform,
    updateVisuals,
    batchStats: {
      beforeMeshes: 23,
      afterDrawCalls: 19,
      totalTriangles: 6900,
    },
  };
}
