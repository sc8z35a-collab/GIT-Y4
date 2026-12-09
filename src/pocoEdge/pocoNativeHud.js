/**
 * POCO F7 — 120Hz Native-DPI Separated Tactical Radar, Partner Speech Banner & Budget HUD
 *
 * Renders razor-sharp text & radar graphics directly on POCO F7's native 1.5K OLED display
 * completely decoupled from T4's H.264/JPEG video compression — freeing 100% of T4 video bitrate
 * for pure 3D visuals while keeping HUD crisp even on low mobile bandwidth!
 */

const LANDMARKS = [
  { x: 1.5, z: 4.5, label: '🏠', color: '#38bdf8' },
  { x: 380.0, z: 640.0, label: '🌾', color: '#4ade80' },
  { x: -145.0, z: 29910.0, label: '🛸', color: '#c084fc' },
];

export function createPocoNativeHud(radarCanvas, subtitleEl, budgetPillEl) {
  const ctx = radarCanvas ? radarCanvas.getContext('2d') : null;
  let lastSnap = null;
  let lastSpeechText = '';
  let lastSpeechAt = 0;

  function resizeRadar() {
    if (!radarCanvas) return;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const size = 128;
    const px = Math.round(size * dpr);
    if (radarCanvas.width !== px || radarCanvas.height !== px) {
      radarCanvas.width = px;
      radarCanvas.height = px;
    }
  }

  function updateSnapshot(snap) {
    if (!snap) return;
    lastSnap = snap;
    if (snap.partner?.speechJp && snap.partner.speechJp !== lastSpeechText) {
      lastSpeechText = snap.partner.speechJp;
      lastSpeechAt = performance.now();
    }
    drawRadar();
    renderSubtitle(snap);
  }

  function showInterimVoice(textJp) {
    if (!subtitleEl) return;
    subtitleEl.classList.remove('hidden');
    subtitleEl.innerHTML = `<span style="color:#f472b6;font-weight:700;">🎤 聞き取り中:</span> 「${escapeHtml(textJp)}」`;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function renderSubtitle(snap) {
    if (!subtitleEl) return;
    const p = snap?.partner;
    if (!p || !p.speechJp) {
      if (performance.now() - lastSpeechAt > 12000) subtitleEl.classList.add('hidden');
      return;
    }
    subtitleEl.classList.remove('hidden');
    const stTag = p.stateJp ? `<span style="color:#7dd3fc;margin-left:6px;font-size:10px;">[${escapeHtml(p.stateJp)}]</span>` : '';
    const trTag = Number.isFinite(p.trust) ? `<span style="color:#fde68a;margin-left:6px;font-size:10px;">♥${Math.round(p.trust)}</span>` : '';
    subtitleEl.innerHTML = `<strong style="color:#c084fc;">✨ ${escapeHtml(p.nameJp || 'アイラ・GOD')}</strong>${stTag}${trTag}<div style="margin-top:2px;color:#f8fafc;">「${escapeHtml(p.speechJp)}」</div>`;
  }

  function drawRadar() {
    if (!ctx || !radarCanvas) return;
    resizeRadar();
    const w = radarCanvas.width;
    const h = radarCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = w * 0.45;
    const rangeM = 180.0; // 180m tactical radius

    ctx.clearRect(0, 0, w, h);

    // Circular radar background
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(4, 10, 24, 0.72)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, w * 0.012);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.stroke();
    ctx.clip();

    // Concentric distance rings (60m / 120m)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
    ctx.lineWidth = 1;
    for (const frac of [0.33, 0.66]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    const pl = lastSnap?.player || { x: 0, z: 0, yaw: 0 };
    const px = Number(pl.x || 0);
    const pz = Number(pl.z || 0);
    const yaw = Number(pl.yaw || 0);
    // Rotate world into player-up radar space!
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const worldToRadar = (wx, wz) => {
      const dx = wx - px;
      const dz = wz - pz;
      // Forward = (-sinY, -cosY), Right = (cosY, -sinY)
      const right = dx * cosY - dz * sinY;
      const fwd = -dx * sinY - dz * cosY;
      return {
        rx: cx + (right / rangeM) * r,
        ry: cy - (fwd / rangeM) * r,
        dist: Math.hypot(dx, dz),
      };
    };

    // Player view cone
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r * 0.55, -Math.PI * 0.5 - 0.52, -Math.PI * 0.5 + 0.52);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fill();

    // Landmarks (clamped to radar edge if distant)
    ctx.font = `${Math.round(w * 0.095)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lm of LANDMARKS) {
      const pt = worldToRadar(lm.x, lm.z);
      let lx = pt.rx, ly = pt.ry;
      const dr = Math.hypot(lx - cx, ly - cy);
      if (dr > r * 0.86) {
        lx = cx + ((lx - cx) / dr) * r * 0.86;
        ly = cy + ((ly - cy) / dr) * r * 0.86;
      }
      ctx.fillStyle = lm.color;
      ctx.fillText(lm.label, lx, ly);
    }

    // Smart Citizen Squad Dots
    const cits = lastSnap?.radarCitizens;
    if (Array.isArray(cits)) {
      for (let i = 0; i < cits.length; i++) {
        const c = cits[i];
        const pt = worldToRadar(px + c[0], pz + c[1]);
        if (Math.hypot(pt.rx - cx, pt.ry - cy) > r * 0.94) continue;
        const isSquad = (c[2] & 4) !== 0;
        ctx.fillStyle = isSquad ? '#fbbf24' : 'rgba(226, 232, 240, 0.72)';
        ctx.beginPath();
        ctx.arc(pt.rx, pt.ry, isSquad ? w * 0.025 : w * 0.017, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Partner アイラ・GOD (Glowing Cyan Marker)
    const partner = lastSnap?.partner;
    if (partner && Number.isFinite(partner.x)) {
      const pt = worldToRadar(partner.x, partner.z);
      let ax = pt.rx, ay = pt.ry;
      const dr = Math.hypot(ax - cx, ay - cy);
      if (dr > r * 0.9) { ax = cx + ((ax - cx) / dr) * r * 0.9; ay = cy + ((ay - cy) / dr) * r * 0.9; }
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(ax, ay, w * 0.036, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // NULL FIRE Threat Triangle (Pulsing Red!)
    const nf = lastSnap?.nullFire;
    if (nf && nf.active && Number.isFinite(nf.x)) {
      const pt = worldToRadar(nf.x, nf.z);
      let nx = pt.rx, ny = pt.ry;
      const dr = Math.hypot(nx - cx, ny - cy);
      if (dr > r * 0.88) { nx = cx + ((nx - cx) / dr) * r * 0.88; ny = cy + ((ny - cy) / dr) * r * 0.88; }
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(nx, ny - w * 0.045);
      ctx.lineTo(nx - w * 0.038, ny + w * 0.035);
      ctx.lineTo(nx + w * 0.038, ny + w * 0.035);
      ctx.closePath();
      ctx.fill();
    }

    // Player Center Chevron
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - w * 0.042);
    ctx.lineTo(cx - w * 0.032, cy + w * 0.032);
    ctx.lineTo(cx + w * 0.032, cy + w * 0.032);
    ctx.closePath();
    ctx.fill();

    // North Compass Pip
    const nPt = worldToRadar(px, pz - 100);
    const nd = Math.max(1, Math.hypot(nPt.rx - cx, nPt.ry - cy));
    const nX = cx + ((nPt.rx - cx) / nd) * (r * 0.88);
    const nY = cy + ((nPt.ry - cy) / nd) * (r * 0.88);
    ctx.fillStyle = '#fb7185';
    ctx.font = `bold ${Math.round(w * 0.085)}px sans-serif`;
    ctx.fillText('N', nX, nY);

    ctx.restore();
  }

  function updateBudgetBadge(gpuStats, audioStats, vaultStats) {
    if (!budgetPillEl) return;
    const gpuPct = gpuStats?.webglActive ? gpuStats.targetGpuPct : 5;
    const audioPct = audioStats?.enabled && audioStats?.initialized ? 4 : 0;
    const totalPct = Math.min(72, gpuPct + audioPct + 2);
    const fpsTxt = gpuStats?.displayFps ? `${gpuStats.displayFps}Hz` : '--Hz';
    const atwTxt = gpuStats?.atwReductionMs ? ` ATW-${gpuStats.atwReductionMs}ms` : '';
    const memTxt = vaultStats?.memoryCount ? ` 記憶:${vaultStats.memoryCount}` : '';
    budgetPillEl.textContent = `⚡POCO:${totalPct}% (${fpsTxt}${atwTxt}${memTxt})`;
  }

  return {
    updateSnapshot,
    showInterimVoice,
    updateBudgetBadge,
    drawRadar,
  };
}
