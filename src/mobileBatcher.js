import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadTex, attachNormalMap } from './textures.js';
import { isDevLiteActive } from './devLiteMode.js';
import { TEXTURE_AVG_COLORS } from './texturePalette.js';

/**
 * POCO F7 (Adreno 825 TBDR) UV-Baking Canonical Static Geometry Batcher.
 *
 * Breakthrough mobile optimization for multi-building 12-level architecture:
 * 1. Traverses static architecture & furniture groups across all 3 buildings.
 * 2. Splits multi-material BoxGeometries cleanly by material face group.
 * 3. Bakes each wall/floor material's per-segment texture tiling (repeat.x, repeat.y)
 *    directly into vertex UV attributes, collapsing hundreds of per-dimension
 *    MeshStandardMaterial instances into ONE canonical repeat=(1,1) GPU draw call
 *    per unique texture + PBR appearance while preserving async Sobel normal maps!
 * 4. Also canonicalizes untextured PBR materials (steel racks, dark iron, wood trims)
 *    across Main Tower, Annex, and Concrete Warehouse into shared buckets.
 *
 * Cuts static draw calls by ~90%+ across the entire 3-building forest compound!
 */
function flipWindingNonIndexed(geo) {
  const pos = geo.attributes.position;
  if (!pos) return;
  const count = pos.count;
  const attrs = Object.values(geo.attributes);
  for (let a = 0; a < attrs.length; a++) {
    const attr = attrs[a];
    const itemSize = attr.itemSize;
    const arr = attr.array;
    for (let v = 0; v + 2 < count; v += 3) {
      const i1 = (v + 1) * itemSize;
      const i2 = (v + 2) * itemSize;
      for (let k = 0; k < itemSize; k++) {
        const tmp = arr[i1 + k];
        arr[i1 + k] = arr[i2 + k];
        arr[i2 + k] = tmp;
      }
    }
    attr.needsUpdate = true;
  }
}

export function batchStaticGroups(groups, excludeMeshes = new Set()) {
  const buckets = new Map();
  const canonicalMatCache = new Map();
  const toRemove = [];
  const toRemoveSet = new Set();
  let beforeMeshes = 0;

  let nextMeshId = 1;
  const visitNode = (obj) => {
    // Respect hierarchical visibility so hidden subtrees are never baked permanently visible
    if (!obj.visible) return;
    if (obj.isMesh && !obj.isInstancedMesh && !obj.isSkinnedMesh) {
      const hasMorphs = Boolean(obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0);
      if (
        !hasMorphs
        && !excludeMeshes.has(obj)
        && !obj.userData.doorId
        && !obj.userData.propId
        && !obj.userData.noBatch
        && obj.geometry
      ) {
        const det = obj.matrixWorld.determinant();
        // Skip zero-scale / non-finite transforms that would produce NaN normals
        if (Number.isFinite(det) && Math.abs(det) > 1e-12) {
          beforeMeshes++;
          const meshId = nextMeshId++;
          const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
          const baseGeo = obj.geometry;
          const needsColor = matList.some((m) => Boolean(m && m.vertexColors)) && Boolean(baseGeo.attributes.color);

          // Convert to non-indexed with guaranteed Float32 position, normal, uv (+ optional color) attributes
          const nonIdx = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo.clone();
          const ensureFloat32Attr = (geo, name, itemSize) => {
            const attr = geo.attributes[name];
            if (!attr) return null;
            if (attr.isInterleavedBufferAttribute || !(attr.array instanceof Float32Array)) {
              const out = new Float32Array(attr.count * itemSize);
              for (let vi = 0; vi < attr.count; vi++) {
                out[vi * itemSize] = attr.getX(vi);
                if (itemSize > 1) out[vi * itemSize + 1] = attr.getY(vi);
                if (itemSize > 2) out[vi * itemSize + 2] = attr.getZ(vi);
                if (itemSize > 3) out[vi * itemSize + 3] = attr.getW(vi);
              }
              const next = new THREE.BufferAttribute(out, itemSize);
              geo.setAttribute(name, next);
              return next;
            }
            return attr;
          };
          const posAttr = ensureFloat32Attr(nonIdx, 'position', 3);
          if (!posAttr || posAttr.count === 0) {
            nonIdx.dispose();
            return;
          }
          if (!nonIdx.attributes.normal) nonIdx.computeVertexNormals();
          ensureFloat32Attr(nonIdx, 'normal', 3);
          if (!nonIdx.attributes.uv) {
            nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
          } else {
            ensureFloat32Attr(nonIdx, 'uv', 2);
          }
          if (needsColor && nonIdx.attributes.color) {
            ensureFloat32Attr(nonIdx, 'color', nonIdx.attributes.color.itemSize);
          }
          for (const attr of Object.keys(nonIdx.attributes)) {
            if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && !(needsColor && attr === 'color')) {
              nonIdx.deleteAttribute(attr);
            }
          }
          nonIdx.applyMatrix4(obj.matrixWorld);
          // Restore CCW triangle winding for mirrored (negative-determinant) meshes
          if (det < 0) flipWindingNonIndexed(nonIdx);

          const cast = Boolean(obj.castShadow);
          const recv = Boolean(obj.receiveShadow);

          if (Array.isArray(obj.material) && nonIdx.groups && nonIdx.groups.length > 0) {
            const totalVerts = nonIdx.attributes.position.count;
            const pos = nonIdx.attributes.position.array;
            const norm = nonIdx.attributes.normal.array;
            const uv = nonIdx.attributes.uv.array;
            const colAttr = needsColor ? nonIdx.attributes.color : null;
            for (const grp of nonIdx.groups) {
              const mat = matList[grp.materialIndex];
              const start = Math.max(0, Math.min(totalVerts, grp.start | 0));
              const rawCount = Number.isFinite(grp.count) ? Math.floor(grp.count) : (totalVerts - start);
              const cnt = Math.max(0, Math.min(totalVerts - start, rawCount));
              if (!mat || cnt <= 0) continue;
              const sub = new THREE.BufferGeometry();
              sub.setAttribute('position', new THREE.BufferAttribute(pos.slice(start * 3, (start + cnt) * 3), 3));
              sub.setAttribute('normal', new THREE.BufferAttribute(norm.slice(start * 3, (start + cnt) * 3), 3));
              sub.setAttribute('uv', new THREE.BufferAttribute(uv.slice(start * 2, (start + cnt) * 2), 2));
              if (colAttr && mat.vertexColors) {
                const cs = colAttr.itemSize;
                sub.setAttribute('color', new THREE.BufferAttribute(colAttr.array.slice(start * cs, (start + cnt) * cs), cs));
              }
              sub.userData._zMeshId = meshId;
              pushCanonicalBucket(buckets, canonicalMatCache, mat, cast, recv, sub);
            }
            nonIdx.dispose();
          } else {
            const mat = matList[0];
            if (mat) {
              if (!mat.vertexColors && nonIdx.attributes.color) nonIdx.deleteAttribute('color');
              nonIdx.clearGroups();
              nonIdx.userData._zMeshId = meshId;
              pushCanonicalBucket(buckets, canonicalMatCache, mat, cast, recv, nonIdx);
            } else {
              nonIdx.dispose();
            }
          }
          toRemove.push(obj);
          toRemoveSet.add(obj);
        }
      }
    }
    for (let i = 0; i < obj.children.length; i++) {
      visitNode(obj.children[i]);
    }
  };

  groups.forEach((group) => {
    group.updateWorldMatrix(true, true);
    visitNode(group);
  });

  // Collect geometries still referenced by any surviving mesh in the scene hierarchy or exclude set
  const retainedGeos = new Set();
  const rootSet = new Set();
  groups.forEach((group) => {
    let root = group;
    while (root.parent) root = root.parent;
    rootSet.add(root);
  });
  rootSet.forEach((root) => {
    root.traverse((obj) => {
      if (obj.isMesh && obj.geometry && !toRemoveSet.has(obj)) {
        retainedGeos.add(obj.geometry);
      }
    });
  });
  excludeMeshes.forEach((m) => {
    if (m && m.geometry) retainedGeos.add(m.geometry);
  });

  // Remove original individual static meshes while preserving any surviving dynamic children and shared geometries
  const disposedGeos = new Set();
  toRemove.forEach((m) => {
    if (m.parent) {
      for (let i = m.children.length - 1; i >= 0; i--) {
        const ch = m.children[i];
        if (!toRemoveSet.has(ch)) {
          m.parent.attach(ch);
        }
      }
      m.parent.remove(m);
    }
    if (m.geometry && !retainedGeos.has(m.geometry) && !disposedGeos.has(m.geometry)) {
      m.geometry.dispose();
      disposedGeos.add(m.geometry);
    }
  });

  // AUTOMATIC COPLANAR Z-FIGHTING ELIMINATOR (skipped in DEV HYPER-LITE for ultra-fast boot batching!)
  const deconflictedFaces = isDevLiteActive() ? 0 : resolveCoplanarZFighting(buckets);

  // Merge each canonical bucket into a single GPU-optimal quantized BufferGeometry
  const batchedGroup = new THREE.Group();
  batchedGroup.name = 'BatchedStaticArchitecture';
  let afterDrawCalls = 0;
  let totalTriangles = 0;

  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geoms, false);
    if (!merged) {
      // Fallback: never silently drop geometry if mergeGeometries rejects a bucket
      for (const g of bucket.geoms) {
        quantizeMergedGeometry(g);
        g.computeBoundingBox();
        g.computeBoundingSphere();
        const fallbackMesh = new THREE.Mesh(g, bucket.mat);
        fallbackMesh.castShadow = bucket.cast;
        fallbackMesh.receiveShadow = bucket.recv;
        fallbackMesh.matrixAutoUpdate = false;
        fallbackMesh.updateMatrix();
        batchedGroup.add(fallbackMesh);
        afterDrawCalls++;
        totalTriangles += Math.round(g.attributes.position.count / 3);
      }
      continue;
    }
    bucket.geoms.forEach((g) => g.dispose());
    quantizeMergedGeometry(merged);
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, bucket.mat);
    mesh.castShadow = bucket.cast;
    mesh.receiveShadow = bucket.recv;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    batchedGroup.add(mesh);
    afterDrawCalls++;
    totalTriangles += Math.round(merged.attributes.position.count / 3);
  }

  return {
    batchedGroup,
    stats: {
      beforeMeshes,
      afterDrawCalls,
      reductionPct: beforeMeshes > 0 ? Math.round(((beforeMeshes - afterDrawCalls) / beforeMeshes) * 100) : 0,
      totalTriangles,
      deconflictedFaces,
    },
  };
}

/**
 * Spatial Cell / Per-Floor Static Batcher:
 * Splits static meshes across spatial/floor cells (e.g., B2F/B3F/B4F or Tower floors)
 * before canonical mega-batching so invisible sealed rooms/floors incur ZERO draw calls!
 */
export function batchStaticGroupsByCell(groups, cellClassifier, excludeMeshes = new Set()) {
  const cellGroups = new Map();
  const rootGroup = new THREE.Group();
  rootGroup.name = 'BatchedSpatialCells';

  const toMove = [];
  groups.forEach((g) => {
    g.updateWorldMatrix(true, true);
    g.traverse((obj) => {
      if (!obj.visible) return;
      if (obj.isMesh && !obj.isInstancedMesh && !obj.isSkinnedMesh) {
        const hasMorphs = Boolean(obj.morphTargetInfluences && obj.morphTargetInfluences.length > 0);
        if (
          !hasMorphs
          && !excludeMeshes.has(obj)
          && !obj.userData.doorId
          && !obj.userData.propId
          && !obj.userData.noBatch
          && obj.geometry
        ) {
          toMove.push(obj);
        }
      }
    });
  });

  const tmpPos = new THREE.Vector3();
  const tmpBox = new THREE.Box3();
  for (let i = 0; i < toMove.length; i++) {
    const obj = toMove[i];
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    if (obj.geometry.boundingBox) {
      tmpBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
      tmpBox.getCenter(tmpPos);
    } else {
      obj.getWorldPosition(tmpPos);
    }
    const cellKey = String(cellClassifier(tmpPos, obj));
    let cg = cellGroups.get(cellKey);
    if (!cg) {
      cg = new THREE.Group();
      cg.name = `CellSrc_${cellKey}`;
      cellGroups.set(cellKey, cg);
    }
    // Preserve any surviving dynamic children on original parent before reparenting into temp cell
    if (obj.parent) {
      for (let ci = obj.children.length - 1; ci >= 0; ci--) {
        const ch = obj.children[ci];
        if (!ch.isMesh || ch.userData.doorId || ch.userData.propId || ch.userData.noBatch || excludeMeshes.has(ch)) {
          obj.parent.attach(ch);
        }
      }
    }
    cg.attach(obj);
  }

  const cells = {};
  let beforeMeshes = 0;
  let afterDrawCalls = 0;
  let totalTriangles = 0;
  let deconflictedFaces = 0;

  for (const [cellKey, cg] of cellGroups.entries()) {
    const res = batchStaticGroups([cg], excludeMeshes);
    res.batchedGroup.name = `BatchedCell_${cellKey}`;
    cells[cellKey] = res.batchedGroup;
    rootGroup.add(res.batchedGroup);
    beforeMeshes += res.stats.beforeMeshes;
    afterDrawCalls += res.stats.afterDrawCalls;
    totalTriangles += res.stats.totalTriangles;
    deconflictedFaces += res.stats.deconflictedFaces || 0;
  }

  return {
    batchedGroup: rootGroup,
    cells,
    stats: {
      beforeMeshes,
      afterDrawCalls,
      reductionPct: beforeMeshes > 0 ? Math.round(((beforeMeshes - afterDrawCalls) / beforeMeshes) * 100) : 0,
      totalTriangles,
      deconflictedFaces,
    },
  };
}

/**
 * Quantize static merged normals to normalized Int8 (4x smaller than Float32 -> cuts vertex VRAM & fetch bandwidth!)
 */
function quantizeMergedGeometry(geo) {
  const nrm = geo.attributes.normal;
  if (nrm && nrm.array instanceof Float32Array && nrm.itemSize === 3) {
    const src = nrm.array;
    const dst = new Int8Array(src.length);
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      const q = Math.round((v < -1 ? -1 : (v > 1 ? 1 : v)) * 127);
      dst[i] = q < -127 ? -127 : (q > 127 ? 127 : q);
    }
    geo.setAttribute('normal', new THREE.Int8BufferAttribute(dst, 3, true));
  }
}

/**
 * Bake a material linear RGB tint directly into a normalized Uint16 vertex color attribute
 * (65,535 linear levels = zero dark-tone banding, 2x smaller than Float32!).
 */
function bakeColorIntoGeometry(geo, color) {
  const pos = geo.attributes.position;
  if (!pos) return;
  const vCount = pos.count;
  const cr = Math.max(0, Math.min(1, color.r));
  const cg = Math.max(0, Math.min(1, color.g));
  const cb = Math.max(0, Math.min(1, color.b));
  const existing = geo.attributes.color;
  const out = new Uint16Array(vCount * 3);
  if (existing) {
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      out[o]     = Math.round(Math.max(0, Math.min(1, existing.getX(i) * cr)) * 65535);
      out[o + 1] = Math.round(Math.max(0, Math.min(1, existing.getY(i) * cg)) * 65535);
      out[o + 2] = Math.round(Math.max(0, Math.min(1, existing.getZ(i) * cb)) * 65535);
    }
  } else {
    const qr = Math.round(cr * 65535);
    const qg = Math.round(cg * 65535);
    const qb = Math.round(cb * 65535);
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      out[o] = qr;
      out[o + 1] = qg;
      out[o + 2] = qb;
    }
  }
  geo.setAttribute('color', new THREE.Uint16BufferAttribute(out, 3, true));
}

// 5-tier PBR material quantization for solid-color vertex-color mega-batching
// Collapses 150-300+ untextured solid materials into <= 5 GPU draw calls per shadow-cast state!
const SOLID_PBR_TIERS = [
  { id: 'matte',  roughness: 0.84, metalness: 0.02 },
  { id: 'satin',  roughness: 0.50, metalness: 0.04 },
  { id: 'gloss',  roughness: 0.18, metalness: 0.06 },
  { id: 'metal',  roughness: 0.36, metalness: 0.72 },
  { id: 'chrome', roughness: 0.14, metalness: 0.92 },
];

function classifySolidPbrTier(roughness, metalness) {
  if (metalness >= 0.40) {
    return roughness <= 0.24 ? SOLID_PBR_TIERS[4] : SOLID_PBR_TIERS[3];
  }
  if (roughness <= 0.28) return SOLID_PBR_TIERS[2];
  if (roughness <= 0.66) return SOLID_PBR_TIERS[1];
  return SOLID_PBR_TIERS[0];
}

/**
 * O(N) Axis-Aligned Coplanar Face De-Confliction Pass.
 * Eliminates texture-overlap flickering (Z-fighting) across vehicles, walls, trims, floors,
 * carpets, roof shells, and window frames with zero runtime GPU overhead.
 */
function resolveCoplanarZFighting(buckets) {
  // 6 cardinal facing directions: 0:+X, 1:-X, 2:+Y, 3:-Y, 4:+Z, 5:-Z
  const planeMaps = [new Map(), new Map(), new Map(), new Map(), new Map(), new Map()];
  const QUANT = 200.0; // 5 mm quantization bin

  for (const bucket of buckets.values()) {
    const isTransparent = Boolean(bucket.mat && bucket.mat.transparent);
    for (let gi = 0; gi < bucket.geoms.length; gi++) {
      const geo = bucket.geoms[gi];
      const meshId = geo.userData._zMeshId || 0;
      const pos = geo.attributes.position.array;
      const nrm = geo.attributes.normal.array;
      const vCount = pos.length / 3;
      // Group coplanar triangles from this same geometry into face patches
      const localPatches = new Map();

      for (let v = 0; v + 2 < vCount; v += 3) {
        const i0 = v * 3;
        const nx = nrm[i0], ny = nrm[i0 + 1], nz = nrm[i0 + 2];
        let dirId = -1;
        let axis = 0;
        let sign = 1;
        if (nx > 0.985) { dirId = 0; axis = 0; sign = 1; }
        else if (nx < -0.985) { dirId = 1; axis = 0; sign = -1; }
        else if (ny > 0.985) { dirId = 2; axis = 1; sign = 1; }
        else if (ny < -0.985) { dirId = 3; axis = 1; sign = -1; }
        else if (nz > 0.985) { dirId = 4; axis = 2; sign = 1; }
        else if (nz < -0.985) { dirId = 5; axis = 2; sign = -1; }
        else continue;

        const uAxis = axis === 0 ? 1 : 0;
        const vAxis = axis === 2 ? 1 : 2;
        const p0 = pos[i0 + axis], p1 = pos[i0 + 3 + axis], p2 = pos[i0 + 6 + axis];
        if (Math.abs(p0 - p1) > 0.003 || Math.abs(p0 - p2) > 0.003) continue;
        const planeVal = (p0 + p1 + p2) * (1 / 3);
        const qBin = Math.round(planeVal * QUANT);
        const lpKey = `${dirId}:${qBin}`;

        const u0 = Math.min(pos[i0 + uAxis], pos[i0 + 3 + uAxis], pos[i0 + 6 + uAxis]);
        const u1 = Math.max(pos[i0 + uAxis], pos[i0 + 3 + uAxis], pos[i0 + 6 + uAxis]);
        const w0 = Math.min(pos[i0 + vAxis], pos[i0 + 3 + vAxis], pos[i0 + 6 + vAxis]);
        const w1 = Math.max(pos[i0 + vAxis], pos[i0 + 3 + vAxis], pos[i0 + 6 + vAxis]);

        let patch = localPatches.get(lpKey);
        if (!patch) {
          patch = {
            meshId, dirId, axis, sign, planeVal, qBin,
            u0, u1, w0, w1,
            isTransparent,
            pos,
            triStarts: [i0],
          };
          localPatches.set(lpKey, patch);
        } else {
          if (u0 < patch.u0) patch.u0 = u0;
          if (u1 > patch.u1) patch.u1 = u1;
          if (w0 < patch.w0) patch.w0 = w0;
          if (w1 > patch.w1) patch.w1 = w1;
          patch.triStarts.push(i0);
        }
      }

      for (const patch of localPatches.values()) {
        patch.area = Math.max(0, patch.u1 - patch.u0) * Math.max(0, patch.w1 - patch.w0);
        if (patch.area < 0.0001) continue;
        const pMap = planeMaps[patch.dirId];
        let arr = pMap.get(patch.qBin);
        if (!arr) { arr = []; pMap.set(patch.qBin, arr); }
        arr.push(patch);
      }
    }
  }

  let deconflicted = 0;
  const EPS_PLANE = 0.0042; // 4.2 mm Z-fighting danger zone
  const MIN_SEP = 0.0046;   // 4.6 mm clean separation along outward normal

  for (let d = 0; d < 6; d++) {
    const pMap = planeMaps[d];
    const bins = Array.from(pMap.keys()).sort((a, b) => a - b);
    for (let bi = 0; bi < bins.length; bi++) {
      const bKey = bins[bi];
      const curList = pMap.get(bKey);
      const nextList = pMap.get(bKey + 1);
      const candidates = nextList ? curList.concat(nextList) : curList.slice();
      if (candidates.length < 2) continue;

      // Sort largest structural surfaces first so smaller trims/overlays/carpets step cleanly outward!
      candidates.sort((a, b) => {
        if (a.isTransparent !== b.isTransparent) return a.isTransparent ? 1 : -1;
        return b.area - a.area;
      });

      for (let i = 0; i < candidates.length; i++) {
        const A = candidates[i];
        for (let j = i + 1; j < candidates.length; j++) {
          const B = candidates[j];
          if (A.meshId === B.meshId) continue;
          // Skip pairs where both patches live in bKey+1; they will be processed cleanly in the bKey+1 pass
          if (A.qBin === bKey + 1 && B.qBin === bKey + 1) continue;
          const signedDiff = (B.planeVal - A.planeVal) * A.sign;
          if (Math.abs(signedDiff) >= EPS_PLANE) continue;
          const ou = Math.min(A.u1, B.u1) - Math.max(A.u0, B.u0);
          if (ou <= 0.004) continue;
          const ow = Math.min(A.w1, B.w1) - Math.max(A.w0, B.w0);
          if (ow <= 0.004) continue;

          // Push B cleanly outward along its normal so B sits at least MIN_SEP ahead of A!
          const deltaSigned = Math.min(0.012, Math.max(0.0032, MIN_SEP - signedDiff));
          const delta = deltaSigned * B.sign;
          const bPos = B.pos;
          const ax = B.axis;
          const tris = B.triStarts;
          for (let ti = 0; ti < tris.length; ti++) {
            const s = tris[ti];
            bPos[s + ax] += delta;
            bPos[s + 3 + ax] += delta;
            bPos[s + 6 + ax] += delta;
          }
          B.planeVal += delta;
          deconflicted++;
        }
      }
    }
  }
  return deconflicted;
}

function renderStateKey(mat, ignoreColor = false) {
  return [
    ignoreColor ? 'vc' : mat.color.getHexString(),
    mat.emissive.getHexString(),
    mat.emissiveIntensity.toFixed(2),
    mat.roughness.toFixed(2),
    mat.metalness.toFixed(2),
    mat.opacity.toFixed(2),
    mat.transparent ? 1 : 0,
    mat.side,
    mat.depthWrite ? 1 : 0,
    mat.depthTest ? 1 : 0,
    (mat.envMapIntensity ?? 1).toFixed(2),
    (ignoreColor || mat.vertexColors) ? 1 : 0,
    (mat.alphaTest || 0).toFixed(3),
    mat.flatShading ? 1 : 0,
    mat.wireframe ? 1 : 0,
    mat.blending ?? THREE.NormalBlending,
    mat.colorWrite === false ? 0 : 1,
    mat.premultipliedAlpha ? 1 : 0,
    mat.polygonOffset ? `${mat.polygonOffsetFactor}:${mat.polygonOffsetUnits}` : '0',
  ].join('|');
}

function getCanonicalMaterialAndBakeUV(canonicalMatCache, mat, geo) {
  const bt = mat.userData?.batchTex;
  const hasCustomShader = mat.onBeforeCompile && mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  const hasExtraMaps = Boolean(
    mat.roughnessMap || mat.metalnessMap || mat.emissiveMap || mat.alphaMap
    || mat.aoMap || mat.bumpMap || mat.envMap || mat.lightMap || mat.displacementMap,
  );

  // DEV HYPER-LITE MEGA-COLLAPSE:
  // Collapse ALL opaque static meshes (textured OR solid, any roughness/metalness) into 1 Lambert vertex-color draw call!
  if (
    isDevLiteActive()
    && (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshBasicMaterial)
    && !hasCustomShader
    && !mat.transparent
    && (mat.opacity ?? 1) >= 0.999
    && (mat.emissiveIntensity || 0) === 0
    && !mat.wireframe
    && !mat.polygonOffset
    && mat.colorWrite !== false
    && (mat.alphaTest || 0) === 0
  ) {
    const bakedCol = mat.color ? mat.color.clone() : new THREE.Color(0xcccccc);
    const texName = mat.map?.userData?.texName || bt?.name || null;
    if (texName && TEXTURE_AVG_COLORS[texName]) {
      const [r, g, b] = TEXTURE_AVG_COLORS[texName];
      bakedCol.multiply(new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace));
    }
    bakeColorIntoGeometry(geo, bakedCol);
    if (geo.attributes.uv) geo.deleteAttribute('uv');
    const cKey = `devlite_vc|${mat.side ?? THREE.FrontSide}|${mat.depthWrite ? 1 : 0}|${mat.depthTest ? 1 : 0}`;
    let cMat = canonicalMatCache.get(cKey);
    if (!cMat) {
      cMat = new THREE.MeshLambertMaterial({
        color: 0xffffff,
        side: mat.side ?? THREE.FrontSide,
        depthWrite: mat.depthWrite ?? true,
        depthTest: mat.depthTest ?? true,
        vertexColors: true,
      });
      cMat.userData._isDevLiteMat = true;
      canonicalMatCache.set(cKey, cMat);
    }
    return { key: cKey, mat: cMat };
  }

  const canBatchTex = Boolean(
    mat.isMeshStandardMaterial
    && bt
    && !bt.rotation
    && !hasCustomShader
    && !hasExtraMaps
    && (!bt.clamp || (bt.rx === 1 && bt.ry === 1)),
  );
  if (canBatchTex) {
    // Bake repeat=(rx, ry) and map offset=(ox, oy) directly into vertex UVs
    const uvAttr = geo.attributes.uv;
    const ox = mat.map ? mat.map.offset.x : 0;
    const oy = mat.map ? mat.map.offset.y : 0;
    if (uvAttr && !bt.clamp && (bt.rx !== 1 || bt.ry !== 1 || ox !== 0 || oy !== 0)) {
      const arr = uvAttr.array;
      const rx = bt.rx;
      const ry = bt.ry;
      for (let i = 0; i < arr.length; i += 2) {
        arr[i] = arr[i] * rx + ox;
        arr[i + 1] = arr[i + 1] * ry + oy;
      }
      uvAttr.needsUpdate = true;
    }
    // Bake per-material color tint into Uint16 vertex colors so differently tinted walls/trims
    // sharing the same texture collapse into ONE draw call!
    const isOpaqueBasic = !mat.transparent && mat.emissiveIntensity === 0 && !mat.wireframe && !mat.polygonOffset;
    if (isOpaqueBasic) {
      bakeColorIntoGeometry(geo, mat.color);
      const rQ = Math.round(mat.roughness * 5) / 5;
      const mQ = Math.round(mat.metalness * 5) / 5;
      const clampFlag = bt.clamp ? 1 : 0;
      const cKey = `texvc|${bt.name}|${clampFlag}|${rQ.toFixed(1)}|${mQ.toFixed(1)}|${mat.side}|${mat.depthWrite ? 1 : 0}|${mat.flatShading ? 1 : 0}`;
      let cMat = canonicalMatCache.get(cKey);
      if (!cMat) {
        cMat = new THREE.MeshStandardMaterial({
          map: loadTex(bt.name, 1, 1, { clamp: Boolean(bt.clamp) }),
          color: 0xffffff,
          roughness: rQ,
          metalness: mQ,
          side: mat.side,
          depthWrite: mat.depthWrite,
          depthTest: mat.depthTest,
          vertexColors: true,
          flatShading: mat.flatShading,
        });
        attachNormalMap(cMat, bt.name, 1, 1, Boolean(bt.clamp));
        canonicalMatCache.set(cKey, cMat);
      }
      return { key: cKey, mat: cMat };
    }

    const cKey = `tex|${bt.name}|${bt.clamp ? 1 : 0}|${renderStateKey(mat)}`;
    let cMat = canonicalMatCache.get(cKey);
    if (!cMat) {
      cMat = new THREE.MeshStandardMaterial({
        map: loadTex(bt.name, 1, 1, { clamp: Boolean(bt.clamp) }),
        color: mat.color.clone(),
        emissive: mat.emissive.clone(),
        emissiveIntensity: mat.emissiveIntensity,
        roughness: mat.roughness,
        metalness: mat.metalness,
        opacity: mat.opacity,
        transparent: mat.transparent,
        side: mat.side,
        depthWrite: mat.depthWrite,
        depthTest: mat.depthTest,
        envMapIntensity: mat.envMapIntensity,
        vertexColors: mat.vertexColors,
        alphaTest: mat.alphaTest,
        flatShading: mat.flatShading,
        wireframe: mat.wireframe,
        polygonOffset: mat.polygonOffset,
        polygonOffsetFactor: mat.polygonOffsetFactor,
        polygonOffsetUnits: mat.polygonOffsetUnits,
      });
      attachNormalMap(cMat, bt.name, 1, 1, Boolean(bt.clamp));
      canonicalMatCache.set(cKey, cMat);
    }
    return { key: cKey, mat: cMat };
  }

  // MEGA-BATCH untextured opaque non-emissive solid PBR materials via 5-tier Uint16 vertex colors!
  // Collapses 150-300+ per-color draw calls across furniture/props/trims into <= 5 GPU draw calls!
  if (
    mat.isMeshStandardMaterial
    && !mat.map
    && !mat.normalMap
    && !hasCustomShader
    && !hasExtraMaps
    && !mat.transparent
    && mat.opacity >= 0.999
    && mat.emissiveIntensity === 0
    && !mat.wireframe
    && !mat.polygonOffset
    && mat.colorWrite !== false
    && (mat.alphaTest || 0) === 0
    && (mat.blending ?? THREE.NormalBlending) === THREE.NormalBlending
  ) {
    bakeColorIntoGeometry(geo, mat.color);
    const tier = classifySolidPbrTier(mat.roughness, mat.metalness);
    const cKey = `solidvc|${tier.id}|${mat.side}|${mat.depthWrite ? 1 : 0}|${mat.depthTest ? 1 : 0}|${mat.flatShading ? 1 : 0}`;
    let cMat = canonicalMatCache.get(cKey);
    if (!cMat) {
      cMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: tier.roughness,
        metalness: tier.metalness,
        side: mat.side,
        depthWrite: mat.depthWrite,
        depthTest: mat.depthTest,
        flatShading: mat.flatShading,
        vertexColors: true,
      });
      canonicalMatCache.set(cKey, cMat);
    }
    return { key: cKey, mat: cMat };
  }

  // Canonicalize remaining untextured solid PBR materials (emissive / transparent / special)
  if (mat.isMeshStandardMaterial && !mat.map && !mat.normalMap && !hasCustomShader && !hasExtraMaps) {
    const cKey = `solid|${renderStateKey(mat)}`;
    let cMat = canonicalMatCache.get(cKey);
    if (!cMat) {
      cMat = mat;
      canonicalMatCache.set(cKey, cMat);
    }
    return { key: cKey, mat: cMat };
  }

  // Fallback for specialized materials
  return { key: `uuid|${mat.uuid}`, mat };
}

function pushCanonicalBucket(buckets, canonicalMatCache, mat, cast, recv, geo) {
  const { key: matKey, mat: resolvedMat } = getCanonicalMaterialAndBakeUV(canonicalMatCache, mat, geo);
  const effCast = isDevLiteActive() ? false : cast;
  const effRecv = isDevLiteActive() ? false : recv;
  const colAttr = geo.attributes.color;
  const colType = colAttr ? (colAttr.array instanceof Uint16Array ? 'u16' : 'f32') : 'none';
  const colSize = colAttr ? colAttr.itemSize : 0;
  const hasUv = geo.attributes.uv ? 1 : 0;
  const key = `${matKey}|${effCast ? 1 : 0}|${effRecv ? 1 : 0}|c${colSize}${colType}|u${hasUv}`;
  let b = buckets.get(key);
  if (!b) {
    b = { mat: resolvedMat, cast: effCast, recv: effRecv, geoms: [] };
    buckets.set(key, b);
  }
  b.geoms.push(geo);
}
