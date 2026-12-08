import * as THREE from 'three';

/**
 * Shared Geometry Pool & Articulated 22-DOF 3D Humanoid Rig Builder for BIO-WALKER v1.0 NPCs.
 *
 * Designed for 3 simultaneous realistic walking NPCs at 60 fps on mobile (POCO F7 target):
 *   - Anatomically proportioned segments (pelvis, lumbar, chest, neck, head, thighs, shins, boots,
 *     upper arms, forearms, hands, outdoor jacket/daypack details)
 *   - Shared unit geometries across all 3 NPCs (minimal draw calls & VRAM)
 *   - Exact right-handed Three.js joint sign conventions matching `bioWalkerPolicy.js` & Colab G4!
 */

let sharedGeos = null;

function getSharedGeos() {
  if (sharedGeos) return sharedGeos;
  sharedGeos = {
    pelvis: new THREE.CapsuleGeometry(0.115, 0.09, 6, 12),
    lumbar: new THREE.CapsuleGeometry(0.112, 0.13, 6, 12),
    chest: new THREE.CapsuleGeometry(0.145, 0.19, 6, 12),
    collar: new THREE.CylinderGeometry(0.088, 0.115, 0.06, 10),
    neck: new THREE.CylinderGeometry(0.048, 0.054, 0.10, 10),
    head: new THREE.SphereGeometry(0.104, 14, 12),
    hairCap: new THREE.SphereGeometry(0.109, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    eye: new THREE.SphereGeometry(0.011, 6, 6),
    capBrim: new THREE.BoxGeometry(0.15, 0.016, 0.11),
    pack: new THREE.BoxGeometry(0.24, 0.34, 0.13),
    thigh: new THREE.CapsuleGeometry(0.068, 0.31, 6, 10),
    knee: new THREE.SphereGeometry(0.058, 8, 8),
    shin: new THREE.CapsuleGeometry(0.052, 0.31, 6, 10),
    footBody: new THREE.BoxGeometry(0.095, 0.065, 0.24),
    footSole: new THREE.BoxGeometry(0.100, 0.022, 0.252),
    upperArm: new THREE.CapsuleGeometry(0.046, 0.21, 6, 10),
    forearm: new THREE.CapsuleGeometry(0.038, 0.19, 6, 10),
    hand: new THREE.SphereGeometry(0.038, 8, 8),
    shadowBlob: new THREE.CircleGeometry(0.36, 16),
  };
  sharedGeos.pelvis.rotateZ(Math.PI * 0.5);
  sharedGeos.shadowBlob.rotateX(-Math.PI * 0.5);
  return sharedGeos;
}

export const NPC_PRESETS = [
  {
    id: 'npc_kenta',
    nameJp: '健太（森の探索ガイド）',
    shortJp: '健太',
    scale: 1.01, // ~1.76m
    jacketHex: 0x3f5e4d,
    trimHex: 0x1e293b,
    pantsHex: 0x2c333b,
    bootHex: 0x4a3222,
    skinHex: 0xdfb18c,
    hairHex: 0x1e1b18,
    packHex: 0x8c5a32,
    hasPack: true,
    hasCap: false,
    accentHex: 0x34d399,
  },
  {
    id: 'npc_misaki',
    nameJp: '美咲（杉ノ郷の散策者）',
    shortJp: '美咲',
    scale: 0.95, // ~1.65m
    jacketHex: 0xb85b3f,
    trimHex: 0xf1e5d1,
    pantsHex: 0x263850,
    bootHex: 0x3b2f2f,
    skinHex: 0xe8bea0,
    hairHex: 0x3b261c,
    packHex: 0x5c4636,
    hasPack: false,
    hasCap: false,
    accentHex: 0xfbbf24,
  },
  {
    id: 'npc_ren',
    nameJp: '蓮（渓谷フィールド調査員）',
    shortJp: '蓮',
    scale: 1.03, // ~1.79m
    jacketHex: 0x29597a,
    trimHex: 0xe2e8f0,
    pantsHex: 0x232830,
    bootHex: 0x241e1a,
    skinHex: 0xd9a882,
    hairHex: 0x161618,
    packHex: 0x2e3b46,
    hasPack: true,
    hasCap: true,
    accentHex: 0x38bdf8,
  },
];

export function buildHumanoidNpc3D(scene, preset) {
  const geos = getSharedGeos();
  const s = preset.scale || 1.0;

  // Canonical anatomical link lengths (100% matched to physics & 2-bone leg IK in bioWalkerSim.js!)
  const dims = {
    scale: s,
    hipHalfW: 0.105 * s,
    thighLen: 0.43 * s,
    shinLen: 0.42 * s,
    footH: 0.075 * s,
    pelvisNominalH: 0.925 * s, // thighLen + shinLen + footH
    lumbarLen: 0.20 * s,
    chestLen: 0.28 * s,
    neckLen: 0.10 * s,
    shoulderHalfW: 0.205 * s,
    upperArmLen: 0.285 * s,
    forearmLen: 0.255 * s,
  };

  const jacketMat = new THREE.MeshStandardMaterial({ color: preset.jacketHex, roughness: 0.72, metalness: 0.06 });
  const trimMat = new THREE.MeshStandardMaterial({ color: preset.trimHex, roughness: 0.62, metalness: 0.10 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: preset.pantsHex, roughness: 0.80, metalness: 0.04 });
  const bootMat = new THREE.MeshStandardMaterial({ color: preset.bootHex, roughness: 0.70, metalness: 0.08 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x181b20, roughness: 0.90, metalness: 0.02 });
  const skinMat = new THREE.MeshStandardMaterial({ color: preset.skinHex, roughness: 0.64, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: preset.hairHex, roughness: 0.78, metalness: 0.04 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.22, metalness: 0.10 });
  const packMat = new THREE.MeshStandardMaterial({ color: preset.packHex, roughness: 0.74, metalness: 0.08 });
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x050910,
    transparent: true,
    opacity: 0.30,
    depthWrite: false,
  });

  const root = new THREE.Group();
  root.name = `BioWalkerNPC_${preset.id}`;
  scene.add(root);

  // Soft ground contact shadow disc (stays directly on terrain beneath pelvis!)
  const shadowDisc = new THREE.Mesh(geos.shadowBlob, shadowMat);
  shadowDisc.position.y = 0.03;
  root.add(shadowDisc);

  // 6-DOF Floating Pelvis Root
  const pelvis = new THREE.Group();
  pelvis.rotation.order = 'YXZ';
  pelvis.position.set(0, dims.pelvisNominalH, 0);
  root.add(pelvis);

  const pelvisMesh = new THREE.Mesh(geos.pelvis, pantsMat);
  pelvisMesh.scale.set(s * 0.96, s * 0.88, s * 0.92);
  pelvisMesh.castShadow = true;
  pelvisMesh.receiveShadow = true;
  pelvis.add(pelvisMesh);

  // ---- SPINE -> CHEST -> NECK -> HEAD ----
  const lumbar = new THREE.Group();
  lumbar.rotation.order = 'YXZ';
  lumbar.position.set(0, 0.06 * s, 0);
  pelvis.add(lumbar);

  const lumbarMesh = new THREE.Mesh(geos.lumbar, jacketMat);
  lumbarMesh.scale.set(s * 1.18, s, s * 0.92);
  lumbarMesh.position.set(0, dims.lumbarLen * 0.5, 0);
  lumbarMesh.castShadow = true;
  lumbar.add(lumbarMesh);

  const chest = new THREE.Group();
  chest.rotation.order = 'YXZ';
  chest.position.set(0, dims.lumbarLen, 0);
  lumbar.add(chest);

  const chestMesh = new THREE.Mesh(geos.chest, jacketMat);
  chestMesh.scale.set(s * 1.24, s * 1.02, s * 0.86);
  chestMesh.position.set(0, dims.chestLen * 0.48, 0);
  chestMesh.castShadow = true;
  chestMesh.receiveShadow = true;
  chest.add(chestMesh);

  const collarMesh = new THREE.Mesh(geos.collar, trimMat);
  collarMesh.scale.set(s, s, s);
  collarMesh.position.set(0, dims.chestLen * 0.94, 0);
  chest.add(collarMesh);

  if (preset.hasPack) {
    const packMesh = new THREE.Mesh(geos.pack, packMat);
    packMesh.scale.set(s, s, s);
    packMesh.position.set(0, dims.chestLen * 0.46, 0.145 * s); // Back is +Z!
    packMesh.castShadow = true;
    chest.add(packMesh);
  }

  const neck = new THREE.Group();
  neck.rotation.order = 'YXZ';
  neck.position.set(0, dims.chestLen, 0);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(geos.neck, skinMat);
  neckMesh.scale.set(s, s, s);
  neckMesh.position.set(0, dims.neckLen * 0.45, 0);
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.position.set(0, dims.neckLen + 0.075 * s, 0);
  neck.add(head);

  const headMesh = new THREE.Mesh(geos.head, skinMat);
  headMesh.scale.set(s * 0.95, s * 1.08, s * 1.02);
  headMesh.castShadow = true;
  head.add(headMesh);

  const hairMesh = new THREE.Mesh(geos.hairCap, hairMat);
  hairMesh.scale.set(s * 0.98, s * 1.06, s * 1.05);
  hairMesh.position.set(0, 0.012 * s, 0.008 * s);
  head.add(hairMesh);

  // Subtle facial eyes facing forward (-Z) so heading & head-turn are unmistakably readable!
  [-0.036, 0.036].forEach((ex) => {
    const eye = new THREE.Mesh(geos.eye, eyeMat);
    eye.scale.setScalar(s);
    eye.position.set(ex * s, 0.015 * s, -0.095 * s);
    head.add(eye);
  });

  if (preset.hasCap) {
    const brim = new THREE.Mesh(geos.capBrim, jacketMat);
    brim.scale.setScalar(s);
    brim.position.set(0, 0.052 * s, -0.095 * s);
    head.add(brim);
  }

  // ---- LEFT & RIGHT LEGS (Hip 3-DOF -> Knee 1-DOF -> Ankle 2-DOF -> Boot) ----
  function buildLeg(sideSign) {
    const hip = new THREE.Group();
    hip.rotation.order = 'YXZ';
    hip.position.set(sideSign * dims.hipHalfW, -0.02 * s, 0);
    pelvis.add(hip);

    const thighMesh = new THREE.Mesh(geos.thigh, pantsMat);
    thighMesh.scale.set(s, s, s);
    thighMesh.position.set(0, -dims.thighLen * 0.5, 0);
    thighMesh.castShadow = true;
    hip.add(thighMesh);

    const knee = new THREE.Group();
    knee.position.set(0, -dims.thighLen, 0);
    hip.add(knee);

    const kneeJointMesh = new THREE.Mesh(geos.knee, pantsMat);
    kneeJointMesh.scale.setScalar(s);
    knee.add(kneeJointMesh);

    const shinMesh = new THREE.Mesh(geos.shin, pantsMat);
    shinMesh.scale.set(s, s, s);
    shinMesh.position.set(0, -dims.shinLen * 0.5, 0);
    shinMesh.castShadow = true;
    knee.add(shinMesh);

    const ankle = new THREE.Group();
    ankle.rotation.order = 'YXZ';
    ankle.position.set(0, -dims.shinLen, 0);
    knee.add(ankle);

    // Boot oriented forward (-Z) with heel at +0.055 and toe at -0.185!
    const footMesh = new THREE.Mesh(geos.footBody, bootMat);
    footMesh.scale.setScalar(s);
    footMesh.position.set(0, -dims.footH * 0.42, -0.052 * s);
    footMesh.castShadow = true;
    ankle.add(footMesh);

    const soleMesh = new THREE.Mesh(geos.footSole, soleMat);
    soleMesh.scale.setScalar(s);
    soleMesh.position.set(0, -dims.footH * 0.85, -0.052 * s);
    ankle.add(soleMesh);

    return { hip, knee, ankle };
  }

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // ---- LEFT & RIGHT ARMS (Shoulder -> Elbow -> Hand) ----
  function buildArm(sideSign) {
    const shoulder = new THREE.Group();
    shoulder.rotation.order = 'YXZ';
    shoulder.position.set(sideSign * dims.shoulderHalfW, dims.chestLen * 0.84, 0);
    chest.add(shoulder);

    const uArm = new THREE.Mesh(geos.upperArm, jacketMat);
    uArm.scale.setScalar(s);
    uArm.position.set(0, -dims.upperArmLen * 0.5, 0);
    uArm.castShadow = true;
    shoulder.add(uArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -dims.upperArmLen, 0);
    shoulder.add(elbow);

    const fArm = new THREE.Mesh(geos.forearm, jacketMat);
    fArm.scale.setScalar(s);
    fArm.position.set(0, -dims.forearmLen * 0.48, 0);
    fArm.castShadow = true;
    elbow.add(fArm);

    const hand = new THREE.Mesh(geos.hand, skinMat);
    hand.scale.setScalar(s);
    hand.position.set(0, -dims.forearmLen, 0);
    elbow.add(hand);

    return { shoulder, elbow };
  }

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  /**
   * Apply full 28-DOF state (6-DOF pelvis world pose + 22 joint angles) using exact
   * right-handed Three.js rotation signs verified for forward = -Z!
   */
  function applyState(wx, groundY, wz, pelvisLocalY, yaw, pitch, roll, q) {
    root.position.set(wx, groundY, wz);
    root.rotation.set(0, yaw, 0);

    pelvis.position.set(0, pelvisLocalY, 0);
    pelvis.rotation.set(-pitch, 0, roll);

    // Spine & Head (links point +Y: rotation.x = -pitch leans forward along -Z)
    lumbar.rotation.set(-q[0], q[2], q[1]);
    chest.rotation.set(-q[3], 0, 0);
    neck.rotation.set(-q[4], q[5], 0);

    // Left Leg (links hang -Y: +hipPitch swings thigh forward -Z; -kneePitch bends shin back +Z; +anklePitch lifts toe +Y)
    leftLeg.hip.rotation.set(q[6], q[8], q[7]);
    leftLeg.knee.rotation.set(-q[9], 0, 0);
    leftLeg.ankle.rotation.set(q[10], 0, q[11]);

    // Right Leg
    rightLeg.hip.rotation.set(q[12], q[14], q[13]);
    rightLeg.knee.rotation.set(-q[15], 0, 0);
    rightLeg.ankle.rotation.set(q[16], 0, q[17]);

    // Left & Right Arms (slight natural abduction away from ribcage + forward swing + elbow flex)
    leftArm.shoulder.rotation.set(q[18], 0, -0.09);
    leftArm.elbow.rotation.set(q[19], 0, 0);

    rightArm.shoulder.rotation.set(q[20], 0, 0.09);
    rightArm.elbow.rotation.set(q[21], 0, 0);

    root.updateMatrixWorld(true);
  }

  return {
    id: preset.id,
    nameJp: preset.nameJp,
    shortJp: preset.shortJp,
    accentHex: preset.accentHex,
    root,
    dims,
    applyState,
  };
}
