/**
 * Dedicated Background CPU Core Worker for AETHER-BUDDY Sparse MoE (20M / 100M / 200M)!
 * Runs on POCO F7's idle Cortex-A720 core with ZERO impact on the main 40-60+ FPS render loop.
 */
import { createAetherMoeRunner } from './aetherMoeCore.js';

let runner = null;

self.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg || !msg.type) return;

  if (msg.type === 'LOAD_BINARY') {
    try {
      const t0 = performance.now();
      runner = createAetherMoeRunner(msg.buffer);
      const loadMs = performance.now() - t0;
      self.postMessage({
        type: 'LOADED',
        ok: true,
        loadMs,
        meta: {
          version: runner.meta.version,
          tier: runner.meta.tier,
          labelJp: runner.meta.labelJp,
          trainedSteps: runner.meta.trainedSteps || 0,
          totalParams: runner.meta.totalParams || 0,
          activeParams: runner.meta.activeParams || 0,
          numExperts: runner.meta.numExperts || 0,
          numLayers: runner.meta.numLayers || 0,
        },
      });
    } catch (err) {
      runner = null;
      self.postMessage({ type: 'LOADED', ok: false, error: String(err?.message || err) });
    }
    return;
  }

  if (msg.type === 'UNLOAD') {
    runner = null;
    self.postMessage({ type: 'UNLOADED' });
    return;
  }

  if (msg.type === 'RESET_STATE') {
    if (runner) runner.resetState();
    return;
  }

  if (msg.type === 'INFER') {
    if (!runner || !msg.obs) return;
    const t0 = performance.now();
    const out = runner.forward(msg.obs);
    const inferMs = performance.now() - t0;
    self.postMessage({
      type: 'RESULT',
      seq: msg.seq || 0,
      intent: out.intent,
      uttIdx: out.uttIdx,
      motor: new Float32Array(out.motor),
      nav: new Float32Array(out.nav),
      emo: new Float32Array(out.emo),
      experts: new Int16Array(out.chosenExperts),
      inferMs,
    });
  }
};
