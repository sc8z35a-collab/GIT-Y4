/**
 * POCO F7 — Physics-Driven Linear Haptics Engine + Precision Gyro Aim
 *
 * Uses POCO F7's onboard hardware sensors & linear vibration motor — the one layer
 * cloud servers can NEVER replicate:
 *   - Vehicle rough-terrain & high-G cornering haptics
 *   - 1,000 km/h Hyper-Pod acceleration rumble
 *   - Thunder crack, NULL FIRE near-miss shockwave, and laser recoil taps
 *   - Precision Gyro Aim feeding BOTH 0ms TimeWarp AND T4 look stream!
 */

export function createPocoHapticsGyro(onGyroLookDelta) {
  const hasVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  let hapticsEnabled = true;
  let gyroEnabled = false;
  let gyroSens = 1.8;
  let lastVibAt = 0;
  let lastAlpha = null;
  let lastBeta = null;
  let gyroListening = false;

  function pulse(pattern, minGapMs = 140) {
    if (!hapticsEnabled || !hasVibrate) return false;
    const now = performance.now();
    if (now - lastVibAt < minGapMs) return false;
    lastVibAt = now;
    try {
      navigator.vibrate(pattern);
      return true;
    } catch {
      return false;
    }
  }

  function updateFromSnapshot(snap) {
    if (!hapticsEnabled || !snap) return;
    const env = snap.env || {};
    const veh = snap.vehicle || {};
    const p = snap.player || {};
    const nf = snap.nullFire || {};
    const partner = snap.partner || {};

    if (Number(env.thunderFlash || 0) > 0.55) {
      pulse([45, 30, 85], 2500);
      return;
    }
    if (nf.active && Number(nf.dist || 999) < 35) {
      pulse([35, 45, 35], 650);
      return;
    }
    const gMag = Math.hypot(Number(veh.latG || 0), Number(veh.lonG || 0));
    if (veh.key && gMag > 0.75) {
      pulse([Math.min(40, Math.round(14 + gMag * 18))], 260);
      return;
    }
    if (p.inPod && Number(p.podSpeedKmh || 0) > 250) {
      pulse([18], 320);
      return;
    }
    if (partner.firing) {
      pulse([14], 450);
    }
  }

  function handleOrientation(ev) {
    if (!gyroEnabled) return;
    const a = ev.alpha;
    const b = ev.beta;
    if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return;
    if (lastAlpha !== null && lastBeta !== null) {
      let da = a - lastAlpha;
      if (da > 180) da -= 360;
      if (da < -180) da += 360;
      const db = b - lastBeta;
      if (Math.abs(da) > 0.04 || Math.abs(db) > 0.04) {
        const dx = -da * gyroSens * 3.2;
        const dy = -db * gyroSens * 2.6;
        if (typeof onGyroLookDelta === 'function') onGyroLookDelta(dx, dy);
      }
    }
    lastAlpha = a;
    lastBeta = b;
  }

  async function setGyroEnabled(on) {
    gyroEnabled = Boolean(on);
    lastAlpha = null;
    lastBeta = null;
    if (gyroEnabled && typeof window !== 'undefined') {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try {
          const perm = await DeviceOrientationEvent.requestPermission();
          if (perm !== 'granted') { gyroEnabled = false; return false; }
        } catch {
          gyroEnabled = false;
          return false;
        }
      }
      if (!gyroListening) {
        window.addEventListener('deviceorientation', handleOrientation);
        gyroListening = true;
      }
    }
    return gyroEnabled;
  }

  function setHapticsEnabled(on) {
    hapticsEnabled = Boolean(on);
    if (hapticsEnabled) pulse([20], 0);
    return hapticsEnabled;
  }

  function setGyroSensitivity(v) {
    gyroSens = Math.max(0.4, Math.min(4.5, Number(v) || 1.8));
    return gyroSens;
  }

  function dispose() {
    if (gyroListening && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', handleOrientation);
      gyroListening = false;
    }
  }

  return {
    pulse,
    updateFromSnapshot,
    setHapticsEnabled,
    setGyroEnabled,
    setGyroSensitivity,
    getStats: () => ({ hasVibrate, hapticsEnabled, gyroEnabled, gyroSens }),
    dispose,
  };
}
