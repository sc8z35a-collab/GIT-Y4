# 🚀 Google Cloud 全体予算 6,000円 厳守・絶対停止ゼロ学習ガイド（2026年12月最新）

**全体予算 6,000円（\$300 無料クレジットの約1/8）を絶対に1円も超過しない三重安全ロック** を組み込んだまま、**Cloud TPU v6e（4チップ並列 / 1チップ）または NVIDIA RTX PRO 6000 Blackwell 96GB `G4`** で **全5台CPUクラスタ（CPU #1〜#5）のAIを15分刻みの均等ローテーションで一切止まらず鍛え上げる** ための完全手順書です。

> [!TIP]
> **無料クレジット \$300（約48,300円）をお持ちの場合**：1回あたり **6,000円** なので、同じコマンドを **実質0円で最大8回分** まで追加実行できます（GCS から前回のステップ・Elo・難易度・League Pool を100%自動引き継ぎ！）。

---

## 0. 全体予算 6,000円での各マシン自動計算スペック（1 USD ≈ 161円・安全マージン6%控除済）

起動スクリプト [gcp_deploy_unstoppable.sh](./gcp_deploy_unstoppable.sh) は **デフォルト `BUDGET_JPY=6000`** で為替変動・ディスク・GCS費用用の **6%バッファを自動控除** し、以下のハード上限（`--max-run-duration`）と自動フラッシュ時刻（3分前）をプログラムで自動計算します。

| モード | マシン構成 | Flex-start 単価 | 自動設定時間 | 推定総額（上限6,000円） | 実質計算量 | 全5台配分（15分刻み均等） |
|---|---|---|---|---|---|---|
| **`v6e-4`（推奨・最速）** | Cloud TPU v6e × 4チップ（3.67 PFLOPS BF16） | `$5.40/h` | **`6h20m`** | `$34.20`（**約5,506円**） | **25.3 チップ時間** | MoE 4台各 ~6.3チップh＋CPU #5 |
| **`v6e-1`（1チップ安定）** | Cloud TPU v6e × 1チップ（918 TFLOPS BF16） | `$1.35/h` | **`25h50m`** | `$34.88`（**約5,615円**） | **25.8 チップ時間** | MoE 4台各 ~6.4時間＋CPU #5 |
| **`g4`（Blackwell 96GB）** | 1× NVIDIA RTX PRO 6000 Blackwell（`g4-standard-48`） | `$2.27/h` | **`15h20m`** | `$34.81`（**約5,604円**） | **15.3 GPU時間** | MoE 4台各 ~3.8時間＋CPU #5 |
| **`g4-2x`** | 2× NVIDIA RTX PRO 6000 Blackwell（`g4-standard-96`） | `$4.54/h` | **`7h40m`** | `$34.81`（**約5,604円**） | **15.3 GPU時間** | MoE 4台各 ~3.8 GPUh＋CPU #5 |

---

## 1. 事前準備（所要5分）

1. **有料アカウントへのアップグレード（\$300 クレジットは90日間そのまま維持！）**
   - Google Cloud コンソール上部の「**有効化 / アップグレード**」を押すと GPU / TPU が解放されます（残りの \$300 クレジットが優先消費されます）。
2. **クォータ（上限）確認・申請**
   - `IAM と管理 → 割り当てとシステム上限` から、使いたい方を申請：
     - **TPU v6e 案（コスパ1位・25.3〜25.8チップ時間）**: `TPU v6e`（`asia-northeast1-b` または `us-east5-a`）で `4` チップ（または `1` チップ）
     - **G4 GPU 案（個人で通りやすい＋96GB VRAM）**: `NVIDIA RTX PRO 6000` / `G4`（`us-central1-a` 等）で `1` GPU
3. **予算アラート設定（念のための追加保険）**
   - `お支払い → 予算とアラート` で予算 `6,000円`（50% / 80% / 95% 通知）を設定。

---

## 2. 1コマンド起動（Google Cloud Shell にコピペするだけ！）

Google Cloud コンソール右上の **「Cloud Shell をアクティブにする (`>_`)」** を開き、以下を貼り付けます：

```bash
git clone --depth 1 https://github.com/sc8z35a-collab/GIT-Y4.git || (cd GIT-Y4 && git pull)
cd GIT-Y4
```

### パターンA（総合最強・約6時間20分で完了）：Cloud TPU `v6e-4`（全体予算 6,000円）
```bash
bash gcp/gcp_deploy_unstoppable.sh v6e-4
```

### パターンB（クォータ1チップでOK・約25時間50分）：Cloud TPU `v6e-1`（全体予算 6,000円）
```bash
bash gcp/gcp_deploy_unstoppable.sh v6e-1
```

### パターンC（最新Blackwell 96GB GPU・約15時間20分）：`G4`（全体予算 6,000円）
```bash
bash gcp/gcp_deploy_unstoppable.sh g4
```

### 起動前に計算額だけ事前確認したい場合（課金ゼロのドライラン）
```bash
DRY_RUN=1 bash gcp/gcp_deploy_unstoppable.sh v6e-4
```

### 予算額を変えて実行したい場合（GCSから前回の続きで自動再開！）
```bash
# 例: 追加で6,000円ぶん上乗せ学習（同じコマンドをもう一度打つだけ！）
bash gcp/gcp_deploy_unstoppable.sh v6e-4

# 例: 予算 12,000円（または $300無料枠フル = 43,000円）に変更して実行
BUDGET_JPY=12000 bash gcp/gcp_deploy_unstoppable.sh v6e-4
BUDGET_JPY=43000 bash gcp/gcp_deploy_unstoppable.sh v6e-4
```

---

## 3. 「予算6,000円厳守」×「絶対に勝手に止まらない」の仕組み

| 障害・リスク | 実装済みの完全対策 |
|---|---|
| **予算超過（寝過ごし・停止忘れ）** | **三重ロック**: (1) **6%バッファ控除**で計算、(2) Python が VM 起動時刻基準（`BUDGET_DEADLINE_EPOCH`）で **GCP自動削除の3分前** に全重み＆`league_state.json` を GCS へ安全フラッシュして `BUDGET_COMPLETED` 終了、(3) GCP 公式 **`--max-run-duration`＋`DELETE`** が満了時刻にハードウェア＋ディスクを強制完全削除（課金即ゼロ！） |
| **ブラウザ閉じ・スマホスリープ・SSH切断** | **`systemd` デーモン (`gity4-god-trainer.service`)** ＋ `SIGHUP` 無視。Cloud Shell を閉じても予算完了まで 24時間365日 稼働継続 |
| **プロセス異常終了・OOM・一時エラー** | **`Restart=on-failure` / `StartLimitIntervalSec=0` / `TimeoutStartSec=infinity`** ＋ **5分おき `systemd` Watchdog** が自動蘇生（予算完了 `exit 0` 時のみ綺麗に終了） |
| **勾配爆発（NaN/Inf）** | Python 内の **NaN 自動ロールバック復旧** が直前の正常重みへ巻き戻して停止せず継続 |
| **強制終了シグナル / メンテ** | **`SIGTERM` トラップ** が即座に緊急チェックポイント＋`league_state.json` を GCS へフラッシュ |
| **ネットワーク瞬断（GCS同期失敗）** | **5回指数バックオフリトライ**。ローカル重みを保持したまま学習を一切止めずに次回再同期 |
| **追加学習（2回目以降の6,000円）** | **GCS 自動復元（`AUTO_RESUME`）**。再実行すると前回のステップ・Elo・難易度・League Pool から1秒のロスもなく引き継ぎ |

---

## 4. 進捗確認＆手動停止（SSH不要・スマホのブラウザからでもOK）

```bash
# ライブElo・残り予算時間・Arenaスコア・難易度レベルをGCSから即確認（SSH不要！）
bash gcp/gcp_monitor_and_stop.sh status

# 予算完了を待たずに今すぐ手動停止して課金＆クォータを解放したいとき
bash gcp/gcp_monitor_and_stop.sh stop-tpu <表示されたQR_ID> <ZONE>
# または G4 GPU の場合:
bash gcp/gcp_monitor_and_stop.sh stop-vm <表示されたVM_NAME> <ZONE>
```

---

## 5. 学習完了後：1クリックで Google Drive へ転送 → CPU #1〜#5 へ自動反映！

学習済みの `.g4w`（CPU #1〜#4）と `cpu5_commander_pack.json`（CPU #5）はすべて GCS（`gs://<PROJECT_ID>-gity4-weights/GIT_Y4_Trained_Weights/`）に自動保存されています。

1. 下の **1クリック同期ノートブック** を Colab で開いて実行（約15秒で Google Drive へ高速転送完了）：
   - https://colab.research.google.com/github/sc8z35a-collab/GIT-Y4/blob/main/colab/COLAB_GCS_TO_DRIVE_SYNC.ipynb
2. あとは普段どおり **CPU #1〜#5** を起動するだけで、最新Eloの学習済み頭脳が全5台へ自動ロードされます！
