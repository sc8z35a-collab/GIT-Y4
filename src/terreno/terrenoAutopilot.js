import { TERRENO_WORLD, NATURAL_FORDS, SUBTERRANEAN_PORTALS, evalMainRiver, evalFordFactor } from './terrenoConfig.js';
import { NULL_EREA } from '../airshipData.js';
import { VILLAGE_HOUSES } from '../villageData.js';
import { createNeuralDrivePolicy } from './neuralDrivePolicy.js';
import { createTerrenoLocalPlanner } from './terrenoLocalPlanner.js';

/**
 * TERRENO APEX-DRIVE v4.0 Autonomous Navigation Computer (60 km × 60 km, 21 Roads):
 *   - LAYER 1: Exact 21-Road Catmull-Rom Topology Graph A* (0mm corner-cutting -> 100% tree-free road corridors!)
 *              + 240×240 High-Speed Terrain Cost A* for Off-Road Connectors & Storm Landslide Avoidance
 *   - LAYER 2: Real-Time 1.25m Local C-Space + Signed Clearance Field A* Planner (`terrenoLocalPlanner.js`)
 *   - LAYER 3: 19-Candidate MPPI/DWA Kinematic Rollout Optimizer + 360° 32-Ray LiDAR + Smart K-Turn FSM
 *   - LAYER 4: Shielded Neural Residual Policy (`neuralDrivePolicy.js`) compatible with Google Colab Pro L4 GPU RL!
 */

// 31 Curated Scenic Countryside Waypoints across the 60 km × 60 km 21-Road Network + NULL EREA
export const AUTOPILOT_WAYPOINTS = [
  { id: 'wp01', num: '01', nameJp: '最北白樺パノラマ',   x:  -1200, z: -24200 },
  { id: 'wp02', num: '02', nameJp: '北西丘陵ループ北',   x: -11800, z: -22800 },
  { id: 'wp03', num: '03', nameJp: '北西森林十字路',     x: -17200, z: -16500 },
  { id: 'wp04', num: '04', nameJp: '北部台地中央口',     x:    420, z: -16500 },
  { id: 'wp05', num: '05', nameJp: '北東ブナ林分岐',     x:  17800, z: -16300 },
  { id: 'wp06', num: '06', nameJp: '最北東湖畔入口',     x:  25000, z: -24400 },
  { id: 'wp07', num: '07', nameJp: '最西牧野北口',       x: -25600, z: -12400 },
  { id: 'wp08', num: '08', nameJp: '白樺北西合流点',     x:  -8600, z: -11600 },
  { id: 'wp09', num: '09', nameJp: '中央環状北ゲート',   x:    220, z:  -8600 },
  { id: 'wp10', num: '10', nameJp: '北東広葉樹林道',     x:   9200, z: -13800 },
  { id: 'wp11', num: '11', nameJp: '西丘陵パノラマ口',   x: -17500, z:   -380 },
  { id: 'wp12', num: '12', nameJp: '環状西テラス',       x:  -9400, z:   -620 },
  { id: 'wp13', num: '13', nameJp: '車庫前広場',         x:     15.6, z:  -18.0 },
  { id: 'wp14', num: '14', nameJp: '黒杉川・清流口',     x:    -55, z:   -420 },
  { id: 'wp15', num: '15', nameJp: '杉ノ郷集落(5棟)',    x:    788, z:   1280 },
  { id: 'wp16', num: '16', nameJp: '東岸せせらぎ原',     x:   4400, z:   1600 },
  { id: 'wp17', num: '17', nameJp: '環状東ミスト入口',   x:   9600, z:   -320 },
  { id: 'wp18', num: '18', nameJp: '東水郷・湿原連絡口', x:  17200, z:   4800 },
  { id: 'wp19', num: '19', nameJp: '最東葦原レイク',     x:  26500, z:   6800 },
  { id: 'wp20', num: '20', nameJp: '最西草原連絡口',     x: -26600, z:   6400 },
  { id: 'wp21', num: '21', nameJp: '西丘陵草原口',       x: -16800, z:   4600 },
  { id: 'wp22', num: '22', nameJp: '西岸リバーサイド',   x:  -3800, z:   6800 },
  { id: 'wp23', num: '23', nameJp: '中央環状南分岐',     x:   -920, z:   9200 },
  { id: 'wp24', num: '24', nameJp: '南西ススキ大草原',   x: -13200, z:  14200 },
  { id: 'wp25', num: '25', nameJp: '南部草原中央交点',   x:  -1280, z:  14800 },
  { id: 'wp26', num: '26', nameJp: '南東水辺ループ口',   x:  11800, z:  15200 },
  { id: 'wp27', num: '27', nameJp: '南東湿原パノラマ',   x:  17800, z:  14700 },
  { id: 'wp28', num: '28', nameJp: '最南西松原入口',     x: -17400, z:  14900 },
  { id: 'wp29', num: '29', nameJp: '南部沖積松原口',     x:    640, z:  24200 },
  { id: 'wp30', num: '30', nameJp: '南東松原平原',       x:  13600, z:  24600 },
  { id: 'wp31', num: 'NL', nameJp: 'NULL EREA (K-11基地)', x:   28, z:  29910 },
  { id: 'wp32', num: 'FN', nameJp: '極北氷冠山麓',       x: -24000, z: -76000 },
  { id: 'wp33', num: 'FW', nameJp: '極西断層連峰口',     x: -54000, z:  12000 },
  { id: 'wp34', num: 'FE', nameJp: '極東外輪火山口',     x:  56000, z: -22000 },
  { id: 'wp35', num: 'FS', nameJp: '最南極光アルプス口', x:  18000, z:  82000 },
];

export const DYNAMIC_TARGETS = [
  { id: 'dyn_home',      code: '自宅', kind: 'home' },
  { id: 'dyn_null',      code: 'NULL', kind: 'null_erea' },
  { id: 'dyn_k11',       code: 'K-11', kind: 'k11' },
  { id: 'dyn_kei',       code: '軽',   kind: 'kei' },
  { id: 'dyn_container', code: '箱',   kind: 'container' },
  { id: 'dyn_camper',    code: 'RV',   kind: 'camper' },
  { id: 'dyn_armor',     code: '装甲', kind: 'armor' },
];

const GRID_W = 240;
const GRID_H = 320;
const CELL_W = TERRENO_WORLD.width / (GRID_W - 1);
const CELL_H = TERRENO_WORLD.depth / (GRID_H - 1);

function worldToGrid(wx, wz) {
  const gx = Math.max(0, Math.min(GRID_W - 1, Math.round(((wx - TERRENO_WORLD.minX) / TERRENO_WORLD.width) * (GRID_W - 1))));
  const gz = Math.max(0, Math.min(GRID_H - 1, Math.round(((wz - TERRENO_WORLD.minZ) / TERRENO_WORLD.depth) * (GRID_H - 1))));
  return [gx, gz];
}

function gridToWorld(gx, gz) {
  return [
    TERRENO_WORLD.minX + (gx / (GRID_W - 1)) * TERRENO_WORLD.width,
    TERRENO_WORLD.minZ + (gz / (GRID_H - 1)) * TERRENO_WORLD.depth,
  ];
}

// Fast Binary Min-Heap for sub-10ms A* search
class MinHeap {
  constructor() {
    this.nodes = [];
    this.scores = [];
  }
  push(node, score) {
    this.nodes.push(node);
    this.scores.push(score);
    let i = this.nodes.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.scores[p] <= this.scores[i]) break;
      const tn = this.nodes[p]; this.nodes[p] = this.nodes[i]; this.nodes[i] = tn;
      const ts = this.scores[p]; this.scores[p] = this.scores[i]; this.scores[i] = ts;
      i = p;
    }
  }
  pop() {
    const top = this.nodes[0];
    const lastN = this.nodes.pop();
    const lastS = this.scores.pop();
    if (this.nodes.length > 0) {
      this.nodes[0] = lastN;
      this.scores[0] = lastS;
      let i = 0;
      const len = this.nodes.length;
      while (true) {
        let s = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < len && this.scores[l] < this.scores[s]) s = l;
        if (r < len && this.scores[r] < this.scores[s]) s = r;
        if (s === i) break;
        const tn = this.nodes[i]; this.nodes[i] = this.nodes[s]; this.nodes[s] = tn;
        const ts = this.scores[i]; this.scores[i] = this.scores[s]; this.scores[s] = ts;
        i = s;
      }
    }
    return top;
  }
  get size() { return this.nodes.length; }
}

const DEFAULT_VEHICLE_PROFILES = {
  kei: {
    maxSpeed: 38.0,
    minSpeed: 3.8,
    lookaheadMin: 8.5,
    lookaheadMax: 24.0,
    steerGain: 2.20,
    arriveDist: 3.8,
  },
  camper: {
    maxSpeed: 36.0,
    minSpeed: 3.6,
    lookaheadMin: 11.5,
    lookaheadMax: 30.0,
    steerGain: 2.05,
    arriveDist: 4.5,
  },
  armor: {
    maxSpeed: 33.0,
    minSpeed: 3.4,
    lookaheadMin: 15.0,
    lookaheadMax: 38.0,
    steerGain: 1.85,
    arriveDist: 5.5,
  },
};

export function createTerrenoAutopilot(geomorph, storm) {
  const neuralPolicy = createNeuralDrivePolicy();
  const localPlanner = createTerrenoLocalPlanner(geomorph, storm, neuralPolicy);

  let baseCostGrid = null;
  let roadGraph = null;

  function isOnNaturalFord(wx, wz, extraMargin = 0.0) {
    const f = evalFordFactor(wz);
    if (f > 0.25) {
      const rv = evalMainRiver(wz);
      if (Math.abs(wx - rv.x) <= rv.halfWidth * 1.45 + extraMargin) return true;
    }
    if (extraMargin > 0.0) {
      for (let i = 0; i < NATURAL_FORDS.length; i++) {
        const nf = NATURAL_FORDS[i];
        if (Math.abs(wz - nf.z) <= nf.halfLen + extraMargin) {
          const rv = evalMainRiver(wz);
          if (Math.abs(wx - rv.x) <= rv.halfWidth * 1.5 + extraMargin) return true;
        }
      }
    }
    return false;
  }

  function isNearSubterraneanPortal(wx, wz, margin = 12.0) {
    for (let i = 0; i < SUBTERRANEAN_PORTALS.length; i++) {
      const p = SUBTERRANEAN_PORTALS[i];
      if (Math.hypot(wx - p.x, wz - p.z) < p.radius * 0.98 + margin) return true;
    }
    return false;
  }

  function isInsideFlatSettlement(wx, wz) {
    return (
      Math.hypot(wx - TERRENO_WORLD.compoundCenterX, wz - TERRENO_WORLD.compoundCenterZ) < TERRENO_WORLD.compoundFlatRadius ||
      Math.hypot(wx - TERRENO_WORLD.villageCenterX, wz - TERRENO_WORLD.villageCenterZ) < TERRENO_WORLD.villageFlatRadius
    );
  }

  /**
   * Detects whether a macro A* grid edge `(ax,az)->(bx,bz)` leaps across the Kurosugi River
   * away from any road bridge or passable natural ford (prevents 251m cells from jumping over the river!).
   */
  function edgeCrossesUnfordableRiver(ax, az, bx, bz, floodRise = 0.0, maxFordDepth = 1.05) {
    const rvA = evalMainRiver(az);
    const rvB = evalMainRiver(bz);
    const sA = ax - rvA.x;
    const sB = bx - rvB.x;
    const crossSign = (sA <= 0 && sB >= 0) || (sA >= 0 && sB <= 0);
    const midX = (ax + bx) * 0.5;
    const midZ = (az + bz) * 0.5;
    const rvM = evalMainRiver(midZ);
    const nearMid = Math.abs(midX - rvM.x) < rvM.halfWidth * 1.15;
    if (!crossSign && !nearMid) return false;

    // Exact crossing Z interpolation where segment crosses rv.x
    const denom = (sA - sB);
    const u = Math.abs(denom) > 1e-4 ? Math.max(0.0, Math.min(1.0, sA / denom)) : 0.5;
    const cx = ax + (bx - ax) * u;
    const cz = az + (bz - az) * u;
    const rq = geomorph.roadIndex ? geomorph.roadIndex.queryDist(cx, cz) : { dist: 9999 };
    if (rq.dist < 145.0) return false;
    const bHit = geomorph.queryBridgeAt ? geomorph.queryBridgeAt(cx, cz, 80.0) : null;
    if (bHit && bHit.onBridge) return false;
    // Allow natural ford crossing only when flood depth remains fordable!
    if (isOnNaturalFord(cx, cz, 85.0)) {
      const fordDepth = 0.42 + Math.max(0.0, floodRise);
      if (fordDepth <= maxFordDepth) return false;
    }
    return true;
  }

  /**
   * LAYER 1A: Exact 21-Road Topology Graph constructed directly from `geomorph.roadPolylines`.
   * Automatically stitches ALL road intersections and junctions via spatial hashing so vehicles
   * travel 100% along the exact tree-free road centerlines with ZERO corner-cutting into forests!
   */
  function ensureRoadGraph() {
    if (roadGraph) return roadGraph;
    const polylines = geomorph && geomorph.roadPolylines ? geomorph.roadPolylines : [];
    const nodeX = [];
    const nodeZ = [];
    const nodeRoad = [];
    const adj = [];

    const addNode = (x, z, rIdx) => {
      const id = nodeX.length;
      nodeX.push(x);
      nodeZ.push(z);
      nodeRoad.push(rIdx);
      adj.push([]);
      return id;
    };
    const addEdge = (u, v, dist) => {
      if (u === v) return;
      adj[u].push([v, dist]);
      adj[v].push([u, dist]);
    };

    // 1. Add all spline vertices for all 21 roads (subdividing any segment > 100m for crisp intersections)
    for (let r = 0; r < polylines.length; r++) {
      const pts = polylines[r].pts;
      if (!pts || pts.length < 2) continue;
      let prevId = addNode(pts[0][0], pts[0][1], r);
      for (let i = 1; i < pts.length; i++) {
        const x0 = nodeX[prevId], z0 = nodeZ[prevId];
        const x1 = pts[i][0], z1 = pts[i][1];
        const segLen = Math.hypot(x1 - x0, z1 - z0);
        if (segLen < 1.0) continue;
        const steps = segLen > 105.0 ? Math.ceil(segLen / 80.0) : 1;
        for (let s = 1; s <= steps; s++) {
          const u = s / steps;
          const nx = x0 + (x1 - x0) * u;
          const nz = z0 + (z1 - z0) * u;
          const curId = addNode(nx, nz, r);
          addEdge(prevId, curId, segLen / steps);
          prevId = curId;
        }
      }
    }

    // 2. Spatial hash all road nodes (bucket = 160m) to auto-connect ALL cross-road intersections!
    const bucketSize = 160.0;
    const buckets = new Map();
    const bKey = (bx, bz) => ((bx + 4096) << 14) | ((bz + 4096) & 0x3fff);
    for (let i = 0; i < nodeX.length; i++) {
      const bx = Math.floor(nodeX[i] / bucketSize);
      const bz = Math.floor(nodeZ[i] / bucketSize);
      const k = bKey(bx, bz);
      let arr = buckets.get(k);
      if (!arr) { arr = []; buckets.set(k, arr); }
      arr.push(i);
    }

    const linkRadius = 155.0;
    const linkRadius2 = linkRadius * linkRadius;
    const linkedPairs = new Set();
    for (let i = 0; i < nodeX.length; i++) {
      const bx = Math.floor(nodeX[i] / bucketSize);
      const bz = Math.floor(nodeZ[i] / bucketSize);
      const rA = nodeRoad[i];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const arr = buckets.get(bKey(bx + dx, bz + dz));
          if (!arr) continue;
          for (let m = 0; m < arr.length; m++) {
            const j = arr[m];
            if (j <= i) continue;
            const rB = nodeRoad[j];
            if (rA === rB) continue; // Same road already connected sequentially
            const ddx = nodeX[i] - nodeX[j];
            const ddz = nodeZ[i] - nodeZ[j];
            const d2 = ddx * ddx + ddz * ddz;
            if (d2 <= linkRadius2) {
              const pairKey = rA < rB ? `${rA}_${rB}_${bx}_${bz}` : `${rB}_${rA}_${bx}_${bz}`;
              // Allow clean direct junction link
              if (!linkedPairs.has(pairKey) || d2 < 45.0 * 45.0) {
                linkedPairs.add(pairKey);
                addEdge(i, j, Math.sqrt(d2) * 1.05);
              }
            }
          }
        }
      }
    }

    roadGraph = {
      count: nodeX.length,
      x: Float32Array.from(nodeX),
      z: Float32Array.from(nodeZ),
      road: Uint16Array.from(nodeRoad),
      adj,
    };
    return roadGraph;
  }

  /**
   * Checks whether a straight off-road connector segment crosses unbridged deep river, natural lake, portal, or cliff.
   */
  function evaluateOffroadConnectorCost(ax, az, bx, bz) {
    const dist = Math.hypot(bx - ax, bz - az);
    if (dist < 1.0) return { cost: 0, riverCross: false, slopePenalty: 0, portalCross: false };
    const samples = Math.min(48, Math.max(4, Math.ceil(dist / 22.0)));
    const floodRise = storm ? storm.getFloodRise() : 0.0;
    let riverPenalty = 0;
    let slopePenalty = 0;
    let riverCross = false;
    let portalCross = false;
    for (let s = 1; s < samples; s++) {
      const u = s / samples;
      const wx = ax + (bx - ax) * u;
      const wz = az + (bz - az) * u;
      const onFlat = isInsideFlatSettlement(wx, wz);
      const rv = evalMainRiver(wz);
      const y = geomorph.getHeightAt(wx, wz);
      if (!onFlat && Math.abs(wx - rv.x) < rv.halfWidth * 1.15 + (floodRise > 0.05 ? floodRise * 8.0 : 0.0)) {
        const flood = storm ? storm.getFloodInfoAt(wx, wz) : null;
        const depth = flood ? flood.depth : Math.max(0, rv.waterY - y);
        if (depth > 0.72) {
          const rq = geomorph.roadIndex ? geomorph.roadIndex.queryDist(wx, wz) : { dist: 9999 };
          if (rq.dist > 14.0) {
            riverPenalty += 12000.0;
            riverCross = true;
          }
        }
      }
      const natW = !onFlat && geomorph.getNaturalWaterYAt ? geomorph.getNaturalWaterYAt(wx, wz) : -1e6;
      if (Number.isFinite(natW) && natW > -1e5 && (natW - y) > 0.72) {
        riverPenalty += 12000.0;
        riverCross = true;
      }
      if (isNearSubterraneanPortal(wx, wz, 8.0)) {
        riverPenalty += 15000.0;
        portalCross = true;
      }
      if (!onFlat) {
        const sl = geomorph.getMacroNormalAt(wx, wz, 5.0).slope;
        if (sl > 0.42) slopePenalty += (sl - 0.42) * 3500.0;
      }
    }
    // Off-road driving is ~3.8x slower/riskier than smooth tree-free roads!
    return { cost: dist * 3.8 + riverPenalty + slopePenalty, riverCross, slopePenalty, portalCross };
  }

  /**
   * Finds top-K nearest safe entry/exit nodes on the 21-Road Topology Graph.
   */
  function findNearestRoadNodes(wx, wz, k = 3) {
    const rg = ensureRoadGraph();
    if (rg.count === 0) return [];
    const best = [];
    for (let i = 0; i < rg.count; i++) {
      const d = Math.hypot(rg.x[i] - wx, rg.z[i] - wz);
      if (best.length < k || d < best[best.length - 1].dist) {
        best.push({ id: i, dist: d });
        best.sort((a, b) => a.dist - b.dist);
        if (best.length > k) best.pop();
      }
    }
    return best;
  }

  /**
   * Computes an exact centerline route along the 21-Road Topology Graph (sub-4ms A*)!
   * Returns { pts, totalCost, roadDist } or null if road network cannot beat direct off-road.
   */
  function computeRoadGraphRoute(startX, startZ, goalX, goalZ) {
    const rg = ensureRoadGraph();
    if (rg.count < 2) return null;

    // Inspect k=12 nearest road nodes so river-adjacent starts/goals can find a same-bank node!
    const entries = findNearestRoadNodes(startX, startZ, 12);
    const exits = findNearestRoadNodes(goalX, goalZ, 12);
    if (entries.length === 0 || exits.length === 0) return null;

    // Pick best entry & exit considering river/cliff/portal barriers
    let bestEntry = entries[0];
    let bestEntryEval = evaluateOffroadConnectorCost(startX, startZ, rg.x[bestEntry.id], rg.z[bestEntry.id]);
    for (let i = 1; i < entries.length; i++) {
      const n = entries[i];
      const ev = evaluateOffroadConnectorCost(startX, startZ, rg.x[n.id], rg.z[n.id]);
      if (ev.cost < bestEntryEval.cost) { bestEntryEval = ev; bestEntry = n; }
    }
    let bestExit = exits[0];
    let bestExitEval = evaluateOffroadConnectorCost(rg.x[bestExit.id], rg.z[bestExit.id], goalX, goalZ);
    for (let i = 1; i < exits.length; i++) {
      const n = exits[i];
      const ev = evaluateOffroadConnectorCost(rg.x[n.id], rg.z[n.id], goalX, goalZ);
      if (ev.cost < bestExitEval.cost) { bestExitEval = ev; bestExit = n; }
    }
    const bestEntryCost = bestEntryEval.cost;
    const bestExitCost = bestExitEval.cost;

    const startId = bestEntry.id;
    const goalId = bestExit.id;
    const N = rg.count;

    const gScore = new Float32Array(N);
    gScore.fill(1e12);
    const cameFrom = new Int32Array(N);
    cameFrom.fill(-1);
    const closed = new Uint8Array(N);

    const activeSlides = storm ? storm.landslides.filter((l) => l.progress > 0.25) : [];
    const gxW = rg.x[goalId], gzW = rg.z[goalId];
    const hFn = (id) => Math.hypot(rg.x[id] - gxW, rg.z[id] - gzW) * 0.95;

    const heap = new MinHeap();
    gScore[startId] = 0;
    heap.push(startId, hFn(startId));

    let reached = false;
    while (heap.size > 0) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === goalId) { reached = true; break; }

      const cg = gScore[cur];
      const edges = rg.adj[cur];
      for (let e = 0; e < edges.length; e++) {
        const nxt = edges[e][0];
        if (closed[nxt]) continue;
        let edgeCost = edges[e][1];
        if (activeSlides.length > 0) {
          const nx = rg.x[nxt], nz = rg.z[nxt];
          for (let s = 0; s < activeSlides.length; s++) {
            const ls = activeSlides[s];
            if (Math.hypot(nx - ls.x, nz - ls.z) < ls.radius + 26.0) {
              edgeCost += 420.0;
            }
          }
        }
        const candG = cg + edgeCost;
        if (candG < gScore[nxt]) {
          gScore[nxt] = candG;
          cameFrom[nxt] = cur;
          heap.push(nxt, candG + hFn(nxt));
        }
      }
    }

    if (!reached) return null;

    // Reconstruct exact road centerline polyline (ZERO Chaikin corner cutting!)
    const roadPts = [];
    let cur = goalId;
    while (cur !== -1) {
      roadPts.push([rg.x[cur], rg.z[cur]]);
      cur = cameFrom[cur];
    }
    roadPts.reverse();

    // Trim any redundant backtrack on first/last road segment when joining mid-segment
    if (roadPts.length >= 2) {
      const p0 = roadPts[0], p1 = roadPts[1];
      const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (d01 > 1.0) {
        const t = Math.max(0, Math.min(1, ((startX - p0[0]) * (p1[0] - p0[0]) + (startZ - p0[1]) * (p1[1] - p0[1])) / (d01 * d01)));
        if (t > 0.08) roadPts[0] = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
      }
    }
    if (roadPts.length >= 2) {
      const n = roadPts.length;
      const p0 = roadPts[n - 2], p1 = roadPts[n - 1];
      const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (d01 > 1.0) {
        const t = Math.max(0, Math.min(1, ((goalX - p0[0]) * (p1[0] - p0[0]) + (goalZ - p0[1]) * (p1[1] - p0[1])) / (d01 * d01)));
        if (t < 0.92) roadPts[n - 1] = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
      }
    }

    // Build access connector (start -> roadPts[0]) and egress connector (roadPts[end] -> goal)
    // Always use off-road A* when straight connector crosses river/lake/cliff/portal even if <= 260m!
    const entryDist = Math.hypot(roadPts[0][0] - startX, roadPts[0][1] - startZ);
    const exitDist = Math.hypot(goalX - roadPts[roadPts.length - 1][0], goalZ - roadPts[roadPts.length - 1][1]);
    const entryBlocked = bestEntryEval.riverCross || bestEntryEval.portalCross || bestEntryEval.slopePenalty > 0;
    const exitBlocked = bestExitEval.riverCross || bestExitEval.portalCross || bestExitEval.slopePenalty > 0;
    const fullPts = [];

    if (entryDist > 260.0 || (entryDist > 20.0 && entryBlocked)) {
      const acc = computeOffroadGridRoute(startX, startZ, roadPts[0][0], roadPts[0][1]);
      for (let i = 0; i < acc.length - 1; i++) fullPts.push(acc[i]);
    } else {
      fullPts.push([startX, startZ]);
    }

    for (let i = 0; i < roadPts.length; i++) {
      const prev = fullPts[fullPts.length - 1];
      if (!prev || Math.hypot(roadPts[i][0] - prev[0], roadPts[i][1] - prev[1]) >= 4.0) {
        fullPts.push(roadPts[i]);
      }
    }

    if (exitDist > 260.0 || (exitDist > 20.0 && exitBlocked)) {
      const egr = computeOffroadGridRoute(roadPts[roadPts.length - 1][0], roadPts[roadPts.length - 1][1], goalX, goalZ);
      for (let i = 1; i < egr.length; i++) fullPts.push(egr[i]);
    } else if (exitDist >= 2.0) {
      fullPts.push([goalX, goalZ]);
    }

    // Resample cleanly at ~20m spacing while preserving EXACT road centerlines!
    const resampled = resamplePolylineExact(fullPts, 20.0);
    const roadDist = gScore[goalId];
    return {
      pts: resampled,
      roadDist,
      totalCost: bestEntryCost + roadDist + bestExitCost,
    };
  }

  function resamplePolylineExact(pts, maxStep = 20.0) {
    if (!pts || pts.length <= 1) return pts || [];
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const prev = out[out.length - 1];
      const cur = pts[i];
      const segLen = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      if (segLen > maxStep * 1.35) {
        const sub = Math.min(32, Math.ceil(segLen / maxStep));
        for (let s = 1; s <= sub; s++) {
          const u = s / sub;
          out.push([prev[0] + (cur[0] - prev[0]) * u, prev[1] + (cur[1] - prev[1]) * u]);
        }
      } else if (segLen >= 3.5 || i === pts.length - 1) {
        out.push(cur);
      }
    }
    return out;
  }

  function ensureNavGrid() {
    if (baseCostGrid) return baseCostGrid;
    baseCostGrid = new Float32Array(GRID_W * GRID_H);
    const hasRoads = Boolean(geomorph.roadPolylines && geomorph.roadPolylines.length > 0);
    const roadSnapBand = Math.max(150.0, Math.hypot(CELL_W, CELL_H) * 0.72);
    const fordSnapMargin = CELL_W * 0.62;
    for (let gz = 0; gz < GRID_H; gz++) {
      for (let gx = 0; gx < GRID_W; gx++) {
        const [wx, wz] = gridToWorld(gx, gz);
        const idx = gz * GRID_W + gx;
        const g = geomorph.sampleGeoBilinear(wx, wz);
        const mn = geomorph.getMacroNormalAt(wx, wz, 8.0);
        const rv = evalMainRiver(wz);
        const distRiv = Math.abs(wx - rv.x);
        const bHit = geomorph.queryBridgeAt ? geomorph.queryBridgeAt(wx, wz, 65.0) : null;
        const onFord = Boolean(bHit) || isOnNaturalFord(wx, wz, fordSnapMargin);
        const inRiver = !onFord && distRiv < rv.halfWidth * 1.25 && g.hMacro < rv.waterY + 1.0;
        const natW = geomorph.getNaturalWaterYAt ? geomorph.getNaturalWaterYAt(wx, wz) : -1e6;
        const inLake = Number.isFinite(natW) && natW > -1e5 && (natW - g.hMacro) > 0.65;
        const inPortal = isNearSubterraneanPortal(wx, wz, 24.0);
        const rq = hasRoads && geomorph.roadIndex ? geomorph.roadIndex.queryDist(wx, wz) : { dist: 9999 };
        const onRoadCorridor = hasRoads && (g.roadPad > 0.16 || rq.dist < roadSnapBand);

        let cost = 1.0;
        if (onFord) {
          // Natural shallow cobble river ford — safe crossing!
          cost = 0.65;
        } else if (onRoadCorridor) {
          cost = 0.14 + (Math.min(rq.dist, roadSnapBand) / roadSnapBand) * 0.08;
        } else if (inRiver || inLake || inPortal) {
          cost = 42.0;
        } else if (mn.slope > 0.48) {
          // Steep cliffs & escarpments: strongly avoid!
          cost = 18.0 + (mn.slope - 0.48) * 58.0;
        } else {
          cost = 1.0 + mn.slope * 2.6;
        }
        baseCostGrid[idx] = cost;
      }
    }
    return baseCostGrid;
  }

  /**
   * 240×240 Pure Off-Road Terrain-Cost & Natural Ford A* for long wilderness routes.
   */
  function computeOffroadGridRoute(startX, startZ, goalX, goalZ) {
    if (Math.hypot(goalX - startX, goalZ - startZ) < 60.0) {
      const directEv = evaluateOffroadConnectorCost(startX, startZ, goalX, goalZ);
      if (!directEv.riverCross && directEv.slopePenalty === 0 && !directEv.portalCross) {
        return resamplePolylineExact([[startX, startZ], [goalX, goalZ]], 16.0);
      }
    }
    const grid = ensureNavGrid();
    const N = GRID_W * GRID_H;
    const [sx, sz] = worldToGrid(startX, startZ);
    const [ex, ez] = worldToGrid(goalX, goalZ);

    const startIdx = sz * GRID_W + sx;
    const goalIdx = ez * GRID_W + ex;

    const gScore = new Float32Array(N);
    gScore.fill(1e12);
    const cameFrom = new Int32Array(N);
    cameFrom.fill(-1);
    const closed = new Uint8Array(N);

    const heap = new MinHeap();
    gScore[startIdx] = 0;
    const minCellCost = (geomorph.roadPolylines && geomorph.roadPolylines.length > 0) ? 0.13 : 0.65;
    const heuristic = (gx, gz) => Math.hypot((gx - ex) * CELL_W, (gz - ez) * CELL_H) * minCellCost;
    heap.push(startIdx, heuristic(sx, sz));

    const stormActive = storm && storm.getIntensity() > 0.15;
    const floodRise = storm ? storm.getFloodRise() : 0;
    const activeSlides = storm ? storm.landslides.filter((l) => l.progress > 0.25) : [];

    const dirs = [
      [-1, 0, CELL_W], [1, 0, CELL_W], [0, -1, CELL_H], [0, 1, CELL_H],
      [-1, -1, Math.hypot(CELL_W, CELL_H)], [1, -1, Math.hypot(CELL_W, CELL_H)],
      [-1, 1, Math.hypot(CELL_W, CELL_H)], [1, 1, Math.hypot(CELL_W, CELL_H)],
    ];

    let bestNode = startIdx;
    let bestRemDist = Math.hypot((sx - ex) * CELL_W, (sz - ez) * CELL_H);
    let settled = 0;

    while (heap.size > 0 && settled < N) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      settled++;
      if (cur === goalIdx) { bestNode = cur; break; }

      const cx = cur % GRID_W;
      const cz = (cur - cx) / GRID_W;
      const [cwx, cwz] = gridToWorld(cx, cz);
      const rem = Math.hypot((cx - ex) * CELL_W, (cz - ez) * CELL_H);
      if (rem < bestRemDist) { bestRemDist = rem; bestNode = cur; }

      const curG = gScore[cur];
      for (let d = 0; d < 8; d++) {
        const nx = cx + dirs[d][0];
        const nz = cz + dirs[d][1];
        if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
        const nIdx = nz * GRID_W + nx;
        if (closed[nIdx]) continue;
        const [nwx, nwz] = gridToWorld(nx, nz);
        let cellCost = grid[nIdx];
        if (edgeCrossesUnfordableRiver(cwx, cwz, nwx, nwz, floodRise, 1.05)) {
          cellCost += 65.0;
        }
        if (stormActive) {
          if (floodRise > 0.8) {
            const rv = evalMainRiver(nwz);
            if (Math.abs(nwx - rv.x) < rv.halfWidth + floodRise * 8.0) cellCost += 24.0;
          }
          for (let s = 0; s < activeSlides.length; s++) {
            const ls = activeSlides[s];
            if (Math.hypot(nwx - ls.x, nwz - ls.z) < ls.radius + 24.0) cellCost += 14.0;
          }
        }
        const candG = curG + dirs[d][2] * cellCost;
        if (candG < gScore[nIdx]) {
          gScore[nIdx] = candG;
          cameFrom[nIdx] = cur;
          heap.push(nIdx, candG + heuristic(nx, nz));
        }
      }
    }

    const rawPts = [];
    let node = bestNode;
    while (node !== -1) {
      const nx = node % GRID_W;
      const nz = (node - nx) / GRID_W;
      rawPts.push(gridToWorld(nx, nz));
      node = cameFrom[node];
    }
    rawPts.reverse();
    if (rawPts.length <= 1) {
      return resamplePolylineExact([[startX, startZ], [goalX, goalZ]], 18.0);
    }
    rawPts[0] = [startX, startZ];
    rawPts[rawPts.length - 1] = [goalX, goalZ];
    return resamplePolylineExact(rawPts, 20.0);
  }

  function wrapAngleSafe(a) {
    if (!Number.isFinite(a)) return 0.0;
    const TWO_PI = Math.PI * 2;
    let x = (a + Math.PI) % TWO_PI;
    if (x < 0.0) x += TWO_PI;
    return x - Math.PI;
  }

  function isSafeGroundTarget(wx, wz, maxFordDepth = 0.72, maxSlope = 0.42) {
    if (
      !Number.isFinite(wx) || !Number.isFinite(wz) ||
      wx < TERRENO_WORLD.playMinX + 16 || wx > TERRENO_WORLD.playMaxX - 16 ||
      wz < TERRENO_WORLD.playMinZ + 16 || wz > TERRENO_WORLD.playMaxZ - 16
    ) {
      return false;
    }
    if (isNearSubterraneanPortal(wx, wz, 14.0)) return false;
    const onFlat = isInsideFlatSettlement(wx, wz);
    if (!onFlat) {
      const y = geomorph.getHeightAt(wx, wz);
      const rv = evalMainRiver(wz);
      const distRiv = Math.abs(wx - rv.x);
      if (distRiv < rv.halfWidth * 1.20 && (y < rv.waterY + 0.55 || (rv.waterY - y) > 0.25)) return false;
      const flood = storm ? storm.getFloodInfoAt(wx, wz) : null;
      if (flood && (flood.depth || 0) > maxFordDepth * 0.75) return false;
      const nw = geomorph.getNaturalWaterYAt ? geomorph.getNaturalWaterYAt(wx, wz) : -1e6;
      if (Number.isFinite(nw) && nw > -1e5 && (nw - y) > maxFordDepth * 0.75) return false;
      const nrm = geomorph.getMacroNormalAt(wx, wz, 4.0);
      if (nrm.slope > maxSlope) return false;
    }
    const inSolidBuilding =
      (wx >= -1.8 && wx <= 5.5 && wz >= -0.6 && wz <= 10.6) ||
      (wx >= -8.0 && wx <= -2.1 && wz >= -0.6 && wz <= 8.6) ||
      (wx >= 6.1 && wx <= 9.1 && wz >= -0.6 && wz <= 2.6) ||
      (wx >= 10.6 && wx <= 23.2 && wz >= -6.6 && wz <= 15.2) ||
      (wx >= -28.5 && wx <= -21.8 && wz >= 29906.2 && wz <= 29913.8);
    if (inSolidBuilding) return false;
    for (let i = 0; i < VILLAGE_HOUSES.length; i++) {
      const vh = VILLAGE_HOUSES[i];
      if (wx >= vh.ox - 1.0 && wx <= vh.ox + vh.w + 1.0 && wz >= vh.oz - 1.0 && wz <= vh.oz + vh.d + 1.0) {
        return false;
      }
    }
    return true;
  }

  /**
   * Master Global Route Planner (LAYER 1):
   * Automatically combines Exact 21-Road Topology Graph A* (zero corner cutting!) with
   * direct off-road A* when closer, plus compound/garage exit portals!
   */
  function computeSafeRoute(startX, startZ, goalX, goalZ) {
    const sx = Number.isFinite(startX) ? startX : TERRENO_WORLD.compoundCenterX;
    const sz = Number.isFinite(startZ) ? startZ : TERRENO_WORLD.compoundCenterZ;
    const gx = Number.isFinite(goalX) ? goalX : sx;
    const gz = Number.isFinite(goalZ) ? goalZ : sz;
    const clampedGoalX = Math.max(TERRENO_WORLD.playMinX + 8, Math.min(TERRENO_WORLD.playMaxX - 8, gx));
    const clampedGoalZ = Math.max(TERRENO_WORLD.playMinZ + 8, Math.min(TERRENO_WORLD.playMaxZ - 8, gz));
    const directDist = Math.hypot(clampedGoalX - sx, clampedGoalZ - sz);

    // Compute clean compound exit portal first so RoadGraph routes NEVER cut through Main Tower!
    let routeStartX = sx;
    let routeStartZ = sz;
    const prefixPts = [];
    if (directDist > 20.0) {
      if (sx >= 11.5 && sx <= 22.5 && sz >= -6.5 && sz <= 14.5) {
        // ARMOR-155 inside GARAGE-200 -> straight North out through DG-N onto driveway!
        prefixPts.push([sx, sz], [15.6, -15.5], [4.0, -23.5]);
        routeStartX = 4.0;
        routeStartZ = -23.5;
      } else if (sx >= 5.0 && sx <= 11.5 && sz >= 0.0 && sz <= 14.5) {
        // CAMPER-75 inside East bay -> reverse South clear of Storage-4 then join south loop!
        prefixPts.push([sx, sz], [7.75, 19.0], [-14.0, 26.0]);
        routeStartX = -14.0;
        routeStartZ = 26.0;
      }
    }

    const effDirectDist = Math.hypot(clampedGoalX - routeStartX, clampedGoalZ - routeStartZ);
    const directEval = evaluateOffroadConnectorCost(routeStartX, routeStartZ, clampedGoalX, clampedGoalZ);
    const directClean = !directEval.riverCross && directEval.slopePenalty === 0 && !directEval.portalCross;
    let chosenPts = null;

    if (effDirectDist < 65.0 && directClean) {
      chosenPts = resamplePolylineExact([[routeStartX, routeStartZ], [clampedGoalX, clampedGoalZ]], 12.0);
    } else {
      const roadSol = computeRoadGraphRoute(routeStartX, routeStartZ, clampedGoalX, clampedGoalZ);

      // Prefer exact 21-road network whenever it truly saves off-road distance OR avoids a river/cliff/portal!
      if (roadSol && (roadSol.totalCost < directEval.cost * 0.92 || !directClean)) {
        chosenPts = roadSol.pts;
      } else if (effDirectDist < 650.0 && directClean) {
        chosenPts = resamplePolylineExact([[routeStartX, routeStartZ], [clampedGoalX, clampedGoalZ]], 18.0);
      } else {
        chosenPts = roadSol ? roadSol.pts : computeOffroadGridRoute(routeStartX, routeStartZ, clampedGoalX, clampedGoalZ);
      }
    }

    if (prefixPts.length > 0) {
      return [...prefixPts, ...chosenPts.slice(1)];
    }
    return chosenPts;
  }

  /**
   * Generate a smooth forward cruise route along the nearest safe road or clear ground ahead when autopilot is toggled ON.
   */
  function buildCruiseAheadRoute(startX, startZ, yaw, cruiseDist = 2400) {
    const sx = Number.isFinite(startX) ? startX : TERRENO_WORLD.compoundCenterX;
    const sz = Number.isFinite(startZ) ? startZ : TERRENO_WORLD.compoundCenterZ;
    const safeYaw = wrapAngleSafe(yaw);
    const dist = Number.isFinite(cruiseDist) ? Math.max(120, Math.min(12000, cruiseDist)) : 2400;
    const fwdX = -Math.sin(safeYaw);
    const fwdZ = -Math.cos(safeYaw);
    let goalX = Math.max(TERRENO_WORLD.playMinX + 40, Math.min(TERRENO_WORLD.playMaxX - 40, sx + fwdX * dist));
    let goalZ = Math.max(TERRENO_WORLD.playMinZ + 40, Math.min(TERRENO_WORLD.playMaxZ - 40, sz + fwdZ * dist));

    if (!isSafeGroundTarget(goalX, goalZ, 0.72, 0.42)) {
      // 1. Prefer a valid forward road node from the 21-road network
      const rg = ensureRoadGraph();
      let bestScore = Infinity;
      let bestX = null;
      let bestZ = null;
      for (let i = 0; i < rg.count; i++) {
        const rx = rg.x[i];
        const rz = rg.z[i];
        const dx = rx - sx;
        const dz = rz - sz;
        const d = Math.hypot(dx, dz);
        if (d < 400.0 || d > dist + 1400.0) continue;
        const align = (dx * fwdX + dz * fwdZ) / d;
        if (align < 0.35) continue;
        const sc = Math.abs(d - dist) + (1.0 - align) * 1200.0;
        if (sc < bestScore && isSafeGroundTarget(rx, rz, 0.72, 0.42)) {
          bestScore = sc;
          bestX = rx;
          bestZ = rz;
        }
      }
      // 2. Spiral-search safe dry terrain near the projected forward target if no forward road node matched
      if (bestX === null) {
        outer: for (let r = 80; r <= 1200; r += 120) {
          for (let a = 0; a < 12; a++) {
            const ang = (a / 12) * Math.PI * 2;
            const cx = goalX + Math.cos(ang) * r;
            const cz = goalZ + Math.sin(ang) * r;
            if (isSafeGroundTarget(cx, cz, 0.72, 0.42)) {
              bestX = cx;
              bestZ = cz;
              break outer;
            }
          }
        }
      }
      if (bestX !== null) {
        goalX = bestX;
        goalZ = bestZ;
      }
    }
    return computeSafeRoute(sx, sz, goalX, goalZ);
  }

  /**
   * Backwards-compatible fallback Pure-Pursuit evaluator (used only if caller lacks obstacle context).
   * Primary driving path uses `localPlanner.evaluateApexControl(ctx)` with full LiDAR + C-Space + MPPI!
   */
  function evaluateDrivingControl(pose, speed, routeState, grip = 0.95, vehicleKey = 'armor') {
    if (!routeState || !routeState.points || routeState.points.length < 2) {
      return { throttle: 0, steer: 0, arrived: true };
    }
    if (!pose || !Number.isFinite(pose.cx) || !Number.isFinite(pose.cz) || !Number.isFinite(pose.yaw)) {
      return { throttle: 0, steer: 0, arrived: false };
    }
    const safeSpeed = Number.isFinite(speed) ? speed : 0.0;
    const safeGrip = Number.isFinite(grip) ? Math.max(0.15, Math.min(1.0, grip)) : 0.95;
    const prof = DEFAULT_VEHICLE_PROFILES[vehicleKey] || DEFAULT_VEHICLE_PROFILES.armor;
    const pts = routeState.points;
    const goal = pts[pts.length - 1];
    const distToGoal = Math.hypot(goal[0] - pose.cx, goal[1] - pose.cz);
    const arriveThreshold = routeState.isSummon ? Math.max(prof.arriveDist, 7.2) : prof.arriveDist;
    if (distToGoal < arriveThreshold) {
      return { throttle: 0, steer: 0, arrived: true };
    }

    let cursor = Math.max(0, Math.min(pts.length - 1, routeState.cursor || 0));
    let bestD = Infinity;
    const searchEnd = Math.min(pts.length - 1, cursor + 24);
    for (let i = cursor; i <= searchEnd; i++) {
      const d = Math.hypot(pts[i][0] - pose.cx, pts[i][1] - pose.cz);
      if (d < bestD) { bestD = d; cursor = i; }
    }
    routeState.cursor = cursor;

    const lookaheadDist = Math.max(prof.lookaheadMin, Math.min(prof.lookaheadMax, prof.lookaheadMin + Math.abs(safeSpeed) * 1.05));
    let targetPt = goal;
    let accum = 0;
    for (let i = cursor; i < pts.length - 1; i++) {
      const segLen = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      accum += segLen;
      if (accum >= lookaheadDist) { targetPt = pts[i + 1]; break; }
    }

    const dx = targetPt[0] - pose.cx;
    const dz = targetPt[1] - pose.cz;
    const sinY = Math.sin(pose.yaw);
    const cosY = Math.cos(pose.yaw);
    const localFwd = -sinY * dx - cosY * dz;
    const localRight = cosY * dx - sinY * dz;
    const headingErr = Math.atan2(localRight, Math.max(0.5, localFwd));

    let steerCmd = Math.max(-1, Math.min(1, -headingErr * prof.steerGain));
    let throttleCmd = 0.85;
    if (localFwd < -2.0 && distToGoal > 10.0) {
      steerCmd = localRight >= 0 ? -1.0 : 1.0;
      throttleCmd = 0.42;
    } else {
      const curveSlow = 1.0 - Math.min(0.62, Math.abs(headingErr) * 0.65);
      const gripSlow = 0.55 + 0.45 * Math.max(0.25, Math.min(1.0, safeGrip));
      const approachSlow = Math.min(1.0, distToGoal / 28.0);
      const desiredSpeed = Math.max(prof.minSpeed, prof.maxSpeed * curveSlow * gripSlow * approachSlow);
      if (safeSpeed < desiredSpeed - 0.6) throttleCmd = Math.min(1.0, (desiredSpeed - safeSpeed) * 0.28 + 0.35);
      else if (safeSpeed > desiredSpeed + 1.2) throttleCmd = -0.35;
      else throttleCmd = 0.18;
    }

    return { throttle: throttleCmd, steer: steerCmd, arrived: false };
  }

  /**
   * Breakthrough #4 — Rigorous Mathematical Destination Reachability Validator for K-11 Camper Summon!
   * Rejects rivers, floods, natural lakes, portals, steep slopes/cliffs, solid buildings, open Silo-40 pit, and unreachable cells.
   */
  function validateCamperDestination(vehicleKey, startX, startZ, goalX, goalZ, opts = {}) {
    const isArmor = vehicleKey === 'armor';
    const isKei = vehicleKey === 'kei';
    const maxFordDepth = isArmor ? 1.15 : (isKei ? 0.58 : 0.72);
    const maxClimbSlope = isArmor ? 0.49 : (isKei ? 0.46 : 0.42);
    const cliffHardSlope = isArmor ? 0.60 : (isKei ? 0.56 : 0.52);

    if (
      !Number.isFinite(goalX) || !Number.isFinite(goalZ) ||
      !Number.isFinite(startX) || !Number.isFinite(startZ) ||
      goalX < TERRENO_WORLD.playMinX + 4 || goalX > TERRENO_WORLD.playMaxX - 4 ||
      goalZ < TERRENO_WORLD.playMinZ + 4 || goalZ > TERRENO_WORLD.playMaxZ - 4
    ) {
      return { valid: false, reason: 'bounds', reasonJp: '呼出不可：マップ範囲外の地点です' };
    }

    const directDist = Math.hypot(goalX - startX, goalZ - startZ);
    if (opts.jetPermitted) {
      return {
        valid: true,
        points: computeJetFlightRoute(startX, startZ, goalX, goalZ),
        distM: directDist,
        isJetFlight: true,
      };
    }

    const jetFallback = (reason, reasonJp) => ({
      valid: false,
      reason,
      reasonJp,
      canJetFallback: true,
      jetPoints: computeJetFlightRoute(startX, startZ, goalX, goalZ),
      distM: directDist,
    });

    const onFlatSettlement = isInsideFlatSettlement(goalX, goalZ);

    // 1. River, Natural Lake, Subterranean Portal & Deep Water Check (strictly gated on water-body proximity!)
    const yGoal = geomorph.getHeightAt(goalX, goalZ);
    const rvGoal = evalMainRiver(goalZ);
    const distRiv = Math.abs(goalX - rvGoal.x);
    const rqGoal = geomorph.roadIndex ? geomorph.roadIndex.queryDist(goalX, goalZ) : { dist: 9999 };
    const onRoadBridge = rqGoal.dist < (rqGoal.width || 10) * 0.55;
    const riverDepth = distRiv < rvGoal.halfWidth * 1.25 ? Math.max(0, rvGoal.waterY - yGoal) : 0.0;
    const floodInfo = storm ? storm.getFloodInfoAt(goalX, goalZ) : { depth: 0 };
    const natWaterY = geomorph.getNaturalWaterYAt ? geomorph.getNaturalWaterYAt(goalX, goalZ) : -1e6;
    const lakeDepth = (Number.isFinite(natWaterY) && natWaterY > -1e5) ? Math.max(0, natWaterY - yGoal) : 0.0;
    const effectiveDepth = Math.max(riverDepth, floodInfo.depth || 0, lakeDepth);

    if (!onFlatSettlement && distRiv < rvGoal.halfWidth * 1.12 && (yGoal < rvGoal.waterY + 0.55 || riverDepth > 0.25)) {
      return jetFallback('river', '呼出不可：川の上には呼び出せません');
    }
    if (!onRoadBridge && !onFlatSettlement && effectiveDepth > maxFordDepth * 0.80) {
      return jetFallback('water', '呼出不可：水域・浸水地帯のため到達不可');
    }
    if (isNearSubterraneanPortal(goalX, goalZ, 4.0)) {
      return { valid: false, reason: 'portal', reasonJp: '呼出不可：地下世界への大縦穴ポータル上です' };
    }

    // 2. Steep Cliff / Unclimbable Terrain Check (exempt flat compound & village pads)
    if (!onFlatSettlement) {
      const nGoal = geomorph.getMacroNormalAt(goalX, goalZ, 4.0);
      if (nGoal.slope > maxClimbSlope) {
        return jetFallback('slope', '呼出不可：急斜面のため車両が進入できません');
      }
    }

    // 3. Solid Building (Main Tower, Storage, GARAGE-200, Village Houses) & Open 40m Launch Silo Pit Check
    const inSolidBuilding =
      (goalX >= -1.8 && goalX <= 5.5 && goalZ >= -0.6 && goalZ <= 10.6) ||
      (goalX >= -8.0 && goalX <= -2.1 && goalZ >= -0.6 && goalZ <= 8.6) ||
      (goalX >= 6.1 && goalX <= 9.1 && goalZ >= -0.6 && goalZ <= 2.6) ||
      (goalX >= 10.6 && goalX <= 23.2 && goalZ >= -6.6 && goalZ <= 15.2) ||
      (goalX >= -28.5 && goalX <= -21.8 && goalZ >= 29906.2 && goalZ <= 29913.8);
    if (inSolidBuilding) {
      return { valid: false, reason: 'building', reasonJp: '呼出不可：建物の上には呼び出せません' };
    }
    for (let i = 0; i < VILLAGE_HOUSES.length; i++) {
      const vh = VILLAGE_HOUSES[i];
      if (goalX >= vh.ox - 0.8 && goalX <= vh.ox + vh.w + 0.8 && goalZ >= vh.oz - 0.8 && goalZ <= vh.oz + vh.d + 0.8) {
        return { valid: false, reason: 'village_house', reasonJp: '呼出不可：集落建物の上には呼び出せません' };
      }
    }
    const sa = NULL_EREA.siloAperture;
    if (
      opts.siloOpen &&
      goalX >= sa.minX - 1.2 && goalX <= sa.maxX + 1.2 &&
      goalZ >= sa.minZ - 1.2 && goalZ <= sa.maxZ + 1.2
    ) {
      return { valid: false, reason: 'silo_pit', reasonJp: '呼出不可：開放中の地下40m立坑の上です' };
    }

    // 4. Strict Mathematical Hard-Barrier A* Connectivity Verification
    const floodRise = storm ? storm.getFloodRise() : 0;
    let needDirectLineCheck = directDist < 45.0 && directDist > 4.0;
    if (directDist >= 45.0) {
      const grid = ensureNavGrid();
      const [sx, sz] = worldToGrid(startX, startZ);
      const [ex, ez] = worldToGrid(goalX, goalZ);
      const startIdx = sz * GRID_W + sx;
      const goalIdx = ez * GRID_W + ex;
      // When start & goal fall inside the same 251m cell (or immediate bank-to-bank separation across river),
      // grid A* cannot see sub-cell river/portal/cliff barriers unless we explicitly verify direct crossing OR route around!
      const sameCellRiverCross =
        startIdx === goalIdx && edgeCrossesUnfordableRiver(startX, startZ, goalX, goalZ, floodRise, maxFordDepth);
      if (startIdx === goalIdx && !sameCellRiverCross) {
        needDirectLineCheck = true;
      }

      const N = GRID_W * GRID_H;
      const gScore = new Float32Array(N);
      gScore.fill(1e12);
      const closed = new Uint8Array(N);
      const heap = new MinHeap();
      gScore[startIdx] = 0;
      const minCellCost = (geomorph.roadPolylines && geomorph.roadPolylines.length > 0) ? 0.13 : 0.65;
      const hFn = (gx, gz) => Math.hypot((gx - ex) * CELL_W, (gz - ez) * CELL_H) * minCellCost;
      heap.push(startIdx, hFn(sx, sz));

      const dirs = [
        [-1, 0, CELL_W], [1, 0, CELL_W], [0, -1, CELL_H], [0, 1, CELL_H],
        [-1, -1, Math.hypot(CELL_W, CELL_H)], [1, -1, Math.hypot(CELL_W, CELL_H)],
        [-1, 1, Math.hypot(CELL_W, CELL_H)], [1, 1, Math.hypot(CELL_W, CELL_H)],
      ];
      let reached = false;
      let settled = 0;
      while (heap.size > 0 && settled < N) {
        const cur = heap.pop();
        if (closed[cur]) continue;
        closed[cur] = 1;
        settled++;
        if (cur === goalIdx && !(settled === 1 && sameCellRiverCross)) { reached = true; break; }
        const cx = cur % GRID_W;
        const cz = (cur - cx) / GRID_W;
        const [cwx, cwz] = gridToWorld(cx, cz);
        const curG = gScore[cur];
        for (let d = 0; d < 8; d++) {
          const nx = cx + dirs[d][0];
          const nz = cz + dirs[d][1];
          if (nx < 0 || nx >= GRID_W || nz < 0 || nz >= GRID_H) continue;
          const nIdx = nz * GRID_W + nx;
          if (closed[nIdx]) continue;
          const baseC = grid[nIdx];
          const [nwx, nwz] = gridToWorld(nx, nz);
          if (nIdx !== goalIdx && baseC >= 28.0) {
            const rqn = geomorph.roadIndex ? geomorph.roadIndex.queryDist(nwx, nwz) : { dist: 9999 };
            if (rqn.dist > 155.0) continue;
          }
          // NEVER skip unfordable river edge check when stepping into goalIdx!
          const edgeToX = nIdx === goalIdx ? goalX : nwx;
          const edgeToZ = nIdx === goalIdx ? goalZ : nwz;
          const edgeFromX = cur === startIdx ? startX : cwx;
          const edgeFromZ = cur === startIdx ? startZ : cwz;
          if (edgeCrossesUnfordableRiver(edgeFromX, edgeFromZ, edgeToX, edgeToZ, floodRise, maxFordDepth)) {
            continue;
          }
          let stepC = baseC;
          if (floodRise > 1.5 && nIdx !== goalIdx) {
            const rvn = evalMainRiver(nwz);
            if (Math.abs(nwx - rvn.x) < rvn.halfWidth + floodRise * 4.0) {
              const rqn = geomorph.roadIndex ? geomorph.roadIndex.queryDist(nwx, nwz) : { dist: 9999 };
              if (rqn.dist > 155.0) continue;
            }
          }
          const candG = curG + dirs[d][2] * stepC;
          if (candG < gScore[nIdx]) {
            gScore[nIdx] = candG;
            heap.push(nIdx, candG + hFn(nx, nz));
          }
        }
      }
      if (!reached) {
        return jetFallback('unreachable', '呼出不可：経路計算により到達不可能な地点です');
      }
    }

    const points = computeSafeRoute(startX, startZ, goalX, goalZ);
    if (needDirectLineCheck && directDist > 4.0) {
      const steps = Math.min(48, Math.ceil(directDist / 5.0));
      for (let s = 1; s < steps; s++) {
        const u = s / steps;
        const sx = startX + (goalX - startX) * u;
        const sz = startZ + (goalZ - startZ) * u;
        const onFlat = isInsideFlatSettlement(sx, sz);
        const rvs = evalMainRiver(sz);
        const ys = geomorph.getHeightAt(sx, sz);
        const floodS = storm ? storm.getFloodInfoAt(sx, sz) : null;
        const rivDepthS = Math.abs(sx - rvs.x) < rvs.halfWidth * 1.05 ? Math.max(0, rvs.waterY - ys) : 0.0;
        const natWs = geomorph.getNaturalWaterYAt ? geomorph.getNaturalWaterYAt(sx, sz) : -1e6;
        const lakeDepthS = (Number.isFinite(natWs) && natWs > -1e5) ? Math.max(0, natWs - ys) : 0.0;
        const effDepthS = Math.max(rivDepthS, floodS ? (floodS.depth || 0) : 0, lakeDepthS);
        if (!onFlat && effDepthS > maxFordDepth) {
          return jetFallback('river_between', '呼出不可：間に渡れない水域・浸水地帯があります');
        }
        if (isNearSubterraneanPortal(sx, sz, 4.0)) {
          return { valid: false, reason: 'portal_between', reasonJp: '呼出不可：経路上に地下大縦穴があります' };
        }
        if (!onFlat && geomorph.getMacroNormalAt(sx, sz, 3.0).slope > cliffHardSlope) {
          return jetFallback('cliff_between', '呼出不可：経路上に登坂不能な崖があります');
        }
      }
    }

    return { valid: true, points, distM: directDist };
  }

  /**
   * Breakthrough #3 — Direct High-Altitude Aerial Route Corridor Planner for Airship K-11!
   */
  function computeAirshipRoute(startX, startZ, goalX, goalZ) {
    const sx = Math.max(TERRENO_WORLD.playMinX, Math.min(TERRENO_WORLD.playMaxX, Number.isFinite(startX) ? startX : 0));
    const sz = Math.max(TERRENO_WORLD.playMinZ, Math.min(TERRENO_WORLD.playMaxZ, Number.isFinite(startZ) ? startZ : 0));
    const gx = Math.max(TERRENO_WORLD.playMinX, Math.min(TERRENO_WORLD.playMaxX, Number.isFinite(goalX) ? goalX : sx));
    const gz = Math.max(TERRENO_WORLD.playMinZ, Math.min(TERRENO_WORLD.playMaxZ, Number.isFinite(goalZ) ? goalZ : sz));
    const dist = Math.hypot(gx - sx, gz - sz);
    const segs = Math.max(2, Math.min(64, Math.ceil(dist / 800.0)));
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      pts.push([sx + (gx - sx) * u, sz + (gz - sz) * u]);
    }
    return pts;
  }

  /**
   * Direct Terrain-Clearing Aerial Jet Flight Corridor Planner for Jet-Equipped Ground Vehicles!
   */
  function computeJetFlightRoute(startX, startZ, goalX, goalZ) {
    const sx = Math.max(TERRENO_WORLD.playMinX + 8, Math.min(TERRENO_WORLD.playMaxX - 8, Number.isFinite(startX) ? startX : 0));
    const sz = Math.max(TERRENO_WORLD.playMinZ + 8, Math.min(TERRENO_WORLD.playMaxZ - 8, Number.isFinite(startZ) ? startZ : 0));
    const gx = Math.max(TERRENO_WORLD.playMinX + 8, Math.min(TERRENO_WORLD.playMaxX - 8, Number.isFinite(goalX) ? goalX : sx));
    const gz = Math.max(TERRENO_WORLD.playMinZ + 8, Math.min(TERRENO_WORLD.playMaxZ - 8, Number.isFinite(goalZ) ? goalZ : sz));
    const dist = Math.hypot(gx - sx, gz - sz);
    const segs = Math.max(2, Math.min(64, Math.ceil(dist / 420.0)));
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      pts.push([sx + (gx - sx) * u, sz + (gz - sz) * u]);
    }
    return pts;
  }

  /**
   * TERRENO 9.0 — Ultra-Fast Coupled Real-Time Vehicle <-> 2D Map Trajectory Predictor (< 0.04 ms!)
   *
   * Directly fuses:
   *   1. Live vehicle SE(2) Hybrid A* obstacle-avoiding local plan (`route.se2Plan.samples`) when active,
   *   2. Exact 20-step bicycle-model kinematic steering rollout (`yaw += (ds / L) * tan(steer)`) with
   *      terrain-slope & river-ford awareness predicting the true curved wheel track for the next ~75m,
   *   3. Seamless stitch into the trimmed remaining macro A* optimal route (zero stale tail behind car!),
   *   4. Dynamic braking stopping envelope, ETA, remaining meters, and Emergency-Stop / Pickup-Mode status!
   */
  function predictLiveTrajectory(vehicleKey, pose, speed, steerAngle, route) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!pose || !route || !route.points || route.points.length < 2) return null;
    if (!Number.isFinite(pose.cx) || !Number.isFinite(pose.cz) || !Number.isFinite(pose.yaw)) return null;

    const pts = route.points;
    const isK11 = vehicleKey === 'k11';
    const isJetFlight = Boolean(route.isJetFlight);
    const isArmor = vehicleKey === 'armor';
    const isKei = vehicleKey === 'kei';
    const wheelbase = isArmor ? 7.80 : (isKei ? 1.98 : 4.55);
    const maxSteer = isArmor ? 0.42 : (isKei ? 0.54 : 0.46);

    // 1. Find exact closest progress index along global route (fast local window around route.cursor!)
    let bestIdx = Math.max(0, Math.min(pts.length - 1, route.cursor || 0));
    let bestD2 = 1e18;
    const winStart = Math.max(0, bestIdx - 6);
    const winEnd = Math.min(pts.length - 1, bestIdx + 28);
    for (let i = winStart; i <= winEnd; i++) {
      const dx = pts[i][0] - pose.cx;
      const dz = pts[i][1] - pose.cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
    }

    const nearPts = [[pose.cx, pose.cz]];
    const revPts = [];
    let stitchIdx = bestIdx;
    let stitchAnchor = [pose.cx, pose.cz];

    if (isK11 || isJetFlight) {
      // High-altitude smooth inertial heading arc for Airship K-11 or Jet-Flight Vehicle!
      let x = pose.cx, z = pose.cz, yaw = wrapAngleSafe(pose.yaw);
      let wpIdx = Math.min(pts.length - 1, bestIdx + 1);
      const goal = pts[pts.length - 1];
      const remDirect = Math.hypot(goal[0] - x, goal[1] - z);
      const stepLen = Math.min(45.0, Math.max(10.0, remDirect / 14.0));
      for (let s = 0; s < 14; s++) {
        while (wpIdx < pts.length - 1 && Math.hypot(pts[wpIdx][0] - x, pts[wpIdx][1] - z) < stepLen * 1.2) {
          wpIdx++;
        }
        const tgt = pts[wpIdx];
        const dx = tgt[0] - x;
        const dz = tgt[1] - z;
        const d = Math.hypot(dx, dz);
        if (wpIdx === pts.length - 1 && d < stepLen) { nearPts.push([goal[0], goal[1]]); break; }
        const targetYaw = Math.atan2(-dx, -dz);
        const dyaw = wrapAngleSafe(targetYaw - yaw);
        yaw = wrapAngleSafe(yaw + Math.max(-0.28, Math.min(0.28, dyaw * 0.48)));
        x -= Math.sin(yaw) * stepLen;
        z -= Math.cos(yaw) * stepLen;
        nearPts.push([x, z]);
      }
      stitchIdx = wpIdx;
      stitchAnchor = nearPts[nearPts.length - 1];
    } else if (route.se2Plan && route.se2Plan.samples && route.se2Plan.samples.length > 2) {
      // Directly stream the ACTUAL live obstacle-avoiding SE(2) Hybrid A* path from the local planner!
      const sam = route.se2Plan.samples;
      const s0 = Math.max(0, Math.min(sam.length - 1, route.se2Plan.idx || 0));
      const startsInRev = sam[s0].dir < 0;
      if (startsInRev) {
        nearPts.length = 0;
        revPts.push([pose.cx, pose.cz]);
      }
      const stride = sam.length - s0 > 32 ? 2 : 1;
      let lastRevPt = startsInRev ? [pose.cx, pose.cz] : null;
      let startedFwdAfterRev = false;
      for (let i = s0; i < sam.length; i += stride) {
        const sp = sam[i];
        if (sp.dir < 0) {
          lastRevPt = [sp.x, sp.z];
          revPts.push(lastRevPt);
        } else {
          if (startsInRev && !startedFwdAfterRev && lastRevPt) {
            // Anchor forward K-turn pull-out directly to the reverse cusp (zero chord teleport from car!)
            nearPts.push([lastRevPt[0], lastRevPt[1]]);
            startedFwdAfterRev = true;
          }
          nearPts.push([sp.x, sp.z]);
        }
      }
      const tail = sam[sam.length - 1];
      if (tail) {
        if (tail.dir < 0) {
          const lastR = revPts[revPts.length - 1];
          if (!lastR || Math.hypot(tail.x - lastR[0], tail.z - lastR[1]) > 0.05) {
            revPts.push([tail.x, tail.z]);
          }
        } else {
          if (startsInRev && !startedFwdAfterRev && lastRevPt) {
            nearPts.push([lastRevPt[0], lastRevPt[1]]);
          }
          const lastN = nearPts[nearPts.length - 1];
          if (!lastN || Math.hypot(tail.x - lastN[0], tail.z - lastN[1]) > 0.05) {
            nearPts.push([tail.x, tail.z]);
          }
        }
        stitchAnchor = [tail.x, tail.z];
        // Advance macro stitch index past the end of the SE(2) local plan
        let sBestD2 = 1e18;
        const sEnd = Math.min(pts.length - 1, bestIdx + 36);
        for (let i = bestIdx; i <= sEnd; i++) {
          const dx = pts[i][0] - tail.x;
          const dz = pts[i][1] - tail.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < sBestD2) { sBestD2 = d2; stitchIdx = i; }
        }
      }
    } else {
      // Ultra-fast 20-step kinematic bicycle-model steering rollout coupled directly to vehicle steering & terrain!
      let x = pose.cx;
      let z = pose.cz;
      let yaw = wrapAngleSafe(pose.yaw);
      let str = Number.isFinite(steerAngle) ? steerAngle : 0.0;
      const ds = 3.8; // 20 × 3.8m = 76m high-res curved lookahead!
      let trackIdx = bestIdx;
      const goal = pts[pts.length - 1];

      for (let s = 0; s < 20; s++) {
        // Advance Pure-Pursuit lookahead point (~14m ahead along route)
        while (trackIdx < pts.length - 1) {
          const dT = Math.hypot(pts[trackIdx][0] - x, pts[trackIdx][1] - z);
          if (dT >= 14.0) break;
          trackIdx++;
        }
        const tx = pts[trackIdx][0];
        const tz = pts[trackIdx][1];
        const distGoal = Math.hypot(goal[0] - x, goal[1] - z);
        if (distGoal < ds * 1.15) {
          nearPts.push([goal[0], goal[1]]);
          trackIdx = pts.length - 1;
          break;
        }
        const desYaw = Math.atan2(-(tx - x), -(tz - z));
        const err = wrapAngleSafe(desYaw - yaw);
        const cmdSteer = Math.max(-maxSteer, Math.min(maxSteer, err * 0.85));
        str += (cmdSteer - str) * 0.48;
        yaw = wrapAngleSafe(yaw + (ds / wheelbase) * Math.tan(str));
        x -= Math.sin(yaw) * ds;
        z -= Math.cos(yaw) * ds;
        nearPts.push([x, z]);
      }
      stitchIdx = Math.min(pts.length - 1, Math.max(bestIdx, trackIdx));
      stitchAnchor = nearPts[nearPts.length - 1];
    }

    // 2. Stitch trimmed remaining optimal global path cleanly onto the local plan endpoint
    const farPts = [];
    if (stitchAnchor) farPts.push([stitchAnchor[0], stitchAnchor[1]]);
    for (let i = stitchIdx; i < pts.length; i++) {
      farPts.push(pts[i]);
    }

    // 3. Compute exact remaining distance (including reverse K-turn leg), braking envelope point, and live ETA
    let remDist = 0;
    for (let i = 1; i < revPts.length; i++) {
      remDist += Math.hypot(revPts[i][0] - revPts[i - 1][0], revPts[i][1] - revPts[i - 1][1]);
    }
    for (let i = 1; i < nearPts.length; i++) {
      remDist += Math.hypot(nearPts[i][0] - nearPts[i - 1][0], nearPts[i][1] - nearPts[i - 1][1]);
    }
    for (let i = 1; i < farPts.length; i++) {
      remDist += Math.hypot(farPts[i][0] - farPts[i - 1][0], farPts[i][1] - farPts[i - 1][1]);
    }
    const spdAbs = Math.abs(speed || 0);
    const brakeDist = (isK11 || isJetFlight) ? (spdAbs * 1.6) : Math.min(65.0, (spdAbs * spdAbs) / 14.0);
    const activeBrakePoly = (speed < -0.1 && revPts.length > 1) ? revPts : (nearPts.length > 1 ? nearPts : revPts);
    let stopPt = [pose.cx, pose.cz];
    let acc = 0;
    for (let i = 1; i < activeBrakePoly.length; i++) {
      const seg = Math.hypot(activeBrakePoly[i][0] - activeBrakePoly[i - 1][0], activeBrakePoly[i][1] - activeBrakePoly[i - 1][1]);
      if (acc + seg >= brakeDist && seg > 0.01) {
        const u = (brakeDist - acc) / seg;
        stopPt = [
          activeBrakePoly[i - 1][0] + (activeBrakePoly[i][0] - activeBrakePoly[i - 1][0]) * u,
          activeBrakePoly[i - 1][1] + (activeBrakePoly[i][1] - activeBrakePoly[i - 1][1]) * u,
        ];
        break;
      }
      acc += seg;
      stopPt = activeBrakePoly[i];
    }

    const jetNominal = isArmor ? 52.0 : (isKei ? 60.0 : 56.0);
    const cruiseSpd = isK11 ? Math.max(18.0, spdAbs) : (isJetFlight ? Math.max(jetNominal * 0.75, spdAbs) : Math.max(12.0, spdAbs));
    const computeMs = typeof performance !== 'undefined' ? (performance.now() - t0) : 0;

    return {
      vehicleKey,
      nearPts,
      revPts,
      farPts,
      stopPt,
      goalPt: pts[pts.length - 1],
      remainingDistM: remDist,
      etaSec: remDist / cruiseSpd,
      mode: route.pickupPhase || (isJetFlight ? 'JET_FLIGHT' : (route.mode || 'CRUISE')),
      isJetFlight,
      jetTrigger: route.jetTrigger || null,
      isPickupMode: Boolean(route.isPickupMode),
      isEmergencyStop: route.pickupPhase === 'EMERGENCY_STOP',
      hasSe2LocalPlan: Boolean(route.se2Plan && route.se2Plan.samples && route.se2Plan.samples.length > 2),
      computeMs: Math.round(computeMs * 1000) / 1000,
    };
  }

  return {
    waypoints: AUTOPILOT_WAYPOINTS,
    dynamicTargets: DYNAMIC_TARGETS,
    neuralPolicy,
    localPlanner,
    ensureRoadGraph,
    computeSafeRoute,
    buildCruiseAheadRoute,
    evaluateDrivingControl,
    evaluateApexControl: localPlanner.evaluateApexControl,
    validateCamperDestination,
    computeAirshipRoute,
    computeJetFlightRoute,
    predictLiveTrajectory,
  };
}
