import { TERRENO_WORLD } from './terreno/terrenoConfig.js';
import { VILLAGE } from './villageData.js';
import { NULL_EREA } from './airshipData.js';

/**
 * Single Source of Truth — Paranormal High-Speed Scenic Craft "null force"
 *
 * A seamless, pure-white ellipsoidal alien craft (presumably left behind by extraterrestrials):
 *  - Smooth ovoid hull sized intimately for 2 people inside (~2.80m W × 2.24m H × 4.40m L)
 *    with a sweeping ~200° curved panoramic viewport following the ellipsoid contour.
 *  - Supports immediate free manual steering & flying at ANY altitude (even right at ground hover
 *    without ascending into the sky!) up to 950 km/h (263.89 m/s), plus optional 2,000 m auto-ascent
 *    (max 100 km/h) and automated Major Scenic Locations hyper-cruise up to 950 km/h!
 */

export const NULL_FORCE = {
  id: 'null_force',
  code: 'NF',
  name: 'null force',
  titleJp: '超常高速飛行物体「null force」',
  subtitleJp: '純白楕円型・二人乗り湾曲パノラマ窓｜地上から自由操縦＆自動絶景案内（最大950km/h）',
  loreJp:
    '継ぎ目も翼も推進機構も一切見当たらない純白の楕円型飛行物体。内部は人二人ほどの静謐な空間と広大な湾曲窓を備え、上空に上がらなくても地上低空から自在にハンドル操縦でき、最大時速950kmの超高速移動および上空2,000m自動上昇（最大100km/h）・主要絶景ロケーション自動案内にも対応する。おそらく宇宙人の忘れ物だ。',

  // Exact Outer Ellipsoid Semi-Axes (Meters)
  // Full outer dimensions: Width 2.80m × Height 2.24m × Length 4.40m
  hull: {
    rx: 1.40,
    ry: 1.12,
    rz: 2.20,
    wallThick: 0.095,
    width: 2.80,
    height: 2.24,
    length: 4.40,
    // Center height of ellipsoid relative to local pose.y (pose.y = bottom contact plane)
    centerLocalY: 1.12,
    // Silent anti-gravity levitation height above ground when parked
    hoverRestClearance: 0.34,
  },

  // Intimate 2-Person Interior Cabin Layout (Origin at Ellipsoid Center; -Z = Forward Nose!)
  cabin: {
    floorRelY: -0.66,      // Relative to ellipsoid center (+0.46m above hull bottom)
    ceilingRelY: 0.96,     // Clear center headroom ~1.62m seated / curved dome
    // Twin side-by-side floating zero-G sculpted seats (2 people!)
    leftSeatRel: { x: -0.47, y: -0.66, z: 0.24 },
    rightSeatRel: { x: 0.47, y: -0.66, z: 0.24 },
    // Seated eye offset relative to ellipsoid center (aligned cleanly with sweeping curved window!)
    eyeRel: { x: -0.45, y: 0.22, z: 0.04 },
    // Forward nose external panoramic camera point (relative to ellipsoid center)
    hoodCamRel: { x: 0.0, y: 0.16, z: -2.38 },
    // Levitating alien star-orb console between the two seats
    orbRel: { x: 0.0, y: -0.22, z: -0.74 },
    // Levitating alien magnetic steering halo directly before the left pilot seat (zero steering column!)
    steerHaloRel: { x: -0.45, y: -0.11, z: -0.56 },
  },

  // Curved Panoramic Window Angular Aperture on the Ellipsoid Surface
  // theta = atan2(x, -z) (0 = straight ahead -Z, ±PI = rear +Z)
  // phi   = polar angle from +Y zenith (0 = top crown, PI/2 = equator, PI = bottom)
  window: {
    halfThetaRad: 1.74,    // ~200° sweeping wrap-around curved panoramic window!
    phiTopCenter: 0.64,    // Graceful overhead curved brow framing the sky
    phiBotCenter: 1.74,    // Sweeping low panoramic sill for unobstructed downward vistas
    cornerSoftness: 0.26,  // Organic smooth alien rounded-elliptical window corners
  },

  // Initial resting pose right in the open flat clearing north of NARROW-50 entrance!
  // (Safe inside compound clearing X∈[-9.6..23.4], Z∈[-11.5..16.5], well clear of KEI-340 & boulders)
  initialPose: {
    cx: -1.80,
    cz: -10.40,
    yaw: 0.26, // Gently angled toward NARROW-50 mossy stepping stones
  },

  // EXACT Flight Envelope Specifications (matching user requests)
  flight: {
    autoAscentTargetAGL: 2000.0,       // Automatic climb target: 2,000 m AGL!
    maxAscentSpeedKmh: 100.0,          // Max vertical climb speed: 100 km/h!
    maxAscentSpeedMs: 100.0 / 3.6,     // 27.7778 m/s
    ascentAccelMs2: 5.8,               // Smooth zero-G vertical ramp to 100 km/h
    ascentBrakeDecelMs2: 3.6,          // Silky S-curve hover stop at 2,000 m

    maxCruiseSpeedKmh: 950.0,          // Max hyper-cruise & free-flight speed: 950 km/h!
    maxCruiseSpeedMs: 950.0 / 3.6,     // 263.8889 m/s
    cruiseAccelMs2: 46.0,              // Supernatural rapid acceleration (0 -> 950 km/h in ~6.2s)
    cruiseBrakeDecelMs2: 28.0,         // Smooth, overshoot-free deceleration into scenic overlook

    maxManualSpeedKmh: 950.0,          // Manual forward flight max speed: 950 km/h!
    maxManualSpeedMs: 950.0 / 3.6,     // 263.8889 m/s
    maxManualReverseKmh: 160.0,        // Manual reverse max speed: 160 km/h
    maxManualReverseMs: 160.0 / 3.6,
    manualLowAccelMs2: 24.0,           // Crisp controllable low-speed acceleration near ground/compound
    manualHighAccelMs2: 56.0,          // Exhilarating hyper-surge acceleration up to 950 km/h
    manualBrakeDecelMs2: 68.0,         // Confident zero-G inertial airbrake from 950 km/h
    manualSteerYawLowRadS: 1.85,       // Agile steering rate at ground/low speed
    manualSteerYawHighRadS: 0.95,      // Stable razor-sharp carving at 950 km/h
    manualClimbSpeedMs: 100.0 / 3.6,   // Up to 100 km/h vertical climb on manual control
    manualDescendSpeedMs: 140.0 / 3.6, // Responsive manual descent

    maxDescentSpeedKmh: 165.0,         // Smooth automated descent speed (~45.8 m/s)
    maxDescentSpeedMs: 165.0 / 3.6,
    descentBrakeDecelMs2: 6.5,

    minTerrainClearanceCruiseM: 340.0, // Minimum terrain clearance during 950 km/h cruise over +4,000m peaks
    minAltitudeAGLHover: 25.0,
    maxAltitudeASL: 7200.0,            // Supports 2,000m AGL even above +4,000m summits!
    boardingSealSec: 0.85,             // Seamless phase-hatch closure before optional auto-ascent
    orbitRadiusM: 170.0,               // Gentle panoramic scenic orbit radius when enabled
    orbitAngularSpeed: 0.085,          // Calm scenic panorama revolution (~74s / full 360°)
  },
};

/**
 * Curated Major Scenic Locations across the 150 km × 200 km TERRENO World.
 * Coordinates are aligned 1:1 with OROGENIC_CHAINS, MOUNTAIN_PEAKS, hero geology formations,
 * emergent water basins, and world landmarks.
 */
export const CURATED_SCENIC_LOCATIONS = [
  {
    id: 'north_alps',
    code: 'ALPS',
    category: 'alpine',
    categoryJp: '高山・氷河',
    nameJp: '北辰槍ヶ岳・1500m級氷河大岩壁',
    subtitleJp: '標高+1,500m級 氷河と花崗岩の天空主稜線',
    guideNoteJp: '主峰・北辰槍ヶ岳の切り立つ氷壁と雲海を眼前に望む天空の特等席です。',
    x: -16250,
    z: -21150,
    focusX: -17600,
    focusZ: -22800,
    viewAGL: 240,
    landX: -16900,
    landZ: -20600,
  },
  {
    id: 'tenryu_hotaka',
    code: 'HOTAKA',
    category: 'alpine',
    categoryJp: '高山・氷河',
    nameJp: '天龍穂高岳・双氷河の頂き',
    subtitleJp: '北東にそびえる標高+1,490m級の白銀連峰',
    guideNoteJp: '双子の氷河カールを刻む天龍穂高岳。晴天時には150×200kmの遠嶺まで一望できます。',
    x: 8450,
    z: -23900,
    focusX: 9600,
    focusZ: -25400,
    viewAGL: 250,
    landX: 8300,
    landZ: -23200,
  },
  {
    id: 'shinonome_volcano',
    code: 'VOLC',
    category: 'volcano',
    categoryJp: '火山・絶壁',
    nameJp: '東雲火山大岳・溶岩断崖帯',
    subtitleJp: '標高+1,440m級 東雲火山弧の巨大成層火山',
    guideNoteJp: '東方の空を圧する成層火山と黒曜溶岩の断崖帯。山麓には地熱蒸気と火山地形が広がります。',
    x: 19900,
    z: -4800,
    focusX: 21800,
    focusZ: -5200,
    viewAGL: 220,
    landX: 19400,
    landZ: -4400,
  },
  {
    id: 'west_escarpment',
    code: 'SCARP',
    category: 'alpine',
    categoryJp: '高山・氷河',
    nameJp: '西嶺大断崖峰・直立傾動絶壁',
    subtitleJp: '80°に直立する巨大断層崖と原生ブナの大海原',
    guideNoteJp: '地殻の傾動が生んだ垂直の西嶺断層崖。深い原生ブナの樹海と雲霧が崖下を覆います。',
    x: -18350,
    z: -2800,
    focusX: -20600,
    focusZ: -4100,
    viewAGL: 210,
    landX: -17800,
    landZ: -1600,
  },
  {
    id: 'south_abyss',
    code: 'ABYSS',
    category: 'abyss',
    categoryJp: '深淵・渓谷',
    nameJp: '南西アビサル大裂谷（最深-800m）',
    subtitleJp: '地表最深-800mの沈降地溝と深部地下縦坑',
    guideNoteJp: '大地が真っ二つに沈み込んだ地表最深-800mのテクトニクス大裂谷。雲霧の底に深淵が広がります。',
    x: -6450,
    z: 20550,
    focusX: -7400,
    focusZ: 21400,
    viewAGL: 310,
    landX: -7260,
    landZ: 21320,
  },
  {
    id: 'seikei_chasm',
    code: 'CHASM',
    category: 'abyss',
    categoryJp: '深淵・渓谷',
    nameJp: '西渓カルスト深淵大峡谷',
    subtitleJp: '標高-660mまで落ち込む石灰岩の垂直峡谷',
    guideNoteJp: '悠久の浸食が穿ったカルスト深淵。切り立つ石灰岩の回廊と地底へ続く裂罅を一望できます。',
    x: -8250,
    z: 7050,
    focusX: -9200,
    focusZ: 7800,
    viewAGL: 240,
    landX: -8820,
    landZ: 7420,
  },
  {
    id: 'double_waterfall',
    code: 'FALLS',
    category: 'water',
    categoryJp: '滝・湖沼',
    nameJp: '二段大瀑布・深淵滝壺峡谷',
    subtitleJp: '翡翠色の滝壺へ落ちる象徴的な二段瀑布',
    guideNoteJp: '深い岩壁から二段に落ちる大瀑布と澄んだ翡翠色の滝壺。水煙と森の緑が織りなす秘境です。',
    x: 1120,
    z: -1340,
    focusX: 1420,
    focusZ: -1680,
    viewAGL: 115,
    landX: 1180,
    landZ: -1290,
  },
  {
    id: 'kurosugi_cenote',
    code: 'CENOTE',
    category: 'abyss',
    categoryJp: '深淵・渓谷',
    nameJp: '黒杉天坑・地下カルスト大縦穴',
    subtitleJp: '地底-980m鍾乳洞回廊へ直結する巨大陥没縦穴',
    guideNoteJp: '森の奥に突如口を開ける巨大な天坑（セノーテ）。真上から地下世界への入口を覗き込めます。',
    x: -560,
    z: 490,
    focusX: -680,
    focusZ: 620,
    viewAGL: 95,
    landX: -640,
    landZ: 540,
  },
  {
    id: 'kurosugi_crag',
    code: 'CRAG',
    category: 'alpine',
    categoryJp: '高山・氷河',
    nameJp: '黒杉大岩壁・絶壁尾根パノラマ',
    subtitleJp: '拠点の西にそびえる切り立つ花崗岩の大岩壁',
    guideNoteJp: 'NARROW-50を見下ろす黒杉西絶壁と多段瀑布帯。原生老杉の海と岩壁の対比が見事です。',
    x: -2050,
    z: -950,
    focusX: -2950,
    focusZ: -680,
    viewAGL: 155,
    landX: -1950,
    landZ: -1020,
  },
  {
    id: 'akaiwa_mesa',
    code: 'MESA',
    category: 'volcano',
    categoryJp: '火山・絶壁',
    nameJp: '朱岩メサ・紅岩ホッグバック連崖',
    subtitleJp: '赤褐色の浸食メサと鋭い断崖尾根のパノラマ',
    guideNoteJp: '南西高地に連なる赤岩のメサとホッグバック地形。朝夕の斜光で岩肌が鮮やかに染まります。',
    x: -11900,
    z: -450,
    focusX: -13600,
    focusZ: -1400,
    viewAGL: 185,
    landX: -11600,
    landZ: -250,
  },
  {
    id: 'east_wetland',
    code: 'MARSH',
    category: 'water',
    categoryJp: '滝・湖沼',
    nameJp: '東水郷・霧の湿原と火山弧',
    subtitleJp: '静かな山間湿原の先に火山断崖帯を望む絶景',
    guideNoteJp: '柔らかな霧が漂う東水郷の大湿原。遠くには東雲火山弧の雄大なシルエットが連なります。',
    x: 10850,
    z: 4850,
    focusX: 14400,
    focusZ: 4600,
    viewAGL: 130,
    landX: 11250,
    landZ: 5000,
  },
  {
    id: 'village',
    code: 'VLG',
    category: 'base',
    categoryJp: '集落・拠点',
    nameJp: '杉ノ郷・河岸段丘の古民家集落',
    subtitleJp: '黒杉川沿いに佇む5軒の古民家と鎮守の社',
    guideNoteJp: '黒杉川の清流と段丘に抱かれた静かな山里「杉ノ郷」。空から5棟の古民家を一望できます。',
    x: VILLAGE.centerX - 85,
    z: VILLAGE.centerZ - 65,
    focusX: VILLAGE.centerX,
    focusZ: VILLAGE.centerZ,
    viewAGL: 78,
    landX: VILLAGE.centerX - 24.5,
    landZ: VILLAGE.centerZ + 7.0,
  },
  {
    id: 'null_erea',
    code: 'SILO',
    category: 'base',
    categoryJp: '集落・拠点',
    nameJp: 'NULL EREA・地下40m飛行船基地',
    subtitleJp: '南端空白地帯 SILO-40 発射エプロン',
    guideNoteJp: '南端30km地点の秘密基地 NULL EREA。44枚可動装甲屋根と飛行船K-11格納サイロが広がります。',
    x: -18,
    z: NULL_EREA.originZ - 72,
    focusX: NULL_EREA.originX,
    focusZ: NULL_EREA.originZ,
    viewAGL: 92,
    landX: -32.0,
    landZ: NULL_EREA.originZ - 14.0,
  },
  {
    id: 'home',
    code: 'HOME',
    category: 'base',
    categoryJp: '集落・拠点',
    nameJp: 'NARROW-50 拠点（自動帰還）',
    subtitleJp: '森の6階建タワー・北玄関前の広場へ帰還',
    guideNoteJp: '黒杉原生林に佇む本拠点 NARROW-50 の北側広場へ帰還しました。',
    x: NULL_FORCE.initialPose.cx,
    z: NULL_FORCE.initialPose.cz,
    focusX: 2.5,
    focusZ: 4.5,
    viewAGL: 0, // Auto-lands cleanly back at home pad!
    autoLandOnArrival: true,
    landX: NULL_FORCE.initialPose.cx,
    landZ: NULL_FORCE.initialPose.cz,
  },
];

/**
 * Builds the live, elevation-verified Major Scenic Locations list, automatically enriching it
 * with the most spectacular emergent Caldera Lake & Alpine Glacial Tarn generated by TERRENO's
 * continuous geology engine!
 */
export function buildNullForceScenicLocations(geomorph) {
  const sampleY = (wx, wz) => {
    if (!geomorph) return 0;
    if (typeof geomorph.getTerrainHeightAt === 'function') return geomorph.getTerrainHeightAt(wx, wz);
    if (typeof geomorph.getHeightAt === 'function') return geomorph.getHeightAt(wx, wz);
    return 0;
  };

  const list = CURATED_SCENIC_LOCATIONS.map((loc) => {
    const fy = sampleY(loc.focusX ?? loc.x, loc.focusZ ?? loc.z);
    const elevASL = Math.round(TERRENO_WORLD.baseElevationASL + fy);
    return {
      ...loc,
      elevASL,
    };
  });

  // Dynamically discover the largest true emergent Caldera Lake & highest Glacial Tarn from geomorph!
  const basins = geomorph?.geologyState?.emergentWaterBasins;
  if (Array.isArray(basins) && basins.length > 0) {
    let bestCaldera = null;
    let bestTarn = null;
    for (let i = 0; i < basins.length; i++) {
      const b = basins[i];
      if (!b || !Number.isFinite(b.cx) || !Number.isFinite(b.cz)) continue;
      const area = (b.spanX || 0) * (b.spanZ || 0);
      const bAsl = TERRENO_WORLD.baseElevationASL + (b.waterY ?? 0);
      if (b.lakeKind === 'caldera') {
        const volBonus = bAsl > 500 ? 1e8 : 0;
        const score = volBonus + area;
        if (!bestCaldera || score > bestCaldera.score) {
          bestCaldera = { b, score };
        }
      } else if (b.lakeKind === 'tarn') {
        const score = (b.waterY || 0) * 180 + Math.sqrt(Math.max(1, area));
        if (!bestTarn || score > bestTarn.score) {
          bestTarn = { b, score };
        }
      }
    }

    const insertIdx = Math.min(7, list.length);
    if (bestCaldera) {
      const b = bestCaldera.b;
      const offset = Math.max(240, Math.min(480, Math.hypot(b.spanX, b.spanZ) * 0.55));
      const elevASL = Math.round(TERRENO_WORLD.baseElevationASL + (b.waterY ?? sampleY(b.cx, b.cz)));
      const isRiftLake = elevASL < 0;
      list.splice(insertIdx, 0, {
        id: 'emergent_caldera_lake',
        code: 'LAKE',
        category: 'water',
        categoryJp: '滝・湖沼',
        nameJp: isRiftLake ? '深淵地溝湖・蒼穹の水鏡' : '大カルデラ火口湖・蒼穹の水鏡',
        subtitleJp: `標高 ${elevASL >= 0 ? '+' : ''}${elevASL}m ${isRiftLake ? '大裂谷の底に湛えられた神秘の碧湖' : '火山カルデラに湛えられた神秘の碧湖'}`,
        guideNoteJp: isRiftLake
          ? '切り立つ地溝帯の底に静かに湛えられた神秘の深淵湖。空と雲を映す深い藍色の水鏡が広がります。'
          : '巨大な火山外輪山に抱かれたカルデラ火口湖。空と雲を映す深い藍色の水鏡が眼下に広がります。',
        x: b.cx - offset * 0.65,
        z: b.cz + offset * 0.75,
        focusX: b.cx,
        focusZ: b.cz,
        viewAGL: 165,
        landX: b.cx - offset * 0.85,
        landZ: b.cz + offset * 0.90,
        elevASL,
      });
    }
    if (bestTarn) {
      const b = bestTarn.b;
      const offset = Math.max(200, Math.min(420, Math.hypot(b.spanX, b.spanZ) * 0.55));
      const elevASL = Math.round(TERRENO_WORLD.baseElevationASL + (b.waterY ?? sampleY(b.cx, b.cz)));
      list.splice(insertIdx + (bestCaldera ? 1 : 0), 0, {
        id: 'emergent_glacial_tarn',
        code: 'TARN',
        category: 'water',
        categoryJp: '滝・湖沼',
        nameJp: '天空氷河湖・ターコイズ圏谷池',
        subtitleJp: `標高 ${elevASL >= 0 ? '+' : ''}${elevASL}m 氷食圏谷に眠る氷河湖`,
        guideNoteJp: '高山帯の氷河カールに形成された透き通るターコイズブルーの氷河湖。静寂の別世界です。',
        x: b.cx + offset * 0.70,
        z: b.cz + offset * 0.70,
        focusX: b.cx,
        focusZ: b.cz,
        viewAGL: 145,
        landX: b.cx + offset * 0.90,
        landZ: b.cz + offset * 0.85,
        elevASL,
      });
    }
  }

  return list;
}
