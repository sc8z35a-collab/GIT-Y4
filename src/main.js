import { HOUSE } from './planData.js';
import { HYPER_HOME_STATION, HYPER_NULL_STATION, HYPER_POD_LINE } from './hyperPodData.js';
import { FirstPersonHouseExplorer } from './scene3d.js';
import { prepareTerrenoGeomorphologyAsync } from './terreno/terrenoGeomorphology.js';
import { isDevLiteActive, installDevLiteKeyTrigger, wasBootedInDevLite } from './devLiteMode.js';

const STORAGE_SENS_KEY = 'narrow50_cam_sens';
const STORAGE_SM11S_KEY = 'narrow50_sm11s';
const MAX_AI_WEIGHTS_BYTES = 32 * 1024 * 1024;
const MAX_PARTNER_AETHER_BYTES = 1300 * 1024 * 1024; // Up to 2.3B Q4_ROW (~1.15GB)

const canvas3dEl = document.getElementById('canvas-3d');
const webglErrorEl = document.getElementById('webgl-error');
const webglErrorMsgEl = document.getElementById('webgl-error-msg');
const hudTopEl = document.getElementById('hud-top');
const touchLayerEl = document.getElementById('touch-layer');
const reticleEl = document.getElementById('reticle');
const interactPromptEl = document.getElementById('interact-prompt');
const interactLabelEl = document.getElementById('interact-label');

const btnMap = document.getElementById('btn-map');
const btnSettings = document.getElementById('btn-settings');
const settingsSheet = document.getElementById('settings-sheet');
const btnCloseSettings = document.getElementById('btn-close-settings');
const inputSens = document.getElementById('input-sens');
const sensValEl = document.getElementById('sens-val');
const selectResolution = document.getElementById('select-resolution');
const resMetaEl = document.getElementById('res-meta');
const toggleSm11s = document.getElementById('toggle-sm11s');
const selectWeather = document.getElementById('select-weather');
const weatherMetaEl = document.getElementById('weather-meta');
const toggleAutoWeather = document.getElementById('toggle-auto-weather');
const toggleJetFlight = document.getElementById('toggle-jet-flight');
const toggleStorm = document.getElementById('toggle-storm');
const toggleNullFire = document.getElementById('toggle-nullfire');
const btnNullFireSpawn = document.getElementById('btn-nullfire-spawn');
const toggleLight = document.getElementById('toggle-light');
const toggleAudio = document.getElementById('toggle-audio');
const togglePerfCb = document.getElementById('toggle-perf');
const toggleDevLite = document.getElementById('toggle-dev-lite');
const btnSummonNf = document.getElementById('btn-summon-nf');
const btnFullscreen = document.getElementById('btn-fullscreen');
const btnDriveExitSettings = document.getElementById('btn-drive-exit-settings');
const btnInstall = document.getElementById('btn-install');
const btnEnterLandscape = document.getElementById('btn-enter-landscape');
const apexAiMetaEl = document.getElementById('apex-ai-meta');
const apexAiBadgeEl = document.getElementById('apex-ai-badge');
const btnAiImport = document.getElementById('btn-ai-import');
const btnAiReset = document.getElementById('btn-ai-reset');
const inputAiWeights = document.getElementById('input-ai-weights');
const npcAiMetaEl = document.getElementById('npc-ai-meta');
const npcAiBadgeEl = document.getElementById('npc-ai-badge');
const btnNpcAiImport = document.getElementById('btn-npc-ai-import');
const btnNpcAiReset = document.getElementById('btn-npc-ai-reset');
const inputNpcAiWeights = document.getElementById('input-npc-ai-weights');
const aeroAiMetaEl = document.getElementById('aero-ai-meta');
const aeroAiBadgeEl = document.getElementById('aero-ai-badge');
const btnAeroAiImport = document.getElementById('btn-aero-ai-import');
const btnAeroAiReset = document.getElementById('btn-aero-ai-reset');
const inputAeroAiWeights = document.getElementById('input-aero-ai-weights');
const wildAiMetaEl = document.getElementById('wild-ai-meta');
const wildAiBadgeEl = document.getElementById('wild-ai-badge');
const btnWildAiImport = document.getElementById('btn-wild-ai-import');
const btnWildAiReset = document.getElementById('btn-wild-ai-reset');
const inputWildAiWeights = document.getElementById('input-wild-ai-weights');
const partnerAiMetaEl = document.getElementById('partner-ai-meta');
const partnerAiBadgeEl = document.getElementById('partner-ai-badge');
const btnPartnerAiImport = document.getElementById('btn-partner-ai-import');
const btnPartnerAiReset = document.getElementById('btn-partner-ai-reset');
const inputPartnerAiWeights = document.getElementById('input-partner-ai-weights');
const g52jMetaEl = document.getElementById('g52j-meta');
const g52jBadgeEl = document.getElementById('g52j-badge');
const btnG52jOffer = document.getElementById('btn-g52j-offer');
const btnG52jConnect = document.getElementById('btn-g52j-connect');
const btnG52jDisconnect = document.getElementById('btn-g52j-disconnect');
const inputG52jCode = document.getElementById('input-g52j-code');
const partnerHudPill = document.getElementById('partner-hud-pill');
const partnerHudName = document.getElementById('partner-hud-name');
const partnerHudTier = document.getElementById('partner-hud-tier');
const partnerHudState = document.getElementById('partner-hud-state');
const partnerHudSpeech = document.getElementById('partner-hud-speech');
const inputPartnerChat = document.getElementById('input-partner-chat');
const btnPartnerChatSend = document.getElementById('btn-partner-chat-send');
const renoMetaEl = document.getElementById('reno-meta');
const renoBadgeEl = document.getElementById('reno-badge');
const btnRenoOffer = document.getElementById('btn-reno-offer');
const btnRenoConnect = document.getElementById('btn-reno-connect');
const btnRenoDisconnect = document.getElementById('btn-reno-disconnect');
const inputRenoCode = document.getElementById('input-reno-code');
const togglePocoZeroAi = document.getElementById('toggle-poco-zero-ai');
const cluster4MetaEl = document.getElementById('cluster4-meta');
const cluster4BadgeEl = document.getElementById('cluster4-badge');
const btnColabAllConnect = document.getElementById('btn-colab-all-connect');
const btnColabAllDisconnect = document.getElementById('btn-colab-all-disconnect');
const colabCpu1MetaEl = document.getElementById('colab-cpu1-meta');
const colabCpu1BadgeEl = document.getElementById('colab-cpu1-badge');
const btnColabCpu1Connect = document.getElementById('btn-colab-cpu1-connect');
const btnColabCpu1Disconnect = document.getElementById('btn-colab-cpu1-disconnect');
const inputColabCpu1Url = document.getElementById('input-colab-cpu1-url');
const colabCpuMetaEl = document.getElementById('colab-cpu-meta');
const colabCpuBadgeEl = document.getElementById('colab-cpu-badge');
const btnColabCpuConnect = document.getElementById('btn-colab-cpu-connect');
const btnColabCpuDisconnect = document.getElementById('btn-colab-cpu-disconnect');
const inputColabCpuUrl = document.getElementById('input-colab-cpu-url');
const colabCpu3MetaEl = document.getElementById('colab-cpu3-meta');
const colabCpu3BadgeEl = document.getElementById('colab-cpu3-badge');
const btnColabCpu3Connect = document.getElementById('btn-colab-cpu3-connect');
const btnColabCpu3Disconnect = document.getElementById('btn-colab-cpu3-disconnect');
const inputColabCpu3Url = document.getElementById('input-colab-cpu3-url');
const colabCpu4MetaEl = document.getElementById('colab-cpu4-meta');
const colabCpu4BadgeEl = document.getElementById('colab-cpu4-badge');
const btnColabCpu4Connect = document.getElementById('btn-colab-cpu4-connect');
const btnColabCpu4Disconnect = document.getElementById('btn-colab-cpu4-disconnect');
const inputColabCpu4Url = document.getElementById('input-colab-cpu4-url');
const colabCpu5MetaEl = document.getElementById('colab-cpu5-meta');
const colabCpu5BadgeEl = document.getElementById('colab-cpu5-badge');
const btnColabCpu5Connect = document.getElementById('btn-colab-cpu5-connect');
const btnColabCpu5Disconnect = document.getElementById('btn-colab-cpu5-disconnect');
const inputColabCpu5Url = document.getElementById('input-colab-cpu5-url');

const perfPanel = document.getElementById('perf-panel');
const perfGrid = document.getElementById('perf-grid');

const statusToastEl = document.getElementById('status-toast');
const nullFireDamageFx = document.getElementById('nullfire-damage-fx');
const nullFirePointer = document.getElementById('nullfire-pointer');
const nfPointerArrow = document.getElementById('nf-pointer-arrow');
const nfPointerDist = document.getElementById('nf-pointer-dist');
const nullFireHud = document.getElementById('nullfire-hud');
const nfDistVal = document.getElementById('nf-dist-val');
const nfAltVal = document.getElementById('nf-alt-val');
const nfSpeedVal = document.getElementById('nf-speed-val');
const nfHp1 = document.getElementById('nf-hp-1');
const nfHp2 = document.getElementById('nf-hp-2');
const nullFireDeathOverlay = document.getElementById('nullfire-death-overlay');
const nfDeathStats = document.getElementById('nf-death-stats');
const btnNullFireRespawn = document.getElementById('btn-nullfire-respawn');
const driveHudEl = document.getElementById('drive-hud');
const driveSpeedPillEl = document.getElementById('drive-speed-pill');
const driveSpeedValEl = document.getElementById('drive-speed-val');
const btnDriveAuto = document.getElementById('btn-drive-auto');
const btnDriveCam = document.getElementById('btn-drive-cam');
const btnDriveExit = document.getElementById('btn-drive-exit');
const k11FlightControls = document.getElementById('k11-flight-controls');
const k11AltValEl = document.getElementById('k11-alt-val');
const k11FuelValEl = document.getElementById('k11-fuel-val');
const k11WindValEl = document.getElementById('k11-wind-val');
const btnK11Up = document.getElementById('btn-k11-up');
const btnK11Down = document.getElementById('btn-k11-down');
const btnK11Silo = document.getElementById('btn-k11-silo');
const btnK11Refuel = document.getElementById('btn-k11-refuel');
const btnK11CallRv = document.getElementById('btn-k11-call-rv');
const btnK11CallArmor = document.getElementById('btn-k11-call-armor');
const nfFlightControls = document.getElementById('nf-flight-controls');
const nfPhaseValEl = document.getElementById('nf-phase-val');
const nfAltValEl = document.getElementById('nforce-alt-val');
const nfEtaSepEl = document.getElementById('nf-eta-sep');
const nfEtaValEl = document.getElementById('nf-eta-val');
const btnNfUp = document.getElementById('btn-nf-up');
const btnNfDown = document.getElementById('btn-nf-down');
const btnNfAscent = document.getElementById('btn-nf-ascent');
const btnNfDest = document.getElementById('btn-nf-dest');
const btnNfOrbit = document.getElementById('btn-nf-orbit');
const btnNfLand = document.getElementById('btn-nf-land');
const nfDestPanel = document.getElementById('nf-dest-panel');
const nfDestSubEl = document.getElementById('nf-dest-sub');
const btnCloseNfDest = document.getElementById('btn-close-nf-dest');
const nfCatBar = document.getElementById('nf-cat-bar');
const nfDestGrid = document.getElementById('nf-dest-grid');
const nfGuideCard = document.getElementById('nf-guide-card');
const btnCloseNfGuide = document.getElementById('btn-close-nf-guide');
const nfGuideNameEl = document.getElementById('nf-guide-name');
const nfGuideElevEl = document.getElementById('nf-guide-elev');
const nfGuideDescEl = document.getElementById('nf-guide-desc');
const btnNfGuideNext = document.getElementById('btn-nf-guide-next');
const btnNfGuideOrbit = document.getElementById('btn-nf-guide-orbit');
const btnNfGuideLand = document.getElementById('btn-nf-guide-land');

const vehJetControls = document.getElementById('veh-jet-controls');
const btnDriveJetPerm = document.getElementById('btn-drive-jet-perm');
const vehJetFlightPad = document.getElementById('veh-jet-flight-pad');
const vehJetCountValEl = document.getElementById('veh-jet-count-val');
const vehJetAltValEl = document.getElementById('veh-jet-alt-val');
const btnVehJetUp = document.getElementById('btn-veh-jet-up');
const btnVehJetDown = document.getElementById('btn-veh-jet-down');
const autopilotStopChip = document.getElementById('autopilot-stop-chip');
const autopilotStopLabel = document.getElementById('autopilot-stop-label');

const podHudEl = document.getElementById('pod-hud');
const podPhaseValEl = document.getElementById('pod-phase-val');
const podRemValEl = document.getElementById('pod-rem-val');
const podSpeedValEl = document.getElementById('pod-speed-val');
const btnPodAction = document.getElementById('btn-pod-action');

const mobileActionsEl = document.getElementById('mobile-actions');
const mobCrouch = document.getElementById('mob-crouch');

const mapModal = document.getElementById('map-modal');
const terreno2dPanel = document.getElementById('terreno-2d-panel');
const terreno3dPanel = document.getElementById('terreno-3d-panel');
const terreno3dLabelsCanvas = document.getElementById('terreno-3d-labels');
const btnMap2d = document.getElementById('btn-map-2d');
const btnMap3d = document.getElementById('btn-map-3d');
const map3dVehSeg = document.getElementById('map3d-veh-seg');
const btnMap3dStop = document.getElementById('btn-map3d-stop');
const btnMap3dFocus = document.getElementById('btn-map3d-focus');
const btnMap3dOverview = document.getElementById('btn-map3d-overview');
const btnMap3dZoomIn = document.getElementById('btn-map3d-zoom-in');
const btnMap3dZoomOut = document.getElementById('btn-map3d-zoom-out');
const map3dMetaLine = document.getElementById('map3d-meta-line');
const btnCloseMap = document.getElementById('btn-close-map');

const joyZone = document.getElementById('joy-zone');
const joyBase = document.getElementById('joy-base');
const joyKnob = document.getElementById('joy-knob');
const lookZone = document.getElementById('look-zone');

let mapVisible = false;
let mapMode = '2d'; // '2d' | '3d'
let settingsVisible = false;
let nfDestVisible = false;
let nfActiveCategory = 'all';
let nfLastState = null;
let perfVisible = false;
let isDriving = false;
let inHyperPodHud = false;
let lastPodHudState = null;
let isPlayerDead = false;
let deathShownAtMs = 0;
let hitFlashTimer = null;
let lastNullFireState = null;
let hasActiveAutopilot = false;
let selectedAutopilotVehicle = 'camper'; // 'kei' | 'camper' | 'armor' | 'k11' | 'null_force'
let terrenoMap2d = null;
let toastTimer = null;
let lastPose = { floor: HOUSE.spawnFloor, sheetIndex: 4, floorCode: '1F', x: 1.62, z: 6.25, yaw: Math.PI, todId: 'day', dx: 0, dz: 1 };

// Shared touch / climb state (reset on overlay open, blur, visibilitychange, or cancel)
let joyTouchId = null;
let joyOrigin = { x: 0, y: 0 };
let lookTouchId = null;
let lookLast = { x: 0, y: 0 };
let lookMoved = 0;
let activeClimbPointerId = null;
let activeClimbBtn = null;

function releaseClimbHold() {
  activeClimbPointerId = null;
  if (activeClimbBtn) {
    activeClimbBtn.classList.remove('active');
    activeClimbBtn = null;
  }
  if (btnK11Up) btnK11Up.classList.remove('active');
  if (btnK11Down) btnK11Down.classList.remove('active');
  if (btnVehJetUp) btnVehJetUp.classList.remove('active');
  if (btnVehJetDown) btnVehJetDown.classList.remove('active');
  if (btnNfUp) btnNfUp.classList.remove('active');
  if (btnNfDown) btnNfDown.classList.remove('active');
  if (explorer && typeof explorer.setK11ClimbInput === 'function') {
    explorer.setK11ClimbInput(0);
  }
  if (explorer && typeof explorer.setVehicleJetClimbInput === 'function') {
    explorer.setVehicleJetClimbInput(0);
  }
  if (explorer && typeof explorer.setNullForceClimbInput === 'function') {
    explorer.setNullForceClimbInput(0);
  }
}

function releaseAllTouchInputs() {
  if (joyTouchId !== null) {
    joyTouchId = null;
    if (joyKnob) joyKnob.style.transform = 'translate(0px, 0px)';
    if (joyBase) joyBase.classList.add('joy-base-idle');
    if (explorer && typeof explorer.setVirtualMove === 'function') {
      explorer.setVirtualMove(0, 0, false);
    }
  }
  if (lookTouchId !== null) {
    lookTouchId = null;
    lookMoved = 0;
  }
  releaseClimbHold();
}

function exitPointerLockSafe() {
  try {
    if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
      document.exitPointerLock();
    }
  } catch (_) {}
}

function playUi(kind) {
  try {
    if (explorer && explorer.audio && typeof explorer.audio.playUiSound === 'function') {
      explorer.audio.playUiSound(kind);
    }
  } catch (_) {}
}

function showStatusToast(message, kind = 'info') {
  if (!statusToastEl || !message) return;
  statusToastEl.textContent = String(message);
  statusToastEl.classList.remove('hidden', 'toast-warn', 'toast-ok');
  if (kind === 'warn' || kind === 'error') statusToastEl.classList.add('toast-warn');
  else if (kind === 'ok' || kind === 'success') statusToastEl.classList.add('toast-ok');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    statusToastEl.classList.add('hidden');
    toastTimer = null;
  }, 4200);
}

function setSelectedAutopilotVehicle(v) {
  selectedAutopilotVehicle = (v === 'kei' || v === 'armor' || v === 'k11' || v === 'null_force') ? v : 'camper';
  if (explorer && explorer.setSelectedAutopilotVehicle) {
    explorer.setSelectedAutopilotVehicle(selectedAutopilotVehicle);
  }
  if (terrenoMap2d && terrenoMap2d.getSelectedVehicle && terrenoMap2d.getSelectedVehicle() !== selectedAutopilotVehicle) {
    terrenoMap2d.setSelectedVehicle(selectedAutopilotVehicle);
  }
  if (map3dVehSeg) {
    const btns = map3dVehSeg.querySelectorAll('[data-veh]');
    btns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-veh') === selectedAutopilotVehicle));
  }
}

// ---- Service Worker Registration ----
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}

// ---- Automatic Mobile Landscape Fullscreen Controller ----
const isTouchDevice = () =>
  window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0;

function isFullscreenActive() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

async function enterLandscapeFullscreen() {
  let entered = isFullscreenActive();
  try {
    if (!entered) {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' });
        entered = isFullscreenActive();
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
        entered = isFullscreenActive();
      }
    }
  } catch (_) {}
  try {
    if (screen.orientation && screen.orientation.lock) {
      await screen.orientation.lock('landscape');
    }
  } catch (_) {}
  syncFullscreenUi();
  return entered;
}

async function toggleFullscreen() {
  if (isFullscreenActive()) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (_) {}
  } else {
    await enterLandscapeFullscreen();
  }
  syncFullscreenUi();
}

function syncFullscreenUi() {
  if (btnFullscreen) {
    btnFullscreen.classList.toggle('active', isFullscreenActive());
  }
}

document.addEventListener('fullscreenchange', syncFullscreenUi);
document.addEventListener('webkitfullscreenchange', syncFullscreenUi);

let autoFsAttempts = 0;
let autoFsInFlight = false;
function detachAutoFsListeners() {
  window.removeEventListener('pointerdown', tryAutoMobileFullscreen);
  window.removeEventListener('touchstart', tryAutoMobileFullscreen);
}
async function tryAutoMobileFullscreen() {
  if (autoFsInFlight || !isTouchDevice()) {
    if (!isTouchDevice()) detachAutoFsListeners();
    return;
  }
  if (isFullscreenActive() || autoFsAttempts >= 3) {
    detachAutoFsListeners();
    return;
  }
  autoFsInFlight = true;
  autoFsAttempts++;
  try {
    const ok = await enterLandscapeFullscreen();
    if (ok || autoFsAttempts >= 3) detachAutoFsListeners();
  } finally {
    autoFsInFlight = false;
  }
}
if (isTouchDevice()) {
  window.addEventListener('pointerdown', tryAutoMobileFullscreen, { passive: true });
  window.addEventListener('touchstart', tryAutoMobileFullscreen, { passive: true });
}
if (btnEnterLandscape) {
  btnEnterLandscape.addEventListener('click', () => enterLandscapeFullscreen());
}

// ---- PWA Install Prompt (Inside Settings) ----
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (btnInstall) btnInstall.classList.remove('hidden');
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (btnInstall) btnInstall.classList.add('hidden');
});
if (btnInstall) {
  btnInstall.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    const promptEvt = deferredInstallPrompt;
    deferredInstallPrompt = null;
    btnInstall.classList.add('hidden');
    try {
      await promptEvt.prompt();
      await promptEvt.userChoice;
    } catch (_) {}
  });
}

// ---- Pinnacle 2D-Only Cartographic Map Controller (Lazy-Loaded via Dynamic import()) ----
let terrenoMap2dPromise = null;
async function ensureMap2D() {
  if (terrenoMap2d) return terrenoMap2d;
  if (!explorer || !explorer.terreno || !terreno2dPanel) return null;
  if (terrenoMap2dPromise) return terrenoMap2dPromise;
  const mapCallbacks = {
    onChangeAutopilotVehicle: (vehKey) => {
      playUi('ui_toggle');
      setSelectedAutopilotVehicle(vehKey);
    },
    onToggleJetFlight: (enabled) => {
      playUi('ui_toggle');
      applyJetFlight(enabled, false);
    },
    onSelectDynamicTarget: (kind, vehKey) => {
      if (!explorer || !kind) return;
      playUi('waypoint_set');
      const key = vehKey || selectedAutopilotVehicle;
      explorer.startCamperAutopilotToDynamic(key, kind);
    },
    onSelectWorldPoint: (wx, wz, vehKey) => {
      if (!explorer) return;
      playUi('waypoint_set');
      const key = vehKey || selectedAutopilotVehicle;
      explorer.startCamperAutopilotTo(key, wx, wz, 'custom');
    },
    onCancelAutopilot: (vehKey) => {
      if (!explorer) return;
      playUi('ui_toggle');
      explorer.cancelAutopilot(vehKey || null);
      if (terrenoMap2d && lastPose) requestAnimationFrame(() => terrenoMap2d.render(lastPose));
    },
    onZoomTick: (zoomIn) => {
      playUi(zoomIn ? 'zoom_in' : 'zoom_out');
    },
  };
  terrenoMap2dPromise = (typeof explorer.terreno.getOrCreateMap2DAsync === 'function'
    ? explorer.terreno.getOrCreateMap2DAsync(mapCallbacks)
    : Promise.resolve(explorer.terreno.getOrCreateMap2D(mapCallbacks))
  ).then((m2d) => {
    terrenoMap2d = m2d;
    if (m2d) {
      m2d.mount(terreno2dPanel);
      m2d.setSelectedVehicle(selectedAutopilotVehicle);
      if (m2d.setJetPermitted && explorer && typeof explorer.isJetFlightPermitted === 'function') {
        m2d.setJetPermitted(explorer.isJetFlightPermitted());
      }
    }
    return m2d;
  }).catch(() => {
    terrenoMap2dPromise = null;
    return null;
  });
  return terrenoMap2dPromise;
}

function setMapMode(mode) {
  const next = mode === '3d' ? '3d' : '2d';
  if (next !== mapMode) playUi('ui_toggle');
  mapMode = next;
  if (mapModal) {
    mapModal.classList.toggle('mode-2d', mapMode === '2d');
    mapModal.classList.toggle('mode-3d', mapMode === '3d');
  }
  if (terreno2dPanel) terreno2dPanel.classList.toggle('hidden', mapMode !== '2d');
  if (terreno3dPanel) terreno3dPanel.classList.toggle('hidden', mapMode !== '3d');
  if (btnMap2d) {
    btnMap2d.classList.toggle('active', mapMode === '2d');
    btnMap2d.setAttribute('aria-pressed', String(mapMode === '2d'));
  }
  if (btnMap3d) {
    btnMap3d.classList.toggle('active', mapMode === '3d');
    btnMap3d.setAttribute('aria-pressed', String(mapMode === '3d'));
  }
  if (explorer && typeof explorer.setMapMode === 'function') {
    explorer.setMapMode(mapMode);
  }
  if (mapVisible) {
    if (mapMode === '3d') {
      const m3d = explorer && typeof explorer.getOrCreateMap3D === 'function' ? explorer.getOrCreateMap3D() : null;
      if (m3d && lastPose) {
        m3d.syncPlayerPose(lastPose);
      }
      if (btnMap3dStop) btnMap3dStop.classList.toggle('hidden', !hasActiveAutopilot);
    } else {
      ensureMap2D().then((m2d) => {
        if (mapVisible && mapMode === '2d' && m2d && lastPose) {
          requestAnimationFrame(() => m2d.render(lastPose));
        }
      });
    }
  }
}

function renderMap3DLabels(m3d, pose) {
  if (!terreno3dLabelsCanvas || !m3d) return;
  const cw = terreno3dLabelsCanvas.clientWidth || window.innerWidth;
  const ch = terreno3dLabelsCanvas.clientHeight || window.innerHeight;
  if (!(cw > 0) || !(ch > 0)) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const bw = Math.round(cw * dpr);
  const bh = Math.round(ch * dpr);
  if (terreno3dLabelsCanvas.width !== bw || terreno3dLabelsCanvas.height !== bh) {
    terreno3dLabelsCanvas.width = bw;
    terreno3dLabelsCanvas.height = bh;
  }
  const ctx = terreno3dLabelsCanvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const labels = m3d.getProjectedLabels ? m3d.getProjectedLabels(cw, ch) : [];
  labels.sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2));
  const placed = [];

  for (let i = 0; i < labels.length; i++) {
    const lb = labels[i];
    ctx.font = '700 11px "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif';
    const wMain = ctx.measureText(lb.text || '').width;
    ctx.font = '600 9.5px ui-monospace, monospace';
    const wSub = lb.sub ? ctx.measureText(lb.sub).width : 0;
    const boxW = Math.max(wMain, wSub) + 18;
    const boxH = lb.sub ? 30 : 20;
    const bx = lb.x - boxW * 0.5;
    let by = lb.y - boxH;
    if (bx + boxW < 8 || bx > cw - 8 || by + boxH < 8 || by > ch - 8) continue;

    // De-overlap: skip crowded minor peaks; smoothly nudge primary hubs vertically so zero labels collide!
    const collidesAny = (candY) => {
      for (let j = 0; j < placed.length; j++) {
        const p = placed[j];
        if (bx < p.x + p.w + 4 && bx + boxW + 4 > p.x && candY < p.y + p.h + 4 && candY + boxH + 4 > p.y) {
          return true;
        }
      }
      return false;
    };
    if (collidesAny(by)) {
      if ((lb.priority ?? 2) >= 2) continue;
      let resolved = false;
      for (const offset of [-(boxH + 6), boxH + 6, -(boxH * 2 + 12), boxH * 2 + 12]) {
        const candY = by + offset;
        if (candY >= 48 && candY + boxH <= ch - 48 && !collidesAny(candY)) {
          by = candY;
          resolved = true;
          break;
        }
      }
      if (!resolved) continue;
    }
    placed.push({ x: bx, y: by, w: boxW, h: boxH });

    ctx.save();
    ctx.fillStyle = 'rgba(6, 13, 24, 0.72)';
    ctx.strokeStyle = lb.color || '#38bdf8';
    ctx.lineWidth = lb.priority === 0 ? 1.5 : 1.0;
    const r = 7;
    ctx.beginPath();
    ctx.moveTo(bx + r, by);
    ctx.lineTo(bx + boxW - r, by);
    ctx.quadraticCurveTo(bx + boxW, by, bx + boxW, by + r);
    ctx.lineTo(bx + boxW, by + boxH - r);
    ctx.quadraticCurveTo(bx + boxW, by + boxH, bx + boxW - r, by + boxH);
    ctx.lineTo(bx + r, by + boxH);
    ctx.quadraticCurveTo(bx, by + boxH, bx, by + boxH - r);
    ctx.lineTo(bx, by + r);
    ctx.quadraticCurveTo(bx, by, bx + r, by);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 11px "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif';
    ctx.fillText(lb.text, lb.x, lb.sub ? (by + 10.5) : (by + boxH * 0.5));
    if (lb.sub) {
      ctx.fillStyle = lb.color || '#7dd3fc';
      ctx.font = '600 9.5px ui-monospace, monospace';
      ctx.fillText(lb.sub, lb.x, by + 22);
    }
    ctx.restore();
  }

  if (btnMap3dStop) {
    const anyAuto = Boolean(
      pose?.autopilotRoutes?.kei || pose?.autopilotRoutes?.camper || pose?.autopilotRoutes?.armor || pose?.autopilotRoutes?.k11 || hasActiveAutopilot,
    );
    btnMap3dStop.classList.toggle('hidden', !anyAuto);
  }
  if (map3dMetaLine && pose) {
    const hp = pose.hyperPodPose;
    if (hp && hp.isMoving) {
      map3dMetaLine.textContent = `3D地形マップ • 150×200km • HYPER-POD ${Math.round(hp.speedKmh || 0)} km/h`;
    } else if (pose.room && pose.room.nameJp) {
      map3dMetaLine.textContent = `3D地形マップ • 150×200km • ${pose.room.nameJp}`;
    } else {
      map3dMetaLine.textContent = '3D地形マップ • 150×200km';
    }
  }
}

function updatePodHUD(active, state = null) {
  inHyperPodHud = Boolean(active);
  lastPodHudState = state;
  if (podHudEl) {
    podHudEl.classList.toggle('hidden', !inHyperPodHud || mapVisible || isPlayerDead);
  }
  if (!inHyperPodHud || !state) return;
  if (podSpeedValEl) podSpeedValEl.textContent = String(state.speedKmh ?? 0);
  if (podRemValEl) podRemValEl.textContent = ((state.remainingDistM ?? 0) / 1000).toFixed(1);
  if (podPhaseValEl) {
    const phaseMap = {
      DOCKED_HOME: '自宅B60F駅 停車中',
      DOCKED_NULL: 'NULL 100m駅 停車中',
      DOOR_CLOSING: '気密ドア閉鎖中',
      LEVITATING: '超電導磁気浮上',
      ACCELERATING: 'リニア超加速中',
      CRUISING: '1000km/h 巡航中',
      DECELERATING: '回生ブレーキ減速中',
      DOOR_OPENING: '到着・気密解除中',
    };
    podPhaseValEl.textContent = phaseMap[state.phase] || '待機中';
  }
  if (btnPodAction) {
    if (state.isMoving) {
      btnPodAction.disabled = !state.canSkip;
      btnPodAction.classList.toggle('is-skip', Boolean(state.canSkip));
      btnPodAction.textContent = state.canSkip ? '到着接近 (スキップ)' : '到着減速中...';
    } else if (state.phase === 'DOCKED_HOME' || state.phase === 'DOCKED_NULL') {
      btnPodAction.disabled = false;
      btnPodAction.classList.remove('is-skip');
      btnPodAction.textContent = state.phase === 'DOCKED_HOME' ? '1000km/h 発進 → NULL駅' : '1000km/h 帰還 → 自宅駅';
    } else {
      btnPodAction.disabled = true;
      btnPodAction.classList.remove('is-skip');
      btnPodAction.textContent = '発進シーケンス中...';
    }
  }
}

function syncGameplayOverlayVisibility() {
  const hideGameplay = mapVisible || isPlayerDead;
  if (hudTopEl) hudTopEl.classList.toggle('hidden', hideGameplay);
  if (touchLayerEl) touchLayerEl.classList.toggle('hidden', hideGameplay);
  if (reticleEl) reticleEl.classList.toggle('hidden', hideGameplay);
  if (partnerHudPill) {
    partnerHudPill.classList.toggle('hidden', hideGameplay || Boolean(explorer?.devLiteMode));
  }
  if (hideGameplay) {
    if (interactPromptEl) interactPromptEl.classList.add('hidden');
    if (mobileActionsEl) mobileActionsEl.classList.add('hidden');
    if (driveHudEl) driveHudEl.classList.add('hidden');
    if (autopilotStopChip) autopilotStopChip.classList.add('hidden');
    if (podHudEl) podHudEl.classList.add('hidden');
    if (nullFireHud) nullFireHud.classList.add('hidden');
    if (nullFirePointer) nullFirePointer.classList.add('hidden');
  } else {
    if (driveHudEl) driveHudEl.classList.toggle('hidden', !isDriving);
    if (mobileActionsEl) mobileActionsEl.classList.toggle('hidden', isDriving);
    if (autopilotStopChip) autopilotStopChip.classList.toggle('hidden', isDriving || !hasActiveAutopilot);
    if (podHudEl) podHudEl.classList.toggle('hidden', !inHyperPodHud);
    if (lastNullFireState) renderNullFireUI(lastNullFireState);
  }
}

function triggerNullFireHitFlash() {
  if (!nullFireDamageFx) return;
  nullFireDamageFx.classList.add('nf-hit-flash');
  if (hitFlashTimer) clearTimeout(hitFlashTimer);
  hitFlashTimer = setTimeout(() => {
    nullFireDamageFx.classList.remove('nf-hit-flash');
    hitFlashTimer = null;
  }, 240);
}

function renderNullFireUI(st) {
  lastNullFireState = st || null;
  const active = Boolean(st && st.active);
  const showHud = active && !mapVisible && !isPlayerDead;

  if (nullFireHud) {
    nullFireHud.classList.toggle('hidden', !showHud);
    if (showHud) {
      nullFireHud.classList.toggle('nf-charging', Boolean(st.charging));
      const d = Number.isFinite(st.distM) ? Math.round(st.distM) : 0;
      const alt = Number.isFinite(st.altAbovePlayerM) ? Math.round(st.altAbovePlayerM) : 0;
      const spd = Number.isFinite(st.speedKmh) ? Math.round(st.speedKmh) : 0;
      if (nfDistVal) nfDistVal.textContent = String(d);
      if (nfAltVal) nfAltVal.textContent = alt >= 0 ? `+${alt}` : String(alt);
      if (nfSpeedVal) nfSpeedVal.textContent = String(spd);
      const hp = Number.isFinite(st.hpRemaining) ? st.hpRemaining : 2;
      if (nfHp1) nfHp1.classList.toggle('lost', hp < 1);
      if (nfHp2) nfHp2.classList.toggle('lost', hp < 2);
    }
  }

  if (nullFireDamageFx) {
    const critical = active && !isPlayerDead && Number.isFinite(st.hpRemaining) && st.hpRemaining === 1;
    nullFireDamageFx.classList.toggle('nf-critical', critical);
    nullFireDamageFx.classList.toggle('nf-charge-lock', showHud && Boolean(st.charging));
  }

  if (nullFirePointer) {
    const scr = st?.screen;
    const showPtr = showHud && Boolean(scr && !scr.onScreen);
    nullFirePointer.classList.toggle('hidden', !showPtr);
    if (showPtr) {
      nullFirePointer.classList.toggle('nf-charging', Boolean(st.charging));
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const rx = Math.max(60, Math.min(vw * 0.42, vw * 0.5 - 48));
      const ry = Math.max(50, Math.min(vh * 0.36, vh * 0.5 - 66));
      const px = vw * 0.5 + (scr.nx || 0) * rx;
      const py = vh * 0.5 - (scr.ny || 0) * ry;
      nullFirePointer.style.left = `${px.toFixed(1)}px`;
      nullFirePointer.style.top = `${py.toFixed(1)}px`;
      if (nfPointerArrow) {
        const rotRad = (scr.angleRad || 0) + Math.PI * 0.5;
        nfPointerArrow.style.transform = `rotate(${rotRad.toFixed(3)}rad)`;
      }
      if (nfPointerDist) {
        const d = Number.isFinite(st.distM) ? st.distM : 0;
        nfPointerDist.textContent = d >= 1000 ? `${(d / 1000).toFixed(1)}km` : `${Math.round(d)}m`;
      }
    }
  }
}

function showNullFireDeath(st) {
  isPlayerDead = true;
  deathShownAtMs = performance.now();
  releaseAllTouchInputs();
  exitPointerLockSafe();
  if (settingsVisible) toggleSettings(false);
  if (mapVisible) toggleMap(false);
  triggerNullFireHitFlash();
  if (nfDeathStats && st) {
    const sec = Math.max(1, Math.round(st.encounterElapsed || 0));
    const maxKmh = Math.round(st.maxReachedKmh || st.speedKmh || 0);
    const dodged = st.shotsDodged || 0;
    const deaths = st.deathCount || 1;
    nfDeathStats.textContent = `追跡 ${sec}秒 • 最高 ${maxKmh} km/h • 回避 ${dodged}発 • 死亡 ${deaths}回`;
  }
  if (nullFireDeathOverlay) {
    nullFireDeathOverlay.classList.remove('hidden');
    nullFireDeathOverlay.setAttribute('aria-hidden', 'false');
  }
  syncGameplayOverlayVisibility();
}

function hideNullFireDeath() {
  isPlayerDead = false;
  if (nullFireDamageFx) {
    nullFireDamageFx.classList.remove('nf-hit-flash', 'nf-critical', 'nf-charge-lock');
  }
  if (nullFireDeathOverlay) {
    nullFireDeathOverlay.classList.add('hidden');
    nullFireDeathOverlay.setAttribute('aria-hidden', 'true');
  }
  syncGameplayOverlayVisibility();
}

function toggleSettings(force = null) {
  const next = force !== null ? Boolean(force) : !settingsVisible;
  if (next !== settingsVisible) playUi('ui_toggle');
  settingsVisible = next;
  if (settingsSheet) {
    settingsSheet.classList.toggle('hidden', !settingsVisible);
    settingsSheet.setAttribute('aria-hidden', String(!settingsVisible));
  }
  if (btnSettings) {
    btnSettings.classList.toggle('active', settingsVisible);
    btnSettings.setAttribute('aria-expanded', String(settingsVisible));
  }
  if (settingsVisible) {
    releaseAllTouchInputs();
    exitPointerLockSafe();
    if (mapVisible) toggleMap(false);
  }
}

function formatEtaJp(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return `約${s}秒`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `約${m}分${rem}秒` : `約${m}分`;
}

function renderNfDestGrid() {
  if (!nfDestGrid || !explorer || typeof explorer.getNullForceScenicLocations !== 'function') return;
  const all = explorer.getNullForceScenicLocations() || [];
  const filtered = nfActiveCategory === 'all' ? all : all.filter((l) => l.category === nfActiveCategory);
  const nf = explorer.house?.nullForce;
  const curX = nf?.pose?.cx ?? 0;
  const curZ = nf?.pose?.cz ?? 0;
  const queuedId = nf?.queuedDest?.id || null;

  if (nfDestSubEl) {
    if (nf?.phase === 'AUTO_ASCENT' || nf?.phase === 'BOARDING_SEAL') {
      nfDestSubEl.textContent = '現在、上空2,000mへ自動上昇中（最大時速100km）｜ここで事前予約すると到達と同時に最大時速950kmで発進します';
    } else if (nf?.phase === 'HYPER_CRUISE') {
      nfDestSubEl.textContent = '超高速移動中（最大時速950km）｜別の絶景へ目的地を変更できます（WASD/スティックで自由操縦へ切替可）';
    } else {
      nfDestSubEl.textContent = '任意の高度から発進可能｜行きたい絶景を選択すると最大時速950kmで超高速自動案内します（WASD/スティックで自由操縦可）';
    }
  }

  const frag = document.createDocumentFragment();
  filtered.forEach((loc) => {
    const distM = Math.hypot(loc.x - curX, loc.z - curZ);
    const distKm = distM / 1000.0;
    const estSec = distM < 80 ? 3 : Math.max(4, Math.round(distM / (950 / 3.6) + 6));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nf-dest-card${queuedId === loc.id ? ' queued' : ''}`;
    btn.dataset.destId = loc.id;

    const top = document.createElement('div');
    top.className = 'nf-dest-card-top';
    const cat = document.createElement('span');
    cat.className = 'nf-dest-cat';
    cat.textContent = loc.categoryJp || '絶景';
    const elev = document.createElement('span');
    elev.className = 'nf-dest-elev';
    elev.textContent = `EL ${loc.elevASL >= 0 ? '+' : ''}${loc.elevASL}m`;
    top.append(cat, elev);

    const name = document.createElement('div');
    name.className = 'nf-dest-name';
    name.textContent = loc.nameJp;

    const sub = document.createElement('div');
    sub.className = 'nf-dest-sub';
    sub.textContent = loc.subtitleJp || '';

    const meta = document.createElement('div');
    meta.className = 'nf-dest-meta';
    const dSpan = document.createElement('span');
    dSpan.textContent = distKm >= 1.0 ? `${distKm.toFixed(1)} km` : `${Math.round(distM)} m`;
    const tSpan = document.createElement('span');
    tSpan.textContent = queuedId === loc.id ? '予約済み' : `${formatEtaJp(estSec)} (MAX 950km/h)`;
    meta.append(dSpan, tSpan);

    btn.append(top, name, sub, meta);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      playUi('waypoint_set');
      if (explorer) explorer.selectNullForceDestination(loc.id);
      toggleNfDestPanel(false);
    });
    frag.appendChild(btn);
  });
  nfDestGrid.replaceChildren(frag);
}

function toggleNfDestPanel(force = null) {
  const next = force !== null ? Boolean(force) : !nfDestVisible;
  if (next !== nfDestVisible) playUi('ui_toggle');
  nfDestVisible = next;
  if (nfDestPanel) {
    nfDestPanel.classList.toggle('hidden', !nfDestVisible);
    nfDestPanel.setAttribute('aria-hidden', String(!nfDestVisible));
  }
  if (btnNfDest) btnNfDest.classList.toggle('active', nfDestVisible);
  if (nfDestVisible) {
    releaseAllTouchInputs();
    exitPointerLockSafe();
    if (settingsVisible) toggleSettings(false);
    if (mapVisible) toggleMap(false);
    renderNfDestGrid();
  }
}

function showNfGuideCard(dest) {
  if (!nfGuideCard || !dest) return;
  if (nfGuideNameEl) nfGuideNameEl.textContent = dest.nameJp || '絶景ロケーション';
  if (nfGuideElevEl) {
    const el = Number.isFinite(dest.elevASL) ? dest.elevASL : 0;
    nfGuideElevEl.textContent = `EL ${el >= 0 ? '+' : ''}${el}m`;
  }
  if (nfGuideDescEl) nfGuideDescEl.textContent = dest.guideNoteJp || dest.subtitleJp || '';
  nfGuideCard.classList.remove('hidden');
}

function hideNfGuideCard() {
  if (nfGuideCard) nfGuideCard.classList.add('hidden');
}

function toggleMap(force = null) {
  const next = force !== null ? Boolean(force) : !mapVisible;
  if (next !== mapVisible) playUi(next ? 'map_open' : 'map_close');
  mapVisible = next;
  if (mapModal) {
    mapModal.classList.toggle('hidden', !mapVisible);
    mapModal.setAttribute('aria-hidden', String(!mapVisible));
  }
  if (btnMap) {
    btnMap.classList.toggle('active', mapVisible);
    btnMap.setAttribute('aria-expanded', String(mapVisible));
  }

  if (mapVisible) {
    releaseAllTouchInputs();
    exitPointerLockSafe();
    if (settingsVisible) toggleSettings(false);
    if (nfDestVisible) toggleNfDestPanel(false);
    if (explorer) {
      explorer.setMapOpen(true);
      if (typeof explorer.setMapMode === 'function') explorer.setMapMode(mapMode);
      if (explorer.drivingVehicle === 'null_force' || explorer.activeBuilding === 'null_force') {
        setSelectedAutopilotVehicle('null_force');
      } else if (explorer.drivingVehicle === 'k11' || explorer.activeBuilding === 'k11') {
        setSelectedAutopilotVehicle('k11');
      } else if (explorer.drivingVehicle === 'armor' || explorer.activeBuilding === 'armor') {
        setSelectedAutopilotVehicle('armor');
      } else if (explorer.drivingVehicle === 'kei' || explorer.activeBuilding === 'kei') {
        setSelectedAutopilotVehicle('kei');
      } else if (explorer.drivingVehicle === 'camper' || explorer.activeBuilding === 'camper') {
        setSelectedAutopilotVehicle('camper');
      }
    }
    if (mapMode === '3d') {
      const m3d = explorer && typeof explorer.getOrCreateMap3D === 'function' ? explorer.getOrCreateMap3D() : null;
      if (m3d && lastPose) m3d.syncPlayerPose(lastPose);
      if (btnMap3dStop) btnMap3dStop.classList.toggle('hidden', !hasActiveAutopilot);
    } else {
      ensureMap2D().then((m2d) => {
        if (mapVisible && mapMode === '2d' && m2d && lastPose) {
          requestAnimationFrame(() => m2d.render(lastPose));
        }
      });
    }
  } else if (explorer) {
    explorer.setMapOpen(false);
  }
  syncGameplayOverlayVisibility();
}

function makeTelemetrySpan(prefix, value, suffix = '') {
  const span = document.createElement('span');
  if (prefix) span.append(prefix);
  const strong = document.createElement('strong');
  strong.textContent = String(value);
  span.append(strong);
  if (suffix) span.append(suffix);
  return span;
}

function renderTelemetry(t) {
  if (!perfGrid || !t) return;
  const frag = document.createDocumentFragment();
  if (t.devLite) {
    const badge = document.createElement('span');
    badge.className = 'perf-devlite-badge';
    badge.textContent = 'DEV-LITE';
    frag.append(badge);
  }
  const triK = Number.isFinite(t.triangles) ? `${(t.triangles / 1000).toFixed(1)}k` : '--';
  const resTag = t.resolutionPreset || 'SD';
  const interpSuffix = t.pocoZeroAiMode
    ? ' ゼロAI(0ms)'
    : ((t.frameInterp && !t.devLite) ? ` 補間${t.interpRatio ?? 2}×(Sim${t.simHz ?? 25}Hz)` : '');
  frag.append(
    makeTelemetrySpan('', t.fps ?? '--', 'fps'),
    makeTelemetrySpan('', t.frameMs ?? '--', 'ms'),
    makeTelemetrySpan('', resTag, interpSuffix),
    makeTelemetrySpan('', `${t.scale ?? '--'}×`, t.surfaceSuper && !t.devLite ? ' SM1.1S' : ''),
    makeTelemetrySpan('DC', t.drawCalls ?? '--'),
    makeTelemetrySpan('T', triK),
  );
  if (t.cluster4) {
    frag.append(makeTelemetrySpan('5CPU ', `${t.cluster4.onlineCount ?? 0}/5`));
  }
  if (t.remoteAi && t.remoteAi.connected) {
    const tag = t.remoteAi.transportKind === 'ws' ? 'CPU1 ' : 'g52j ';
    const llm = t.remoteAi.remoteNodeInfo?.llmActive ? '+LLM ' : '';
    frag.append(makeTelemetrySpan(tag, `${llm}${t.remoteAi.rttMs ?? 0}ms`));
  }
  if (t.colabOvermind && t.colabOvermind.connected) {
    frag.append(makeTelemetrySpan('CPU2 ', `${t.colabOvermind.activeCitizens || 1200}人`));
  }
  if (t.colabWildlife && t.colabWildlife.connected) {
    frag.append(makeTelemetrySpan('CPU3 ', `${t.colabWildlife.activeAnimals || 5000}動物`));
  }
  if (t.colabVehicles && t.colabVehicles.connected) {
    frag.append(makeTelemetrySpan('CPU4 ', `${t.colabVehicles.activeVehicles || 0}車/${t.colabVehicles.activeAirships || 0}船`));
  }
  if (t.renoLegion && t.renoLegion.connected) {
    frag.append(makeTelemetrySpan('Reno ', `+${t.renoLegion.activeCitizens || 300}体`));
  }
  if (explorer && typeof explorer.getApexDriveTelemetry === 'function') {
    const at = explorer.getApexDriveTelemetry();
    if (at && at.active) {
      const modeTxt = String(at.mode ?? 'AUTO').slice(0, 18);
      const lidarTxt = Number.isFinite(at.lidarFrontMinM) ? `${at.lidarFrontMinM.toFixed(0)}m` : '--m';
      frag.append(
        makeTelemetrySpan('AI', modeTxt),
        makeTelemetrySpan('LD', lidarTxt),
      );
    }
  }
  perfGrid.replaceChildren(frag);
}

function togglePerf(force = null) {
  perfVisible = force !== null ? Boolean(force) : !perfVisible;
  if (perfPanel) perfPanel.classList.toggle('hidden', !perfVisible);
  if (togglePerfCb) togglePerfCb.checked = perfVisible;
  if (perfVisible && explorer && explorer.adaptive) {
    renderTelemetry({
      ...explorer.adaptive.getTelemetry(),
      batch: explorer.house?.batchStats || null,
      terreno: explorer.terreno ? explorer.terreno.getStats() : null,
    });
  }
}

function updateDriveHUD(driving, state = {}) {
  isDriving = Boolean(driving);
  hasActiveAutopilot = Boolean(state.autopilotActive);
  const isK11 = isDriving && state.vehicle === 'k11';
  const isNullForce = isDriving && state.vehicle === 'null_force';
  const isGroundCar = isDriving && (state.vehicle === 'kei' || state.vehicle === 'camper' || state.vehicle === 'armor');
  if (!isK11 && !isGroundCar && !isNullForce && activeClimbPointerId !== null) {
    releaseClimbHold();
  }
  if (!isNullForce) {
    nfLastState = null;
    if (nfDestVisible) toggleNfDestPanel(false);
    hideNfGuideCard();
  } else {
    nfLastState = state;
  }
  if (!mapVisible) {
    if (driveHudEl) driveHudEl.classList.toggle('hidden', !isDriving);
    if (mobileActionsEl) mobileActionsEl.classList.toggle('hidden', isDriving);
    if (autopilotStopChip) {
      autopilotStopChip.classList.toggle('hidden', isDriving || !hasActiveAutopilot);
    }
  }
  if (k11FlightControls) k11FlightControls.classList.toggle('hidden', !isK11);
  if (nfFlightControls) nfFlightControls.classList.toggle('hidden', !isNullForce);
  if (vehJetControls) vehJetControls.classList.toggle('hidden', !isGroundCar);
  if (driveSpeedPillEl) {
    driveSpeedPillEl.classList.toggle('nf-hyper', isNullForce && (state.speedKmh ?? 0) >= 420);
  }
  if (btnDriveExitSettings) btnDriveExitSettings.classList.toggle('hidden', !isDriving);
  if (isDriving) {
    if (driveSpeedValEl) driveSpeedValEl.textContent = String(state.speedKmh ?? 0);
    if (isNullForce) {
      if (nfPhaseValEl) nfPhaseValEl.textContent = state.phaseLabelJp || 'null force';
      if (nfAltValEl) nfAltValEl.textContent = String(state.altAgl ?? 0);
      const showEta = (state.phase === 'HYPER_CRUISE' || state.phase === 'AUTO_ASCENT') && (state.etaSec > 0);
      if (nfEtaSepEl) nfEtaSepEl.classList.toggle('hidden', !showEta);
      if (nfEtaValEl) {
        nfEtaValEl.classList.toggle('hidden', !showEta);
        if (showEta) {
          const distStr = state.phase === 'HYPER_CRUISE' && state.remDistM > 0
            ? (state.remDistM >= 1000 ? `${(state.remDistM / 1000).toFixed(1)}km • ` : `${state.remDistM}m • `)
            : '';
          nfEtaValEl.textContent = `${distStr}${formatEtaJp(state.etaSec)}`;
        }
      }
      if (btnNfAscent) {
        const isAscending = state.phase === 'AUTO_ASCENT' || state.phase === 'BOARDING_SEAL';
        const showAscent = isAscending || Boolean(state.canAutoAscent);
        btnNfAscent.classList.toggle('hidden', !showAscent);
        btnNfAscent.classList.toggle('active', isAscending);
        btnNfAscent.textContent = isAscending ? '上昇中' : '2000m上昇';
      }
      if (btnNfOrbit) {
        const showOrbit = state.phase === 'SCENIC_ARRIVAL';
        btnNfOrbit.classList.toggle('hidden', !showOrbit);
        btnNfOrbit.classList.toggle('active', Boolean(state.orbitEnabled));
        btnNfOrbit.textContent = state.orbitEnabled ? '周回ON' : '周回展望';
      }
      if (btnNfGuideOrbit) {
        btnNfGuideOrbit.textContent = state.orbitEnabled ? '周回停止' : '周回展望';
      }
      if (btnNfLand) {
        const landed = state.phase === 'PARKED' || ((state.altAgl ?? 0) <= 2.4 && state.phase !== 'DESCENDING_LAND');
        btnNfLand.classList.toggle('hidden', landed);
        btnNfLand.classList.toggle('active', state.phase === 'DESCENDING_LAND');
        btnNfLand.textContent = state.phase === 'DESCENDING_LAND' ? '着陸中' : '着陸';
      }
    }
    if (isK11) {
      if (k11AltValEl) k11AltValEl.textContent = String(state.altAgl ?? 0);
      if (k11FuelValEl) {
        const fuelVal = Number(state.fuelL ?? 100);
        k11FuelValEl.textContent = Number.isFinite(fuelVal) ? fuelVal.toFixed(1) : '100.0';
      }
      if (k11WindValEl) k11WindValEl.textContent = String(state.windKmh ?? 0);
      if (btnK11Silo) btnK11Silo.classList.toggle('hidden', !state.nearSilo);
      if (btnK11Refuel) btnK11Refuel.classList.toggle('hidden', !state.canRefuel);
    } else if (isGroundCar) {
      const jetPerm = Boolean(state.jetPermitted);
      const jetAct = Boolean(state.jetActive);
      if (btnDriveJetPerm) {
        btnDriveJetPerm.classList.toggle('active', jetPerm || jetAct);
        btnDriveJetPerm.textContent = jetAct ? '✈ ジェット飛行中' : (jetPerm ? '✈ ジェット許可ON' : '✈ ジェット許可');
      }
      if (vehJetFlightPad) {
        vehJetFlightPad.classList.toggle('hidden', !jetPerm && !jetAct);
      }
      if (vehJetCountValEl) vehJetCountValEl.textContent = String(state.jetCount ?? (state.vehicle === 'armor' ? 6 : (state.vehicle === 'kei' ? 2 : 4)));
      if (vehJetAltValEl) vehJetAltValEl.textContent = String(state.jetAltAgl ?? 0);
    }
    if (btnDriveAuto) {
      const canAuto = state.canAutopilot !== false && (state.vehicle === 'kei' || state.vehicle === 'camper' || state.vehicle === 'armor' || state.vehicle === 'k11');
      btnDriveAuto.classList.toggle('hidden', !canAuto);
      btnDriveAuto.classList.toggle('active', Boolean(state.autopilotActive));
      btnDriveAuto.textContent = state.autopilotActive ? (isK11 ? '自動航行ON' : '自動ON') : (isK11 ? '自動航行' : '自動運転');
    }
    if (btnDriveCam) {
      const modeLabel = isNullForce
        ? (state.camMode === 'hood' ? '前方' : (state.camMode === 'chase' ? '機外' : '機内'))
        : (state.camMode === 'hood' ? (isK11 ? '機首' : '前方') : (state.camMode === 'chase' ? '後方' : (isK11 ? '操縦席' : '運転席')));
      btnDriveCam.textContent = `視点:${modeLabel}`;
    }
    if (btnDriveExit) {
      btnDriveExit.textContent = isNullForce
        ? ((state.altAgl ?? 0) > 3 ? '着陸降機' : '降機')
        : (isK11 ? '離席' : '降車');
    }
    if (toggleLight) toggleLight.checked = Boolean(state.headlightsOn);
  } else {
    if (autopilotStopLabel && hasActiveAutopilot) {
      const autoCount = [state.autopilotKei, state.autopilotCamper, state.autopilotArmor, state.autopilotK11].filter(Boolean).length;
      if (state.ridingAutopilot === 'k11') autopilotStopLabel.textContent = 'K-11 自動飛行中（乗船中）・停止';
      else if (state.ridingAutopilot === 'armor') autopilotStopLabel.textContent = 'ARMOR-155 自動走行中（乗車中）・停止';
      else if (state.ridingAutopilot === 'camper') autopilotStopLabel.textContent = 'キャンピングカー自動走行中（乗車中）・停止';
      else if (state.ridingAutopilot === 'kei') autopilotStopLabel.textContent = 'KEI-340 自動走行中（乗車中）・停止';
      else if (autoCount >= 2) autopilotStopLabel.textContent = '複数車両 自動運行中・停止';
      else if (state.autopilotK11) autopilotStopLabel.textContent = 'K-11 自動飛行中・停止';
      else if (state.autopilotArmor) autopilotStopLabel.textContent = 'ARMOR-155 自動走行中・停止';
      else if (state.autopilotKei) autopilotStopLabel.textContent = 'KEI-340 自動走行中・停止';
      else autopilotStopLabel.textContent = 'キャンピングカー自動走行中・停止';
    }
    if (toggleLight && explorer) toggleLight.checked = Boolean(explorer.flashlightOn);
  }
}

// ---- 3D Explorer Reference (Initialized asynchronously in bootExplorer() after off-thread geomorphology prep) ----
let explorer = null;

// ---- Restore Persisted Settings (Camera Sensitivity, SM1.1S & Developer Hyper-Lite Mode) ----
function applySensitivity(val, persist = true) {
  const num = Number(val);
  const safeVal = Number.isFinite(num) ? num : 1.0;
  const clamped = explorer
    ? explorer.setCameraSensitivity(safeVal)
    : Math.max(0.2, Math.min(3.0, safeVal));
  if (inputSens) inputSens.value = String(clamped);
  if (sensValEl) sensValEl.textContent = `${clamped.toFixed(1)}×`;
  if (persist) {
    try { localStorage.setItem(STORAGE_SENS_KEY, String(clamped)); } catch (_) {}
  }
}

function applySm11s(enabled, persist = true) {
  const on = Boolean(enabled);
  if (toggleSm11s) toggleSm11s.checked = on;
  if (explorer) explorer.setSurfaceSuper(on);
  if (persist) {
    try { localStorage.setItem(STORAGE_SM11S_KEY, on ? '1' : '0'); } catch (_) {}
  }
}

function applyStorm(enabled, instant = false) {
  const on = Boolean(enabled);
  if (toggleStorm) toggleStorm.checked = on;
  if (explorer) explorer.setStormEnabled(on, instant);
}

function applyDevLite(enabled, persist = true, via = 'ui') {
  const on = Boolean(enabled);
  if (toggleDevLite) toggleDevLite.checked = on;
  if (explorer && typeof explorer.setDevLiteMode === 'function') {
    explorer.setDevLiteMode(on, persist);
  }
  const keyTag = via && via !== 'ui' ? ` [${via}]` : '';
  if (on) {
    const suffix = wasBootedInDevLite()
      ? '（全項目最軽量・GPU 1/30以下）'
      : '（GPU 1/30以下・間引き有効 / リロードで起動ベイクも最軽量）';
    showStatusToast(`開発者用 超超軽量モード ON${keyTag}${suffix}`, 'ok');
  } else {
    const suffix = wasBootedInDevLite()
      ? '（フル地形・高品質はリロードで完全復元）'
      : '（通常高品質モードに復帰）';
    showStatusToast(`開発者用 超超軽量モード OFF${keyTag}${suffix}`, 'info');
  }
  return on;
}

function applyJetFlight(enabled, silent = false) {
  const on = Boolean(enabled);
  if (toggleJetFlight) toggleJetFlight.checked = on;
  if (explorer && typeof explorer.setJetFlightPermitted === 'function') {
    explorer.setJetFlightPermitted(on, silent);
  }
  if (terrenoMap2d && terrenoMap2d.setJetPermitted) {
    terrenoMap2d.setJetPermitted(on);
  }
}

function syncWeatherUi(st) {
  if (!st) return;
  if (selectWeather && st.id && selectWeather.value !== st.id) selectWeather.value = st.id;
  if (weatherMetaEl) {
    const temp = Number.isFinite(st.localTempC) ? `${Math.round(st.localTempC)}℃` : '';
    weatherMetaEl.textContent = temp ? `${st.nameJp} ${temp}` : String(st.nameJp || '');
  }
  if (toggleAutoWeather) toggleAutoWeather.checked = Boolean(st.autoCycle);
}

function syncApexAiUi() {
  if (!explorer || !explorer.getApexNeuralMeta) return;
  const meta = explorer.getApexNeuralMeta();
  if (!meta) return;
  if (apexAiMetaEl) {
    const steps = Number.isFinite(meta.trainedSteps) ? meta.trainedSteps : 0;
    const stepsTxt = steps >= 1e9
      ? ` • ${(steps / 1e9).toFixed(2)}B steps`
      : (steps > 0 ? ` • ${(steps / 1e6).toFixed(1)}M steps` : '');
    apexAiMetaEl.textContent = `${meta.labelJp || 'APEX'}${stepsTxt}`;
  }
  if (apexAiBadgeEl) {
    apexAiBadgeEl.textContent = meta.isTitanV6 ? 'TITAN-v6' : (meta.isCustom ? 'L4-AI' : 'BASE');
    apexAiBadgeEl.classList.toggle('custom', Boolean(meta.isCustom));
  }
  if (btnAiReset) {
    btnAiReset.classList.toggle('hidden', !meta.isCustom);
  }
}

function syncNpcAiUi() {
  if (!explorer || !explorer.getBioWalkerMeta) return;
  const meta = explorer.getBioWalkerMeta();
  const cStats = explorer.getCrowd300Stats ? explorer.getCrowd300Stats() : null;
  if (!meta) return;
  if (npcAiMetaEl) {
    const steps = Number.isFinite(meta.trainedSteps) ? meta.trainedSteps : 0;
    const stepsTxt = steps >= 1e9
      ? ` • ${(steps / 1e9).toFixed(2)}B`
      : (steps > 0 ? ` • ${(steps / 1e6).toFixed(1)}M` : '');
    const o74Txt = cStats?.omni74 ? `/OMNI ${cStats.omni74.activeItemsCount}/74` : '';
    const crowdTxt = cStats
      ? ` ｜ 300体(交易${cStats.totalTrades}/結社${cStats.activeCommunities}${o74Txt})`
      : '';
    const mindTag = cStats?.mindMeta?.isCustom ? '+MIND-v4' : '';
    npcAiMetaEl.textContent = `${meta.labelJp || 'BIO-WALKER'}${stepsTxt}${mindTag}${crowdTxt}`;
  }
  const hasAnyCustom = Boolean(meta.isCustom || cStats?.mindMeta?.isCustom);
  if (npcAiBadgeEl) {
    npcAiBadgeEl.textContent = hasAnyCustom ? 'TPU/G4-RL' : '300 OMNI-74';
    npcAiBadgeEl.classList.toggle('custom', hasAnyCustom);
  }
  if (btnNpcAiReset) {
    btnNpcAiReset.classList.toggle('hidden', !hasAnyCustom);
  }
}

function syncAeroAiUi() {
  if (!explorer || !explorer.getAeroHunterMeta) return;
  const meta = explorer.getAeroHunterMeta();
  if (!meta) return;
  if (aeroAiMetaEl) {
    const steps = Number.isFinite(meta.trainedSteps) ? meta.trainedSteps : 0;
    const stepsTxt = steps >= 1e9
      ? ` • ${(steps / 1e9).toFixed(2)}B steps`
      : (steps > 0 ? ` • ${(steps / 1e6).toFixed(1)}M steps` : '');
    aeroAiMetaEl.textContent = `${meta.labelJp || 'AERO-HUNTER 3D'}${stepsTxt}`;
  }
  if (aeroAiBadgeEl) {
    aeroAiBadgeEl.textContent = meta.isCustom ? 'TPU-3D' : '3D AERO';
    aeroAiBadgeEl.classList.toggle('custom', Boolean(meta.isCustom));
  }
  if (btnAeroAiReset) {
    btnAeroAiReset.classList.toggle('hidden', !meta.isCustom);
  }
}

function syncWildAiUi() {
  if (!explorer || !explorer.getWildlife2500Stats) return;
  const st = explorer.getWildlife2500Stats();
  const meta = st?.mindMeta;
  if (!meta) return;
  if (wildAiMetaEl) {
    const steps = Number.isFinite(meta.trainedSteps) ? meta.trainedSteps : 0;
    const stepsTxt = steps >= 1e9
      ? ` • ${(steps / 1e9).toFixed(2)}B steps`
      : (steps > 0 ? ` • ${(steps / 1e6).toFixed(1)}M steps` : '');
    wildAiMetaEl.textContent = `${meta.labelJp || 'WILD-MIND v1.0'}${stepsTxt}`;
  }
  if (wildAiBadgeEl) {
    wildAiBadgeEl.textContent = meta.isCustom ? 'TPU-WILD' : '4500 WILD';
    wildAiBadgeEl.classList.toggle('custom', Boolean(meta.isCustom));
  }
  if (btnWildAiReset) {
    btnWildAiReset.classList.toggle('hidden', !meta.isCustom);
  }
}

function syncResolutionUi() {
  if (!explorer || typeof explorer.getResolutionPreset !== 'function') return;
  const preset = explorer.getResolutionPreset();
  if (selectResolution) selectResolution.value = preset;
  if (resMetaEl) {
    resMetaEl.textContent = preset === 'SD'
      ? 'SD 540p ・ 補間ON (30FPS超最大AI)'
      : (preset === 'FHD' ? 'FHD 1080p ・ 補間OFF' : 'HD 720p ・ 補間OFF');
  }
}

function syncPartnerMiniHud(sumOverride = null, remoteOverride = null) {
  if (!partnerHudPill) return;
  const hide = mapVisible || isPlayerDead || Boolean(explorer?.devLiteMode);
  partnerHudPill.classList.toggle('hidden', hide);
  if (hide) return;
  const sum = sumOverride || (explorer?.getPartnerApexSummary ? explorer.getPartnerApexSummary() : null);
  if (!sum) return;
  const rem = remoteOverride || (explorer?.getRemoteAiBridgeStatus ? explorer.getRemoteAiBridgeStatus() : null);
  const remOn = Boolean(rem && rem.partnerOffloadActive);
  const isCpu1 = Boolean(remOn && rem.transportKind === 'ws');
  if (partnerHudName) partnerHudName.textContent = `✨ ${isCpu1 ? 'アイラ・GOD' : (sum.nameJp || 'アイラ・OMEGA')}`;
  if (partnerHudTier) {
    if (isCpu1) {
      const lbl = rem?.remoteNodeInfo?.partnerLabel || '24B';
      const llm = rem?.remoteNodeInfo?.llmActive ? '+LLM' : '';
      const tr = rem?.remoteNodeInfo?.trainedLoaded ? '🎓' : '';
      partnerHudTier.textContent = `${tr}CPU#1 ${lbl}${llm} ${rem.rttMs ?? 0}ms`;
    } else if (remOn) {
      const lbl = rem?.remoteNodeInfo?.partnerLabel || 'OMEGA';
      partnerHudTier.textContent = `g52j ${lbl} ${rem.rttMs ?? 0}ms`;
    } else if (sum.cloudZeroAiMode) {
      partnerHudTier.textContent = '5CPU Zero-AI';
    } else if (sum.meta?.loaded) {
      const p = sum.meta.totalParams || 0;
      const pTxt = p >= 5e8 ? `${(p / 1e9).toFixed(2)}B` : `${(p / 1e6).toFixed(0)}M`;
      partnerHudTier.textContent = `${sum.meta.tier || 'MoE'} ${pTxt}`;
    } else {
      partnerHudTier.textContent = `唯一の相棒 ♥${sum.trust ?? 80}%`;
    }
  }
  if (partnerHudState) {
    const expTxt = (remOn || sum.meta?.loaded) && Array.isArray(sum.activeExperts) && sum.activeExperts.length >= 2
      ? ` [E#${sum.activeExperts[0]}+${sum.activeExperts[1]}]`
      : '';
    partnerHudState.textContent = `${sum.stateJp || '🤝 同行サポート中'}${expTxt}`;
  }
  if (partnerHudSpeech && sum.speechJp) {
    partnerHudSpeech.textContent = `「${sum.speechJp}」`;
  }
}

function syncPartnerAiUi() {
  if (!explorer || typeof explorer.getPartnerApexSummary !== 'function') return;
  const sum = explorer.getPartnerApexSummary();
  const meta = sum?.meta;
  if (!meta) return;
  const rem = explorer.getRemoteAiBridgeStatus ? explorer.getRemoteAiBridgeStatus() : null;
  const remOn = Boolean(rem && rem.partnerOffloadActive);
  const isCpu1 = Boolean(remOn && rem.transportKind === 'ws');
  if (partnerAiMetaEl) {
    if (isCpu1) {
      const llm = rem?.remoteNodeInfo?.llmActive ? ` + ${rem.remoteNodeInfo.llmName || 'Qwen2.5'}` : '';
      partnerAiMetaEl.textContent = `☁️ CPU#1 GOD稼働: ${rem?.remoteNodeInfo?.partnerLabel || '24B'}${llm} ・ ${sum.stateJp || '同行'}`;
    } else if (remOn) {
      partnerAiMetaEl.textContent = `📱 g52j専用稼働: ${rem?.remoteNodeInfo?.partnerLabel || 'OMEGA'} ・ ${sum.stateJp || '同行'}`;
    } else if (meta.loaded) {
      const p = meta.totalParams || 0;
      const totStr = p >= 5e8 ? `${(p / 1e9).toFixed(2)}B` : `${(p / 1e6).toFixed(1)}M`;
      const actM = ((meta.activeParams || 0) / 1e6).toFixed(1);
      partnerAiMetaEl.textContent = `${meta.tier || 'MoE'} (${totStr}総/${actM}M活性 ・ ${meta.inferMs || 0}ms Core#2)`;
    } else {
      partnerAiMetaEl.textContent = sum.cloudZeroAiMode
        ? '☁️ POCOゼロAI待機中 — CPU #1 (51GB) へ接続で24B MoE+LLM稼働'
        : `内蔵軽量モデル（${sum.stateJp || '同行'}）— CPU#1 / g52jで超巨大化`;
    }
  }
  if (partnerAiBadgeEl) {
    partnerAiBadgeEl.textContent = isCpu1 ? 'CPU#1 GOD' : (remOn ? 'g52j OMEGA' : (meta.loaded ? (meta.tier || 'MoE') : (sum.cloudZeroAiMode ? 'ZERO-AI' : 'OMEGA READY')));
    partnerAiBadgeEl.classList.toggle('custom', Boolean(meta.loaded || remOn));
  }
  if (btnPartnerAiReset) {
    btnPartnerAiReset.classList.toggle('hidden', !meta.loaded);
  }
  syncPartnerMiniHud(sum, rem);
}

function syncG52jUi(statusOverride = null) {
  const st = statusOverride || (explorer?.getRemoteAiBridgeStatus ? explorer.getRemoteAiBridgeStatus() : null);
  const on = Boolean(st && st.connected && st.transportKind !== 'ws');
  if (g52jMetaEl) {
    if (on) {
      const info = st.remoteNodeInfo || {};
      const parts = [];
      if (info.partnerLoaded) parts.push(`相棒${info.partnerLabel || info.partnerTier || 'MoE'}`);
      if (info.crowdLoaded) parts.push(`群衆1M(${info.workers || info.crowdWorkers || 1}コア)`);
      g52jMetaEl.textContent = `🟢 接続中 (RTT ${st.rttMs ?? 0}ms) ${parts.length ? '・ ' + parts.join(' + ') : '・ モデル待機中'}`;
    } else {
      g52jMetaEl.textContent = '未接続 — 任意LANノード（5台Colab体制なら不要）';
    }
  }
  if (g52jBadgeEl) {
    g52jBadgeEl.textContent = on ? `ONLINE ${st.rttMs ?? 0}ms` : 'OFFLINE';
    g52jBadgeEl.classList.toggle('custom', on);
  }
  if (btnG52jDisconnect) {
    btnG52jDisconnect.classList.toggle('hidden', !on);
  }
}

function syncRenoUi(statusOverride = null) {
  const st = statusOverride || (explorer?.getRenoLegionStatus ? explorer.getRenoLegionStatus() : null);
  const on = Boolean(st && st.connected);
  if (renoMetaEl) {
    if (on) {
      const info = st.nodeInfo || {};
      renoMetaEl.textContent = `🟢 接続中 (+${st.activeCitizens || 300}体・${info.modelLabel || 'エリート300'}・RTT ${st.rttMs ?? 0}ms)`;
    } else {
      renoMetaEl.textContent = '未接続 — 任意LANノード（5台Colab体制なら不要）';
    }
  }
  if (renoBadgeEl) {
    renoBadgeEl.textContent = on ? `+${st.activeCitizens || 300}体 ONLINE` : 'OFFLINE';
    renoBadgeEl.classList.toggle('custom', on);
  }
  if (btnRenoDisconnect) {
    btnRenoDisconnect.classList.toggle('hidden', !on);
  }
}

function syncColabCpu1Ui(statusOverride = null) {
  const st = statusOverride || (explorer?.getRemoteAiBridgeStatus ? explorer.getRemoteAiBridgeStatus() : null);
  const on = Boolean(st && st.connected && st.transportKind === 'ws');
  if (inputColabCpu1Url && !inputColabCpu1Url.value && st?.wsUrl) inputColabCpu1Url.value = st.wsUrl;
  const info = st?.remoteNodeInfo || {};
  const trTag = info.trainedLoaded ? ` 🎓RL済(${info.trainedSteps || 0}st)` : '';
  if (colabCpu1MetaEl) {
    if (on) {
      const llmTxt = info.llmActive ? ` + ${info.llmName || 'Qwen2.5'}` : '';
      const avx = info.avx512 ? ' AVX-512' : '';
      colabCpu1MetaEl.textContent = `🟢 稼働中 (${info.partnerLabel || 'GOD-24B'}${llmTxt}${trTag}・${info.ramGb || 51}GB${avx} / RTT ${st.rttMs ?? 0}ms)`;
    } else {
      colabCpu1MetaEl.textContent = '未接続 — 51GB全振り唯一の相棒(24B MoE)＋Qwen2.5日本語会話';
    }
  }
  if (colabCpu1BadgeEl) {
    colabCpu1BadgeEl.textContent = on ? `${info.trainedLoaded ? '🎓' : ''}GOD ${st.rttMs ?? 0}ms` : 'OFFLINE';
    colabCpu1BadgeEl.classList.toggle('custom', on);
  }
  if (btnColabCpu1Disconnect) btnColabCpu1Disconnect.classList.toggle('hidden', !on);
}

function syncColabCpuUi(statusOverride = null) {
  const st = statusOverride || (explorer?.getColabOvermindStatus ? explorer.getColabOvermindStatus() : null);
  const on = Boolean(st && st.connected);
  if (inputColabCpuUrl && !inputColabCpuUrl.value && st?.url) {
    inputColabCpuUrl.value = st.url;
  }
  const info = st?.nodeInfo || {};
  const trTag = info.trainedLoaded ? ` 🎓RL済(${info.trainedSteps || 0}st)` : '';
  if (colabCpuMetaEl) {
    if (on) {
      const llmTxt = info.llmActive ? ` + ${info.llmName || 'LLM'}` : '';
      colabCpuMetaEl.textContent = `🟢 稼働中 (${st.activeCitizens || 1200}人・${info.modelTier || 'OVERMIND-24B'}${llmTxt}${trTag}・${info.ramGb || 51}GB / RTT ${st.rttMs ?? 0}ms)`;
    } else if (st && st.connecting) {
      colabCpuMetaEl.textContent = '接続中... CPU #2 へハンドシェイク中';
    } else {
      colabCpuMetaEl.textContent = '未接続 — 51GB全振り全人間NPC 1,200〜1,500人＋24B世界監督';
    }
  }
  if (colabCpuBadgeEl) {
    colabCpuBadgeEl.textContent = on ? `${info.trainedLoaded ? '🎓' : ''}${st.activeCitizens || 1200}人 CLOUD` : (st?.connecting ? 'CONNECTING' : 'OFFLINE');
    colabCpuBadgeEl.classList.toggle('custom', on);
  }
  if (btnColabCpuDisconnect) {
    btnColabCpuDisconnect.classList.toggle('hidden', !on);
  }
}

function syncColabCpu3Ui(statusOverride = null) {
  const st = statusOverride || (explorer?.getColabWildlifeStatus ? explorer.getColabWildlifeStatus() : null);
  const on = Boolean(st && st.connected);
  if (inputColabCpu3Url && !inputColabCpu3Url.value && st?.url) inputColabCpu3Url.value = st.url;
  const info = st?.nodeInfo || {};
  const trTag = info.trainedLoaded ? ` 🎓RL済(${info.trainedSteps || 0}st)` : '';
  if (colabCpu3MetaEl) {
    if (on) {
      colabCpu3MetaEl.textContent = `🟢 稼働中 (${st.activeAnimals || 5000}体・${info.herdCount || 200}群・${info.modelTier || 'ECO-24B'}${trTag}・${info.ramGb || 51}GB / RTT ${st.rttMs ?? 0}ms)`;
    } else if (st && st.connecting) {
      colabCpu3MetaEl.textContent = '接続中... CPU #3 へハンドシェイク中';
    } else {
      colabCpu3MetaEl.textContent = '未接続 — 51GB全振り野生動物5,000〜6,000体 7種生態系';
    }
  }
  if (colabCpu3BadgeEl) {
    colabCpu3BadgeEl.textContent = on ? `${info.trainedLoaded ? '🎓' : ''}${st.activeAnimals || 5000}体 CLOUD` : (st?.connecting ? 'CONNECTING' : 'OFFLINE');
    colabCpu3BadgeEl.classList.toggle('custom', on);
  }
  if (btnColabCpu3Disconnect) btnColabCpu3Disconnect.classList.toggle('hidden', !on);
}

function syncColabCpu4Ui(statusOverride = null) {
  const st = statusOverride || (explorer?.getColabVehiclesStatus ? explorer.getColabVehiclesStatus() : null);
  const on = Boolean(st && st.connected);
  if (inputColabCpu4Url && !inputColabCpu4Url.value && st?.url) inputColabCpu4Url.value = st.url;
  const info = st?.nodeInfo || {};
  const trTag = info.trainedLoaded ? ` 🎓RL済(${info.trainedSteps || 0}st)` : '';
  if (colabCpu4MetaEl) {
    if (on) {
      colabCpu4MetaEl.textContent = `🟢 稼働中 (${st.activeVehicles || 0}車+${st.activeAirships || 0}武装船・${info.modelTier || 'AERO-24B'}${trTag}・${info.ramGb || 51}GB / RTT ${st.rttMs ?? 0}ms)`;
    } else if (st && st.connecting) {
      colabCpu4MetaEl.textContent = '接続中... CPU #4 へハンドシェイク中';
    } else {
      colabCpu4MetaEl.textContent = '未接続 — 51GB全振り128乗物・48武装飛行船・自動運転＆NULL FIRE';
    }
  }
  if (colabCpu4BadgeEl) {
    colabCpu4BadgeEl.textContent = on ? `${info.trainedLoaded ? '🎓' : ''}${(st.activeVehicles || 0) + (st.activeAirships || 0)}機 CLOUD` : (st?.connecting ? 'CONNECTING' : 'OFFLINE');
    colabCpu4BadgeEl.classList.toggle('custom', on);
  }
  if (btnColabCpu4Disconnect) btnColabCpu4Disconnect.classList.toggle('hidden', !on);
}

function syncColabCpu5Ui(statusOverride = null) {
  const st = statusOverride || (explorer?.getColabLlmBrainStatus ? explorer.getColabLlmBrainStatus() : null);
  const on = Boolean(st && st.connected);
  if (inputColabCpu5Url && !inputColabCpu5Url.value && st?.url) inputColabCpu5Url.value = st.url;
  const info = st?.nodeInfo || {};
  const trTag = info.trainedLoaded ? ` 🎓RAG(${info.ragExamples || 0}例)` : '';
  if (colabCpu5MetaEl) {
    if (on) {
      colabCpu5MetaEl.textContent = `🟢 稼働中 (${info.llmName || 'Qwen2.5-14B/32B'}${trTag}・${info.ramGb || 51}GB独占 / 応答${st.totalReplies || 0}回 / RTT ${st.rttMs ?? 0}ms)`;
    } else if (st && st.connecting) {
      colabCpu5MetaEl.textContent = '接続中... CPU #5 (14B/32B 大型LLM) へハンドシェイク中';
    } else {
      colabCpu5MetaEl.textContent = '未接続 — 「ここにきて」「一緒について来い」等の言葉を全賢いNPCへ自律実行';
    }
  }
  if (colabCpu5BadgeEl) {
    colabCpu5BadgeEl.textContent = on ? `${info.trainedLoaded ? '🎓' : ''}14B/32B LLM` : (st?.connecting ? 'CONNECTING' : 'OFFLINE');
    colabCpu5BadgeEl.classList.toggle('custom', on);
  }
  if (btnColabCpu5Disconnect) btnColabCpu5Disconnect.classList.toggle('hidden', !on);
}

function syncCluster4Ui() {
  const cl = explorer?.getCluster4Status ? explorer.getCluster4Status() : null;
  if (togglePocoZeroAi && explorer?.isPocoZeroAiMode) {
    togglePocoZeroAi.checked = explorer.isPocoZeroAiMode();
  }
  const n = cl?.onlineCount ?? 0;
  const zero = Boolean(cl?.pocoZeroAiMode);
  if (cluster4MetaEl) {
    cluster4MetaEl.textContent = zero
      ? `⚡ POCO AI処理 0.00ms（${n}/5台 クラウド稼働中 ・ 約${(n * 0.26).toFixed(2)} CU/h）`
      : `📱 ローカルAI併用中（${n}/5台 クラウド稼働中）`;
  }
  if (cluster4BadgeEl) {
    cluster4BadgeEl.textContent = `${n}/5 CLOUD`;
    cluster4BadgeEl.classList.toggle('custom', n > 0);
  }
}

function syncAllSettingsUi() {
  syncFullscreenUi();
  syncResolutionUi();
  syncApexAiUi();
  syncNpcAiUi();
  syncAeroAiUi();
  syncWildAiUi();
  syncPartnerAiUi();
  syncG52jUi();
  syncRenoUi();
  syncColabCpu1Ui();
  syncColabCpuUi();
  syncColabCpu3Ui();
  syncColabCpu4Ui();
  syncColabCpu5Ui();
  syncCluster4Ui();
  if (toggleDevLite) toggleDevLite.checked = explorer ? Boolean(explorer.devLiteMode) : isDevLiteActive();
  if (!explorer) return;
  const wState = typeof explorer.getWeatherState === 'function'
    ? explorer.getWeatherState()
    : explorer.terreno?.weather?.getState?.(explorer.floorY);
  if (wState) syncWeatherUi(wState);
  if (toggleStorm) toggleStorm.checked = Boolean(explorer.terreno?.storm?.enabled);
  if (toggleJetFlight && typeof explorer.isJetFlightPermitted === 'function') {
    toggleJetFlight.checked = Boolean(explorer.isJetFlightPermitted());
  }
  if (toggleNullFire) toggleNullFire.checked = Boolean(explorer.nullFire?.enabled ?? true);
  if (toggleAudio && explorer.audio) toggleAudio.checked = !explorer.audio.muted && !explorer.devLiteMode;
  if (toggleLight && !isDriving) toggleLight.checked = Boolean(explorer.flashlightOn);
}

function parseFiniteParam(raw) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

// ---- Wire HUD & Settings Events ----
if (btnMap) btnMap.addEventListener('click', () => toggleMap());
if (btnCloseMap) btnCloseMap.addEventListener('click', () => toggleMap(false));
if (btnMap2d) btnMap2d.addEventListener('click', () => setMapMode('2d'));
if (btnMap3d) btnMap3d.addEventListener('click', () => setMapMode('3d'));
if (btnSettings) btnSettings.addEventListener('click', () => toggleSettings());
if (btnCloseSettings) btnCloseSettings.addEventListener('click', () => toggleSettings(false));

if (btnPodAction) {
  btnPodAction.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!explorer) return;
    playUi('ui_toggle');
    if (lastPodHudState && lastPodHudState.isMoving) {
      explorer.skipHyperPodApproach();
    } else {
      explorer.launchHyperPod();
    }
  });
}

if (map3dVehSeg) {
  map3dVehSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-veh]');
    if (!btn) return;
    e.stopPropagation();
    playUi('ui_toggle');
    setSelectedAutopilotVehicle(btn.getAttribute('data-veh'));
  });
}
if (btnMap3dStop) {
  btnMap3dStop.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!explorer) return;
    playUi('ui_toggle');
    explorer.cancelAutopilot();
  });
}
if (btnMap3dFocus) {
  btnMap3dFocus.addEventListener('click', (e) => {
    e.stopPropagation();
    const m3d = explorer?.getOrCreateMap3D?.();
    if (!m3d) return;
    playUi('ui_toggle');
    const focused = m3d.toggleFocusMode();
    btnMap3dFocus.classList.toggle('is-active', Boolean(focused));
  });
}
if (btnMap3dOverview) {
  btnMap3dOverview.addEventListener('click', (e) => {
    e.stopPropagation();
    const m3d = explorer?.getOrCreateMap3D?.();
    if (!m3d) return;
    playUi('ui_toggle');
    m3d.resetOverview(false);
    if (btnMap3dFocus) btnMap3dFocus.classList.remove('is-active');
  });
}
if (btnMap3dZoomIn) {
  btnMap3dZoomIn.addEventListener('click', (e) => {
    e.stopPropagation();
    const m3d = explorer?.getOrCreateMap3D?.();
    if (!m3d) return;
    playUi('zoom_in');
    m3d.zoomByFactor(0.76);
  });
}
if (btnMap3dZoomOut) {
  btnMap3dZoomOut.addEventListener('click', (e) => {
    e.stopPropagation();
    const m3d = explorer?.getOrCreateMap3D?.();
    if (!m3d) return;
    playUi('zoom_out');
    m3d.zoomByFactor(1.30);
  });
}

// ---- Interactive 3D Map Camera & Pick Controller (Orbit / Pan / Pinch-Zoom / Tap-to-Route) ----
if (terreno3dPanel) {
  const pointers3d = new Map();
  let drag3dMode = 'orbit'; // 'orbit' | 'pan'
  let drag3dMoved = 0;
  let tap3dStart = null;
  let prevPinchDist = 0;
  let prevPinchMid = null;

  terreno3dPanel.addEventListener('contextmenu', (e) => e.preventDefault());

  terreno3dPanel.addEventListener('pointerdown', (e) => {
    if (!mapVisible || mapMode !== '3d' || !explorer) return;
    if (e.target.closest('button, .map2d-tl-dock, .map2d-br-dock, .map-float-tr')) return;
    e.preventDefault();
    try { terreno3dPanel.setPointerCapture(e.pointerId); } catch (_) {}
    pointers3d.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
    if (pointers3d.size === 1) {
      drag3dMode = (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit';
      drag3dMoved = 0;
      tap3dStart = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      prevPinchDist = 0;
      prevPinchMid = null;
    } else if (pointers3d.size === 2) {
      tap3dStart = null;
      const pts = Array.from(pointers3d.values());
      prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      prevPinchMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
    }
  });

  terreno3dPanel.addEventListener('pointermove', (e) => {
    if (!pointers3d.has(e.pointerId) || !mapVisible || mapMode !== '3d') return;
    const m3d = explorer?.getOrCreateMap3D?.();
    if (!m3d) return;
    const prev = pointers3d.get(e.pointerId);
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    const rect = terreno3dPanel.getBoundingClientRect();

    if (pointers3d.size === 1) {
      drag3dMoved += Math.hypot(dx, dy);
      if (drag3dMode === 'pan') {
        m3d.panByScreenDelta(dx, dy, rect.width, rect.height);
        if (btnMap3dFocus) btnMap3dFocus.classList.remove('is-active');
      } else {
        m3d.orbitByDelta(dx, dy);
      }
    } else if (pointers3d.size >= 2) {
      const pts = Array.from(pointers3d.values());
      const curDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const curMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      if (prevPinchDist > 8 && curDist > 8) {
        m3d.zoomByFactor(prevPinchDist / curDist);
      }
      if (prevPinchMid) {
        m3d.panByScreenDelta(curMid.x - prevPinchMid.x, curMid.y - prevPinchMid.y, rect.width, rect.height);
        if (btnMap3dFocus) btnMap3dFocus.classList.remove('is-active');
      }
      prevPinchDist = curDist;
      prevPinchMid = curMid;
    }
  });

  const end3dPointer = (e, allowTap) => {
    if (!pointers3d.has(e.pointerId)) return;
    pointers3d.delete(e.pointerId);
    if (allowTap && tap3dStart && tap3dStart.pointerId === e.pointerId && drag3dMoved < 8 && pointers3d.size === 0) {
      const m3d = explorer?.getOrCreateMap3D?.();
      if (m3d) {
        const rect = terreno3dPanel.getBoundingClientRect();
        const hit = m3d.pickAtScreenPoint(e.clientX, e.clientY, rect);
        if (hit && Number.isFinite(hit.worldX) && Number.isFinite(hit.worldZ)) {
          playUi('waypoint_set');
          explorer.startCamperAutopilotTo(selectedAutopilotVehicle, hit.worldX, hit.worldZ, hit.id || 'custom');
          const vLabel = selectedAutopilotVehicle === 'k11' ? '飛行船 K-11' : (selectedAutopilotVehicle === 'armor' ? 'ARMOR-155' : 'キャンピングカー');
          showStatusToast(`${vLabel}の目的地を3Dマップで設定しました`, 'ok');
        }
      }
    }
    if (pointers3d.size < 2) {
      prevPinchDist = 0;
      prevPinchMid = null;
    }
    if (pointers3d.size === 0) tap3dStart = null;
  };
  terreno3dPanel.addEventListener('pointerup', (e) => end3dPointer(e, true));
  terreno3dPanel.addEventListener('pointercancel', (e) => end3dPointer(e, false));
  terreno3dPanel.addEventListener('lostpointercapture', (e) => end3dPointer(e, false));

  terreno3dPanel.addEventListener('wheel', (e) => {
    if (!mapVisible || mapMode !== '3d' || !explorer) return;
    const m3d = explorer.getOrCreateMap3D?.();
    if (!m3d) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    m3d.zoomByFactor(factor);
  }, { passive: false });
}

if (inputSens) {
  inputSens.addEventListener('input', () => applySensitivity(Number(inputSens.value), true));
}
if (toggleSm11s) {
  toggleSm11s.addEventListener('change', () => {
    playUi('ui_toggle');
    applySm11s(toggleSm11s.checked, true);
  });
}
if (selectWeather) {
  selectWeather.addEventListener('change', () => {
    playUi('ui_toggle');
    if (explorer && explorer.setWeather) explorer.setWeather(selectWeather.value, false);
  });
}
if (toggleAutoWeather) {
  toggleAutoWeather.addEventListener('change', () => {
    playUi('ui_toggle');
    if (explorer && explorer.setAutoWeather) explorer.setAutoWeather(toggleAutoWeather.checked);
  });
}
if (toggleJetFlight) {
  toggleJetFlight.addEventListener('change', () => {
    playUi('ui_toggle');
    applyJetFlight(toggleJetFlight.checked, false);
  });
}
if (toggleStorm) {
  toggleStorm.addEventListener('change', () => {
    playUi('ui_toggle');
    applyStorm(toggleStorm.checked, false);
  });
}
if (toggleNullFire) {
  toggleNullFire.addEventListener('change', () => {
    playUi('ui_toggle');
    if (explorer && explorer.setNullFireEnabled) {
      explorer.setNullFireEnabled(toggleNullFire.checked);
    }
  });
}
if (btnNullFireSpawn) {
  btnNullFireSpawn.addEventListener('click', () => {
    playUi('ui_toggle');
    if (explorer && explorer.spawnNullFire) {
      if (isPlayerDead) explorer.respawnPlayer();
      explorer.audio?.init?.();
      explorer.spawnNullFire();
      toggleSettings(false);
    }
  });
}
if (btnNullFireRespawn) {
  btnNullFireRespawn.addEventListener('click', () => {
    playUi('ui_toggle');
    if (explorer && explorer.respawnPlayer) {
      explorer.respawnPlayer();
    }
  });
}
if (toggleLight) {
  toggleLight.addEventListener('change', () => {
    if (!explorer) return;
    if (isDriving) explorer.toggleVehicleHeadlights(toggleLight.checked);
    else explorer.toggleFlashlight(toggleLight.checked);
  });
}
if (toggleAudio) {
  toggleAudio.addEventListener('change', () => {
    if (!explorer) return;
    const wantActive = Boolean(toggleAudio.checked);
    const active = explorer.audio && typeof explorer.audio.setMuted === 'function'
      ? explorer.audio.setMuted(!wantActive)
      : explorer.toggleAudio();
    toggleAudio.checked = Boolean(active);
  });
}
if (togglePerfCb) {
  togglePerfCb.addEventListener('change', () => {
    playUi('ui_toggle');
    togglePerf(togglePerfCb.checked);
  });
}
if (toggleDevLite) {
  toggleDevLite.addEventListener('change', () => {
    applyDevLite(toggleDevLite.checked, true, 'ui');
  });
}

// Secret Developer Ultra-Ultra-Light Key Trigger (1-9, a-h only: Hold [7]+[g]+[h] OR type [1][3][7][g][h])
installDevLiteKeyTrigger((via) => {
  if (!explorer) return;
  applyDevLite(!explorer.devLiteMode, true, via);
});
if (btnSummonNf) {
  btnSummonNf.addEventListener('click', () => {
    playUi('ui_toggle');
    if (explorer && typeof explorer.summonNullForceToPlayer === 'function') {
      explorer.summonNullForceToPlayer();
      toggleSettings(false);
    }
  });
}
if (btnFullscreen) {
  btnFullscreen.addEventListener('click', () => {
    playUi('ui_toggle');
    toggleFullscreen();
  });
}
if (btnDriveExitSettings) {
  btnDriveExitSettings.addEventListener('click', () => {
    if (explorer && isDriving) {
      explorer.interact();
      toggleSettings(false);
    }
  });
}

let aiImporting = false;
if (btnAiImport && inputAiWeights) {
  btnAiImport.addEventListener('click', () => {
    if (!aiImporting) inputAiWeights.click();
  });
  inputAiWeights.addEventListener('change', async () => {
    const file = inputAiWeights.files && inputAiWeights.files[0];
    inputAiWeights.value = '';
    if (!file || !explorer || aiImporting) return;
    if (file.size > MAX_AI_WEIGHTS_BYTES) {
      showStatusToast(`AI重みファイルが大きすぎます（上限 ${Math.round(MAX_AI_WEIGHTS_BYTES / (1024 * 1024))}MB）`, 'error');
      return;
    }
    aiImporting = true;
    try {
      const text = await file.text();
      explorer.loadApexNeuralWeights(text);
      syncApexAiUi();
    } catch (err) {
      showStatusToast(`AI重み読込エラー：${err?.message || err}`, 'error');
    } finally {
      aiImporting = false;
    }
  });
}
if (btnAiReset) {
  btnAiReset.addEventListener('click', () => {
    if (!explorer) return;
    try {
      explorer.resetApexNeuralWeights();
      syncApexAiUi();
    } catch (err) {
      showStatusToast(`AIリセットエラー：${err?.message || err}`, 'error');
    }
  });
}

let npcAiImporting = false;
if (btnNpcAiImport && inputNpcAiWeights) {
  btnNpcAiImport.addEventListener('click', () => {
    if (!npcAiImporting) inputNpcAiWeights.click();
  });
  inputNpcAiWeights.addEventListener('change', async () => {
    const file = inputNpcAiWeights.files && inputNpcAiWeights.files[0];
    inputNpcAiWeights.value = '';
    if (!file || !explorer || npcAiImporting) return;
    if (file.size > MAX_AI_WEIGHTS_BYTES) {
      showStatusToast(`NPC重みファイルが大きすぎます（上限 ${Math.round(MAX_AI_WEIGHTS_BYTES / (1024 * 1024))}MB）`, 'error');
      return;
    }
    npcAiImporting = true;
    try {
      const text = await file.text();
      const peek = JSON.parse(text);
      if (String(peek?.version || '').startsWith('wild-mind')) {
        const meta = explorer.loadWildMindWeights(text);
        syncWildAiUi();
        showStatusToast(`WILD-ECOSYSTEM 4500 AI 読込完了（${meta?.labelJp || 'TPU v6e-1'}）`, 'ok');
      } else if (String(peek?.version || '').startsWith('citizen-mind')) {
        explorer.loadCitizenMindWeights(text);
        showStatusToast('300体文明・交易・集団行動AI（CITIZEN-MIND）を読み込みました！', 'ok');
      } else {
        explorer.loadBioWalkerWeights(text);
      }
      syncNpcAiUi();
    } catch (err) {
      showStatusToast(`NPC重み読込エラー：${err?.message || err}`, 'error');
    } finally {
      npcAiImporting = false;
    }
  });
}
if (btnNpcAiReset) {
  btnNpcAiReset.addEventListener('click', () => {
    if (!explorer) return;
    try {
      explorer.resetBioWalkerWeights();
      if (typeof explorer.resetCitizenMindWeights === 'function') explorer.resetCitizenMindWeights();
      syncNpcAiUi();
    } catch (err) {
      showStatusToast(`NPCリセットエラー：${err?.message || err}`, 'error');
    }
  });
}

let aeroAiImporting = false;
if (btnAeroAiImport && inputAeroAiWeights) {
  btnAeroAiImport.addEventListener('click', () => {
    if (!aeroAiImporting) inputAeroAiWeights.click();
  });
  inputAeroAiWeights.addEventListener('change', async () => {
    const file = inputAeroAiWeights.files && inputAeroAiWeights.files[0];
    inputAeroAiWeights.value = '';
    if (!file || !explorer || aeroAiImporting) return;
    if (file.size > MAX_AI_WEIGHTS_BYTES) {
      showStatusToast(`3D航空AI重みファイルが大きすぎます（上限 ${Math.round(MAX_AI_WEIGHTS_BYTES / (1024 * 1024))}MB）`, 'error');
      return;
    }
    aeroAiImporting = true;
    try {
      const text = await file.text();
      const meta = explorer.loadAeroHunterWeights(text);
      syncAeroAiUi();
      showStatusToast(`AERO-HUNTER 3D AI 読込完了（${meta?.labelJp || 'TPU v6e-1'}）`, 'ok');
    } catch (err) {
      showStatusToast(`3D航空AI読込エラー：${err?.message || err}`, 'error');
    } finally {
      aeroAiImporting = false;
    }
  });
}
if (btnAeroAiReset) {
  btnAeroAiReset.addEventListener('click', () => {
    if (!explorer) return;
    try {
      explorer.resetAeroHunterWeights();
      syncAeroAiUi();
    } catch (err) {
      showStatusToast(`3D航空AIリセットエラー：${err?.message || err}`, 'error');
    }
  });
}

let wildAiImporting = false;
if (btnWildAiImport && inputWildAiWeights) {
  btnWildAiImport.addEventListener('click', () => {
    if (!wildAiImporting) inputWildAiWeights.click();
  });
  inputWildAiWeights.addEventListener('change', async () => {
    const file = inputWildAiWeights.files && inputWildAiWeights.files[0];
    inputWildAiWeights.value = '';
    if (!file || !explorer || wildAiImporting) return;
    if (file.size > MAX_AI_WEIGHTS_BYTES) {
      showStatusToast(`動物生態系AI重みファイルが大きすぎます（上限 ${Math.round(MAX_AI_WEIGHTS_BYTES / (1024 * 1024))}MB）`, 'error');
      return;
    }
    wildAiImporting = true;
    try {
      const text = await file.text();
      const meta = explorer.loadWildMindWeights(text);
      syncWildAiUi();
      showStatusToast(`WILD-ECOSYSTEM 4500 AI 読込完了（${meta?.labelJp || 'TPU v6e-1'}）`, 'ok');
    } catch (err) {
      showStatusToast(`動物生態系AI読込エラー：${err?.message || err}`, 'error');
    } finally {
      wildAiImporting = false;
    }
  });
}
if (btnWildAiReset) {
  btnWildAiReset.addEventListener('click', () => {
    if (!explorer) return;
    try {
      explorer.resetWildMindWeights();
      syncWildAiUi();
      showStatusToast('WILD-ECOSYSTEM 4500 AI を内蔵モデルに戻しました', 'info');
    } catch (err) {
      showStatusToast(`動物生態系AIリセットエラー：${err?.message || err}`, 'error');
    }
  });
}

if (selectResolution) {
  selectResolution.addEventListener('change', () => {
    if (!explorer || typeof explorer.setResolutionPreset !== 'function') return;
    playUi('ui_toggle');
    explorer.setResolutionPreset(selectResolution.value, true);
    syncResolutionUi();
  });
}

let partnerAiImporting = false;
if (btnPartnerAiImport && inputPartnerAiWeights) {
  btnPartnerAiImport.addEventListener('click', () => {
    if (partnerAiImporting) return;
    inputPartnerAiWeights.value = '';
    inputPartnerAiWeights.click();
  });
  inputPartnerAiWeights.addEventListener('change', async () => {
    const file = inputPartnerAiWeights.files && inputPartnerAiWeights.files[0];
    if (!file || !explorer || partnerAiImporting) return;
    if (file.size > MAX_PARTNER_AETHER_BYTES) {
      showStatusToast(`相棒モデルファイルが大きすぎます（最大260MB）`, 'error');
      return;
    }
    partnerAiImporting = true;
    showStatusToast(`相棒AI「アイラ」読込中 (${(file.size / 1048576).toFixed(1)} MB)...`, 'info');
    try {
      const buf = await file.arrayBuffer();
      await explorer.loadPartnerApexWeights(buf);
      syncPartnerAiUi();
    } catch (err) {
      showStatusToast(`相棒AI読込エラー：${err?.message || err}`, 'error');
    } finally {
      partnerAiImporting = false;
    }
  });
}
if (btnPartnerAiReset) {
  btnPartnerAiReset.addEventListener('click', () => {
    if (!explorer || typeof explorer.resetPartnerApexWeights !== 'function') return;
    explorer.resetPartnerApexWeights();
    syncPartnerAiUi();
  });
}
document.querySelectorAll('.partner-cmd-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!explorer || typeof explorer.setPartnerCommandMode !== 'function') return;
    playUi('ui_toggle');
    explorer.setPartnerCommandMode(btn.getAttribute('data-pcmd') || 'FOLLOW');
    syncPartnerAiUi();
  });
});

if (btnG52jOffer) {
  btnG52jOffer.addEventListener('click', async () => {
    if (!explorer || typeof explorer.createRemoteAiOfferCode !== 'function') return;
    try {
      showStatusToast('Offer接続コードを生成中...', 'info');
      const code = await explorer.createRemoteAiOfferCode();
      if (inputG52jCode) {
        inputG52jCode.value = code;
        inputG52jCode.focus();
        inputG52jCode.select();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { await navigator.clipboard.writeText(code); } catch { /* ignore */ }
      }
      showStatusToast('①Offerコードを発行＆コピーしました！g52jの「ノード画面」へ貼り付けてください', 'ok');
    } catch (err) {
      showStatusToast(`Offer生成エラー：${err?.message || err}`, 'error');
    }
  });
}
if (btnG52jConnect) {
  btnG52jConnect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.applyRemoteAiAnswerCode !== 'function') return;
    const raw = (inputG52jCode?.value || '').trim();
    if (!raw) {
      showStatusToast('g52j側で発行されたAnswerコードを貼り付けてください', 'warn');
      return;
    }
    try {
      await explorer.applyRemoteAiAnswerCode(raw);
      syncG52jUi();
      syncPartnerAiUi();
    } catch (err) {
      showStatusToast(`g52j接続エラー：${err?.message || err}`, 'error');
    }
  });
}
if (btnG52jDisconnect) {
  btnG52jDisconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectRemoteAiBridge !== 'function') return;
    explorer.disconnectRemoteAiBridge();
    syncG52jUi();
    syncPartnerAiUi();
  });
}

if (btnRenoOffer) {
  btnRenoOffer.addEventListener('click', async () => {
    if (!explorer || typeof explorer.createRenoOfferCode !== 'function') return;
    try {
      showStatusToast('OPPO Reno5 A 用 Offerコードを生成中...', 'info');
      const code = await explorer.createRenoOfferCode();
      if (inputRenoCode) {
        inputRenoCode.value = code;
        inputRenoCode.focus();
        inputRenoCode.select();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { await navigator.clipboard.writeText(code); } catch { /* ignore */ }
      }
      showStatusToast('①Reno5 A用Offerを発行＆コピーしました！Reno画面(./reno-legion.html)へ貼ってください', 'ok');
    } catch (err) {
      showStatusToast(`Reno Offer生成エラー：${err?.message || err}`, 'error');
    }
  });
}
if (btnRenoConnect) {
  btnRenoConnect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.applyRenoAnswerCode !== 'function') return;
    const raw = (inputRenoCode?.value || '').trim();
    if (!raw) {
      showStatusToast('OPPO Reno5 A で生成されたAnswerコードを貼り付けてください', 'warn');
      return;
    }
    try {
      await explorer.applyRenoAnswerCode(raw);
      syncRenoUi();
    } catch (err) {
      showStatusToast(`Reno5 A接続エラー：${err?.message || err}`, 'error');
    }
  });
}
if (btnRenoDisconnect) {
  btnRenoDisconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectRenoLegion !== 'function') return;
    explorer.disconnectRenoLegion();
    syncRenoUi();
  });
}

const _isolateInputKeys = (el) => {
  if (!el) return;
  for (const ev of ['keydown', 'keyup', 'keypress']) {
    el.addEventListener(ev, (e) => e.stopPropagation());
  }
};
for (const inp of [inputPartnerChat, inputColabCpu1Url, inputColabCpuUrl, inputColabCpu3Url, inputColabCpu4Url, inputColabCpu5Url]) {
  _isolateInputKeys(inp);
}

const sendPartnerChatFromUi = () => {
  if (!inputPartnerChat || !explorer || typeof explorer.sendPartnerChat !== 'function') return;
  const txt = inputPartnerChat.value.trim();
  if (!txt) return;
  inputPartnerChat.value = '';
  explorer.sendPartnerChat(txt);
  syncPartnerMiniHud();
};
if (btnPartnerChatSend) btnPartnerChatSend.addEventListener('click', sendPartnerChatFromUi);
if (inputPartnerChat) {
  inputPartnerChat.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      sendPartnerChatFromUi();
      inputPartnerChat.blur();
    }
  });
}

if (togglePocoZeroAi) {
  togglePocoZeroAi.addEventListener('change', () => {
    if (!explorer || typeof explorer.setPocoZeroAiMode !== 'function') return;
    explorer.setPocoZeroAiMode(togglePocoZeroAi.checked, true);
    syncAllSettingsUi();
  });
}

if (btnColabAllConnect) {
  btnColabAllConnect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.connectAll4ColabNodes !== 'function') return;
    const urls = {
      cpu1: (inputColabCpu1Url?.value || '').trim(),
      cpu2: (inputColabCpuUrl?.value || '').trim(),
      cpu3: (inputColabCpu3Url?.value || '').trim(),
      cpu4: (inputColabCpu4Url?.value || '').trim(),
      cpu5: (inputColabCpu5Url?.value || '').trim(),
    };
    if (!urls.cpu1 && !urls.cpu2 && !urls.cpu3 && !urls.cpu4 && !urls.cpu5) {
      showStatusToast('CPU #1〜#5 の wss:// URL を1つ以上入力してください', 'warn');
      return;
    }
    showStatusToast('⚡ Colab Pro High-RAM CPU クラスタへ一括接続中...', 'info');
    await explorer.connectAll4ColabNodes(urls);
    syncAllSettingsUi();
  });
}
if (btnColabAllDisconnect) {
  btnColabAllDisconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectAll4ColabNodes !== 'function') return;
    explorer.disconnectAll4ColabNodes();
    syncAllSettingsUi();
  });
}

if (btnColabCpu1Connect) {
  btnColabCpu1Connect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.connectPartnerColabCpu !== 'function') return;
    const raw = (inputColabCpu1Url?.value || '').trim();
    if (!raw) { showStatusToast('CPU #1 の wss:// URL を貼ってください', 'warn'); return; }
    try {
      showStatusToast('☁️ Colab CPU #1（相棒GOD 24B＋Qwen2.5 LLM）接続中...', 'info');
      await explorer.connectPartnerColabCpu(raw);
      syncAllSettingsUi();
    } catch (err) {
      showStatusToast(`CPU #1 接続エラー：${err?.message || err}`, 'error');
      syncColabCpu1Ui();
    }
  });
}
if (btnColabCpu1Disconnect) {
  btnColabCpu1Disconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectPartnerColabCpu !== 'function') return;
    explorer.disconnectPartnerColabCpu();
    syncAllSettingsUi();
  });
}

if (btnColabCpuConnect) {
  btnColabCpuConnect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.connectColabOvermind !== 'function') return;
    const raw = (inputColabCpuUrl?.value || '').trim();
    if (!raw) {
      showStatusToast('CPU #2 の wss:// URL を貼ってください', 'warn');
      return;
    }
    try {
      showStatusToast('☁️ Colab CPU #2（1,500人人間文明＆24B世界監督）接続中...', 'info');
      await explorer.connectColabOvermind(raw);
      syncAllSettingsUi();
    } catch (err) {
      showStatusToast(`CPU #2 接続エラー：${err?.message || err}`, 'error');
      syncColabCpuUi();
    }
  });
}
if (btnColabCpuDisconnect) {
  btnColabCpuDisconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectColabOvermind !== 'function') return;
    explorer.disconnectColabOvermind();
    syncAllSettingsUi();
  });
}

if (btnColabCpu3Connect) {
  btnColabCpu3Connect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.connectColabWildlife !== 'function') return;
    const raw = (inputColabCpu3Url?.value || '').trim();
    if (!raw) { showStatusToast('CPU #3 の wss:// URL を貼ってください', 'warn'); return; }
    try {
      showStatusToast('☁️ Colab CPU #3（野生動物5,000〜6,000体 生態系）接続中...', 'info');
      await explorer.connectColabWildlife(raw);
      syncAllSettingsUi();
    } catch (err) {
      showStatusToast(`CPU #3 接続エラー：${err?.message || err}`, 'error');
      syncColabCpu3Ui();
    }
  });
}
if (btnColabCpu3Disconnect) {
  btnColabCpu3Disconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectColabWildlife !== 'function') return;
    explorer.disconnectColabWildlife();
    syncAllSettingsUi();
  });
}

if (btnColabCpu4Connect) {
  btnColabCpu4Connect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.connectColabVehicles !== 'function') return;
    const raw = (inputColabCpu4Url?.value || '').trim();
    if (!raw) { showStatusToast('CPU #4 の wss:// URL を貼ってください', 'warn'); return; }
    try {
      showStatusToast('☁️ Colab CPU #4（128乗物・48武装飛行船・操縦＆NULL FIRE）接続中...', 'info');
      await explorer.connectColabVehicles(raw);
      syncAllSettingsUi();
    } catch (err) {
      showStatusToast(`CPU #4 接続エラー：${err?.message || err}`, 'error');
      syncColabCpu4Ui();
    }
  });
}
if (btnColabCpu4Disconnect) {
  btnColabCpu4Disconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectColabVehicles !== 'function') return;
    explorer.disconnectColabVehicles();
    syncAllSettingsUi();
  });
}

if (btnColabCpu5Connect) {
  btnColabCpu5Connect.addEventListener('click', async () => {
    if (!explorer || typeof explorer.connectColabLlmBrain !== 'function') return;
    const raw = (inputColabCpu5Url?.value || '').trim();
    if (!raw) { showStatusToast('CPU #5 (大型LLM) の wss:// URL を貼ってください', 'warn'); return; }
    try {
      showStatusToast('🧠 Colab CPU #5（Qwen2.5-14B/32B 日本語LLM司令塔）接続中...', 'info');
      await explorer.connectColabLlmBrain(raw);
      syncAllSettingsUi();
    } catch (err) {
      showStatusToast(`CPU #5 接続エラー：${err?.message || err}`, 'error');
      syncColabCpu5Ui();
    }
  });
}
if (btnColabCpu5Disconnect) {
  btnColabCpu5Disconnect.addEventListener('click', () => {
    if (!explorer || typeof explorer.disconnectColabLlmBrain !== 'function') return;
    explorer.disconnectColabLlmBrain();
    syncAllSettingsUi();
  });
}

if (btnDriveJetPerm) {
  btnDriveJetPerm.addEventListener('click', (e) => {
    e.stopPropagation();
    playUi('ui_toggle');
    const cur = explorer && typeof explorer.isJetFlightPermitted === 'function' ? explorer.isJetFlightPermitted() : false;
    applyJetFlight(!cur, false);
  });
}
if (btnDriveAuto) {
  btnDriveAuto.addEventListener('click', (e) => {
    e.stopPropagation();
    if (explorer && isDriving) explorer.toggleVehicleAutopilot();
  });
}
if (btnDriveCam) {
  btnDriveCam.addEventListener('click', (e) => {
    e.stopPropagation();
    playUi('camera_switch');
    if (explorer && isDriving) explorer.cycleDriveCameraMode();
  });
}
if (btnDriveExit) {
  btnDriveExit.addEventListener('click', (e) => {
    e.stopPropagation();
    if (explorer && isDriving) explorer.interact();
  });
}

if (btnNfDest) {
  btnNfDest.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleNfDestPanel();
  });
}
if (btnCloseNfDest) {
  btnCloseNfDest.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleNfDestPanel(false);
  });
}
if (nfCatBar) {
  nfCatBar.addEventListener('click', (e) => {
    const chip = e.target.closest?.('.nf-cat-chip');
    if (!chip) return;
    e.stopPropagation();
    playUi('ui_toggle');
    nfActiveCategory = chip.dataset.cat || 'all';
    nfCatBar.querySelectorAll('.nf-cat-chip').forEach((el) => {
      el.classList.toggle('active', el === chip);
    });
    renderNfDestGrid();
  });
}
if (btnNfOrbit) {
  btnNfOrbit.addEventListener('click', (e) => {
    e.stopPropagation();
    playUi('ui_toggle');
    if (explorer) explorer.toggleNullForceOrbit();
  });
}
if (btnNfLand) {
  btnNfLand.addEventListener('click', (e) => {
    e.stopPropagation();
    playUi('ui_toggle');
    if (explorer) explorer.commandNullForceLand(false);
  });
}
if (btnCloseNfGuide) {
  btnCloseNfGuide.addEventListener('click', (e) => {
    e.stopPropagation();
    hideNfGuideCard();
  });
}
if (btnNfGuideNext) {
  btnNfGuideNext.addEventListener('click', (e) => {
    e.stopPropagation();
    hideNfGuideCard();
    toggleNfDestPanel(true);
  });
}
if (btnNfGuideOrbit) {
  btnNfGuideOrbit.addEventListener('click', (e) => {
    e.stopPropagation();
    playUi('ui_toggle');
    if (explorer) explorer.toggleNullForceOrbit();
  });
}
if (btnNfGuideLand) {
  btnNfGuideLand.addEventListener('click', (e) => {
    e.stopPropagation();
    hideNfGuideCard();
    if (explorer) explorer.commandNullForceLand(false);
  });
}

if (btnNfAscent) {
  btnNfAscent.addEventListener('click', (e) => {
    e.stopPropagation();
    playUi('ui_toggle');
    if (explorer && typeof explorer.commandNullForceAutoAscent === 'function') {
      explorer.commandNullForceAutoAscent();
    }
  });
}

function bindClimbHold(btn, dir, mode = 'k11') {
  if (!btn) return;
  const start = (e) => {
    if (activeClimbPointerId !== null && activeClimbPointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    activeClimbPointerId = e.pointerId;
    activeClimbBtn = btn;
    try { btn.setPointerCapture(e.pointerId); } catch (_) {}
    btn.classList.add('active');
    if (explorer) {
      if (mode === 'vehJet' && typeof explorer.setVehicleJetClimbInput === 'function') {
        explorer.setVehicleJetClimbInput(dir);
      } else if (mode === 'nullForce' && typeof explorer.setNullForceClimbInput === 'function') {
        explorer.setNullForceClimbInput(dir);
      } else if (typeof explorer.setK11ClimbInput === 'function') {
        explorer.setK11ClimbInput(dir);
      }
    }
  };
  const stop = (e) => {
    if (e && e.pointerId !== activeClimbPointerId) return;
    if (e) e.stopPropagation();
    releaseClimbHold();
  };
  btn.addEventListener('pointerdown', start);
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointercancel', stop);
  btn.addEventListener('lostpointercapture', stop);
}
bindClimbHold(btnK11Up, 1, 'k11');
bindClimbHold(btnK11Down, -1, 'k11');
bindClimbHold(btnVehJetUp, 1, 'vehJet');
bindClimbHold(btnVehJetDown, -1, 'vehJet');
bindClimbHold(btnNfUp, 1, 'nullForce');
bindClimbHold(btnNfDown, -1, 'nullForce');

if (btnK11Silo) {
  btnK11Silo.addEventListener('click', (e) => {
    e.stopPropagation();
    if (explorer) explorer.toggleNullSilo();
  });
}
if (btnK11Refuel) {
  btnK11Refuel.addEventListener('click', (e) => {
    e.stopPropagation();
    if (explorer) explorer.refuelK11();
  });
}
if (btnK11CallRv) {
  btnK11CallRv.addEventListener('click', (e) => {
    e.stopPropagation();
    if (explorer) explorer.summonCamperToK11('camper');
  });
}
if (btnK11CallArmor) {
  btnK11CallArmor.addEventListener('click', (e) => {
    e.stopPropagation();
    if (explorer) explorer.summonCamperToK11('armor');
  });
}
if (autopilotStopChip) {
  autopilotStopChip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (explorer) explorer.cancelAutopilot();
  });
}
if (interactPromptEl) {
  interactPromptEl.addEventListener('click', () => explorer && explorer.interact());
}
if (mobCrouch) {
  mobCrouch.addEventListener('click', () => explorer && !isDriving && explorer.toggleCrouch());
}

// ---- Overlay Dismiss & Lifecycle Guards (Desktop Escape / Outside Tap / Blur / Pagehide) ----
window.addEventListener('keydown', (e) => {
  if (isPlayerDead) {
    const k = e.key.toLowerCase();
    if (!e.repeat && (k === 'r' || k === 'enter' || k === ' ') && (performance.now() - deathShownAtMs) > 850) {
      e.preventDefault();
      if (explorer && explorer.respawnPlayer) explorer.respawnPlayer();
    }
    return;
  }
  if (e.key !== 'Escape') return;
  if (nfDestVisible) {
    e.preventDefault();
    toggleNfDestPanel(false);
  } else if (settingsVisible) {
    e.preventDefault();
    toggleSettings(false);
  } else if (mapVisible) {
    e.preventDefault();
    toggleMap(false);
  }
});

document.addEventListener('pointerdown', (e) => {
  if (!settingsVisible || mapVisible) return;
  if (settingsSheet && settingsSheet.contains(e.target)) return;
  if (btnSettings && btnSettings.contains(e.target)) return;
  toggleSettings(false);
});

window.addEventListener('blur', releaseAllTouchInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseAllTouchInputs();
});
window.addEventListener('pagehide', (e) => {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (hitFlashTimer) {
    clearTimeout(hitFlashTimer);
    hitFlashTimer = null;
  }
  releaseAllTouchInputs();
  if (!e.persisted && explorer && typeof explorer.dispose === 'function') {
    explorer.dispose();
  }
});

// ---- 2.3× Ergonomic Touch Dual-Thumb Joystick + Direct 3D Physical Button Tap ----
const getJoyMaxR = () => Math.max(48, ((joyBase && joyBase.offsetWidth) || 285) * 0.388);

if (joyZone && joyBase && joyKnob) {
  joyZone.addEventListener('pointerdown', (e) => {
    if (mapVisible || settingsVisible || isPlayerDead || joyTouchId !== null || !explorer) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const rect = joyZone.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    e.preventDefault();
    joyTouchId = e.pointerId;
    try { joyZone.setPointerCapture(e.pointerId); } catch (_) {}
    const half = (joyBase.offsetWidth || 285) * 0.5;
    const padX = Math.min(half * 0.65, rect.width * 0.36);
    const padY = Math.min(half * 0.55, rect.height * 0.36);
    joyOrigin = {
      x: Math.max(padX, Math.min(rect.width - padX * 0.45, e.clientX - rect.left)),
      y: Math.max(padY, Math.min(rect.height - padY, e.clientY - rect.top)),
    };
    joyBase.classList.remove('joy-base-idle');
    joyBase.style.left = `${joyOrigin.x}px`;
    joyBase.style.top = `${joyOrigin.y}px`;
    joyKnob.style.transform = 'translate(0px, 0px)';
  });

  joyZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyTouchId || !explorer) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const rect = joyZone.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    const maxR = getJoyMaxR();
    let dx = (e.clientX - rect.left) - joyOrigin.x;
    let dy = (e.clientY - rect.top) - joyOrigin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    const norm = Math.min(1, dist / maxR);
    explorer.setVirtualMove(dx / maxR, dy / maxR, norm > 0.86);
  });

  const releaseJoy = (e) => {
    if (e.pointerId !== joyTouchId) return;
    joyTouchId = null;
    joyKnob.style.transform = 'translate(0px, 0px)';
    joyBase.classList.add('joy-base-idle');
    if (explorer) explorer.setVirtualMove(0, 0, false);
  };
  joyZone.addEventListener('pointerup', releaseJoy);
  joyZone.addEventListener('pointercancel', releaseJoy);
  joyZone.addEventListener('lostpointercapture', releaseJoy);
}

if (lookZone) {
  lookZone.addEventListener('pointerdown', (e) => {
    if (mapVisible || isPlayerDead || lookTouchId !== null || !explorer) return;
    if (settingsVisible) {
      toggleSettings(false);
      return;
    }
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    e.preventDefault();
    lookTouchId = e.pointerId;
    try { lookZone.setPointerCapture(e.pointerId); } catch (_) {}
    lookLast = { x: e.clientX, y: e.clientY };
    lookMoved = 0;
  });

  lookZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookTouchId || !explorer) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const dx = e.clientX - lookLast.x;
    const dy = e.clientY - lookLast.y;
    lookMoved += Math.hypot(dx, dy);
    lookLast = { x: e.clientX, y: e.clientY };
    explorer.applyTouchLook(dx, dy);
  });

  const releaseLook = (e, allowTapInteract) => {
    if (e.pointerId !== lookTouchId) return;
    lookTouchId = null;
    const moved = lookMoved;
    lookMoved = 0;
    if (
      allowTapInteract &&
      moved < 10 &&
      explorer &&
      !isDriving &&
      !mapVisible &&
      !settingsVisible &&
      Number.isFinite(e.clientX) &&
      Number.isFinite(e.clientY)
    ) {
      explorer.interactAtScreenPoint(e.clientX, e.clientY);
    }
  };
  lookZone.addEventListener('pointerup', (e) => releaseLook(e, true));
  lookZone.addEventListener('pointercancel', (e) => releaseLook(e, false));
  lookZone.addEventListener('lostpointercapture', (e) => releaseLook(e, false));
}

// ---- Asynchronous Boot: Off-Thread / IndexedDB / Dev-Lite Geomorphology + 3D Explorer ----
async function bootExplorer() {
  const params = new URLSearchParams(window.location.search);
  const devLiteBoot = isDevLiteActive();
  try {
    if (!canvas3dEl) throw new Error('Missing #canvas-3d container');
    const prebakedGeomorph = await prepareTerrenoGeomorphologyAsync(devLiteBoot);
    explorer = new FirstPersonHouseExplorer(canvas3dEl, {
      prebakedGeomorph,
      onPoseUpdate: (pose) => {
        lastPose = pose;
        if (mapVisible && mapMode === '2d' && terrenoMap2d) {
          terrenoMap2d.render(pose);
        }
      },
      onMap3DFrame: (m3d, pose) => {
        if (mapVisible && mapMode === '3d') {
          renderMap3DLabels(m3d, pose);
        }
      },
      onHyperPodChange: (active, state) => updatePodHUD(active, state),
      onAimChange: (aim) => {
        if (isDriving || mapVisible) {
          if (reticleEl) reticleEl.classList.remove('aiming');
          if (interactPromptEl) interactPromptEl.classList.add('hidden');
          return;
        }
        const active = Boolean(aim);
        if (reticleEl) reticleEl.classList.toggle('aiming', active);
        if (interactPromptEl) interactPromptEl.classList.toggle('hidden', !active);
        if (aim && interactLabelEl) {
          interactLabelEl.textContent = aim.prompt;
        }
      },
      onDriveChange: (driving, state) => updateDriveHUD(driving, state),
      onStatusToast: (msg, kind) => showStatusToast(msg, kind),
      onNullForceSelectReady: () => {
        hideNfGuideCard();
        toggleNfDestPanel(true);
      },
      onNullForceArrival: (dest) => {
        toggleNfDestPanel(false);
        showNfGuideCard(dest);
      },
      onNullForceOverlayClose: () => {
        if (nfDestVisible) toggleNfDestPanel(false);
        hideNfGuideCard();
      },
      onFlashlightChange: (on) => {
        if (!isDriving && toggleLight) toggleLight.checked = Boolean(on);
      },
      onCrouchChange: (crouching) => {
        if (mobCrouch) mobCrouch.classList.toggle('active', Boolean(crouching));
      },
      onAudioChange: (active) => {
        if (toggleAudio) toggleAudio.checked = Boolean(active);
      },
      onSurfaceSuperChange: (on) => {
        if (toggleSm11s) toggleSm11s.checked = Boolean(on);
      },
      onDevLiteChange: (on) => {
        if (toggleDevLite) toggleDevLite.checked = Boolean(on);
      },
      onJetPermissionChange: (on) => {
        const enabled = Boolean(on);
        if (toggleJetFlight) toggleJetFlight.checked = enabled;
        if (terrenoMap2d && terrenoMap2d.setJetPermitted) terrenoMap2d.setJetPermitted(enabled);
      },
      onStormChange: (on) => {
        if (toggleStorm) toggleStorm.checked = Boolean(on);
      },
      onNullFireEnabledChange: (on) => {
        if (toggleNullFire) toggleNullFire.checked = Boolean(on);
      },
      onNullFireUpdate: (st) => {
        renderNullFireUI(st);
      },
      onNullFireHit: () => {
        triggerNullFireHitFlash();
      },
      onPlayerDeath: (st) => {
        showNullFireDeath(st);
      },
      onPlayerRespawn: (st) => {
        hideNullFireDeath();
        renderNullFireUI(st);
      },
      onWeatherChange: (st) => {
        if (!st) return;
        if (selectWeather && st.id && selectWeather.value !== st.id) selectWeather.value = st.id;
        if (weatherMetaEl) {
          const temp = Number.isFinite(st.localTempC) ? `${Math.round(st.localTempC)}℃` : '';
          weatherMetaEl.textContent = temp ? `${st.nameJp} ${temp}` : String(st.nameJp || '');
        }
        if (toggleAutoWeather) toggleAutoWeather.checked = Boolean(st.autoCycle);
      },
      onToggleMap: () => toggleMap(),
      onToggleTelemetry: () => togglePerf(),
      onToggleCommunityHub: () => toggleCommHub(),
      onResolutionChange: () => {
        syncResolutionUi();
      },
      onRemoteAiStatusChange: (st) => {
        syncG52jUi(st);
        syncColabCpu1Ui(st);
        syncPartnerAiUi();
        syncCluster4Ui();
      },
      onRenoLegionStatusChange: (st) => {
        syncRenoUi(st);
      },
      onColabOvermindStatusChange: (st) => {
        syncColabCpuUi(st);
        syncCluster4Ui();
      },
      onColabWildlifeStatusChange: (st) => {
        syncColabCpu3Ui(st);
        syncCluster4Ui();
      },
      onColabVehiclesStatusChange: (st) => {
        syncColabCpu4Ui(st);
        syncCluster4Ui();
      },
      onColabLlmBrainStatusChange: (st) => {
        syncColabCpu5Ui(st);
        syncCluster4Ui();
      },
      onPocoZeroAiChange: () => {
        syncAllSettingsUi();
      },
      onPartnerSpeech: (lineJp) => {
        if (lineJp) showStatusToast(`✨ アイラ: 「${lineJp}」`, 'info');
      },
      onTelemetry: (t) => {
        if (perfVisible) renderTelemetry(t);
        syncNpcSocialHud();
        syncPartnerMiniHud(t?.partner, t?.remoteAi);
      },
    });
  } catch (err) {
    if (webglErrorEl) webglErrorEl.classList.remove('hidden');
    if (webglErrorMsgEl) webglErrorMsgEl.textContent = String(err?.message || err);
    if (hudTopEl) hudTopEl.classList.add('hidden');
    if (touchLayerEl) touchLayerEl.classList.add('hidden');
    if (reticleEl) reticleEl.classList.add('hidden');
    if (mobileActionsEl) mobileActionsEl.classList.add('hidden');
    if (driveHudEl) driveHudEl.classList.add('hidden');
    if (interactPromptEl) interactPromptEl.classList.add('hidden');
  }

  try {
    const savedSens = parseFiniteParam(localStorage.getItem(STORAGE_SENS_KEY));
    if (savedSens !== null) applySensitivity(savedSens, false);
    const savedSm11s = localStorage.getItem(STORAGE_SM11S_KEY);
    if (savedSm11s === '1' && !devLiteBoot) applySm11s(true, false);
  } catch (_) {}

  // ---- URL Parameters for Verification, Deep-Links & NVIDIA T4 Cloud GPU Rendering ----
  if (explorer) {
    const cloudRenderParam = params.get('cloudRender');
    if (cloudRenderParam === 't4' || cloudRenderParam === 'gpu') {
      const sRes = parseInt(params.get('shadowRes') || '2048', 10) || 2048;
      if (typeof explorer.enableCloudT4Ultra === 'function') {
        explorer.enableCloudT4Ultra(sRes);
      }
      // Hide duplicate mobile touch sticks on the T4 video output (POCO F7 renders native touch controls!)
      if (touchLayerEl) touchLayerEl.classList.add('hidden');
      if (mobileActionsEl) mobileActionsEl.classList.add('hidden');
      if (params.get('zeroAi') === '0' && typeof explorer.setPocoZeroAiMode === 'function') {
        explorer.setPocoZeroAiMode(false, false);
      } else if (params.get('zeroAi') === '1' && typeof explorer.setPocoZeroAiMode === 'function') {
        explorer.setPocoZeroAiMode(true, false);
      }
      const cUrls = {
        cpu1: params.get('cpu1') || '',
        cpu2: params.get('cpu2') || '',
        cpu3: params.get('cpu3') || '',
        cpu4: params.get('cpu4') || '',
        cpu5: params.get('cpu5') || '',
      };
      if ((cUrls.cpu1 || cUrls.cpu2 || cUrls.cpu3 || cUrls.cpu4 || cUrls.cpu5) && typeof explorer.connectAll4ColabNodes === 'function') {
        explorer.connectAll4ColabNodes(cUrls).then(() => syncAllSettingsUi()).catch(() => {});
      }
    }

    // Ultra-Low-Latency Direct Input & Telemetry Bridge for NVIDIA T4 Cloud Render Streaming Server
    window.__CLOUD_INPUT__ = {
      setMove(vx, vz, sprint = false) {
        if (!explorer) return;
        explorer.virtualMove.x = Math.max(-1, Math.min(1, Number(vx) || 0));
        explorer.virtualMove.z = Math.max(-1, Math.min(1, Number(vz) || 0));
        explorer.virtualMove.sprint = Boolean(sprint);
      },
      addLook(dx, dy) {
        if (explorer?.applyCloudLookDelta) explorer.applyCloudLookDelta(dx, dy);
      },
      keyEvent(isDown, code) {
        if (!explorer || !code) return;
        if (isDown) explorer.keys.add(String(code));
        else explorer.keys.delete(String(code));
      },
      action(name, arg = null) {
        if (!explorer) return null;
        switch (name) {
          case 'interact': return explorer.interactAimed?.();
          case 'jump': return explorer.triggerJump?.() ?? (explorer.keys.add('Space'), setTimeout(() => explorer.keys.delete('Space'), 120));
          case 'crouch': return explorer.toggleCrouch?.();
          case 'map': return toggleMap();
          case 'commHub': return toggleCommHub();
          case 'driveExit': return explorer.exitVehicle?.();
          case 'autopilot': return explorer.toggleVehicleAutopilot?.();
          case 'jetPerm': return applyJetFlight(!(explorer.isJetFlightPermitted?.()), false);
          case 'nullForce': return explorer.summonNullForce?.();
          case 'storm': return applyStorm(!(explorer.terreno?.storm?.enabled), false);
          case 'partnerMode': return explorer.setPartnerCommandMode?.(String(arg || 'FOLLOW'));
          case 'partnerChat': return explorer.sendPartnerChat?.(String(arg || ''));
          case 'setZeroAi': return explorer.setPocoZeroAiMode?.(Boolean(arg), false);
          case 'connectCluster4': return explorer.connectAll4ColabNodes?.(arg || {});
          case 'restoreMemoryVault': return explorer.restoreMemoryVault?.(arg || {});
          case 'setCleanFeed': {
            const hide = Boolean(arg);
            for (const el of [hudTopEl, partnerMiniHud, statusToastEl, npcSocialCard]) {
              if (el) el.style.opacity = hide ? '0' : '';
            }
            return hide;
          }
          default: return null;
        }
      },
      getHudSnapshot() {
        if (!explorer) return null;
        const tel = explorer.adaptive?.getTelemetry ? explorer.adaptive.getTelemetry() : {};
        const edge = explorer.getCloudEdgeTelemetry ? explorer.getCloudEdgeTelemetry() : {};
        return {
          fps: tel.fps || 0,
          frameMs: tel.frameMs || '0',
          drawCalls: tel.drawCalls || 0,
          triangles: tel.triangles || 0,
          renderer: explorer.getWebGLRendererName ? explorer.getWebGLRendererName() : 'WebGL',
          driving: explorer.drivingVehicle || null,
          partner: edge.partner || (explorer.getPartnerApexSummary ? explorer.getPartnerApexSummary() : null),
          cluster4: explorer.getCluster4Status ? explorer.getCluster4Status() : null,
          nullFire: edge.nullFire || (explorer.getNullFireState ? explorer.getNullFireState() : null),
          player: edge.player || null,
          env: edge.env || null,
          vehicle: edge.vehicle || null,
          radarCitizens: edge.radarCitizens || [],
          aimPrompt: explorer._cachedAim?.prompt || '',
        };
      },
    };

    // Mode ② Deterministic Replay Capture & Frame-Perfect Offline Render Bridge (FHD/2K 30-120fps, 4K 30fps on T4!)
    window.__CLOUD_REPLAY__ = {
      captureState() {
        return explorer?.captureReplayState ? explorer.captureReplayState() : null;
      },
      applyFrame(st, width = 0, height = 0) {
        return explorer?.applyReplayState ? explorer.applyReplayState(st, width, height) : false;
      },
    };

    const resParam = params.get('res');
    if (resParam && typeof explorer.setResolutionPreset === 'function') {
      explorer.setResolutionPreset(resParam, false);
    }
    const sensParam = parseFiniteParam(params.get('sens'));
    if (sensParam !== null) applySensitivity(sensParam, false);
    if (params.get('sm11s') === '1' && !explorer.devLiteMode) applySm11s(true, false);
    if (params.get('jet') === '1') applyJetFlight(true, true);
    if (params.get('storm') === '1' && !explorer.devLiteMode) applyStorm(true, true);

    const floorParam = parseFiniteParam(params.get('floor'));
    const ef = parseFiniteParam(params.get('elvFloor'));
    const nef = parseFiniteParam(params.get('nullElvFloor'));
    const lmParam = params.get('landmark');
    const needDeep = (floorParam !== null && floorParam <= 0 && floorParam > -40) || (ef !== null && ef <= 0);
    const needNull = params.get('b40') === '1'
      || params.get('nullErea') === '1'
      || params.get('hyperNull') === '1'
      || (params.get('hyperPod') === '1' && params.get('hyperPodStation') === 'null')
      || params.get('boardK11') === '1'
      || params.get('flyK11') === '1'
      || params.get('siloOpen') === '1'
      || Boolean(params.get('k11Pose'))
      || nef !== null
      || lmParam === 'null_erea';
    const needVillage = lmParam === 'village';
    const preloads = [];
    if (needDeep) preloads.push(explorer.ensureZoneLoaded('deepBasement'));
    if (needNull) preloads.push(explorer.ensureZoneLoaded('nullErea'));
    if (needVillage) preloads.push(explorer.ensureZoneLoaded('village'));
    if (preloads.length > 0) {
      await Promise.all(preloads);
    }

    if (ef !== null) {
      explorer.snapElevator(ef, params.get('elvDoors') !== 'closed');
    }
    const xef = parseFiniteParam(params.get('extElvFloor'));
    if (xef !== null) {
      explorer.snapExtElevator(xef, params.get('extElvDoors') !== 'closed');
    }
    if (nef !== null) {
      explorer.snapNullElevator(nef, params.get('nullElvDoors') !== 'closed');
    }
    if (params.get('siloOpen') === '1') {
      explorer.snapNullSilo(true);
    }
    if (params.get('k11Pose')) {
      const rawParts = params.get('k11Pose').split(',');
      const kx = parseFiniteParam(rawParts[0]);
      const ky = parseFiniteParam(rawParts[1]);
      const kz = parseFiniteParam(rawParts[2]);
      const kyaw = parseFiniteParam(rawParts[3]);
      if (kx !== null && kz !== null) {
        explorer.setK11Pose(kx, ky, kz, kyaw !== null ? kyaw : 0);
      }
    }
    if (params.get('camperPose')) {
      const parts = params.get('camperPose').split(',');
      const cx = parseFiniteParam(parts[0]);
      const cz = parseFiniteParam(parts[1]);
      const cyaw = parseFiniteParam(parts[2]);
      const force = parts[3] === '1';
      if (cx !== null && cz !== null) {
        explorer.setCamperPose(cx, cz, cyaw !== null ? cyaw : 0, force);
      }
    }
    if (params.get('keiPose')) {
      const parts = params.get('keiPose').split(',');
      const kx = parseFiniteParam(parts[0]);
      const kz = parseFiniteParam(parts[1]);
      const kyaw = parseFiniteParam(parts[2]);
      const force = parts[3] === '1';
      if (kx !== null && kz !== null) {
        explorer.setKeiPose(kx, kz, kyaw !== null ? kyaw : 0, force);
      }
    }
    if (params.get('armorPose')) {
      const parts = params.get('armorPose').split(',');
      const ax = parseFiniteParam(parts[0]);
      const az = parseFiniteParam(parts[1]);
      const ayaw = parseFiniteParam(parts[2]);
      const force = parts[3] === '1';
      if (ax !== null && az !== null) {
        explorer.setArmorPose(ax, az, ayaw !== null ? ayaw : 0, force);
      }
    }
    if (params.get('hitch') === '1') explorer.toggleArmorHitch(true);
    if (params.get('shutters') === '1') explorer.toggleArmorShutters(true);
    const yawParam = parseFiniteParam(params.get('yaw'));
    const pitchParam = parseFiniteParam(params.get('pitch'));
    if (params.get('hyperHome') === '1') {
      explorer.snapHyperElevator('home', 1, true);
      explorer.setPose(
        HYPER_HOME_STATION.cx + 5.8,
        HYPER_HOME_STATION.cz + 2.0,
        yawParam !== null ? yawParam : 1.24,
        pitchParam !== null ? pitchParam : 0.02,
        1,
      );
    } else if (params.get('hyperB60') === '1') {
      explorer.snapHyperElevator('home', -60, true);
      explorer.snapHyperPod('home', true);
      explorer.setPose(
        HYPER_HOME_STATION.platform.minX + 1.15,
        HYPER_HOME_STATION.cz,
        yawParam !== null ? yawParam : -Math.PI * 0.5,
        pitchParam !== null ? pitchParam : -0.02,
        -60,
      );
    } else if (params.get('hyperPod') === '1') {
      const startAtNull = params.get('hyperPodStation') === 'null';
      explorer.snapHyperElevator(startAtNull ? 'null' : 'home', -60, true);
      explorer.snapHyperPod(startAtNull ? 'null' : 'home', true);
      const px = startAtNull ? HYPER_POD_LINE.endX : HYPER_POD_LINE.startX;
      const pz = (startAtNull ? HYPER_POD_LINE.endZ : HYPER_POD_LINE.startZ) + (startAtNull ? -0.55 : 0.55);
      explorer.setPose(
        px,
        pz,
        yawParam !== null ? yawParam : (startAtNull ? 0 : Math.PI),
        pitchParam !== null ? pitchParam : -0.05,
        -60,
      );
      if (params.get('hyperPodGo') === '1') {
        explorer.launchHyperPod(!startAtNull);
      }
    } else if (params.get('hyperNull') === '1') {
      explorer.snapHyperElevator('null', 1, true);
      explorer.setPose(
        HYPER_NULL_STATION.cx - 4.8,
        HYPER_NULL_STATION.cz + 6.8,
        yawParam !== null ? yawParam : -1.12,
        pitchParam !== null ? pitchParam : 0.02,
        1,
      );
    } else if (params.get('b40') === '1') {
      explorer.snapNullElevator(-40, true);
      explorer.setPose(
        -16.5,
        29910.0,
        yawParam !== null ? yawParam : -Math.PI * 0.5,
        pitchParam !== null ? pitchParam : 0.08,
        -40,
      );
    } else if (params.get('nullErea') === '1') {
      explorer.teleportToLandmark('null_erea');
      if (yawParam !== null || pitchParam !== null) {
        const yw = yawParam !== null ? yawParam : explorer.yaw;
        const pt = pitchParam !== null ? pitchParam : explorer.pitch;
        const keepFloor = Number.isFinite(explorer.currentFloor) ? explorer.currentFloor : 1;
        explorer.setPose(explorer.playerPos.x, explorer.playerPos.z, yw, pt, keepFloor);
      }
    } else if (params.get('boardK11') === '1') {
      const k11 = explorer.house?.airshipK11;
      if (k11) {
        const kFloor = (k11.dockedInSilo && explorer.house?.nullErea?.silo && explorer.house.nullErea.silo.liftProgress < 0.5) ? -40 : 1;
        const wPos = explorer.k11LocalToWorld(2.40, 5.20);
        const yaw = yawParam !== null ? yawParam : (k11.pose?.yaw ?? 0);
        const pitch = pitchParam !== null ? pitchParam : -0.02;
        explorer.setPose(wPos.x, wPos.z, yaw, pitch, kFloor);
      }
    } else if (lmParam) {
      explorer.teleportToLandmark(lmParam);
      if (yawParam !== null || pitchParam !== null) {
        const yw = yawParam !== null ? yawParam : explorer.yaw;
        const pt = pitchParam !== null ? pitchParam : explorer.pitch;
        const keepFloor = Number.isFinite(explorer.currentFloor) ? explorer.currentFloor : 1;
        explorer.setPose(explorer.playerPos.x, explorer.playerPos.z, yw, pt, keepFloor);
      }
    } else if (params.get('armorLocal')) {
      const parts = params.get('armorLocal').split(',');
      const lx = parseFiniteParam(parts[0]);
      const lz = parseFiniteParam(parts[1]);
      const yaw = yawParam !== null ? yawParam : 0;
      const pitch = pitchParam !== null ? pitchParam : -0.04;
      if (lx !== null && lz !== null) {
        const wPos = explorer.armorLocalToWorld(lx, lz);
        explorer.setPose(wPos.x, wPos.z, yaw, pitch, floorParam !== null ? floorParam : 1);
      }
    } else if (params.get('keiLocal')) {
      const parts = params.get('keiLocal').split(',');
      const lx = parseFiniteParam(parts[0]);
      const lz = parseFiniteParam(parts[1]);
      const yaw = yawParam !== null ? yawParam : 0;
      const pitch = pitchParam !== null ? pitchParam : -0.05;
      if (lx !== null && lz !== null) {
        const wPos = explorer.keiLocalToWorld(lx, lz);
        explorer.setPose(wPos.x, wPos.z, yaw, pitch, floorParam !== null ? floorParam : 1);
      }
    } else if (params.get('camperLocal')) {
      const parts = params.get('camperLocal').split(',');
      const lx = parseFiniteParam(parts[0]);
      const lz = parseFiniteParam(parts[1]);
      const yaw = yawParam !== null ? yawParam : 0;
      const pitch = pitchParam !== null ? pitchParam : -0.04;
      if (lx !== null && lz !== null) {
        const wPos = explorer.camperLocalToWorld(lx, lz);
        explorer.setPose(wPos.x, wPos.z, yaw, pitch, floorParam !== null ? floorParam : 1);
      }
    } else if (params.get('pos')) {
      const parts = params.get('pos').split(',');
      const x = parseFiniteParam(parts[0]);
      const z = parseFiniteParam(parts[1]);
      const yaw = yawParam !== null ? yawParam : Math.PI - 0.24;
      const pitch = pitchParam !== null ? pitchParam : -0.04;
      if (x !== null && z !== null) explorer.setPose(x, z, yaw, pitch, floorParam);
    } else if (floorParam !== null) {
      explorer.setPose(1.62, 6.25, Math.PI - 0.24, -0.04, floorParam);
    }
    const my = parseFiniteParam(params.get('elvMidY'));
    if (my !== null) {
      explorer.snapElevatorMidShaft(my, 1);
    }
    if (params.get('doors') === 'open') explorer.openDoors();
    if (params.get('nfPose')) {
      const parts = params.get('nfPose').split(',');
      const nx = parseFiniteParam(parts[0]);
      const ny = parseFiniteParam(parts[1]);
      const nz = parseFiniteParam(parts[2]);
      const nyaw = parseFiniteParam(parts[3]);
      if (nx !== null && nz !== null) {
        explorer.setNullForcePose(nx, ny, nz, nyaw !== null ? nyaw : 0);
      }
    }
    if (params.get('drive') === '1') explorer.toggleCamperDrive(true);
    if (params.get('driveKei') === '1') explorer.toggleKeiDrive(true);
    if (params.get('driveArmor') === '1') explorer.toggleArmorDrive(true);
    if (params.get('flyK11') === '1') explorer.toggleK11Pilot(true);
    if (params.get('boardNullForce') === '1') {
      explorer.toggleNullForce(true, { autoAscent: params.get('nfAutoAscent') === '1' });
      if (params.get('nfCam')) explorer.cycleDriveCameraMode(params.get('nfCam'));
      if (params.get('nfDest')) explorer.selectNullForceDestination(params.get('nfDest'));
    }
    if (params.get('flash') === '1') explorer.toggleFlashlight(true);
    const npcParam = params.get('npc');
    if (npcParam !== null) {
      const nIdx = parseFiniteParam(npcParam);
      // ?npc=1 -> NPC #0 (健太), ?npc=2 -> NPC #1 (美咲), ?npc=3 -> NPC #2 (蓮), ?npc=0 -> NPC #0
      const targetIdx = nIdx !== null && nIdx >= 1 ? Math.round(nIdx) - 1 : 0;
      explorer.teleportNearNpc(targetIdx);
    }
    if (params.get('nullFire') === 'off' || params.get('nullFire') === '0') {
      explorer.setNullFireEnabled(false);
    } else if (params.get('nullFire') === '1') {
      const nfAlt = parseFiniteParam(params.get('nullFireAlt'));
      const nfHoriz = parseFiniteParam(params.get('nullFireHoriz'));
      const opts = {};
      if (nfAlt !== null) opts.altitudeOffsetM = nfAlt;
      if (nfHoriz !== null) opts.horizOffsetM = nfHoriz;
      explorer.spawnNullFire(opts);
    }
  }
  syncAllSettingsUi();

  if (params.get('perf') === '1') togglePerf(true);
  if (params.get('settings') === '1') toggleSettings(true);
  if (params.get('mapMode') === '3d') setMapMode('3d');
  if (params.get('map') === '1') {
    toggleMap(true);
    const mz = parseFiniteParam(params.get('mapZoom'));
    if (mz !== null && mapMode === '2d') {
      const mcParts = params.get('mapCenter') ? params.get('mapCenter').split(',') : null;
      const mcx = mcParts ? parseFiniteParam(mcParts[0]) : null;
      const mcz = mcParts ? parseFiniteParam(mcParts[1]) : null;
      ensureMap2D().then((m2d) => {
        if (m2d) m2d.setView(mz, mcx, mcz);
      });
    }
  }

  if (explorer && explorer.devLiteMode) {
    showStatusToast('開発者用 超超軽量モード 起動完了（7+g+h / 137gh で切替）', 'ok');
  }

  window.__FPS_APP__ = {
    explorer,
    toggleSettings,
    toggleMap,
    toggleCommHub,
    toggleNfDestPanel,
    setMapMode,
    applySensitivity,
    applySm11s,
    applyJetFlight,
    applyStorm,
    applyDevLite,
    showStatusToast,
    getNpcTelemetry: () => explorer?.getNpcTelemetry?.() ?? null,
    teleportNearNpc: (idx = 0) => explorer?.teleportNearNpc?.(idx) ?? false,
    getMap2D: () => terrenoMap2d,
    ensureMap2D,
    getMap3D: () => explorer?.getOrCreateMap3D?.() || null,
    setMapZoom: async (z, wx = null, wz = null) => (await ensureMap2D())?.setView(z, wx, wz),
    launchHyperPod: (toNull = null) => explorer?.launchHyperPod?.(toNull),
    skipHyperPodApproach: () => explorer?.skipHyperPodApproach?.(),
    nullFire: {
      spawn: (opts = {}) => explorer?.spawnNullFire?.(opts) ?? false,
      dismiss: (reschedule = true) => explorer?.dismissNullFire?.(reschedule),
      setEnabled: (on) => explorer?.setNullFireEnabled?.(on) ?? false,
      getState: () => explorer?.getNullFireState?.() ?? null,
      respawn: () => explorer?.respawnPlayer?.() ?? false,
    },
    setResolutionPreset: (p) => explorer?.setResolutionPreset?.(p) ?? 'SD',
    partner: {
      getSummary: () => explorer?.getPartnerApexSummary?.() ?? null,
      setMode: (m) => explorer?.setPartnerCommandMode?.(m) ?? null,
    },
    remoteAi: {
      getStatus: () => explorer?.getRemoteAiBridgeStatus?.() ?? null,
    },
  };
}

// ---- AAA World-Aware NPC & Camper Cabin Companion Card + Community Hub Controller ----
const btnCommHub = document.getElementById('btn-comm-hub');
const commHubPanel = document.getElementById('comm-hub-panel');
const btnCloseCommHub = document.getElementById('btn-close-comm-hub');
const commHubSubEl = document.getElementById('comm-hub-sub');
const commCivStatsEl = document.getElementById('comm-civ-stats');
const commListEl = document.getElementById('comm-list');
const commCirclesEl = document.getElementById('comm-circles');
const commFeedEl = document.getElementById('comm-feed');
const btnFoundRoadtrip = document.getElementById('btn-found-roadtrip');
const btnFoundExpedition = document.getElementById('btn-found-expedition');
const btnFoundHunt = document.getElementById('btn-found-hunt');
const btnCommInvite = document.getElementById('btn-comm-invite');
const btnCommTreat = document.getElementById('btn-comm-treat');

const npcCardEl = document.getElementById('npc-social-card');
const npcCardNameEl = document.getElementById('npc-card-name');
const npcCardRoleEl = document.getElementById('npc-card-role');
const npcCardCircleEl = document.getElementById('npc-card-circle');
const npcCardAffEl = document.getElementById('npc-card-aff');
const npcCardCrepEl = document.getElementById('npc-card-crep');
const npcCardStateEl = document.getElementById('npc-card-state');
const npcCardQuoteEl = document.getElementById('npc-card-quote');
const npcCardMemoryEl = document.getElementById('npc-card-memory');
const npcBarThirst = document.getElementById('npc-bar-thirst');
const npcBarHunger = document.getElementById('npc-bar-hunger');
const npcBarSleep = document.getElementById('npc-bar-sleep');
const npcBarFatigue = document.getElementById('npc-bar-fatigue');
const npcBarStress = document.getElementById('npc-bar-stress');
const btnNpcGift = document.getElementById('btn-npc-gift');
const btnNpcComp = document.getElementById('btn-npc-comp');
const btnNpcInvite = document.getElementById('btn-npc-invite');
const btnNpcDrive = document.getElementById('btn-npc-drive');
const btnNpcEject = document.getElementById('btn-npc-eject');

let commHubVisible = false;

function paintNeedBar(el, pct) {
  if (!el) return;
  const v = Math.max(0, Math.min(100, Number(pct) || 0));
  el.style.width = `${v}%`;
  el.style.backgroundColor = v >= 78 ? '#f87171' : (v >= 52 ? '#fbbf24' : '#34d399');
}

function renderCommHub() {
  if (!commHubVisible || !explorer || typeof explorer.getCommunityHubState !== 'function') return;
  const data = explorer.getCommunityHubState();
  if (!data) return;
  const st = data.stats || {};
  const wl = data.wildlife || null;
  const pt = data.partner || null;
  const ra = data.remoteAi || null;
  if (commHubSubEl) {
    const chTxt = data.chauffeur ? ` ｜ 🤖NPC運転中: ${data.chauffeur.quirkJp} → ${data.chauffeur.destNameJp}` : '';
    const wlTxt = wl ? ` ｜ 🐾野生動物 ${wl.aliveAnimals}/${wl.totalAnimals}体` : '';
    const ptTxt = pt ? ` ｜ ✨相棒${pt.nameJp}: ${pt.stateJp}` : '';
    commHubSubEl.textContent = `全${st.totalNpcsWithHeroes || 300}体（冒険家${st.professions?.adventurer || 238}・農家${st.professions?.farmer || 30}・見守り${st.professions?.guardian || 29}）｜ 市場/店/宿${st.venuesCount || 66}拠点${wlTxt}${ptTxt}${chTxt}`;
  }
  if (commCivStatsEl) {
    commCivStatsEl.textContent = '';
    const chips = [
      `🏨 宿屋宿泊 ${st.stayingInns || 0}体`,
      `🚗 小型乗物 ${st.activeMiniVeh || 0}台`,
      `✈️ 武装飛行船 ${st.armedAirships || 24}隻`,
      `🚐 車内同乗 ${st.cabinGuests || 0}人`,
      `💱 交易 ${st.totalTrades || 0}件`,
      `🗣️ 噂拡散 ${st.totalRumorsShared || 0}件`,
      `👁️ 行動記憶 ${st.totalMemoriesRecorded || 0}件`,
    ];
    if (pt) {
      const tierTxt = pt.meta?.loaded ? `${pt.meta.tier}(${((pt.meta.totalParams || 0) / 1e6).toFixed(0)}M)` : '内蔵MoE';
      chips.push(`✨ 相棒アイラ(${tierTxt}): ${pt.commandJp}・信頼${pt.trust}%`);
    }
    if (ra && ra.connected) {
      const lbl = ra.transportKind === 'ws'
        ? `☁️ CPU#1 相棒GOD (${ra.remoteNodeInfo?.partnerLabel || '24B'}${ra.remoteNodeInfo?.llmActive ? '+' + (ra.remoteNodeInfo.llmName || 'LLM') : ''}・RTT ${ra.rttMs}ms)`
        : `📱 g52j OMEGA相棒ノード稼働中 (RTT ${ra.rttMs}ms)`;
      chips.push(lbl);
    }
    const rl = data.renoLegion || null;
    if (rl && rl.connected) {
      chips.push(`⚡ OPPO Reno5 A 追加+${rl.activeCitizens || 300}体 (${rl.nodeInfo?.modelLabel || 'エリート300'}・RTT ${rl.rttMs}ms)`);
    }
    const cm = data.colabOvermind || null;
    if (cm && cm.connected) {
      chips.push(`☁️ CPU#2 人間文明 ${cm.activeCitizens || 1200}人 (${cm.nodeInfo?.modelTier || 'OVERMIND-24B'}・${cm.nodeInfo?.ramGb || 51}GB)`);
    }
    const cw = data.colabWildlife || null;
    if (cw && cw.connected) {
      chips.push(`☁️ CPU#3 野生動物 ${cw.activeAnimals || 5000}体 (${cw.nodeInfo?.modelTier || 'ECO-24B'}・${cw.nodeInfo?.ramGb || 51}GB)`);
    }
    const cv = data.colabVehicles || null;
    if (cv && cv.connected) {
      chips.push(`☁️ CPU#4 ${cv.activeVehicles || 0}乗物+${cv.activeAirships || 0}武装飛行船 (${cv.nodeInfo?.modelTier || 'AERO-24B'}・${cv.nodeInfo?.ramGb || 51}GB)`);
    }
    if (data.pocoZeroAiMode) {
      chips.push('⚡ POCO F7 ローカルAI負荷: 0.00ms (完全ゼロAIモード)');
    }
    if (st.omni74) {
      const o74 = st.omni74;
      chips.push(
        `🧠 OMNI-74 稼働 ${o74.activeItemsCount}/74種`,
        `🔥 焚き火 ${o74.campfiresActive}`,
        `⛺ テント/露店 ${o74.stallsAndTents}`,
        `🚧 バリケード ${o74.barricadesActive}`,
        `🚗 運転学習: ${o74.playerDriveStyleJp || '標準ドライブ'}`,
      );
    }
    if (wl) {
      chips.push(
        `🐾 野生動物 ${wl.aliveAnimals}/${wl.totalAnimals}体`,
        `🦌 群れ ${wl.herdCount}（大移動${wl.migratingHerds}）`,
        `🥩 捕食 ${wl.totalPredations} ・ 🌱復活 ${wl.totalRespawns || 0}`,
        `🐾 迷子 ${wl.lostCount}体（再会${wl.totalReunions}）`,
        `💧 飲水 ${wl.totalDrinks} ・ 🌿採食 ${wl.totalForages}`,
      );
    }
    for (let i = 0; i < chips.length; i++) {
      const sp = document.createElement('span');
      sp.className = 'comm-stat-chip';
      sp.textContent = chips[i];
      commCivStatsEl.appendChild(sp);
    }
  }
  if (commListEl) {
    commListEl.textContent = '';
    if (!data.communities || data.communities.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'comm-feed-item';
      empty.textContent = '現在稼働中のコミュニティはありません。上のボタンから自分で結成できます！';
      commListEl.appendChild(empty);
    } else {
      for (let i = 0; i < data.communities.length; i++) {
        const cm = data.communities[i];
        const card = document.createElement('div');
        card.className = `comm-card${cm.playerJoined ? ' is-joined' : ''}`;
        const top = document.createElement('div');
        top.className = 'comm-card-top';
        const title = document.createElement('span');
        title.textContent = `${cm.playerJoined ? '★ ' : ''}🚩 ${cm.nameJp}`;
        const cnt = document.createElement('span');
        cnt.textContent = `${cm.memberCount}体 ・ ${cm.phase === 'GATHERING' ? '集結中' : '行動中'}`;
        top.append(title, cnt);

        const meta = document.createElement('div');
        meta.className = 'comm-card-meta';
        meta.textContent = `隊長: ${cm.leaderNameJp} ｜ 界隈: ${cm.circleJp} ｜ 隊評価: ${cm.playerRep >= 0 ? '+' : ''}${cm.playerRep}`;

        const btns = document.createElement('div');
        btns.className = 'comm-card-btns';
        const btnJoin = document.createElement('button');
        btnJoin.type = 'button';
        btnJoin.className = `comm-btn ${cm.playerJoined ? 'comm-btn-danger' : 'comm-btn-ok'}`;
        btnJoin.textContent = cm.playerJoined ? '脱退する' : '参加する';
        btnJoin.addEventListener('click', () => { explorer.joinNpcCommunity(cm.id); renderCommHub(); });

        const btnNav = document.createElement('button');
        btnNav.type = 'button';
        btnNav.className = 'comm-btn';
        btnNav.textContent = '🎯 目標へナビ';
        btnNav.addEventListener('click', () => { explorer.navigateToCommunityGoal(cm.id); });

        btns.append(btnJoin, btnNav);
        card.append(top, meta, btns);
        commListEl.appendChild(card);
      }
    }
  }
  if (commCirclesEl && Array.isArray(data.circles)) {
    commCirclesEl.textContent = '';
    for (let i = 0; i < data.circles.length; i++) {
      const ci = data.circles[i];
      const row = document.createElement('div');
      row.className = 'circle-row';
      const lbl = document.createElement('span');
      lbl.textContent = ci.nameJp;
      const track = document.createElement('div');
      track.className = 'circle-track';
      const fill = document.createElement('div');
      fill.className = 'circle-fill';
      const pct = Math.max(4, Math.min(100, Math.round((ci.rep + 100) * 0.5)));
      fill.style.width = `${pct}%`;
      fill.style.backgroundColor = ci.rep >= 25 ? '#34d399' : (ci.rep < -10 ? '#f87171' : '#60a5fa');
      track.appendChild(fill);
      const val = document.createElement('strong');
      val.textContent = `${ci.rep >= 0 ? '+' : ''}${ci.rep}`;
      row.append(lbl, track, val);
      commCirclesEl.appendChild(row);
    }
  }
  if (commFeedEl && Array.isArray(data.recentEvents)) {
    commFeedEl.textContent = '';
    const merged = [
      ...(Array.isArray(wl?.recentEcoEvents) ? wl.recentEcoEvents.slice(0, 4) : []),
      ...data.recentEvents,
    ].slice(0, 12);
    const evs = merged.length > 0 ? merged : ['世界は平和に動いています…（人間300体＋野生動物4,500体が自律行動中）'];
    for (let i = 0; i < evs.length; i++) {
      const item = document.createElement('div');
      item.className = 'comm-feed-item';
      item.textContent = evs[i];
      commFeedEl.appendChild(item);
    }
  }
}

function toggleCommHub(forceState = null) {
  const next = forceState === null ? !commHubVisible : Boolean(forceState);
  commHubVisible = next;
  if (commHubPanel) {
    commHubPanel.classList.toggle('hidden', !commHubVisible);
    commHubPanel.setAttribute('aria-hidden', commHubVisible ? 'false' : 'true');
  }
  if (btnCommHub) btnCommHub.setAttribute('aria-expanded', commHubVisible ? 'true' : 'false');
  if (commHubVisible) {
    if (document.pointerLockElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (_) {}
    }
    renderCommHub();
  }
}

function syncNpcSocialHud() {
  if (!explorer || typeof explorer.getNearbyNpcInfo !== 'function') return;
  if (commHubVisible) renderCommHub();
  if (!npcCardEl) return;
  const info = (!mapVisible && !isPlayerDead) ? explorer.getNearbyNpcInfo() : null;
  if (!info) {
    npcCardEl.classList.add('hidden');
    return;
  }
  npcCardEl.classList.remove('hidden');
  if (npcCardNameEl) npcCardNameEl.textContent = info.nameJp;
  if (npcCardRoleEl) npcCardRoleEl.textContent = info.roleJp;
  if (npcCardCircleEl) npcCardCircleEl.textContent = info.circleJp;
  if (npcCardAffEl) npcCardAffEl.textContent = `♥ ${info.affinity >= 0 ? '+' : ''}${info.affinity}`;
  if (npcCardCrepEl) npcCardCrepEl.textContent = `界隈 ${info.circleRep >= 0 ? '+' : ''}${info.circleRep}`;
  if (npcCardStateEl) {
    const cabinTag = info.cabinCount > 0 ? ` ｜ 同乗${info.cabinCount}人` : '';
    const skillTag = info.skillsJp ? ` ｜ ${info.skillsJp}` : '';
    npcCardStateEl.textContent = `${info.stateJp} ・ 運転癖: ${info.quirkJp}${cabinTag}${skillTag}`;
  }
  paintNeedBar(npcBarThirst, info.thirst);
  paintNeedBar(npcBarHunger, info.hunger);
  paintNeedBar(npcBarSleep, info.sleepiness);
  paintNeedBar(npcBarFatigue, info.fatigue);
  paintNeedBar(npcBarStress, info.stress);
  if (npcCardQuoteEl) {
    const quote = info.lastReactionJp || info.speechJp || '';
    if (quote) {
      npcCardQuoteEl.textContent = quote;
      npcCardQuoteEl.classList.remove('hidden');
    } else {
      npcCardQuoteEl.classList.add('hidden');
    }
  }
  if (npcCardMemoryEl) npcCardMemoryEl.textContent = `👁️ ${info.latestMemoryJp}`;
  if (btnNpcComp) btnNpcComp.textContent = info.companionWithPlayer ? '👋 解散 [J]' : '🧭 同行 [J]';
  if (btnNpcDrive) btnNpcDrive.textContent = info.hasChauffeur ? '🛞 運転戻す [N]' : '🛞 NPC運転 [N]';
  if (btnNpcEject) btnNpcEject.classList.toggle('hidden', !(info.cabinCount > 0));
}

if (btnCommHub) btnCommHub.addEventListener('click', () => { playUi('ui_toggle'); toggleCommHub(); });
if (btnCloseCommHub) btnCloseCommHub.addEventListener('click', () => { playUi('ui_toggle'); toggleCommHub(false); });
if (btnFoundRoadtrip) btnFoundRoadtrip.addEventListener('click', () => { playUi('ui_toggle'); explorer?.foundNpcCommunity('ROAD_TRIP_CLUB'); renderCommHub(); });
if (btnFoundExpedition) btnFoundExpedition.addEventListener('click', () => { playUi('ui_toggle'); explorer?.foundNpcCommunity('EXPEDITION'); renderCommHub(); });
if (btnFoundHunt) btnFoundHunt.addEventListener('click', () => { playUi('ui_toggle'); explorer?.foundNpcCommunity('HUNT_NULL_FIRE'); renderCommHub(); });
if (btnCommInvite) btnCommInvite.addEventListener('click', () => { playUi('ui_toggle'); explorer?.inviteNpcsToVehicle(true); renderCommHub(); });
if (btnCommTreat) btnCommTreat.addEventListener('click', () => { playUi('ui_toggle'); explorer?.treatNpcCommunitySquad(); renderCommHub(); });

if (btnNpcGift) btnNpcGift.addEventListener('click', () => { playUi('ui_toggle'); explorer?.giveGiftToNearbyNpc(); syncNpcSocialHud(); });
if (btnNpcComp) btnNpcComp.addEventListener('click', () => { playUi('ui_toggle'); explorer?.toggleNpcCompanion(); syncNpcSocialHud(); });
if (btnNpcInvite) btnNpcInvite.addEventListener('click', () => { playUi('ui_toggle'); explorer?.inviteNpcsToVehicle(false); syncNpcSocialHud(); });
if (btnNpcDrive) btnNpcDrive.addEventListener('click', () => { playUi('ui_toggle'); explorer?.toggleNpcChauffeurDrive(); syncNpcSocialHud(); });
if (btnNpcEject) btnNpcEject.addEventListener('click', () => { playUi('ui_toggle'); explorer?.ejectNpcPassengers(); syncNpcSocialHud(); });

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && commHubVisible) {
    e.preventDefault();
    toggleCommHub(false);
  }
});

bootExplorer();
