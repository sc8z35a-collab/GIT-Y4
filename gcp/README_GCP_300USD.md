# 🚀 Google Cloud \$300 無料クレジット最大化・絶対停止ゼロ学習ガイド（2026年12月最新）

Colab Pro の TPU v6e 接続難を完全に回避し、**Google Cloud 本体の最新ハイエンドマシン（Cloud TPU v6e 4チップ並列 / NVIDIA RTX PRO 6000 Blackwell 96GB `G4`）** で **全5台CPUクラスタのAIを止まることなく50時間〜200チップ時間ぶん鍛え上げる** ための完全手順書です。

---

## 0. 事前準備（所要5分・実質0円を徹底するための3ステップ）

1. **有料アカウントへのアップグレード（\$300クレジットは90日間そのまま維持！）**
   - Google Cloud コンソール上部の「**有効化 / アップグレード**」を押すと GPU / TPU が解放されます（残りの \$300 クレジットが優先消費されます）。
2. **クォータ（上限）確認・申請**
   - `IAM と管理 → 割り当てとシステム上限` から、使いたい方を申請：
     - **TPU v6e 案（コスパ1位）**: `TPU v6e`（`asia-northeast1-b` または `us-east5-a`）で `4` チップ（または `1` チップ）
     - **G4 GPU 案（個人で通りやすい＋96GB VRAM）**: `NVIDIA RTX PRO 6000` / `G4`（`us-central1` 等）で `1` GPU
3. **予算アラート設定（念のための二重保険）**
   - `お支払い → 予算とアラート` で予算 `\$275`（50% / 80% / 95% 通知）を設定。
   - さらに起動スクリプト側が **GCP 公式 `--max-run-duration` で \$270 到達時にハードウェアを自動強制削除** するため、寝ている間に \$300 を超えて実費請求される事故を防ぎます。

---

## 1. 1コマンド起動（Google Cloud Shell にコピペするだけ！）

Google Cloud コンソール右上の **「Cloud Shell をアクティブにする (`>_`)」** を開き、以下を貼り付けます：

```bash
git clone --depth 1 https://github.com/sc8z35a-collab/GIT-Y4.git || (cd GIT-Y4 && git pull)
cd GIT-Y4
```

### パターンA（総合最強・200チップ時間）：Cloud TPU `v6e-4`（4チップ並列 = 3.67 PFLOPS BF16）
- **DWS Flex-start (`$5.40/hr` = `$1.35/chip-hr`・途中追い出しなし)** × **50時間（\$270）**
```bash
HOURS_PER_NODE=10.0 bash gcp/gcp_deploy_unstoppable.sh v6e-4
```
> 1チップで最長7日間（168時間 = 約\$227）じっくり回したい場合は `v6e-1` に変更：
> `HOURS_PER_NODE=0 bash gcp/gcp_deploy_unstoppable.sh v6e-1`

### パターンB（最新Blackwell GPU・96GB VRAM）：`G4`（`g4-standard-48`: 1× NVIDIA RTX PRO 6000 Blackwell）
- **DWS Flex-start (`$2.25/hr`・途中追い出しなし)** × **120時間（\$270）**
```bash
HOURS_PER_NODE=24.0 bash gcp/gcp_deploy_unstoppable.sh g4
```

---

## 2. なぜ「絶対に勝手に止まらず・絶対にタイムアウトしない」のか？

| 障害・停止要因 | 実装済みの完全対策 |
|---|---|
| ブラウザ閉じ・スマホスリープ・SSH切断 | **`systemd` デーモン (`gity4-god-trainer.service`)** ＋ `SIGHUP` 無視。Cloud Shell を閉じても 24時間365日 稼働し続けます |
| プロセス異常終了・一時エラー | **`Restart=always` / `StartLimitIntervalSec=0` / `TimeoutStartSec=infinity`** ＋ **5分おき `systemd` Watchdog タイマー** が自動蘇生 |
| 勾配爆発（NaN/Inf） | Python 内の **NaN 自動ロールバック復旧** が直前の正常重みへ巻き戻し、学習率を一時調整して停止せず継続 |
| メンテナンス / 強制終了シグナル | **`SIGTERM` トラップ** が即座に緊急チェックポイント＋`league_state.json` を GCS へフラッシュ |
| ネットワーク瞬断（GCS同期失敗） | **5回指数バックオフリトライ**。ローカル重みを保持したまま学習を一切止めずに次回再同期 |
| 7日上限や複数回に分けた50時間超の学習 | **GCS 自動復元（`AUTO_RESUME`）**。同じコマンドを再実行すれば前回のステップ・Elo・難易度から1秒のロスもなく継続 |

---

## 3. 進捗確認＆安全停止（SSH不要・スマホのブラウザからでもOK）

```bash
# ライブElo・Arenaスコア・難易度レベル・累積時間をGCSから即確認（SSH不要！）
bash gcp/gcp_monitor_and_stop.sh status

# 途中で止めて課金＆クォータを完全解放したいとき
bash gcp/gcp_monitor_and_stop.sh stop-tpu <表示されたQR_ID> <ZONE>
# または G4 GPU の場合:
bash gcp/gcp_monitor_and_stop.sh stop-vm <表示されたVM_NAME> <ZONE>
```

---

## 4. 学習完了後：1クリックで Google Drive へ転送 → CPU #1〜#5 へ自動反映！

学習済みの `.g4w`（CPU #1〜#4）と `cpu5_commander_pack.json`（CPU #5）はすべて GCS（`gs://<PROJECT_ID>-gity4-weights/GIT_Y4_Trained_Weights/`）に保存されています。

1. 下の **1クリック同期ノートブック** を Colab で開いて実行（約15秒で Google Drive へ高速転送完了）：
   - https://colab.research.google.com/github/sc8z35a-collab/GIT-Y4/blob/main/colab/COLAB_GCS_TO_DRIVE_SYNC.ipynb
2. あとは普段どおり **CPU #1〜#5** を起動するだけで、最新Eloの学習済み頭脳が全5台へ自動ロードされます！
