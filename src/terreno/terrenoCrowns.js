import * as THREE from 'three';

// A seamless 256 m patch of overlapping crowns. Store the slope in RG,
// skylight in B and a stable pigment per tree in A. Lighting stays dynamic
// and the mip chain integrates individual crowns at kilometre distances.
export function createCrownTexture() {
  const size = 512;
  const mask = size - 1;
  const count = size * size;
  const height = new Float32Array(count);
  const data = new Uint8Array(count * 4);
  let seed = 137;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  for (let k = 0; k < 2350; k++) {
    const x = Math.floor(random() * size);
    const z = Math.floor(random() * size);
    const radius = 4 + random() * 8;
    const peak = radius * (0.65 + random() * 0.5);
    const pigment = Math.floor(random() * 255);
    // Lobes around the main crown break up the circular profile.
    for (let lobe = 0; lobe < 5; lobe++) {
      const r = lobe === 0 ? radius : radius * (0.32 + random() * 0.32);
      const cx = x + (lobe === 0 ? 0 : Math.round((random() - 0.5) * radius * 1.5));
      const cz = z + (lobe === 0 ? 0 : Math.round((random() - 0.5) * radius * 1.5));
      const top = peak * (lobe === 0 ? 1 : 0.6 + random() * 0.42);
      const n = Math.floor(r);
      for (let j = -n; j <= n; j++) {
        const row = ((cz + j) & mask) * size;
        for (let i = -n; i <= n; i++) {
          const d = (i * i + j * j) / (r * r);
          if (d >= 1) continue;
          const index = row + ((cx + i) & mask);
          const y = top * Math.sqrt(1 - d) + random() * 0.86;
          if (y <= height[index]) continue;
          height[index] = y;
          data[index * 4 + 3] = pigment;
        }
      }
    }
  }

  const sample = (x, z) => height[(z & mask) * size + (x & mask)];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const dx = sample(x - 1, z) - sample(x + 1, z);
      const dz = sample(x, z - 1) - sample(x, z + 1);
      const k = 127 / Math.sqrt(dx * dx + dz * dz + 6);
      const offset = (z * size + x) * 4;
      data[offset] = 128 + dx * k;
      data[offset + 1] = 128 + dz * k;
      data[offset + 2] = Math.min(255, sample(x, z) * 21);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
