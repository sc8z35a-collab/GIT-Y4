#!/usr/bin/env bash
# ==============================================================================
# GIT-Y4 Unstoppable VM Bootstrap Script (Runs automatically at VM boot!)
# Supports: Cloud TPU v6e (1/4/8 chips) & NVIDIA G4 (RTX PRO 6000 Blackwell)
# Installs: Hardware drivers + JAX (TPU or CUDA12) + systemd auto-restarting
#           unstoppable daemon + 5-min watchdog timer!
# ==============================================================================
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

LOG_FILE="/var/log/gity4-bootstrap.log"
exec > >(tee -a "$LOG_FILE") 2>&1
BOOT_EPOCH="$(date +%s)"
echo "[$(date -u '+%Y-%m-%d %H:%M:%S UTC')] === GIT-Y4 UNSTOPPABLE BOOTSTRAP START (boot_epoch=${BOOT_EPOCH}) ==="

# Read parameters from GCP instance metadata (with safe defaults!)
meta() {
  local key="$1"
  local def="${2:-}"
  local val
  val=$(curl -sf -H "Metadata-Flavor: Google" \
    "http://metadata.google.internal/computeMetadata/v1/instance/attributes/${key}" 2>/dev/null || true)
  if [ -n "$val" ]; then echo "$val"; else echo "$def"; fi
}

GCS_WEIGHTS_URI="$(meta gity4-gcs-uri '')"
TRAIN_TARGETS="$(meta gity4-targets 'ALL_5')"
HOURS_PER_NODE="$(meta gity4-hours-per-node '0')"
SCHEDULE_MODE="$(meta gity4-schedule 'ROUND_ROBIN')"
MODEL_SCALE="$(meta gity4-scale 'MEGA_1024_E32')"
BATCH_WORLDS="$(meta gity4-batch-worlds '512')"
ROLLOUT_STEPS="$(meta gity4-rollout-steps '32')"
SLICE_SEC="$(meta gity4-slice-sec '900')"
MAX_TOTAL_WALL_SEC="$(meta gity4-max-total-wall-sec '0')"
HW_KIND="$(meta gity4-hw-kind 'auto')"
REPO_URL="https://github.com/sc8z35a-collab/GIT-Y4.git"
APP_DIR="/opt/gity4"
VENV_DIR="/opt/gity4-venv"
WEIGHTS_DIR="/var/lib/gity4_weights"

mkdir -p "$APP_DIR" "$WEIGHTS_DIR"

# 1. Base OS packages
apt-get update -qq
apt-get install -y -qq git curl python3 python3-venv python3-pip pciutils jq >/dev/null

# 2. Detect Hardware (TPU vs NVIDIA GPU vs CPU)
if [ "$HW_KIND" = "auto" ]; then
  if [ -e /dev/accel0 ] || [ -e /dev/vfio/0 ] && lsmod 2>/dev/null | grep -qiE 'tpu|vfio'; then
    HW_KIND="tpu"
  elif lspci 2>/dev/null | grep -qi nvidia; then
    HW_KIND="gpu"
  else
    HW_KIND="cpu"
  fi
fi
echo "⚡ Detected Hardware Mode: $HW_KIND"

# 3. Install NVIDIA Open Kernel Driver on G4 Blackwell GPU if nvidia-smi is missing
if [ "$HW_KIND" = "gpu" ] && ! command -v nvidia-smi >/dev/null 2>&1; then
  echo "📦 Installing NVIDIA Open Kernel Driver for G4 RTX PRO 6000 Blackwell..."
  apt-get install -y -qq linux-headers-"$(uname -r)" software-properties-common >/dev/null || true
  if ! dpkg -l | grep -q cuda-keyring; then
    curl -fsSL https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2404/x86_64/cuda-keyring_1.1-1_all.deb -o /tmp/cuda-keyring.deb \
      || curl -fsSL https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2204/x86_64/cuda-keyring_1.1-1_all.deb -o /tmp/cuda-keyring.deb || true
    [ -f /tmp/cuda-keyring.deb ] && dpkg -i /tmp/cuda-keyring.deb && apt-get update -qq
  fi
  apt-get install -y -qq nvidia-open || apt-get install -y -qq nvidia-driver-580-open || apt-get install -y -qq nvidia-driver-570-open || true
  modprobe nvidia || true
fi

# 4. Clone / Sync latest GIT-Y4 repo
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch origin && git -C "$APP_DIR" reset --hard origin/main
else
  rm -rf "$APP_DIR"
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi

# 5. Python venv + JAX (TPU or CUDA12)
if [ ! -d "$VENV_DIR" ]; then
  python3 -m venv "$VENV_DIR"
fi
"$VENV_DIR/bin/pip" install --upgrade -q pip wheel numpy
if [ "$HW_KIND" = "tpu" ]; then
  echo "📦 Installing JAX for Cloud TPU (v6e / TPU7x)..."
  "$VENV_DIR/bin/pip" install -q "jax[tpu]" -f https://storage.googleapis.com/jax-releases/libtpu_releases.html
elif [ "$HW_KIND" = "gpu" ]; then
  echo "📦 Installing JAX for NVIDIA CUDA12 (Blackwell RTX PRO 6000 / H100 / B200)..."
  "$VENV_DIR/bin/pip" install -q "jax[cuda12]"
fi

# Verify JAX devices
"$VENV_DIR/bin/python" -c "import jax; print('✅ JAX devices:', jax.devices())" || echo "⚠️ JAX check fell back"

# Anchor budget deadline strictly to VM boot time so bootstrap time + any systemd restarts NEVER overshoot GCP --max-run-duration!
BUDGET_DEADLINE_EPOCH=0
if [ "${MAX_TOTAL_WALL_SEC:-0}" -gt 0 ] 2>/dev/null; then
  BUDGET_DEADLINE_EPOCH=$(( BOOT_EPOCH + MAX_TOTAL_WALL_SEC ))
fi

# 6. Write Environment File for systemd
cat >/etc/default/gity4-trainer <<EOF
GCS_WEIGHTS_URI=${GCS_WEIGHTS_URI}
TRAIN_TARGETS=${TRAIN_TARGETS}
HOURS_PER_NODE=${HOURS_PER_NODE}
SCHEDULE_MODE=${SCHEDULE_MODE}
MODEL_SCALE=${MODEL_SCALE}
BATCH_WORLDS=${BATCH_WORLDS}
ROLLOUT_STEPS=${ROLLOUT_STEPS}
SLICE_SEC=${SLICE_SEC}
MAX_TOTAL_WALL_SEC=${MAX_TOTAL_WALL_SEC}
BUDGET_DEADLINE_EPOCH=${BUDGET_DEADLINE_EPOCH}
WEIGHTS_DIR=${WEIGHTS_DIR}
XLA_PYTHON_CLIENT_PREALLOCATE=true
XLA_PYTHON_CLIENT_MEM_FRACTION=0.88
PYTHONUNBUFFERED=1
EOF

# 7. Install UNSTOPPABLE systemd Daemon (ZERO idle timeout; restarts infinitely on ANY crash/error/OOM, stops cleanly ONLY on budget/goal exit 0!)
cat >/etc/systemd/system/gity4-god-trainer.service <<EOF
[Unit]
Description=GIT-Y4 GOD-CLUSTER Unstoppable Multi-Step RL + Self-Play Trainer
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
EnvironmentFile=/etc/default/gity4-trainer
WorkingDirectory=${APP_DIR}
ExecStart=${VENV_DIR}/bin/python ${APP_DIR}/gcp/gcp_god_trainer.py
Restart=on-failure
RestartSec=10
TimeoutStartSec=infinity
TimeoutStopSec=120
KillSignal=SIGTERM
OOMScoreAdjust=-500
StandardOutput=append:/var/log/gity4-trainer.log
StandardError=append:/var/log/gity4-trainer.log

[Install]
WantedBy=multi-user.target
EOF

# 8. Secondary Watchdog Timer (revives daemon if failed/killed, respects clean budget completion marker!)
cat >/etc/systemd/system/gity4-watchdog.service <<'EOF'
[Unit]
Description=GIT-Y4 Trainer Liveness Watchdog

[Service]
Type=oneshot
ExecStart=/bin/bash -c 'grep -qE "\"phase\": \"(COMPLETED|BUDGET_COMPLETED)\"" /var/lib/gity4_weights/live_status.json 2>/dev/null && exit 0; systemctl is-active --quiet gity4-god-trainer.service || systemctl start gity4-god-trainer.service'
EOF

cat >/etc/systemd/system/gity4-watchdog.timer <<'EOF'
[Unit]
Description=Ensure GIT-Y4 Trainer stays running every 5 minutes

[Timer]
OnBootSec=3min
OnUnitActiveSec=5min
Unit=gity4-watchdog.service

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now gity4-god-trainer.service
systemctl enable --now gity4-watchdog.timer

echo "[$(date -u '+%Y-%m-%d %H:%M:%S UTC')] 🏆 GIT-Y4 UNSTOPPABLE DAEMON STARTED!"
systemctl status --no-pager gity4-god-trainer.service || true
