import * as THREE from 'three';

/**
 * Shared modular 3D VTOL/Vectoring Jet Engine Pod Rig for protagonist ground vehicles:
 *   - KEI-340 (車):          2 jet engines (twin roof-shoulder pods)
 *   - CAMPER-75 (大型RV):    4 jet engines (quad upper-flank pods)
 *   - ARMOR-155 (超大型装甲): 6 jet engines (hex heavy-lift flank pods)
 *
 * Uses shared geometries and materials across all pods per vehicle so GPU draw-call
 * and memory overhead remain minimal on mobile (POCO F7 target).
 */
export function attachVehicleJetEngines(parentGroup, mounts, options = {}) {
  const count = Array.isArray(mounts) ? mounts.length : 0;
  const radius = Number.isFinite(options.radius) ? options.radius : 0.22;
  const length = Number.isFinite(options.length) ? options.length : 1.25;
  const accentHex = options.accentColor ?? 0x38bdf8;
  const lightRange = Number.isFinite(options.lightRange) ? options.lightRange : 14.0;

  const jetRig = new THREE.Group();
  jetRig.name = options.name || `VehicleJetRig_${count}x`;
  parentGroup.add(jetRig);

  // Shared PBR materials per vehicle rig (minimal shader/material count)
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x262f3b,
    roughness: 0.34,
    metalness: 0.84,
  });
  const intakeAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.24,
    metalness: 0.90,
  });
  const nozzleMat = new THREE.MeshStandardMaterial({
    color: 0x11151c,
    roughness: 0.44,
    metalness: 0.78,
  });
  const fanCoreMat = new THREE.MeshStandardMaterial({
    color: 0x0b1018,
    roughness: 0.38,
    metalness: 0.85,
  });
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0x1b222c,
    roughness: 0.48,
    metalness: 0.76,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.35,
    roughness: 0.25,
    metalness: 0.4,
  });
  const innerNozzleGlowMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const corePlumeMat = new THREE.MeshBasicMaterial({
    color: 0xe0f7ff,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const outerPlumeMat = new THREE.MeshBasicMaterial({
    color: 0xff7b29,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Shared geometries across all 2 / 4 / 6 pods on this vehicle!
  // Vehicle forward = -Z, exhaust rear = +Z.
  const bodyGeo = new THREE.CylinderGeometry(radius * 0.94, radius * 1.04, length, 14);
  bodyGeo.rotateX(Math.PI / 2);

  const intakeRingGeo = new THREE.TorusGeometry(radius * 0.94, radius * 0.13, 8, 16);
  const fanDiscGeo = new THREE.CylinderGeometry(radius * 0.82, radius * 0.82, radius * 0.20, 12);
  fanDiscGeo.rotateX(Math.PI / 2);
  const spinnerGeo = new THREE.ConeGeometry(radius * 0.26, radius * 0.56, 10);
  spinnerGeo.rotateX(-Math.PI / 2); // Tip points forward along -Z

  const bandGeo = new THREE.CylinderGeometry(radius * 1.045, radius * 1.045, length * 0.11, 14);
  bandGeo.rotateX(Math.PI / 2);

  const nozzleLen = length * 0.28;
  const nozzleGeo = new THREE.CylinderGeometry(radius * 0.96, radius * 0.72, nozzleLen, 14);
  nozzleGeo.rotateX(Math.PI / 2);

  const glowDiscGeo = new THREE.CircleGeometry(radius * 0.66, 12);

  // Flame cones anchored at origin (tip pointing aft along +Z) so Z-scaling elongates from nozzle exit!
  const coreLen = length * 1.15;
  const coreGeo = new THREE.ConeGeometry(radius * 0.46, coreLen, 10, 1, true);
  coreGeo.rotateX(Math.PI / 2);
  coreGeo.translate(0, 0, coreLen * 0.5);

  const outerLen = length * 1.95;
  const outerGeo = new THREE.ConeGeometry(radius * 0.72, outerLen, 12, 1, true);
  outerGeo.rotateX(Math.PI / 2);
  outerGeo.translate(0, 0, outerLen * 0.5);

  const pods = [];
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;

  for (let i = 0; i < count; i++) {
    const m = mounts[i];
    const podHolder = new THREE.Group();
    podHolder.name = `JetEnginePod_${i + 1}`;
    podHolder.position.set(m.x, m.y, m.z);
    jetRig.add(podHolder);

    sumX += m.x;
    sumY += m.y;
    sumZ += m.z;

    // Structural titanium mounting pylon linking pod to roof or armored flank
    const px = m.pylonX || 0;
    const py = m.pylonY || 0;
    const pz = m.pylonZ || 0;
    if (Math.abs(px) > 0.005 || Math.abs(py) > 0.005) {
      const w = Math.abs(px) > 0.005 ? Math.abs(px) + radius * 0.45 : radius * 0.42;
      const h = Math.abs(py) > 0.005 ? Math.abs(py) + radius * 0.35 : radius * 0.36;
      const d = length * 0.52;
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), pylonMat);
      pylon.position.set(px * 0.5, py * 0.5, pz);
      pylon.castShadow = true;
      podHolder.add(pylon);
    }

    // Vectored gimbal pivot: positive X rotation tilts +Z exhaust nozzle DOWNWARD toward -Y for VTOL!
    const pivot = new THREE.Group();
    podHolder.add(pivot);

    const body = new THREE.Mesh(bodyGeo, titaniumMat);
    body.castShadow = true;
    body.receiveShadow = true;
    pivot.add(body);

    const intakeRing = new THREE.Mesh(intakeRingGeo, intakeAlloyMat);
    intakeRing.position.z = -length * 0.49;
    pivot.add(intakeRing);

    const fanDisc = new THREE.Mesh(fanDiscGeo, fanCoreMat);
    fanDisc.position.z = -length * 0.38;
    pivot.add(fanDisc);

    const spinner = new THREE.Mesh(spinnerGeo, intakeAlloyMat);
    spinner.position.z = -length * 0.46;
    pivot.add(spinner);

    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.z = length * 0.14;
    pivot.add(band);

    const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
    nozzle.position.z = length * 0.5 + nozzleLen * 0.42;
    pivot.add(nozzle);

    const nozzleExitZ = length * 0.5 + nozzleLen * 0.88;
    const glowDisc = new THREE.Mesh(glowDiscGeo, innerNozzleGlowMat);
    glowDisc.position.z = nozzleExitZ;
    glowDisc.visible = false;
    pivot.add(glowDisc);

    const coreCone = new THREE.Mesh(coreGeo, corePlumeMat);
    coreCone.position.z = nozzleExitZ;
    coreCone.visible = false;
    pivot.add(coreCone);

    const outerCone = new THREE.Mesh(outerGeo, outerPlumeMat);
    outerCone.position.z = nozzleExitZ - radius * 0.08;
    outerCone.visible = false;
    pivot.add(outerCone);

    pods.push({
      holder: podHolder,
      pivot,
      glowDisc,
      coreCone,
      outerCone,
      phase: i * 1.73,
    });
  }

  // Single shared afterburner glow PointLight per vehicle (always visible with intensity=0 when idle -> zero shader recompile!)
  const jetLight = new THREE.PointLight(0xff8c3a, 0.0, lightRange, 1.5);
  if (count > 0) {
    jetLight.position.set(sumX / count, sumY / count - radius * 0.6, sumZ / count + length * 0.9);
  }
  jetLight.visible = true;
  jetRig.add(jetLight);

  const standbyColor = new THREE.Color(accentHex);
  const thrustColor = new THREE.Color(0xff7b29);
  const tmpBandColor = new THREE.Color();

  let curVtol = 0;
  let curThrust = 0;

  function updateJetVisuals(targetThrust = 0, targetVtol = 0, dt = 0.016, elapsed = 0, permitted = false) {
    const safeDt = Math.max(0.001, Math.min(0.08, Number.isFinite(dt) ? dt : 0.016));
    const tGoal = Math.max(0, Math.min(1.2, Number.isFinite(targetThrust) ? targetThrust : 0));
    const vGoal = Math.max(0, Math.min(1.0, Number.isFinite(targetVtol) ? targetVtol : 0));

    const prevThrust = curThrust;
    const prevVtol = curVtol;
    const lerpT = Math.min(1, safeDt * 10.0);
    const lerpV = Math.min(1, safeDt * 6.5);
    curThrust += (tGoal - curThrust) * lerpT;
    curVtol += (vGoal - curVtol) * lerpV;

    const active = curThrust > 0.018;
    const clampedT = Math.min(1.0, curThrust);

    // Nozzle tilt angle: 0 rad (horizontal aft thrust) -> 1.38 rad (~79° downward VTOL thrust!)
    const tiltX = curVtol * 1.38;

    // Accent heat-shield band shifts from cool standby cyan to blazing afterburner amber
    tmpBandColor.copy(standbyColor).lerp(thrustColor, clampedT);
    bandMat.emissive.copy(tmpBandColor);
    bandMat.emissiveIntensity = active
      ? (1.2 + clampedT * 2.4)
      : (permitted ? 0.95 : 0.22);

    if (active) {
      innerNozzleGlowMat.opacity = Math.min(0.95, 0.25 + clampedT * 0.72);
      corePlumeMat.opacity = Math.min(0.92, 0.22 + clampedT * 0.70);
      outerPlumeMat.opacity = Math.min(0.76, 0.14 + clampedT * 0.62);
    }

    for (let i = 0; i < pods.length; i++) {
      const p = pods[i];
      p.pivot.rotation.x = tiltX;
      p.glowDisc.visible = active;
      p.coreCone.visible = active;
      p.outerCone.visible = active;
      if (active) {
        const flicker = 0.92 + 0.14 * Math.sin(elapsed * 42.0 + p.phase) + 0.06 * Math.cos(elapsed * 73.0 + p.phase * 1.9);
        const coreScaleZ = (0.28 + clampedT * 0.92) * flicker;
        const outerScaleZ = (0.34 + clampedT * 1.18) * (0.94 + 0.12 * Math.sin(elapsed * 31.0 + p.phase));
        const radScale = 0.72 + clampedT * 0.36;
        p.coreCone.scale.set(radScale, radScale, coreScaleZ);
        p.outerCone.scale.set(radScale * 1.05, radScale * 1.05, outerScaleZ);
      }
    }

    if (active && clampedT > 0.08) {
      jetLight.intensity = (0.8 + clampedT * 3.6) * (0.94 + 0.08 * Math.sin(elapsed * 38.0));
    } else {
      jetLight.intensity = 0.0;
    }

    if (active || Math.abs(curVtol - prevVtol) > 1e-4 || Math.abs(curThrust - prevThrust) > 1e-4) {
      jetRig.updateMatrixWorld(true);
    }
  }

  return {
    jetCount: count,
    jetRig,
    jetPods: pods,
    jetLight,
    updateJetVisuals,
  };
}
