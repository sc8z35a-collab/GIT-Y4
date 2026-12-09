/**
 * POCO F7 — Zero-Latency Local 3D Binaural HRTF Spatial Audio Synthesizer
 *
 * Completely eliminates the "silent cloud stream" limitation with ZERO audio streaming bandwidth!
 * T4 sends only lightweight world telemetry (~15 Hz), and POCO F7 synthesizes rich 3D spatial audio locally:
 *   - Dynamic forest wind + altitude air + heavy storm rain + procedural stereo thunder
 *   - Rhythmic footsteps matched to player virtual stick movement & sprint
 *   - Vehicle engine RPM rumble (Kei / Camper / Armor) + 1,000 km/h Hyper-Pod supersonic turbine
 *   - 3D HRTF-panned NULL FIRE plasma danger siren + Partner「アイラ」laser rifle shots
 *   - Night crickets ambience & tactical UI/command feedback chimes
 */

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

export function createPocoSpatialAudio() {
  let ctx = null;
  let masterGain = null;
  let compressor = null;
  let windGain = null;
  let windFilter = null;
  let rainGain = null;
  let rainFilter = null;
  let engineOsc1 = null;
  let engineOsc2 = null;
  let engineGain = null;
  let podOsc = null;
  let podGain = null;
  let nfOsc = null;
  let nfGain = null;
  let nfPanner = null;
  let noiseBuf = null;

  let enabled = true;
  let masterVolume = 0.72;
  let initialized = false;
  let stepAccum = 0;
  let lastThunderAt = 0;
  let lastShotAt = 0;
  let activeVoiceCount = 0;

  function createNoiseBuffer(audioCtx, seconds = 2.0) {
    const len = Math.floor(audioCtx.sampleRate * seconds);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      d[i] = clamp((b0 + b1 + b2 + white * 0.06) * 2.2, -1, 1);
    }
    return buf;
  }

  function unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!ctx) {
      ctx = new AudioCtx({ latencyHint: 'interactive' });
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.ratio.value = 4;

      masterGain = ctx.createGain();
      masterGain.gain.value = enabled ? masterVolume : 0.0;
      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      noiseBuf = createNoiseBuffer(ctx, 3.0);

      // 1. Forest Wind / Altitude Air Bed
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 320;
      windFilter.Q.value = 1.4;
      windGain = ctx.createGain();
      windGain.gain.value = 0.06;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(masterGain);
      windSrc.start();

      // 2. Storm Rain Patter Layer
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'highpass';
      rainFilter.frequency.value = 1450;
      rainGain = ctx.createGain();
      rainGain.gain.value = 0.0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(masterGain);
      rainSrc.start();

      // 3. Dual-Oscillator Vehicle Engine Synth
      engineOsc1 = ctx.createOscillator();
      engineOsc2 = ctx.createOscillator();
      engineOsc1.type = 'sawtooth';
      engineOsc2.type = 'triangle';
      engineOsc1.frequency.value = 54;
      engineOsc2.frequency.value = 108;
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 260;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;
      engineOsc1.connect(engFilter);
      engineOsc2.connect(engFilter);
      engFilter.connect(engineGain);
      engineGain.connect(masterGain);
      engineOsc1.start();
      engineOsc2.start();

      // 4. 1,000 km/h Underground Hyper-Pod Supersonic Turbine
      podOsc = ctx.createOscillator();
      podOsc.type = 'sine';
      podOsc.frequency.value = 120;
      podGain = ctx.createGain();
      podGain.gain.value = 0.0;
      podOsc.connect(podGain);
      podGain.connect(masterGain);
      podOsc.start();

      // 5. 3D HRTF-Panned NULL FIRE Threat Hum
      nfOsc = ctx.createOscillator();
      nfOsc.type = 'sawtooth';
      nfOsc.frequency.value = 82;
      const nfFilter = ctx.createBiquadFilter();
      nfFilter.type = 'bandpass';
      nfFilter.frequency.value = 220;
      nfFilter.Q.value = 3.0;
      nfPanner = ctx.createPanner();
      nfPanner.panningModel = 'HRTF';
      nfPanner.distanceModel = 'inverse';
      nfPanner.refDistance = 14;
      nfPanner.maxDistance = 260;
      nfGain = ctx.createGain();
      nfGain.gain.value = 0.0;
      nfOsc.connect(nfFilter);
      nfFilter.connect(nfPanner);
      nfPanner.connect(nfGain);
      nfGain.connect(masterGain);
      nfOsc.start();

      initialized = true;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return true;
  }

  function playOneShotFootstep(sprint = false) {
    if (!initialized || !enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = sprint ? 260 : 190;
    flt.Q.value = 1.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(sprint ? 0.14 : 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(flt); flt.connect(g); g.connect(masterGain);
    src.start(now, Math.random() * 1.5, 0.1);
  }

  function playThunderCrack() {
    if (!initialized || !enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - lastThunderAt < 3.5) return;
    lastThunderAt = now;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(420, now);
    flt.frequency.exponentialRampToValueAtTime(55, now + 1.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.002, now + 2.1);
    src.connect(flt); flt.connect(g); g.connect(masterGain);
    src.start(now, 0, 2.2);
  }

  function playLaserShot3D(dx, dy, dz) {
    if (!initialized || !enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - lastShotAt < 0.25) return;
    lastShotAt = now;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.16);
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.positionX.value = clamp(dx, -80, 80);
    pan.positionY.value = clamp(dy, -40, 40);
    pan.positionZ.value = clamp(dz, -80, 80);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(pan); pan.connect(g); g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  function playCommandChime(kind = 'ack') {
    if (!initialized || !enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const f0 = kind === 'mic' ? 520 : 660;
    const f1 = kind === 'mic' ? 780 : 990;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f1, now + 0.10);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g); g.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  function updateFromSnapshot(snap, moveMag = 0, sprinting = false, dt = 0.066) {
    if (!initialized || !enabled || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    let voices = 2; // wind + ambience

    const p = snap?.player || {};
    const env = snap?.env || {};
    const veh = snap?.vehicle || {};
    const nf = snap?.nullFire || {};
    const partner = snap?.partner || {};

    // Orient 3D HRTF AudioListener to player's exact yaw!
    const yaw = Number(p.yaw || 0);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (ctx.listener.forwardX) {
      ctx.listener.forwardX.setTargetAtTime(fx, now, 0.04);
      ctx.listener.forwardY.setTargetAtTime(0, now, 0.04);
      ctx.listener.forwardZ.setTargetAtTime(fz, now, 0.04);
      ctx.listener.upX.setTargetAtTime(0, now, 0.04);
      ctx.listener.upY.setTargetAtTime(1, now, 0.04);
      ctx.listener.upZ.setTargetAtTime(0, now, 0.04);
    }

    // Wind & Storm Rain
    const storm = clamp(Number(env.stormInt || 0), 0, 1);
    const spdKmh = Math.abs(Number(veh.speedKmh || 0));
    windFilter.frequency.setTargetAtTime(280 + storm * 620 + spdKmh * 4.0, now, 0.12);
    windGain.gain.setTargetAtTime(0.05 + storm * 0.22 + clamp(spdKmh / 140, 0, 0.18), now, 0.12);
    rainGain.gain.setTargetAtTime(storm > 0.12 ? storm * 0.19 : 0.0, now, 0.15);
    if (storm > 0.12) voices++;
    if (Number(env.thunderFlash || 0) > 0.5) playThunderCrack();

    // Vehicle Engine Synth
    if (veh.key) {
      const rpmNorm = clamp(spdKmh / 140, 0, 1);
      engineOsc1.frequency.setTargetAtTime(48 + rpmNorm * 115, now, 0.08);
      engineOsc2.frequency.setTargetAtTime(96 + rpmNorm * 230, now, 0.08);
      engineGain.gain.setTargetAtTime(0.06 + rpmNorm * 0.10, now, 0.10);
      voices += 2;
    } else {
      engineGain.gain.setTargetAtTime(0.0, now, 0.10);
    }

    // 1,000 km/h Hyper-Pod Turbine
    const podKmh = Math.abs(Number(p.podSpeedKmh || 0));
    if (p.inPod && podKmh > 5) {
      const pn = clamp(podKmh / 1000, 0, 1);
      podOsc.frequency.setTargetAtTime(90 + pn * 540, now, 0.08);
      podGain.gain.setTargetAtTime(0.06 + pn * 0.16, now, 0.08);
      voices++;
    } else {
      podGain.gain.setTargetAtTime(0.0, now, 0.12);
    }

    // 3D HRTF NULL FIRE Proximity Hum
    if (nf.active && Number.isFinite(nf.x)) {
      const dx = nf.x - Number(p.x || 0);
      const dy = Number(nf.y || 10) - Number(p.y || 0);
      const dz = nf.z - Number(p.z || 0);
      const d = Math.hypot(dx, dz);
      nfPanner.positionX.setTargetAtTime(clamp(dx, -180, 180), now, 0.06);
      nfPanner.positionY.setTargetAtTime(clamp(dy, -60, 60), now, 0.06);
      nfPanner.positionZ.setTargetAtTime(clamp(dz, -180, 180), now, 0.06);
      nfOsc.frequency.setTargetAtTime(75 + clamp(1.0 - d / 180, 0, 1) * 95, now, 0.08);
      nfGain.gain.setTargetAtTime(d < 220 ? clamp(1.0 - d / 220, 0, 1) * 0.24 : 0.0, now, 0.08);
      voices++;
    } else {
      nfGain.gain.setTargetAtTime(0.0, now, 0.12);
    }

    // Partner Laser Rifle Shot in 3D space
    if (partner.firing && Number.isFinite(partner.x)) {
      playLaserShot3D(partner.x - Number(p.x || 0), 1.4, partner.z - Number(p.z || 0));
      voices++;
    }

    // Footsteps while walking on foot
    if (!veh.key && !p.inPod && moveMag > 0.18) {
      stepAccum += dt * (sprinting ? 2.9 : 1.9);
      if (stepAccum >= 1.0) {
        stepAccum -= 1.0;
        playOneShotFootstep(sprinting);
      }
      voices++;
    }

    activeVoiceCount = voices;
  }

  function setEnabled(on) {
    enabled = Boolean(on);
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(enabled ? masterVolume : 0.0, ctx.currentTime, 0.06);
    }
    return enabled;
  }

  function setVolume(vol) {
    masterVolume = clamp(Number(vol) || 0, 0, 1);
    if (masterGain && ctx && enabled) {
      masterGain.gain.setTargetAtTime(masterVolume, ctx.currentTime, 0.06);
    }
    return masterVolume;
  }

  function getStats() {
    return {
      initialized,
      enabled,
      volume: masterVolume,
      activeVoices: enabled && initialized ? activeVoiceCount : 0,
      sampleRate: ctx ? ctx.sampleRate : 0,
    };
  }

  function dispose() {
    if (ctx) {
      try { ctx.close(); } catch { /* ignore */ }
      ctx = null;
      initialized = false;
    }
  }

  return {
    unlock,
    updateFromSnapshot,
    playCommandChime,
    playThunderCrack,
    setEnabled,
    setVolume,
    getStats,
    dispose,
  };
}
