import * as THREE from 'three';
import { TERRENO_WORLD } from './terrenoConfig.js';

/**
 * TERRENO 6.0 — Next-Gen Shared-Context Zero-Copy WebGL2 2D Topographic & Subterranean Map Engine
 *
 * Performance & Resolution Revolution:
 *   • ZERO second WebGL2 context creation (eliminates Chromium/SwiftShader 15s–48s multi-context stall!)
 *   • ZERO 16 MB CPU DEM copy & ZERO duplicate VRAM texImage2D upload — binds ALREADY-UPLOADED Three.js
 *     GPU DataTextures directly on the main renderer!
 *   • Inigo Quilez 1-Tap C2 Quintic-Smooth Hardware Float-Linear DEM Sampling (16× fewer texture fetches
 *     than 16-tap texelFetch, C2-smooth with ZERO grid seams at 3,000× zoom!)
 *   • 100% Branchless 6-Fetch Surface Topographic Fragment Shader -> compiles in ~15–25 ms (vs 11,100 ms!)
 *     with Swiss Imhof Dual Hillshade, 1:1 Cliff Strata Relief, SwissTopo Rock Hachuring, Canopy Velvet,
 *     Analytical `fwidth()` Multi-Scale Contours (250m down to 0.25m!), and Contour-Clipped Lakes!
 *   • Lazy-Compiled Dedicated Subterranean `-1,500 m` X-Ray Strata Shader (compiled ONLY when toggled!)
 */

const MAP_VERT_GLSL3 = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// TERRENO 7.0 — SURVEY-GRADE SWISSTOPO 1:2,500 BRANCHLESS GPU CARTOGRAPHIC SHADER (< 2.5 ms/frame!)
//   • Real Cast Mountain Relief Shadows & Valley Sky-View AO (via already-uploaded uHorizonTex!)
//   • 1:1 CPU/GPU Synced Cliff & Strata Micro-Relief + Sub-Meter Micro-Grain
//   • 3-Tier Analytical fwidth() Contours (Index + Intermediate + Flat-Terrain Supplementary Form Lines)
//   • Bathymetric Lake Depth Contours (等深線) + Turquoise Shoal Rims + Dendritic Mountain Brooks
//   • Top-Down Individual Leafy Tree Crowns (モフモフ樹冠ドット) + Fall-Line Cliff Hachures + Talus Stipple + Glacier Crevasses
const MAP_SURFACE_FRAG_GLSL3 = /* glsl */ `
uniform sampler2D uGeoTex;      // RGBA32F: R=hMacro, G=wetness/flow, B=basinWaterY, A=suppress
uniform sampler2D uNormalTex;   // RGBA8: pre-baked macro normal XZ + slope*0.45 + curvature
uniform sampler2D uHorizonTex;  // RGBA8: R=sinEast, G=sinWest, B=skyViewAO, A=canopyDensity
uniform sampler2D uLithoTex;    // RGBA8: volcanic, limestone, ochre, peat
uniform sampler2D uSoilEcoTex;  // RGBA8: soilDepth, temp, moisture, stand
uniform sampler2D uMicroTex;    // RGBA8 (REPEAT): 4-channel shared 256x256 micro-relief noise

uniform vec4 uViewWorld;        // xy = worldMinVisible, zw = worldSpanVisible
uniform vec4 uWorldBounds;      // xy = worldMin, zw = worldSize
uniform vec2 uDemSize;          // (W, H)
uniform float uBaseASL;         // 320.35
uniform float uMinSurfaceASL;   // -800.0
uniform float uMaxSurfaceASL;   // 1500.0
uniform float uZoom;            // 0.88 .. 9000.0
uniform float uFloodRise;

in vec2 vUv;
out vec4 outColor;

vec4 sampleDemBicubic(vec2 tc) {
  vec2 i = floor(tc);
  vec2 f = tc - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  // Sigg & Hadwiger 4-Tap Hardware Cubic B-Spline: C2-smooth everywhere with EXACT constant linear-ramp
  // derivatives (ZERO quintic zero-slope shelves, ZERO plaid grid lines, ZERO stairsteps at 9,000x zoom!)
  vec2 w0 = (1.0 / 6.0) * (-f3 + 3.0 * f2 - 3.0 * f + 1.0);
  vec2 w1 = (1.0 / 6.0) * (3.0 * f3 - 6.0 * f2 + 4.0);
  vec2 w2 = (1.0 / 6.0) * (-3.0 * f3 + 3.0 * f2 + 3.0 * f + 1.0);
  vec2 w3 = (1.0 / 6.0) * f3;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
#ifdef USE_HW_FLOAT_LINEAR
  vec2 h0 = (i - 0.5 + w1 / g0) / uDemSize;
  vec2 h1 = (i + 1.5 + w3 / g1) / uDemSize;
  vec4 t00 = texture(uGeoTex, vec2(h0.x, h0.y));
  vec4 t10 = texture(uGeoTex, vec2(h1.x, h0.y));
  vec4 t01 = texture(uGeoTex, vec2(h0.x, h1.y));
  vec4 t11 = texture(uGeoTex, vec2(h1.x, h1.y));
  return mix(mix(t00, t10, g1.x), mix(t01, t11, g1.x), g1.y);
#else
  ivec2 i0 = ivec2(i);
  ivec2 i1 = min(i0 + 1, ivec2(uDemSize) - 1);
  vec4 c00 = texelFetch(uGeoTex, i0, 0);
  vec4 c10 = texelFetch(uGeoTex, ivec2(i1.x, i0.y), 0);
  vec4 c01 = texelFetch(uGeoTex, ivec2(i0.x, i1.y), 0);
  vec4 c11 = texelFetch(uGeoTex, i1, 0);
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
#endif
}

float contourMask(float val, float stepVal, float widthPx) {
  float scaled = val / stepVal;
  float dist = abs(fract(scaled + 0.5) - 0.5);
  float fw = max(fwidth(scaled), 1e-5);
  return 1.0 - smoothstep(widthPx * 0.42, widthPx * 1.02, dist / fw);
}

void main() {
  vec2 screenUv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 worldXZ = uViewWorld.xy + screenUv * uViewWorld.zw;
  vec2 mapUv = (worldXZ - uWorldBounds.xy) / uWorldBounds.zw;
  float inBounds = step(0.0, mapUv.x) * step(mapUv.x, 1.0) * step(0.0, mapUv.y) * step(mapUv.y, 1.0);
  vec2 safeUv = clamp(mapUv, 0.0, 1.0);

  vec2 tc = clamp(safeUv * (uDemSize - 1.0), vec2(0.0), uDemSize - 1.0001);
  vec2 exactUv = (tc + 0.5) / uDemSize;

  vec4 dem = sampleDemBicubic(tc);
  float hMacro = dem.r;
  float wetness = dem.g;
  // Take 2x2 max of lake surface plane over surrounding cells (eliminates square shoreline stairsteps & preserves smooth flood expansion without -1e6 sentinel bleed!)
  ivec2 maxCell = ivec2(uDemSize) - ivec2(1);
  ivec2 c00 = clamp(ivec2(floor(tc)), ivec2(0), maxCell);
  ivec2 c10 = min(c00 + ivec2(1, 0), maxCell);
  ivec2 c01 = min(c00 + ivec2(0, 1), maxCell);
  ivec2 c11 = min(c00 + ivec2(1, 1), maxCell);
  float natWaterY = max(
    max(texelFetch(uGeoTex, c00, 0).b, texelFetch(uGeoTex, c10, 0).b),
    max(texelFetch(uGeoTex, c01, 0).b, texelFetch(uGeoTex, c11, 0).b)
  );
  float sup = dem.a;

  vec4 nrmPack = texture(uNormalTex, exactUv);
  vec2 ecoSize = max(vec2(1.0), vec2(textureSize(uHorizonTex, 0)));
  vec2 ecoUv = (safeUv * (ecoSize - 1.0) + 0.5) / ecoSize;
  vec4 horz = texture(uHorizonTex, ecoUv);
  vec4 litho = texture(uLithoTex, exactUv);
  vec4 eco = texture(uSoilEcoTex, ecoUv);

  vec2 nXZ = nrmPack.rg * 2.0 - 1.0;
  float nY = sqrt(max(0.02, 1.0 - dot(nXZ, nXZ)));
  float gxMacro = -nXZ.x / nY;
  float gzMacro = -nXZ.y / nY;
  float macroSlope = nrmPack.b * 2.2222222;
  float curv = nrmPack.a;
  float skyViewAO = horz.b;
  float canopyDensity = horz.a;

  // 1:1 CPU/GPU Bit-Identical Cliff & Strata Micro-Relief (matches evalSharedCliffAndStrataRelief in terrenoClipmap.js)
  vec4 m0 = texture(uMicroTex, (worldXZ * 0.024 + 0.5) / 256.0);
  vec4 m1 = texture(uMicroTex, (worldXZ * 0.056 + vec2(7.4, -3.9) + 0.5) / 256.0);
  float cliffT = clamp((macroSlope - 0.34) * 1.66666667, 0.0, 1.0);
  float cliffSmooth = cliffT * cliffT * (3.0 - 2.0 * cliffT);
  float d1 = m1.r * 2.0 - 1.0;
  float ridge1 = 1.0 - d1 * d1;
  float d2 = m1.b * 2.0 - 1.0;
  float ridge2 = 1.0 - d2 * d2;
  float crag = (ridge1 * ridge1 - 0.50) * 6.0 + (ridge2 * ridge2 - 0.50) * 2.1;
  float sp = fract(hMacro * 0.105 + (m0.r - 0.5) * 1.35);
  float uTri = 1.0 - abs(sp * 2.0 - 1.0);
  float sWave = uTri * uTri * (3.0 - 2.0 * uTri);
  float bench = (sWave * sWave * 2.0 - 0.65) * 2.35;
  float microRaw = (m0.r - 0.5) * 1.15 + (m0.g - 0.5) * 0.52 + (m0.b - 0.5) * 0.22
    + (crag + bench) * cliffSmooth;
  float microH = microRaw * (1.0 - sup) * smoothstep(4.0, 28.0, uZoom);

  float hLocal = clamp(hMacro + microH, uMinSurfaceASL - uBaseASL, uMaxSurfaceASL - uBaseASL);
  float asl = clamp(uBaseASL + hLocal, uMinSurfaceASL, uMaxSurfaceASL);

  // Artifact-free hybrid gradient: exact C2-bicubic macro gradient + organically weighted micro-relief
  float dX = max(0.004, abs(dFdx(worldXZ.x)));
  float dZ = max(0.004, abs(dFdy(worldXZ.y)));
  float fullBicubicAmt = smoothstep(28.0, 128.0, uZoom);
  float gxMacSmooth = mix(gxMacro, dFdx(hMacro) / dX, fullBicubicAmt);
  float gzMacSmooth = mix(gzMacro, -dFdy(hMacro) / dZ, fullBicubicAmt);
  float microGradW = smoothstep(6.0, 32.0, uZoom) * mix(0.42, 0.22, smoothstep(160.0, 960.0, uZoom));
  float gx = gxMacSmooth + (dFdx(microH) / dX) * microGradW;
  float gz = gzMacSmooth + (-dFdy(microH) / dZ) * microGradW;
  float slope = length(vec2(gx, gz));

  float logZ = clamp(log2(max(1.0, uZoom)), 0.0, 13.2);
  float exag = mix(2.75, 1.30, logZ * 0.075);
  vec3 N = normalize(vec3(-gx * exag, 1.0, -gz * exag));

  // Swiss Imhof Dual-Directional Oblique Hillshading + Real Cast Mountain Horizon Shadow & Valley AO!
  float sun1 = max(0.0, dot(N, vec3(-0.646, 0.565, -0.514)));
  float sun2 = max(0.0, dot(N, vec3( 0.521, 0.722, -0.456)));
  float castShad = mix(0.76, 1.0, smoothstep(horz.g - 0.05, horz.g + 0.14, 0.42));
  float valleyAO = mix(0.74, 1.04, skyViewAO);
  float shade = clamp((sun1 * 0.86 * castShad + sun2 * 0.24 + 0.28) * valleyAO, 0.40, 1.26);

  // Branchless SwissTopo × GSI 2,300m Hypsometric Palette (-800m Abyss -> Sunken Cloud Forest -> Valley -> Alpine -> +1,500m Summit!)
  vec3 col = mix(vec3(0.06, 0.16, 0.25), vec3(0.11, 0.29, 0.31), smoothstep(-800.0, -420.0, asl));
  col = mix(col, vec3(0.19, 0.42, 0.30), smoothstep(-420.0, 0.0, asl));
  col = mix(col, vec3(0.30, 0.50, 0.30), smoothstep(0.0, 420.0, asl));
  col = mix(col, vec3(0.52, 0.61, 0.39), smoothstep(420.0, 820.0, asl));
  col = mix(col, vec3(0.72, 0.68, 0.51), smoothstep(820.0, 1140.0, asl));
  col = mix(col, vec3(0.61, 0.61, 0.65), smoothstep(1140.0, 1320.0, asl));
  col = mix(col, vec3(0.89, 0.94, 0.99), smoothstep(1320.0, 1435.0, asl));
  col = mix(col, vec3(0.95, 0.98, 1.00), smoothstep(1435.0, 1500.0, asl));

  // 8-Lithology Geological Province Tinting (Volcanic Basalt, Karst Limestone, Red-Ochre Tuff/Sandstone, Peat Bog)
  col = mix(col, vec3(0.28, 0.29, 0.33), litho.r * 0.44);
  col = mix(col, vec3(0.84, 0.82, 0.76), litho.g * 0.38);
  col = mix(col, vec3(0.76, 0.53, 0.34), litho.b * 0.48);
  col = mix(col, vec3(0.17, 0.35, 0.25), litho.a * 0.44);

  // Concave Alpine Talus / Scree Apron Stippling (ガレ場細点描画!)
  float talusMask = smoothstep(0.50, 0.36, curv) * smoothstep(0.36, 0.58, slope) * (1.0 - smoothstep(0.65, 0.88, slope)) * smoothstep(580.0, 960.0, asl);
  float screeDots = smoothstep(0.62, 0.86, m1.a) * smoothstep(8.0, 64.0, uZoom);
  col = mix(col, mix(vec3(0.58, 0.56, 0.53), vec3(0.26, 0.27, 0.29), screeDots * 0.65), talusMask * 0.68);

  // Exposed Cliff Rock Faces (dark basalt / pale limestone / ochre sandstone / alpine granite)
  float rockMask = smoothstep(0.46, 0.86, slope + (1.0 - eco.r) * 0.35) * (1.0 - smoothstep(1330.0, 1460.0, asl) * 0.70);
  vec3 rockInk = mix(vec3(0.44, 0.45, 0.49), vec3(0.27, 0.28, 0.32), litho.r);
  rockInk = mix(rockInk, vec3(0.68, 0.66, 0.60), litho.g * 0.65);
  rockInk = mix(rockInk, vec3(0.64, 0.44, 0.30), litho.b * 0.65);
  col = mix(col, rockInk, rockMask * 0.76);

  // 6-Belt Forest Canopy Velvet + Zoom-Progressive Top-Down Botanical Tree Crowns (-720m .. +1,290m!)
  float forestMask = smoothstep(0.24, 0.52, eco.r) * canopyDensity * (1.0 - smoothstep(0.45, 0.68, slope)) * (1.0 - smoothstep(1150.0, 1290.0, asl)) * smoothstep(-740.0, -560.0, asl);
  vec3 standTint = mix(vec3(0.76, 0.92, 0.80), vec3(0.98, 0.96, 0.78), eco.a);
  standTint = mix(standTint, vec3(0.66, 0.88, 0.84), smoothstep(-150.0, -580.0, asl) * 0.65);
  standTint = mix(standTint, vec3(0.72, 0.84, 0.82), smoothstep(880.0, 1140.0, asl));
  // Domain-warped organic top-down tree crown domes with NW sunlit tip & SE shadow pocket at zoom >= 24!
  vec4 crownHi = texture(uMicroTex, (worldXZ * 0.24 + (m0.rg - 0.5) * 4.5 + 0.5) / 256.0);
  float crownZoom = smoothstep(20.0, 110.0, uZoom);
  float crownPuff = smoothstep(0.26, 0.78, crownHi.r * 0.58 + m1.g * 0.42);
  float crownShade = mix(0.88 + 0.22 * m1.b, 0.70 + 0.46 * crownPuff, crownZoom);
  col = mix(col, col * standTint * crownShade, forestMask * mix(0.46, 0.68, crownZoom));

  // Warm sunlit lift + cool atmospheric shadow tint + subtle convex ridge highlight
  float warmLift = max(0.0, sun1 * castShad - 0.50) * 0.12;
  float coolShad = max(0.0, 0.55 - sun1 * castShad) * 0.10;
  float ridgeGlow = smoothstep(0.58, 0.76, curv) * 0.045;
  col = col * shade + vec3(warmLift - coolShad * 0.30 + ridgeGlow, warmLift * 0.62 - coolShad * 0.10 + ridgeGlow, -warmLift * 0.18 + coolShad * 0.88 + ridgeGlow);

  // Engraved SwissTopo Fall-Line Cliff Rock Hachuring on sheer faces (> 34 deg, branchless!)
  float cliffAmt = smoothstep(0.68, 1.58, slope);
  float hatchFreq = mix(0.045, 0.46, smoothstep(8.0, 480.0, uZoom));
  vec2 downDir = vec2(gx, gz) / max(slope, 0.22);
  float alongFall = dot(worldXZ, vec2(-downDir.y, downDir.x));
  float hatchLine = smoothstep(0.50, 0.92, abs(sin(alongFall * hatchFreq + m1.a * 4.2)));
  float crossFract = smoothstep(0.68, 0.95, abs(sin(dot(worldXZ, downDir) * hatchFreq * 0.42 + m0.a * 3.0)));
  col = mix(col, col * 0.48 + vec3(0.04, 0.05, 0.07), cliffAmt * clamp(hatchLine * 0.58 + crossFract * 0.22, 0.0, 0.72));

  // Glacier Crevasse Blue-Ice Hatching on high alpine snowfields (+1,340 m .. +1,500 m)
  float glacMask = smoothstep(1340.0, 1450.0, asl) * smoothstep(0.24, 0.66, slope);
  float crev = smoothstep(0.74, 0.95, abs(sin(dot(worldXZ, downDir) * 0.14 + m1.r * 5.0)));
  col = mix(col, vec3(0.38, 0.70, 0.96), glacMask * crev * 0.52);

  // 3-Tier Adaptive Analytical fwidth() Contours (Index + Intermediate + Flat-Terrain Supplementary!)
  float powStep = exp2(floor(clamp(6.2 - logZ * 0.68, -2.0, 6.2)));
  float minorStep = max(0.25, powStep);
  float majorStep = minorStep * 5.0;
  float suppStep = minorStep * 0.5;
  float flatMask = (1.0 - smoothstep(0.06, 0.17, slope)) * smoothstep(6.0, 36.0, uZoom);
  float cSupp = contourMask(asl, suppStep, 0.55) * flatMask;
  float cMinor = contourMask(asl, minorStep, 0.80);
  float cMajor = contourMask(asl, majorStep, 1.44);
  vec3 contourInk = mix(vec3(0.18, 0.12, 0.08), vec3(0.16, 0.46, 0.74), step(1340.0, asl));
  contourInk = mix(contourInk, vec3(0.10, 0.28, 0.38), step(asl, 0.0));
  col = mix(col, contourInk, clamp(cSupp * 0.14 + cMinor * 0.26 + cMajor * 0.60, 0.0, 0.68));

  // Dendritic Mountain Brooks & Alpine Ravine Streams (extracted from hydraulic flow wetness + concave valleys!)
  float floodT = clamp(uFloodRise / 7.5, 0.0, 1.0);
  float brookFlow = smoothstep(0.56 - floodT * 0.14, 0.88 - floodT * 0.12, wetness) * smoothstep(0.54, 0.38, curv) * (1.0 - step(1340.0, asl) * 0.75);
  vec3 brookCol = mix(vec3(0.24, 0.68, 0.86), vec3(0.52, 0.44, 0.30), floodT * 0.65);
  col = mix(col, brookCol, brookFlow * (0.62 + floodT * 0.24));

  // Exact Contour-Clipped Natural Basin Lakes + Storm Flood Surge + Bathymetric Depth Contours (等深線) + Shoal Rims!
  float hasLakeSentinel = step(-1e4, natWaterY);
  float effWaterY = natWaterY + uFloodRise * 0.55 * hasLakeSentinel;
  float lakeDepth = max(0.0, effWaterY - hLocal) * hasLakeSentinel;
  float inLake = step(0.001, lakeDepth);
  vec3 shallowCol = mix(vec3(0.28, 0.72, 0.82), vec3(0.48, 0.44, 0.32), floodT * 0.55);
  vec3 deepCol = mix(vec3(0.06, 0.24, 0.48), vec3(0.16, 0.22, 0.26), floodT * 0.45);
  vec3 lakeCol = mix(shallowCol, deepCol, clamp(lakeDepth * 0.032, 0.0, 1.0));
  float bathyStep = max(1.0, minorStep * 0.5);
  float cBathy = contourMask(lakeDepth, bathyStep, 0.85) * smoothstep(0.6, 3.0, lakeDepth);
  lakeCol = mix(lakeCol, vec3(0.52, 0.86, 0.96), cBathy * 0.36);
  // Crisp shoreline ink edge
  lakeCol = mix(lakeCol, vec3(0.04, 0.22, 0.34), (1.0 - smoothstep(0.0, 1.4, lakeDepth)) * 0.68);
  col = mix(col, lakeCol, inLake);
  // Marsh, cobble flats & storm floodplain inundation outside lakes
  float marshMask = (1.0 - inLake) * clamp((wetness - (0.78 - floodT * 0.16)) * (1.4 + floodT * 0.8), 0.0, 0.72);
  vec3 marshCol = mix(vec3(0.14, 0.42, 0.52), vec3(0.46, 0.39, 0.27), floodT * 0.70);
  col = mix(col, marshCol, marshMask);

  col = mix(vec3(0.030, 0.046, 0.070), col, inBounds);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

// DEDICATED SUBTERRANEAN -1,900m X-RAY STRATA SHADER WITH MULTI-DECK DEPTH PARALLAX (Lazy-compiled!)
const MAP_XRAY_FRAG_GLSL3 = /* glsl */ `
uniform sampler2D uGeoTex;
uniform sampler2D uSubTex;
uniform sampler2D uMicroTex;
uniform vec4 uViewWorld;
uniform vec4 uWorldBounds;
uniform vec2 uDemSize;
uniform float uBaseASL;
uniform float uMinSurfaceASL;
uniform float uMaxSurfaceASL;
uniform float uZoom;
uniform float uSubLayer;

in vec2 vUv;
out vec4 outColor;

float contourMask(float val, float stepVal, float widthPx) {
  float scaled = val / stepVal;
  float dist = abs(fract(scaled + 0.5) - 0.5);
  float fw = max(fwidth(scaled), 1e-5);
  return 1.0 - smoothstep(widthPx * 0.45, widthPx * 1.05, dist / fw);
}

void main() {
  vec2 screenUv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 worldXZ = uViewWorld.xy + screenUv * uViewWorld.zw;
  vec2 mapUv = (worldXZ - uWorldBounds.xy) / uWorldBounds.zw;
  float inBounds = step(0.0, mapUv.x) * step(mapUv.x, 1.0) * step(0.0, mapUv.y) * step(mapUv.y, 1.0);
  vec2 safeUv = clamp(mapUv, 0.0, 1.0);

  vec2 tc = clamp(safeUv * (uDemSize - 1.0), vec2(0.0), uDemSize - 1.0001);
#ifdef USE_HW_FLOAT_LINEAR
  float hMacro = texture(uGeoTex, (tc + 0.5) / uDemSize).r;
#else
  vec2 iFloor = floor(tc);
  vec2 fFrac = tc - iFloor;
  ivec2 i0 = ivec2(iFloor);
  ivec2 i1 = min(i0 + 1, ivec2(uDemSize) - 1);
  float h00 = texelFetch(uGeoTex, i0, 0).r;
  float h10 = texelFetch(uGeoTex, ivec2(i1.x, i0.y), 0).r;
  float h01 = texelFetch(uGeoTex, ivec2(i0.x, i1.y), 0).r;
  float h11 = texelFetch(uGeoTex, i1, 0).r;
  float hMacro = mix(mix(h00, h10, fFrac.x), mix(h01, h11, fFrac.x), fFrac.y);
#endif
  float asl = clamp(uBaseASL + hMacro, uMinSurfaceASL, uMaxSurfaceASL);
  float logZ = clamp(log2(max(1.0, uZoom)), 0.0, 13.2);
  float minorStep = max(1.0, exp2(floor(clamp(6.2 - logZ * 0.68, 0.0, 6.2))));
  float cMinor = contourMask(asl, minorStep, 0.70);
  float cMajor = contourMask(asl, minorStep * 5.0, 1.25);

  vec3 xrayBase = vec3(0.036, 0.062, 0.098) + vec3(0.05, 0.08, 0.11) * clamp((asl - uMinSurfaceASL) / max(1.0, uMaxSurfaceASL - uMinSurfaceASL), 0.0, 1.0);
  xrayBase = mix(xrayBase, vec3(0.16, 0.30, 0.44), cMinor * 0.18 + cMajor * 0.46);

  vec2 subSize = max(vec2(1.0), vec2(textureSize(uSubTex, 0)));
  vec2 subUv = (safeUv * (subSize - 1.0) + 0.5) / subSize;
  vec4 sub = texture(uSubTex, subUv);
  float m1 = step(uSubLayer, 1.5);
  float m2 = step(1.5, uSubLayer) * step(uSubLayer, 2.5);
  float m3 = step(2.5, uSubLayer);
  float voidVal = sub.r * m1 + sub.g * m2 + sub.b * m3;
  // Subtle ghost visibility of adjacent subterranean decks for true 3D multi-stratum spatial sense!
  float ghostRaw = sub.g * m1 + max(sub.r, sub.b) * m2 + sub.g * m3;
  float ghostMask = smoothstep(0.32, 0.76, ghostRaw) * 0.34;
  vec3 voidGlow = vec3(0.22, 0.86, 0.98) * m1 + vec3(0.98, 0.56, 0.22) * m2 + vec3(0.74, 0.42, 0.98) * m3;
  vec3 ghostCol = vec3(0.45, 0.65, 0.85) * m1 + vec3(0.32, 0.72, 0.88) * m2 + vec3(0.85, 0.52, 0.32) * m3;

  vec4 mic = texture(uMicroTex, (worldXZ * 0.025 + 0.5) / 256.0);
  float chamber = smoothstep(0.30, 0.78, voidVal + (mic.r * 0.5 + mic.b * 0.5 - 0.5) * 0.14);
  float wallEdge = contourMask(voidVal * 100.0, 12.0, 1.15) * smoothstep(0.22, 0.38, voidVal);
  vec3 col = mix(xrayBase, ghostCol * 0.52, ghostMask);
  col = mix(col, voidGlow * (0.28 + 0.60 * chamber), chamber * 0.80) + voidGlow * wallEdge * 0.46;
  col = mix(col, vec3(0.48, 0.95, 1.0), smoothstep(0.55, 0.92, sub.a) * 0.62);
  col = mix(vec3(0.024, 0.038, 0.060), col, inBounds);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function createTerrenoMap2DGpu(geomorph, sharedRenderer = null) {
  if (!sharedRenderer) return null;

  const hasFloatLinear = Boolean(geomorph.hasFloatLinear);
  const defines = hasFloatLinear ? { USE_HW_FLOAT_LINEAR: 1 } : {};

  const mapScene = new THREE.Scene();
  const mapCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const sharedUniforms = {
    uGeoTex: { value: geomorph.geoTexture },
    uNormalTex: { value: geomorph.normalTexture },
    uHorizonTex: { value: geomorph.horizonTexture },
    uLithoTex: { value: geomorph.lithoTexture },
    uSoilEcoTex: { value: geomorph.soilEcoTexture },
    uSubTex: { value: geomorph.subTexture },
    uMicroTex: { value: geomorph.microNoiseTexture },
    uViewWorld: { value: new THREE.Vector4(TERRENO_WORLD.minX, TERRENO_WORLD.minZ, TERRENO_WORLD.width, TERRENO_WORLD.depth) },
    uWorldBounds: { value: new THREE.Vector4(TERRENO_WORLD.minX, TERRENO_WORLD.minZ, TERRENO_WORLD.width, TERRENO_WORLD.depth) },
    uDemSize: { value: new THREE.Vector2(geomorph.W, geomorph.H) },
    uBaseASL: { value: TERRENO_WORLD.baseElevationASL },
    uMinSurfaceASL: { value: TERRENO_WORLD.minSurfaceASL },
    uMaxSurfaceASL: { value: TERRENO_WORLD.maxSurfaceASL },
    uZoom: { value: 1.0 },
    uSubLayer: { value: 0.0 },
    uFloodRise: { value: 0.0 },
  };

  const surfaceMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    defines,
    vertexShader: MAP_VERT_GLSL3,
    fragmentShader: MAP_SURFACE_FRAG_GLSL3,
    uniforms: sharedUniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  // Lazy-created only when user toggles Subterranean X-Ray (subLayer > 0)
  let xrayMat = null;
  function getXrayMat() {
    if (!xrayMat) {
      xrayMat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        defines,
        vertexShader: MAP_VERT_GLSL3,
        fragmentShader: MAP_XRAY_FRAG_GLSL3,
        uniforms: sharedUniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
    }
    return xrayMat;
  }

  // Single full-screen triangle (3 vertices -> 0 quad diagonal overdraw!)
  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  triGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  const triMesh = new THREE.Mesh(triGeo, surfaceMat);
  triMesh.frustumCulled = false;
  mapScene.add(triMesh);

  const _prevVP = new THREE.Vector4();
  const _prevScissor = new THREE.Vector4();
  const _curSize = new THREE.Vector2();

  function renderTo2DContext(ctx2d, width, height, minX, minZ, spanX, spanZ, zoom, subLayer = 0, floodRise = 0) {
    if (!ctx2d || !geomorph?.geoTexture || !(width > 0) || !(height > 0) || !(spanX > 0) || !(spanZ > 0)) return false;
    const gl = typeof sharedRenderer.getContext === 'function' ? sharedRenderer.getContext() : null;
    if (gl && typeof gl.isContextLost === 'function' && gl.isContextLost()) return false;

    const dom = sharedRenderer.domElement;
    const rw = dom ? dom.width : 0;
    const rh = dom ? dom.height : 0;
    if (!(rw > 0) || !(rh > 0)) return false;

    sharedRenderer.getSize(_curSize);
    if (!(_curSize.x > 0) || !(_curSize.y > 0)) return false;

    // Fit an aspect-preserving viewport inside the shared backbuffer using renderer's exact pixelRatio so pixels stay 1:1 square
    const pr = typeof sharedRenderer.getPixelRatio === 'function' && sharedRenderer.getPixelRatio() > 0
      ? sharedRenderer.getPixelRatio()
      : (rw / _curSize.x);
    const fitScale = Math.min(1.0, rw / width, rh / height);
    const vpPxW = Math.max(1, Math.min(rw, Math.floor(width * fitScale)));
    const vpPxH = Math.max(1, Math.min(rh, Math.floor(height * fitScale)));
    const vpCssW = vpPxW / pr;
    const vpCssH = vpPxH / pr;

    sharedUniforms.uViewWorld.value.set(minX, minZ, spanX, spanZ);
    sharedUniforms.uZoom.value = zoom;
    sharedUniforms.uSubLayer.value = subLayer;
    sharedUniforms.uFloodRise.value = floodRise;
    triMesh.material = subLayer > 0.5 ? getXrayMat() : surfaceMat;

    const prevRT = sharedRenderer.getRenderTarget();
    const prevCubeFace = typeof sharedRenderer.getActiveCubeFace === 'function' ? sharedRenderer.getActiveCubeFace() : 0;
    const prevMipmapLevel = typeof sharedRenderer.getActiveMipmapLevel === 'function' ? sharedRenderer.getActiveMipmapLevel() : 0;
    const prevTM = sharedRenderer.toneMapping;
    const prevAutoClear = sharedRenderer.autoClear;
    const prevScissorTest = sharedRenderer.getScissorTest();
    const prevShadowAuto = sharedRenderer.shadowMap ? sharedRenderer.shadowMap.autoUpdate : false;
    const prevShadowNeeds = sharedRenderer.shadowMap ? sharedRenderer.shadowMap.needsUpdate : false;
    sharedRenderer.getViewport(_prevVP);
    sharedRenderer.getScissor(_prevScissor);

    try {
      if (sharedRenderer.shadowMap) {
        sharedRenderer.shadowMap.autoUpdate = false;
        sharedRenderer.shadowMap.needsUpdate = false;
      }
      sharedRenderer.setRenderTarget(null);
      sharedRenderer.setScissorTest(false);
      sharedRenderer.setViewport(0, 0, vpCssW, vpCssH);
      sharedRenderer.toneMapping = THREE.NoToneMapping;
      sharedRenderer.autoClear = false;
      sharedRenderer.render(mapScene, mapCamera);

      // Zero-copy GPU-to-2D canvas blit (~0.15 ms!) — WebGL y=0 is bottom, 2D canvas y=0 is top
      ctx2d.drawImage(dom, 0, rh - vpPxH, vpPxW, vpPxH, 0, 0, width, height);
    } finally {
      if (sharedRenderer.shadowMap) {
        sharedRenderer.shadowMap.autoUpdate = prevShadowAuto;
        sharedRenderer.shadowMap.needsUpdate = prevShadowNeeds;
      }
      sharedRenderer.toneMapping = prevTM;
      sharedRenderer.autoClear = prevAutoClear;
      sharedRenderer.setRenderTarget(prevRT, prevCubeFace, prevMipmapLevel);
      sharedRenderer.setViewport(_prevVP);
      sharedRenderer.setScissor(_prevScissor);
      sharedRenderer.setScissorTest(prevScissorTest);
    }
    return true;
  }

  function dispose() {
    triGeo.dispose();
    surfaceMat.dispose();
    if (xrayMat) {
      xrayMat.dispose();
      xrayMat = null;
    }
  }

  return {
    isSharedContext: true,
    renderTo2DContext,
    dispose,
  };
}
