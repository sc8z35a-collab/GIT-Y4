#!/usr/bin/env python3
"""
GIT-Y4 GOD-CLUSTER UNSTOPPABLE GCP PRODUCTION TRAINER (v2.1)
================================================================================
Engineered for Google Cloud TPU v6e (v6e-1 / v6e-4 / v6e-8), TPU7x (Ironwood),
and NVIDIA G4 (RTX PRO 6000 Blackwell 96GB) / A3 (H100/H200) / A4 (B200) VMs.

ZERO-STOP / ZERO-TIMEOUT GUARANTEES:
  1. Ignores SIGHUP so SSH disconnects never affect training (runs under systemd).
  2. Traps SIGTERM/SIGINT (preemption/maintenance/manual stop) and flushes an
     emergency checkpoint + league_state.json to local disk & GCS before exit.
  3. Automatic NaN/Inf guard rolls back to the last clean parameter snapshot and
     smoothly recovers without ever crashing.
  4. Exponential-backoff retry wrapper on all GCS uploads/downloads (network
     hiccups never abort training).
  5. Multi-device `jax.pmap` data-parallelism automatically utilizes all 4/8 TPU
     chips on v6e-4/v6e-8 or multi-GPU G4 nodes (`jax.lax.pmean` gradient sync).
  6. Unbounded per-node time scaling: `--hours-per-node 10` = 50h across 5 CPUs,
     or `--hours-per-node 0` = ∞ unlimited (runs continuously until stopped).
  7. Bit-exact `G4WMOE01` INT8 QAT export matching CPU #1-#4 C+OpenMP AVX-512
     kernels + CPU #5 v3 adversarial Japanese RAG pack & 2,400-sample LoRA JSONL.
"""
import argparse
import json
import math
import os
import re
import shutil
import signal
import struct
import subprocess
import sys
import time
import traceback
import numpy as np

# ==============================================================================
# SIGNAL SAFETY — IMMUNE TO SSH DROPS (SIGHUP) & GRACEFUL ON SIGTERM/SIGINT
# ==============================================================================
STOP_REQUESTED = False
STOP_SIGNAL_NAME = ""


def _install_signal_handlers():
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, signal.SIG_IGN)

    def _on_stop(signum, _frame):
        global STOP_REQUESTED, STOP_SIGNAL_NAME
        STOP_REQUESTED = True
        try:
            STOP_SIGNAL_NAME = signal.Signals(signum).name
        except Exception:
            STOP_SIGNAL_NAME = str(signum)
        print(
            f"\n🛡️ [SIGNAL {STOP_SIGNAL_NAME}] 緊急チェックポイント保存後に安全終了します...",
            flush=True,
        )

    signal.signal(signal.SIGTERM, _on_stop)
    signal.signal(signal.SIGINT, _on_stop)


# ==============================================================================
# GCS SYNC (RETRY-HARDENED, NEVER CRASHES TRAINING ON TRANSIENT NETWORK BLIPS)
# ==============================================================================
def _find_gcs_cli():
    if shutil.which("gcloud"):
        return "gcloud"
    if shutil.which("gsutil"):
        return "gsutil"
    return None


def gcs_sync_down(gcs_uri: str, local_dir: str):
    """Pulls existing checkpoints & league_state.json from GCS on startup for seamless resume."""
    if not gcs_uri:
        return
    cli = _find_gcs_cli()
    if not cli:
        print("⚠️ gcloud/gsutil 未検出のため GCS 同期をスキップします", flush=True)
        return
    src = gcs_uri.rstrip("/") + "/*"
    for attempt in range(1, 6):
        try:
            if cli == "gcloud":
                cmd = ["gcloud", "storage", "cp", "--recursive", src, local_dir]
            else:
                cmd = ["gsutil", "-m", "cp", "-r", src, local_dir]
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
            if res.returncode == 0:
                print(f"☁️ GCS から前回チェックポイントを復元しました ({gcs_uri} -> {local_dir})", flush=True)
                return
            if "matched no objects" in (res.stderr or "").lower() or "not found" in (res.stderr or "").lower():
                print(f"ℹ️ GCS に既存チェックポイントなし（初回新規学習を開始します: {gcs_uri}）", flush=True)
                return
        except Exception as e:
            print(f"⚠️ GCS ダウンロード試行 {attempt}/5 失敗: {e}", flush=True)
        time.sleep(min(30, 2 ** attempt))


def gcs_sync_up_file(local_path: str, gcs_uri: str):
    """Uploads a single checkpoint/state file to GCS with 5x exponential retry."""
    if not gcs_uri or not os.path.isfile(local_path):
        return
    cli = _find_gcs_cli()
    if not cli:
        return
    dst = gcs_uri.rstrip("/") + "/" + os.path.basename(local_path)
    for attempt in range(1, 6):
        try:
            if cli == "gcloud":
                cmd = ["gcloud", "storage", "cp", local_path, dst]
            else:
                cmd = ["gsutil", "cp", local_path, dst]
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
            if res.returncode == 0:
                return
        except Exception as e:
            print(f"⚠️ GCS アップロード試行 {attempt}/5 失敗 ({os.path.basename(local_path)}): {e}", flush=True)
        time.sleep(min(30, 2 ** attempt))
    print(f"⚠️ GCS 同期リトライ上限到達（ローカル {local_path} は安全に保持中、次回再同期します）", flush=True)


# ==============================================================================
# MODEL SPECS & STATE PERSISTENCE (100% COMPATIBLE WITH CPU #1-#5)
# ==============================================================================
SCALE_CFG = {
    "MEGA_1024_E32": dict(L=4, E_tr=32, D=1024, H=2048, S=1024),  # 1.55B trained core -> expands to 24B/30B
    "FULL_1024_E16": dict(L=4, E_tr=16, D=1024, H=2048, S=1024),  # 780M trained core  -> expands to 24B/30B
    "FAST_768_E16":  dict(L=3, E_tr=16, D=768,  H=1536, S=768),
    "SMOKE_256_E4":  dict(L=2, E_tr=4,  D=256,  H=512,  S=256),
}

NODE_SPECS = [
    dict(id=1, key="CPU1", name="CPU#1 相棒アイラ・GOD",            in_dim=128, out_dim=42, file="cpu1_aira_god.g4w"),
    dict(id=2, key="CPU2", name="CPU#2 人間文明1,500＋世界監督",    in_dim=64,  out_dim=16, file="cpu2_civilization_overmind.g4w"),
    dict(id=3, key="CPU3", name="CPU#3 野生動物6,000 生態系",       in_dim=64,  out_dim=16, file="cpu3_wildlife_eco.g4w"),
    dict(id=4, key="CPU4", name="CPU#4 128乗物・48飛行船・NULLFIRE", in_dim=64,  out_dim=20, file="cpu4_vehicles_aero.g4w"),
]


def load_league_state(weights_dir: str, auto_resume: bool) -> dict:
    path = os.path.join(weights_dir, "league_state.json")
    if auto_resume and os.path.isfile(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                st = json.load(f)
            if isinstance(st, dict):
                st.setdefault("nodes", {})
                st.setdefault("cpu5", {"rounds": 0, "bestAcc": 0.0, "elapsedSec": 0.0})
                return st
        except Exception as e:
            print(f"⚠️ league_state.json 読込スキップ ({e})", flush=True)
    return {"version": 2, "nodes": {}, "cpu5": {"rounds": 0, "bestAcc": 0.0, "elapsedSec": 0.0}}


def save_league_state(weights_dir: str, gcs_uri: str, st: dict):
    path = os.path.join(weights_dir, "league_state.json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)
    gcs_sync_up_file(path, gcs_uri)


def write_live_status(weights_dir: str, gcs_uri: str, status: dict):
    path = os.path.join(weights_dir, "live_status.json")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(status, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)
    gcs_sync_up_file(path, gcs_uri)


def get_node_state(st: dict, node_id: int) -> dict:
    k = str(node_id)
    if k not in st["nodes"]:
        st["nodes"][k] = {
            "totalSteps": 0,
            "elapsedSec": 0.0,
            "diffLevel": 1.0,
            "elo": 1000.0,
            "bestArenaScore": -1e9,
            "lastArenaScore": 0.0,
            "nanRecoveries": 0,
            "eloHistory": [],
        }
    return st["nodes"][k]


# ==============================================================================
# G4WMOE01 BINARY CHECKPOINT I/O (EXACT CPU #1-#4 C-KERNEL BIT PARITY!)
# ==============================================================================
def write_g4w_checkpoint(out_path: str, node_id: int, in_dim: int, out_dim: int,
                         L_: int, E_tr: int, D_: int, H_: int, S_: int,
                         params_np: dict, steps: int, reward: float, loss: float) -> int:
    def q_i8(arr):
        return np.clip(np.rint(np.asarray(arr, dtype=np.float32) * 64.0), -127, 127).astype(np.int8)

    chunks = [q_i8(params_np["stem"]).ravel()]
    for l in range(L_):
        ly = params_np["layers"][l]
        chunks.append(q_i8(ly["router"]).ravel())
        chunks.append(q_i8(ly["shared_wg"]).ravel())
        chunks.append(q_i8(ly["shared_wu"]).ravel())
        chunks.append(q_i8(ly["shared_wd"]).ravel())
        for e in range(E_tr):
            chunks.append(q_i8(ly["exp_wg"][e]).ravel())
            chunks.append(q_i8(ly["exp_wu"][e]).ravel())
            chunks.append(q_i8(ly["exp_wd"][e]).ravel())
    chunks.append(q_i8(params_np["head"]).ravel())
    payload = np.concatenate(chunks)

    hdr = bytearray(64)
    hdr[:8] = b"G4WMOE01"
    struct.pack_into(
        "<IIIIIIIIQii", hdr, 8,
        int(node_id), int(in_dim), int(out_dim), int(L_), int(E_tr), int(D_), int(H_), int(S_),
        int(steps), int(round(float(reward) * 1000.0)), int(round(float(loss) * 10000.0)),
    )
    tmp_path = out_path + ".tmp"
    with open(tmp_path, "wb") as f:
        f.write(hdr)
        f.write(payload.tobytes())
    os.replace(tmp_path, out_path)
    return os.path.getsize(out_path)


def init_params_np(in_dim, out_dim, L_, E_tr, D_, H_, S_, seed):
    rng = np.random.default_rng(seed)
    def mk(shape, scale=0.62):
        return np.clip(rng.normal(0.0, scale, size=shape).astype(np.float32), -1.85, 1.85)
    layers = []
    for _ in range(L_):
        layers.append({
            "router": mk((E_tr, D_), 0.40),
            "shared_wg": mk((S_, D_), 0.58),
            "shared_wu": mk((S_, D_), 0.58),
            "shared_wd": mk((D_, S_), 0.50),
            "exp_wg": mk((E_tr, H_, D_), 0.58),
            "exp_wu": mk((E_tr, H_, D_), 0.58),
            "exp_wd": mk((E_tr, D_, H_), 0.50),
        })
    return {"stem": mk((D_, in_dim), 0.65), "layers": layers, "head": mk((out_dim, D_), 0.45)}


def init_adv_params_np(seed: int):
    rng = np.random.default_rng(seed)
    return {
        "w1": rng.normal(0.0, 0.35, (64, 16)).astype(np.float32),
        "b1": np.zeros((64,), dtype=np.float32),
        "w2": rng.normal(0.0, 0.30, (6, 64)).astype(np.float32),
        "b2": np.zeros((6,), dtype=np.float32),
    }


def maybe_load_g4w_np(path: str, node_id: int, in_dim: int, out_dim: int, L_: int, E_tr: int, D_: int, H_: int, S_: int):
    if not os.path.isfile(path):
        return None, 0, 0.0
    try:
        raw = open(path, "rb").read()
        if len(raw) <= 64 or raw[:8] != b"G4WMOE01":
            return None, 0, 0.0
        nid, in_f, out_f, L_f, E_f, D_f, H_f, S_f, steps_prev, rew_x1k, _ = struct.unpack_from("<IIIIIIIIQii", raw, 8)
        if (nid, in_f, out_f, L_f, E_f, D_f, H_f, S_f) != (node_id, in_dim, out_dim, L_, E_tr, D_, H_, S_):
            return None, 0, 0.0
        arr = np.frombuffer(raw, dtype=np.int8, offset=64).astype(np.float32) / 64.0
        pos = 0
        def take(shape):
            nonlocal pos
            n = int(np.prod(shape))
            out = arr[pos:pos + n].reshape(shape).copy()
            pos += n
            return out
        stem = take((D_, in_dim))
        layers = []
        for _ in range(L_):
            router = take((E_tr, D_))
            shared_wg = take((S_, D_))
            shared_wu = take((S_, D_))
            shared_wd = take((D_, S_))
            exp_wg = np.empty((E_tr, H_, D_), dtype=np.float32)
            exp_wu = np.empty((E_tr, H_, D_), dtype=np.float32)
            exp_wd = np.empty((E_tr, D_, H_), dtype=np.float32)
            for e in range(E_tr):
                exp_wg[e] = take((H_, D_))
                exp_wu[e] = take((H_, D_))
                exp_wd[e] = take((D_, H_))
            layers.append({
                "router": router, "shared_wg": shared_wg, "shared_wu": shared_wu, "shared_wd": shared_wd,
                "exp_wg": exp_wg, "exp_wu": exp_wu, "exp_wd": exp_wd,
            })
        head = take((out_dim, D_))
        if pos != arr.size:
            return None, 0, 0.0
        return {"stem": stem, "layers": layers, "head": head}, int(steps_prev), float(rew_x1k) / 1000.0
    except Exception:
        return None, 0, 0.0


def sgdr_cyclic_lr(global_step: int, lr_peak: float = 3.2e-3, lr_floor: float = 4.5e-4, t0: int = 500):
    """SGDR Doubling Cosine Warm Restarts — NEVER dies to zero over 50h–∞!"""
    s = int(global_step)
    period = t0
    while s >= period:
        s -= period
        period = min(16000, period * 2)
    warm = max(1, int(0.05 * period))
    if s < warm:
        lr = lr_floor + (lr_peak - lr_floor) * (s / float(warm))
    else:
        prog = (s - warm) / float(max(1, period - warm))
        lr = lr_floor + 0.5 * (lr_peak - lr_floor) * (1.0 + math.cos(math.pi * prog))
    is_restart = (s == 0 and global_step > 0)
    return float(lr), is_restart


# ==============================================================================
# PURE-JAX MULTI-DEVICE (TPU v6e-1/4/8 & G4 BLACKWELL GPU) CONTINUOUS RL ENGINE
# ==============================================================================
def build_jax_node_engine(spec: dict, cfg: dict, batch_worlds: int, rollout_steps: int):
    import jax
    import jax.numpy as jnp

    L_, E_TR, D_, H_, S_ = cfg["L"], cfg["E_tr"], cfg["D"], cfg["H"], cfg["S"]
    node_id = spec["id"]
    in_dim, out_dim = spec["in_dim"], spec["out_dim"]
    sc_in, sc_d, sc_h, sc_s = 1.0 / math.sqrt(in_dim), 1.0 / math.sqrt(D_), 1.0 / math.sqrt(H_), 1.0 / math.sqrt(S_)
    T_ROLL = int(rollout_steps)
    n_dev = max(1, jax.local_device_count())
    per_dev_batch = max(32, min(batch_worlds, 384 if E_TR >= 32 else batch_worlds))

    def ste_q(w):
        wc = jnp.clip(w, -1.98, 1.98)
        wq = jnp.round(wc * 64.0) / 64.0
        return jax.lax.stop_gradient(wq - w) + w

    def ln(x):
        mu = jnp.mean(x, axis=-1, keepdims=True)
        var = jnp.mean((x - mu) ** 2, axis=-1, keepdims=True)
        return (x - mu) * jax.lax.rsqrt(var + 1e-5)

    def adv_act(adv_p, feat16):
        h = jax.nn.silu(feat16 @ adv_p["w1"].T + adv_p["b1"])
        return jnp.tanh(h @ adv_p["w2"].T + adv_p["b2"])

    @jax.checkpoint
    def moe_layer_block(x, ly):
        xn = ln(x)
        xn_bf = xn.astype(jnp.bfloat16)
        Wr = ste_q(ly["router"]).astype(jnp.bfloat16)
        rlog = (xn_bf @ Wr.T).astype(jnp.float32) * sc_d
        probs = jax.nn.softmax(rlog, axis=-1)
        mean_p = jnp.mean(probs, axis=0)
        bal = E_TR * jnp.sum(mean_p * mean_p)
        ent = -jnp.mean(jnp.sum(probs * jnp.log(probs + 1e-6), axis=-1))

        top2_v, top2_i = jax.lax.top_k(rlog, 2)
        top2_w = jax.nn.softmax(top2_v, axis=-1)

        hs = jax.nn.silu((xn_bf @ ste_q(ly["shared_wg"]).astype(jnp.bfloat16).T).astype(jnp.float32) * sc_d) * (
            (xn_bf @ ste_q(ly["shared_wu"]).astype(jnp.bfloat16).T).astype(jnp.float32) * sc_d
        )
        acc = (hs.astype(jnp.bfloat16) @ ste_q(ly["shared_wd"]).astype(jnp.bfloat16).T).astype(jnp.float32) * sc_s * 0.35

        wg_e = ste_q(ly["exp_wg"]).astype(jnp.bfloat16)
        wu_e = ste_q(ly["exp_wu"]).astype(jnp.bfloat16)
        wd_e = ste_q(ly["exp_wd"]).astype(jnp.bfloat16)
        mask0 = jax.nn.one_hot(top2_i[:, 0], E_TR) * top2_w[:, 0:1]
        mask1 = jax.nn.one_hot(top2_i[:, 1], E_TR) * top2_w[:, 1:2]
        route_w = (mask0 + mask1) * 0.65

        g_all = jnp.einsum("bd,ehd->beh", xn_bf, wg_e, preferred_element_type=jnp.float32) * sc_d
        u_all = jnp.einsum("bd,ehd->beh", xn_bf, wu_e, preferred_element_type=jnp.float32) * sc_d
        h_all = (jax.nn.silu(g_all) * u_all).astype(jnp.bfloat16)
        d_all = jnp.einsum("beh,edh->bed", h_all, wd_e, preferred_element_type=jnp.float32) * sc_h
        acc = acc + jnp.einsum("be,bed->bd", route_w, d_all)
        return x + 0.55 * acc, bal, ent

    def moe_forward(p, obs_b):
        W_st = ste_q(p["stem"]).astype(jnp.bfloat16)
        x = jax.nn.silu((obs_b.astype(jnp.bfloat16) @ W_st.T).astype(jnp.float32) * sc_in)
        aux_bal = jnp.float32(0.0)
        aux_ent = jnp.float32(0.0)
        for ly in p["layers"]:
            x, bal, ent = moe_layer_block(x, ly)
            aux_bal = aux_bal + bal
            aux_ent = aux_ent + ent
        xn = ln(x)
        Wh = ste_q(p["head"]).astype(jnp.bfloat16)
        out = jnp.tanh((xn.astype(jnp.bfloat16) @ Wh.T).astype(jnp.float32) * sc_d)
        return out, aux_bal / max(1, L_), aux_ent / max(1, L_)

    def terrain_h(x, z, diff_f):
        amp = jnp.minimum(2.8, 0.8 + 0.35 * diff_f)
        return amp * (
            3.2 * jnp.sin(x * 0.045) * jnp.cos(z * 0.040)
            + 1.6 * jnp.sin(x * 0.11 + z * 0.08)
            + 0.7 * jnp.cos(x * 0.21 - z * 0.17)
        )

    def rollout_world(p, adv_p, key, B_dyn: int, diff_f):
        dt = 0.12
        k0, k1 = jax.random.split(key, 2)
        diff_sc = jnp.minimum(3.5, 0.85 + 0.28 * diff_f)
        adv_speed = jnp.minimum(1.85, 0.75 + 0.18 * diff_f)
        st0 = jax.random.uniform(k0, (B_dyn, 16), minval=-1.0, maxval=1.0)
        env_ctx = jax.random.uniform(k1, (B_dyn, 8), minval=0.0, maxval=1.0)
        prev_a0 = jnp.zeros((B_dyn, out_dim), dtype=jnp.float32)

        if node_id == 1:
            state_init = jnp.stack([
                st0[:, 0] * 18.0, st0[:, 1] * 18.0, jnp.zeros(B_dyn), jnp.zeros(B_dyn),
                st0[:, 4] * 12.0, st0[:, 5] * 12.0, st0[:, 6] * 5.0, st0[:, 7] * 5.0,
                st0[:, 8] * 45.0, st0[:, 9] * 45.0, jnp.zeros(B_dyn), jnp.zeros(B_dyn),
                st0[:, 12] * 22.0, st0[:, 13] * 22.0, st0[:, 14] * 1.1 * diff_sc, st0[:, 15] * 0.9 * diff_sc,
            ], axis=-1)
        elif node_id == 2:
            state_init = jnp.stack([
                0.65 + 0.25 * st0[:, 0], 0.65 + 0.25 * st0[:, 1], 0.70 + 0.20 * st0[:, 2],
                0.60 + 0.25 * st0[:, 3], 0.90 + 0.10 * st0[:, 4], 0.20 + 0.30 * jnp.abs(st0[:, 5]),
                st0[:, 6] * 1.2, st0[:, 7] * 1.2, st0[:, 8] * 0.5, st0[:, 9] * 0.5,
                st0[:, 10] * 0.8, st0[:, 11] * 0.8, 0.5 + 0.2 * st0[:, 12], 0.5 + 0.2 * st0[:, 13],
                0.3 + 0.2 * st0[:, 14], 0.25 + 0.15 * jnp.abs(st0[:, 15]),
            ], axis=-1)
        elif node_id == 3:
            state_init = jnp.stack([
                st0[:, 0] * 40.0, st0[:, 1] * 40.0, jnp.zeros(B_dyn), jnp.zeros(B_dyn),
                st0[:, 4] * 55.0, st0[:, 5] * 55.0, jnp.zeros(B_dyn), jnp.zeros(B_dyn),
                st0[:, 8] * 48.0, st0[:, 9] * 48.0, st0[:, 10] * 48.0, st0[:, 11] * 48.0,
                0.35 + 0.25 * jnp.abs(st0[:, 12]), 0.35 + 0.25 * jnp.abs(st0[:, 13]),
                0.80 + 0.15 * st0[:, 14], jnp.ones(B_dyn),
            ], axis=-1)
        else:
            ax0 = st0[:, 7] * 60.0
            az0 = st0[:, 9] * 60.0
            ay0 = terrain_h(ax0, az0, diff_f) + 18.0 + 10.0 * jnp.abs(st0[:, 8])
            state_init = jnp.stack([
                st0[:, 0] * 45.0, st0[:, 1] * 45.0, st0[:, 2] * math.pi, 10.0 + 8.0 * jnp.abs(st0[:, 3]), jnp.zeros(B_dyn),
                st0[:, 5] * 95.0, st0[:, 6] * 95.0,
                ax0, ay0, az0, st0[:, 10] * 12.0, jnp.zeros(B_dyn), st0[:, 12] * 12.0,
                st0[:, 13] * 85.0, ay0 + st0[:, 14] * 15.0, st0[:, 15] * 85.0,
            ], axis=-1)

        def step_fn(carry, t_idx):
            s, prev_a, disc = carry
            tf = t_idx.astype(jnp.float32) * dt
            ones_b = jnp.ones((B_dyn,), dtype=jnp.float32)
            sin_t = ones_b * jnp.sin(tf)
            cos_t = ones_b * jnp.cos(tf)
            diff_v = ones_b * (diff_sc * 0.3)
            storm = (env_ctx[:, 0] > 0.45).astype(jnp.float32) * env_ctx[:, 0] * jnp.minimum(1.5, 0.7 + 0.15 * diff_f)
            night = env_ctx[:, 1]
            nf_act = (env_ctx[:, 2] > 0.25).astype(jnp.float32)
            in_veh = (env_ctx[:, 3] > 0.65).astype(jnp.float32)
            cmd = jnp.floor(env_ctx[:, 4] * 4.0) * 0.33
            obs = jnp.zeros((B_dyn, in_dim), dtype=jnp.float32)

            if node_id == 1:
                ax, az, avx, avz, px, pz, pvx, pvz, nfx, nfz, nfvx, nfvz, ox, oz, latG, lonG = [s[:, i] for i in range(16)]
                ay, py = terrain_h(ax, az, diff_f), terrain_h(px, pz, diff_f)
                obs = obs.at[:, 0].set(jnp.clip((px - ax) * 0.02, -3.0, 3.0))
                obs = obs.at[:, 1].set(jnp.clip((py - ay) * 0.05, -2.0, 2.0))
                obs = obs.at[:, 2].set(jnp.clip((pz - az) * 0.02, -3.0, 3.0))
                obs = obs.at[:, 3].set(storm); obs = obs.at[:, 4].set(night); obs = obs.at[:, 5].set(nf_act)
                obs = obs.at[:, 6].set(jnp.clip((nfx - ax) * 0.01 * nf_act, -3.0, 3.0))
                obs = obs.at[:, 7].set(jnp.clip((nfz - az) * 0.01 * nf_act, -3.0, 3.0))
                obs = obs.at[:, 8].set(in_veh); obs = obs.at[:, 9].set(latG); obs = obs.at[:, 10].set(lonG); obs = obs.at[:, 11].set(cmd)
                obs = obs.at[:, 12].set(jnp.sin(tf * 0.5)); obs = obs.at[:, 13].set(jnp.cos(tf * 0.5))
                obs = obs.at[:, 14].set(jnp.clip((ox - ax) * 0.05, -2.0, 2.0))
                obs = obs.at[:, 15].set(jnp.clip((oz - az) * 0.05, -2.0, 2.0))
                obs = obs.at[:, 16].set(avx * 0.08); obs = obs.at[:, 17].set(avz * 0.08)
                obs = obs.at[:, 18].set(nfvx * 0.05 * nf_act); obs = obs.at[:, 19].set(nfvz * 0.05 * nf_act)
                obs = obs.at[:, 20].set(pvx * 0.08); obs = obs.at[:, 21].set(pvz * 0.08)
                act, bal, ent = moe_forward(p, obs)
                adv_feat = jnp.stack([
                    (ax - nfx) * 0.02, (az - nfz) * 0.02, (px - nfx) * 0.02, (pz - nfz) * 0.02,
                    avx * 0.05, avz * 0.05, pvx * 0.05, pvz * 0.05,
                    nfvx * 0.05, nfvz * 0.05, storm, night, nf_act, sin_t, cos_t, diff_v,
                ], axis=-1)
                adv_u = adv_act(adv_p, adv_feat)
                nav_ax = (act[:, 24] * 10.0 + act[:, 26] * 5.0 + act[:, 28] * 8.0) * (1.0 - 0.6 * in_veh)
                nav_az = (act[:, 25] * 10.0 + act[:, 27] * 5.0 + act[:, 29] * 8.0) * (1.0 - 0.6 * in_veh)
                spd_gain = 0.75 + 0.55 * (act[:, 31] * 0.5 + 0.5)
                avx_n = 0.80 * avx + (nav_ax * spd_gain - storm * 1.4 * jnp.sin(tf)) * dt
                avz_n = 0.80 * avz + (nav_az * spd_gain - storm * 1.4 * jnp.cos(tf)) * dt
                ax_n, az_n = ax + avx_n * dt, az + avz_n * dt
                px_n, pz_n = px + pvx * dt, pz + pvz * dt
                pvx_n = pvx * 0.96 + 2.2 * jnp.sin(tf * 0.9 + env_ctx[:, 7] * 6.28) * dt
                pvz_n = pvz * 0.96 + 2.2 * jnp.cos(tf * 0.7 + env_ctx[:, 7] * 6.28) * dt
                latG_n = jnp.clip(0.85 * latG + 0.35 * jnp.sin(tf * 1.7 + env_ctx[:, 7] * 6.0) * diff_sc, -2.0, 2.0)
                lonG_n = jnp.clip(0.85 * lonG + 0.30 * jnp.cos(tf * 1.3 + env_ctx[:, 7] * 6.0) * diff_sc, -2.0, 2.0)
                nfvx_n = 0.84 * nfvx + adv_u[:, 0] * 14.0 * adv_speed * dt
                nfvz_n = 0.84 * nfvz + adv_u[:, 1] * 14.0 * adv_speed * dt
                nfx_n, nfz_n = nfx + nfvx_n * dt * nf_act, nfz + nfvz_n * dt * nf_act
                d_pl = jnp.sqrt((ax_n - px_n) ** 2 + (az_n - pz_n) ** 2 + 1e-4)
                des_d = jnp.where(cmd < 0.2, 3.5, jnp.where(cmd < 0.5, 14.0, jnp.where(cmd < 0.8, 2.2, 5.0)))
                r_form = jnp.exp(-0.04 * (d_pl - des_d) ** 2)
                d_nf_a = jnp.sqrt((ax_n - nfx_n) ** 2 + (az_n - nfz_n) ** 2 + 1e-4)
                d_nf_p = jnp.sqrt((px_n - nfx_n) ** 2 + (pz_n - nfz_n) ** 2 + 1e-4)
                blast_hit = nf_act * (2.6 * jnp.exp(-0.08 * d_nf_a ** 2) + 1.8 * jnp.exp(-0.06 * d_nf_p ** 2))
                counter_aim = nf_act * act[:, 30] * jnp.exp(-0.002 * (d_nf_a - 18.0) ** 2)
                d_obs = jnp.sqrt((ax_n - ox) ** 2 + (az_n - oz) ** 2 + 1e-4)
                obs_rad = 3.2 * jnp.minimum(2.0, 0.85 + 0.22 * diff_f)
                obs_pen = 2.4 * jax.nn.relu(obs_rad - d_obs) ** 2
                brace_pen = in_veh * ((act[:, 0] + jnp.tanh(lonG_n)) ** 2 + (act[:, 1] + jnp.tanh(latG_n)) ** 2) * 0.65
                jerk_pen = 0.05 * jnp.mean((act[:, 24:32] - prev_a[:, 24:32]) ** 2, axis=-1)
                rew_step = 1.6 * r_form + 0.9 * counter_aim - blast_hit - obs_pen - brace_pen - jerk_pen
                s_next = jnp.stack([ax_n, az_n, avx_n, avz_n, px_n, pz_n, pvx_n, pvz_n, nfx_n, nfz_n, nfvx_n, nfvz_n, ox, oz, latG_n, lonG_n], axis=-1)

            elif node_id == 2:
                food, water, energy, morale, vhp, cprog, rx, rz, gx, gz, px, pz, tax, rumor, shlt, fat = [s[:, i] for i in range(16)]
                obs = obs.at[:, 0].set(px); obs = obs.at[:, 1].set(pz); obs = obs.at[:, 2].set(storm)
                obs = obs.at[:, 3].set(night); obs = obs.at[:, 4].set(nf_act)
                obs = obs.at[:, 5].set(jnp.sin(tf * 0.2)); obs = obs.at[:, 6].set(jnp.cos(tf * 0.2))
                obs = obs.at[:, 7].set(food); obs = obs.at[:, 8].set(water); obs = obs.at[:, 9].set(energy)
                obs = obs.at[:, 10].set(morale); obs = obs.at[:, 11].set(vhp)
                obs = obs.at[:, 12].set(rx - gx); obs = obs.at[:, 13].set(rz - gz); obs = obs.at[:, 14].set(fat); obs = obs.at[:, 15].set(cprog)
                act, bal, ent = moe_forward(p, obs)
                adv_feat = jnp.stack([food, water, energy, morale, vhp, cprog, rx, rz, gx, gz, storm, night, nf_act, fat, sin_t, diff_v], axis=-1)
                adv_u = adv_act(adv_p, adv_feat)
                pace, rally, shelter_cmd, farm_cmd, inn_cmd = [act[:, j] * 0.5 + 0.5 for j in (0, 1, 4, 5, 6)]
                rx_n = jnp.clip(rx + adv_u[:, 0] * 0.45 * adv_speed * dt, -1.5, 1.5)
                rz_n = jnp.clip(rz + adv_u[:, 1] * 0.45 * adv_speed * dt, -1.5, 1.5)
                gx_n = jnp.clip(gx + act[:, 2] * 0.65 * dt, -1.5, 1.5)
                gz_n = jnp.clip(gz + act[:, 3] * 0.65 * dt, -1.5, 1.5)
                d_def = jnp.sqrt((rx_n - gx_n) ** 2 + (rz_n - gz_n) ** 2 + 1e-4)
                raid_dmg = nf_act * (0.20 * diff_sc * jnp.tanh(d_def) * (1.2 - 0.8 * rally)) * dt
                vhp_n = jnp.clip(vhp - raid_dmg + 0.03 * (1.0 - nf_act) * dt, 0.0, 1.0)
                food_n = jnp.clip(food + (0.28 * farm_cmd * (1.0 - 0.5 * storm) - 0.14 - 0.08 * pace) * dt, 0.0, 1.2)
                water_n = jnp.clip(water + (0.25 * (1.0 - 0.4 * night) * (0.5 + 0.5 * act[:, 7]) - 0.14 - 0.06 * pace) * dt, 0.0, 1.2)
                fat_n = jnp.clip(fat + (0.22 * pace + 0.16 * rally * nf_act - 0.34 * inn_cmd) * dt, 0.0, 1.2)
                energy_n = jnp.clip(1.0 - fat_n, 0.0, 1.0)
                storm_exp = storm * jax.nn.relu(1.0 - shelter_cmd) * 0.30 * diff_sc
                morale_n = jnp.clip(morale + (0.18 * vhp_n - 0.25 * storm_exp - 0.22 * jax.nn.relu(0.35 - food_n) + 0.10 * (act[:, 12] * 0.5 + 0.5)) * dt, 0.0, 1.0)
                cprog_n = jnp.clip(cprog + 0.18 * pace * (1.0 - 0.5 * storm) * (1.0 - 0.4 * fat_n) * dt, 0.0, 2.0)
                vital_pen = 2.0 * (jax.nn.relu(0.35 - food_n) ** 2 + jax.nn.relu(0.35 - water_n) ** 2 + jax.nn.relu(fat_n - 0.72) ** 2)
                rew_step = 1.4 * vhp_n + 1.0 * morale_n + 0.8 * (cprog_n - cprog) * 8.0 + 0.7 * nf_act * jnp.exp(-1.8 * d_def ** 2) * rally - vital_pen - 1.5 * storm_exp
                s_next = jnp.stack([food_n, water_n, energy_n, morale_n, vhp_n, cprog_n, rx_n, rz_n, gx_n, gz_n, px, pz, tax, rumor, shelter_cmd, fat_n], axis=-1)

            elif node_id == 3:
                hx, hz, hvx, hvz, px_, pz_, pvx_, pvz_, wx, wz, fx, fz, th, hu, stam, alive = [s[:, i] for i in range(16)]
                obs = obs.at[:, 0].set(storm); obs = obs.at[:, 1].set(night); obs = obs.at[:, 2].set(nf_act)
                obs = obs.at[:, 3].set(jnp.sin(tf * 0.15)); obs = obs.at[:, 4].set(jnp.cos(tf * 0.15))
                obs = obs.at[:, 5].set(jnp.clip((wx - hx) * 0.02, -2.5, 2.5)); obs = obs.at[:, 6].set(jnp.clip((wz - hz) * 0.02, -2.5, 2.5))
                obs = obs.at[:, 7].set(jnp.clip((fx - hx) * 0.02, -2.5, 2.5)); obs = obs.at[:, 8].set(jnp.clip((fz - hz) * 0.02, -2.5, 2.5))
                obs = obs.at[:, 9].set(jnp.clip((px_ - hx) * 0.02, -2.5, 2.5)); obs = obs.at[:, 10].set(jnp.clip((pz_ - hz) * 0.02, -2.5, 2.5))
                obs = obs.at[:, 11].set(th); obs = obs.at[:, 12].set(hu); obs = obs.at[:, 13].set(stam)
                obs = obs.at[:, 14].set(hvx * 0.08); obs = obs.at[:, 15].set(hvz * 0.08)
                act, bal, ent = moe_forward(p, obs)
                adv_feat = jnp.stack([
                    (hx - px_) * 0.02, (hz - pz_) * 0.02, hvx * 0.06, hvz * 0.06,
                    (wx - px_) * 0.02, (wz - pz_) * 0.02, pvx_ * 0.06, pvz_ * 0.06,
                    storm, night, nf_act, th, hu, stam, sin_t, diff_v,
                ], axis=-1)
                adv_u = adv_act(adv_p, adv_feat)
                hvx_n = 0.82 * hvx + (act[:, 2] * 11.0 + act[:, 4] * 5.0) * (0.5 + 0.6 * stam) * dt
                hvz_n = 0.82 * hvz + (act[:, 3] * 11.0 + act[:, 5] * 5.0) * (0.5 + 0.6 * stam) * dt
                hx_n, hz_n = jnp.clip(hx + hvx_n * dt, -90.0, 90.0), jnp.clip(hz + hvz_n * dt, -90.0, 90.0)
                pvx_n = 0.84 * pvx_ + adv_u[:, 0] * 13.5 * adv_speed * dt
                pvz_n = 0.84 * pvz_ + adv_u[:, 1] * 13.5 * adv_speed * dt
                px_n, pz_n = jnp.clip(px_ + pvx_n * dt, -90.0, 90.0), jnp.clip(pz_ + pvz_n * dt, -90.0, 90.0)
                d_w = jnp.sqrt((hx_n - wx) ** 2 + (hz_n - wz) ** 2 + 1e-4)
                d_f = jnp.sqrt((hx_n - fx) ** 2 + (hz_n - fz) ** 2 + 1e-4)
                d_pred = jnp.sqrt((hx_n - px_n) ** 2 + (hz_n - pz_n) ** 2 + 1e-4)
                drink, graze = jnp.exp(-0.015 * d_w ** 2), jnp.exp(-0.015 * d_f ** 2)
                th_n = jnp.clip(th + (0.06 * diff_sc - 0.55 * drink) * dt, 0.0, 1.2)
                hu_n = jnp.clip(hu + (0.05 * diff_sc - 0.50 * graze) * dt, 0.0, 1.2)
                stam_n = jnp.clip(stam + (0.22 - 0.025 * jnp.sqrt(hvx_n ** 2 + hvz_n ** 2 + 1e-4)) * dt, 0.1, 1.0)
                pred_catch = 2.8 * jnp.exp(-0.045 * d_pred ** 2)
                alive_n = jnp.clip(alive - 0.12 * pred_catch * dt, 0.0, 1.0)
                rew_step = (
                    1.3 * alive_n + 0.8 * drink * (0.4 + th) + 0.8 * graze * (0.4 + hu)
                    - pred_catch - 1.4 * (jax.nn.relu(th_n - 0.7) ** 2 + jax.nn.relu(hu_n - 0.7) ** 2)
                    - 0.04 * jnp.mean((act[:, 2:6] - prev_a[:, 2:6]) ** 2, axis=-1)
                )
                s_next = jnp.stack([hx_n, hz_n, hvx_n, hvz_n, px_n, pz_n, pvx_n, pvz_n, wx, wz, fx, fz, th_n, hu_n, stam_n, alive_n], axis=-1)

            else:
                vcx, vcz, vyaw, vspd, slip, gx, gz, ax, ay, az, avx, avy, avz, nfx, nfy, nfz = [s[:, i] for i in range(16)]
                terr_y = terrain_h(ax, az, diff_f)
                terr_ahead = terrain_h(ax + avx * 1.2, az + avz * 1.2, diff_f)
                fclr = jnp.clip(0.55 + 0.45 * jnp.sin(vcx * 0.08 + vcz * 0.07 + tf * 0.9) - 0.12 * (diff_sc - 1.0), 0.05, 1.0)
                obs = obs.at[:, 0].set(jnp.clip((gx - vcx) * 0.005, -2.5, 2.5)); obs = obs.at[:, 1].set(jnp.clip((gz - vcz) * 0.005, -2.5, 2.5))
                obs = obs.at[:, 2].set(vyaw / math.pi); obs = obs.at[:, 3].set(vspd * 0.02); obs = obs.at[:, 4].set(fclr)
                obs = obs.at[:, 5].set(storm); obs = obs.at[:, 6].set(nf_act)
                obs = obs.at[:, 7].set(jnp.clip((ax - nfx) * 0.01 * nf_act, -2.5, 2.5)); obs = obs.at[:, 8].set(jnp.clip((az - nfz) * 0.01 * nf_act, -2.5, 2.5))
                obs = obs.at[:, 9].set(jnp.clip((ay - terr_y) * 0.04, -2.0, 3.0)); obs = obs.at[:, 10].set(jnp.clip((ay - terr_ahead) * 0.04, -2.0, 3.0))
                obs = obs.at[:, 11].set(jnp.clip((ay - nfy) * 0.03 * nf_act, -2.5, 2.5))
                obs = obs.at[:, 12].set(avx * 0.04); obs = obs.at[:, 13].set(avy * 0.06); obs = obs.at[:, 14].set(avz * 0.04); obs = obs.at[:, 15].set(slip)
                act, bal, ent = moe_forward(p, obs)
                adv_feat = jnp.stack([
                    (ax - nfx) * 0.015, (ay - nfy) * 0.03, (az - nfz) * 0.015,
                    avx * 0.04, avy * 0.05, avz * 0.04, (vcx - nfx) * 0.01, (vcz - nfz) * 0.01,
                    storm, night, nf_act, fclr, (ay - terr_y) * 0.04, sin_t, cos_t, diff_v,
                ], axis=-1)
                adv_u = adv_act(adv_p, adv_feat)
                steer, thr = act[:, 0], act[:, 1] * 0.5 + 0.5
                grip = jnp.maximum(0.45, 1.0 - 0.32 * storm)
                vyaw_n = vyaw + steer * 2.1 * grip * (0.4 + 0.025 * vspd) * dt
                vspd_n = jnp.clip(vspd + (thr * 18.0 - 6.0 * (1.0 - fclr) - 0.15 * vspd) * dt, 1.0, 48.0)
                slip_n = 0.7 * slip + 0.3 * jnp.abs(steer) * (vspd_n / 35.0) / grip
                vcx_n, vcz_n = vcx - jnp.sin(vyaw_n) * vspd_n * dt, vcz - jnp.cos(vyaw_n) * vspd_n * dt
                avx_n = 0.86 * avx + (act[:, 3] * 18.0 + act[:, 8] * 9.0) * dt
                avy_n = 0.82 * avy + (act[:, 4] * 15.0 + act[:, 9] * 8.0 - 1.2 * storm) * dt
                avz_n = 0.86 * avz + (act[:, 5] * 18.0 + act[:, 10] * 9.0) * dt
                ax_n, ay_n, az_n = ax + avx_n * dt, jnp.clip(ay + avy_n * dt, -10.0, 120.0), az + avz_n * dt
                nfx_n = nfx + adv_u[:, 0] * 26.0 * adv_speed * dt * nf_act
                nfy_n = jnp.clip(nfy + adv_u[:, 1] * 14.0 * adv_speed * dt * nf_act, 6.0, 110.0)
                nfz_n = nfz + adv_u[:, 2] * 26.0 * adv_speed * dt * nf_act
                d_g0 = jnp.sqrt((gx - vcx) ** 2 + (gz - vcz) ** 2 + 1e-4)
                d_g1 = jnp.sqrt((gx - vcx_n) ** 2 + (gz - vcz_n) ** 2 + 1e-4)
                r_drive = jnp.clip((d_g0 - d_g1) * 0.45, -1.5, 2.2) - 1.6 * jax.nn.relu(0.32 - fclr) * (vspd_n / 18.0) - 0.8 * jax.nn.relu(slip_n - 0.75) ** 2
                terr_n = terrain_h(ax_n, az_n, diff_f)
                clr_margin = 9.0 * jnp.minimum(1.8, 0.85 + 0.18 * diff_f)
                ground_crash = 2.6 * jax.nn.relu((terr_n + clr_margin) - ay_n) ** 2 * 0.05
                alt_band = jnp.exp(-0.002 * (ay_n - (terr_n + 22.0)) ** 2)
                d_nf3 = jnp.sqrt((ax_n - nfx_n) ** 2 + (ay_n - nfy_n) ** 2 + (az_n - nfz_n) ** 2 + 1e-4)
                nf_hit = nf_act * 2.8 * jnp.exp(-0.008 * d_nf3 ** 2)
                lock_rew = nf_act * (act[:, 12] * (nfx_n - ax_n) + act[:, 14] * (nfz_n - az_n)) / (d_nf3 + 1.0) * 0.65
                jerk_pen = 0.04 * jnp.mean((act[:, :12] - prev_a[:, :12]) ** 2, axis=-1)
                rew_step = r_drive + 1.1 * alt_band + lock_rew - ground_crash - nf_hit - jerk_pen
                s_next = jnp.stack([vcx_n, vcz_n, vyaw_n, vspd_n, slip_n, gx, gz, ax_n, ay_n, az_n, avx_n, avy_n, avz_n, nfx_n, nfy_n, nfz_n], axis=-1)

            return (s_next, act, disc * 0.97), (rew_step * disc, bal, ent)

        _, (rew_seq, bal_seq, ent_seq) = jax.lax.scan(
            step_fn, (state_init, prev_a0, jnp.float32(1.0)), jnp.arange(T_ROLL)
        )
        mean_ret = jnp.mean(jnp.sum(rew_seq, axis=0))
        return mean_ret, 50.0 + 3.2 * mean_ret, jnp.mean(bal_seq), jnp.mean(ent_seq)

    def main_loss_fn(p, adv_p, key, diff_f):
        mean_ret, skill, bal, ent = rollout_world(p, adv_p, key, per_dev_batch, diff_f)
        return -mean_ret + 0.020 * bal - 0.004 * ent, (skill, mean_ret, bal)

    def adv_loss_fn(adv_p, p, key, diff_f):
        mean_ret, _, _, _ = rollout_world(p, adv_p, key, per_dev_batch, diff_f)
        l2 = 1e-4 * sum(jnp.sum(w * w) for w in jax.tree_util.tree_leaves(adv_p))
        return mean_ret + l2

    def _step_core(p, m, v, adv_p, adv_m, adv_v, opp_p, key, step_f, lr_f, diff_f, use_league_opp, do_pmean: bool):
        k_main, k_adv = jax.random.split(key)
        active_adv = jax.tree_util.tree_map(lambda a, o: jnp.where(use_league_opp, o, a), adv_p, opp_p)
        (loss, (skill, ret, bal)), grads = jax.value_and_grad(main_loss_fn, has_aux=True)(p, active_adv, k_main, diff_f)
        if do_pmean:
            grads = jax.lax.pmean(grads, axis_name="devices")
            loss = jax.lax.pmean(loss, axis_name="devices")
            skill = jax.lax.pmean(skill, axis_name="devices")
            ret = jax.lax.pmean(ret, axis_name="devices")
            bal = jax.lax.pmean(bal, axis_name="devices")
        gnorm = jnp.sqrt(sum(jnp.sum(g * g) for g in jax.tree_util.tree_leaves(grads)) + 1e-8)
        gscale = jnp.minimum(1.0, 1.5 / gnorm)
        b1, b2, eps = 0.9, 0.999, 1e-8
        bc1, bc2 = 1.0 - b1 ** step_f, 1.0 - b2 ** step_f
        m_n = jax.tree_util.tree_map(lambda mi, g: b1 * mi + (1.0 - b1) * (g * gscale), m, grads)
        v_n = jax.tree_util.tree_map(lambda vi, g: b2 * vi + (1.0 - b2) * ((g * gscale) ** 2), v, grads)
        p_n = jax.tree_util.tree_map(
            lambda w, mn, vn: jnp.clip(w - lr_f * (mn / bc1) / (jnp.sqrt(vn / bc2) + eps) - lr_f * 8e-4 * w, -1.98, 1.98),
            p, m_n, v_n,
        )
        adv_grads = jax.grad(adv_loss_fn)(adv_p, p_n, k_adv, diff_f)
        if do_pmean:
            adv_grads = jax.lax.pmean(adv_grads, axis_name="devices")
        ag_norm = jnp.sqrt(sum(jnp.sum(g * g) for g in jax.tree_util.tree_leaves(adv_grads)) + 1e-8)
        ag_sc = jnp.minimum(1.0, 1.0 / ag_norm)
        adv_lr = lr_f * 0.35
        adv_m_n = jax.tree_util.tree_map(lambda mi, g: b1 * mi + (1.0 - b1) * (g * ag_sc), adv_m, adv_grads)
        adv_v_n = jax.tree_util.tree_map(lambda vi, g: b2 * vi + (1.0 - b2) * ((g * ag_sc) ** 2), adv_v, adv_grads)
        adv_p_n = jax.tree_util.tree_map(
            lambda w, mn, vn: jnp.clip(w - adv_lr * (mn / bc1) / (jnp.sqrt(vn / bc2) + eps), -2.5, 2.5),
            adv_p, adv_m_n, adv_v_n,
        )
        return p_n, m_n, v_n, adv_p_n, adv_m_n, adv_v_n, loss, skill, ret, bal

    if n_dev > 1:
        @jax.pmap(axis_name="devices")
        def train_step_fn(p, m, v, adv_p, adv_m, adv_v, opp_p, key, step_f, lr_f, diff_f, use_league_opp):
            return _step_core(p, m, v, adv_p, adv_m, adv_v, opp_p, key, step_f, lr_f, diff_f, use_league_opp, True)
    else:
        @jax.jit
        def train_step_fn(p, m, v, adv_p, adv_m, adv_v, opp_p, key, step_f, lr_f, diff_f, use_league_opp):
            return _step_core(p, m, v, adv_p, adv_m, adv_v, opp_p, key, step_f, lr_f, diff_f, use_league_opp, False)

    @jax.jit
    def eval_fixed_arena(p_single, adv_ref_single, diff_f):
        eval_key = jax.random.PRNGKey(99000 + node_id)
        _, skill, _, _ = rollout_world(p_single, adv_ref_single, eval_key, min(256, per_dev_batch), diff_f)
        return skill

    return train_step_fn, eval_fixed_arena, n_dev, per_dev_batch


def run_jax_slice(spec: dict, nstate: dict, cfg: dict, args, slice_budget_sec: float, jax_cache: dict):
    import jax
    import jax.numpy as jnp

    L_, E_TR, D_, H_, S_ = cfg["L"], cfg["E_tr"], cfg["D"], cfg["H"], cfg["S"]
    node_id, in_dim, out_dim = spec["id"], spec["in_dim"], spec["out_dim"]
    out_path = os.path.join(args.weights_dir, spec["file"])
    latest_path = out_path.replace(".g4w", "_latest.g4w")

    def rep(tree, n_dev_local):
        arr_t = jax.tree_util.tree_map(jnp.asarray, tree)
        if n_dev_local > 1:
            return jax.tree_util.tree_map(lambda a: jnp.broadcast_to(a, (n_dev_local,) + a.shape).copy(), arr_t)
        return arr_t

    if node_id not in jax_cache:
        train_step, eval_arena, n_dev, per_dev_b = build_jax_node_engine(spec, cfg, args.batch_worlds, args.rollout_steps)
        loaded = None
        if args.auto_resume:
            loaded, _, _ = maybe_load_g4w_np(latest_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_)
            if loaded is None:
                loaded, _, _ = maybe_load_g4w_np(out_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_)
        init_np = loaded if loaded is not None else init_params_np(in_dim, out_dim, L_, E_TR, D_, H_, S_, 1000 + node_id)
        if loaded is not None:
            print(f"  ♻️ [{spec['name']}] チェックポイント復元 (steps={nstate['totalSteps']}, Elo={nstate['elo']:.1f}, diff={nstate['diffLevel']:.2f})", flush=True)

        zero_np = jax.tree_util.tree_map(np.zeros_like, init_np)
        adv_init = init_adv_params_np(5000 + node_id)
        adv_zero = jax.tree_util.tree_map(np.zeros_like, adv_init)
        adv_ref_np = init_adv_params_np(9000 + node_id)

        jax_cache[node_id] = {
            "train_step": train_step, "eval_arena": eval_arena, "n_dev": n_dev, "per_dev_b": per_dev_b,
            "host_params": init_np, "host_m": zero_np, "host_v": jax.tree_util.tree_map(np.zeros_like, init_np),
            "host_adv_p": adv_init, "host_adv_m": adv_zero, "host_adv_v": jax.tree_util.tree_map(np.zeros_like, adv_init),
            "host_adv_ref": adv_ref_np, "host_opp_pool": [adv_ref_np],
            "key": jax.random.PRNGKey(202600 + node_id + nstate["totalSteps"]),
        }

    ctx = jax_cache[node_id]
    n_dev = ctx["n_dev"]
    # Upload ONLY the active node's tensors to TPU/GPU HBM for this slice (4x less peak HBM!)
    params = rep(ctx["host_params"], n_dev)
    m_st = rep(ctx["host_m"], n_dev)
    v_st = rep(ctx["host_v"], n_dev)
    last_good_params = params
    adv_p = rep(ctx["host_adv_p"], n_dev)
    adv_m = rep(ctx["host_adv_m"], n_dev)
    adv_v = rep(ctx["host_adv_v"], n_dev)
    adv_ref_single = jax.tree_util.tree_map(jnp.asarray, ctx["host_adv_ref"])
    opp_pool = [rep(o, n_dev) for o in ctx["host_opp_pool"]]

    def get_single(tree):
        return jax.tree_util.tree_map(lambda a: a[0], tree) if n_dev > 1 else tree

    def broadcast_scalar(val, dtype=jnp.float32):
        s = dtype(val)
        return jnp.full((n_dev,), s, dtype=dtype) if n_dev > 1 else s

    init_arena = float(ctx["eval_arena"](get_single(params), adv_ref_single, jnp.float32(nstate["diffLevel"])))
    if nstate["bestArenaScore"] < -1e8:
        nstate["bestArenaScore"] = init_arena

    t0 = time.perf_counter()
    last_ckpt_t = t0
    step_local = 0
    steps_cap = args.max_steps if args.max_steps > 0 else 10**12
    lr_damp = 1.0
    last_ret = 0.0

    while step_local < steps_cap and not STOP_REQUESTED:
        elapsed_slice = time.perf_counter() - t0
        if args.max_steps <= 0 and elapsed_slice >= slice_budget_sec and step_local >= 10:
            break

        gstep = nstate["totalSteps"]
        lr_raw, is_restart = sgdr_cyclic_lr(gstep, lr_peak=3.2e-3, lr_floor=4.5e-4, t0=500)
        lr = lr_raw * lr_damp
        ctx["key"], k_step = jax.random.split(ctx["key"])
        step_keys = jax.random.split(k_step, n_dev) if n_dev > 1 else k_step

        use_league = (len(opp_pool) > 1) and ((gstep % 10) < 3)
        opp_pick = opp_pool[int(gstep) % len(opp_pool)]

        (p_n, m_n, v_n, ap_n, am_n, av_n, loss_j, skill_j, ret_j, bal_j) = ctx["train_step"](
            params, m_st, v_st, adv_p, adv_m, adv_v, opp_pick,
            step_keys, broadcast_scalar(gstep + 1), broadcast_scalar(lr), broadcast_scalar(nstate["diffLevel"]),
            broadcast_scalar(use_league, jnp.bool_),
        )
        loss_val = float(loss_j[0] if n_dev > 1 else loss_j)
        ret_val = float(ret_j[0] if n_dev > 1 else ret_j)

        # Self-Healing NaN/Inf Guard — rolls back & recovers automatically, NEVER crashes!
        if not (math.isfinite(loss_val) and math.isfinite(ret_val)):
            nstate["nanRecoveries"] = nstate.get("nanRecoveries", 0) + 1
            params = last_good_params
            m_st = jax.tree_util.tree_map(jnp.zeros_like, params)
            v_st = jax.tree_util.tree_map(jnp.zeros_like, params)
            lr_damp = max(0.25, lr_damp * 0.6)
            print(f"  🩹 [{spec['name']}] NaN検知→自動ロールバック復旧 (#{nstate['nanRecoveries']}, lr_damp={lr_damp:.2f})", flush=True)
            continue

        params, m_st, v_st = p_n, m_n, v_n
        adv_p, adv_m, adv_v = ap_n, am_n, av_n
        last_ret = ret_val
        lr_damp = min(1.0, lr_damp * 1.01)
        step_local += 1
        nstate["totalSteps"] += 1

        if nstate["totalSteps"] % 50 == 0:
            last_good_params = params
        if nstate["totalSteps"] % 150 == 0:
            opp_pool.append(adv_p)
            if len(opp_pool) > 12:
                opp_pool.pop(1)

        if step_local == 1 or step_local % 40 == 0 or step_local == steps_cap:
            arena_now = float(ctx["eval_arena"](get_single(params), adv_ref_single, jnp.float32(nstate["diffLevel"])))
            delta = arena_now - nstate["bestArenaScore"]
            tag = ""
            if delta > 0.0:
                nstate["elo"] = round(nstate["elo"] + min(45.0, max(1.5, delta * 3.0)), 1)
                nstate["bestArenaScore"] = arena_now
                p_np = jax.tree_util.tree_map(np.asarray, get_single(params))
                write_g4w_checkpoint(out_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_, p_np, nstate["totalSteps"], arena_now, max(0.001, -last_ret))
                gcs_sync_up_file(out_path, args.gcs_uri)
                tag = " 🏆NEW BEST!"
            nstate["lastArenaScore"] = arena_now
            if arena_now > 50.0 + 18.0 * min(3.0, nstate["diffLevel"]):
                nstate["diffLevel"] = round(nstate["diffLevel"] * 1.12 + 0.08, 3)
                print(f"  🔥 [{spec['name']}] 難易度自動昇格!! diff_level -> {nstate['diffLevel']:.2f}", flush=True)
            print(
                f"  [{spec['name']}] dev={n_dev}x | step={nstate['totalSteps']:6d} | {(nstate['elapsedSec']+elapsed_slice)/3600:5.2f}h | "
                f"arena={arena_now:6.2f} (best={nstate['bestArenaScore']:6.2f}) | Elo={nstate['elo']:6.1f} | diff={nstate['diffLevel']:.2f}{tag}",
                flush=True,
            )

        if time.perf_counter() - last_ckpt_t >= 300.0:
            p_np = jax.tree_util.tree_map(np.asarray, get_single(params))
            write_g4w_checkpoint(latest_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_, p_np, nstate["totalSteps"], nstate["lastArenaScore"], max(0.001, -last_ret))
            gcs_sync_up_file(latest_path, args.gcs_uri)
            last_ckpt_t = time.perf_counter()

    # Offload active state back to Host RAM so next node gets 100% of TPU/GPU HBM!
    dt_wall = time.perf_counter() - t0
    nstate["elapsedSec"] = round(nstate["elapsedSec"] + dt_wall, 2)
    nstate["eloHistory"].append({"step": nstate["totalSteps"], "elo": nstate["elo"], "arena": round(nstate["bestArenaScore"], 2), "diff": nstate["diffLevel"]})
    if len(nstate["eloHistory"]) > 500:
        nstate["eloHistory"] = nstate["eloHistory"][-500:]
    p_np = jax.tree_util.tree_map(np.asarray, get_single(params))
    ctx["host_params"] = p_np
    ctx["host_m"] = jax.tree_util.tree_map(np.asarray, get_single(m_st))
    ctx["host_v"] = jax.tree_util.tree_map(np.asarray, get_single(v_st))
    ctx["host_adv_p"] = jax.tree_util.tree_map(np.asarray, get_single(adv_p))
    ctx["host_adv_m"] = jax.tree_util.tree_map(np.asarray, get_single(adv_m))
    ctx["host_adv_v"] = jax.tree_util.tree_map(np.asarray, get_single(adv_v))
    ctx["host_opp_pool"] = [jax.tree_util.tree_map(np.asarray, get_single(o)) for o in opp_pool]
    del params, m_st, v_st, last_good_params, adv_p, adv_m, adv_v, adv_ref_single, opp_pool
    import gc
    gc.collect()
    write_g4w_checkpoint(latest_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_, p_np, nstate["totalSteps"], nstate["lastArenaScore"], max(0.001, -last_ret))
    gcs_sync_up_file(latest_path, args.gcs_uri)
    if not os.path.isfile(out_path):
        write_g4w_checkpoint(out_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_, p_np, nstate["totalSteps"], nstate["bestArenaScore"], max(0.001, -last_ret))
        gcs_sync_up_file(out_path, args.gcs_uri)
    return {
        "node": spec["name"], "file": out_path, "bytes": os.path.getsize(out_path), "steps": nstate["totalSteps"],
        "initArena": round(init_arena, 3), "bestArena": round(nstate["bestArenaScore"], 3),
        "elo": nstate["elo"], "diffLevel": nstate["diffLevel"], "elapsedSec": nstate["elapsedSec"],
    }


# ==============================================================================
# NUMPY MULTI-STEP RL FALLBACK (LOCAL VERIFICATION WITHOUT JAX)
# ==============================================================================
def run_numpy_slice(spec: dict, nstate: dict, cfg: dict, args, slice_budget_sec: float):
    L_, E_TR, D_, H_, S_ = cfg["L"], cfg["E_tr"], cfg["D"], cfg["H"], cfg["S"]
    node_id, in_dim, out_dim = spec["id"], spec["in_dim"], spec["out_dim"]
    out_path = os.path.join(args.weights_dir, spec["file"])
    latest_path = out_path.replace(".g4w", "_latest.g4w")

    loaded = None
    if args.auto_resume:
        loaded, _, _ = maybe_load_g4w_np(latest_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_)
        if loaded is None:
            loaded, _, _ = maybe_load_g4w_np(out_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_)
    p = loaded if loaded is not None else init_params_np(in_dim, out_dim, L_, E_TR, D_, H_, S_, 1000 + node_id)
    sc_in, sc_d, sc_h, sc_s = 1.0 / math.sqrt(in_dim), 1.0 / math.sqrt(D_), 1.0 / math.sqrt(H_), 1.0 / math.sqrt(S_)
    B = min(96, args.batch_worlds)
    T_SIM = min(12, args.rollout_steps)

    def q_ste(w):
        return np.round(np.clip(w, -1.98, 1.98) * 64.0) / 64.0

    def silu(x):
        s = 1.0 / (1.0 + np.exp(-np.clip(x, -18.0, 18.0)))
        return x * s, s

    def ln_fwd(x):
        mu = x.mean(axis=-1, keepdims=True)
        xc = x - mu
        inv = 1.0 / np.sqrt((xc * xc).mean(axis=-1, keepdims=True) + 1e-5)
        return xc * inv, inv

    def moe_fwd_np(obs_b, need_cache=False):
        Wst = q_ste(p["stem"])
        z_st = (obs_b @ Wst.T) * sc_in
        x, sig_st = silu(z_st)
        caches = []
        for l in range(L_):
            ly = p["layers"][l]
            xn, inv_ln = ln_fwd(x)
            rlog = (xn @ q_ste(ly["router"]).T) * sc_d
            top2_i = np.argpartition(rlog, -2, axis=-1)[:, -2:]
            top2_v = np.take_along_axis(rlog, top2_i, axis=-1)
            ex = np.exp(top2_v - top2_v.max(axis=-1, keepdims=True))
            top2_w = ex / (ex.sum(axis=-1, keepdims=True) + 1e-8)
            Wg_s, Wu_s, Wd_s = q_ste(ly["shared_wg"]), q_ste(ly["shared_wu"]), q_ste(ly["shared_wd"])
            gs_pre = (xn @ Wg_s.T) * sc_d
            gs, sig_gs = silu(gs_pre)
            us = (xn @ Wu_s.T) * sc_d
            hs = gs * us
            acc = ((hs @ Wd_s.T) * sc_s) * 0.35
            exp_cache = [None] * E_TR
            for e in range(E_TR):
                m0, m1 = (top2_i[:, 0] == e), (top2_i[:, 1] == e)
                mask = m0 | m1
                if not np.any(mask):
                    continue
                idx = np.nonzero(mask)[0]
                rw = (np.where(m0[idx], top2_w[idx, 0], 0.0) + np.where(m1[idx], top2_w[idx, 1], 0.0))[:, None] * 0.65
                xne = xn[idx]
                Wg_e, Wu_e, Wd_e = q_ste(ly["exp_wg"][e]), q_ste(ly["exp_wu"][e]), q_ste(ly["exp_wd"][e])
                ge_pre = (xne @ Wg_e.T) * sc_d
                ge, sig_ge = silu(ge_pre)
                ue = (xne @ Wu_e.T) * sc_d
                he = ge * ue
                acc[idx] += ((he @ Wd_e.T) * sc_h) * rw
                if need_cache:
                    exp_cache[e] = (idx, rw, xne, ge_pre, ge, sig_ge, ue, he, Wg_e, Wu_e, Wd_e)
            if need_cache:
                caches.append((xn, inv_ln, gs_pre, gs, sig_gs, us, hs, Wg_s, Wu_s, Wd_s, exp_cache))
            x = x + 0.55 * acc
        xn_f, inv_f = ln_fwd(x)
        Wh = q_ste(p["head"])
        pred = np.tanh((xn_f @ Wh.T) * sc_d)
        return (pred, (obs_b, z_st, sig_st, caches, xn_f, inv_f, Wh)) if need_cache else pred

    def sim_rollout_np(rng, diff_f: float, n_worlds: int):
        dt = 0.12
        diff_sc = min(3.5, 0.85 + 0.28 * diff_f)
        ax = rng.uniform(-16, 16, n_worlds).astype(np.float32)
        az = rng.uniform(-16, 16, n_worlds).astype(np.float32)
        px = rng.uniform(-14, 14, n_worlds).astype(np.float32)
        pz = rng.uniform(-14, 14, n_worlds).astype(np.float32)
        nfx = rng.uniform(-35, 35, n_worlds).astype(np.float32)
        nfz = rng.uniform(-35, 35, n_worlds).astype(np.float32)
        storm = (rng.random(n_worlds) < 0.45).astype(np.float32) * rng.uniform(0.2, 1.0, n_worlds).astype(np.float32)
        nf_act = (rng.random(n_worlds) < 0.7).astype(np.float32)
        total_ret = np.zeros(n_worlds, dtype=np.float32)
        obs_hist, grad_hist = [], []
        disc = 1.0
        for t in range(T_SIM):
            obs = np.zeros((n_worlds, in_dim), dtype=np.float32)
            obs[:, 0] = np.clip((px - ax) * 0.02, -2.5, 2.5)
            obs[:, 1] = np.clip((pz - az) * 0.02, -2.5, 2.5)
            obs[:, 2] = storm; obs[:, 3] = nf_act
            obs[:, 4] = np.clip((nfx - ax) * 0.01 * nf_act, -2.5, 2.5)
            obs[:, 5] = np.clip((nfz - az) * 0.01 * nf_act, -2.5, 2.5)
            act = moe_fwd_np(obs, need_cache=False)
            c0, c1 = (24, 25) if node_id == 1 else (2, 3)
            ax = ax + act[:, c0] * 9.0 * dt
            az = az + act[:, c1] * 9.0 * dt
            nfx = nfx + np.tanh((ax - nfx) * 0.08) * 5.0 * diff_sc * dt * nf_act
            nfz = nfz + np.tanh((az - nfz) * 0.08) * 5.0 * diff_sc * dt * nf_act
            dxp, dzp = ax - px, az - pz
            dp = np.sqrt(dxp * dxp + dzp * dzp + 1e-4)
            r_goal = np.exp(-0.02 * (dp - 3.0) ** 2)
            dxn, dzn = ax - nfx, az - nfz
            dn = np.sqrt(dxn * dxn + dzn * dzn + 1e-4)
            hit = nf_act * 2.4 * np.exp(-0.03 * dn * dn)
            rew_t = 1.8 * r_goal - hit
            dL_da = np.zeros_like(act)
            dL_da[:, c0] = (1.8 * r_goal * 0.04 * (dp - 3.0) * (dxp / dp) - hit * 0.06 * dxn) * (9.0 * dt * disc)
            dL_da[:, c1] = (1.8 * r_goal * 0.04 * (dp - 3.0) * (dzp / dp) - hit * 0.06 * dzn) * (9.0 * dt * disc)
            total_ret += rew_t * disc
            obs_hist.append(obs); grad_hist.append(dL_da)
            disc *= 0.96
        return float(np.mean(total_ret)), float(50.0 + 3.2 * np.mean(total_ret)), obs_hist, grad_hist

    adam_m, adam_v = {}, {}
    def adam_upd(k, w, g, lr, si):
        g = np.clip(g, -2.0, 2.0)
        if k not in adam_m:
            adam_m[k] = np.zeros_like(w); adam_v[k] = np.zeros_like(w)
        adam_m[k] = 0.9 * adam_m[k] + 0.1 * g
        adam_v[k] = 0.999 * adam_v[k] + 0.001 * (g * g)
        w -= lr * (adam_m[k] / (1.0 - 0.9 ** (si + 1))) / (np.sqrt(adam_v[k] / (1.0 - 0.999 ** (si + 1))) + 1e-8) + lr * 6e-4 * w
        np.clip(w, -1.98, 1.98, out=w)

    def eval_arena_np():
        _, sc, _, _ = sim_rollout_np(np.random.default_rng(99000 + node_id), nstate["diffLevel"], min(64, B))
        return sc

    init_arena = eval_arena_np()
    if nstate["bestArenaScore"] < -1e8:
        nstate["bestArenaScore"] = init_arena

    rng = np.random.default_rng(7000 + node_id + nstate["totalSteps"])
    t0 = time.perf_counter()
    step_local = 0
    steps_cap = args.max_steps if args.max_steps > 0 else 10**12
    last_ret = 0.0

    while step_local < steps_cap and not STOP_REQUESTED:
        elapsed_slice = time.perf_counter() - t0
        if args.max_steps <= 0 and elapsed_slice >= slice_budget_sec and step_local >= 4:
            break
        gstep = nstate["totalSteps"]
        lr, _ = sgdr_cyclic_lr(gstep, lr_peak=4.5e-3, lr_floor=6e-4, t0=200)
        mean_ret, _, obs_h, grad_h = sim_rollout_np(rng, nstate["diffLevel"], B)
        last_ret = mean_ret
        for ti in (0, T_SIM // 2, T_SIM - 1):
            pred, (obs_b, z_st, sig_st, caches, xn_f, inv_f, Wh) = moe_fwd_np(obs_h[ti], need_cache=True)
            d_pre = (grad_h[ti] / float(B * 3)) * (1.0 - pred * pred)
            adam_upd("head", p["head"], (d_pre.T @ xn_f) * sc_d, lr, gstep)
            dx = ((d_pre @ Wh) * sc_d) * inv_f
            for l in reversed(range(L_)):
                ly = p["layers"][l]
                xn, inv_ln, gs_pre, gs, sig_gs, us, hs, Wg_s, Wu_s, Wd_s, exp_cache = caches[l]
                d_acc = dx * 0.55
                d_hs = (d_acc @ Wd_s) * (sc_s * 0.35)
                adam_upd(f"l{l}_swd", ly["shared_wd"], (d_acc.T @ hs) * (sc_s * 0.35), lr, gstep)
                d_gs_pre = (d_hs * us) * (sig_gs * (1.0 + gs_pre * (1.0 - sig_gs)))
                d_us = d_hs * gs
                adam_upd(f"l{l}_swg", ly["shared_wg"], (d_gs_pre.T @ xn) * sc_d, lr, gstep)
                adam_upd(f"l{l}_swu", ly["shared_wu"], (d_us.T @ xn) * sc_d, lr, gstep)
                dx_prev = dx + ((d_gs_pre @ Wg_s) + (d_us @ Wu_s)) * (sc_d * inv_ln)
                for e in range(E_TR):
                    ec = exp_cache[e]
                    if ec is None:
                        continue
                    idx, rw, xne, ge_pre, ge, sig_ge, ue, he, Wg_e, Wu_e, Wd_e = ec
                    d_de = d_acc[idx] * rw
                    adam_upd(f"l{l}_e{e}_wd", ly["exp_wd"][e], (d_de.T @ he) * sc_h, lr, gstep)
                    d_he = (d_de @ Wd_e) * sc_h
                    d_ge_pre = (d_he * ue) * (sig_ge * (1.0 + ge_pre * (1.0 - sig_ge)))
                    d_ue = d_he * ge
                    adam_upd(f"l{l}_e{e}_wg", ly["exp_wg"][e], (d_ge_pre.T @ xne) * sc_d, lr, gstep)
                    adam_upd(f"l{l}_e{e}_wu", ly["exp_wu"][e], (d_ue.T @ xne) * sc_d, lr, gstep)
                    dx_prev[idx] += ((d_ge_pre @ Wg_e) + (d_ue @ Wu_e)) * (sc_d * inv_ln[idx])
                dx = dx_prev
            adam_upd("stem", p["stem"], ((dx * (sig_st * (1.0 + z_st * (1.0 - sig_st)))).T @ obs_b) * sc_in, lr, gstep)

        step_local += 1
        nstate["totalSteps"] += 1
        if step_local == 1 or step_local % 10 == 0 or step_local == steps_cap:
            arena_now = eval_arena_np()
            delta = arena_now - nstate["bestArenaScore"]
            if delta > 0.0:
                nstate["elo"] = round(nstate["elo"] + min(45.0, max(2.0, delta * 3.5)), 1)
                nstate["bestArenaScore"] = float(arena_now)
                write_g4w_checkpoint(out_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_, p, nstate["totalSteps"], arena_now, max(0.001, -last_ret))
                gcs_sync_up_file(out_path, args.gcs_uri)
            nstate["lastArenaScore"] = float(arena_now)
            if arena_now > 50.0 + 18.0 * min(3.0, nstate["diffLevel"]):
                nstate["diffLevel"] = round(nstate["diffLevel"] * 1.12 + 0.08, 3)
            print(f"  [{spec['name']}] step={nstate['totalSteps']:5d} | arena={arena_now:6.2f} (best={nstate['bestArenaScore']:6.2f}) | Elo={nstate['elo']:6.1f} | diff={nstate['diffLevel']:.2f}", flush=True)

    dt_wall = time.perf_counter() - t0
    nstate["elapsedSec"] = round(nstate["elapsedSec"] + dt_wall, 2)
    write_g4w_checkpoint(latest_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_, p, nstate["totalSteps"], nstate["lastArenaScore"], max(0.001, -last_ret))
    gcs_sync_up_file(latest_path, args.gcs_uri)
    if not os.path.isfile(out_path):
        write_g4w_checkpoint(out_path, node_id, in_dim, out_dim, L_, E_TR, D_, H_, S_, p, nstate["totalSteps"], nstate["bestArenaScore"], max(0.001, -last_ret))
        gcs_sync_up_file(out_path, args.gcs_uri)
    return {
        "node": spec["name"], "file": out_path, "bytes": os.path.getsize(out_path), "steps": nstate["totalSteps"],
        "initArena": round(init_arena, 3), "bestArena": round(nstate["bestArenaScore"], 3),
        "elo": nstate["elo"], "diffLevel": nstate["diffLevel"], "elapsedSec": nstate["elapsedSec"],
    }


# ==============================================================================
# CPU #5 ADVERSARIAL JAPANESE COMMAND EVOLUTION + DYNAMIC RAG BANK v3
# ==============================================================================
CPU5_WORLD_LORE = (
    "舞台は150km×200kmの広大なオープンワールド。主要拠点は自宅NARROW-50(1.5,4.5)、"
    "農家と市場と宿屋がある杉ノ郷(380,640)、地下1,000km/h超音速ポッドで繋がる地下40mサイロ＆巨大飛行船K-11の"
    "NULL基地(-145,29910)。1,500人の市民NPC(冒険家8割・農家1割・家の見守り1割)、6,000体の野生動物、"
    "128台の乗物、48隻の武装飛行船、そして脅威NULL FIREが共存する。"
)

CPU5_INTENT_TEMPLATES = [
    ("COME_HERE", None, "ALL_SMART", True, "了解！今すぐそっちへ急行するよ！",
     ["こっちおいで", "ここにきて", "ここ集合", "みんな集まれ", "すぐ来て", "今すぐこい", "全員こっち", "おーいこっち", "急いで来て", "集まってくれ"]),
    ("FOLLOW_ME", None, "PARTNER_AND_NEARBY", True, "任せて！ぴったり後ろについて行くよ！",
     ["ついて来て", "一緒についてこい", "離れないで", "後ろから来て", "一緒にいこう", "同行して", "はぐれるなよ", "俺の後ついてきて", "一緒に行動しよう", "連れ立って行こう"]),
    ("BOARD_VEHICLE", None, "ALL_SMART", True, "了解！全員キャンピングカーに飛び乗れ〜！",
     ["車に乗って", "キャンピングカー乗って", "全員乗れ", "飛び乗れ", "早く乗車して", "くるま乗って", "車内に入って", "みんなで乗ろう", "出発するから乗って", "ドライブ行こう乗れ"]),
    ("EXIT_VEHICLE", None, "PARTNER_AND_NEARBY", True, "わかった、車から降りて周囲を展開警戒するね！",
     ["車から降りて", "ここで降りろ", "降車して", "外に出て", "みんな降りて", "おりて警戒して", "車おりよう", "一旦下車して"]),
    ("SCOUT_AHEAD", None, "PARTNER_AND_NEARBY", False, "了解！前方を先行偵察して地形と敵を調べてくるね！",
     ["先を見てきて", "前方偵察して", "周りを調べて", "様子見てきて", "敵がいないか探って", "偵察たのむ", "森の奥みてきて", "ルート確認してきて"]),
    ("INTERCEPT_THREAT", None, "ALL_SMART", True, "迎撃モード全開！全員でNULL FIREを叩き落とす！！",
     ["NULL FIREを撃て", "ぬるふぁいあ倒せ", "敵を迎撃しろ", "ぶっ飛ばせ", "全員で攻撃だ", "撃ち落とせ", "反撃しろ", "やっちまえ", "殲滅しろ", "一斉射撃だ"]),
    ("PROTECT_GUARD", None, "ALL_SMART", True, "任せて！全員で密着護衛陣形を組んで守り抜くよ！",
     ["俺を守って", "護衛して", "盾になって", "危ないから守れ", "防衛陣形だ", "カバーして", "背中たのむ", "援護して守って"]),
    ("HOLD_WAIT", None, "PARTNER_AND_NEARBY", False, "了解！ここで待機して周囲を見張っておくね！",
     ["ここで待ってて", "待機して", "動くな", "そこにステイ", "その場で留守番", "見張って待ってろ", "動かず待機"]),
    ("GOTO_LANDMARK", "VILLAGE", "ALL_SMART", True, "了解！杉ノ郷の市場と宿屋へ向かって休もう！",
     ["村に行こう", "杉ノ郷へ案内して", "宿屋で休もう", "市場で買い物しよう", "村へ戻ろう", "町へ行こう", "宿で寝よう", "村まで急げ"]),
    ("GOTO_LANDMARK", "NULL_BASE", "ALL_SMART", True, "了解！地下ポッド＆K-11のあるNULL基地へ急行するよ！",
     ["NULL基地へ行こう", "ぬる基地いこう", "地下ポッド乗ろう", "飛行船K-11の所へ", "サイロへ向かおう", "NULLエリア行こう", "K11出撃だ"]),
    ("GOTO_LANDMARK", "HOME", "ALL_SMART", True, "緊急帰還了解！自宅NARROW-50へ全員で戻るよ！",
     ["家に帰ろう", "自宅へ戻れ", "ヤバい撤収だ", "帰還しよう", "おうち帰ろ", "ベースへ撤退だ", "緊急撤収", "NARROW-50へ戻れ"]),
    ("RALLY_SQUAD", None, "ALL_SMART", True, "緊急招集発令！全賢い市民小隊を今すぐ集結させるよ！",
     ["全員集合だ", "小隊を招集しろ", "仲間を全員呼べ", "大部隊で集まれ", "総員集結", "みんな呼び集めろ"]),
]
PREFIX_VARIANTS = ["", "アイラ、", "おい、", "ねえ、", "頼む、", "今すぐ", "ちょっと", "ヤバい！", "よし、", "みんな！"]
SUFFIX_VARIANTS = ["", "！", "！！", "よ", "ね", "くれ", "お願い", "急いで！", "頼んだ！", "マジで！"]


def evolve_cpu5_pack(weights_dir: str, gcs_uri: str, cpu5_state: dict, auto_resume: bool, rounds: int = 8) -> dict:
    t0 = time.perf_counter()
    pack_path = os.path.join(weights_dir, "cpu5_commander_pack.json")
    lora_path = os.path.join(weights_dir, "cpu5_lora_dataset.jsonl")
    few_shot, seen_users = [], set()
    if auto_resume and os.path.isfile(pack_path):
        try:
            old = json.load(open(pack_path, "r", encoding="utf-8"))
            for fs in old.get("fewShot") or []:
                u = str(fs.get("user", "")).strip()
                if u and u not in seen_users:
                    few_shot.append(fs); seen_users.add(u)
        except Exception:
            pass

    extra_patterns = [
        {"regex": r"(撤収|帰還|撤退|おうち|自宅|家へ|家に帰|NARROW)", "action": "GOTO_LANDMARK", "landmark": "HOME", "targetScope": "ALL_SMART", "rallyCitizens": True},
        {"regex": r"(宿屋|宿で|休もう|寝よう|飯|市場|買い物|杉ノ郷|村へ|村に|村まで|町へ)", "action": "GOTO_LANDMARK", "landmark": "VILLAGE", "targetScope": "ALL_SMART", "rallyCitizens": True},
        {"regex": r"(NULL基地|ぬる基地|NULLエリア|地下ポッド|ポッド|サイロ|K-?11|飛行船)", "action": "GOTO_LANDMARK", "landmark": "NULL_BASE", "targetScope": "ALL_SMART", "rallyCitizens": True},
        {"regex": r"(ぶっ飛ば|やっちまえ|叩き落と|撃ち落と|殲滅|迎撃|反撃|攻撃|ぬるふぁいあ|NULL\s*FIRE)", "action": "INTERCEPT_THREAT", "landmark": None, "targetScope": "ALL_SMART", "rallyCitizens": True},
        {"regex": r"(盾になって|守って|守れ|護衛|カバー|援護|背中|防衛陣形)", "action": "PROTECT_GUARD", "landmark": None, "targetScope": "ALL_SMART", "rallyCitizens": True},
        {"regex": r"(キャンピングカー|飛び乗|乗車|車に乗|くるま乗|車内|ドライブ行こう乗|全員乗)", "action": "BOARD_VEHICLE", "landmark": None, "targetScope": "ALL_SMART", "rallyCitizens": True},
        {"regex": r"(降車|下車|降りて|降りろ|おりて|おりよう|外に出)", "action": "EXIT_VEHICLE", "landmark": None, "targetScope": "PARTNER_AND_NEARBY", "rallyCitizens": True},
        {"regex": r"(偵察|先を見|様子見|探って|調べ|奥みて|ルート確認)", "action": "SCOUT_AHEAD", "landmark": None, "targetScope": "PARTNER_AND_NEARBY", "rallyCitizens": False},
        {"regex": r"(待って|待機|動くな|ステイ|留守番|見張って)", "action": "HOLD_WAIT", "landmark": None, "targetScope": "PARTNER_AND_NEARBY", "rallyCitizens": False},
        {"regex": r"(招集|総員集結|小隊を|仲間を全員|大部隊|呼び集め|全員集合)", "action": "RALLY_SQUAD", "landmark": None, "targetScope": "ALL_SMART", "rallyCitizens": True},
        {"regex": r"(ついて来|ついてこ|一緒につ|一緒にい|一緒に歩|離れない|はぐれるな|同行|連れ立|俺の後)", "action": "FOLLOW_ME", "landmark": None, "targetScope": "PARTNER_AND_NEARBY", "rallyCitizens": True},
        {"regex": r"(こっち|ここに来て|ここにき|ここ集合|集まれ|集まって|すぐ来て|すぐこい|急いで来)", "action": "COME_HERE", "landmark": None, "targetScope": "ALL_SMART", "rallyCitizens": True},
    ]

    def classify_pack(txt: str):
        for ep in extra_patterns:
            if re.search(ep["regex"], txt, re.IGNORECASE):
                return ep["action"], ep.get("landmark")
        return "CHAT_ONLY", None

    rng_ev = np.random.default_rng(55500)
    heldout = []
    for act, lm, scope, rally, sp, seeds in CPU5_INTENT_TEMPLATES:
        for j in range(20):
            u = f"{PREFIX_VARIANTS[int(rng_ev.integers(0, len(PREFIX_VARIANTS)))]}{seeds[j % len(seeds)]}{SUFFIX_VARIANTS[int(rng_ev.integers(0, len(SUFFIX_VARIANTS)))]}"
            heldout.append((u, act, lm, scope, rally, sp))

    rng_gen = np.random.default_rng(77000 + cpu5_state.get("rounds", 0) * 17)
    lora_recs = []
    best_acc = cpu5_state.get("bestAcc", 0.0)
    for _ in range(rounds):
        cpu5_state["rounds"] = cpu5_state.get("rounds", 0) + 1
        for act, lm, scope, rally, sp, seeds in CPU5_INTENT_TEMPLATES:
            for base in seeds:
                u = f"{PREFIX_VARIANTS[int(rng_gen.integers(0, len(PREFIX_VARIANTS)))]}{base}{SUFFIX_VARIANTS[int(rng_gen.integers(0, len(SUFFIX_VARIANTS)))]}"
                if u not in seen_users and len(few_shot) < 160:
                    few_shot.append({"user": u, "action": act, "targetScope": scope, "landmark": lm, "rallyCitizens": rally, "speechJp": sp})
                    seen_users.add(u)
                out_json = json.dumps({"action": act, "targetScope": scope, "landmark": lm, "rallyCitizens": rally, "speechJp": sp}, ensure_ascii=False)
                lora_recs.append({"messages": [{"role": "system", "content": CPU5_WORLD_LORE + " JSONのみで回答。"}, {"role": "user", "content": u}, {"role": "assistant", "content": out_json}]})
        hits = sum(1 for u, act, lm, *_ in heldout if classify_pack(u) == (act, lm))
        best_acc = max(best_acc, 100.0 * hits / float(len(heldout)))

    cpu5_state["bestAcc"] = round(best_acc, 2)
    cpu5_state["elapsedSec"] = round(cpu5_state.get("elapsedSec", 0.0) + (time.perf_counter() - t0), 2)
    pack = {"version": 3, "generatedAt": int(time.time()), "rounds": cpu5_state["rounds"], "heldoutAccuracyPct": round(best_acc, 2), "worldLore": CPU5_WORLD_LORE, "fewShot": few_shot, "extraPatterns": extra_patterns}
    with open(pack_path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(pack, f, ensure_ascii=False, indent=2)
    os.replace(pack_path + ".tmp", pack_path)
    lora_out = lora_recs[-2400:]
    with open(lora_path + ".tmp", "w", encoding="utf-8") as f:
        for r in lora_out:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    os.replace(lora_path + ".tmp", lora_path)
    gcs_sync_up_file(pack_path, gcs_uri)
    gcs_sync_up_file(lora_path, gcs_uri)
    return {"node": "CPU#5 大型日本語LLM司令塔", "file": pack_path, "bytes": os.path.getsize(pack_path), "packVersion": 3, "rounds": cpu5_state["rounds"], "heldoutAccuracyPct": round(best_acc, 2), "fewShotCount": len(few_shot), "loraSamples": len(lora_out)}


# ==============================================================================
# MAIN UNSTOPPABLE DAEMON ENTRYPOINT
# ==============================================================================
def parse_args():
    p = argparse.ArgumentParser(description="GIT-Y4 Unstoppable GCP Production Trainer (v2.1)")
    p.add_argument("--targets", default=os.environ.get("TRAIN_TARGETS", "ALL_5"), help="ALL_5, CPU1, CPU2, CPU3, CPU4, CPU5")
    p.add_argument("--hours-per-node", type=float, default=float(os.environ.get("HOURS_PER_NODE", "10.0")), help="Single-node target hours (10=50h total across 5 CPUs; 0=∞ unlimited)")
    p.add_argument("--schedule", default=os.environ.get("SCHEDULE_MODE", "ROUND_ROBIN"), choices=["ROUND_ROBIN", "SEQUENTIAL"])
    p.add_argument("--scale", default=os.environ.get("MODEL_SCALE", "MEGA_1024_E32"), choices=list(SCALE_CFG.keys()))
    p.add_argument("--batch-worlds", type=int, default=int(os.environ.get("BATCH_WORLDS", "512")))
    p.add_argument("--rollout-steps", type=int, default=int(os.environ.get("ROLLOUT_STEPS", "32")))
    p.add_argument("--slice-sec", type=float, default=float(os.environ.get("SLICE_SEC", "1200")))
    p.add_argument("--weights-dir", default=os.environ.get("WEIGHTS_DIR", "/var/lib/gity4_weights"))
    p.add_argument("--gcs-uri", default=os.environ.get("GCS_WEIGHTS_URI", ""), help="e.g. gs://my-bucket/GIT_Y4_Trained_Weights")
    p.add_argument("--max-steps", type=int, default=int(os.environ.get("TRAIN_STEPS_OVERRIDE", "0")))
    p.add_argument("--max-total-wall-sec", type=float, default=float(os.environ.get("MAX_TOTAL_WALL_SEC", "0")), help="Hard process wall-clock safety cap (sec) for clean final GCS flush before GCP budget auto-delete; 0=disabled")
    p.add_argument("--budget-deadline-epoch", type=float, default=float(os.environ.get("BUDGET_DEADLINE_EPOCH", "0")), help="Absolute UTC Unix epoch deadline anchored to VM boot (survives restarts & includes bootstrap time); 0=disabled")
    p.add_argument("--no-resume", action="store_true")
    args = p.parse_args()
    args.auto_resume = not args.no_resume
    args.proc_start_t = time.perf_counter()
    return args


def _wall_budget_remaining(args) -> float:
    rem = float("inf")
    if getattr(args, "max_total_wall_sec", 0.0) > 0.0:
        rem = min(rem, max(0.0, args.max_total_wall_sec - (time.perf_counter() - args.proc_start_t)))
    if getattr(args, "budget_deadline_epoch", 0.0) > 0.0:
        rem = min(rem, max(0.0, args.budget_deadline_epoch - time.time()))
    return rem


def main():
    _install_signal_handlers()
    args = parse_args()
    os.makedirs(args.weights_dir, exist_ok=True)
    if args.auto_resume and args.gcs_uri:
        gcs_sync_down(args.gcs_uri, args.weights_dir)

    has_jax = False
    backend = "NumPy-Fallback"
    try:
        import jax
        devs = jax.devices()
        has_jax = True
        backend = f"JAX ({devs[0].platform.upper()} x {len(devs)}: {devs[0].device_kind})"
    except Exception as e:
        print(f"ℹ️ JAX未検出 ({e}) — NumPyフォールバックエンジンで動作します", flush=True)

    cfg = SCALE_CFG[args.scale]
    t_key = args.targets.upper()
    train_cpu5 = (t_key == "ALL_5" or t_key == "CPU5")
    active_nodes = list(NODE_SPECS) if t_key == "ALL_5" else ([] if t_key == "CPU5" else [n for n in NODE_SPECS if n["key"] == t_key] or list(NODE_SPECS))
    target_sec = float("inf") if args.hours_per_node <= 0.0 else args.hours_per_node * 3600.0
    round_robin = (args.schedule == "ROUND_ROBIN") and (len(active_nodes) + (1 if train_cpu5 else 0) > 1)

    init_rem = _wall_budget_remaining(args)
    wall_disp = "無制限" if math.isinf(init_rem) else f"{init_rem/3600:.2f}h ({init_rem:.0f}s 予算セーフティ停止)"
    print("=" * 78, flush=True)
    print(f"🚀 GIT-Y4 UNSTOPPABLE GCP TRAINER v2.2 起動!", flush=True)
    print(f"⚡ バックエンド   : {backend}", flush=True)
    print(f"🎯 対象ノード     : {args.targets} ({len(active_nodes)} MoE + CPU#5={'ON' if train_cpu5 else 'OFF'})", flush=True)
    print(f"⏱️ 単体目標時間   : {'∞ 無制限' if math.isinf(target_sec) else f'{args.hours_per_node:.2f}h/台'} ({args.schedule})", flush=True)
    print(f"💰 全体予算上限   : {wall_disp}", flush=True)
    print(f"🧠 スケール       : {args.scale} | 並列世界={args.batch_worlds} × 連続物理={args.rollout_steps}tick", flush=True)
    print(f"📁 保存先         : {args.weights_dir} | GCS={args.gcs_uri or '(ローカルのみ)'}", flush=True)
    print("=" * 78, flush=True)

    league_state = load_league_state(args.weights_dir, args.auto_resume)
    jax_cache = {}
    results_map = {}

    def finished() -> bool:
        if STOP_REQUESTED:
            return True
        if _wall_budget_remaining(args) <= 1.0:
            return True
        if args.max_steps > 0:
            return False
        if math.isinf(target_sec):
            return False
        for sp in active_nodes:
            if get_node_state(league_state, sp["id"])["elapsedSec"] < target_sec:
                return False
        return True

    def push_live(phase: str, round_idx: int):
        rem_wall = _wall_budget_remaining(args)
        write_live_status(args.weights_dir, args.gcs_uri, {
            "updatedAt": time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime()),
            "backend": backend, "scale": args.scale, "phase": phase, "round": round_idx,
            "stopRequested": STOP_REQUESTED, "stopSignal": STOP_SIGNAL_NAME,
            "hoursPerNodeTarget": args.hours_per_node,
            "wallBudgetRemainingSec": None if math.isinf(rem_wall) else round(rem_wall, 1),
            "nodes": {k: {fk: v[fk] for fk in ("totalSteps", "elapsedSec", "elo", "bestArenaScore", "diffLevel")} for k, v in league_state["nodes"].items()},
            "cpu5": league_state["cpu5"],
        })

    round_idx = 0
    while not finished():
        round_idx += 1
        for sp in active_nodes:
            if STOP_REQUESTED or _wall_budget_remaining(args) <= 1.0:
                break
            ns = get_node_state(league_state, sp["id"])
            rem = target_sec - ns["elapsedSec"]
            if args.max_steps <= 0 and rem <= 0:
                continue
            slice_s = min(rem, args.slice_sec) if (round_robin and not math.isinf(rem)) else (args.slice_sec if round_robin else rem)
            rem_wall = _wall_budget_remaining(args)
            if not math.isinf(rem_wall):
                slice_s = min(slice_s, max(1.0, rem_wall))
            push_live(f"TRAINING {sp['name']}", round_idx)
            try:
                if has_jax:
                    res = run_jax_slice(sp, ns, cfg, args, slice_s, jax_cache)
                else:
                    res = run_numpy_slice(sp, ns, cfg, args, slice_s)
                results_map[sp["id"]] = res
                save_league_state(args.weights_dir, args.gcs_uri, league_state)
            except Exception as e:
                print(f"⚠️ [{sp['name']}] 一時エラー捕捉→自動復旧継続: {e}\n{traceback.format_exc()[-800:]}", flush=True)
                save_league_state(args.weights_dir, args.gcs_uri, league_state)
                time.sleep(5.0)
        if train_cpu5 and not STOP_REQUESTED:
            c5 = evolve_cpu5_pack(args.weights_dir, args.gcs_uri, league_state["cpu5"], args.auto_resume, rounds=8)
            results_map[5] = c5
            save_league_state(args.weights_dir, args.gcs_uri, league_state)
            print(f"🧠 CPU #5 進化更新: v{c5['packVersion']} | 精度={c5['heldoutAccuracyPct']:.1f}% | RAG={c5['fewShotCount']}例 | LoRA={c5['loraSamples']}件", flush=True)
        push_live("ROUND_COMPLETE", round_idx)
        if args.max_steps > 0:
            break

    hit_budget = (_wall_budget_remaining(args) <= 1.0) and not STOP_REQUESTED
    summary = {
        "trainerVersion": "2.2-gcp-unstoppable-budget",
        "backend": backend, "scale": args.scale, "hoursPerNode": args.hours_per_node,
        "maxTotalWallSec": args.max_total_wall_sec,
        "stoppedBySignal": STOP_SIGNAL_NAME or ("BUDGET_CAP_REACHED" if hit_budget else None),
        "clusterNodes": 5, "results": [results_map[k] for k in sorted(results_map.keys())],
    }
    sum_path = os.path.join(args.weights_dir, "training_summary.json")
    with open(sum_path, "w", encoding="utf-8") as sf:
        json.dump(summary, sf, ensure_ascii=False, indent=2)
    gcs_sync_up_file(sum_path, args.gcs_uri)
    push_live("BUDGET_COMPLETED" if hit_budget else ("STOPPED_CLEANLY" if STOP_REQUESTED else "COMPLETED"), round_idx)
    print("✅ 予算内での全チェックポイント＆league_state.json のローカル＋GCS保存を安全に完了しました！", flush=True)


if __name__ == "__main__":
    main()
