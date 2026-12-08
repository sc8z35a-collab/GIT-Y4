/**
 * TERRENO 10.0 — Off-Thread Geomorphology Bake Web Worker.
 * Computes the full 60km × 60km 210-process geological atlas on a background thread
 * and returns all TypedArrays via zero-copy Transferables.
 */

import { bakeTerrenoAtlasesCore } from './terrenoGeomorphology.js';

self.onmessage = (ev) => {
  const { W, H } = ev.data || {};
  try {
    const t0 = performance.now();
    const res = bakeTerrenoAtlasesCore(W || 2048, H || 2048);
    const bakeMs = performance.now() - t0;

    // Collect unique ArrayBuffers for zero-copy transfer back to main thread
    const bufSet = new Set();
    const addBuf = (arr) => {
      if (arr && arr.buffer instanceof ArrayBuffer) bufSet.add(arr.buffer);
    };
    addBuf(res.heights);
    addBuf(res.slopeArr);
    addBuf(res.geoRGBA);
    addBuf(res.horizonRGBA);
    addBuf(res.normalRGBA);
    addBuf(res.soilEcoRGBA);
    if (res.geologyState) {
      addBuf(res.geologyState.lithoRGBA);
      addBuf(res.geologyState.basinWaterY);
      addBuf(res.geologyState.subRGBA);
      addBuf(res.geologyState.dominantKindId);
      addBuf(res.geologyState.dominantSubKindId);
      addBuf(res.geologyState.processCellCounts);
      // Drop transient waterCandidates before structured-clone/IDB persistence (not needed post-bake)
      res.geologyState.waterCandidates = [];
    }

    self.postMessage({ ok: true, bakeMs, payload: res }, Array.from(bufSet));
  } catch (err) {
    self.postMessage({ ok: false, error: String(err?.message || err) });
  }
};
