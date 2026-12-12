import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import forestProbeUrl from './forest-reflection.webp?url';

let forestProbe;
const reflectiveMaterials = new WeakMap();

export function updateVehicleReflections(scene) {
  for (const material of reflectiveMaterials.get(scene) || []) {
    // The prefiltered probe stores a quarter of the captured linear radiance.
    material.envMapIntensity = 4 * scene.environmentIntensity / 0.14;
  }
}

export function applyFleetFinish(scene, ...materials) {
  if (typeof document === 'undefined') return;
  if (!forestProbe) {
    // Three needs the atlas dimensions when compiling the very first frame.
    const placeholder = document.createElement('canvas');
    placeholder.width = 336;
    placeholder.height = 256;
    forestProbe = new THREE.TextureLoader().load(forestProbeUrl);
    forestProbe.image = placeholder;
    forestProbe.mapping = THREE.CubeUVReflectionMapping;
    forestProbe.colorSpace = THREE.SRGBColorSpace;
    forestProbe.generateMipmaps = false;
    forestProbe.minFilter = THREE.LinearFilter;
  }
  if (!reflectiveMaterials.has(scene)) reflectiveMaterials.set(scene, new Set());
  for (const material of materials) {
    material.envMap = forestProbe;
    reflectiveMaterials.get(scene).add(material);
  }
  updateVehicleReflections(scene);
}

// Two shared meshes per rotating wheel. All machined parts face local +Z;
// the caller's steer and spin pivots remain centred on the original axle.
export function createWheelSet(radius, width, tireMaterial, rimMaterial, lugCount) {
  const profile = (points, segments = 36) => {
    const shape = points.map(([r, z]) => new THREE.Vector2(r * radius, z * width));
    return new THREE.LatheGeometry(shape, segments).rotateX(Math.PI / 2);
  };
  const tire = profile([
    [0.54, -0.40], [0.60, -0.47], [0.78, -0.50], [0.89, -0.47],
    [0.96, -0.38], [0.986, -0.27], [0.986, 0.27], [0.96, 0.38],
    [0.89, 0.47], [0.79, 0.50], [0.64, 0.48], [0.60, 0.45], [0.54, 0.40],
  ]);
  const rubberParts = [tire];
  const blocks = lugCount === 4 ? 40 : 28;
  const treadPitch = 2 * Math.PI * radius / blocks;
  for (let i = 0; i < blocks; i++) {
    for (const side of [-1, 1]) {
      const block = new THREE.BoxGeometry(treadPitch * 0.63, radius * 0.028, width * 0.43);
      block.rotateY(side * 0.22);
      block.translate(0, radius * 0.983, side * width * 0.21);
      block.rotateZ((i + side * 0.15) * 2 * Math.PI / blocks);
      rubberParts.push(block);
    }
  }
  const metalParts = [
    // Recessed barrel, rolled bead seat and raised hub. Daylight passes through
    // the openings between the stamped spokes.
    profile([[0.53, -0.41], [0.57, -0.43], [0.58, 0.45], [0.60, 0.49],
      [0.60, 0.52], [0.55, 0.53], [0.51, 0.44], [0.49, 0.16], [0.48, -0.35]]),
    profile([[0.0, 0.08], [0.24, 0.08], [0.29, 0.29], [0.26, 0.38],
      [0.15, 0.39], [0.13, 0.48], [0.10, 0.50], [0, 0.50]]),
  ];
  for (let i = 0; i < lugCount; i++) {
    const angle = i * 2 * Math.PI / lugCount;
    const spoke = new THREE.BoxGeometry(radius * 0.18, radius * 0.34, width * 0.08);
    spoke.rotateX(0.20);
    spoke.translate(0, radius * 0.385, width * 0.30);
    metalParts.push(spoke.rotateZ(angle));
    const nut = new THREE.CylinderGeometry(radius * 0.045, radius * 0.050, width * 0.10, 6);
    nut.rotateX(Math.PI / 2).translate(0, radius * 0.206, width * 0.425);
    metalParts.push(nut.rotateZ(angle));
  }
  const rubber = new THREE.Mesh(mergeGeometries(rubberParts), tireMaterial);
  const rim = new THREE.Mesh(mergeGeometries(metalParts), rimMaterial);
  const assembly = new THREE.Group();
  rubber.castShadow = rubber.receiveShadow = rim.receiveShadow = true;
  assembly.add(rubber, rim);
  return function makeWheel(side) {
    const wheel = assembly.clone();
    wheel.rotation.y = side * Math.PI / 2;
    return wheel;
  };
}
