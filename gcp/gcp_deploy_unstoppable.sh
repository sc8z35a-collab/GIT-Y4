#!/usr/bin/env bash
# ==============================================================================
# GIT-Y4 1-Command Google Cloud Shell Launcher ($300 Credit Maximizer!)
#
# USAGE (paste directly in Google Cloud Shell):
#   bash gcp/gcp_deploy_unstoppable.sh [MODE]
#
# MODES:
#   v6e-4   (DEFAULT — 4x Cloud TPU v6e = 3.67 PFLOPS BF16, $5.40/hr Flex-start -> 50h = $270!)
#   v6e-1   (1x Cloud TPU v6e = 918 TFLOPS BF16, $1.35/hr Flex-start -> 168h / 7days = $227!)
#   g4      (1x NVIDIA RTX PRO 6000 Blackwell 96GB, $2.25/hr Flex-start -> 120h = $270!)
#   g4-2x   (2x NVIDIA RTX PRO 6000 Blackwell 192GB, $4.50/hr Flex-start -> 60h = $270!)
#
# OPTIONAL ENV OVERRIDES:
#   HOURS_PER_NODE=10.0   (単体10時間=全5台50h; 0=∞無制限!)
#   MAX_RUN_DURATION=50h  (GCP側ハード強制停止時間; デフォルトは$270安全枠で自動設定!)
#   ZONE=us-east5-a       (TPU v6e Flex-start対応: asia-northeast1-b / us-east5-a / us-south1-ai1b)
#   MODEL_SCALE=MEGA_1024_E32
#   PROVISIONING=FLEX_START  (FLEX_START / SPOT / STANDARD)
# ==============================================================================
set -euo pipefail

MODE="${1:-v6e-4}"
PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "$PROJECT_ID" ] || [ "$PROJECT_ID" = "(unset)" ]; then
  echo "❌ GCP プロジェクトが未設定です。先に以下を実行してください:"
  echo "   gcloud config set project YOUR_PROJECT_ID"
  exit 1
fi

BUCKET_NAME="${BUCKET_NAME:-${PROJECT_ID}-gity4-weights}"
GCS_URI="gs://${BUCKET_NAME}/GIT_Y4_Trained_Weights"
HOURS_PER_NODE="${HOURS_PER_NODE:-10.0}"
SCHEDULE_MODE="${SCHEDULE_MODE:-ROUND_ROBIN}"
MODEL_SCALE="${MODEL_SCALE:-MEGA_1024_E32}"
TRAIN_TARGETS="${TRAIN_TARGETS:-ALL_5}"
BATCH_WORLDS="${BATCH_WORLDS:-512}"
ROLLOUT_STEPS="${ROLLOUT_STEPS:-32}"
SLICE_SEC="${SLICE_SEC:-1200}"
PROVISIONING="${PROVISIONING:-FLEX_START}"
BOOTSTRAP_URL="https://raw.githubusercontent.com/sc8z35a-collab/GIT-Y4/main/gcp/gcp_vm_bootstrap.sh"

echo "=============================================================================="
echo "🚀 GIT-Y4 UNSTOPPABLE GCP LAUNCHER (2026年12月最新・\$300クレジット最大化)"
echo "  Project        : ${PROJECT_ID}"
echo "  Mode           : ${MODE} (${PROVISIONING})"
echo "  GCS Save Dir   : ${GCS_URI}"
echo "  Hours/Node     : ${HOURS_PER_NODE}h (0=∞無制限) | Scale=${MODEL_SCALE}"
echo "=============================================================================="

# 1. Enable required GCP APIs
echo "⚙️ 必要APIを有効化中 (compute / tpu / storage)..."
gcloud services enable compute.googleapis.com tpu.googleapis.com storage.googleapis.com --project="$PROJECT_ID" --quiet

# 2. Ensure durable GCS checkpoint bucket exists
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "☁️ GCS チェックポイント用バケット作成中: gs://${BUCKET_NAME}"
  gcloud storage buckets create "gs://${BUCKET_NAME}" --project="$PROJECT_ID" --location=US --uniform-bucket-level-access --quiet
fi

# Generate compact startup wrapper (pulls latest gcp_vm_bootstrap.sh and runs it)
STARTUP_WRAPPER=$(mktemp)
cat >"$STARTUP_WRAPPER" <<EOF
#!/usr/bin/env bash
set -euo pipefail
curl -fsSL "${BOOTSTRAP_URL}" -o /tmp/gity4_bootstrap.sh
chmod +x /tmp/gity4_bootstrap.sh
exec /tmp/gity4_bootstrap.sh
EOF
trap 'rm -f "$STARTUP_WRAPPER"' EXIT

META_COMMON="gity4-gcs-uri=${GCS_URI},gity4-targets=${TRAIN_TARGETS},gity4-hours-per-node=${HOURS_PER_NODE},gity4-schedule=${SCHEDULE_MODE},gity4-scale=${MODEL_SCALE},gity4-batch-worlds=${BATCH_WORLDS},gity4-rollout-steps=${ROLLOUT_STEPS},gity4-slice-sec=${SLICE_SEC}"

case "$MODE" in
  v6e-1|v6e-4|v6e-8)
    ZONE="${ZONE:-asia-northeast1-b}"  # Official TPU v6e Flex-start zones: asia-northeast1-b, us-east5-a, us-south1-ai1b
    if [ "$MODE" = "v6e-1" ]; then
      DEF_DUR="168h"   # 7 days max Flex-start (~$226.80 @ $1.35/hr)
    elif [ "$MODE" = "v6e-4" ]; then
      DEF_DUR="50h"    # 50 hours x 4 chips = 200 chip-hrs (~$270.00 @ $5.40/hr)
    else
      DEF_DUR="25h"    # 25 hours x 8 chips = 200 chip-hrs (~$270.00 @ $10.80/hr)
    fi
    MAX_RUN_DURATION="${MAX_RUN_DURATION:-$DEF_DUR}"
    QR_ID="gity4-qr-${MODE}-$(date +%m%d%H%M)"
    NODE_ID="gity4-tpu-${MODE}"

    # Auto-detect latest v6e runtime version in chosen zone
    RUNTIME_VER="${RUNTIME_VER:-$(gcloud compute tpus versions list --zone="$ZONE" --project="$PROJECT_ID" --format='value(name)' 2>/dev/null | grep -E 'tpuv6e|v2-alpha-tpuv6e' | tail -n 1 || true)}"
    RUNTIME_VER="${RUNTIME_VER:-v2-alpha-tpuv6e}"

    echo "🔥 Cloud TPU ${MODE} (Zone=${ZONE}, Runtime=${RUNTIME_VER}, MaxRun=${MAX_RUN_DURATION}) をリクエスト中..."
    if [ "$PROVISIONING" = "FLEX_START" ]; then
      gcloud alpha compute tpus queued-resources create "$QR_ID" \
        --project="$PROJECT_ID" \
        --zone="$ZONE" \
        --node-id="$NODE_ID" \
        --accelerator-type="$MODE" \
        --runtime-version="$RUNTIME_VER" \
        --provisioning-model=flex-start \
        --max-run-duration="$MAX_RUN_DURATION" \
        --metadata="${META_COMMON},gity4-hw-kind=tpu" \
        --metadata-from-file="startup-script=${STARTUP_WRAPPER}"
    elif [ "$PROVISIONING" = "SPOT" ]; then
      gcloud compute tpus queued-resources create "$QR_ID" \
        --project="$PROJECT_ID" \
        --zone="$ZONE" \
        --node-id="$NODE_ID" \
        --accelerator-type="$MODE" \
        --runtime-version="$RUNTIME_VER" \
        --spot \
        --metadata="${META_COMMON},gity4-hw-kind=tpu" \
        --metadata-from-file="startup-script=${STARTUP_WRAPPER}"
    else
      gcloud compute tpus tpu-vm create "$NODE_ID" \
        --project="$PROJECT_ID" \
        --zone="$ZONE" \
        --accelerator-type="$MODE" \
        --version="$RUNTIME_VER" \
        --metadata="${META_COMMON},gity4-hw-kind=tpu" \
        --metadata-from-file="startup-script=${STARTUP_WRAPPER}"
    fi
    echo ""
    echo "✅ Cloud TPU ${MODE} リクエスト完了! (QR_ID=${QR_ID}, ZONE=${ZONE})"
    echo "   ・進捗監視 (SSH不要): bash gcp/gcp_monitor_and_stop.sh status ${GCS_URI}"
    echo "   ・キュー状態確認    : gcloud compute tpus queued-resources describe ${QR_ID} --zone=${ZONE}"
    echo "   ・安全停止＆完全削除: bash gcp/gcp_monitor_and_stop.sh stop-tpu ${QR_ID} ${ZONE}"
    ;;

  g4|g4-2x|g4-4x)
    ZONE="${ZONE:-us-central1-a}"
    if [ "$MODE" = "g4" ]; then
      MTYPE="g4-standard-48"; DEF_DUR="120h"   # 1x RTX PRO 6000 96GB (~$270 @ $2.25/hr Flex-start)
    elif [ "$MODE" = "g4-2x" ]; then
      MTYPE="g4-standard-96"; DEF_DUR="60h"    # 2x RTX PRO 6000 192GB (~$270 @ $4.50/hr Flex-start)
    else
      MTYPE="g4-standard-192"; DEF_DUR="30h"   # 4x RTX PRO 6000 384GB (~$270 @ $9.00/hr Flex-start)
    fi
    MAX_RUN_DURATION="${MAX_RUN_DURATION:-$DEF_DUR}"
    VM_NAME="gity4-${MODE}-$(date +%m%d%H%M)"

    echo "🔥 NVIDIA G4 Blackwell (${MTYPE}, Zone=${ZONE}, MaxRun=${MAX_RUN_DURATION}, Hyperdisk) を起動中..."
    EXTRA_FLAGS=()
    if [ "$PROVISIONING" = "FLEX_START" ]; then
      EXTRA_FLAGS+=(
        --provisioning-model=FLEX_START
        --max-run-duration="$MAX_RUN_DURATION"
        --instance-termination-action=DELETE
        --request-valid-for-duration=2h
        --reservation-affinity=none
      )
    elif [ "$PROVISIONING" = "SPOT" ]; then
      EXTRA_FLAGS+=(--provisioning-model=SPOT --instance-termination-action=STOP)
    fi

    # NOTE: G4 requires Hyperdisk (Persistent Disk is not supported on G4!)
    gcloud compute instances create "$VM_NAME" \
      --project="$PROJECT_ID" \
      --zone="$ZONE" \
      --machine-type="$MTYPE" \
      --maintenance-policy=TERMINATE \
      --image-project=ubuntu-os-cloud \
      --image-family=ubuntu-2404-lts-amd64 \
      --boot-disk-type=hyperdisk-balanced \
      --boot-disk-size=120GB \
      --scopes=cloud-platform \
      "${EXTRA_FLAGS[@]}" \
      --metadata="${META_COMMON},gity4-hw-kind=gpu" \
      --metadata-from-file="startup-script=${STARTUP_WRAPPER}"

    echo ""
    echo "✅ G4 Blackwell GPU VM (${VM_NAME}) 起動完了! (Zone=${ZONE})"
    echo "   ・進捗監視 (SSH不要): bash gcp/gcp_monitor_and_stop.sh status ${GCS_URI}"
    echo "   ・生ログ確認        : gcloud compute ssh ${VM_NAME} --zone=${ZONE} -- 'tail -f /var/log/gity4-trainer.log'"
    echo "   ・安全停止＆完全削除: bash gcp/gcp_monitor_and_stop.sh stop-vm ${VM_NAME} ${ZONE}"
    ;;

  *)
    echo "❌ 未対応の MODE: $MODE (指定可能: v6e-4 | v6e-1 | v6e-8 | g4 | g4-2x | g4-4x)"
    exit 1
    ;;
esac
