#!/usr/bin/env python3
"""Deterministic numerical benchmark for AIR-2026-0002:
Long-time energy and angular-momentum conservation of symplectic vs. classical Runge-Kutta
integrators for the planar Kepler two-body Hamiltonian system.

Compares 5 first-principles time integrators (with true 1-force-eval-per-step Drift-Kick-Drift
Stormer-Verlet and decoupled pure-solver median timing vs. conservation diagnostics):
  1. Explicit Euler (1st-order, non-symplectic, 1 force eval/step)
  2. Symplectic Euler (1st-order, symplectic, 1 force eval/step)
  3. Stormer-Verlet Drift-Kick-Drift (2nd-order, symplectic, 1 force eval/step)
  4. Classical RK4 (4th-order, non-symplectic, 4 force evals/step)
  5. Yoshida 4th-order Forest-Ruth (4th-order, symplectic, 3 force evals/step)

Runs three experiments:
  1. 1-orbit step-size convergence verification against exact Kepler equation (e=0.6)
  2. 100-orbit long-time conservation (per-orbit max envelope, unwrapped precession, decoupled timing)
  3. Eccentricity stress-test failure boundary (e in {0.1, 0.4, 0.6, 0.8, 0.9}, 20 orbits, fixed dt~0.01)
"""

from __future__ import annotations

import datetime as dt
import gc
import hashlib
import json
import math
import platform
import statistics
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_METRICS = REPO_ROOT / "benchmarks" / "results" / "air_2026_0002_metrics.json"
OUT_FIG_DIR = REPO_ROOT / "published" / "AIR-2026-0002" / "figures"

# Exact Yoshida (1990) 4th-order 3-stage symplectic splitting coefficients
CBRT2 = 2.0 ** (1.0 / 3.0)
YOSHIDA_W1 = 1.0 / (2.0 - CBRT2)
YOSHIDA_W0 = -CBRT2 / (2.0 - CBRT2)
YOSHIDA_C = (0.5 * YOSHIDA_W1, 0.5 * (YOSHIDA_W1 + YOSHIDA_W0), 0.5 * (YOSHIDA_W1 + YOSHIDA_W0), 0.5 * YOSHIDA_W1)
YOSHIDA_D = (YOSHIDA_W1, YOSHIDA_W0, YOSHIDA_W1)


def _provenance_header() -> dict[str, Any]:
    script_path = Path(__file__).resolve()
    sha = hashlib.sha256(script_path.read_bytes()).hexdigest()
    try:
        git_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=REPO_ROOT, text=True).strip()
        git_dirty = bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=REPO_ROOT, text=True).strip())
    except Exception:
        git_sha = "unknown"
        git_dirty = None
    return {
        "script_path": str(script_path.relative_to(REPO_ROOT)),
        "script_sha256": sha,
        "git_commit": git_sha,
        "git_dirty": git_dirty,
        "generated_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "python_version": sys.version.split()[0],
        "numpy_version": np.__version__,
        "platform": platform.platform(),
    }


def accel_xy(qx: float, qy: float) -> tuple[float, float]:
    r2 = qx * qx + qy * qy
    inv_r3 = 1.0 / (r2 * math.sqrt(r2))
    return -qx * inv_r3, -qy * inv_r3


def invariants_xy(qx: float, qy: float, px: float, py: float) -> tuple[float, float, float]:
    r = math.sqrt(qx * qx + qy * qy)
    h_val = 0.5 * (px * px + py * py) - 1.0 / r
    l_val = qx * py - qy * px
    ax_lrl = py * l_val - qx / r
    ay_lrl = -px * l_val - qy / r
    lrl_angle = math.atan2(ay_lrl, ax_lrl)
    return h_val, l_val, lrl_angle


def exact_kepler_state(t: float, e: float) -> tuple[float, float, float, float]:
    """Solve Kepler's equation M = E - e sin(E) to machine precision via Newton-Raphson."""
    mean_anom = t % (2.0 * math.pi)
    E = mean_anom if e < 0.8 else math.pi
    for _ in range(30):
        f = E - e * math.sin(E) - mean_anom
        fp = 1.0 - e * math.cos(E)
        step = f / fp
        E -= step
        if abs(step) < 1e-15:
            break
    cosE = math.cos(E)
    sinE = math.sin(E)
    s = math.sqrt(1.0 - e * e)
    r = 1.0 - e * cosE
    return cosE - e, s * sinE, -sinE / r, s * cosE / r


def step_explicit_euler(qx: float, qy: float, px: float, py: float, dt_step: float) -> tuple[float, float, float, float]:
    ax, ay = accel_xy(qx, qy)
    return qx + dt_step * px, qy + dt_step * py, px + dt_step * ax, py + dt_step * ay


def step_symplectic_euler(qx: float, qy: float, px: float, py: float, dt_step: float) -> tuple[float, float, float, float]:
    ax, ay = accel_xy(qx, qy)
    px_n = px + dt_step * ax
    py_n = py + dt_step * ay
    return qx + dt_step * px_n, qy + dt_step * py_n, px_n, py_n


def step_verlet_dkd(qx: float, qy: float, px: float, py: float, dt_step: float) -> tuple[float, float, float, float]:
    """True 1-force-evaluation-per-step Drift-Kick-Drift Stormer-Verlet symplectic integrator."""
    half = 0.5 * dt_step
    qx_h = qx + half * px
    qy_h = qy + half * py
    ax, ay = accel_xy(qx_h, qy_h)
    px_n = px + dt_step * ax
    py_n = py + dt_step * ay
    return qx_h + half * px_n, qy_h + half * py_n, px_n, py_n


def step_rk4(qx: float, qy: float, px: float, py: float, dt_step: float) -> tuple[float, float, float, float]:
    h2 = 0.5 * dt_step
    k1_ax, k1_ay = accel_xy(qx, qy)
    k1_vx, k1_vy = px, py

    k2_vx, k2_vy = px + h2 * k1_ax, py + h2 * k1_ay
    k2_ax, k2_ay = accel_xy(qx + h2 * k1_vx, qy + h2 * k1_vy)

    k3_vx, k3_vy = px + h2 * k2_ax, py + h2 * k2_ay
    k3_ax, k3_ay = accel_xy(qx + h2 * k2_vx, qy + h2 * k2_vy)

    k4_vx, k4_vy = px + dt_step * k3_ax, py + dt_step * k3_ay
    k4_ax, k4_ay = accel_xy(qx + dt_step * k3_vx, qy + dt_step * k3_vy)

    s = dt_step / 6.0
    return (
        qx + s * (k1_vx + 2.0 * k2_vx + 2.0 * k3_vx + k4_vx),
        qy + s * (k1_vy + 2.0 * k2_vy + 2.0 * k3_vy + k4_vy),
        px + s * (k1_ax + 2.0 * k2_ax + 2.0 * k3_ax + k4_ax),
        py + s * (k1_ay + 2.0 * k2_ay + 2.0 * k3_ay + k4_ay),
    )


def step_yoshida4(qx: float, qy: float, px: float, py: float, dt_step: float) -> tuple[float, float, float, float]:
    """Yoshida (1990) 4th-order 3-stage symplectic splitting (3 force evaluations/step)."""
    qx += YOSHIDA_C[0] * dt_step * px
    qy += YOSHIDA_C[0] * dt_step * py
    ax, ay = accel_xy(qx, qy)
    px += YOSHIDA_D[0] * dt_step * ax
    py += YOSHIDA_D[0] * dt_step * ay

    qx += YOSHIDA_C[1] * dt_step * px
    qy += YOSHIDA_C[1] * dt_step * py
    ax, ay = accel_xy(qx, qy)
    px += YOSHIDA_D[1] * dt_step * ax
    py += YOSHIDA_D[1] * dt_step * ay

    qx += YOSHIDA_C[2] * dt_step * px
    qy += YOSHIDA_C[2] * dt_step * py
    ax, ay = accel_xy(qx, qy)
    px += YOSHIDA_D[2] * dt_step * ax
    py += YOSHIDA_D[2] * dt_step * ay

    qx += YOSHIDA_C[3] * dt_step * px
    qy += YOSHIDA_C[3] * dt_step * py
    return qx, qy, px, py


METHODS = [
    ("Explicit_Euler", step_explicit_euler, 1),
    ("Symplectic_Euler", step_symplectic_euler, 1),
    ("Stormer_Verlet", step_verlet_dkd, 1),
    ("RK4", step_rk4, 4),
    ("Yoshida4", step_yoshida4, 3),
]


def benchmark_pure_runtimes_interleaved(
    methods: list[tuple[str, Any, int]],
    e: float,
    t_end: float,
    n_steps: int,
    repeats: int = 9,
) -> dict[str, dict[str, float]]:
    """Measure pure integrator loop wall times using uniform warm-up, GC disabled, and interleaved round-robin order."""
    dt_step = t_end / n_steps
    qx0, qy0 = 1.0 - e, 0.0
    px0, py0 = 0.0, math.sqrt((1.0 + e) / (1.0 - e))

    # Uniform warm-up across all methods so interpreter specialization & CPU frequency stabilize equally
    warmup_steps = min(5000, n_steps)
    for _, step_fn, _ in methods:
        qx, qy, px, py = qx0, qy0, px0, py0
        for _ in range(warmup_steps):
            qx, qy, px, py = step_fn(qx, qy, px, py, dt_step)

    samples: dict[str, list[float]] = {name: [] for name, _, _ in methods}
    was_gc_enabled = gc.isenabled()
    gc.collect()
    gc.disable()
    try:
        n_methods = len(methods)
        for r in range(repeats):
            # Rotate execution order each round so no single method bears cold-start or thermal bias
            ordered = methods[r % n_methods :] + methods[: r % n_methods]
            for name, step_fn, _ in ordered:
                qx, qy, px, py = qx0, qy0, px0, py0
                t0 = time.perf_counter()
                for _ in range(n_steps):
                    qx, qy, px, py = step_fn(qx, qy, px, py, dt_step)
                samples[name].append(time.perf_counter() - t0)
    finally:
        if was_gc_enabled:
            gc.enable()

    stats: dict[str, dict[str, float]] = {}
    for name, vals in samples.items():
        arr = np.sort(np.array(vals, dtype=np.float64))
        q25, q50, q75 = np.percentile(arr, [25.0, 50.0, 75.0])
        stats[name] = {
            "median_sec": round(float(q50), 6),
            "iqr_sec": round(float(q75 - q25), 6),
            "min_sec": round(float(arr[0]), 6),
            "max_sec": round(float(arr[-1]), 6),
            "repeats": repeats,
        }
    return stats


def integrate_diagnostics(
    step_fn,
    e: float,
    t_end: float,
    n_steps: int,
    record_orbit_envelopes: bool = False,
) -> dict[str, Any]:
    """Integrate trajectory and record exact conservation metrics, unwrapped precession, and per-orbit max envelopes."""
    dt_step = t_end / n_steps
    qx, qy = 1.0 - e, 0.0
    px, py = 0.0, math.sqrt((1.0 + e) / (1.0 - e))
    h0, l0, prev_angle = invariants_xy(qx, qy, px, py)
    unwrapped_precession = prev_angle

    max_rel_h = 0.0
    max_rel_l = 0.0
    diverged = False

    n_orbits_total = max(1, int(round(t_end / (2.0 * math.pi))))
    orbit_max_h = [0.0] * n_orbits_total if record_orbit_envelopes else []
    orbit_max_l = [0.0] * n_orbits_total if record_orbit_envelopes else []
    final_orbit_q: list[list[float]] = []
    dense_tail_start = max(1, n_steps - int(round(2.05 * math.pi / dt_step)))

    for k in range(1, n_steps + 1):
        qx, qy, px, py = step_fn(qx, qy, px, py, dt_step)
        r2 = qx * qx + qy * qy
        if not math.isfinite(r2) or r2 > 1e6 or r2 < 1e-12:
            diverged = True
            break
        h_k, l_k, ang_k = invariants_xy(qx, qy, px, py)
        # Unwrap LRL angle continuously across (-pi, pi]
        delta_ang = ang_k - prev_angle
        if delta_ang > math.pi:
            delta_ang -= 2.0 * math.pi
        elif delta_ang < -math.pi:
            delta_ang += 2.0 * math.pi
        unwrapped_precession += delta_ang
        prev_angle = ang_k

        dh = abs((h_k - h0) / h0)
        dl = abs((l_k - l0) / l0)
        if dh > max_rel_h:
            max_rel_h = dh
        if dl > max_rel_l:
            max_rel_l = dl

        if record_orbit_envelopes:
            orb_idx = min(n_orbits_total - 1, int((k * dt_step) / (2.0 * math.pi)))
            if dh > orbit_max_h[orb_idx]:
                orbit_max_h[orb_idx] = dh
            if dl > orbit_max_l[orb_idx]:
                orbit_max_l[orb_idx] = dl
            if k >= dense_tail_start and k % 2 == 0:
                final_orbit_q.append([qx, qy])

    h_end, _, _ = invariants_xy(qx, qy, px, py)
    qx_ex, qy_ex, _, _ = exact_kepler_state(t_end, e)
    pos_err = math.hypot(qx - qx_ex, qy - qy_ex) if not diverged else float("nan")

    return {
        "dt": dt_step,
        "n_steps": n_steps,
        "diverged": diverged,
        "max_rel_energy_err": max_rel_h,
        "final_rel_energy_err": abs((h_end - h0) / h0) if not diverged else None,
        "max_rel_angmom_err": max_rel_l,
        "final_pos_err": pos_err if not diverged else None,
        "precession_rad": unwrapped_precession if not diverged else None,
        "orbit_max_h": orbit_max_h,
        "orbit_max_l": orbit_max_l,
        "trace_final_orbit": final_orbit_q,
    }


def plot_figures(
    longtime_traces: dict[str, dict[str, Any]],
    conv_data: dict[str, list[dict[str, Any]]],
    ecc_data: dict[str, list[dict[str, Any]]],
) -> None:
    OUT_FIG_DIR.mkdir(parents=True, exist_ok=True)
    plt.rcParams.update(
        {
            "font.size": 10,
            "axes.titlesize": 11,
            "axes.labelsize": 10,
            "legend.fontsize": 8.4,
            "axes.grid": True,
            "grid.alpha": 0.3,
            "savefig.dpi": 300,
        }
    )

    colors = {
        "Explicit_Euler": "#999999",
        "Symplectic_Euler": "#E69F00",
        "Stormer_Verlet": "#0072B2",
        "RK4": "#CC79A7",
        "Yoshida4": "#009E73",
    }
    labels = {
        "Explicit_Euler": "Explicit Euler (1st)",
        "Symplectic_Euler": "Symplectic Euler (1st)",
        "Stormer_Verlet": "Störmer–Verlet DKD (2nd)",
        "RK4": "Classical RK4 (4th)",
        "Yoshida4": "Yoshida-4 (4th, symp.)",
    }

    # Figure 1: Per-orbit max energy envelope (zero aliasing!), per-orbit angular momentum drift, and 100th-orbit overlay incl. RK4
    fig, axes = plt.subplots(1, 3, figsize=(14.2, 4.4))
    for name in ("Symplectic_Euler", "Stormer_Verlet", "RK4", "Yoshida4"):
        tr = longtime_traces[name]
        orbits = np.arange(1, len(tr["orbit_max_h"]) + 1)
        rh = np.maximum(np.array(tr["orbit_max_h"]), 1e-16)
        rl = np.maximum(np.array(tr["orbit_max_l"]), 1e-16)
        axes[0].semilogy(orbits, rh, color=colors[name], linewidth=1.7, label=labels[name])
        axes[1].semilogy(orbits, rl, color=colors[name], linewidth=1.7, label=labels[name])

    axes[0].set_title(r"(a) Per-Orbit Max Energy Error ($e=0.6$)")
    axes[0].set_xlabel(r"Orbit Index ($t / 2\pi$)")
    axes[0].set_ylabel(r"Per-Orbit $\max|\Delta H(t) / H_0|$")
    axes[0].legend(loc="center right", frameon=True)

    axes[1].set_title(r"(b) Per-Orbit Max Angular Momentum Drift")
    axes[1].set_xlabel(r"Orbit Index ($t / 2\pi$)")
    axes[1].set_ylabel(r"Per-Orbit $\max|\Delta L(t) / L_0|$")
    axes[1].legend(loc="center right", frameon=True)

    theta = np.linspace(0, 2 * math.pi, 360)
    e = 0.6
    r_ex = (1.0 - e * e) / (1.0 + e * np.cos(theta))
    axes[2].plot(r_ex * np.cos(theta), r_ex * np.sin(theta), "k-", linewidth=2.2, label="Exact Kepler ellipse")
    for name, style in (("Symplectic_Euler", "--"), ("Stormer_Verlet", "-."), ("RK4", "-"), ("Yoshida4", ":")):
        pts = np.array(longtime_traces[name]["trace_final_orbit"])
        axes[2].plot(pts[:, 0], pts[:, 1], style, color=colors[name], linewidth=1.5, alpha=0.9, label=f"{labels[name]} (100th)")
    axes[2].plot(0.0, 0.0, "ko", markersize=5, label="Central focus")
    axes[2].set_aspect("equal", adjustable="box")
    axes[2].set_ylim(-1.05, 1.25)
    axes[2].set_title(r"(c) 100th-Orbit Phase Trajectory")
    axes[2].set_xlabel("$q_x$")
    axes[2].set_ylabel("$q_y$")
    axes[2].legend(loc="upper left", frameon=True, fontsize=7.2)

    fig.suptitle(
        r"100-Orbit Conservation ($e=0.6$, $\Delta t \approx 0.01$; diverging Explicit Euler omitted in all panels, see Table 2)",
        fontsize=10.5,
        y=1.01,
    )
    fig.tight_layout()
    fig.savefig(OUT_FIG_DIR / "fig1_longtime_conservation.png", bbox_inches="tight")
    plt.close(fig)

    # Figure 2: 1-orbit step-size convergence + eccentricity breakdown boundary
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.8, 4.3))
    markers = {"Explicit_Euler": "x", "Symplectic_Euler": "d", "Stormer_Verlet": "o", "RK4": "s", "Yoshida4": "^"}
    for name, _, _ in METHODS:
        rows = [r for r in conv_data[name] if r["final_pos_err"] is not None]
        dts = [r["dt"] for r in rows]
        errs = [r["final_pos_err"] for r in rows]
        ax1.loglog(dts, errs, marker=markers[name], color=colors[name], linewidth=1.7, label=labels[name])
    ax1.set_title(r"(a) 1-Orbit Position Convergence ($e=0.6$)")
    ax1.set_xlabel(r"Time Step $\Delta t$")
    ax1.set_ylabel(r"Final Position Error $\|\mathbf{q}(2\pi)-\mathbf{q}^*(2\pi)\|_2$")
    ax1.legend(loc="lower right", frameon=True, fontsize=8.0)

    for name in ("Stormer_Verlet", "RK4", "Yoshida4"):
        rows = ecc_data[name]
        es = [r["eccentricity"] for r in rows]
        errs = [max(r["max_rel_energy_err"], 1e-16) for r in rows]
        ax2.semilogy(es, errs, marker=markers[name], color=colors[name], linewidth=1.8, label=labels[name])
    ax2.set_title(r"(b) High-Eccentricity Breakdown (20 Orbits, $\Delta t\approx 0.01$)")
    ax2.set_xlabel(r"Eccentricity $e$ (Pericenter $r_{\min} = 1 - e$)")
    ax2.set_ylabel(r"Max Relative Energy Error $\max|\Delta H/H_0|$")
    ax2.legend(loc="upper left", frameon=True)

    fig.tight_layout()
    fig.savefig(OUT_FIG_DIR / "fig2_convergence_and_eccentricity_boundary.png", bbox_inches="tight")
    plt.close(fig)


def main() -> int:
    e_main = 0.6
    # Experiment 1: 1-orbit convergence
    step_counts = [314, 628, 1256, 2512]
    conv_summary: dict[str, list[dict[str, Any]]] = {}
    for name, fn, force_evals in METHODS:
        rows: list[dict[str, Any]] = []
        for idx, n_steps in enumerate(step_counts):
            res = integrate_diagnostics(fn, e_main, 2.0 * math.pi, n_steps, record_orbit_envelopes=False)
            order = None
            if (
                idx > 0
                and rows[-1]["final_pos_err"] is not None
                and res["final_pos_err"] is not None
                and res["final_pos_err"] > 1e-13
            ):
                order = round(math.log(rows[-1]["final_pos_err"] / res["final_pos_err"]) / math.log(2.0), 4)
            rows.append(
                {
                    "n_steps": n_steps,
                    "force_evals_per_step": force_evals,
                    "dt": round(res["dt"], 6),
                    "final_pos_err": res["final_pos_err"],
                    "max_rel_energy_err": res["max_rel_energy_err"],
                    "observed_order": order,
                }
            )
        conv_summary[name] = rows

    # Experiment 2: 100-orbit long-time conservation + interleaved GC-off pure-solver runtime benchmark
    t_100 = 200.0 * math.pi
    n_100 = 62832
    pure_runtimes = benchmark_pure_runtimes_interleaved(METHODS, e_main, t_100, n_100, repeats=9)
    longtime_traces: dict[str, dict[str, Any]] = {}
    longtime_summary: dict[str, dict[str, Any]] = {}
    for name, fn, force_evals in METHODS:
        res = integrate_diagnostics(fn, e_main, t_100, n_100, record_orbit_envelopes=True)
        rt = pure_runtimes[name]
        longtime_traces[name] = res
        longtime_summary[name] = {
            "dt": res["dt"],
            "n_steps": res["n_steps"],
            "force_evals_per_step": force_evals,
            "total_force_evals": n_100 * force_evals,
            "diverged": res["diverged"],
            "max_rel_energy_err": res["max_rel_energy_err"],
            "final_rel_energy_err": res["final_rel_energy_err"],
            "max_rel_angmom_err": res["max_rel_angmom_err"],
            "final_pos_err": res["final_pos_err"],
            "precession_rad": res["precession_rad"],
            "pure_runtime_median_sec": rt["median_sec"],
            "pure_runtime_iqr_sec": rt["iqr_sec"],
            "pure_runtime_min_sec": rt["min_sec"],
            "pure_runtime_max_sec": rt["max_sec"],
            "pure_runtime_repeats": rt["repeats"],
        }

    # Experiment 3: Eccentricity breakdown (20 orbits, fixed dt ~ 0.01 -> 12566 steps)
    ecc_values = [0.1, 0.4, 0.6, 0.8, 0.9]
    ecc_summary: dict[str, list[dict[str, Any]]] = {}
    method_map = {name: fn for name, fn, _ in METHODS}
    for name in ("Stormer_Verlet", "RK4", "Yoshida4"):
        fn = method_map[name]
        rows = []
        for e_val in ecc_values:
            res = integrate_diagnostics(fn, e_val, 40.0 * math.pi, 12566, record_orbit_envelopes=False)
            rows.append(
                {
                    "eccentricity": e_val,
                    "r_min": round(1.0 - e_val, 3),
                    "diverged": res["diverged"],
                    "max_rel_energy_err": res["max_rel_energy_err"],
                    "max_rel_angmom_err": res["max_rel_angmom_err"],
                    "precession_rad": res["precession_rad"],
                }
            )
        ecc_summary[name] = rows

    metrics = {
        "article_id": "AIR-2026-0002",
        "provenance": _provenance_header(),
        "eccentricity_main": e_main,
        "convergence_1_orbit": conv_summary,
        "longtime_100_orbits": longtime_summary,
        "eccentricity_stress_20_orbits": ecc_summary,
    }

    OUT_METRICS.parent.mkdir(parents=True, exist_ok=True)
    OUT_METRICS.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    plot_figures(longtime_traces, conv_summary, ecc_summary)
    print(f"[AIR-2026-0002 Benchmark] Saved metrics -> {OUT_METRICS} and figures -> {OUT_FIG_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
