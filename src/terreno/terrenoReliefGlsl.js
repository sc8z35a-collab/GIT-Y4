// Shared by the ground, lakes and map. Match evalSharedCliffAndStrataRelief
// in terrenoGeomorphology.js for collisions and vegetation.
export const TERRENO_RELIEF_GLSL = /* glsl */ `
float spurHeight(sampler2D noiseMap, vec2 xz) {
  vec2 p = vec2(dot(xz, vec2(0.0064, 0.0048)), dot(xz, vec2(-0.003, 0.004)));
  float fold = texture(noiseMap, (p + 0.5) / 256.0).r - 0.5;
  vec2 q = vec2(2.1 * p.x - 0.8 * p.y + 0.72 * fold, 1.8 * p.y + 0.65 * p.x);
  float spur = texture(noiseMap, (q + 0.5) / 256.0).r - 0.5;
  return 13.0 - 58.0 * abs(fold + 0.18 * spur) - 24.0 * abs(spur);
}

float terrainRelief(sampler2D noiseMap, vec2 xz, float macroSlope, float suppressFactor, float macroH) {
  if (suppressFactor >= 0.999) return 0.0;
  vec4 m0 = texture(noiseMap, (xz * 0.024 + 0.5) / 256.0);
  float micro = (m0.r - 0.5) * 1.15 + (m0.g - 0.5) * 0.52 + (m0.b - 0.5) * 0.22;

  // Rotate the drainage off the DEM axes and bend smaller spurs around larger ones.
  float exposure = max(smoothstep(0.12, 0.56, macroSlope), smoothstep(570.0, 990.0, macroH));
  if (exposure > 0.0) {
    micro += spurHeight(noiseMap, xz) * exposure;
  }

  if (macroSlope > 0.34) {
    float cliffT = clamp((macroSlope - 0.34) * 1.66666667, 0.0, 1.0);
    float cliffSmooth = cliffT * cliffT * (3.0 - 2.0 * cliffT);
    vec4 m1 = texture(noiseMap, (xz * 0.056 + vec2(7.4, -3.9) + 0.5) / 256.0);
    float d1 = m1.r * 2.0 - 1.0;
    float ridge1 = 1.0 - d1 * d1;
    float d2 = m1.b * 2.0 - 1.0;
    float ridge2 = 1.0 - d2 * d2;
    float crag = (ridge1 * ridge1 - 0.50) * 6.0 + (ridge2 * ridge2 - 0.50) * 2.1;
    float sp = fract(macroH * 0.105 + (m0.r - 0.5) * 1.35);
    float uTri = 1.0 - abs(sp * 2.0 - 1.0);
    float sWave = uTri * uTri * (3.0 - 2.0 * uTri);
    float bench = (sWave * sWave * 2.0 - 0.65) * 2.35;
    micro += (crag + bench) * cliffSmooth;
  }
  return micro * (1.0 - suppressFactor);
}
`;
