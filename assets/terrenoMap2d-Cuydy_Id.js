import{T as d,M as gn,k as vn,l as _e,n as Qe,o as to,V as $o,f as Ht,p as yn,C as He,q as Ie,K as Ue,r as Ne,N as eo,s as Mn,E as oo,t as Pe,u as ze,G as Ae}from"./dev-BDMhkLkJ.js";import{aa as wn,ab as bn,V as Ho,r as no,p as Io,ar as Uo,k as Sn,j as No,i as Tn,ac as kn}from"./three-vendor-BBovbAod.js";const _o=`
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,Pn=`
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
uniform float uZoom;            // 0.88 .. 3000.0
uniform float uFloodRise;

in vec2 vUv;
out vec4 outColor;

vec4 sampleDemBicubic(vec2 tc) {
  vec2 i = floor(tc);
  vec2 f = tc - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  // Sigg & Hadwiger 4-Tap Hardware Cubic B-Spline: C2-smooth everywhere with EXACT constant linear-ramp
  // derivatives (ZERO quintic zero-slope shelves, ZERO plaid grid lines, ZERO stairsteps at 3,000x zoom!)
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
  // Take 2x2 max of lake surface plane over surrounding cells (eliminates 117m square shoreline stairsteps & preserves smooth flood expansion without -1e6 sentinel bleed!)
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
  float microH = microRaw * (1.0 - sup) * smoothstep(2.0, 14.0, uZoom);

  float hLocal = hMacro + microH;
  float asl = uBaseASL + hLocal;

  // Artifact-free hybrid gradient: exact C2-bicubic macro gradient + organically weighted micro-relief
  // (eliminates bilinear uMicroTex 17.8m diamond creases at 400x..3,000x ultra-zoom!)
  float dX = max(0.004, abs(dFdx(worldXZ.x)));
  float dZ = max(0.004, abs(dFdy(worldXZ.y)));
  float fullBicubicAmt = smoothstep(14.0, 64.0, uZoom);
  float gxMacSmooth = mix(gxMacro, dFdx(hMacro) / dX, fullBicubicAmt);
  float gzMacSmooth = mix(gzMacro, -dFdy(hMacro) / dZ, fullBicubicAmt);
  float microGradW = smoothstep(3.0, 16.0, uZoom) * mix(0.42, 0.22, smoothstep(80.0, 480.0, uZoom));
  float gx = gxMacSmooth + (dFdx(microH) / dX) * microGradW;
  float gz = gzMacSmooth + (-dFdy(microH) / dZ) * microGradW;
  float slope = length(vec2(gx, gz));

  float logZ = clamp(log2(max(1.0, uZoom)), 0.0, 11.6);
  float exag = mix(2.45, 1.30, logZ * 0.086);
  vec3 N = normalize(vec3(-gx * exag, 1.0, -gz * exag));

  // Swiss Imhof Dual-Directional Oblique Hillshading + Real Cast Mountain Horizon Shadow & Valley AO!
  float sun1 = max(0.0, dot(N, vec3(-0.646, 0.565, -0.514)));
  float sun2 = max(0.0, dot(N, vec3( 0.521, 0.722, -0.456)));
  float castShad = mix(0.76, 1.0, smoothstep(horz.g - 0.05, horz.g + 0.14, 0.42));
  float valleyAO = mix(0.74, 1.04, skyViewAO);
  float shade = clamp((sun1 * 0.86 * castShad + sun2 * 0.24 + 0.28) * valleyAO, 0.40, 1.26);

  // Branchless SwissTopo × GSI 4,800m Hypsometric Palette (-800m Abyss -> Sunken Cloud Forest -> Valley -> Alpine -> +4,000m Glacier!)
  vec3 col = mix(vec3(0.06, 0.16, 0.25), vec3(0.11, 0.29, 0.31), smoothstep(-800.0, -420.0, asl));
  col = mix(col, vec3(0.19, 0.42, 0.30), smoothstep(-420.0, 0.0, asl));
  col = mix(col, vec3(0.30, 0.50, 0.30), smoothstep(0.0, 560.0, asl));
  col = mix(col, vec3(0.52, 0.61, 0.39), smoothstep(560.0, 1380.0, asl));
  col = mix(col, vec3(0.72, 0.68, 0.51), smoothstep(1380.0, 2200.0, asl));
  col = mix(col, vec3(0.61, 0.61, 0.65), smoothstep(2200.0, 2820.0, asl));
  col = mix(col, vec3(0.89, 0.94, 0.99), smoothstep(2820.0, 3420.0, asl));
  col = mix(col, vec3(0.95, 0.98, 1.00), smoothstep(3420.0, 3980.0, asl));

  // 8-Lithology Geological Province Tinting (Volcanic Basalt, Karst Limestone, Red-Ochre Tuff/Sandstone, Peat Bog)
  col = mix(col, vec3(0.28, 0.29, 0.33), litho.r * 0.44);
  col = mix(col, vec3(0.84, 0.82, 0.76), litho.g * 0.38);
  col = mix(col, vec3(0.76, 0.53, 0.34), litho.b * 0.48);
  col = mix(col, vec3(0.17, 0.35, 0.25), litho.a * 0.44);

  // Concave Alpine Talus / Scree Apron Stippling (ガレ場細点描画!)
  float talusMask = smoothstep(0.50, 0.36, curv) * smoothstep(0.36, 0.58, slope) * (1.0 - smoothstep(0.65, 0.88, slope)) * smoothstep(820.0, 1520.0, asl);
  float screeDots = smoothstep(0.62, 0.86, m1.a) * smoothstep(4.0, 32.0, uZoom);
  col = mix(col, mix(vec3(0.58, 0.56, 0.53), vec3(0.26, 0.27, 0.29), screeDots * 0.65), talusMask * 0.68);

  // Exposed Cliff Rock Faces (dark basalt / pale limestone / ochre sandstone / alpine granite)
  float rockMask = smoothstep(0.46, 0.86, slope + (1.0 - eco.r) * 0.35) * (1.0 - smoothstep(2850.0, 3450.0, asl) * 0.70);
  vec3 rockInk = mix(vec3(0.44, 0.45, 0.49), vec3(0.27, 0.28, 0.32), litho.r);
  rockInk = mix(rockInk, vec3(0.68, 0.66, 0.60), litho.g * 0.65);
  rockInk = mix(rockInk, vec3(0.64, 0.44, 0.30), litho.b * 0.65);
  col = mix(col, rockInk, rockMask * 0.76);

  // 6-Belt Forest Canopy Velvet + Zoom-Progressive Top-Down Botanical Tree Crowns (-720m .. +2,500m!)
  float forestMask = smoothstep(0.24, 0.52, eco.r) * canopyDensity * (1.0 - smoothstep(0.45, 0.68, slope)) * (1.0 - smoothstep(2260.0, 2540.0, asl)) * smoothstep(-740.0, -560.0, asl);
  vec3 standTint = mix(vec3(0.76, 0.92, 0.80), vec3(0.98, 0.96, 0.78), eco.a);
  standTint = mix(standTint, vec3(0.66, 0.88, 0.84), smoothstep(-150.0, -580.0, asl) * 0.65);
  standTint = mix(standTint, vec3(0.72, 0.84, 0.82), smoothstep(1550.0, 2150.0, asl));
  // Domain-warped organic top-down tree crown domes with NW sunlit tip & SE shadow pocket at zoom >= 12!
  vec4 crownHi = texture(uMicroTex, (worldXZ * 0.24 + (m0.rg - 0.5) * 4.5 + 0.5) / 256.0);
  float crownZoom = smoothstep(8.0, 48.0, uZoom);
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
  float hatchFreq = mix(0.065, 0.46, smoothstep(4.0, 220.0, uZoom));
  vec2 downDir = vec2(gx, gz) / max(slope, 0.22);
  float alongFall = dot(worldXZ, vec2(-downDir.y, downDir.x));
  float hatchLine = smoothstep(0.50, 0.92, abs(sin(alongFall * hatchFreq + m1.a * 4.2)));
  float crossFract = smoothstep(0.68, 0.95, abs(sin(dot(worldXZ, downDir) * hatchFreq * 0.42 + m0.a * 3.0)));
  col = mix(col, col * 0.48 + vec3(0.04, 0.05, 0.07), cliffAmt * clamp(hatchLine * 0.58 + crossFract * 0.22, 0.0, 0.72));

  // Glacier Crevasse Blue-Ice Hatching on high alpine snowfields (+2,820 m .. +4,100 m)
  float glacMask = smoothstep(2800.0, 3240.0, asl) * smoothstep(0.24, 0.66, slope);
  float crev = smoothstep(0.74, 0.95, abs(sin(dot(worldXZ, downDir) * 0.14 + m1.r * 5.0)));
  col = mix(col, vec3(0.38, 0.70, 0.96), glacMask * crev * 0.52);

  // 3-Tier Adaptive Analytical fwidth() Contours (Index + Intermediate + Flat-Terrain Supplementary!)
  float powStep = exp2(floor(clamp(5.65 - logZ * 0.72, -2.0, 5.65)));
  float minorStep = max(0.25, powStep);
  float majorStep = minorStep * 5.0;
  float suppStep = minorStep * 0.5;
  float flatMask = (1.0 - smoothstep(0.06, 0.17, slope)) * smoothstep(2.5, 16.0, uZoom);
  float cSupp = contourMask(asl, suppStep, 0.55) * flatMask;
  float cMinor = contourMask(asl, minorStep, 0.80);
  float cMajor = contourMask(asl, majorStep, 1.44);
  vec3 contourInk = mix(vec3(0.18, 0.12, 0.08), vec3(0.16, 0.46, 0.74), step(2820.0, asl));
  contourInk = mix(contourInk, vec3(0.10, 0.28, 0.38), step(asl, 0.0));
  col = mix(col, contourInk, clamp(cSupp * 0.14 + cMinor * 0.26 + cMajor * 0.60, 0.0, 0.68));

  // Dendritic Mountain Brooks & Alpine Ravine Streams (extracted from hydraulic flow wetness + concave valleys!)
  float floodT = clamp(uFloodRise / 7.5, 0.0, 1.0);
  float brookFlow = smoothstep(0.56 - floodT * 0.14, 0.88 - floodT * 0.12, wetness) * smoothstep(0.54, 0.38, curv) * (1.0 - step(2780.0, asl) * 0.75);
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
`,zn=`
uniform sampler2D uGeoTex;
uniform sampler2D uSubTex;
uniform sampler2D uMicroTex;
uniform vec4 uViewWorld;
uniform vec4 uWorldBounds;
uniform vec2 uDemSize;
uniform float uBaseASL;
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
  float asl = uBaseASL + hMacro;
  float logZ = clamp(log2(max(1.0, uZoom)), 0.0, 11.6);
  float minorStep = max(1.0, exp2(floor(clamp(5.65 - logZ * 0.72, 0.0, 5.65))));
  float cMinor = contourMask(asl, minorStep, 0.70);
  float cMajor = contourMask(asl, minorStep * 5.0, 1.25);

  vec3 xrayBase = vec3(0.036, 0.062, 0.098) + vec3(0.05, 0.08, 0.11) * clamp((asl + 800.0) / 4800.0, 0.0, 1.0);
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
`;function An(g,u=null){if(!u)return null;const Et=!!g.hasFloatLinear?{USE_HW_FLOAT_LINEAR:1}:{},Mt=new wn,Ot=new bn(-1,1,1,-1,0,1),Tt={uGeoTex:{value:g.geoTexture},uNormalTex:{value:g.normalTexture},uHorizonTex:{value:g.horizonTexture},uLithoTex:{value:g.lithoTexture},uSoilEcoTex:{value:g.soilEcoTexture},uSubTex:{value:g.subTexture},uMicroTex:{value:g.microNoiseTexture},uViewWorld:{value:new no(-3e4,-3e4,6e4,6e4)},uWorldBounds:{value:new no(d.minX,d.minZ,d.width,d.depth)},uDemSize:{value:new Ho(g.W,g.H)},uBaseASL:{value:d.baseElevationASL},uZoom:{value:1},uSubLayer:{value:0},uFloodRise:{value:0}},Dt=new Io({glslVersion:Uo,defines:Et,vertexShader:_o,fragmentShader:Pn,uniforms:Tt,depthTest:!1,depthWrite:!1,toneMapped:!1});let dt=null;function p(){return dt||(dt=new Io({glslVersion:Uo,defines:Et,vertexShader:_o,fragmentShader:zn,uniforms:Tt,depthTest:!1,depthWrite:!1,toneMapped:!1})),dt}const vt=new Sn;vt.setAttribute("position",new No(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3)),vt.setAttribute("uv",new No(new Float32Array([0,0,2,0,0,2]),2));const Ct=new Tn(vt,Dt);Ct.frustumCulled=!1,Mt.add(Ct);const wt=new no,ot=new no,Vt=new Ho;function W(At,kt,bt,Wt,xe,se,ce,Oe,We=0,Ve=0){if(!At||!(g!=null&&g.geoTexture)||!(kt>0)||!(bt>0)||!(se>0)||!(ce>0))return!1;const ue=typeof u.getContext=="function"?u.getContext():null;if(ue&&typeof ue.isContextLost=="function"&&ue.isContextLost())return!1;const h=u.domElement,H=h?h.width:0,I=h?h.height:0;if(!(H>0)||!(I>0)||(u.getSize(Vt),!(Vt.x>0)||!(Vt.y>0)))return!1;const de=typeof u.getPixelRatio=="function"&&u.getPixelRatio()>0?u.getPixelRatio():H/Vt.x,G=Math.min(1,H/kt,I/bt),It=Math.max(1,Math.min(H,Math.floor(kt*G))),et=Math.max(1,Math.min(I,Math.floor(bt*G))),re=It/de,it=et/de;Tt.uViewWorld.value.set(Wt,xe,se,ce),Tt.uZoom.value=Oe,Tt.uSubLayer.value=We,Tt.uFloodRise.value=Ve,Ct.material=We>.5?p():Dt;const Pt=u.getRenderTarget(),io=typeof u.getActiveCubeFace=="function"?u.getActiveCubeFace():0,Yt=typeof u.getActiveMipmapLevel=="function"?u.getActiveMipmapLevel():0,_=u.toneMapping,Ft=u.autoClear,Rt=u.getScissorTest(),Ce=u.shadowMap?u.shadowMap.autoUpdate:!1,Lt=u.shadowMap?u.shadowMap.needsUpdate:!1;u.getViewport(wt),u.getScissor(ot);try{u.shadowMap&&(u.shadowMap.autoUpdate=!1,u.shadowMap.needsUpdate=!1),u.setRenderTarget(null),u.setScissorTest(!1),u.setViewport(0,0,re,it),u.toneMapping=kn,u.autoClear=!1,u.render(Mt,Ot),At.drawImage(h,0,I-et,It,et,0,0,kt,bt)}finally{u.shadowMap&&(u.shadowMap.autoUpdate=Ce,u.shadowMap.needsUpdate=Lt),u.toneMapping=_,u.autoClear=Ft,u.setRenderTarget(Pt,io,Yt),u.setViewport(wt),u.setScissor(ot),u.setScissorTest(Rt)}return!0}function j(){vt.dispose(),Dt.dispose(),dt&&(dt.dispose(),dt=null)}return{isSharedContext:!0,renderTo2DContext:W,dispose:j}}const me=.88,ae=3e3,Oo=[{id:0,labelJp:"地表 (-800m〜+4,000m)",depthTxt:""},{id:1,labelJp:"地下・石灰洞",depthTxt:"深度 -801m〜-1,150m"},{id:2,labelJp:"地下・溶岩洞脈",depthTxt:"深度 -1,150m〜-1,520m"},{id:3,labelJp:"深層・アビサル裂罅",depthTxt:"深度 -1,520m〜-1,900m"}];function Wn(){return vn.map((g,u)=>{const Bt=_e(g.z0),Et=[],Mt=28,Ot=g.len*.78;let Tt=1e9,Dt=-1e9,dt=1e9,p=-1e9;for(let vt=0;vt<=Mt;vt++){const wt=vt/Mt*Ot,ot=Math.sin(wt*.0014+u*2.1)*160+Math.cos(wt*.0036)*52,Vt=-g.dirZ,W=g.dirX,j=Bt.x+g.dirX*wt+Vt*ot,At=g.z0+g.dirZ*wt+W*ot;j<Tt&&(Tt=j),j>Dt&&(Dt=j),At<dt&&(dt=At),At>p&&(p=At),Et.push([j,At])}return{id:g.id,nameJp:g.nameJp,width:Math.max(5.5,g.width*.16),minX:Tt,maxX:Dt,minZ:dt,maxZ:p,pts:Et}})}function Cn(g,u,Bt){if(Math.hypot(g-6,u-2)<60)return"NARROW-50 拠点";if(Math.hypot(g-Ht.centerX,u-Ht.centerZ)<110)return"杉ノ郷 集落";if(Math.abs(g)<200&&Math.abs(u-29910)<120)return"NULL EREA";const Et=_e(u);if(Math.abs(g-Et.x)<Et.halfWidth*2.2)return"黒杉川 渓流";if(Bt<-1350)return"深淵アビサル海溝底";if(Bt<-200)return"深谷雲霧・沈降裂谷帯";if(Bt>3450)return"4000m級極高氷壁帯";if(Bt>2820)return"氷雪・万年雪カール帯";if(Bt>2150)return"高山岩稜・森林限界帯";if(Bt>1480)return"亜高山針葉樹連峰";const Mt=Mn(g,u),Ot=[[Mt.valley,"黒杉渓谷 原生林"],[Mt.hills,"西嶺 断崖連峰"],[Mt.plateau,"北部 ブナ・白樺高地"],[Mt.wetland,"東水郷 湿原"],[Mt.meadow,"南西 朱岩・草原高地"],[Mt.southPlain,"南部 暖温帯照葉樹渓谷"]];return Ot.sort((Tt,Dt)=>Dt[0]-Tt[0]),Ot[0][1]}function So(g){return g>=1e3?`${(g/1e3).toFixed(g%1e3===0?0:1)} km`:g<1?`${Math.round(g*100)} cm`:`${g<10&&g%1!==0?g.toFixed(1):Math.round(g)} m`}function En(g,u={},Bt=null,Et=null,Mt=null,Ot=null){const Tt=Wn(),Dt=gn.map(o=>{const m=typeof g.getTerrainHeightAt=="function"?g.getTerrainHeightAt(o.x,o.z):g.getHeightAt(o.x,o.z);return{...o,elevASL:Math.round(d.baseElevationASL+m)}}).sort((o,m)=>m.elevASL-o.elevASL);let dt=null,p=null,vt=null,Ct=null,wt=null,ot=null,Vt=null,W=null,j="camper",At=[],kt=null,bt=null,Wt=null,xe=null,se=null,ce=null,Oe=1e3,We=-1,Ve="",ue="",h=18,H=0,I=0,de=1,G={x:0,y:0,w:1,h:1},It=!1,et=!0,re=0,it=0;const Pt=[],io=160;let Yt=0,_=null,Ft=0,Rt=0,Ce=null,Lt=null;function ge(o,m){return typeof g.getTerrainHeightAt=="function"?g.getTerrainHeightAt(o,m):g.getHeightAt(o,m)}let fe=!1,ve=0;function lo(){fe||ve||!ee()||(ve=requestAnimationFrame(()=>{ve=0,ee()&&(fe=!0,W&&Ut(W))}))}function ee(){return!!(p&&vt&&Ct&&Ct.isConnected&&vt.clientWidth>0&&vt.clientHeight>0)}function Ye(){Yt&&(cancelAnimationFrame(Yt),Yt=0),ve&&(cancelAnimationFrame(ve),ve=0),ot&&(clearTimeout(ot),ot=null),_=null,Ft=0,Rt=0,Lt=null,Vt&&Vt.clear()}function Vo(){Ye(),wt&&(wt.disconnect(),wt=null),dt&&typeof dt.dispose=="function"&&dt.dispose(),dt=null,jt=null,Le=null,Ze=null,Kt=null,St=null,Ct&&(Ct.innerHTML=""),p=null,vt=null,Ct=null,At=[],kt=null,bt=null,Wt=null,xe=null,se=null,ce=null}let jt=null,Le=null,Ze=null,Kt=null,St=null;function Yo(){return dt||(dt=An(g,Bt)),dt}function Be(o,m,z,y,T,e,b,k,C,E,M,v,F,rt=0){const pt=g.W,K=g.H,Q=g.heights,D=g.normalRGBA,J=g.horizonRGBA,U=g.lithoRGBA,st=g.soilEcoRGBA,t=g.basinWaterY,Xt=g.ecoW||pt,x=g.ecoH||K,w=g.subRGBA,L=g.subW||256,tt=g.subH||256,R=d.minX,ft=d.minZ,ht=1/d.width,q=1/d.depth,l=d.baseElevationASL,i=pt-1,s=K-1,a=Xt-1,n=x-1,f=L-1,c=tt-1,r=1/m,P=1/z,Z=Math.max(.05,Math.min(E*r,M*P)),V=Number.isFinite(rt)?Math.max(0,rt):0,A=Math.min(1,V/7.5),O=Math.min(11.6,Math.max(0,Math.log2(Math.max(1,v)))),$=1/Math.max(.25,Math.pow(2,Math.floor(Math.max(-2,Math.min(5.65,5.65-O*.72))))),nt=$*.2;for(let Y=e;Y<b;Y++){const ct=(C+(Y+.5)*P*M-ft)*q,at=Y*m;if(ct<0||ct>1){const Zt=F>0?4279241222:4279372808;for(let zt=y;zt<T;zt++)o[at+zt]=Zt;continue}const pe=ct*s,Gt=pe|0,he=Gt<s?Gt+1:s,Nt=pe-Gt,X=1-Nt,N=Gt*pt,gt=he*pt,Qt=(ct*n+.5|0)*Xt,je=F>0?(ct*c+.5|0)*L:0;for(let Zt=y;Zt<T;Zt++){const ie=(k+(Zt+.5)*r*E-R)*ht;if(ie<0||ie>1){o[at+Zt]=F>0?4279241222:4279372808;continue}const Co=ie*i,Ee=Co|0,Lo=Ee<i?Ee+1:i,te=Co-Ee,le=1-te,co=N+Ee,ro=N+Lo,fo=gt+Ee,po=gt+Lo,ho=(Q[co]*le+Q[ro]*te)*X+(Q[fo]*le+Q[po]*te)*Nt,yt=l+ho;if(F>0&&w){const S=ie*f+.5|0,$t=je+S<<2,be=(F===1?w[$t]:F===2?w[$t+1]:w[$t+2])*(1/255),Se=w[$t+3]*(1/255),Te=Math.max(0,Math.min(1,(yt+2e3)*(1/6100)));let Xe=10+Te*14,Ge=17+Te*21,$e=27+Te*28;if(be>.16){const _t=Math.min(1,(be-.16)*1.9),xn=F===1?56:F===2?250:184,un=F===1?214:F===2?142:108,dn=F===1?250:F===2?56:250,ke=_t*.85;Xe=Xe*(1-ke)+xn*(.4+.6*_t)*ke,Ge=Ge*(1-ke)+un*(.4+.6*_t)*ke,$e=$e*(1-ke)+dn*(.4+.6*_t)*ke}if(Se>.25){const _t=Math.min(1,(Se-.25)*1.8)*.82;Xe=Xe*(1-_t)+236*_t,Ge=Ge*(1-_t)+250*_t,$e=$e*(1-_t)+255*_t}o[at+Zt]=255<<24|($e|0)<<16|(Ge|0)<<8|(Xe|0);continue}const mo=Math.max(t[co],t[ro],t[fo],t[po]),Zo=mo>-1e4?mo+V*.55:mo;if(Zo>ho){const S=Zo-ho,$t=Math.min(1,S*.032);let Ke=(70*(1-A*.55)+122*A*.55)*(1-$t)+(18*(1-A*.45)+41*A*.45)*$t,be=(182*(1-A*.55)+112*A*.55)*(1-$t)+(68*(1-A*.45)+56*A*.45)*$t,Se=(208*(1-A*.55)+82*A*.55)*(1-$t)+(128*(1-A*.45)+66*A*.45)*$t;const Te=S*.1+65536.5;Math.abs(Te-(Te|0)-.5)<.06&&(Ke+=18,be+=22,Se+=22),o[at+Zt]=255<<24|(Se>255?255:Se|0)<<16|(be>255?255:be|0)<<8|(Ke>255?255:Ke|0);continue}const De=co<<2,xo=ro<<2,uo=fo<<2,go=po<<2,on=(D[De]*le+D[xo]*te)*X+(D[uo]*le+D[go]*te)*Nt,nn=(D[De+1]*le+D[xo+1]*te)*X+(D[uo+1]*le+D[go+1]*te)*Nt,ln=(D[De+2]*le+D[xo+2]*te)*X+(D[uo+2]*le+D[go+2]*te)*Nt,Fe=on*(2/255)-1,Re=nn*(2/255)-1,an=ln*(1/114.75),vo=Math.sqrt(Math.max(.02,1-Fe*Fe-Re*Re)),yo=Qt+(ie*a+.5|0)<<2,sn=J?.76+J[yo+2]*(.28/255):1,cn=(J?J[yo+1]*(1/255):0)>.36?.8:1;let Mo=Fe*-.646+vo*.565+Re*-.514;Mo<0&&(Mo=0);let wo=Fe*.521+vo*.722+Re*-.456;wo<0&&(wo=0);const bo=Math.min(1.26,Math.max(.42,(Mo*.86*cn+wo*.24+.28)*sn));let mt,xt,ut;if(yt<-400){const S=Math.max(0,(yt+800)*.0025);mt=15+S*14,xt=40+S*32,ut=64+S*14}else if(yt<0){const S=(yt+400)*.0025;mt=29+S*18,xt=72+S*34,ut=78+S*2}else if(yt<580){const S=yt*.0017241379310344827;mt=47+S*35,xt=106+S*24,ut=80+S*0}else if(yt<1400){const S=(yt-580)*.0012195121951219512;mt=82+S*62,xt=130+S*34,ut=80+S*26}else if(yt<2200){const S=(yt-1400)*.00125;mt=144+S*44,xt=164+S*14,ut=106+S*34}else if(yt<2820){const S=(yt-2200)*.0016129032258064516;mt=188-S*24,xt=178-S*14,ut=140+S*32}else{const S=Math.min(1,(yt-2820)*.001388888888888889);mt=164+S*80,xt=164+S*86,ut=172+S*82}const rn=st[yo]*(1/255),Bo=Math.min(1,Math.max(0,(an+(1-rn)*.35-.44)*2.1));if(Bo>.02&&yt<3180){const S=Bo*.72;mt=mt*(1-S)+114*S,xt=xt*(1-S)+117*S,ut=ut*(1-S)+125*S}const Eo=U[De]*(1/255);if(Eo>.15){const S=Eo*.38;mt=mt*(1-S)+70*S,xt=xt*(1-S)+72*S,ut=ut*(1-S)+82*S}const Do=U[De+2]*(1/255);if(Do>.15){const S=Do*.42;mt=mt*(1-S)+194*S,xt=xt*(1-S)+136*S,ut=ut*(1-S)+88*S}mt*=bo,xt*=bo,ut*=bo;const Fo=Math.hypot(Fe,Re)/Math.max(.15,vo),Ro=Math.min(.2,Fo*Z*nt*.65),Xo=Math.min(.14,Fo*Z*$*.42),Go=yt*nt+65536.5,fn=Math.abs(Go-(Go|0)-.5);if(Ro>.002&&fn<Ro)mt*=.56,xt*=.52,ut*=.48;else if(Xo>.002){const S=yt*$+65536.5;Math.abs(S-(S|0)-.5)<Xo&&(mt*=.82,xt*=.8,ut*=.78)}const pn=mt>255?255:mt<0?0:mt|0,hn=xt>255?255:xt<0?0:xt|0,mn=ut>255?255:ut<0?0:ut|0;o[at+Zt]=255<<24|mn<<16|hn<<8|pn}}}function Jo(o,m,z,y,T,e,b,k,C,E=0){const M=Math.max(180,Math.min(240,Math.round(m*.25))),v=Math.max(100,Math.min(135,Math.round(z*.25)));(!jt||jt.width!==M||jt.height!==v)&&(jt=document.createElement("canvas"),jt.width=M,jt.height=v,Le=jt.getContext("2d"),Ze=Le.createImageData(M,v),Kt=new Uint32Array(Ze.data.buffer),St=null);let F=!1;if(St&&St.subLayer===C&&Math.abs((St.floodRise||0)-E)<.15&&Math.abs(St.zoom-k)<1e-4&&Math.abs(St.spanX-e)<e*1e-4&&Math.abs(St.spanZ-b)<b*1e-4){const K=Math.round((St.viewMinX-y)/e*M),Q=Math.round((St.viewMinZ-T)/b*v);if(Math.abs(K)<M*.45&&Math.abs(Q)<v*.45){if(K!==0||Q!==0){const D=St.viewMinX-K/M*e,J=St.viewMinZ-Q/v*b,U=new Uint32Array(Kt);for(let Xt=0;Xt<v;Xt++){const x=Xt-Q;if(x<0||x>=v)continue;const w=Xt*M,L=x*M,tt=Math.max(0,K),R=Math.min(M,M+K);R>tt&&Kt.set(U.subarray(L+tt-K,L+R-K),w+tt)}Q>0?Be(Kt,M,v,0,M,0,Q,D,J,e,b,k,C,E):Q<0&&Be(Kt,M,v,0,M,v+Q,v,D,J,e,b,k,C,E);const st=Math.max(0,Q),t=Math.min(v,v+Q);K>0?Be(Kt,M,v,0,K,st,t,D,J,e,b,k,C,E):K<0&&Be(Kt,M,v,M+K,M,st,t,D,J,e,b,k,C,E),Le.putImageData(Ze,0,0),St={viewMinX:D,viewMinZ:J,spanX:e,spanZ:b,zoom:k,subLayer:C,floodRise:E}}F=!0}}F||(Be(Kt,M,v,0,M,0,v,y,T,e,b,k,C,E),Le.putImageData(Ze,0,0),St={viewMinX:y,viewMinZ:T,spanX:e,spanZ:b,zoom:k,subLayer:C,floodRise:E}),o.imageSmoothingEnabled=!0;const rt=(St.viewMinX-y)/e*m,pt=(St.viewMinZ-T)/b*z;o.drawImage(jt,0,0,M,v,rt,pt,m,z)}function oe(){bt&&(bt.classList.toggle("is-active",et),bt.setAttribute("aria-pressed",et?"true":"false"))}function qo(){Wt&&(Wt.classList.toggle("is-active",it>0),Wt.dataset.layer=String(it),Wt.title=Oo[it].labelJp)}function jo(o,m=!0){if(et=!!o,oe(),et&&m&&W){const z=ye(W),y=ne(z.x,z.z,h);Me(h,y.px,y.py)}}function To(o){it=((o|0)%4+4)%4,qo(),W&&Ut(W)}function ye(o){return{x:(o==null?void 0:o.x)??1.5,z:(o==null?void 0:o.z)??3.5}}function ko(o){j=o==="k11"?"k11":o==="armor"?"armor":"camper",At.forEach(m=>{m.classList.toggle("active",m.dataset.vehKey===j)}),u.onChangeAutopilotVehicle&&u.onChangeAutopilotVehicle(j),W&&Ut(W)}function Ko(){if(!p)return;const o=p.width,m=p.height,z=Math.min(o,m)*.94;G={x:(o-z)*.5,y:(m-z)*.5,w:z,h:z}}function B(o,m,z=h,y=H,T=I){const e=(o-d.minX)/d.width,b=(m-d.minZ)/d.depth,k=G.x+e*G.w,C=G.y+b*G.h,E=p.width*.5,M=p.height*.5;return{px:E+(k-E)*z+y,py:M+(C-M)*z+T}}function Je(o,m){if(!p)return null;const z=p.width*.5,y=p.height*.5,T=z+(o-z-H)/h,e=y+(m-y-I)/h,b=(T-G.x)/G.w,k=(e-G.y)/G.h;return b<-.04||b>1.04||k<-.04||k>1.04?null:{x:Math.max(d.playMinX,Math.min(d.playMaxX,d.minX+b*d.width)),z:Math.max(d.playMinZ,Math.min(d.playMaxZ,d.minZ+k*d.depth))}}function ne(o,m,z){if(!p)return{px:0,py:0};const y=(o-d.minX)/d.width,T=(m-d.minZ)/d.depth,e=G.x+y*G.w,b=G.y+T*G.h,k=p.width*.5,C=p.height*.5;return{px:-(e-k)*z,py:-(b-C)*z}}function Po(o=h){return p?{maxPanX:G.w*.52*o+p.width*.22,maxPanY:G.h*.52*o+p.height*.22}:{maxPanX:0,maxPanY:0}}function Jt(){if(h=Math.max(me,Math.min(ae,h)),!p)return;const{maxPanX:o,maxPanY:m}=Po(h);H=Math.max(-o,Math.min(o,H)),I=Math.max(-m,Math.min(m,I))}function qe(){if(Yt||!ee())return;const o=()=>{if(!ee()){Yt=0,_=null,Ft=0,Rt=0;return}let m=!1;if(_){const z=_.zoom/Math.max(.01,h),y=.25;h=h*Math.pow(z,y),H+=(_.panX-H)*y,I+=(_.panY-I)*y,Jt(),Math.abs(Math.log(z))<.0025&&Math.hypot(_.panX-H,_.panY-I)<.7?(h=_.zoom,H=_.panX,I=_.panY,Jt(),_=null):m=!0}else Math.hypot(Ft,Rt)>.35?(H+=Ft,I+=Rt,Ft*=.88,Rt*=.88,Jt(),m=!0):(Ft=0,Rt=0);Lt&&(performance.now()-Lt.t0<950?m=!0:Lt=null),W&&Ut(W),m&&ee()?Yt=requestAnimationFrame(o):Yt=0};Yt=requestAnimationFrame(o)}function Me(o,m,z){Ft=0,Rt=0;const y=Math.max(me,Math.min(ae,o)),{maxPanX:T,maxPanY:e}=Po(y),b=Math.max(-T,Math.min(T,m)),k=Math.max(-e,Math.min(e,z));_={zoom:y,panX:b,panY:k},qe()}function ao(o,m=null,z=null){if(!p)return;const y=_?_.zoom:h,T=_?_.panX:H,e=_?_.panY:I,b=Math.max(me,Math.min(ae,y*o));if(et&&m===null&&W){const M=ye(W),v=ne(M.x,M.z,b);Me(b,v.px,v.py);return}m!==null&&z!==null&&et&&(et=!1,oe());const k=b/y;let C=0,E=0;if(m!==null&&z!==null){const M=p.getBoundingClientRect(),v=p.width/Math.max(1,M.width),F=p.height/Math.max(1,M.height);C=(m-M.left)*v-p.width*.5,E=(z-M.top)*F-p.height*.5}Me(b,C-(C-T)*k,E-(E-e)*k)}function we(o,m,z=45,y=!1){It=!0;const T=Math.max(me,Math.min(ae,z)),e=ne(o,m,T);y?(_=null,h=T,H=e.px,I=e.py,Jt(),W&&Ut(W)):Me(T,e.px,e.py)}function zo(){const o=ye(W);if(!et){et=!0,oe();const z=h<6?28:h;we(o.x,o.z,z);return}re=(re+1)%3;const m=re===0?55:re===1?14:1;re===2?(et=!1,oe(),Me(1,0,0)):we(o.x,o.z,m)}function Qo(){It=!0,et=!1,oe(),Me(1,0,0)}function tn(o,m=null,z=null){It=!0;const y=Math.max(me,Math.min(ae,Number(o)||1));if(m!==null&&z!==null)et=!1,oe(),we(m,z,y,!0);else{if(_=null,h=y,et&&W){const T=ye(W),e=ne(T.x,T.z,y);H=e.px,I=e.py}Jt(),W&&Ut(W)}return Ao()}function Ao(){const o=p?Je(p.width*.5,p.height*.5):{x:0,z:0};return{zoom:Number(h.toFixed(2)),maxZoom:ae,isFollowing:et,subLayer:it,centerX:Math.round((o==null?void 0:o.x)??0),centerZ:Math.round((o==null?void 0:o.z)??0)}}function Wo(o){var m,z,y,T,e,b,k,C,E,M,v,F,rt,pt,K;return[{id:"dyn_camper",code:"RV",kind:"camper",x:((m=o==null?void 0:o.camperPose)==null?void 0:m.cx)??He.initialPose.cx,z:((z=o==null?void 0:o.camperPose)==null?void 0:z.cz)??He.initialPose.cz,yaw:((y=o==null?void 0:o.camperPose)==null?void 0:y.yaw)??He.initialPose.yaw,w:He.width,l:He.length,color:"#fb923c"},{id:"dyn_armor",code:"装甲",kind:"armor",x:((T=o==null?void 0:o.armorPose)==null?void 0:T.cx)??Ie.initialPose.cx,z:((e=o==null?void 0:o.armorPose)==null?void 0:e.cz)??Ie.initialPose.cz,yaw:((b=o==null?void 0:o.armorPose)==null?void 0:b.yaw)??Ie.initialPose.yaw,w:Ie.width,l:Ie.length,color:"#34d399"},{id:"dyn_kei",code:"軽",kind:"kei",x:((k=o==null?void 0:o.keiPose)==null?void 0:k.cx)??Ue.initialPose.cx,z:((C=o==null?void 0:o.keiPose)==null?void 0:C.cz)??Ue.initialPose.cz,yaw:((E=o==null?void 0:o.keiPose)==null?void 0:E.yaw)??Ue.initialPose.yaw,w:Ue.width,l:Ue.length,color:"#facc15"},{id:"dyn_container",code:"箱",kind:"container",x:((M=o==null?void 0:o.containerPose)==null?void 0:M.cx)??Ne.initialPose.cx,z:((v=o==null?void 0:o.containerPose)==null?void 0:v.cz)??Ne.initialPose.cz,yaw:((F=o==null?void 0:o.containerPose)==null?void 0:F.yaw)??Ne.initialPose.yaw,w:Ne.width,l:Ne.length,color:"#a3e635"},{id:"dyn_k11",code:"K-11",kind:"k11",x:((rt=o==null?void 0:o.k11Pose)==null?void 0:rt.cx)??eo.originX,z:((pt=o==null?void 0:o.k11Pose)==null?void 0:pt.cz)??eo.originZ,yaw:((K=o==null?void 0:o.k11Pose)==null?void 0:K.yaw)??0,w:11.6,l:34,color:"#c084fc"}]}function en(o){Ye(),wt&&(wt.disconnect(),wt=null),Ct=o,Ct.innerHTML="";const m=document.createElement("div");m.className="terreno-2d-fullscreen",vt=m,p=document.createElement("canvas"),p.className="terreno-2d-canvas",Bt&&(p.dataset.gpuBackend="webgl2-shared"),m.appendChild(p);const z=document.createElement("div");z.className="map2d-tl-dock";const y=document.createElement("div");y.className="map2d-veh-seg",y.setAttribute("role","radiogroup"),y.setAttribute("aria-label","自律車両選択"),At=[],[{key:"camper",label:"RV",dot:"#fb923c"},{key:"armor",label:"装甲",dot:"#34d399"},{key:"k11",label:"K-11",dot:"#c084fc"}].forEach(x=>{const w=document.createElement("button");w.type="button",w.className=`map2d-seg-btn${x.key===j?" active":""}`,w.dataset.vehKey=x.key,w.innerHTML=`<i class="map2d-seg-dot" style="background:${x.dot}"></i><span>${x.label}</span>`,w.addEventListener("click",L=>{L.stopPropagation(),ko(x.key)}),y.appendChild(w),At.push(w)}),z.appendChild(y),kt=document.createElement("button"),kt.type="button",kt.className="map2d-stop-pill hidden",kt.textContent="停止",kt.setAttribute("aria-label","自動走行停止"),kt.addEventListener("click",x=>{if(x.stopPropagation(),!u.onCancelAutopilot)return;const w=W==null?void 0:W.autopilotRoutes,L=W==null?void 0:W.autopilotPredictions,tt=R=>!!(w!=null&&w[R]&&w[R].length>=2||L!=null&&L[R]&&(L[R].nearPts&&L[R].nearPts.length>=2||L[R].farPts&&L[R].farPts.length>=2));if(tt(j))u.onCancelAutopilot(j);else{const R=["camper","armor","k11"].filter(tt);R.length>0?R.forEach(ft=>u.onCancelAutopilot(ft)):u.onCancelAutopilot(j)}}),z.appendChild(kt),m.appendChild(z);const T=document.createElement("div");T.className="map2d-br-dock",bt=document.createElement("button"),bt.type="button",bt.className=`map2d-dock-btn${et?" is-active":""}`,bt.setAttribute("aria-label","現在地追従"),bt.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>',bt.addEventListener("click",x=>{x.stopPropagation(),u.onZoomTick&&u.onZoomTick(!0),zo()}),Wt=document.createElement("button"),Wt.type="button",Wt.className=`map2d-dock-btn${it>0?" is-active":""}`,Wt.setAttribute("aria-label","地下層切替"),Wt.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>',Wt.addEventListener("click",x=>{x.stopPropagation(),u.onZoomTick&&u.onZoomTick(!0),To((it+1)%4)});const e=document.createElement("button");e.type="button",e.className="map2d-dock-btn",e.setAttribute("aria-label","拡大"),e.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',e.addEventListener("click",x=>{x.stopPropagation(),u.onZoomTick&&u.onZoomTick(!0),ao(2.35)});const b=document.createElement("button");b.type="button",b.className="map2d-dock-btn",b.setAttribute("aria-label","縮小"),b.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',b.addEventListener("click",x=>{x.stopPropagation(),u.onZoomTick&&u.onZoomTick(!1),ao(1/2.35)}),T.appendChild(bt),T.appendChild(Wt),T.appendChild(e),T.appendChild(b),m.appendChild(T);const k=document.createElement("div");k.className="map2d-bl-hud",k.innerHTML=`
      <div class="map2d-scale-row">
        <span class="map2d-north-badge">N</span>
        <div class="map2d-scale-wrap">
          <div class="map2d-scale-bar"></div>
          <span class="map2d-scale-label">1 km</span>
        </div>
      </div>
      <div class="map2d-meta-line">標高 +320 m</div>
    `,se=k.querySelector(".map2d-scale-bar"),xe=k.querySelector(".map2d-scale-label"),ce=k.querySelector(".map2d-meta-line"),m.appendChild(k);const C=parseFloat(o.style.width)||m.clientWidth||window.innerWidth||960,E=parseFloat(o.style.height)||m.clientHeight||window.innerHeight||540;Ct.appendChild(m);const M=(x=0,w=0)=>{if(!p||!vt)return;const L=x||vt.clientWidth,tt=w||vt.clientHeight;if(!(L>0)||!(tt>0)){Ye();return}let R=null;if(It&&p.width>0&&p.height>0&&G.w>1){const i=p.width*.5,s=p.height*.5,a=i-H/h,n=s-I/h,f=(a-G.x)/G.w,c=(n-G.y)/G.h;R={x:d.minX+f*d.width,z:d.minZ+c*d.depth}}const ft=Math.min(2,window.devicePixelRatio||1);de=ft;const ht=Math.max(320,Math.round(L*ft)),q=Math.max(200,Math.round(tt*ft)),l=p.width!==ht||p.height!==q;if(p.width=ht,p.height=q,Ko(),R&&l){const i=ne(R.x,R.z,h);if(H=i.px,I=i.py,_){const s=ne(R.x,R.z,_.zoom);_.panX=s.px,_.panY=s.py}Jt()}lo(),!It&&W?(It=!0,we(W.x??1.5,W.z??3.5,22,!0)):W&&ee()&&Ut(W)};fe=!1,M(C,E),wt=new ResizeObserver(()=>M()),wt.observe(m),lo();const v=new Map;Vt=v;let F=0,rt=!1,pt=0,K={x:0,y:0},Q=0,D=0,J=0,U={x:0,y:0};p.addEventListener("pointerdown",x=>{if(!(x.pointerType==="mouse"&&x.button!==0)){_=null,Ft=0,Rt=0;try{p.setPointerCapture(x.pointerId)}catch{}if(v.set(x.pointerId,{x:x.clientX,y:x.clientY}),v.size===1)F=0,rt=!1,Q=0,D=0;else if(v.size===2){rt=!0,ot&&(clearTimeout(ot),ot=null);const w=Array.from(v.values());pt=Math.hypot(w[1].x-w[0].x,w[1].y-w[0].y),K={x:(w[0].x+w[1].x)*.5,y:(w[0].y+w[1].y)*.5}}}}),p.addEventListener("pointermove",x=>{const w=p.getBoundingClientRect();if(!(w.width>0)||!(w.height>0))return;const L=p.width/w.width,tt=p.height/w.height;if(v.size===0&&x.pointerType==="mouse"){Ce=Je((x.clientX-w.left)*L,(x.clientY-w.top)*tt),W&&so(W);return}if(!v.has(x.pointerId))return;const R=v.get(x.pointerId),ft=x.clientX-R.x,ht=x.clientY-R.y;if(v.set(x.pointerId,{x:x.clientX,y:x.clientY}),v.size===1&&!rt)F+=Math.hypot(ft,ht),F>4&&(ot&&(clearTimeout(ot),ot=null),et&&(et=!1,oe())),H+=ft*L,I+=ht*tt,Q=ft*L,D=ht*tt,Jt(),W&&Ut(W);else if(v.size===2){et&&(et=!1,oe());const q=Array.from(v.values()),l=Math.hypot(q[1].x-q[0].x,q[1].y-q[0].y),i={x:(q[0].x+q[1].x)*.5,y:(q[0].y+q[1].y)*.5};if(pt>8&&l>8){const s=l/pt,a=h;h=Math.max(me,Math.min(ae,h*s));const n=h/a,f=(K.x-w.left)*L-p.width*.5,c=(K.y-w.top)*tt-p.height*.5,r=(i.x-w.left)*L-p.width*.5,P=(i.y-w.top)*tt-p.height*.5;H=r-(f-H)*n,I=P-(c-I)*n,Jt(),W&&Ut(W)}pt=l,K=i}}),p.addEventListener("pointerleave",()=>{Ce=null,W&&so(W)});const st=(x,w)=>{if(!ee()||v.size>0)return;const L=p.getBoundingClientRect();if(!(L.width>0)||!(L.height>0))return;const tt=(x-L.left)/L.width*p.width,R=(w-L.top)/L.height*p.height,ht=18*(p.width/L.width);if(W){const l=[{kind:"home",x:15.6,z:-15},{kind:"null_erea",x:0,z:29910},...Wo(W)];let i=null,s=ht;for(let a=0;a<l.length;a++){const n=l[a];if(n.kind===j)continue;const f=B(n.x,n.z),c=Math.hypot(tt-f.px,R-f.py);c<s&&(s=c,i=n)}if(i&&u.onSelectDynamicTarget){Lt={wx:i.x,wz:i.z,t0:performance.now(),color:j==="k11"?"#c084fc":j==="armor"?"#34d399":"#38bdf8"},qe(),u.onSelectDynamicTarget(i.kind,j);return}}const q=Je(tt,R);q&&u.onSelectWorldPoint&&(Lt={wx:q.x,wz:q.z,t0:performance.now(),color:j==="k11"?"#c084fc":j==="armor"?"#34d399":"#38bdf8"},qe(),u.onSelectWorldPoint(q.x,q.z,j))},t=x=>{if(!v.has(x.pointerId))return;const w=rt,L=v.size===1&&!w&&F<9;if(v.delete(x.pointerId),v.size===0&&(rt=!1),L){const tt=performance.now(),R=tt-J,ft=Math.hypot(x.clientX-U.x,x.clientY-U.y);if(R<280&&ft<30)ot&&(clearTimeout(ot),ot=null),J=0,ao(3,x.clientX,x.clientY);else{J=tt,U={x:x.clientX,y:x.clientY};const ht=x.clientX,q=x.clientY;ot&&clearTimeout(ot),ot=setTimeout(()=>{ot=null,st(ht,q)},210)}}else!w&&v.size===0&&Math.hypot(Q,D)>2.2&&(Ft=Math.max(-42,Math.min(42,Q*.72)),Rt=Math.max(-42,Math.min(42,D*.72)),qe())},Xt=x=>{v.has(x.pointerId)&&(v.delete(x.pointerId),v.size===0&&(rt=!1),ot&&(clearTimeout(ot),ot=null),Q=0,D=0)};p.addEventListener("pointerup",t),p.addEventListener("pointercancel",Xt),p.addEventListener("wheel",x=>{x.preventDefault(),_=null,Ft=0,Rt=0;const w=p.getBoundingClientRect();if(!(w.width>0)||!(w.height>0))return;const L=p.width/w.width,tt=p.height/w.height,R=h,ft=x.deltaMode===1?x.deltaY*32:x.deltaMode===2?x.deltaY*320:x.deltaY,ht=Math.max(-120,Math.min(120,ft)),q=Math.pow(1.0026,-ht);if(h=Math.max(me,Math.min(ae,h*q)),et&&W){const l=ye(W),i=ne(l.x,l.z,h);H=i.px,I=i.py}else{const l=h/R,i=(x.clientX-w.left)*L-p.width*.5,s=(x.clientY-w.top)*tt-p.height*.5;H=i-(i-H)*l,I=s-(s-I)*l}Jt(),W&&Ut(W)},{passive:!1})}function so(o){if(!p||!se||!xe||!ce)return;const m=de,y=G.w*h/d.width/Math.max(1,m),T=[2e4,1e4,5e3,2e3,1e3,500,200,100,50,20,10,5,2,1,.5];let e=Oe;const b=e*y;if(b<38||b>140){e=1e3;for(let U=0;U<T.length;U++){const st=T[U]*y;if(st>=48&&st<=122){e=T[U];break}if(st<48){e=T[Math.max(0,U-1)];break}e=T[U]}Oe=e}const k=Math.round(Math.max(32,Math.min(144,e*y)));k!==We&&(We=k,se.style.width=`${k}px`);const C=So(e);C!==Ve&&(Ve=C,xe.textContent=C);const E=Ce||Je(p.width*.5,p.height*.5)||{x:(o==null?void 0:o.x)??0,z:(o==null?void 0:o.z)??0},M=typeof g.getGeoTelemetryAt=="function"?g.getGeoTelemetryAt(E.x,E.z):null,v=M?M.asl:Math.round(d.baseElevationASL+ge(E.x,E.z)),F=M&&M.biomeJp?M.biomeJp:Cn(E.x,E.z,v),rt=v>=0?"+":"",pt=Ot&&Ot.getState?Ot.getState(v-d.baseElevationASL):null,K=pt?`  •  ${pt.nameJp} ${Math.round(pt.localTempC)}℃`:"",Q=Mt&&Mt.getActiveEcosystemAt&&h>=4?Mt.getActiveEcosystemAt(E.x,E.z):null,D=Q?Q.nearRiver?"  •  川生態20種":Q.nearLake?"  •  湖生態16種":"":"";let J;if(it>0){const U=Oo[it],st=M&&M.lithoJp?`  •  ${M.lithoJp}`:"";J=`${U.labelJp}  •  ${U.depthTxt}  •  地表 ${rt}${v} m${st}`}else if(M){const U=M.landformShortJp&&h>=2?`${F} / ${M.landformShortJp}`:F,st=M.waterDepthM>0?`水面 ${rt}${v+M.waterDepthM} m  •  水深 ${M.waterDepthM} m`:`標高 ${rt}${v} m  •  傾斜 ${M.slopeDeg}°`;J=`${U}  •  ${st}  •  ${M.lithoJp}${D}${K}`}else J=`${F}  •  標高 ${rt}${v} m${K}`;J!==ue&&(ue=J,ce.textContent=J)}function Ut(o){if(W=o,o!=null&&o.selectedAutopilotVehicle&&o.selectedAutopilotVehicle!==j&&(j=o.selectedAutopilotVehicle,At.forEach(l=>{l.classList.toggle("active",l.dataset.vehKey===j)})),!p)return;const m=(o==null?void 0:o.x)??1.5,z=(o==null?void 0:o.z)??3.5;if(Pt.length===0)Pt.push([m,z]);else{const l=Pt[Pt.length-1],i=Math.hypot(m-l[0],z-l[1]);i>400?(Pt.length=0,Pt.push([m,z])):i>=2.5&&(Pt.push([m,z]),Pt.length>io&&Pt.shift())}if(!ee())return;if(lo(),!It&&o){It=!0,we(m,z,22,!0);return}if(et&&!_){const l=ye(o),i=ne(l.x,l.z,h);Math.hypot(i.px-H,i.py-I)>120?(H=i.px,I=i.py):(H+=(i.px-H)*.34,I+=(i.py-I)*.34),Jt()}const y=p.width,T=p.height,e=de,b=G.w*h/d.width,k=(o==null?void 0:o.autopilotRoutes)||null,C=(o==null?void 0:o.autopilotPredictions)||null,E=l=>!!(l&&(l.nearPts&&l.nearPts.length>=2||l.farPts&&l.farPts.length>=2)),M=!!(k&&(k.camper&&k.camper.length>=2||k.armor&&k.armor.length>=2||k.k11&&k.k11.length>=2)||C&&(E(C.camper)||E(C.armor)||E(C.k11))||o!=null&&o.autopilotRoute&&o.autopilotRoute.length>=2);kt&&kt.classList.toggle("hidden",!M);const v=y*.5,F=T*.5,rt=v+(0-v-H)/h,pt=F+(0-F-I)/h,K=v+(y-v-H)/h,Q=F+(T-F-I)/h,D=d.minX+(rt-G.x)/G.w*d.width,J=d.minX+(K-G.x)/G.w*d.width,U=d.minZ+(pt-G.y)/G.h*d.depth,st=d.minZ+(Q-G.y)/G.h*d.depth,t=p.getContext("2d"),Xt=(o==null?void 0:o.floodRise)||0;let x=!1;if(fe){const l=Yo();l&&l.renderTo2DContext&&(x=l.renderTo2DContext(t,y,T,D,U,J-D,st-U,h,it,Xt)!==!1)}x||Jo(t,y,T,D,U,J-D,st-U,h,it,Xt);const w=B(d.minX,d.minZ),L=B(d.maxX,d.maxZ),tt=L.px-w.px,R=L.py-w.py;{const l=[1e4,5e3,2e3,1e3,500,200,100,50,20,10,5,2];let i=1e4;for(let c=0;c<l.length;c++)l[c]*b>=96*e&&(i=l[c]);const s=Math.max(d.minX,Math.floor(D/i)*i),a=Math.min(d.maxX,Math.ceil(J/i)*i),n=Math.max(d.minZ,Math.floor(U/i)*i),f=Math.min(d.maxZ,Math.ceil(st/i)*i);t.save(),t.strokeStyle=it>0?"rgba(125, 211, 252, 0.10)":"rgba(255, 255, 255, 0.08)",t.lineWidth=.65*e,t.beginPath();for(let c=s;c<=a;c+=i){const r=B(c,Math.max(d.minZ,n-i)),P=B(c,Math.min(d.maxZ,f+i));t.moveTo(r.px,r.py),t.lineTo(P.px,P.py)}for(let c=n;c<=f;c+=i){const r=B(Math.max(d.minX,s-i),c),P=B(Math.min(d.maxX,a+i),c);t.moveTo(r.px,r.py),t.lineTo(P.px,P.py)}if(t.stroke(),fe){const c=(r,P,Z)=>{if(r===0)return"0";const V=Math.abs(r),A=r>0?P:Z;return V>=1e3?`${A}${(V/1e3).toFixed(V%1e3===0?0:1)}k`:`${A}${V}`};t.font=`600 ${Math.round(6.6*e)}px ui-monospace, monospace`,t.fillStyle=it>0?"rgba(186, 230, 253, 0.56)":"rgba(241, 245, 249, 0.56)",t.strokeStyle="rgba(6, 11, 18, 0.72)",t.lineWidth=2*e,t.textAlign="center",t.textBaseline="top";for(let r=s;r<=a;r+=i){const P=B(r,U);if(P.px<215*e||P.px>y-48*e)continue;const Z=c(r,"E","W");t.strokeText(Z,P.px,6*e),t.fillText(Z,P.px,6*e)}t.textAlign="left",t.textBaseline="middle";for(let r=n;r<=f;r+=i){const P=B(D,r);if(P.py<68*e||P.py>T-90*e)continue;const Z=c(-r,"N","S");t.strokeText(Z,7*e,P.py),t.fillText(Z,7*e,P.py)}}t.restore()}if(it===0){const l=(o==null?void 0:o.floodRise)||0;t.save(),t.lineCap="round",t.lineJoin="round";for(let a=0;a<Tt.length;a++){const n=Tt[a];if(n.maxX<D-80||n.minX>J+80||n.maxZ<U-80||n.minZ>st+80)continue;const f=n.pts;t.beginPath();for(let r=0;r<f.length;r++){const P=B(f[r][0],f[r][1]);r===0?t.moveTo(P.px,P.py):t.lineTo(P.px,P.py)}const c=Math.max(1*e,n.width*b);t.strokeStyle="rgba(14, 78, 110, 0.52)",t.lineWidth=c+1.4*e,t.stroke(),t.strokeStyle="rgba(72, 188, 226, 0.84)",t.lineWidth=c,t.stroke()}const i=Math.max(d.minZ,U-500),s=Math.min(d.maxZ,st+500);if(s>i){const a=Math.max(4,Math.min(480,(s-i)/48));if(h>=10){const n=[],f=[];for(let c=i;c<=s+a*.5;c+=a){const r=Math.min(s,c),P=_e(r),Z=P.halfWidth+l*11.2;n.push(B(P.x-Z,r)),f.push(B(P.x+Z,r))}if(n.length>=2){t.beginPath(),t.moveTo(n[0].px,n[0].py);for(let c=1;c<n.length;c++)t.lineTo(n[c].px,n[c].py);for(let c=f.length-1;c>=0;c--)t.lineTo(f[c].px,f[c].py);t.closePath(),t.fillStyle=l>.35?"rgba(128, 112, 74, 0.78)":"rgba(48, 168, 208, 0.82)",t.fill(),t.strokeStyle="rgba(15, 74, 104, 0.72)",t.lineWidth=1.2*e,t.stroke()}}else{t.beginPath();let n=!0;for(let c=i;c<=s+a*.5;c+=a){const r=Math.min(s,c),P=_e(r),Z=B(P.x,r);n?(t.moveTo(Z.px,Z.py),n=!1):t.lineTo(Z.px,Z.py)}const f=Math.max(2*e,(54+l*22.4)*b);t.strokeStyle="rgba(14, 72, 102, 0.62)",t.lineWidth=f+1.8*e,t.stroke(),t.strokeStyle=l>.35?"rgba(166, 126, 70, 0.88)":"rgba(62, 186, 224, 0.90)",t.lineWidth=f,t.stroke()}}if(h>=10&&Qe&&Qe.length>0){t.setLineDash([3*e,3*e]),t.strokeStyle="rgba(226, 232, 240, 0.80)",t.lineWidth=1.6*e;for(let a=0;a<Qe.length;a++){const n=Qe[a],f=_e(n.z),c=B(f.x-f.halfWidth*1.15,n.z),r=B(f.x+f.halfWidth*1.15,n.z);if(!(c.px<-40||c.px>y+40||c.py<-40||c.py>T+40)&&(t.beginPath(),t.moveTo(c.px,c.py),t.lineTo(r.px,r.py),t.stroke(),h>=18&&h<320&&n.nameJp)){t.save(),t.setLineDash([]),t.font=`600 ${Math.round(7.4*e)}px sans-serif`,t.textAlign="center",t.textBaseline="bottom",t.lineWidth=2.4*e,t.strokeStyle="rgba(6, 12, 20, 0.86)",t.fillStyle="#e0f2fe";const P=(c.px+r.px)*.5,Z=(c.py+r.py)*.5-4*e;t.strokeText(n.nameJp,P,Z),t.fillText(n.nameJp,P,Z),t.restore()}}t.setLineDash([])}t.restore()}if(to&&to.length>0&&(it>0||h>=2.2)){t.save();for(let l=0;l<to.length;l++){const i=to[l],s=B(i.x,i.z);if(s.px<-50||s.px>y+50||s.py<-50||s.py>T+50)continue;const a=Math.max(4*e,Math.min(18*e,(i.radius||28)*b*.5));if(t.fillStyle="rgba(8, 18, 28, 0.78)",t.strokeStyle=it>0?"#67e8f9":"#38bdf8",t.lineWidth=1.5*e,t.beginPath(),t.arc(s.px,s.py,a,0,Math.PI*2),t.fill(),t.stroke(),it>0||h>=6){t.font=`600 ${Math.round(7.8*e)}px sans-serif`,t.textAlign="center",t.textBaseline="bottom",t.lineWidth=2.6*e,t.strokeStyle="rgba(6, 11, 18, 0.88)",t.fillStyle="#bae6fd";const n=i.targetDepthM??i.maxDepthM??-1500;t.strokeText(`${i.nameJp} (${n}m)`,s.px,s.py-a-3*e),t.fillText(`${i.nameJp} (${n}m)`,s.px,s.py-a-3*e)}}t.restore()}if(h>=10&&it===0){t.save(),t.globalAlpha=Math.min(1,(h-10)/14);const l=(a,n,f,c,r,P,Z=null,V=.5)=>{const A=B(a,n),O=B(f,c),lt=O.px-A.px,$=O.py-A.py;if(!(A.px+lt<-40||A.px>y+40||A.py+$<-40||A.py>T+40)&&(t.fillStyle=r,t.strokeStyle=P,t.lineWidth=Math.max(.9,1.2*e),t.fillRect(A.px,A.py,lt,$),t.strokeRect(A.px,A.py,lt,$),Z&&h>=48&&Math.max(Math.abs(lt),Math.abs($))>24*e)){t.font=`700 ${Math.round(8.2*e)}px sans-serif`,t.textAlign="center",t.textBaseline="middle";const nt=A.px+lt*.5,Y=A.py+$*V;V<0||V>1?(t.lineWidth=2.5*e,t.strokeStyle="rgba(8, 15, 24, 0.86)",t.fillStyle="#e2e8f0",t.strokeText(Z,nt,Y),t.fillText(Z,nt,Y)):(t.fillStyle="#0f172a",t.fillText(Z,nt,Y))}};l(-9.5,-16,23,16,"rgba(226, 222, 212, 0.30)","rgba(148, 163, 184, 0.42)"),l(0,0,5,10,"rgba(248, 250, 252, 0.92)","#0f172a","母屋"),l(oo.shaft.minX,oo.shaft.minZ,oo.shaft.maxX,oo.shaft.maxZ,"rgba(186, 230, 253, 0.90)","#0284c7"),l(Pe.originX,Pe.originZ,Pe.originX+Pe.width,Pe.originZ+Pe.depth,"rgba(241, 245, 249, 0.88)","#334155","別館"),l(ze.originX,ze.originZ,ze.originX+ze.width,ze.originZ+ze.depth,"rgba(226, 232, 240, 0.88)","#475569","倉庫"),l(Ae.originX,Ae.originZ,Ae.originX+Ae.width,Ae.originZ+Ae.depth,"rgba(203, 213, 225, 0.90)","#1e293b","GARAGE",1.12),l(Ht.lane.minX,Ht.lane.minZ,Ht.lane.maxX,Ht.lane.maxZ,"rgba(218, 212, 198, 0.50)","rgba(120, 113, 108, 0.42)"),l(Ht.plaza.minX,Ht.plaza.minZ,Ht.plaza.maxX,Ht.plaza.maxZ,"rgba(228, 222, 208, 0.60)","rgba(120, 113, 108, 0.50)");for(let a=0;a<$o.length;a++){const n=$o[a];l(n.ox,n.oz,n.ox+n.w,n.oz+n.d,"rgba(250, 245, 235, 0.92)","#451a03",n.code)}const i=eo.originX,s=eo.originZ;l(i-48,s-38,i+48,s+38,"rgba(30, 41, 59, 0.72)","rgba(56, 189, 248, 0.85)"),l(i-10,s-21,i+10,s+21,"rgba(14, 165, 233, 0.30)","#38bdf8","SILO-40"),l(i-28,s-3.2,i-22,s+3.2,"rgba(226, 232, 240, 0.85)","#38bdf8"),t.restore()}if(it===0&&h>=160&&Et&&typeof Et.getLocalColliders=="function"){const l=Et.getLocalColliders();if(l&&l.length>0){const i=Math.min(1,(h-160)/140);t.save();let s=0;for(let a=0;a<l.length&&s<220;a++){const n=l[a];if(n.x<D-18||n.x>J+18||n.z<U-18||n.z>st+18)continue;const f=B(n.x,n.z);if(n.kind==="boulder"){const A=Math.max(1.8*e,Math.min(12*e,(n.r||.7)*b));t.fillStyle=`rgba(71, 85, 105, ${(.58*i).toFixed(3)})`,t.strokeStyle=`rgba(15, 23, 42, ${(.68*i).toFixed(3)})`,t.lineWidth=.85*e,t.beginPath();for(let O=0;O<5;O++){const lt=O/5*Math.PI*2+(n.yaw||0),$=A*(.76+.3*((O*37+a)%3)*.5),nt=f.px+Math.cos(lt)*$,Y=f.py+Math.sin(lt)*$;O===0?t.moveTo(nt,Y):t.lineTo(nt,Y)}t.closePath(),t.fill(),t.stroke(),s++;continue}if(n.kind!=="tree")continue;const c=Math.max(1.3*e,(n.r||.32)*b),r=Math.max(c*4.2,Math.min(34*e,(n.r||.32)*8.2*b)),P=n.x*.13+n.z*.19,Z=(A,O,lt)=>{t.beginPath();const $=14;for(let nt=0;nt<=$;nt++){const Y=nt/$*Math.PI*2+P,qt=1+.14*Math.sin(nt*Math.PI)+.08*Math.cos(Y*3+P),ct=A+Math.cos(Y)*lt*qt,at=O+Math.sin(Y)*lt*qt;nt===0?t.moveTo(ct,at):t.lineTo(ct,at)}t.closePath()};Z(f.px+r*.22,f.py+r*.22,r*.94),t.fillStyle=`rgba(6, 14, 10, ${(.22*i).toFixed(3)})`,t.fill(),Z(f.px,f.py,r);const V=t.createRadialGradient(f.px-r*.28,f.py-r*.28,r*.1,f.px,f.py,r*1.15);V.addColorStop(0,`rgba(76, 152, 82, ${(.42*i).toFixed(3)})`),V.addColorStop(.65,`rgba(34, 96, 52, ${(.34*i).toFixed(3)})`),V.addColorStop(1,`rgba(18, 56, 32, ${(.12*i).toFixed(3)})`),t.fillStyle=V,t.fill(),t.strokeStyle=`rgba(116, 192, 124, ${(.28*i).toFixed(3)})`,t.lineWidth=.7*e,t.stroke(),t.fillStyle=`rgba(108, 66, 38, ${(.9*i).toFixed(3)})`,t.strokeStyle=`rgba(24, 14, 8, ${(.78*i).toFixed(3)})`,t.lineWidth=.75*e,t.beginPath(),t.arc(f.px,f.py,c,0,Math.PI*2),t.fill(),t.stroke(),s++}t.restore()}}const ft=[],ht=(l,i,s)=>{for(let a=0;a<ft.length;a++)if(Math.hypot(l-ft[a].x,i-ft[a].y)<s)return!1;return ft.push({x:l,y:i}),!0};if(it===0&&fe){t.save(),t.textAlign="center",t.textBaseline="top";for(let s=0;s<Dt.length;s++){const a=Dt[s];if(h<1.8&&!a.isAbyss&&a.elevASL<1800)continue;const n=B(a.x,a.z);if(!(n.px<-40||n.px>y+40||n.py<-40||n.py>T+40)&&ht(n.px,n.py,72*e)){if(a.isAbyss){const f=4.4*e;t.fillStyle="#0e7490",t.strokeStyle="#cffafe",t.lineWidth=1.2*e,t.beginPath(),t.moveTo(n.px,n.py+f),t.lineTo(n.px+f*.85,n.py-f*.65),t.lineTo(n.px-f*.85,n.py-f*.65),t.closePath(),t.fill(),t.stroke()}else{const f=(a.elevASL>2800?4.8:3.6)*e;t.fillStyle="#0f172a",t.strokeStyle="#ffffff",t.lineWidth=1.25*e,t.beginPath(),t.moveTo(n.px,n.py-f),t.lineTo(n.px+f*.92,n.py+f*.72),t.lineTo(n.px-f*.92,n.py+f*.72),t.closePath(),t.fill(),t.stroke(),t.fillStyle="#f8fafc",t.fillRect(n.px-.8*e,n.py-.2*e,1.6*e,1.6*e)}t.font=`700 ${Math.round(8.6*e)}px sans-serif`,t.lineWidth=2.8*e,t.strokeStyle="rgba(8, 14, 22, 0.86)",t.fillStyle=a.isAbyss?"#a5f3fc":"#f8fafc",t.strokeText(a.nameJp,n.px,n.py+6.5*e),t.fillText(a.nameJp,n.px,n.py+6.5*e),t.font=`600 ${Math.round(7.4*e)}px ui-monospace, monospace`,t.fillStyle=a.isAbyss?"#67e8f9":"#cbd5e1",t.strokeText(`${a.elevASL}m`,n.px,n.py+16.2*e),t.fillText(`${a.elevASL}m`,n.px,n.py+16.2*e)}}const l=g.emergentFeatures||[];if(l.length>0&&h>=1.6&&h<320){t.font=`600 ${Math.round(7.8*e)}px sans-serif`,t.textBaseline="middle",t.lineWidth=2.6*e,t.strokeStyle="rgba(6, 11, 18, 0.88)";const s=(h>=5?74:88)*e;for(let a=0;a<l.length;a++){const n=l[a];if(n.isSubterranean)continue;const f=n.hasLake?1.6:n.hasWaterfall||n.hasHotSpring?2.2:n.radius>=560?2.8:4.2;if(h<f)continue;const c=B(n.x,n.z);if(c.px<-90||c.px>y+90||c.py<-90||c.py>T+90||!ht(c.px,c.py,s))continue;const r=c.py-8.5*e;n.hasWaterfall?(t.strokeStyle="#38bdf8",t.lineWidth=1.3*e,t.beginPath(),t.moveTo(c.px-4.5*e,r-2*e),t.lineTo(c.px+4.5*e,r-2*e),t.moveTo(c.px-3.5*e,r+1*e),t.lineTo(c.px+3.5*e,r+1*e),t.stroke()):n.hasHotSpring?(t.strokeStyle="#fbbf24",t.lineWidth=1.2*e,t.beginPath(),t.arc(c.px,r,3*e,0,Math.PI*2),t.stroke(),t.fillStyle="#fde68a",t.beginPath(),t.arc(c.px,r,1.1*e,0,Math.PI*2),t.fill()):n.kind==="alpine_saddle"||n.kind==="glacial_col_transfluence"||n.kind==="fault_line_wind_gap"?(t.strokeStyle="#e2e8f0",t.lineWidth=1.2*e,t.beginPath(),t.arc(c.px-4*e,r,2.8*e,-.9,.9),t.stroke(),t.beginPath(),t.arc(c.px+4*e,r,2.8*e,Math.PI-.9,Math.PI+.9),t.stroke()):n.hasBogPools&&(t.strokeStyle="#34d399",t.lineWidth=1.1*e,t.beginPath(),t.moveTo(c.px-4*e,r+1.5*e),t.lineTo(c.px+4*e,r+1.5*e),t.moveTo(c.px-2*e,r+1.5*e),t.lineTo(c.px-3*e,r-2.2*e),t.moveTo(c.px,r+1.5*e),t.lineTo(c.px,r-2.8*e),t.moveTo(c.px+2*e,r+1.5*e),t.lineTo(c.px+3*e,r-2.2*e),t.stroke()),t.lineWidth=2.6*e,t.strokeStyle="rgba(6, 11, 18, 0.88)";const P=n.hasLake?"#7dd3fc":n.hasWaterfall?"#38bdf8":n.hasHotSpring?"#fde68a":n.hasBogPools?"#6ee7b7":"#e2e8f0",Z=n.shortJp||n.nameJp;t.fillStyle=P,t.strokeText(Z,c.px,c.py),t.fillText(Z,c.px,c.py)}}if(h>=2.2){const s=Math.min(11.6,Math.max(0,Math.log2(Math.max(1,h)))),n=Math.max(.25,Math.pow(2,Math.floor(Math.max(-2,Math.min(5.65,5.65-s*.72)))))*5,f=Math.abs(n%1)<1e-6?0:Math.abs(n*2%1)<1e-6?1:2,c=165*e/Math.max(1e-4,b),r=Math.max(8,Math.pow(2,Math.ceil(Math.log2(Math.max(8,c))))),P=Math.max(Math.floor(d.minX/r),Math.floor(D/r)-1),Z=Math.min(Math.ceil(d.maxX/r),Math.ceil(J/r)+1),V=Math.max(Math.floor(d.minZ/r),Math.floor(U/r)-1),A=Math.min(Math.ceil(d.maxZ/r),Math.ceil(st/r)+1);t.font=`600 ${Math.round(7.1*e)}px ui-monospace, monospace`,t.textAlign="center",t.textBaseline="middle",t.lineWidth=2.4*e;const O=Math.max(2,Math.min(48,r*.14));for(let lt=V;lt<=A;lt++){const $=(lt+.5)*r;for(let nt=P;nt<=Z;nt++){const Y=(nt+(lt&1?.72:.32))*r;if(Y<d.minX+60||Y>d.maxX-60||$<d.minZ+60||$>d.maxZ-60)continue;const qt=ge(Y,$),ct=d.baseElevationASL+qt,at=Math.round(ct/n)*n,pe=at-ct,Gt=(ge(Y+O,$)-ge(Y-O,$))/(2*O),he=(ge(Y,$+O)-ge(Y,$-O))/(2*O),Nt=Gt*Gt+he*he;if(Nt<25e-5)continue;const X=pe/Nt,N=Gt*X,gt=he*X;if(Math.hypot(N,gt)>r*.4)continue;const je=Y+N,Zt=$+gt,zt=B(je,Zt);if(zt.px<36*e||zt.px>y-44*e||zt.py<36*e||zt.py>T-52*e||!ht(zt.px,zt.py,92*e))continue;const ie=f===0?`${Math.round(at)}`:at.toFixed(f);t.strokeStyle=at>=2820?"rgba(12, 24, 38, 0.76)":"rgba(18, 14, 10, 0.80)",t.fillStyle=at>=2820?"#bae6fd":at<0?"#67e8f9":"#f5e6cc",t.strokeText(ie,zt.px,zt.py),t.fillText(ie,zt.px,zt.py)}}}const i=[{name:"NARROW-50",x:2.5,z:4,accent:"#38bdf8",always:!0,hideHighZoom:!0},{name:"杉ノ郷",x:Ht.centerX,z:Ht.centerZ,accent:"#34d399",always:!0,minZoom:3.5,hideHighZoom:!0},{name:"NULL EREA",x:0,z:29910,accent:"#22d3ee",always:!0,hideHighZoom:!1},...yn.filter(s=>!["home","compound","village","gorge_river","null_erea"].includes(s.id)).map(s=>({name:s.nameJp.split("・")[0],x:s.x,z:s.z,accent:"#fde68a",always:!1,hideHighZoom:!1}))];for(let s=0;s<i.length;s++){const a=i[s];if(a.hideHighZoom&&h>=85||a.minZoom&&h<a.minZoom||!a.always&&h<2.2)continue;const n=B(a.x,a.z);n.px<-60||n.px>y+60||n.py<-40||n.py>T+40||!a.always&&!ht(n.px,n.py,92*e)||(t.fillStyle="rgba(7, 13, 22, 0.78)",t.strokeStyle=a.accent,t.lineWidth=1.4*e,t.beginPath(),t.arc(n.px,n.py,(a.always?4.2:3)*e,0,Math.PI*2),t.fill(),t.stroke(),t.font=`${a.always?800:700} ${Math.round((a.always?9.2:8)*e)}px sans-serif`,t.textBaseline="bottom",t.lineWidth=3*e,t.strokeStyle="rgba(6, 11, 18, 0.88)",t.fillStyle=a.always?"#ffffff":"#f1f5f9",t.strokeText(a.name,n.px,n.py-6.5*e),t.fillText(a.name,n.px,n.py-6.5*e))}t.restore()}const q=(l,i,s,a,n)=>{const f=!!(l&&(l.nearPts&&l.nearPts.length>=2||l.farPts&&l.farPts.length>=2));if(!f&&(!i||i.length<2))return;const c=!!(l&&l.isEmergencyStop),r=!!(l&&l.isPickupMode),P=c?"#ef4444":r?"#10b981":s,Z=c?"rgba(239, 68, 68, 0.34)":r?"rgba(16, 185, 129, 0.34)":a;if(t.save(),t.lineCap="round",t.lineJoin="round",f){const V=l.farPts||[],A=l.nearPts||[],O=l.revPts||[];if(V.length>=2){t.beginPath();for(let X=0;X<V.length;X++){const N=B(V[X][0],V[X][1]);X===0?t.moveTo(N.px,N.py):t.lineTo(N.px,N.py)}t.strokeStyle=Z,t.lineWidth=6.2*e,t.stroke(),t.strokeStyle=P,t.lineWidth=2.4*e,t.setLineDash([7*e,6*e]),t.lineDashOffset=-(performance.now()*.032)*e,t.stroke(),t.setLineDash([])}if(O.length>=2){t.beginPath();for(let X=0;X<O.length;X++){const N=B(O[X][0],O[X][1]);X===0?t.moveTo(N.px,N.py):t.lineTo(N.px,N.py)}t.strokeStyle="#f59e0b",t.lineWidth=2.6*e,t.setLineDash([3*e,4*e]),t.stroke(),t.setLineDash([])}if(A.length>=2){t.beginPath();for(let N=0;N<A.length;N++){const gt=B(A[N][0],A[N][1]);N===0?t.moveTo(gt.px,gt.py):t.lineTo(gt.px,gt.py)}t.strokeStyle=Z,t.lineWidth=10.5*e,t.stroke(),t.strokeStyle=P,t.lineWidth=3.8*e,t.stroke(),t.strokeStyle="rgba(255, 255, 255, 0.88)",t.lineWidth=1.45*e,t.stroke();const X=Math.max(2,Math.floor(A.length/4));for(let N=X;N<A.length-1;N+=X){const gt=B(A[N-1][0],A[N-1][1]),Qt=B(A[N][0],A[N][1]);if(Math.hypot(Qt.px-gt.px,Qt.py-gt.py)<8*e)continue;const Zt=Math.atan2(Qt.py-gt.py,Qt.px-gt.px);t.save(),t.translate(Qt.px,Qt.py),t.rotate(Zt),t.strokeStyle="#ffffff",t.lineWidth=1.6*e,t.beginPath(),t.moveTo(-4.2*e,-3.5*e),t.lineTo(1.8*e,0),t.lineTo(-4.2*e,3.5*e),t.stroke(),t.restore()}}if(l.stopPt){const X=B(l.stopPt[0],l.stopPt[1]);t.fillStyle=c?"#ef4444":"#ffffff",t.strokeStyle=P,t.lineWidth=1.6*e,t.beginPath(),t.arc(X.px,X.py,(c?5.2:3.2)*e,0,Math.PI*2),t.fill(),t.stroke()}if(c||r){const X=A[0];if(X){const N=B(X[0],X[1]),gt=.5+.5*Math.sin(performance.now()*.008);t.strokeStyle=P,t.globalAlpha=.35+.55*gt,t.lineWidth=2.2*e,t.beginPath(),t.arc(N.px,N.py,(12+gt*14)*e,0,Math.PI*2),t.stroke(),t.globalAlpha=1}}const lt=l.goalPt||(V.length?V[V.length-1]:A[A.length-1]),$=B(lt[0],lt[1]);t.fillStyle=P,t.strokeStyle="#ffffff",t.lineWidth=2*e,t.beginPath(),t.arc($.px,$.py,5.8*e,0,Math.PI*2),t.fill(),t.stroke();const nt=Number.isFinite(l.remainingDistM)?Math.max(0,l.remainingDistM):0,Y=Number.isFinite(l.etaSec)?l.etaSec:null,qt=Y===null?"--":(()=>{const X=Math.max(1,Math.round(Y));return X>=60?`${Math.floor(X/60)}m${String(X%60).padStart(2,"0")}s`:`${X}s`})(),at=`${c?"緊急停止 ":r?"送迎中 ":""}${n} ${So(nt)} • ${qt}`;t.font=`700 ${Math.round(8.6*e)}px sans-serif`;const pe=t.measureText(at).width+14*e,Gt=16.5*e,he=$.px-pe*.5,Nt=$.py-12*e-Gt;t.fillStyle="rgba(7, 12, 20, 0.88)",t.strokeStyle=P,t.lineWidth=1.15*e,t.beginPath(),t.roundRect(he,Nt,pe,Gt,8*e),t.fill(),t.stroke(),t.textAlign="center",t.textBaseline="middle",t.fillStyle="#ffffff",t.fillText(at,$.px,Nt+Gt*.5+.5*e)}else{t.beginPath();let V=0;for(let ct=0;ct<i.length;ct++){const at=B(i[ct][0],i[ct][1]);ct===0?t.moveTo(at.px,at.py):(t.lineTo(at.px,at.py),V+=Math.hypot(i[ct][0]-i[ct-1][0],i[ct][1]-i[ct-1][1]))}t.strokeStyle=Z,t.lineWidth=7*e,t.stroke(),t.strokeStyle=P,t.lineWidth=2.8*e,t.stroke();const A=i[i.length-1],O=B(A[0],A[1]);t.fillStyle=P,t.strokeStyle="#ffffff",t.lineWidth=2*e,t.beginPath(),t.arc(O.px,O.py,5.8*e,0,Math.PI*2),t.fill(),t.stroke();const lt=`${n} ${So(V)}`;t.font=`700 ${Math.round(8.6*e)}px sans-serif`;const $=t.measureText(lt).width+12*e,nt=16*e,Y=O.px-$*.5,qt=O.py-12*e-nt;t.fillStyle="rgba(7, 12, 20, 0.84)",t.strokeStyle=P,t.lineWidth=1*e,t.beginPath(),t.roundRect(Y,qt,$,nt,8*e),t.fill(),t.stroke(),t.textAlign="center",t.textBaseline="middle",t.fillStyle="#ffffff",t.fillText(lt,O.px,qt+nt*.5+.5*e)}t.restore()};if(k||C?(q(C==null?void 0:C.camper,k==null?void 0:k.camper,"#38bdf8","rgba(56, 189, 248, 0.28)","RV"),q(C==null?void 0:C.armor,k==null?void 0:k.armor,"#34d399","rgba(52, 211, 153, 0.28)","装甲"),q(C==null?void 0:C.k11,k==null?void 0:k.k11,"#c084fc","rgba(192, 132, 252, 0.28)","K-11")):o!=null&&o.autopilotRoute&&o.autopilotRoute.length>=2&&q(null,o.autopilotRoute,"#38bdf8","rgba(56, 189, 248, 0.28)","目的地"),Lt){const l=(performance.now()-Lt.t0)/950;if(l>=0&&l<1){const i=B(Lt.wx,Lt.wz);t.save(),t.strokeStyle=Lt.color,t.globalAlpha=1-l,t.lineWidth=2*e,t.beginPath(),t.arc(i.px,i.py,(8+l*32)*e,0,Math.PI*2),t.stroke(),t.restore()}}if(Pt.length>=2){t.save(),t.lineCap="round",t.lineJoin="round",t.strokeStyle="rgba(56, 189, 248, 0.52)",t.lineWidth=2.2*e,t.beginPath();for(let l=0;l<Pt.length;l++){const i=B(Pt[l][0],Pt[l][1]);l===0?t.moveTo(i.px,i.py):t.lineTo(i.px,i.py)}t.stroke(),t.restore()}{const l=Wo(o);t.save();for(let i=0;i<l.length;i++){const s=l[i],a=B(s.x,s.z),n=Math.max(48*e,Math.max(s.w,s.l)*b*.75);if(a.px<-n||a.px>y+n||a.py<-n||a.py>T+n)continue;const f=s.kind===j;if(s.kind==="k11"){t.save(),t.translate(a.px,a.py),t.rotate(-s.yaw);const c=Math.max(9.6*e,s.w*b),r=Math.max(17*e,s.l*b);t.fillStyle=s.color,t.strokeStyle=f?"#ffffff":"#e2e8f0",t.lineWidth=(f?1.8:1.4)*e,t.beginPath(),t.moveTo(0,-r*.52),t.lineTo(c*.5,r*.12),t.lineTo(0,r*.48),t.lineTo(-c*.5,r*.12),t.closePath(),t.fill(),t.stroke(),t.restore(),h>=14&&(t.font=`700 ${Math.round(8*e)}px sans-serif`,t.textAlign="center",t.textBaseline="top",t.lineWidth=2.5*e,t.strokeStyle="rgba(7, 12, 20, 0.88)",t.fillStyle="#ffffff",t.strokeText(s.code,a.px,a.py+Math.max(9*e,r*.52+3*e)),t.fillText(s.code,a.px,a.py+Math.max(9*e,r*.52+3*e)));continue}if(h>=65){const c=Math.max(4*e,s.w*b),r=Math.max(7*e,s.l*b);t.save(),t.translate(a.px,a.py),t.rotate(-s.yaw),t.fillStyle=s.color,t.strokeStyle=f?"#ffffff":"#0f172a",t.lineWidth=(f?2:1.3)*e,t.beginPath(),t.roundRect(-c*.5,-r*.5,c,r,Math.min(c*.25,3*e)),t.fill(),t.stroke(),t.fillStyle="rgba(15, 23, 42, 0.55)",t.fillRect(-c*.36,-r*.38,c*.72,r*.16),t.restore()}else t.fillStyle=s.color,t.strokeStyle=f?"#ffffff":"#071018",t.lineWidth=(f?2:1.3)*e,t.beginPath(),t.arc(a.px,a.py,(f?5.4:4.2)*e,0,Math.PI*2),t.fill(),t.stroke();h>=14&&(t.font=`700 ${Math.round(8*e)}px sans-serif`,t.textAlign="center",t.textBaseline="top",t.lineWidth=2.5*e,t.strokeStyle="rgba(7, 12, 20, 0.88)",t.fillStyle="#ffffff",t.strokeText(s.code,a.px,a.py+7*e),t.fillText(s.code,a.px,a.py+7*e))}t.restore()}{const l=(o==null?void 0:o.yaw)??0,i=B(m,z);t.save();const s=Math.atan2(-Math.cos(l),-Math.sin(l)),a=.5,n=60*e,f=t.createRadialGradient(i.px,i.py,4*e,i.px,i.py,n);f.addColorStop(0,"rgba(56, 189, 248, 0.72)"),f.addColorStop(.45,"rgba(56, 189, 248, 0.34)"),f.addColorStop(.82,"rgba(125, 211, 252, 0.12)"),f.addColorStop(1,"rgba(56, 189, 248, 0.0)"),t.fillStyle=f,t.beginPath(),t.moveTo(i.px,i.py),t.arc(i.px,i.py,n,s-a,s+a),t.closePath(),t.fill(),t.strokeStyle="rgba(186, 230, 253, 0.62)",t.lineWidth=1.15*e,t.beginPath(),t.moveTo(i.px+Math.cos(s-a)*9*e,i.py+Math.sin(s-a)*9*e),t.lineTo(i.px+Math.cos(s-a)*(n*.88),i.py+Math.sin(s-a)*(n*.88)),t.moveTo(i.px+Math.cos(s+a)*9*e,i.py+Math.sin(s+a)*9*e),t.lineTo(i.px+Math.cos(s+a)*(n*.88),i.py+Math.sin(s+a)*(n*.88)),t.stroke(),t.strokeStyle="rgba(224, 242, 254, 0.76)",t.lineWidth=1.25*e,t.setLineDash([3.5*e,3.5*e]),t.beginPath(),t.moveTo(i.px+Math.cos(s)*14*e,i.py+Math.sin(s)*14*e),t.lineTo(i.px+Math.cos(s)*(n*.94),i.py+Math.sin(s)*(n*.94)),t.stroke(),t.setLineDash([]),t.translate(i.px,i.py),t.rotate(s),t.fillStyle="rgba(4, 10, 20, 0.62)",t.beginPath(),t.arc(0,0,12.2*e,0,Math.PI*2),t.fill(),t.beginPath(),t.moveTo(12.5*e,0),t.lineTo(-7.2*e,-7.8*e),t.lineTo(-3.4*e,0),t.lineTo(-7.2*e,7.8*e),t.closePath(),t.fillStyle="#0ea5e9",t.strokeStyle="#ffffff",t.lineWidth=2.2*e,t.lineJoin="round",t.fill(),t.stroke(),t.fillStyle="#e0f2fe",t.beginPath(),t.arc(3.2*e,0,1.8*e,0,Math.PI*2),t.fill(),t.restore()}t.strokeStyle="rgba(148, 184, 214, 0.28)",t.lineWidth=1*e,t.strokeRect(w.px,w.py,tt,R),so(o)}return{mount:en,render:Ut,pause:Ye,dispose:Vo,enableGpuNow:()=>{fe=!0},resetView:Qo,focusOnWorld:we,cycleFocus:zo,setView:tn,getViewState:Ao,setFollowMode:jo,isFollowMode:()=>et,setSubLayer:To,getSubLayer:()=>it,setSelectedVehicle:ko,getSelectedVehicle:()=>j}}export{En as createTerrenoMap2D};
