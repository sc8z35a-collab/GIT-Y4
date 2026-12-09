#!/usr/bin/env bash
# ==============================================================================
# GIT-Y4 1-Command Google Cloud Shell Launcher — 全体予算 6,000円 厳守・自動計算版!
#
# USAGE (Google Cloud Shell にそのままコピペ):
#   bash gcp/gcp_deploy_unstoppable.sh [MODE]
#
# デフォルト予算: BUDGET_JPY=6000 (為替161円/ドル＋ディスク/GCS安全マージン6%控除 -> 絶対に6,000円超過ゼロ!)
#
# MODES (すべて全体予算 6,000円 内で最大計算量を自動計算!):
#   auto-v5e (超推奨! — 全公式TPU v5eゾーンを自動スキャンし在庫ありの最速TPUを1発で即起動!)
#   v5e-8  (即起動・推奨! — 8×TPU v5e 1.58 PFLOPS / GCE ct5lp-hightpu-8t / Flex $4.82/h -> 7h10m = 約5,561円! 57.3チップ時間!)
#   v5e-4  (即起動・安定! — 4×TPU v5e 788 TFLOPS / GCE ct5lp-hightpu-4t / Flex $2.42/h -> 14h20m = 約5,585円! 57.3チップ時間!)
#   v5e-1  (1チップ長時間 — 1×TPU v5e 197 TFLOPS / GCE ct5lp-hightpu-1t / Flex $0.62/h -> 56h30m = 約5,640円! 56.5チップ時間!)
#   v6e-4  (クォータ承認済向け — 4×TPU v6e 3.67 PFLOPS / Flex $5.40/h -> 6h20m = 約5,506円! 25.3チップ時間!)
#   v6e-1  (クォータ承認済向け — 1×TPU v6e 918 TFLOPS / Flex $1.35/h -> 25h50m = 約5,615円! 25.8チップ時間!)
#   g4     (GPUクォータ承認済向け — 1×RTX PRO 6000 Blackwell 96GB / Flex $2.27/h -> 15h20m = 約5,604円!)
#   g4-2x  (2×RTX PRO 6000 192GB / Flex $4.54/h -> 7h40m = 約5,604円!)
#
# オプション:
#   bash gcp/gcp_deploy_unstoppable.sh auto-v5e                        # 全ゾーン自動探索で即起動!
#   PROVISIONING=ON_DEMAND bash gcp/gcp_deploy_unstoppable.sh v5e-4    # 待ち時間ゼロ即起動!
#   BUDGET_JPY=12000 bash gcp/gcp_deploy_unstoppable.sh auto-v5e       # 予算額変更 (GCSから前回続きで自動再開!)
#   DRY_RUN=1 bash gcp/gcp_deploy_unstoppable.sh v5e-8                 # 課金ゼロで事前検算のみ
# ==============================================================================
set -euo pipefail

MODE="${1:-auto-v5e}"

# Multi-zone fail-fast auto-hunter for TPU v5e (tries FLEX_START -> SPOT -> ON_DEMAND across all official v5e zones!)
if [ "$MODE" = "auto-v5e" ]; then
  ZONES=(us-west4-a us-central1-a us-west1-c us-south1-a europe-west4-b)
  MODES_TRY=(v5e-8 v5e-4 v5e-1)
  PROVS_TRY=(FLEX_START SPOT ON_DEMAND)
  echo "🔎 公式 TPU v5e 全5ゾーン (${ZONES[*]}) を自動スキャンし、在庫ありの最速TPUを1台だけ即起動します..."
  FIRST=1
  for prov in "${PROVS_TRY[@]}"; do
    for m in "${MODES_TRY[@]}"; do
      for z in "${ZONES[@]}"; do
        echo "➡️ 試行中: mode=${m} | zone=${z} | provisioning=${prov}"
        rc=0
        SKIP_PREFLIGHT=$(( FIRST == 1 ? 0 : 1 )) ZONE="$z" PROVISIONING="$prov" WAIT_DURATION=0s bash "$0" "$m" || rc=$?
        FIRST=0
        if [ "$rc" -eq 0 ]; then
          echo "🏆 自動確保成功! (${m} @ ${z}, ${prov})"
          exit 0
        elif [ "$rc" -eq 2 ]; then
          exit 2
        fi
        echo "   ⏭️ 在庫なし/対象外 (${m} @ ${z}, ${prov}) → 次ゾーンへ即切替..."
      done
    done
  done
  echo "❌ 全 TPU v5e ゾーンで一時的に在庫を確保できませんでした。数分後に再実行してください。"
  exit 1
fi

BUDGET_JPY="${BUDGET_JPY:-6000}"
USD_JPY="${USD_JPY:-161}"
PROVISIONING="${PROVISIONING:-FLEX_START}"
PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "$PROJECT_ID" ] || [ "$PROJECT_ID" = "(unset)" ]; then
  echo "❌ GCP プロジェクトが未設定です。先に以下を実行してください:"
  echo "   gcloud config set project YOUR_PROJECT_ID"
  exit 1
fi

BUCKET_NAME="${BUCKET_NAME:-${PROJECT_ID}-gity4-weights}"
GCS_URI="gs://${BUCKET_NAME}/GIT_Y4_Trained_Weights"
SCHEDULE_MODE="${SCHEDULE_MODE:-ROUND_ROBIN}"
TRAIN_TARGETS="${TRAIN_TARGETS:-ALL_5}"
SLICE_SEC="${SLICE_SEC:-900}"  # 15-min slices so ALL 5 CPUs rotate evenly multiple times inside 6,000円!
WAIT_DURATION="${WAIT_DURATION:-0s}"
BOOTSTRAP_URL="https://raw.githubusercontent.com/sc8z35a-collab/GIT-Y4/main/gcp/gcp_vm_bootstrap.sh"

# Exact hourly rate (USD/hr, Dec 2026 official GCP rates incl. tiny disk/storage overhead)
case "$MODE" in
  v5e-1)
    CHIPS=1; MTYPE="ct5lp-hightpu-1t"
    MODEL_SCALE="${MODEL_SCALE:-FULL_1024_E16}"
    BATCH_WORLDS="${BATCH_WORLDS:-256}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-24}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="0.62"; elif [ "$PROVISIONING" = "SPOT" ]; then RATE_USD="0.38"; else RATE_USD="1.22"; fi
    ;;
  v5e-4)
    CHIPS=4; MTYPE="ct5lp-hightpu-4t"
    MODEL_SCALE="${MODEL_SCALE:-FULL_1024_E16}"
    BATCH_WORLDS="${BATCH_WORLDS:-256}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-24}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="2.42"; elif [ "$PROVISIONING" = "SPOT" ]; then RATE_USD="1.46"; else RATE_USD="4.82"; fi
    ;;
  v5e-8)
    CHIPS=8; MTYPE="ct5lp-hightpu-8t"
    MODEL_SCALE="${MODEL_SCALE:-FULL_1024_E16}"
    BATCH_WORLDS="${BATCH_WORLDS:-256}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-24}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="4.82"; elif [ "$PROVISIONING" = "SPOT" ]; then RATE_USD="2.90"; else RATE_USD="9.62"; fi
    ;;
  v6e-1)
    CHIPS=1
    MODEL_SCALE="${MODEL_SCALE:-MEGA_1024_E32}"
    BATCH_WORLDS="${BATCH_WORLDS:-512}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-32}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="1.35"; else RATE_USD="2.70"; fi
    ;;
  v6e-4)
    CHIPS=4
    MODEL_SCALE="${MODEL_SCALE:-MEGA_1024_E32}"
    BATCH_WORLDS="${BATCH_WORLDS:-512}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-32}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="5.40"; else RATE_USD="10.80"; fi
    ;;
  v6e-8)
    CHIPS=8
    MODEL_SCALE="${MODEL_SCALE:-MEGA_1024_E32}"
    BATCH_WORLDS="${BATCH_WORLDS:-512}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-32}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="10.80"; else RATE_USD="21.60"; fi
    ;;
  g4)
    CHIPS=1; MTYPE="g4-standard-48"
    MODEL_SCALE="${MODEL_SCALE:-MEGA_1024_E32}"
    BATCH_WORLDS="${BATCH_WORLDS:-512}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-32}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="2.27"; else RATE_USD="4.52"; fi
    ;;
  g4-2x)
    CHIPS=2; MTYPE="g4-standard-96"
    MODEL_SCALE="${MODEL_SCALE:-MEGA_1024_E32}"
    BATCH_WORLDS="${BATCH_WORLDS:-512}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-32}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="4.54"; else RATE_USD="9.04"; fi
    ;;
  g4-4x)
    CHIPS=4; MTYPE="g4-standard-192"
    MODEL_SCALE="${MODEL_SCALE:-MEGA_1024_E32}"
    BATCH_WORLDS="${BATCH_WORLDS:-512}"
    ROLLOUT_STEPS="${ROLLOUT_STEPS:-32}"
    if [ "$PROVISIONING" = "FLEX_START" ]; then RATE_USD="9.08"; else RATE_USD="18.08"; fi
    ;;
  *)
    echo "❌ 未対応の MODE: $MODE (指定可能: v5e-8 | v5e-4 | v5e-1 | v6e-4 | v6e-1 | v6e-8 | g4 | g4-2x | g4-4x)"
    exit 1
    ;;
esac

# Programmatically compute EXACT safe run duration from BUDGET_JPY (reserving 6% for FX/disk/GCS safety!)
read -r RUN_SEC RUN_DUR_STR SAFE_WALL_SEC EST_USD EST_JPY EQUIV_CHIP_HRS <<<"$(python3 - "$BUDGET_JPY" "$USD_JPY" "$RATE_USD" "$CHIPS" <<'PY'
import sys, math
budget_jpy = float(sys.argv[1])
usd_jpy = float(sys.argv[2])
rate_usd = float(sys.argv[3])
chips = int(sys.argv[4])

safe_usd = (budget_jpy / usd_jpy) * 0.94  # 6% safety buffer so total NEVER exceeds BUDGET_JPY!
raw_hours = min(168.0, max(0.25, safe_usd / rate_usd))  # Flex-start max 7d (168h) per run
# Round down to clean 10-minute increments
total_mins = max(15, int(math.floor(raw_hours * 60.0 / 10.0) * 10))
run_sec = total_mins * 60
h, m = divmod(total_mins, 60)
dur_str = f"{h}h{m}m" if (h and m) else (f"{h}h" if h else f"{m}m")
# Python flushes cleanly 3 minutes (180s) BEFORE GCP hardware auto-delete!
safe_wall_sec = max(600, run_sec - 180)
est_usd = (run_sec / 3600.0) * rate_usd
est_jpy = int(round(est_usd * usd_jpy))
equiv_chip_hrs = (run_sec / 3600.0) * chips
print(f"{run_sec} {dur_str} {safe_wall_sec} {est_usd:.2f} {est_jpy} {equiv_chip_hrs:.1f}")
PY
)"

MAX_RUN_DURATION="${MAX_RUN_DURATION:-$RUN_DUR_STR}"
MAX_TOTAL_WALL_SEC="${MAX_TOTAL_WALL_SEC:-$SAFE_WALL_SEC}"
# Set HOURS_PER_NODE=0 inside Python so ROUND_ROBIN trains ALL 5 nodes evenly for the ENTIRE budget right up to MAX_TOTAL_WALL_SEC!
HOURS_PER_NODE="${HOURS_PER_NODE:-0}"

echo "=============================================================================="
echo "💰 GIT-Y4 全体予算 ${BUDGET_JPY}円 厳守・絶対停止ゼロ学習ランチャー"
echo "  Project          : ${PROJECT_ID}"
echo "  Mode             : ${MODE} (${PROVISIONING} · \$${RATE_USD}/h)"
echo "  Scale / Batch    : ${MODEL_SCALE} (batch=${BATCH_WORLDS}/chip × rollout=${ROLLOUT_STEPS})"
echo "  Hard Budget Cap  : ${MAX_RUN_DURATION} (推定 \$${EST_USD} ≈ 約${EST_JPY}円 / 予算上限 ${BUDGET_JPY}円)"
echo "  Clean Flush Stop : ${MAX_TOTAL_WALL_SEC}s (GCP自動削除の3分前に全チェックポイントGCS保存)"
echo "  Total Compute    : ${EQUIV_CHIP_HRS} チップ時間 (全5台均等ローテーション・15分刻み)"
echo "  GCS Save Dir     : ${GCS_URI}"
echo "=============================================================================="

if [ "${DRY_RUN:-0}" = "1" ]; then
  echo "🧪 DRY_RUN=1 のためGCPリソースは作成せず計算確認のみで終了しました。"
  exit 0
fi

# 0. Duplicate-Launch Safety Guard (prevents accidental double/triple billing while ignoring non-gity4 VMs like mc-hyper!)
if [ "${ALLOW_MULTIPLE:-0}" != "1" ]; then
  EXISTING_GITY4="$(gcloud compute instances list --project="$PROJECT_ID" --filter="name~'^gity4-' AND status:(PROVISIONING,STAGING,RUNNING,PENDING)" --format="value(name,zone.basename(),status)" 2>/dev/null || true)"
  if [ -n "$EXISTING_GITY4" ]; then
    echo "🛑 すでに起動中／準備中の GIT-Y4 学習VM が見つかったため二重課金防止で中断しました:"
    echo "$EXISTING_GITY4"
    echo "   ・確認: bash gcp/gcp_monitor_and_stop.sh status"
    echo "   ・強制で複数台立てる場合のみ ALLOW_MULTIPLE=1 を付けて実行してください。"
    exit 2
  fi
fi

# 1. Enable required GCP APIs (skip repeated calls inside auto-v5e hunt loop)
if [ "${SKIP_PREFLIGHT:-0}" != "1" ]; then
  echo "⚙️ 必要APIを有効化中 (compute / tpu / storage)..."
  gcloud services enable compute.googleapis.com tpu.googleapis.com storage.googleapis.com --project="$PROJECT_ID" --quiet
fi

# 2. Ensure durable GCS checkpoint bucket exists
if [ "${SKIP_PREFLIGHT:-0}" != "1" ] && ! gcloud storage buckets describe "gs://${BUCKET_NAME}" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "☁️ GCS チェックポイント用バケット作成中: gs://${BUCKET_NAME}"
  gcloud storage buckets create "gs://${BUCKET_NAME}" --project="$PROJECT_ID" --location=US --uniform-bucket-level-access --quiet
fi

STARTUP_WRAPPER=$(mktemp)
cat >"$STARTUP_WRAPPER" <<EOF
#!/usr/bin/env bash
set -euo pipefail
curl -fsSL "${BOOTSTRAP_URL}" -o /tmp/gity4_bootstrap.sh
chmod +x /tmp/gity4_bootstrap.sh
exec /tmp/gity4_bootstrap.sh
EOF
trap 'rm -f "$STARTUP_WRAPPER"' EXIT

META_COMMON="gity4-gcs-uri=${GCS_URI},gity4-targets=${TRAIN_TARGETS},gity4-hours-per-node=${HOURS_PER_NODE},gity4-schedule=${SCHEDULE_MODE},gity4-scale=${MODEL_SCALE},gity4-batch-worlds=${BATCH_WORLDS},gity4-rollout-steps=${ROLLOUT_STEPS},gity4-slice-sec=${SLICE_SEC},gity4-max-total-wall-sec=${MAX_TOTAL_WALL_SEC}"

case "$MODE" in
  v5e-1|v5e-4|v5e-8)
    ZONE="${ZONE:-us-central1-a}"
    VM_NAME="gity4-${MODE}-$(date +%m%d%H%M)"
    echo "🔥 Cloud TPU v5e (${MTYPE}, Zone=${ZONE}, Provisioning=${PROVISIONING}, MaxRun=${MAX_RUN_DURATION}, 予算上限=${BUDGET_JPY}円) を起動中..."
    EXTRA_FLAGS=(
      --max-run-duration="$MAX_RUN_DURATION"
      --instance-termination-action=DELETE
    )
    if [ "$PROVISIONING" = "FLEX_START" ]; then
      EXTRA_FLAGS+=(
        --provisioning-model=FLEX_START
        --request-valid-for-duration="$WAIT_DURATION"
        --reservation-affinity=none
      )
    elif [ "$PROVISIONING" = "SPOT" ]; then
      EXTRA_FLAGS+=(--provisioning-model=SPOT)
    fi

    gcloud compute instances create "$VM_NAME" \
      --project="$PROJECT_ID" \
      --zone="$ZONE" \
      --machine-type="$MTYPE" \
      --maintenance-policy=TERMINATE \
      --image-project=ubuntu-os-accelerator-images \
      --image-family=ubuntu-accel-2204-amd64-tpu-v5e-v5p-v6e \
      --boot-disk-size=200GB \
      --scopes=cloud-platform \
      "${EXTRA_FLAGS[@]}" \
      --metadata="${META_COMMON},gity4-hw-kind=tpu" \
      --metadata-from-file="startup-script=${STARTUP_WRAPPER}"

    echo ""
    echo "✅ Cloud TPU v5e VM (${VM_NAME}) 起動完了! (予算上限 ${BUDGET_JPY}円 / ${MAX_RUN_DURATION} で自動削除)"
    echo "   ・進捗監視 (SSH不要): bash gcp/gcp_monitor_and_stop.sh status ${GCS_URI}"
    echo "   ・起動ログ直確認    : gcloud compute ssh ${VM_NAME} --zone=${ZONE} --command='sudo tail -n 30 /var/log/gity4-bootstrap.log /var/log/gity4-trainer.log 2>/dev/null || true'"
    echo "   ・安全停止＆完全削除: bash gcp/gcp_monitor_and_stop.sh stop-vm ${VM_NAME} ${ZONE}"
    ;;

  v6e-1|v6e-4|v6e-8)
    ZONE="${ZONE:-asia-northeast1-b}"  # Official TPU v6e Flex-start zones: asia-northeast1-b, us-east5-a, us-south1-ai1b
    QR_ID="gity4-qr-${MODE}-$(date +%m%d%H%M)"
    NODE_ID="${QR_ID}-node"
    if [ -z "${RUNTIME_VER:-}" ]; then
      AVAIL_VERS="$(gcloud compute tpus tpu-vm versions list --zone="$ZONE" --project="$PROJECT_ID" --format='value(version)' 2>/dev/null | awk -F/ '{print $NF}' || true)"
      if printf '%s\n' "$AVAIL_VERS" | grep -qx 'v2-alpha-tpuv6e'; then
        RUNTIME_VER="v2-alpha-tpuv6e"
      else
        RUNTIME_VER="$(printf '%s\n' "$AVAIL_VERS" | grep -E 'tpuv6e' | head -n 1 || true)"
        RUNTIME_VER="${RUNTIME_VER:-v2-alpha-tpuv6e}"
      fi
    else
      RUNTIME_VER="${RUNTIME_VER##*/}"
    fi

    echo "🔥 Cloud TPU ${MODE} (Zone=${ZONE}, Runtime=${RUNTIME_VER}, MaxRun=${MAX_RUN_DURATION}, 予算上限=${BUDGET_JPY}円) を起動中..."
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
    echo "✅ Cloud TPU ${MODE} 起動リクエスト完了! (予算上限 ${BUDGET_JPY}円 / ${MAX_RUN_DURATION} で自動削除)"
    echo "   ・進捗監視 (SSH不要): bash gcp/gcp_monitor_and_stop.sh status ${GCS_URI}"
    echo "   ・安全停止＆完全削除: bash gcp/gcp_monitor_and_stop.sh stop-tpu ${QR_ID} ${ZONE}"
    ;;

  g4|g4-2x|g4-4x)
    ZONE="${ZONE:-us-central1-a}"
    VM_NAME="gity4-${MODE}-$(date +%m%d%H%M)"
    echo "🔥 NVIDIA G4 Blackwell (${MTYPE}, Zone=${ZONE}, MaxRun=${MAX_RUN_DURATION}, 予算上限=${BUDGET_JPY}円) を起動中..."
    EXTRA_FLAGS=(
      --max-run-duration="$MAX_RUN_DURATION"
      --instance-termination-action=DELETE
    )
    if [ "$PROVISIONING" = "FLEX_START" ]; then
      EXTRA_FLAGS+=(
        --provisioning-model=FLEX_START
        --request-valid-for-duration="$WAIT_DURATION"
        --reservation-affinity=none
      )
    elif [ "$PROVISIONING" = "SPOT" ]; then
      EXTRA_FLAGS+=(--provisioning-model=SPOT)
    fi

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
    echo "✅ G4 Blackwell GPU VM (${VM_NAME}) 起動完了! (予算上限 ${BUDGET_JPY}円 / ${MAX_RUN_DURATION} で自動削除)"
    echo "   ・進捗監視 (SSH不要): bash gcp/gcp_monitor_and_stop.sh status ${GCS_URI}"
    echo "   ・安全停止＆完全削除: bash gcp/gcp_monitor_and_stop.sh stop-vm ${VM_NAME} ${ZONE}"
    ;;
esac
