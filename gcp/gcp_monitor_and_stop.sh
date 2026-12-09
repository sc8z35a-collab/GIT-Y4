#!/usr/bin/env bash
# ==============================================================================
# GIT-Y4 GCP Live Monitor & Safe Stop Helper (Zero-SSH Progress + Clean Delete)
#
# USAGE:
#   bash gcp/gcp_monitor_and_stop.sh status [gs://BUCKET/GIT_Y4_Trained_Weights]
#   bash gcp/gcp_monitor_and_stop.sh stop-tpu <QR_ID> <ZONE>
#   bash gcp/gcp_monitor_and_stop.sh stop-vm  <VM_NAME> <ZONE>
# ==============================================================================
set -euo pipefail

CMD="${1:-status}"
PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
DEF_URI="gs://${PROJECT_ID}-gity4-weights/GIT_Y4_Trained_Weights"

case "$CMD" in
  status)
    GCS_URI="${2:-$DEF_URI}"
    echo "📡 ライブ進捗取得中: ${GCS_URI}/live_status.json"
    gcloud storage cat "${GCS_URI%/}/live_status.json" 2>/dev/null | python3 -m json.tool || {
      echo "ℹ️ まだ live_status.json が作成されていません（VM初期化/コンパイル中、数分後に再確認してください）。"
      echo "📦 GCS 保存済みファイル一覧:"
      gcloud storage ls -l "${GCS_URI%/}/" 2>/dev/null || true
    }
    ;;
  stop-tpu)
    QR_ID="${2:?Usage: stop-tpu <QR_ID> <ZONE>}"
    ZONE="${3:?Usage: stop-tpu <QR_ID> <ZONE>}"
    echo "🛑 TPU Queued Resource を強制削除して課金＆クォータを完全解放します: ${QR_ID} (${ZONE})"
    gcloud compute tpus queued-resources delete "$QR_ID" --zone="$ZONE" --force --quiet
    echo "✅ 削除完了！課金ゼロ＆クォータ解放済み。"
    ;;
  stop-vm)
    VM_NAME="${2:?Usage: stop-vm <VM_NAME> <ZONE>}"
    ZONE="${3:?Usage: stop-vm <VM_NAME> <ZONE>}"
    echo "🛑 GPU VM を安全削除して課金を完全停止します: ${VM_NAME} (${ZONE})"
    gcloud compute instances delete "$VM_NAME" --zone="$ZONE" --quiet
    echo "✅ 削除完了！課金ゼロ。"
    ;;
  *)
    echo "Usage: $0 {status [GCS_URI] | stop-tpu <QR_ID> <ZONE> | stop-vm <VM_NAME> <ZONE>}"
    exit 1
    ;;
esac
