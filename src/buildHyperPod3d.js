import * as THREE from 'three';
import {
  HYPER_ELEVATOR_SPEC,
  HYPER_HOME_STATION,
  HYPER_NULL_STATION,
  HYPER_POD_LINE,
  HYPER_POD,
  evalHyperLineWorldPos,
  getHyperSectorLabelJp,
} from './hyperPodData.js';
import { TERRENO_WORLD } from './terreno/terrenoConfig.js';
import { batchStaticGroups } from './mobileBatcher.js';

// Elliptical sections loft the rectangular passenger cabin into a dropped nose.
// The canopy and marker lights share the skin, following its curvature.
function createPodNose(width, height) {
  const sections = [
    // distance from bulkhead, half-width fraction, half-height, centre height, roundness
    [0.08, 0.994, height * 0.53, height * 0.51, 0.22],
    [0.28, 0.990, height * 0.52, height * 0.50, 0.28],
    [0.62, 0.958, 1.12, 1.10, 0.38],
    [1.04, 0.902, 0.97, 0.99, 0.55],
    [1.50, 0.814, 0.78, 0.86, 0.68],
    [1.92, 0.682, 0.59, 0.72, 0.76],
    [2.20, 0.554, 0.45, 0.62, 0.85],
    [2.44, 0.410, 0.32, 0.54, 0.93],
    [2.62, 0.267, 0.21, 0.48, 1.0],
    [2.73, 0.128, 0.10, 0.46, 1.0],
    [2.77, 0, 0, 0.45, 1.0],
  ];
  const segments = 40;
  const positions = [];
  const faces = [[], [], []]; // shell, glazing, light blades
  for (const [z, radius, ry, cy, exponent] of sections) {
    for (let i = 0; i < segments; i++) {
      const angle = i * 2 * Math.PI / segments;
      const x = Math.cos(angle), y = Math.sin(angle);
      positions.push(Math.sign(x) * Math.pow(Math.abs(x), exponent) * width * radius / 2,
        cy + Math.sign(y) * Math.pow(Math.abs(y), exponent) * ry, z);
    }
  }
  for (let row = 0; row < sections.length - 1; row++) {
    for (let i = 0; i < segments; i++) {
      const a = row * segments + i;
      const b = row * segments + (i + 1) % segments;
      const angle = (i + 0.5) * 2 * Math.PI / segments;
      const upper = Math.sin(angle);
      const glass = row >= 1 && row <= 4 && upper > (row === 4 ? 0.72 : 0.48);
      const lamp = row >= 4 && row <= 7 && upper > 0 && upper < 0.14;
      faces[glass ? 1 : (lamp ? 2 : 0)].push(a, b, a + segments);
      if (row < sections.length - 2) faces[glass ? 1 : (lamp ? 2 : 0)].push(b, b + segments, a + segments);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  let start = 0;
  for (let material = 0; material < faces.length; material++) {
    geometry.addGroup(start, faces[material].length, material);
    start += faces[material].length;
  }
  geometry.setIndex(faces.flat());
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Builds the complete Home <-> NULL EREA 100m High-Speed Underground Maglev Network:
 *  1. HOME Terminal Surface Pavilion (near NARROW-50) + 60m High-Speed Elevator (86 km/h) + B60F White Station
 *  2. NULL EREA 100m Terminal Surface Pavilion + Illuminated Walkway to NULL EREA + 60m High-Speed Elevator + B60F White Station
 *  3. Futuristic Pure-White Streamlined Walk-In Maglev Pod "HYPER-POD X-500" (MAX 500 km/h)
 *     - Live Multi-Screen Panoramic Route, Speed, Terrain Cross-Section & Linear-Motor Telemetry Monitors
 *     - Physical 3D Launch / Cruise-Skip / Door / Station-Call Controls
 *  4. Seamless Procedural High-Speed Linear Maglev Tunnel (Treadmill Speed Rings & Induction Coils at 500 km/h)
 */
export function buildHyperPod3D(ctx) {
  const {
    scene,
    interactiveProps,
    interiorLights,
    homeGroundY = HYPER_POD_LINE.homeGroundY,
    nullGroundY = 250.34,
    geomorph = null,
  } = ctx;

  const homeB60Y = homeGroundY - HYPER_ELEVATOR_SPEC.travelM; // -60.18 m
  const nullB60Y = nullGroundY - HYPER_ELEVATOR_SPEC.travelM; // southRectY - 60.0 m

  const root = new THREE.Group();
  root.name = 'HYPER_POD_MAGLEV_NETWORK';
  scene.add(root);

  const homeRoot = new THREE.Group();
  homeRoot.name = 'HYPER_STATION_HOME';
  root.add(homeRoot);

  const nullRoot = new THREE.Group();
  nullRoot.name = 'HYPER_STATION_NULL';
  root.add(nullRoot);

  const podRoot = new THREE.Group();
  podRoot.name = 'HYPER_POD_X500_VEHICLE';
  root.add(podRoot);

  const tunnelRoot = new THREE.Group();
  tunnelRoot.name = 'HYPER_MAGLEV_TUNNEL';
  root.add(tunnelRoot);

  // ---- Shared Futuristic Pure-White Aerospace Materials ----
  const pearlWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf7faff,
    roughness: 0.16,
    metalness: 0.22,
  });
  const satinWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xeaf0f7,
    roughness: 0.28,
    metalness: 0.14,
  });
  const warmFloorMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ef,
    roughness: 0.34,
    metalness: 0.12,
  });
  const cleanDeckMat = new THREE.MeshStandardMaterial({
    color: 0xcbd6e3,
    roughness: 0.38,
    metalness: 0.18,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xb7c4d4,
    roughness: 0.24,
    metalness: 0.72,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.34,
    metalness: 0.56,
  });
  const deepTrackMat = new THREE.MeshStandardMaterial({
    color: 0x141e2b,
    roughness: 0.45,
    metalness: 0.48,
  });
  const seatLeatherMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.42,
    metalness: 0.08,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbce6fb,
    roughness: 0.06,
    metalness: 0.18,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const tintedPodGlassMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    roughness: 0.05,
    metalness: 0.25,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 1.7,
    roughness: 0.2,
  });
  const iceGlowMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: new THREE.Color(0xbae6fd),
    emissiveIntensity: 1.45,
    roughness: 0.18,
  });
  const maglevCoilGlowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 1.9,
    roughness: 0.2,
  });
  const emeraldGlowMat = new THREE.MeshStandardMaterial({
    color: 0x6ee7b7,
    emissive: new THREE.Color(0x10b981),
    emissiveIntensity: 1.5,
    roughness: 0.22,
  });

  function addBox(parent, w, h, d, material, x, y, z, shadow = false) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function makeSignMat(lines, bg = '#081320', border = '#38bdf8', textCol = '#f8fafc', w = 512, h = 160) {
    if (typeof document === 'undefined') {
      return new THREE.MeshStandardMaterial({ color: 0x1e293b });
    }
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const c = cv.getContext('2d');
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = border;
    c.lineWidth = 5;
    c.strokeRect(7, 7, w - 14, h - 14);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const step = (h - 28) / Math.max(1, lines.length);
    lines.forEach((ln, i) => {
      c.fillStyle = ln.color || textCol;
      c.font = ln.font || '800 30px sans-serif';
      c.fillText(ln.text, w * 0.5, 14 + step * (i + 0.5));
    });
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.72,
      roughness: 0.30,
      metalness: 0.16,
    });
  }

  function makeButtonMat(label, accentHex = '#38bdf8', isLit = false) {
    if (typeof document === 'undefined') {
      return new THREE.MeshStandardMaterial({ color: isLit ? 0x38bdf8 : 0x1e293b });
    }
    const cv = document.createElement('canvas');
    cv.width = 192;
    cv.height = 192;
    const c = cv.getContext('2d');
    c.fillStyle = isLit ? '#0b2d44' : '#0f1b2a';
    c.fillRect(0, 0, 192, 192);
    c.strokeStyle = isLit ? accentHex : '#64748b';
    c.lineWidth = isLit ? 12 : 7;
    c.beginPath();
    c.arc(96, 96, 76, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = isLit ? '#ffffff' : '#e0f2fe';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const lines = String(label).split('\n');
    if (lines.length === 1) {
      const sz = label.length <= 2 ? 54 : (label.length <= 4 ? 38 : 26);
      c.font = `800 ${sz}px sans-serif`;
      c.fillText(label, 96, 98);
    } else {
      c.font = '800 30px sans-serif';
      c.fillText(lines[0], 96, 78);
      c.font = '700 22px monospace';
      c.fillStyle = accentHex;
      c.fillText(lines[1], 96, 118);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(isLit ? accentHex : '#7dd3fc'),
      emissiveIntensity: isLit ? 1.75 : 0.62,
      roughness: 0.24,
      metalness: 0.30,
    });
  }

  function addStationLight(parent, name, x, y, z, color, intensity, distance, building = 'hyper_station', floor = -60) {
    const l = new THREE.PointLight(color, 0, distance, 1.45);
    l.visible = false;
    l.position.set(x, y, z);
    l.userData.building = building;
    parent.add(l);
    interiorLights.push({ name, floor, zone: building, light: l, baseInt: intensity });
    return l;
  }

  // =========================================================================
  // 1. PRE-SAMPLE REAL TERRAIN ELEVATION PROFILE ALONG 29.92 km CORRIDOR
  //    Displayed live on the Hyper-Pod panoramic route monitor!
  // =========================================================================
  const PROFILE_SAMPLES = 64;
  const terrainProfileASL = new Float32Array(PROFILE_SAMPLES);
  const tunnelProfileASL = new Float32Array(PROFILE_SAMPLES);
  let profileMinASL = Infinity;
  let profileMaxASL = -Infinity;
  for (let i = 0; i < PROFILE_SAMPLES; i++) {
    const u = i / (PROFILE_SAMPLES - 1);
    const wp = evalHyperLineWorldPos(u, homeB60Y, nullB60Y);
    const surfY = geomorph && typeof geomorph.getTerrainHeightAt === 'function'
      ? geomorph.getTerrainHeightAt(wp.x, wp.z)
      : (homeGroundY + (nullGroundY - homeGroundY) * u);
    const sASL = TERRENO_WORLD.baseElevationASL + surfY;
    const tASL = TERRENO_WORLD.baseElevationASL + wp.y;
    terrainProfileASL[i] = sASL;
    tunnelProfileASL[i] = tASL;
    if (sASL < profileMinASL) profileMinASL = sASL;
    if (tASL < profileMinASL) profileMinASL = tASL;
    if (sASL > profileMaxASL) profileMaxASL = sASL;
    if (tASL > profileMaxASL) profileMaxASL = tASL;
  }

  // =========================================================================
  // 2. STATION & 60m HIGH-SPEED LINEAR ELEVATOR BUILDER (HOME & NULL EREA)
  // =========================================================================
  const stationBatchStats = [];

  function buildTerminalAndElevator(spec, stationRoot, gy, b60y, isHome) {
    const staticGrp = new THREE.Group();
    const dynamicGrp = new THREE.Group();
    stationRoot.add(dynamicGrp);

    const S = spec.shaft;
    const C = spec.cab;
    const D = spec.door;
    const PV = spec.pavilion;
    const PL = spec.platform;
    const cx = spec.cx;
    const cz = spec.cz;
    const elvTopY = gy + PV.height;
    const elvPitY = b60y - 1.60;
    const elvTotalH = elvTopY - elvPitY;

    // ---- A. SURFACE PURE-WHITE FUTURISTIC PAVILION ----
    const pvW = PV.maxX - PV.minX;
    const pvD = PV.maxZ - PV.minZ;
    const pvCx = (PV.minX + PV.maxX) * 0.5;
    // Floor apron panels cleanly framing the 2.8m × 2.8m shaft cutout!
    const slabH = 0.24;
    const slabY = gy - slabH * 0.5;
    addBox(staticGrp, S.minX - PV.minX, slabH, pvD, warmFloorMat, (PV.minX + S.minX) * 0.5, slabY, cz);
    addBox(staticGrp, PV.maxX - S.maxX, slabH, pvD, warmFloorMat, (S.maxX + PV.maxX) * 0.5, slabY, cz);
    addBox(staticGrp, S.width, slabH, S.minZ - PV.minZ, warmFloorMat, cx, slabY, (PV.minZ + S.minZ) * 0.5);
    addBox(staticGrp, S.width, slabH, PV.maxZ - S.maxZ, warmFloorMat, cx, slabY, (S.maxZ + PV.maxZ) * 0.5);

    // Sculpted white futuristic overhanging roof slab with glowing cyan rim halo!
    addBox(staticGrp, pvW + 0.50, 0.36, pvD + 0.50, pearlWhiteMat, pvCx, gy + PV.height, cz, true);
    addBox(staticGrp, pvW + 0.56, 0.08, pvD + 0.56, cyanGlowMat, pvCx, gy + PV.height - 0.16, cz);
    addBox(staticGrp, pvW - 0.80, 0.05, pvD - 0.80, iceGlowMat, pvCx, gy + PV.height - 0.20, cz);

    // 4 Sleek White Titanium Corner Pillars + Glazed Side Walls (East side wide open!)
    [
      [PV.minX + 0.18, PV.minZ + 0.18], [PV.maxX - 0.18, PV.minZ + 0.18],
      [PV.minX + 0.18, PV.maxZ - 0.18], [PV.maxX - 0.18, PV.maxZ - 0.18],
    ].forEach(([px, pz]) => {
      addBox(staticGrp, 0.32, PV.height, 0.32, pearlWhiteMat, px, gy + PV.height * 0.5, pz, true);
      addBox(staticGrp, 0.06, PV.height - 0.4, 0.06, cyanGlowMat, px + (px < cx ? 0.17 : -0.17), gy + PV.height * 0.5, pz);
    });
    // Back West white architectural wall & North/South panoramic glass walls
    addBox(staticGrp, 0.22, PV.height, pvD - 0.32, satinWhiteMat, PV.minX + 0.11, gy + PV.height * 0.5, cz, true);
    addBox(staticGrp, pvW - 0.44, PV.height - 0.40, 0.06, glassMat, pvCx, gy + PV.height * 0.5, PV.minZ + 0.16);
    addBox(staticGrp, pvW - 0.44, PV.height - 0.40, 0.06, glassMat, pvCx, gy + PV.height * 0.5, PV.maxZ - 0.16);
    // Low white architectural parapet curbs under side glass
    addBox(staticGrp, pvW - 0.40, 0.42, 0.18, pearlWhiteMat, pvCx, gy + 0.21, PV.minZ + 0.16);
    addBox(staticGrp, pvW - 0.40, 0.42, 0.18, pearlWhiteMat, pvCx, gy + 0.21, PV.maxZ - 0.16);

    // Glowing Futuristic Pavilion Header Sign facing East (+X toward Home / NULL EREA!)
    const signMat = makeSignMat(
      isHome
        ? [
            { text: 'HYPER-POD LINE 01  //  HOME TERMINAL', font: '900 28px sans-serif', color: '#38bdf8' },
            { text: 'B60F (-60m) EXPRESS ELV  →  NULL EREA 1000km/h', font: '700 20px monospace', color: '#f8fafc' },
          ]
        : [
            { text: 'HYPER-POD LINE 01  //  NULL EREA 100m', font: '900 28px sans-serif', color: '#38bdf8' },
            { text: 'B60F (-60m) EXPRESS ELV  ⇄  HOME BASE 1000km/h', font: '700 20px monospace', color: '#6ee7b7' },
          ],
      '#071422', '#38bdf8', '#f8fafc', 704, 144
    );
    const headerMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.05), signMat);
    headerMesh.rotation.y = Math.PI * 0.5;
    headerMesh.position.set(PV.maxX + 0.26, gy + PV.height - 0.12, cz);
    staticGrp.add(headerMesh);

    // Tall Futuristic White Beacon Spire on Roof so station is unmistakable from afar!
    addBox(staticGrp, 0.26, 3.6, 0.26, pearlWhiteMat, pvCx, gy + PV.height + 1.8, cz);
    addBox(staticGrp, 0.14, 3.2, 0.14, cyanGlowMat, pvCx + 0.14, gy + PV.height + 1.8, cz);

    // ---- Surface Walkways connecting smoothly to Home Approach / NULL EREA Apron ----
    if (isHome) {
      // Smooth clean white walkway bridging East from Pavilion (-3.6, -8.5) toward Home North Approach (+0.1, -6.5)
      addBox(staticGrp, 4.4, 0.14, 2.6, warmFloorMat, -1.6, gy - 0.08, cz);
      addBox(staticGrp, 4.4, 0.03, 0.08, cyanGlowMat, -1.6, gy + 0.01, cz - 1.18);
      addBox(staticGrp, 4.4, 0.03, 0.08, cyanGlowMat, -1.6, gy + 0.01, cz + 1.18);
      // Connecting diagonal spur south-east toward Front Porch stepping stones
      addBox(staticGrp, 2.4, 0.14, 3.2, warmFloorMat, 0.0, gy - 0.08, cz + 2.2);
    } else {
      // Illuminated 48.6m Walkway leading straight East from NULL 100m Pavilion (X=-96.6) to NULL EREA Apron (X=-48.0)!
      const walkLen = 48.8;
      const walkCx = PV.maxX + walkLen * 0.5;
      addBox(staticGrp, walkLen, 0.16, 3.4, warmFloorMat, walkCx, gy - 0.07, cz);
      addBox(staticGrp, walkLen, 0.03, 0.10, cyanGlowMat, walkCx, gy + 0.02, cz - 1.56);
      addBox(staticGrp, walkLen, 0.03, 0.10, cyanGlowMat, walkCx, gy + 0.02, cz + 1.56);
      // Sleek white LED guide bollards every 8m pointing straight to NULL EREA!
      for (let bx = PV.maxX + 4.0; bx <= -50.0; bx += 8.0) {
        [-1.78, 1.78].forEach((dz) => {
          addBox(staticGrp, 0.14, 0.92, 0.14, pearlWhiteMat, bx, gy + 0.46, cz + dz);
          addBox(staticGrp, 0.16, 0.14, 0.16, cyanGlowMat, bx, gy + 0.86, cz + dz);
        });
      }
      // Welcome direction pylon halfway along walkway
      const dirSign = makeSignMat([
        { text: 'NULL EREA SILO-40  →  100m', font: '900 32px sans-serif', color: '#38bdf8' },
        { text: 'AIRSHIP K-11 BASE & LAUNCH APRON', font: '700 20px monospace', color: '#fde68a' },
      ], '#071422', '#38bdf8', '#ffffff', 512, 128);
      const dirP = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.72), dirSign);
      dirP.rotation.y = -Math.PI * 0.5;
      dirP.position.set(PV.maxX + 2.2, gy + 1.85, cz - 2.1);
      addBox(staticGrp, 0.12, 2.2, 0.12, titaniumMat, PV.maxX + 2.2, gy + 1.1, cz - 2.1);
      staticGrp.add(dirP);
    }

    // ---- B. 60.0m VERTICAL HIGH-SPEED ELEVATOR SHAFT ----
    // 4 Corner Steel/White Guide Columns down full 60m shaft
    [
      [S.minX + 0.08, S.minZ + 0.08], [S.maxX - 0.08, S.minZ + 0.08],
      [S.minX + 0.08, S.maxZ - 0.08], [S.maxX - 0.08, S.maxZ - 0.08],
    ].forEach(([sx, sz]) => {
      addBox(staticGrp, 0.16, elvTotalH, 0.16, titaniumMat, sx, elvPitY + elvTotalH * 0.5, sz);
    });
    // Shaft Enclosure Walls (West, North, South full height; East closed between B60F door top and GL floor!)
    addBox(staticGrp, 0.24, elvTotalH, S.depth + 0.4, satinWhiteMat, S.minX - 0.14, elvPitY + elvTotalH * 0.5, cz);
    addBox(staticGrp, S.width + 0.4, elvTotalH, 0.24, satinWhiteMat, cx, elvPitY + elvTotalH * 0.5, S.minZ - 0.14);
    addBox(staticGrp, S.width + 0.4, elvTotalH, 0.24, satinWhiteMat, cx, elvPitY + elvTotalH * 0.5, S.maxZ + 0.14);
    // Pit floor at B60F - 1.6m
    addBox(staticGrp, S.width + 0.6, 0.40, S.depth + 0.6, darkTrimMat, cx, elvPitY, cz);
    // East shaft wall between B60F doorway top (b60y + 2.40) and GL (gy - 0.10) -> height 57.5m
    const midWallH = (gy - 0.10) - (b60y + D.height + 0.06);
    addBox(staticGrp, 0.22, midWallH, S.depth + 0.2, satinWhiteMat, S.maxX + 0.11, (b60y + D.height + 0.06) + midWallH * 0.5, cz);
    // Door jamb piers & transoms at BOTH GL and B60F on East shaft wall
    const jambW = (S.depth - D.width) * 0.5;
    [gy, b60y].forEach((stopY) => {
      const levelH = stopY === gy ? PV.height : PL.height;
      addBox(staticGrp, 0.22, levelH, jambW, pearlWhiteMat, S.maxX + 0.11, stopY + levelH * 0.5, S.minZ + jambW * 0.5);
      addBox(staticGrp, 0.22, levelH, jambW, pearlWhiteMat, S.maxX + 0.11, stopY + levelH * 0.5, S.maxZ - jambW * 0.5);
      addBox(staticGrp, 0.22, levelH - D.height, D.width, pearlWhiteMat, S.maxX + 0.11, stopY + D.height + (levelH - D.height) * 0.5, cz);
    });

    // Vertical Racing Cyan Linear-Motor Light Rails running ALL 60m down the shaft!
    addBox(staticGrp, 0.07, 60.0, 0.07, cyanGlowMat, S.minX + 0.12, b60y + 30.0, S.minZ + 0.14);
    addBox(staticGrp, 0.07, 60.0, 0.07, cyanGlowMat, S.minX + 0.12, b60y + 30.0, S.maxZ - 0.14);
    addBox(staticGrp, 0.07, 60.0, 0.07, cyanGlowMat, S.maxX - 0.12, b60y + 30.0, S.minZ + 0.14);
    addBox(staticGrp, 0.07, 60.0, 0.07, cyanGlowMat, S.maxX - 0.12, b60y + 30.0, S.maxZ - 0.14);

    // High-Speed Glowing Depth Rings every 4m down the 60m shaft (incredible visual speed rush at 86 km/h!)
    for (let d = 4; d <= 56; d += 4) {
      const ry = gy - d;
      const ringMat = (d % 20 === 0) ? emeraldGlowMat : cyanGlowMat;
      addBox(staticGrp, S.width - 0.12, 0.08, 0.08, ringMat, cx, ry, S.minZ + 0.08);
      addBox(staticGrp, S.width - 0.12, 0.08, 0.08, ringMat, cx, ry, S.maxZ - 0.08);
      addBox(staticGrp, 0.08, 0.08, S.depth - 0.12, ringMat, S.minX + 0.08, ry, cz);
      addBox(staticGrp, 0.08, 0.08, S.depth - 0.12, ringMat, S.maxX - 0.08, ry, cz);
    }

    // ---- C. B60F (-60.0m) PURE-WHITE FUTURISTIC UNDERGROUND MAGLEV STATION ----
    const plW = PL.maxX - PL.minX; // 6.20 m
    const plD = PL.maxZ - PL.minZ; // 19.00 m
    const plCx = (PL.minX + PL.maxX) * 0.5;
    const trackBayW = 4.60; // Track bay East of platform (PL.maxX .. PL.maxX + 4.60)
    const hallMinX = PL.minX;
    const hallMaxX = PL.maxX + trackBayW;
    const hallW = hallMaxX - hallMinX; // 10.80 m total station cavern span
    const hallCx = (hallMinX + hallMaxX) * 0.5;
    const hallH = PL.height; // 4.80 m

    // Concourse Floor (flush at b60y) & Lower Track Bed (-0.52m below platform)
    addBox(staticGrp, plW, 0.42, plD, warmFloorMat, plCx, b60y - 0.21, cz);
    addBox(staticGrp, trackBayW, 0.42, plD + 6.0, deepTrackMat, PL.maxX + trackBayW * 0.5, b60y - 0.65, cz);
    // Glowing White & Cyan Maglev Guideway Rails inside Station Bay!
    addBox(staticGrp, 1.50, 0.26, plD + 6.0, pearlWhiteMat, spec.trackCenterX, b60y - 0.34, cz);
    addBox(staticGrp, 0.16, 0.08, plD + 6.0, maglevCoilGlowMat, spec.trackCenterX - 0.52, b60y - 0.19, cz);
    addBox(staticGrp, 0.16, 0.08, plD + 6.0, maglevCoilGlowMat, spec.trackCenterX + 0.52, b60y - 0.19, cz);
    addBox(staticGrp, 0.28, 0.05, plD + 6.0, cyanGlowMat, spec.trackCenterX, b60y - 0.19, cz);

    // Concourse Floor Illuminated Guidance Strips (Leading straight from Elevator Door to Pod Boarding Gate!)
    addBox(staticGrp, plW - 0.4, 0.025, 0.14, cyanGlowMat, plCx, b60y + 0.015, cz - 0.85);
    addBox(staticGrp, plW - 0.4, 0.025, 0.14, cyanGlowMat, plCx, b60y + 0.015, cz + 0.85);
    addBox(staticGrp, 0.16, 0.025, plD - 1.2, cyanGlowMat, PL.maxX - 0.22, b60y + 0.015, cz);

    // Pure-White Ceiling Slab & Sculpted Futuristic Rib Arches every 3.2m
    addBox(staticGrp, hallW + 0.8, 0.55, plD + 1.0, pearlWhiteMat, hallCx, b60y + hallH + 0.27, cz);
    for (let rz = PL.minZ + 1.4; rz <= PL.maxZ - 1.4; rz += 3.2) {
      addBox(staticGrp, hallW - 0.2, 0.34, 0.36, pearlWhiteMat, hallCx, b60y + hallH - 0.18, rz);
      addBox(staticGrp, plW - 1.2, 0.07, 0.18, iceGlowMat, plCx, b60y + hallH - 0.38, rz);
      addBox(staticGrp, 0.34, hallH, 0.34, pearlWhiteMat, hallMaxX - 0.18, b60y + hallH * 0.5, rz);
    }
    // Continuous Longitudinal Ceiling LED Light Bands
    addBox(staticGrp, 0.28, 0.06, plD - 1.0, iceGlowMat, plCx - 1.6, b60y + hallH - 0.04, cz);
    addBox(staticGrp, 0.28, 0.06, plD - 1.0, iceGlowMat, plCx + 1.6, b60y + hallH - 0.04, cz);
    addBox(staticGrp, 0.24, 0.06, plD - 1.0, cyanGlowMat, spec.trackCenterX, b60y + hallH - 0.04, cz);

    // Station Perimeter Walls (West split around Elevator shaft, East full white wall, North/South with Maglev Tunnel Portal!)
    // West Wall North & South of Elevator Shaft
    const westNorthLen = S.minZ - PL.minZ;
    const westSouthLen = PL.maxZ - S.maxZ;
    addBox(staticGrp, 0.40, hallH, westNorthLen, satinWhiteMat, PL.minX - 0.20, b60y + hallH * 0.5, PL.minZ + westNorthLen * 0.5);
    addBox(staticGrp, 0.40, hallH, westSouthLen, satinWhiteMat, PL.minX - 0.20, b60y + hallH * 0.5, S.maxZ + westSouthLen * 0.5);
    // East Cavern Wall (behind the pod track)
    addBox(staticGrp, 0.45, hallH + 0.8, plD + 1.0, satinWhiteMat, hallMaxX + 0.22, b60y + hallH * 0.5 - 0.2, cz);
    addBox(staticGrp, 0.08, 0.14, plD - 1.0, cyanGlowMat, hallMaxX - 0.04, b60y + 1.65, cz);

    // North & South End Walls — leave clean circular-framed Maglev Tunnel Portal on the Departure side!
    // HOME station departs South (+Z = PL.maxZ), closed North (-Z = PL.minZ)
    // NULL station departs North (-Z = PL.minZ), closed South (+Z = PL.maxZ)
    const closedEndZ = isHome ? PL.minZ : PL.maxZ;
    const portalEndZ = isHome ? PL.maxZ : PL.minZ;
    addBox(staticGrp, hallW + 0.8, hallH + 0.8, 0.48, satinWhiteMat, hallCx, b60y + hallH * 0.5 - 0.2, closedEndZ + (isHome ? -0.24 : 0.24));
    // Tunnel Portal Wall: Solid across concourse width (PL.minX .. PL.maxX) + header above track tunnel opening!
    addBox(staticGrp, plW + 0.4, hallH + 0.4, 0.48, pearlWhiteMat, plCx, b60y + hallH * 0.5, portalEndZ + (isHome ? 0.24 : -0.24));
    addBox(staticGrp, trackBayW + 0.6, 1.35, 0.48, pearlWhiteMat, PL.maxX + trackBayW * 0.5, b60y + hallH - 0.65, portalEndZ + (isHome ? 0.24 : -0.24));
    // Glowing Cyan Tunnel Portal Arch Frame around the track exit!
    addBox(staticGrp, 0.22, 3.65, 0.56, cyanGlowMat, PL.maxX + 0.16, b60y + 1.65, portalEndZ);
    addBox(staticGrp, 0.22, 3.65, 0.56, cyanGlowMat, hallMaxX - 0.16, b60y + 1.65, portalEndZ);
    addBox(staticGrp, trackBayW, 0.22, 0.56, cyanGlowMat, PL.maxX + trackBayW * 0.5, b60y + 3.45, portalEndZ);

    // Glass Platform Screen Barrier Wall along X = PL.maxX (leaving clean 2.70m boarding aperture at cz ± 1.35!)
    const screenNorthLen = PL.screenDoorMinZ - PL.minZ;
    const screenSouthLen = PL.maxZ - PL.screenDoorMaxZ;
    addBox(staticGrp, 0.10, 2.65, screenNorthLen, glassMat, PL.screenDoorX, b60y + 1.325, PL.minZ + screenNorthLen * 0.5);
    addBox(staticGrp, 0.10, 2.65, screenSouthLen, glassMat, PL.screenDoorX, b60y + 1.325, PL.screenDoorMaxZ + screenSouthLen * 0.5);
    addBox(staticGrp, 0.16, 0.36, plD, pearlWhiteMat, PL.screenDoorX, b60y + 2.82, cz);
    addBox(staticGrp, 0.18, 0.08, plD, cyanGlowMat, PL.screenDoorX, b60y + 2.64, cz);

    // Animated Synchronized Platform Screen Doors (slide open automatically when pod is docked at this station!)
    const psdHalfW = (PL.screenDoorMaxZ - PL.screenDoorMinZ) * 0.5; // 1.35 m
    const psdLeft = addBox(dynamicGrp, 0.08, 2.48, psdHalfW - 0.02, glassMat, PL.screenDoorX, b60y + 1.24, cz - psdHalfW * 0.5);
    const psdRight = addBox(dynamicGrp, 0.08, 2.48, psdHalfW - 0.02, glassMat, PL.screenDoorX, b60y + 1.24, cz + psdHalfW * 0.5);
    const psdFrameL = addBox(dynamicGrp, 0.11, 2.48, 0.10, pearlWhiteMat, PL.screenDoorX, b60y + 1.24, cz - 0.06);
    const psdFrameR = addBox(dynamicGrp, 0.11, 2.48, 0.10, pearlWhiteMat, PL.screenDoorX, b60y + 1.24, cz + 0.06);

    // Large Futuristic Illuminated Station Information Board on Platform Wall
    const boardMat = makeSignMat(
      isHome
        ? [
            { text: 'ST-01  HOME UNDERGROUND TERMINAL  (B60F -60.0m)', font: '900 28px sans-serif', color: '#38bdf8' },
            { text: 'HYPER-POD X-1000  ━━━  DIRECT NON-STOP  ━━━  NULL EREA 100m', font: '700 21px monospace', color: '#ffffff' },
            { text: 'DISTANCE: 29.92 km  |  MAX SPEED: 1000 km/h  |  MAGLEV TUBE', font: '700 18px monospace', color: '#6ee7b7' },
          ]
        : [
            { text: 'ST-02  NULL EREA 100m TERMINAL  (B60F -60.0m)', font: '900 28px sans-serif', color: '#38bdf8' },
            { text: 'EXIT VIA 60m EXPRESS ELEVATOR  →  NULL EREA SILO-40 (100m EAST)', font: '700 20px monospace', color: '#fde68a' },
            { text: 'RETURN POD: 1000 km/h DIRECT TO HOME BASE B60F', font: '700 18px monospace', color: '#6ee7b7' },
          ],
      '#071220', '#38bdf8', '#f8fafc', 768, 192
    );
    const boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.4), boardMat);
    boardPlane.rotation.y = Math.PI * 0.5;
    boardPlane.position.set(PL.minX + 0.04, b60y + 2.85, cz - 4.8);
    staticGrp.add(boardPlane);

    // Platform Pod-Call Kiosk Button (Summons pod at 1000 km/h if it is currently parked at the opposite terminal!)
    const callPodOffMat = makeButtonMat('ポッド\n呼出', '#38bdf8', false);
    const callPodLitMat = makeButtonMat('回送中\n1000km/h', '#10b981', true);
    addBox(staticGrp, 0.34, 1.25, 0.42, pearlWhiteMat, PL.screenDoorX - 0.24, b60y + 0.625, PL.screenDoorMaxZ + 0.85);
    const callPodBtn = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.26), callPodOffMat);
    callPodBtn.position.set(PL.screenDoorX - 0.42, b60y + 1.08, PL.screenDoorMaxZ + 0.85);
    const callPodId = isHome ? 'hyper_pod_call_home' : 'hyper_pod_call_null';
    callPodBtn.userData.propId = callPodId;
    dynamicGrp.add(callPodBtn);
    interactiveProps.push({
      id: callPodId,
      floor: -60,
      isHyperPodCall: true,
      targetStation: isHome ? 'home' : 'null',
      mesh: callPodBtn,
      getLabel() {
        return isHome ? '超高速ポッド呼出 (自宅駅)' : '超高速ポッド呼出 (NULL駅)';
      },
    });

    // ---- D. 60m HIGH-SPEED ELEVATOR CAB, DOORS, OLED & BUTTONS ----
    const leafW = D.width * 0.5 - 0.01;
    const landingDoors = {};
    spec.stops.forEach((st) => {
      const sy = gy + st.relY;
      const left = addBox(dynamicGrp, 0.06, D.height, leafW, pearlWhiteMat, D.x + 0.04, sy + D.height * 0.5, cz - leafW * 0.5);
      const right = addBox(dynamicGrp, 0.06, D.height, leafW, pearlWhiteMat, D.x + 0.04, sy + D.height * 0.5, cz + leafW * 0.5);
      landingDoors[st.floor] = { left, right };
    });

    const cabGroup = new THREE.Group();
    cabGroup.position.set(0, gy, 0);
    dynamicGrp.add(cabGroup);

    const cabW = C.width;
    const cabD = C.depth;
    const cabH = C.height;
    addBox(cabGroup, cabW, 0.12, cabD, pearlWhiteMat, cx, -0.06, cz);
    addBox(cabGroup, cabW - 0.20, 0.02, cabD - 0.20, cleanDeckMat, cx, 0.01, cz);
    addBox(cabGroup, cabW + 0.08, 0.14, cabD + 0.08, pearlWhiteMat, cx, cabH + 0.07, cz);
    addBox(cabGroup, cabW - 0.34, 0.04, cabD - 0.34, iceGlowMat, cx, cabH - 0.02, cz);
    // Panoramic Armored Glass Walls (North, South, West) to witness the 86 km/h 60m light-ring plunge!
    addBox(cabGroup, cabW - 0.14, cabH - 0.18, 0.04, glassMat, cx, cabH * 0.5, C.minZ + 0.02);
    addBox(cabGroup, cabW - 0.14, cabH - 0.18, 0.04, glassMat, cx, cabH * 0.5, C.maxZ - 0.02);
    addBox(cabGroup, 0.04, cabH - 0.18, cabD - 0.14, glassMat, C.minX + 0.02, cabH * 0.5, cz);
    // Corner Mullions & Glowing Cyan Handrail
    [
      [C.minX + 0.04, C.minZ + 0.04], [C.maxX - 0.04, C.minZ + 0.04],
      [C.minX + 0.04, C.maxZ - 0.04], [C.maxX - 0.04, C.maxZ - 0.04],
    ].forEach(([mx, mz]) => {
      addBox(cabGroup, 0.07, cabH, 0.07, titaniumMat, mx, cabH * 0.5, mz);
    });
    addBox(cabGroup, 0.05, 0.05, cabD - 0.34, cyanGlowMat, C.minX + 0.11, 0.96, cz);

    // Cab East Sliding Doors
    const cabDoorLeft = addBox(cabGroup, 0.05, D.height, leafW, pearlWhiteMat, C.maxX - 0.03, D.height * 0.5, cz - leafW * 0.5);
    const cabDoorRight = addBox(cabGroup, 0.05, D.height, leafW, pearlWhiteMat, C.maxX - 0.03, D.height * 0.5, cz + leafW * 0.5);

    // Cab Live High-Res OLED Depth & Speed Display (West Wall)
    const oledCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (oledCanvas) { oledCanvas.width = 448; oledCanvas.height = 144; }
    const oledTex = oledCanvas ? new THREE.CanvasTexture(oledCanvas) : null;
    if (oledTex) oledTex.colorSpace = THREE.SRGBColorSpace;
    const oledMat = oledTex
      ? new THREE.MeshStandardMaterial({ map: oledTex, emissiveMap: oledTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 1.05, roughness: 0.18 })
      : new THREE.MeshStandardMaterial({ color: 0x0ea5e9 });
    const oledMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.38), oledMat);
    oledMesh.rotation.y = Math.PI * 0.5;
    oledMesh.position.set(C.minX + 0.08, 2.02, cz);
    cabGroup.add(oledMesh);

    let lastOledSig = '';
    function drawOled(relY, speedMs, targetFloor) {
      if (!oledCanvas || !oledTex) return;
      const depthStr = `${relY >= -0.05 ? ' 0.0' : relY.toFixed(1)}m`;
      const kmhStr = `${Math.round(Math.abs(speedMs) * 3.6)} km/h`;
      const arrow = speedMs > 0.2 ? '▲' : (speedMs < -0.2 ? '▼' : '●');
      const sig = `${depthStr}|${kmhStr}|${arrow}|${targetFloor}`;
      if (sig === lastOledSig) return;
      lastOledSig = sig;
      const c = oledCanvas.getContext('2d');
      c.fillStyle = '#04101d';
      c.fillRect(0, 0, 448, 144);
      c.strokeStyle = '#38bdf8';
      c.lineWidth = 4;
      c.strokeRect(4, 4, 440, 136);
      c.fillStyle = '#38bdf8';
      c.font = '900 48px monospace';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.fillText(`${arrow} ${depthStr}`, 22, 54);
      c.fillStyle = '#fde68a';
      c.font = '800 32px monospace';
      c.textAlign = 'right';
      c.fillText(kmhStr, 426, 54);
      c.fillStyle = '#e0f2fe';
      c.font = '700 21px sans-serif';
      c.textAlign = 'center';
      const destTxt = targetFloor === -60
        ? (isHome ? 'HYPER EXPRESS-60 → 地下60m リニアポッド駅' : 'HYPER EXPRESS-60 → NULL B60F ポッド駅')
        : (isHome ? 'HYPER EXPRESS-60 → 地上 0m (自宅近く)' : 'HYPER EXPRESS-60 → 地上 0m (NULL EREA 100m)');
      c.fillText(destTxt, 224, 110);
      oledTex.needsUpdate = true;
    }

    // Physical 3D COP Buttons inside Cab (South Panel)
    const elvPrefix = isHome ? 'hyper_home_elv' : 'hyper_null_elv';
    const elvKey = isHome ? 'home' : 'null';
    addBox(cabGroup, 0.84, 0.96, 0.06, darkTrimMat, cx, 1.32, C.maxZ - 0.05);
    const copDefs = [
      { id: `${elvPrefix}_btn_gl`,  floor: 1,   label: '地上\n0m',    accent: '#34d399', x: cx - 0.20, y: 1.54 },
      { id: `${elvPrefix}_btn_b60`, floor: -60, label: '地下\n-60m',  accent: '#38bdf8', x: cx + 0.20, y: 1.54 },
      { id: `${elvPrefix}_btn_open`,  action: 'open',  label: '開',   accent: '#f59e0b', x: cx - 0.20, y: 1.12 },
      { id: `${elvPrefix}_btn_close`, action: 'close', label: '閉',   accent: '#f59e0b', x: cx + 0.20, y: 1.12 },
    ];
    const copMats = new Map();
    copDefs.forEach((b) => {
      const offMat = makeButtonMat(b.label, b.accent, false);
      const litMat = makeButtonMat(b.label, b.accent, true);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.06), offMat);
      m.position.set(b.x, b.y, C.maxZ - 0.09);
      m.userData.propId = b.id;
      cabGroup.add(m);
      copMats.set(b.id, { mesh: m, offMat, litMat, floor: b.floor });
      interactiveProps.push({
        id: b.id,
        floor: 1,
        isHyperElevatorBtn: true,
        hyperElvKey: elvKey,
        targetFloor: b.floor,
        elvAction: b.action || null,
        mesh: m,
        getLabel() {
          if (b.floor === -60) return '高速ELV → 地下60m ポッド駅';
          if (b.floor === 1) return isHome ? '高速ELV → 地上 (自宅近く)' : '高速ELV → 地上 (NULL EREA付近)';
          return b.label;
        },
      });
    });

    // Physical 3D Hall Call Buttons at BOTH GL (0m) and B60F (-60m)
    const hallBtns = {};
    spec.stops.forEach((st) => {
      const sy = gy + st.relY;
      const offMat = makeButtonMat('ELV\n呼出', '#38bdf8', false);
      const litMat = makeButtonMat('ELV\n接近', '#10b981', true);
      const faceX = S.maxX + 0.25;
      addBox(staticGrp, 0.04, 0.38, 0.36, darkTrimMat, faceX - 0.03, sy + 1.32, D.maxZ + 0.34);
      const cm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.26), offMat);
      cm.position.set(faceX, sy + 1.32, D.maxZ + 0.34);
      cm.userData.propId = `${elvPrefix}_call_${st.floor}`;
      dynamicGrp.add(cm);
      hallBtns[st.floor] = { mesh: cm, offMat, litMat };
      interactiveProps.push({
        id: `${elvPrefix}_call_${st.floor}`,
        floor: st.floor,
        isHyperElevatorCall: true,
        hyperElvKey: elvKey,
        callFloor: st.floor,
        mesh: cm,
        getLabel() {
          return st.floor === -60 ? '高速ELV呼出 (地下60m)' : '高速ELV呼出 (地上0m)';
        },
      });
    });

    // Dynamic Hoist Cables
    const cables = [];
    [-0.28, 0.0, 0.28].forEach((dz) => {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.0, 6), titaniumMat);
      rope.position.set(cx, gy - 15, cz + dz);
      dynamicGrp.add(rope);
      cables.push(rope);
    });

    // Station & Elevator Lights (Curated minimal budget for 60-120fps!)
    const cabLight = new THREE.PointLight(0xe0f7ff, 0, 8.5, 1.4);
    cabLight.visible = false;
    cabLight.position.set(cx, cabH - 0.22, cz);
    cabLight.userData.building = 'hyper_elv';
    cabGroup.add(cabLight);
    interiorLights.push({ name: `${elvPrefix}_cab_light`, floor: 1, zone: 'hyper_elv', light: cabLight, baseInt: 2.5 });

    addStationLight(stationRoot, `${elvPrefix}_pav_light`, pvCx + 1.0, gy + PV.height - 0.45, cz, 0xe0f2fe, 2.8, 16, 'hyper_elv', 1);
    addStationLight(stationRoot, `${elvPrefix}_b60_mid`, plCx, b60y + hallH - 0.45, cz, 0xf0f9ff, 4.2, 24, 'hyper_station', -60);
    addStationLight(stationRoot, `${elvPrefix}_b60_n`, plCx, b60y + hallH - 0.45, cz - 6.0, 0xe0f2fe, 3.0, 20, 'hyper_station', -60);
    addStationLight(stationRoot, `${elvPrefix}_b60_s`, plCx, b60y + hallH - 0.45, cz + 6.0, 0xe0f2fe, 3.0, 20, 'hyper_station', -60);

    // Batch Static Station Geometry
    const { batchedGroup, stats } = batchStaticGroups([staticGrp]);
    stationRoot.add(batchedGroup);
    stationBatchStats.push(stats);

    // ---- High-Speed 60m Elevator Controller (24.0 m/s = 86.4 km/h!) ----
    const controller = {
      id: elvKey,
      spec,
      cabGroup,
      groundY: gy,
      b60Y: b60y,
      cabY: gy,
      prevCabY: gy,
      velY: 0.0,
      currentStopFloor: 1,
      targetFloor: 1,
      phase: 'IDLE_OPEN', // IDLE_OPEN | IDLE_CLOSED | DOOR_CLOSING | RUNNING | DOOR_OPENING
      doorProgress: 1.0,
      doorHoldTimer: 4.0,
      queuedFloor: null,
      psdLeft,
      psdRight,
      psdFrameL,
      psdFrameR,
      psdBaseZ: cz,
      psdHalfW,
      callPodBtn,
      callPodOffMat,
      callPodLitMat,

      getStopByFloor(fl) {
        return spec.stops.find((s) => s.floor === fl) || spec.stops[0];
      },

      setPlatformScreenDoor(openProgress) {
        const s = Math.max(0, Math.min(1, openProgress)) * (psdHalfW * 0.94);
        psdLeft.position.z = cz - psdHalfW * 0.5 - s;
        psdRight.position.z = cz + psdHalfW * 0.5 + s;
        psdFrameL.position.z = cz - 0.06 - s;
        psdFrameR.position.z = cz + 0.06 + s;
      },

      _syncVisuals() {
        cabGroup.position.y = this.cabY;
        const slide = this.doorProgress * (leafW * 0.94);
        const openHere = this.phase !== 'RUNNING' ? slide : 0;
        cabDoorLeft.position.z = cz - leafW * 0.5 - openHere;
        cabDoorRight.position.z = cz + leafW * 0.5 + openHere;
        spec.stops.forEach((st) => {
          const ld = landingDoors[st.floor];
          if (!ld) return;
          const s = (st.floor === this.currentStopFloor && this.phase !== 'RUNNING') ? slide : 0;
          ld.left.position.z = cz - leafW * 0.5 - s;
          ld.right.position.z = cz + leafW * 0.5 + s;
        });
        const ropeTop = elvTopY - 0.15;
        const ropeBot = this.cabY + cabH + 0.12;
        const ropeLen = Math.max(0.25, ropeTop - ropeBot);
        cables.forEach((r) => {
          r.scale.y = ropeLen;
          r.position.y = ropeBot + ropeLen * 0.5;
        });
        const isActive = this.phase !== 'IDLE_OPEN' && this.phase !== 'IDLE_CLOSED';
        copMats.forEach((entry) => {
          const lit = entry.floor !== undefined
            && ((isActive && entry.floor === this.targetFloor) || entry.floor === this.queuedFloor);
          entry.mesh.material = lit ? entry.litMat : entry.offMat;
        });
        spec.stops.forEach((st) => {
          const hb = hallBtns[st.floor];
          if (!hb) return;
          const lit = (isActive && this.targetFloor === st.floor) || this.queuedFloor === st.floor;
          hb.mesh.material = lit ? hb.litMat : hb.offMat;
        });
        drawOled(this.cabY - gy, this.velY, this.targetFloor);
      },

      selectFloor(fl) {
        const st = this.getStopByFloor(fl);
        if (!st) return;
        if (st.floor === this.currentStopFloor && this.phase !== 'RUNNING') {
          if (this.phase === 'DOOR_CLOSING' || this.phase === 'IDLE_CLOSED') {
            this.targetFloor = st.floor;
            this.phase = 'DOOR_OPENING';
            this.doorHoldTimer = 5.0;
            this._syncVisuals();
          } else {
            this.doorHoldTimer = 5.0;
          }
          return;
        }
        if (this.phase === 'RUNNING') {
          if (st.floor !== this.targetFloor) {
            this.queuedFloor = st.floor;
            this._syncVisuals();
          }
          return;
        }
        this.targetFloor = st.floor;
        this.phase = this.doorProgress <= 0.001 ? 'RUNNING' : 'DOOR_CLOSING';
        this._syncVisuals();
      },

      callToFloor(fl) {
        this.selectFloor(fl);
      },

      openDoorsNow() {
        if (this.phase === 'RUNNING') return;
        this.phase = 'DOOR_OPENING';
        this.doorHoldTimer = 5.5;
        this._syncVisuals();
      },

      closeDoorsNow() {
        if (this.phase === 'IDLE_OPEN' || this.phase === 'DOOR_OPENING') {
          if (this.targetFloor === this.currentStopFloor && this.queuedFloor !== null && this.queuedFloor !== this.currentStopFloor) {
            this.targetFloor = this.queuedFloor;
            this.queuedFloor = null;
          }
          this.phase = 'DOOR_CLOSING';
          this._syncVisuals();
        }
      },

      snapToFloor(fl, open = true) {
        const st = this.getStopByFloor(fl);
        this.currentStopFloor = st.floor;
        this.targetFloor = st.floor;
        this.queuedFloor = null;
        this.cabY = gy + st.relY;
        this.prevCabY = this.cabY;
        this.velY = 0;
        this.doorProgress = open ? 1.0 : 0.0;
        this.phase = open ? 'IDLE_OPEN' : 'IDLE_CLOSED';
        this._syncVisuals();
      },

      update(dt) {
        const cdt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
        this.prevCabY = this.cabY;
        if (this.phase === 'DOOR_CLOSING') {
          this.doorProgress = Math.max(0, this.doorProgress - cdt * 1.9);
          if (this.doorProgress <= 0.001) {
            this.doorProgress = 0;
            this.phase = this.targetFloor !== this.currentStopFloor ? 'RUNNING' : 'IDLE_CLOSED';
          }
        } else if (this.phase === 'RUNNING') {
          const tgt = this.getStopByFloor(this.targetFloor);
          const tgtY = gy + tgt.relY;
          const diff = tgtY - this.cabY;
          const dist = Math.abs(diff);
          const dir = Math.sign(diff);
          // High-speed 24.0 m/s (86.4 km/h) linear-traction vertical express profile!
          const desiredV = Math.min(HYPER_ELEVATOR_SPEC.maxSpeed, Math.sqrt(Math.max(0, 2 * 9.5 * dist)));
          const targetVel = dir * desiredV;
          const accelStep = HYPER_ELEVATOR_SPEC.accel * cdt;
          if (Math.abs(targetVel - this.velY) <= accelStep) this.velY = targetVel;
          else this.velY += Math.sign(targetVel - this.velY) * accelStep;
          this.cabY = Math.max(b60y, Math.min(gy, this.cabY + this.velY * cdt));
          const postDiff = tgtY - this.cabY;
          const crossed = dir !== 0 && Math.sign(postDiff) !== dir;
          if (crossed || (Math.abs(postDiff) < 0.08 && Math.abs(this.velY) < 0.9)) {
            this.cabY = tgtY;
            this.velY = 0;
            this.currentStopFloor = tgt.floor;
            this.phase = 'DOOR_OPENING';
            this.doorHoldTimer = 5.5;
          }
        } else if (this.phase === 'DOOR_OPENING') {
          this.doorProgress = Math.min(1.0, this.doorProgress + cdt * 1.7);
          if (this.doorProgress >= 0.999) {
            this.doorProgress = 1.0;
            this.phase = 'IDLE_OPEN';
          }
        } else if (this.phase === 'IDLE_CLOSED' && this.queuedFloor !== null && this.queuedFloor !== this.currentStopFloor) {
          this.targetFloor = this.queuedFloor;
          this.queuedFloor = null;
          this.phase = 'RUNNING';
        } else if (this.phase === 'IDLE_OPEN' && this.queuedFloor !== null && this.queuedFloor !== this.currentStopFloor) {
          this.doorHoldTimer -= cdt;
          if (this.doorHoldTimer <= 0) {
            this.targetFloor = this.queuedFloor;
            this.queuedFloor = null;
            this.phase = 'DOOR_CLOSING';
          }
        }
        this._syncVisuals();
        return this.phase !== 'IDLE_OPEN' && this.phase !== 'IDLE_CLOSED';
      },
    };
    controller.snapToFloor(1, true);
    return controller;
  }

  const homeElevator = buildTerminalAndElevator(HYPER_HOME_STATION, homeRoot, homeGroundY, homeB60Y, true);
  const nullElevator = buildTerminalAndElevator(HYPER_NULL_STATION, nullRoot, nullGroundY, nullB60Y, false);

  // =========================================================================
  // 3. FUTURISTIC PURE-WHITE ULTRA-HIGH-SPEED MAGLEV POD "HYPER-POD X-500"
  //    Streamlined White Exterior + Walk-In Cabin + Live Multi-Screen Monitors!
  // =========================================================================
  const podStatic = new THREE.Group();
  const podDynamic = new THREE.Group();
  podRoot.add(podStatic);
  podRoot.add(podDynamic);

  const P = HYPER_POD;
  const PC = P.cabin;
  const PD = P.door;
  const floorY0 = PC.floorOffsetY; // +0.16 m
  const cabH = PC.height;          // 2.36 m
  const outerW = P.outerWidth;     // 3.10 m
  const cabLen = PC.maxZ - PC.minZ; // 7.10 m

  // ---- Pure-White Streamlined Aerodynamic Capsule Hull ----
  // Floor chassis & Superconducting Maglev Levitation Skids (underneath pod!)
  addBox(podStatic, outerW - 0.12, 0.24, cabLen + 0.6, pearlWhiteMat, 0, floorY0 - 0.12, 0);
  addBox(podStatic, PC.maxX - PC.minX, 0.02, cabLen, cleanDeckMat, 0, floorY0 + 0.01, 0);
  // Twin glowing blue-white superconducting maglev levitation rails underneath
  addBox(podStatic, 0.24, 0.14, cabLen + 2.8, darkTrimMat, -0.82, -0.06, 0);
  addBox(podStatic, 0.24, 0.14, cabLen + 2.8, darkTrimMat, +0.82, -0.06, 0);
  const levGlowL = addBox(podDynamic, 0.28, 0.06, cabLen + 2.6, maglevCoilGlowMat, -0.82, -0.13, 0);
  const levGlowR = addBox(podDynamic, 0.28, 0.06, cabLen + 2.6, maglevCoilGlowMat, +0.82, -0.13, 0);

  // Sculpted Curved Roof Shell with Panoramic Skylight & Cyan Light Blades
  addBox(podStatic, outerW - 0.36, 0.16, cabLen + 0.4, pearlWhiteMat, 0, floorY0 + cabH + 0.10, 0);
  addBox(podStatic, 0.42, 0.12, cabLen + 0.4, pearlWhiteMat, -1.16, floorY0 + cabH + 0.02, 0);
  addBox(podStatic, 0.42, 0.12, cabLen + 0.4, pearlWhiteMat, +1.16, floorY0 + cabH + 0.02, 0);
  // Overhead cabin linear lighting strips
  addBox(podStatic, 0.16, 0.04, cabLen - 0.6, iceGlowMat, -0.68, floorY0 + cabH - 0.02, 0);
  addBox(podStatic, 0.16, 0.04, cabLen - 0.6, iceGlowMat, +0.68, floorY0 + cabH - 0.02, 0);
  // Exterior sleek glowing cyan trim blades running down both flanks
  addBox(podStatic, 0.05, 0.08, cabLen + 0.20, cyanGlowMat, -outerW * 0.5 - 0.01, floorY0 + 0.48, 0);
  addBox(podStatic, 0.05, 0.08, cabLen + 0.20, cyanGlowMat, +outerW * 0.5 + 0.01, floorY0 + 0.48, 0);

  // East Wall (solid lower pure-white skirt + wide panoramic curved window band!)
  addBox(podStatic, 0.18, 0.92, cabLen + 0.2, pearlWhiteMat, outerW * 0.5 - 0.09, floorY0 + 0.46, 0);
  addBox(podStatic, 0.18, 0.42, cabLen + 0.2, pearlWhiteMat, outerW * 0.5 - 0.09, floorY0 + cabH - 0.21, 0);
  addBox(podStatic, 0.05, 1.06, cabLen - 0.2, tintedPodGlassMat, outerW * 0.5 - 0.06, floorY0 + 1.44, 0);
  // Structural white cabin ribs along East wall
  [-3.2, -1.6, 0.0, 1.6, 3.2].forEach((rz) => {
    addBox(podStatic, 0.14, cabH, 0.14, pearlWhiteMat, outerW * 0.5 - 0.12, floorY0 + cabH * 0.5, rz);
  });

  // West Wall (Station Boarding Side — split cleanly around 2.20m sliding airlock door PD.minZ..PD.maxZ!)
  const wSegLen = (cabLen * 0.5) - Math.abs(PD.minZ); // 3.55 - 1.10 = 2.45 m
  [-1, 1].forEach((side) => {
    const zMid = side * (Math.abs(PD.maxZ) + wSegLen * 0.5);
    addBox(podStatic, 0.18, 0.92, wSegLen, pearlWhiteMat, -outerW * 0.5 + 0.09, floorY0 + 0.46, zMid);
    addBox(podStatic, 0.18, 0.42, wSegLen, pearlWhiteMat, -outerW * 0.5 + 0.09, floorY0 + cabH - 0.21, zMid);
    addBox(podStatic, 0.05, 1.06, wSegLen - 0.18, tintedPodGlassMat, -outerW * 0.5 + 0.06, floorY0 + 1.44, zMid);
    addBox(podStatic, 0.16, cabH, 0.14, pearlWhiteMat, -outerW * 0.5 + 0.11, floorY0 + cabH * 0.5, side * (Math.abs(PD.maxZ) + 0.07));
  });
  // Transom above airlock door
  addBox(podStatic, 0.18, cabH - PD.height, PD.width + 0.16, pearlWhiteMat, -outerW * 0.5 + 0.09, floorY0 + PD.height + (cabH - PD.height) * 0.5, 0);

  // North & South End Bulkheads + Sculpted Aerodynamic Streamlined White Nose Cones!
  const noseGeometry = createPodNose(outerW, cabH);
  [-1, 1].forEach((endSign) => {
    const endZ = endSign * (cabLen * 0.5);
    // Interior curved bulkhead framing the cockpit monitor wall
    addBox(podStatic, outerW - 0.18, cabH, 0.20, pearlWhiteMat, 0, floorY0 + cabH * 0.5, endZ + endSign * 0.10);
    const nose = new THREE.Mesh(noseGeometry, [pearlWhiteMat, darkTrimMat, cyanGlowMat]);
    nose.rotation.y = endSign < 0 ? Math.PI : 0;
    nose.position.set(0, floorY0, endZ);
    nose.castShadow = nose.receiveShadow = true;
    podStatic.add(nose);
  });

  // Animated West-Facing Synchronized Airlock Sliding Doors + Auto-Extend Boarding Ramp Bridge!
  const podLeafW = PD.width * 0.5 - 0.01;
  const podDoorL = addBox(podDynamic, 0.09, PD.height, podLeafW, pearlWhiteMat, PD.x + 0.06, floorY0 + PD.height * 0.5, -podLeafW * 0.5);
  const podDoorR = addBox(podDynamic, 0.09, PD.height, podLeafW, pearlWhiteMat, PD.x + 0.06, floorY0 + PD.height * 0.5, +podLeafW * 0.5);
  // Glass porthole stripes on doors
  addBox(podDoorL, 0.11, 0.96, 0.42, tintedPodGlassMat, 0, 0.25, 0.15);
  addBox(podDoorR, 0.11, 0.96, 0.42, tintedPodGlassMat, 0, 0.25, -0.15);
  // Auto-extending boarding bridge plate bridging the 0.25m track gap to the station platform!
  const boardingStep = addBox(podDynamic, 0.46, 0.06, PD.width + 0.20, titaniumMat, PD.x - 0.18, floorY0 - 0.04, 0);

  // ---- Futuristic White Ergonomic Cabin Interior Seats & Ambient Foot LEDs ----
  // Floor cyan guide lines inside cabin
  addBox(podStatic, 0.06, 0.02, cabLen - 0.8, cyanGlowMat, -0.56, floorY0 + 0.018, 0);
  addBox(podStatic, 0.06, 0.02, cabLen - 0.8, cyanGlowMat, +0.56, floorY0 + 0.018, 0);
  // Sleek white pod lounge seats on East side (leaving wide 1.6m walk-in central aisle & clear monitor access!)
  [-2.15, -0.75, 0.75, 2.15].forEach((sz) => {
    addBox(podStatic, 0.62, 0.42, 0.86, seatLeatherMat, 0.94, floorY0 + 0.24, sz);
    addBox(podStatic, 0.14, 0.72, 0.84, pearlWhiteMat, 1.20, floorY0 + 0.62, sz);
    addBox(podStatic, 0.58, 0.06, 0.06, cyanGlowMat, 0.92, floorY0 + 0.06, sz);
  });
  // Two white lounge seats on West side (North & South of airlock door)
  [-2.35, 2.35].forEach((sz) => {
    addBox(podStatic, 0.58, 0.42, 1.10, seatLeatherMat, -0.96, floorY0 + 0.24, sz);
    addBox(podStatic, 0.14, 0.72, 1.08, pearlWhiteMat, -1.20, floorY0 + 0.62, sz);
  });

  // ---- LIVE HIGH-RES PANORAMIC TELEMETRY & ROUTE MONITORS INSIDE POD! ----
  // 1) Main Wide Route & Speed Panoramic Monitor (1024×512) — mounted on BOTH South (+Z) and North (-Z) ends!
  const mainMonCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (mainMonCanvas) { mainMonCanvas.width = 1024; mainMonCanvas.height = 512; }
  const mainMonTex = mainMonCanvas ? new THREE.CanvasTexture(mainMonCanvas) : null;
  if (mainMonTex) mainMonTex.colorSpace = THREE.SRGBColorSpace;
  const mainMonMat = mainMonTex
    ? new THREE.MeshStandardMaterial({ map: mainMonTex, emissiveMap: mainMonTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 1.05, roughness: 0.16, metalness: 0.12 })
    : new THREE.MeshStandardMaterial({ color: 0x0ea5e9 });

  // South End (+Z) Main Panoramic Monitor Wall (Facing player looking toward NULL EREA!)
  addBox(podStatic, 2.48, 1.32, 0.08, darkTrimMat, 0, floorY0 + 1.48, PC.maxZ - 0.06);
  const monSouth = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.18), mainMonMat);
  monSouth.rotation.y = Math.PI;
  monSouth.position.set(0, floorY0 + 1.48, PC.maxZ - 0.11);
  podDynamic.add(monSouth);

  // North End (-Z) Matching Panoramic Monitor Wall (Facing player looking toward HOME!)
  addBox(podStatic, 2.48, 1.32, 0.08, darkTrimMat, 0, floorY0 + 1.48, PC.minZ + 0.06);
  const monNorth = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.18), mainMonMat);
  monNorth.position.set(0, floorY0 + 1.48, PC.minZ + 0.11);
  podDynamic.add(monNorth);

  // 2) Side Telemetry Sub-Monitor (512×320): Linear Motor Maglev Waveforms, Levitation Gap & Coil Telemetry
  const subMonCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (subMonCanvas) { subMonCanvas.width = 512; subMonCanvas.height = 320; }
  const subMonTex = subMonCanvas ? new THREE.CanvasTexture(subMonCanvas) : null;
  if (subMonTex) subMonTex.colorSpace = THREE.SRGBColorSpace;
  const subMonMat = subMonTex
    ? new THREE.MeshStandardMaterial({ map: subMonTex, emissiveMap: subMonTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 1.0, roughness: 0.18 })
    : new THREE.MeshStandardMaterial({ color: 0x0284c7 });

  // Angled Left & Right Overhead Side Telemetry Displays inside cabin (visible from anywhere in cabin!)
  const subMonE = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.88), subMonMat);
  subMonE.rotation.y = -Math.PI * 0.5;
  subMonE.position.set(PC.maxX - 0.04, floorY0 + 1.45, 0.0);
  podDynamic.add(subMonE);

  // ---- Physical 3D Pod Control Pedestal & Buttons (at BOTH ends so super convenient!) ----
  const launchOffMat = makeButtonMat('発進\n1000km/h', '#38bdf8', false);
  const launchGoMat = makeButtonMat('巡航\nスキップ', '#f59e0b', true);
  const doorBtnMat = makeButtonMat('ドア\n開閉', '#10b981', false);

  const podLaunchBtns = [];
  [
    { id: 'hyper_pod_launch_s', z: PC.maxZ - 0.55, rotY: Math.PI },
    { id: 'hyper_pod_launch_n', z: PC.minZ + 0.55, rotY: 0 },
  ].forEach((cfg) => {
    const dir = cfg.z > 0 ? -1 : 1;
    // Sleek futuristic angled white console pedestal below each panoramic monitor
    addBox(podStatic, 1.30, 0.78, 0.42, pearlWhiteMat, 0, floorY0 + 0.39, cfg.z + dir * -0.18);
    addBox(podStatic, 1.34, 0.05, 0.46, cyanGlowMat, 0, floorY0 + 0.78, cfg.z + dir * -0.18);

    const launchBtn = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.07), launchOffMat);
    launchBtn.position.set(-0.24, floorY0 + 0.86, cfg.z);
    launchBtn.rotation.x = dir * 0.35;
    launchBtn.userData.propId = cfg.id;
    podDynamic.add(launchBtn);
    podLaunchBtns.push(launchBtn);
    interactiveProps.push({
      id: cfg.id,
      floor: -60,
      isHyperPodLaunch: true,
      mesh: launchBtn,
      getLabel() {
        return podController.getLaunchButtonLabel();
      },
    });

    const dBtn = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.07), doorBtnMat);
    dBtn.position.set(+0.26, floorY0 + 0.85, cfg.z);
    dBtn.rotation.x = dir * 0.35;
    const dId = cfg.id.replace('launch', 'door');
    dBtn.userData.propId = dId;
    podDynamic.add(dBtn);
    interactiveProps.push({
      id: dId,
      floor: -60,
      isHyperPodDoor: true,
      mesh: dBtn,
      getLabel() {
        return podController.isMoving() ? '走行中（気密ロック）' : (podController.doorProgress > 0.5 ? 'ポッド扉を閉める' : 'ポッド扉を開ける');
      },
    });
  });

  // Pod Interior Soft White/Cyan Lighting
  const podLightC = new THREE.PointLight(0xf0f9ff, 0, 9.0, 1.3);
  podLightC.visible = false;
  podLightC.position.set(0, floorY0 + cabH - 0.18, 0);
  podLightC.userData.building = 'hyper_pod';
  podRoot.add(podLightC);
  interiorLights.push({ name: 'hyper_pod_cab_light', floor: -60, zone: 'hyper_pod', light: podLightC, baseInt: 3.0 });

  // =========================================================================
  // 4. SEAMLESS PROCEDURAL HIGH-SPEED LINEAR MAGLEV TUNNEL (320m TREADMILL!)
  //    Flows smoothly past the pod windows at up to 500 km/h (138.9 m/s) with
  //    ultra-low draw calls and zero terrain Z-clipping!
  // =========================================================================
  const TUNNEL_LEN = 320.0;
  const RING_SPACING = 20.0;
  const LED_SPACING = 6.0;
  const TUNNEL_RADIUS_X = 2.65;
  const TUNNEL_HEIGHT = 4.40;

  // Outer sleek pure-white octagonal/vaulted tunnel shell following pod
  const shellWallL = addBox(tunnelRoot, 0.24, TUNNEL_HEIGHT, TUNNEL_LEN, satinWhiteMat, -TUNNEL_RADIUS_X, 1.85, 0);
  const shellWallR = addBox(tunnelRoot, 0.24, TUNNEL_HEIGHT, TUNNEL_LEN, satinWhiteMat, +TUNNEL_RADIUS_X, 1.85, 0);
  const shellCeil = addBox(tunnelRoot, TUNNEL_RADIUS_X * 2 + 0.4, 0.26, TUNNEL_LEN, pearlWhiteMat, 0, TUNNEL_HEIGHT - 0.25, 0);
  const shellFloor = addBox(tunnelRoot, TUNNEL_RADIUS_X * 2 + 0.4, 0.26, TUNNEL_LEN, deepTrackMat, 0, -0.58, 0);
  // Continuous Maglev Guideway Spine & Dual Superconducting Induction Rails
  addBox(tunnelRoot, 1.50, 0.24, TUNNEL_LEN, pearlWhiteMat, 0, -0.34, 0);
  addBox(tunnelRoot, 0.16, 0.08, TUNNEL_LEN, maglevCoilGlowMat, -0.52, -0.19, 0);
  addBox(tunnelRoot, 0.16, 0.08, TUNNEL_LEN, maglevCoilGlowMat, +0.52, -0.19, 0);
  addBox(tunnelRoot, 0.26, 0.05, TUNNEL_LEN, cyanGlowMat, 0, -0.19, 0);
  // Continuous Horizontal Ice-White Speed Rails on both tunnel walls
  addBox(tunnelRoot, 0.06, 0.09, TUNNEL_LEN, cyanGlowMat, -TUNNEL_RADIUS_X + 0.14, 1.55, 0);
  addBox(tunnelRoot, 0.06, 0.09, TUNNEL_LEN, cyanGlowMat, +TUNNEL_RADIUS_X - 0.14, 1.55, 0);
  // Suppress unused warnings
  void shellWallL; void shellWallR; void shellCeil; void shellFloor;

  // Repeating Luminous Speed Arch Rings (20m spacing) that treadmill backwards at 500 km/h!
  const tunnelRingGroup = new THREE.Group();
  tunnelRoot.add(tunnelRingGroup);
  const ringCount = Math.ceil(TUNNEL_LEN / RING_SPACING) + 1;
  const ringHalfCount = Math.floor(ringCount / 2);
  const tunnelRings = [];
  const ringArchGeo = new THREE.BoxGeometry(TUNNEL_RADIUS_X * 2 - 0.18, 0.14, 0.28);
  const ringPostGeo = new THREE.BoxGeometry(0.16, TUNNEL_HEIGHT - 0.4, 0.28);
  for (let i = -ringHalfCount; i <= ringHalfCount; i++) {
    const rg = new THREE.Group();
    const topBar = new THREE.Mesh(ringArchGeo, cyanGlowMat);
    topBar.position.set(0, TUNNEL_HEIGHT - 0.44, 0);
    const leftPost = new THREE.Mesh(ringPostGeo, pearlWhiteMat);
    leftPost.position.set(-TUNNEL_RADIUS_X + 0.20, 1.80, 0);
    const rightPost = new THREE.Mesh(ringPostGeo, pearlWhiteMat);
    rightPost.position.set(+TUNNEL_RADIUS_X - 0.20, 1.80, 0);
    const leftStrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, TUNNEL_HEIGHT - 0.8, 0.10), iceGlowMat);
    leftStrip.position.set(-TUNNEL_RADIUS_X + 0.30, 1.80, 0);
    const rightStrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, TUNNEL_HEIGHT - 0.8, 0.10), iceGlowMat);
    rightStrip.position.set(+TUNNEL_RADIUS_X - 0.30, 1.80, 0);
    rg.add(topBar, leftPost, rightPost, leftStrip, rightStrip);
    rg.position.z = i * RING_SPACING;
    tunnelRingGroup.add(rg);
    tunnelRings.push({ group: rg, baseIndex: i });
  }

  // Rapid Side Induction-Coil LED Pulses (6m spacing — blurs into sci-fi warp light ribbons at 500 km/h!)
  const ledStripGroup = new THREE.Group();
  tunnelRoot.add(ledStripGroup);
  const ledCount = Math.ceil(TUNNEL_LEN / LED_SPACING);
  const ledHalf = Math.floor(ledCount / 2);
  const ledGeo = new THREE.BoxGeometry(0.06, 0.22, 1.65);
  for (let i = -ledHalf; i <= ledHalf; i++) {
    const lL = new THREE.Mesh(ledGeo, cyanGlowMat);
    lL.position.set(-TUNNEL_RADIUS_X + 0.18, 0.82, i * LED_SPACING);
    const lR = new THREE.Mesh(ledGeo, cyanGlowMat);
    lR.position.set(+TUNNEL_RADIUS_X - 0.18, 0.82, i * LED_SPACING);
    ledStripGroup.add(lL, lR);
  }

  // =========================================================================
  // 5. LIVE MULTI-SCREEN MONITOR RENDERER (Route, Speed, Terrain Profile, Wave)
  // =========================================================================
  let monDrawTimer = 0;

  function drawPodMonitors(st, elapsed) {
    if (!mainMonCanvas || !mainMonTex) return;
    const c = mainMonCanvas.getContext('2d');
    const W = 1024;
    const H = 512;

    // Futuristic crisp deep-slate/ice-glass UI background
    const bgGrad = c.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#040d1a');
    bgGrad.addColorStop(0.5, '#07172b');
    bgGrad.addColorStop(1, '#041020');
    c.fillStyle = bgGrad;
    c.fillRect(0, 0, W, H);

    // Subtle hairline architectural grid
    c.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    c.lineWidth = 1;
    for (let x = 64; x < W; x += 64) {
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke();
    }
    for (let y = 64; y < H; y += 64) {
      c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
    }

    // Outer Luminous Border
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 4;
    c.strokeRect(8, 8, W - 16, H - 16);

    // ---- Top Status Header Bar ----
    c.fillStyle = 'rgba(14, 165, 233, 0.16)';
    c.fillRect(12, 12, W - 24, 54);
    c.fillStyle = '#e0f2fe';
    c.font = '900 24px monospace';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('HYPER-POD X-1000  //  LINEAR MAGLEV TELEMETRY', 28, 39);

    // Live Phase Badge
    const phaseMap = {
      DOCKED_HOME:  { txt: 'STANDBY • HOME B60F',     col: '#34d399' },
      DOCKED_NULL:  { txt: 'STANDBY • NULL 100m',     col: '#34d399' },
      DOOR_CLOSING: { txt: 'AIRLOCK SEALING',         col: '#fbbf24' },
      LEVITATING:   { txt: 'MAGLEV ENGAGE',           col: '#38bdf8' },
      ACCELERATING: { txt: 'LINEAR BOOST ACCEL',      col: '#38bdf8' },
      CRUISING:     { txt: 'HYPER CRUISE 1000 km/h',  col: '#22d3ee' },
      DECELERATING: { txt: 'REGEN BRAKING',           col: '#fb923c' },
      DOOR_OPENING: { txt: 'ARRIVED • OPENING',       col: '#34d399' },
    };
    const pBadge = phaseMap[st.phase] || { txt: st.phase, col: '#38bdf8' };
    c.fillStyle = pBadge.col;
    c.font = '900 21px monospace';
    c.textAlign = 'right';
    c.fillText(`● ${pBadge.txt}`, W - 28, 39);

    // ---- Left Panel: Giant Speedometer Arc + Digital km/h + G-Force ----
    const cxSpd = 195;
    const cySpd = 212;
    const rSpd = 114;
    const spdNorm = Math.max(0, Math.min(1, st.speedKmh / HYPER_POD.maxSpeedKmh));

    // Background arc
    c.beginPath();
    c.arc(cxSpd, cySpd, rSpd, Math.PI * 0.78, Math.PI * 2.22);
    c.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    c.lineWidth = 18;
    c.lineCap = 'round';
    c.stroke();

    // Active glowing speed arc
    if (spdNorm > 0.002) {
      const arcGrad = c.createLinearGradient(cxSpd - rSpd, cySpd, cxSpd + rSpd, cySpd);
      arcGrad.addColorStop(0, '#0ea5e9');
      arcGrad.addColorStop(0.65, '#38bdf8');
      arcGrad.addColorStop(1, '#6ee7b7');
      c.beginPath();
      c.arc(cxSpd, cySpd, rSpd, Math.PI * 0.78, Math.PI * 0.78 + (Math.PI * 1.44) * spdNorm);
      c.strokeStyle = arcGrad;
      c.lineWidth = 18;
      c.lineCap = 'round';
      c.stroke();
    }

    // Giant Digital Speed Readout (fits 000..1000 cleanly!)
    const spdRounded = Math.round(st.speedKmh);
    c.fillStyle = '#ffffff';
    c.font = spdRounded >= 1000 ? '900 62px monospace' : '900 72px monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(spdRounded).padStart(3, '0'), cxSpd, cySpd - 6);
    c.fillStyle = '#7dd3fc';
    c.font = '800 22px monospace';
    c.fillText('km/h  (MAX 1000)', cxSpd, cySpd + 44);

    // Sub-readouts below Speedometer (m/s, Acceleration G, Power MW)
    const gForce = (st.accelMs2 / 9.81);
    const powerMw = st.isMoving ? (2.0 + spdNorm * 34.0 + Math.max(0, gForce) * 28.0) : 0.2;
    c.fillStyle = '#94a3b8';
    c.font = '700 18px monospace';
    c.fillText(
      `${st.speedMs.toFixed(1)} m/s   |   ${gForce >= 0 ? '+' : ''}${gForce.toFixed(2)} G   |   ${powerMw.toFixed(1)} MW`,
      cxSpd,
      cySpd + 106
    );

    // ---- Right Upper Panel: Live Straight Route Progress & ETA ----
    const rx0 = 376;
    const rw = W - rx0 - 30;
    c.fillStyle = 'rgba(15, 23, 42, 0.72)';
    c.fillRect(rx0, 82, rw, 152);
    c.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    c.lineWidth = 2;
    c.strokeRect(rx0, 82, rw, 152);

    const goingToNull = st.direction >= 0;
    const destLabel = goingToNull ? 'NULL EREA 100m (ST-02)' : 'HOME BASE B60F (ST-01)';
    const origLabel = goingToNull ? 'HOME BASE B60F (ST-01)' : 'NULL EREA 100m (ST-02)';
    c.fillStyle = '#bae6fd';
    c.font = '800 20px sans-serif';
    c.textAlign = 'left';
    c.fillText(`進路: ${origLabel}  →  ${destLabel}`, rx0 + 18, 108);

    // Track Progress Line
    const barX0 = rx0 + 26;
    const barX1 = rx0 + rw - 26;
    const barY = 150;
    const barW = barX1 - barX0;
    const podBarX = barX0 + barW * st.progress;

    c.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    c.lineWidth = 8;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(barX0, barY); c.lineTo(barX1, barY); c.stroke();

    // Glowing traversed segment
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 8;
    c.beginPath();
    if (goingToNull) { c.moveTo(barX0, barY); c.lineTo(podBarX, barY); }
    else { c.moveTo(barX1, barY); c.lineTo(podBarX, barY); }
    c.stroke();

    // Station end nodes
    [barX0, barX1].forEach((sx, idx) => {
      c.fillStyle = idx === 0 ? '#38bdf8' : '#22d3ee';
      c.beginPath(); c.arc(sx, barY, 9, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#ffffff'; c.lineWidth = 2.5; c.stroke();
    });

    // Live Moving White Pod Icon on Route Bar!
    c.fillStyle = '#ffffff';
    c.shadowColor = '#38bdf8';
    c.shadowBlur = 12;
    c.beginPath(); c.arc(podBarX, barY, 11, 0, Math.PI * 2); c.fill();
    c.shadowBlur = 0;

    c.fillStyle = '#94a3b8';
    c.font = '700 15px monospace';
    c.textAlign = 'left';
    c.fillText('HOME B60F (-60m)', barX0, barY + 24);
    c.textAlign = 'right';
    c.fillText('NULL EREA 100m (-60m)', barX1, barY + 24);

    // Distance Remaining + ETA + Progress %
    const remKm = st.remainingDistM >= 1000
      ? `${(st.remainingDistM / 1000).toFixed(2)} km`
      : `${Math.round(st.remainingDistM)} m`;
    const etaSec = Math.max(0, Math.ceil(st.etaSec));
    const etaStr = !st.isMoving
      ? '停車中'
      : (etaSec >= 60 ? `${Math.floor(etaSec / 60)}分${String(etaSec % 60).padStart(2, '0')}秒` : `${etaSec}秒`);
    const pct = Math.round((goingToNull ? st.progress : (1 - st.progress)) * 100);
    c.fillStyle = '#ffffff';
    c.font = '800 22px monospace';
    c.textAlign = 'left';
    c.fillText(`残り ${remKm}`, rx0 + 18, 210);
    c.fillStyle = '#fde68a';
    c.textAlign = 'center';
    c.fillText(`到着予測: ${etaStr}`, rx0 + rw * 0.54, 210);
    c.fillStyle = '#6ee7b7';
    c.textAlign = 'right';
    c.fillText(`${pct}%`, rx0 + rw - 18, 210);

    // ---- Right Lower Panel: Live Real Terrain & Subterranean Cross-Section Profile! ----
    const gx = rx0;
    const gy0 = 250;
    const gw = rw;
    const gh = 186;
    c.fillStyle = 'rgba(7, 16, 28, 0.85)';
    c.fillRect(gx, gy0, gw, gh);
    c.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    c.lineWidth = 2;
    c.strokeRect(gx, gy0, gw, gh);

    c.fillStyle = '#7dd3fc';
    c.font = '700 16px monospace';
    c.textAlign = 'left';
    c.fillText('地形・地下リニア断面レーダー (29.92 km PROFILE)', gx + 14, gy0 + 20);

    const plotX = gx + 16;
    const plotY = gy0 + 36;
    const plotW = gw - 32;
    const plotH = gh - 50;
    const spanASL = Math.max(100, profileMaxASL - profileMinASL);
    const mapY = (asl) => plotY + plotH - ((asl - profileMinASL) / spanASL) * plotH;

    // Terrain mountain silhouette fill
    c.beginPath();
    c.moveTo(plotX, plotY + plotH);
    for (let i = 0; i < PROFILE_SAMPLES; i++) {
      const px = plotX + (i / (PROFILE_SAMPLES - 1)) * plotW;
      c.lineTo(px, mapY(terrainProfileASL[i]));
    }
    c.lineTo(plotX + plotW, plotY + plotH);
    c.closePath();
    const terrFill = c.createLinearGradient(0, plotY, 0, plotY + plotH);
    terrFill.addColorStop(0, 'rgba(52, 211, 153, 0.38)');
    terrFill.addColorStop(1, 'rgba(15, 23, 42, 0.45)');
    c.fillStyle = terrFill;
    c.fill();
    c.strokeStyle = '#34d399';
    c.lineWidth = 2;
    c.stroke();

    // Underground Straight Maglev Tube Line
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 3;
    c.setLineDash([8, 4]);
    c.beginPath();
    c.moveTo(plotX, mapY(tunnelProfileASL[0]));
    c.lineTo(plotX + plotW, mapY(tunnelProfileASL[PROFILE_SAMPLES - 1]));
    c.stroke();
    c.setLineDash([]);

    // Current Pod Position on Cross-Section Radar!
    const curPodASL = TERRENO_WORLD.baseElevationASL + st.y;
    const curDotX = plotX + st.progress * plotW;
    const curDotY = mapY(curPodASL);
    const pulseR = 6 + Math.sin(elapsed * 8.0) * 2.2;
    c.fillStyle = 'rgba(56, 189, 248, 0.35)';
    c.beginPath(); c.arc(curDotX, curDotY, pulseR + 5, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath(); c.arc(curDotX, curDotY, 5.5, 0, Math.PI * 2); c.fill();

    // ---- Bottom Telemetry Ticker (Current Sector + World Coordinates + Depth) ----
    c.fillStyle = 'rgba(14, 165, 233, 0.14)';
    c.fillRect(16, H - 58, W - 32, 42);
    c.fillStyle = '#f8fafc';
    c.font = '800 19px sans-serif';
    c.textAlign = 'left';
    c.fillText(`現在通過: ${getHyperSectorLabelJp(st.progress)}`, 28, H - 37);
    c.fillStyle = '#bae6fd';
    c.font = '700 17px monospace';
    c.textAlign = 'right';
    c.fillText(`X:${Math.round(st.x)}  Z:${Math.round(st.z)}  EL:${Math.round(curPodASL)}m`, W - 28, H - 37);

    mainMonTex.needsUpdate = true;

    // ---- Side Sub-Monitor: Linear Motor Frequency, Levitation Gap & Live Electromagnetic Waveform! ----
    if (!subMonCanvas || !subMonTex) return;
    const sc = subMonCanvas.getContext('2d');
    const SW = 512;
    const SH = 320;
    sc.fillStyle = '#05101e';
    sc.fillRect(0, 0, SW, SH);
    sc.strokeStyle = '#38bdf8';
    sc.lineWidth = 4;
    sc.strokeRect(6, 6, SW - 12, SH - 12);

    sc.fillStyle = '#7dd3fc';
    sc.font = '900 20px monospace';
    sc.textAlign = 'left';
    sc.textBaseline = 'middle';
    sc.fillText('SUPERCONDUCTING LINEAR DRIVE', 22, 34);

    const levGapMm = st.isMoving || st.phase === 'LEVITATING' ? (15.0 + Math.sin(elapsed * 18) * 0.15) : 0.0;
    const invHz = Math.round(st.speedKmh * 2.84 + (st.phase === 'LEVITATING' ? 60 : 0));
    const tubeAtm = st.isMoving ? '0.08 atm (LOW-DRAG)' : '1.00 atm (STATION)';
    const rows = [
      ['LEVITATION GAP', `${levGapMm.toFixed(1)} mm`, levGapMm > 1 ? '#34d399' : '#94a3b8'],
      ['LINEAR INVERTER', `${invHz} Hz`, '#38bdf8'],
      ['COIL CRYOGENICS', '4.2 K (-269℃)', '#bae6fd'],
      ['TUBE PRESSURE', tubeAtm, '#fde68a'],
    ];
    rows.forEach(([k, v, col], idx) => {
      const y = 74 + idx * 34;
      sc.fillStyle = '#94a3b8';
      sc.font = '700 16px monospace';
      sc.textAlign = 'left';
      sc.fillText(k, 24, y);
      sc.fillStyle = col;
      sc.font = '800 18px monospace';
      sc.textAlign = 'right';
      sc.fillText(v, SW - 24, y);
    });

    // Live 3-Phase Linear Synchronous Motor Waveform Oscilloscope
    const wy = 248;
    const wh = 44;
    sc.fillStyle = 'rgba(14, 165, 233, 0.08)';
    sc.fillRect(20, wy - wh, SW - 40, wh * 2);
    const freqScale = 0.015 + spdNorm * 0.065;
    const amp = st.isMoving ? (10 + spdNorm * 26) : (st.phase === 'LEVITATING' ? 12 : 3);
    const phaseSpd = 3.0 + spdNorm * 24.0;
    [
      { ph: 0, col: '#38bdf8' },
      { ph: 2.094, col: '#6ee7b7' },
      { ph: 4.188, col: '#a5f3fc' },
    ].forEach((ch) => {
      sc.strokeStyle = ch.col;
      sc.lineWidth = 2.4;
      sc.beginPath();
      for (let x = 22; x <= SW - 22; x += 4) {
        const y = wy + Math.sin(x * freqScale - elapsed * phaseSpd + ch.ph) * amp;
        if (x === 22) sc.moveTo(x, y);
        else sc.lineTo(x, y);
      }
      sc.stroke();
    });
    subMonTex.needsUpdate = true;
  }

  // =========================================================================
  // 6. HYPER-POD X-500 500 km/h KINEMATIC CONTROLLER
  // =========================================================================
  const totalLen = HYPER_POD_LINE.horizontalLengthM; // 29,918.64 m
  const initPos = evalHyperLineWorldPos(0, homeB60Y, nullB60Y);

  const podController = {
    root: podRoot,
    tunnelRoot,
    homeB60Y,
    nullB60Y,
    totalLengthM: totalLen,
    progress: 0.0,         // 0.0 = HOME B60F, 1.0 = NULL EREA 100m B60F
    distM: 0.0,            // 0 .. totalLengthM
    direction: 1,          // +1 = Home -> NULL EREA, -1 = NULL EREA -> Home
    speedMs: 0.0,          // 0 .. 138.89 m/s (0 .. 500 km/h)
    speedKmh: 0.0,
    accelMs2: 0.0,
    x: initPos.x,
    y: initPos.y,
    z: initPos.z,
    prevX: initPos.x,
    prevY: initPos.y,
    prevZ: initPos.z,
    deltaX: 0,
    deltaY: 0,
    deltaZ: 0,
    levLiftY: 0.0,
    doorProgress: 1.0,
    phase: 'DOCKED_HOME',  // DOCKED_HOME | DOCKED_NULL | DOOR_CLOSING | LEVITATING | ACCELERATING | CRUISING | DECELERATING | DOOR_OPENING
    phaseTimer: 0.0,
    pendingEvent: null,    // 'airlock_close' | 'levitate_engage' | 'boost_engage' | 'arrive_chime' | 'airlock_open'
    remainingDistM: totalLen,
    etaSec: 0,

    isMoving() {
      return this.phase === 'ACCELERATING' || this.phase === 'CRUISING' || this.phase === 'DECELERATING';
    },

    isDockedAtHome() {
      return this.phase === 'DOCKED_HOME' || (this.progress < 0.001 && !this.isMoving());
    },

    isDockedAtNull() {
      return this.phase === 'DOCKED_NULL' || (this.progress > 0.999 && !this.isMoving());
    },

    canBoard() {
      return (this.phase === 'DOCKED_HOME' || this.phase === 'DOCKED_NULL' || this.phase === 'DOOR_OPENING')
        && this.doorProgress > 0.58;
    },

    getLaunchButtonLabel() {
      if (this.phase === 'DOCKED_HOME') return '超加速発進 → NULL EREA (1000km/h)';
      if (this.phase === 'DOCKED_NULL') return '超加速帰還 → 自宅 B60F (1000km/h)';
      if (this.isMoving()) return '巡航スキップ → 到着減速へ';
      return '発進シーケンス中...';
    },

    startTrip(toNull = null) {
      if (this.isMoving()) {
        return this.skipToApproach();
      }
      if (this.phase === 'DOOR_CLOSING' || this.phase === 'LEVITATING') return false;
      const goNull = toNull !== null ? Boolean(toNull) : (this.progress < 0.5);
      if (goNull && this.progress > 0.999) return false;
      if (!goNull && this.progress < 0.001) return false;
      this.direction = goNull ? 1 : -1;
      this.phase = this.doorProgress > 0.01 ? 'DOOR_CLOSING' : 'LEVITATING';
      this.phaseTimer = 0;
      this.pendingEvent = this.phase === 'DOOR_CLOSING' ? 'airlock_close' : 'levitate_engage';
      return true;
    },

    summonToStation(stationKey) {
      const wantNull = stationKey === 'null';
      if (wantNull && this.phase === 'DOCKED_NULL') {
        this.doorProgress = 1.0;
        return false;
      }
      if (!wantNull && this.phase === 'DOCKED_HOME') {
        this.doorProgress = 1.0;
        return false;
      }
      if (this.isMoving()) {
        // Fast-forward empty recall immediately to approach!
        this.direction = wantNull ? 1 : -1;
        this.skipToApproach();
        return true;
      }
      this.direction = wantNull ? 1 : -1;
      this.phase = 'DOOR_CLOSING';
      this.phaseTimer = 0;
      this.pendingEvent = 'airlock_close';
      return true;
    },

    toggleDoor() {
      if (this.isMoving() || this.phase === 'LEVITATING') return false;
      if (this.phase === 'DOCKED_HOME' || this.phase === 'DOCKED_NULL') {
        this.doorProgress = this.doorProgress > 0.5 ? 0.0 : 1.0;
        this.pendingEvent = this.doorProgress > 0.5 ? 'airlock_open' : 'airlock_close';
        this._syncTransforms(0);
        return true;
      }
      return false;
    },

    /**
     * Skips long mid-tunnel straight cruise straight to 1,200 m before destination at full 500 km/h
     * so the player immediately enjoys the 500 -> 0 km/h futuristic regenerative braking & arrival!
     */
    skipToApproach() {
      if (!this.isMoving()) return false;
      const targetDist = this.direction > 0
        ? Math.max(this.distM, totalLen - HYPER_POD.skipApproachDistM)
        : Math.min(this.distM, HYPER_POD.skipApproachDistM);
      if (Math.abs(targetDist - this.distM) < 120.0) return false;
      this.distM = targetDist;
      this.progress = Math.max(0, Math.min(1, this.distM / totalLen));
      this.speedMs = HYPER_POD.maxSpeedMs;
      this.speedKmh = HYPER_POD.maxSpeedKmh;
      const wp = evalHyperLineWorldPos(this.progress, homeB60Y, nullB60Y);
      this.deltaX = wp.x - this.x;
      this.deltaY = wp.y - this.y;
      this.deltaZ = wp.z - this.z;
      this.x = wp.x;
      this.y = wp.y;
      this.z = wp.z;
      this.prevX = wp.x;
      this.prevY = wp.y;
      this.prevZ = wp.z;
      this._syncTransforms(0);
      return true;
    },

    snapToStation(stationKey = 'home', openDoor = true) {
      const atNull = stationKey === 'null';
      this.progress = atNull ? 1.0 : 0.0;
      this.distM = atNull ? totalLen : 0.0;
      this.direction = atNull ? -1 : 1;
      this.speedMs = 0;
      this.speedKmh = 0;
      this.accelMs2 = 0;
      this.levLiftY = 0;
      this.phase = atNull ? 'DOCKED_NULL' : 'DOCKED_HOME';
      this.doorProgress = openDoor ? 1.0 : 0.0;
      const wp = evalHyperLineWorldPos(this.progress, homeB60Y, nullB60Y);
      this.x = this.prevX = wp.x;
      this.y = this.prevY = wp.y;
      this.z = this.prevZ = wp.z;
      this.deltaX = this.deltaY = this.deltaZ = 0;
      this._syncTransforms(0);
      drawPodMonitors(this, 0);
    },

    _syncTransforms(elapsed) {
      podRoot.position.set(this.x, this.y + this.levLiftY, this.z);

      // Synchronized Airlock Doors + Auto-Extend Boarding Ramp
      const slide = this.doorProgress * (podLeafW * 0.94);
      podDoorL.position.z = -podLeafW * 0.5 - slide;
      podDoorR.position.z = +podLeafW * 0.5 + slide;
      boardingStep.scale.x = Math.max(0.05, this.doorProgress);
      boardingStep.visible = this.doorProgress > 0.05;

      // Sync Station Platform Screen Doors with Pod Door!
      const homeOpen = this.isDockedAtHome() ? this.doorProgress : 0.0;
      const nullOpen = this.isDockedAtNull() ? this.doorProgress : 0.0;
      homeElevator.setPlatformScreenDoor(homeOpen);
      nullElevator.setPlatformScreenDoor(nullOpen);

      // Update Station Call Buttons & Pod Launch Buttons
      homeElevator.callPodBtn.material = (this.isMoving() && this.direction < 0)
        ? homeElevator.callPodLitMat : homeElevator.callPodOffMat;
      nullElevator.callPodBtn.material = (this.isMoving() && this.direction > 0)
        ? nullElevator.callPodLitMat : nullElevator.callPodOffMat;
      const lMat = this.isMoving() ? launchGoMat : launchOffMat;
      for (let i = 0; i < podLaunchBtns.length; i++) podLaunchBtns[i].material = lMat;

      // Boost superconducting levitation rail glow with speed
      const spdN = this.speedMs / HYPER_POD.maxSpeedMs;
      maglevCoilGlowMat.emissiveIntensity = 1.4 + spdN * 2.4 + (this.phase === 'LEVITATING' ? 1.0 : 0);
      const levPulse = (this.isMoving() || this.phase === 'LEVITATING') ? (0.008 * Math.sin(elapsed * 22.0)) : 0;
      levGlowL.position.y = -0.13 + levPulse;
      levGlowR.position.y = -0.13 + levPulse;

      // Seamless Treadmill Maglev Tunnel follows pod (or active station portal) along exact corridor yaw & grade!
      const corridorYaw = Math.atan2(HYPER_POD_LINE.dx, HYPER_POD_LINE.dz);
      const corridorPitch = -Math.atan2(nullB60Y - homeB60Y, totalLen);
      tunnelRoot.rotation.order = 'YXZ';
      tunnelRoot.rotation.set(corridorPitch, corridorYaw, 0);

      let tz = this.z;
      let ty = this.y;
      let tx = this.x;
      const minTunnelZ = HYPER_HOME_STATION.platform.maxZ + TUNNEL_LEN * 0.5;
      const maxTunnelZ = HYPER_NULL_STATION.platform.minZ - TUNNEL_LEN * 0.5;
      const clampedToEnd = tz < minTunnelZ || tz > maxTunnelZ;
      if (tz < minTunnelZ) {
        const u = Math.max(0, Math.min(1, (minTunnelZ - HYPER_POD_LINE.startZ) / HYPER_POD_LINE.dz));
        const p = evalHyperLineWorldPos(u, homeB60Y, nullB60Y);
        tx = p.x; ty = p.y; tz = p.z;
      } else if (tz > maxTunnelZ) {
        const u = Math.max(0, Math.min(1, (maxTunnelZ - HYPER_POD_LINE.startZ) / HYPER_POD_LINE.dz));
        const p = evalHyperLineWorldPos(u, homeB60Y, nullB60Y);
        tx = p.x; ty = p.y; tz = p.z;
      }
      tunnelRoot.position.set(tx, ty, tz);

      // Treadmill modulo offset so rings & LEDs rush smoothly past pod windows at exact real-world speed (up to 138.9 m/s!)
      const ringOff = -((this.distM % RING_SPACING) + RING_SPACING) % RING_SPACING;
      const ledOff = -((this.distM % LED_SPACING) + LED_SPACING) % LED_SPACING;
      tunnelRingGroup.position.z = !clampedToEnd ? (ringOff + RING_SPACING * 0.5) : 0;
      ledStripGroup.position.z = !clampedToEnd ? (ledOff + LED_SPACING * 0.5) : 0;
    },

    update(dt, elapsed, playerInsidePod = false) {
      const cdt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      const safeElapsed = Number.isFinite(elapsed) ? elapsed : 0;
      this.prevX = this.x;
      this.prevY = this.y;
      this.prevZ = this.z;

      let active = false;
      if (this.phase === 'DOOR_CLOSING') {
        active = true;
        this.doorProgress = Math.max(0, this.doorProgress - cdt * 1.45);
        if (this.doorProgress <= 0.001) {
          this.doorProgress = 0;
          this.phase = 'LEVITATING';
          this.phaseTimer = 0;
          this.pendingEvent = 'levitate_engage';
        }
      } else if (this.phase === 'LEVITATING') {
        active = true;
        this.phaseTimer += cdt;
        const u = Math.min(1, this.phaseTimer / 0.85);
        this.levLiftY = 0.09 * (u * u * (3 - 2 * u));
        if (this.phaseTimer >= 0.85) {
          this.phase = 'ACCELERATING';
          this.phaseTimer = 0;
          this.pendingEvent = 'boost_engage';
        }
      } else if (this.isMoving()) {
        active = true;
        this.levLiftY = 0.09;
        const targetDistM = this.direction > 0 ? totalLen : 0.0;
        const remDist = Math.abs(targetDistM - this.distM);
        this.remainingDistM = remDist;

        // Compute exact regenerative braking stopping distance: d_stop = v² / (2 * decel)
        const decel = HYPER_POD.decelMs2;
        const maxV = HYPER_POD.maxSpeedMs;
        const stopDistNow = (this.speedMs * this.speedMs) / (2 * decel);
        const prevSpeed = this.speedMs;

        if (remDist <= stopDistNow + 32.0) {
          this.phase = 'DECELERATING';
          const desiredV = Math.min(maxV, Math.sqrt(Math.max(0, 2 * decel * remDist)));
          const decelStep = (decel * 1.15) * cdt;
          if (this.speedMs > desiredV) {
            this.speedMs = Math.max(desiredV, this.speedMs - decelStep);
          } else {
            this.speedMs = Math.min(desiredV, this.speedMs + HYPER_POD.accelMs2 * 0.5 * cdt);
          }
        } else if (this.speedMs < maxV - 0.15) {
          this.phase = 'ACCELERATING';
          // Smooth S-curve futuristic super-acceleration up to EXACT 1,000.0 km/h (277.78 m/s)!
          const boostFactor = 0.85 + 0.35 * Math.sin((this.speedMs / maxV) * Math.PI);
          this.speedMs = Math.min(maxV, this.speedMs + HYPER_POD.accelMs2 * boostFactor * cdt);
        } else {
          this.phase = 'CRUISING';
          this.speedMs = maxV;
        }

        this.accelMs2 = cdt > 1e-4 ? ((this.speedMs - prevSpeed) / cdt) : 0;
        const stepM = this.speedMs * cdt;
        this.distM += this.direction * stepM;

        const arrived = (this.direction > 0 && this.distM >= totalLen - 0.08)
          || (this.direction < 0 && this.distM <= 0.08);
        if (arrived) {
          this.distM = this.direction > 0 ? totalLen : 0.0;
          this.progress = this.direction > 0 ? 1.0 : 0.0;
          this.speedMs = 0;
          this.speedKmh = 0;
          this.accelMs2 = 0;
          this.remainingDistM = 0;
          this.etaSec = 0;
          this.phase = 'DOOR_OPENING';
          this.phaseTimer = 0;
          this.pendingEvent = 'arrive_chime';
        } else {
          this.progress = Math.max(0, Math.min(1, this.distM / totalLen));
          this.speedKmh = this.speedMs * 3.6;
          this.remainingDistM = Math.abs(targetDistM - this.distM);
          const avgRemainingSpeed = Math.max(18.0, this.phase === 'DECELERATING' ? (this.speedMs * 0.52) : Math.max(this.speedMs, maxV * 0.82));
          this.etaSec = this.remainingDistM / avgRemainingSpeed;
        }

        const wp = evalHyperLineWorldPos(this.progress, homeB60Y, nullB60Y);
        this.x = wp.x;
        this.y = wp.y;
        this.z = wp.z;
      } else if (this.phase === 'DOOR_OPENING') {
        active = true;
        this.levLiftY = Math.max(0, this.levLiftY - cdt * 0.25);
        this.doorProgress = Math.min(1.0, this.doorProgress + cdt * 1.45);
        if (this.doorProgress >= 0.999) {
          this.doorProgress = 1.0;
          this.levLiftY = 0;
          this.phase = this.progress > 0.5 ? 'DOCKED_NULL' : 'DOCKED_HOME';
        }
      } else {
        this.remainingDistM = totalLen;
        this.etaSec = 0;
        this.accelMs2 = 0;
      }

      this.deltaX = this.x - this.prevX;
      this.deltaY = this.y - this.prevY;
      this.deltaZ = this.z - this.prevZ;

      this._syncTransforms(safeElapsed);

      // Refresh High-Res Pod Live Monitors at ~15 Hz while active/occupied (super crisp & GPU friendly!)
      monDrawTimer += cdt;
      if ((playerInsidePod || active) && monDrawTimer >= 0.065) {
        monDrawTimer = 0;
        drawPodMonitors(this, safeElapsed);
      }

      return active;
    },
  };

  podController.snapToStation('home', true);

  // Combine batching stats cleanly
  const batchStats = stationBatchStats.reduce(
    (acc, s) => ({
      beforeMeshes: acc.beforeMeshes + (s.beforeMeshes || 0),
      afterDrawCalls: acc.afterDrawCalls + (s.afterDrawCalls || 0),
      totalTriangles: acc.totalTriangles + (s.totalTriangles || 0),
    }),
    { beforeMeshes: 0, afterDrawCalls: 0, totalTriangles: 0 }
  );

  return {
    root,
    homeRoot,
    nullRoot,
    podRoot,
    tunnelRoot,
    homeGroundY,
    homeB60Y,
    nullGroundY,
    nullB60Y,
    homeElevator,
    nullElevator,
    pod: podController,
    batchStats,
  };
}
