/**
 * Single Source of Truth — HYPER-POD X-500 (WHITE MAGLEV) & 60m HIGH-SPEED UNDERGROUND ELEVATOR NETWORK
 *
 * Connects:
 *   1. HOME TERMINAL (Near NARROW-50 House, X = -7.00, Z = -8.50)
 *        -> High-Speed 60m Vertical Linear Elevator (ELV-HYPER-HOME: 24.0 m/s = 86.4 km/h, GL <-> B60F -60.0m)
 *        -> Futuristic Pure-White B60F Underground Maglev Platform
 *   2. SINGLE STRAIGHT ULTRA-HIGH-SPEED MAGLEV TUBE (~29.92 km straight line)
 *        -> Futuristic White Streamlined Walk-In Pod "HYPER-POD X-500"
 *        -> Live Multi-Screen Panoramic Route/Telemetry Monitors inside Cabin
 *        -> Super-Accelerates up to 500 km/h (138.89 m/s) with Futuristic Linear-Motor Audio
 *   3. NULL EREA 100m APPROACH TERMINAL (X = -100.00, Z = 29910.00 — EXACTLY 100.0 m West of NULL EREA Center!)
 *        -> Smooth Regenerative Deceleration & Stop at B60F Underground Platform
 *        -> High-Speed 60m Vertical Linear Elevator (ELV-HYPER-NULL: 24.0 m/s = 86.4 km/h, B60F -60.0m <-> GL)
 *        -> Surface Pavilion + Illuminated Walkway Leading Directly to NULL EREA SILO-40 Apron!
 */

import { NULL_EREA } from './airshipData.js';

export const HYPER_ELEVATOR_SPEC = {
  travelM: 60.0,         // EXACT 60.00 m underground vertical drop!
  maxSpeed: 24.0,        // 24.0 m/s = 86.4 km/h ultra-fast linear traction elevator!
  accel: 12.0,           // 12.0 m/s² crisp futuristic S-curve acceleration/deceleration
  shaftW: 2.80,
  shaftD: 2.80,
  cabW: 2.40,
  cabD: 2.40,
  cabH: 2.70,
  doorW: 1.50,
  doorH: 2.32,
  pavilionH: 4.60,
};

function makeStationSpec(id, code, nameJp, cx, cz) {
  const hw = HYPER_ELEVATOR_SPEC.shaftW * 0.5; // 1.40
  const hd = HYPER_ELEVATOR_SPEC.shaftD * 0.5; // 1.40
  const chw = HYPER_ELEVATOR_SPEC.cabW * 0.5;  // 1.20
  const chd = HYPER_ELEVATOR_SPEC.cabD * 0.5;  // 1.20
  const dhw = HYPER_ELEVATOR_SPEC.doorW * 0.5; // 0.75
  return {
    id,
    code,
    nameJp,
    cx,
    cz,
    shaft: {
      cx,
      cz,
      minX: cx - hw,
      maxX: cx + hw,
      minZ: cz - hd,
      maxZ: cz + hd,
      width: HYPER_ELEVATOR_SPEC.shaftW,
      depth: HYPER_ELEVATOR_SPEC.shaftD,
      travelM: HYPER_ELEVATOR_SPEC.travelM,
    },
    cab: {
      cx,
      cz,
      minX: cx - chw,
      maxX: cx + chw,
      minZ: cz - chd,
      maxZ: cz + chd,
      width: HYPER_ELEVATOR_SPEC.cabW,
      depth: HYPER_ELEVATOR_SPEC.cabD,
      height: HYPER_ELEVATOR_SPEC.cabH,
    },
    // East-facing sliding doors on BOTH GL (surface) and B60F (-60m platform)!
    door: {
      x: cx + hw,
      minZ: cz - dhw,
      maxZ: cz + dhw,
      width: HYPER_ELEVATOR_SPEC.doorW,
      height: HYPER_ELEVATOR_SPEC.doorH,
    },
    // Surface Pure-White Futuristic Pavilion (Open on East face!)
    pavilion: {
      minX: cx - 3.00,
      maxX: cx + 3.40,
      minZ: cz - 3.00,
      maxZ: cz + 3.00,
      height: HYPER_ELEVATOR_SPEC.pavilionH,
    },
    // B60F (-60m) Pure-White Futuristic Underground Maglev Concourse & Platform
    platform: {
      minX: cx + hw,        // +1.40 (flush with elevator East door)
      maxX: cx + 7.60,      // 6.20 m wide futuristic concourse
      minZ: cz - 9.50,
      maxZ: cz + 9.50,      // 19.0 m long station hall
      height: 4.80,
      screenDoorX: cx + 7.60,
      screenDoorMinZ: cz - 1.35,
      screenDoorMaxZ: cz + 1.35,
    },
    // Maglev Track Centerline & Pod Boarding Dock Position (directly East of platform!)
    trackCenterX: cx + 9.40,
    trackCenterZ: cz,
    stops: [
      { floor: 1,   code: 'GL',   labelJp: '地上 0m',      relY: 0.0 },
      { floor: -60, code: 'B60F', labelJp: '地下60m ポッド駅', relY: -60.0 },
    ],
  };
}

// Station 01: Right beside NARROW-50 Home Base (X = -7.0, Z = -8.5 — 10.9m NW of Front Door, zero overlap with House/Annex/Kei/B1F-B4F!)
export const HYPER_HOME_STATION = makeStationSpec(
  'home_b60',
  'ST-01',
  '自宅・地下60m リニア駅 (HOME B60F)',
  -7.00,
  -8.50,
);

// Station 02: EXACTLY 100.0 m West of NULL EREA Center (0.0, 29910.0) on flat southRect apron!
export const HYPER_NULL_STATION = makeStationSpec(
  'null_b60',
  'ST-02',
  'NULL EREA 100m付近・地下60m リニア駅',
  NULL_EREA.originX - 100.0, // -100.00 m -> EXACTLY 100.0 m from NULL EREA center!
  NULL_EREA.originZ,         // 29910.00 m
);

// Single Straight Underground Maglev Corridor connecting HOME B60F <-> NULL EREA 100m B60F
const _dx = HYPER_NULL_STATION.trackCenterX - HYPER_HOME_STATION.trackCenterX; // -93.00 m
const _dz = HYPER_NULL_STATION.trackCenterZ - HYPER_HOME_STATION.trackCenterZ; // +29918.50 m
const _horizDist = Math.hypot(_dx, _dz);

export const HYPER_POD_LINE = {
  id: 'HYPER-LINE-01',
  nameJp: '自宅地下60m ⇄ NULL EREA 100m 超高速リニアポッド線',
  startX: HYPER_HOME_STATION.trackCenterX, // +2.40
  startZ: HYPER_HOME_STATION.trackCenterZ, // -8.50
  endX: HYPER_NULL_STATION.trackCenterX,   // -90.60
  endZ: HYPER_NULL_STATION.trackCenterZ,   // 29910.00
  homeGroundY: -0.18,                      // Matches NARROW-50 compound courtyard level
  homeB60Y: -60.18,                        // EXACTLY -60.00 m below homeGroundY
  dx: _dx,
  dz: _dz,
  horizontalLengthM: _horizDist,           // ~29,918.64 m (~29.92 km)
  dirX: _dx / _horizDist,
  dirZ: _dz / _horizDist,
  // Heading angle around Y for pod mesh (+Z is South toward NULL EREA)
  corridorYaw: Math.atan2(_dx, _dz),
};

// Futuristic Pure-White Streamlined Ultra-High-Speed Maglev Pod Specification (MAX 1,000 km/h!)
export const HYPER_POD = {
  id: 'HYPER-POD-X500',
  code: 'X-1000',
  nameJp: '超高速ホワイト・リニアポッド「X-1000」',
  maxSpeedKmh: 1000.0,                     // MAX 1,000 km/h (Mach 0.81 Vacuum Maglev!)
  maxSpeedMs: 1000.0 / 3.6,                // 277.7778 m/s
  accelMs2: 32.0,                          // ~3.26 G exhilarating futuristic linear-motor acceleration (0->1000 km/h in ~8.5s!)
  decelMs2: 24.0,                          // ~2.45 G smooth regenerative braking (~1,607 m braking zone!)
  skipApproachDistM: 2200.0,               // Cruise-skip lands 2.2 km before arrival so player experiences full 1000->0 km/h regen braking!
  outerLength: 12.40,
  outerWidth: 3.10,
  outerHeight: 2.74,
  // Walkable interior cabin box relative to pod center (cx, floorY, cz)
  cabin: {
    minX: -1.30,
    maxX: 1.30,                            // 2.60 m clear interior width
    minZ: -3.55,
    maxZ: 3.55,                            // 7.10 m clear interior length
    height: 2.36,
    floorOffsetY: 0.16,                    // Slight smooth step up from station platform
  },
  // West-facing synchronized sliding airlock door (faces station platform!)
  door: {
    x: -1.55,
    minZ: -1.10,
    maxZ: 1.10,
    width: 2.20,
    height: 2.18,
  },
};

/**
 * Resolves exact world position (x, y, z) along the straight underground maglev line for t ∈ [0, 1].
 */
export function evalHyperLineWorldPos(t, homeB60Y, nullB60Y) {
  const u = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  return {
    x: HYPER_POD_LINE.startX + (HYPER_POD_LINE.endX - HYPER_POD_LINE.startX) * u,
    y: homeB60Y + (nullB60Y - homeB60Y) * u,
    z: HYPER_POD_LINE.startZ + (HYPER_POD_LINE.endZ - HYPER_POD_LINE.startZ) * u,
  };
}

/**
 * Human-readable regional underground sector label for pod live telemetry monitor.
 */
export function getHyperSectorLabelJp(t) {
  if (t < 0.015) return '自宅地下60m 発着ターミナル (HOME B60F)';
  if (t < 0.08)  return '黒杉渓谷・北西岩盤トンネル区間';
  if (t < 0.22)  return '杉ノ郷西方・深層地下水脈直下';
  if (t < 0.45)  return '中央山稜・花崗岩大断層トンネル';
  if (t < 0.68)  return '南西高原・朱岩台地深部直線路';
  if (t < 0.86)  return '南部大裂谷・アビサル耐圧チューブ橋';
  if (t < 0.985) return 'NULL EREA 接近減速アプローチ区間';
  return 'NULL EREA 100m付近 地下60m駅 (ST-02)';
}
