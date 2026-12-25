#!/usr/bin/env python3
"""Deterministic numerical benchmark for AIR-2026-0001:
1D reaction-diffusion Dirichlet BVP (-u''(x) + kappa^2 u(x) = f(x), x in [0, 1], u(0)=u(1)=0).

Compares FD2 (2nd-order central difference), FD4 (4th-order compact Numerov),
and Chebyshev Gauss-Lobatto spectral collocation across three regimes:
  A. Smooth analytical solution (kappa = 2.0, u*(x) = sin(pi x))
  B. Stiff boundary-layer solution (kappa = 20.0, u*(x) = 1 - cosh(kappa(x-1/2))/cosh(kappa/2))
  C. Non-smooth C^2 \\ C^3 regularity degradation boundary (kappa = 2.0, u*(x) = 1/8 - |x - 1/2|^3)

Exports exact JSON metrics with full provenance headers and renders publication figures
directly from computed arrays.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import platform
import statistics
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Callable

import matplotlib
import numpy as np

matplotlib.use("Agg")
import matplotlib.pyplot as plt

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_METRICS = REPO_ROOT / "benchmarks" / "results" / "air_2026_0001_metrics.json"
OUT_FIG_DIR = REPO_ROOT / "published" / "AIR-2026-0001" / "figures"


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


def chebyshev_diff_matrix(n: int) -> tuple[np.ndarray, np.ndarray]:
    """Standard Gauss-Lobatto Chebyshev nodes on [-1, 1] and differentiation matrix D (Trefethen 2000)."""
    idx = np.arange(n + 1, dtype=np.float64)
    xi = np.cos(math.pi * idx / n)
    c = np.ones(n + 1, dtype=np.float64)
    c[0] = 2.0
    c[-1] = 2.0
    c *= (-1.0) ** idx
    X = np.tile(xi, (n + 1, 1)).T
    dX = X - X.T
    D = np.outer(c, 1.0 / c) / (dX + np.eye(n + 1))
    D -= np.diag(np.sum(D, axis=1))
    return xi, D


def _solve_fd2_once(n: int, kappa: float, rhs_fn: Callable[[np.ndarray], np.ndarray]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    h = 1.0 / n
    x = np.linspace(0.0, 1.0, n + 1)
    m = n - 1
    main_diag = np.full(m, 2.0 / (h * h) + kappa * kappa, dtype=np.float64)
    off_diag = np.full(m - 1, -1.0 / (h * h), dtype=np.float64)
    A = np.diag(main_diag) + np.diag(off_diag, 1) + np.diag(off_diag, -1)
    u_int = np.linalg.solve(A, rhs_fn(x[1:-1]))
    u = np.zeros(n + 1, dtype=np.float64)
    u[1:-1] = u_int
    return x, u, A


def _solve_numerov_fd4_once(n: int, kappa: float, rhs_fn: Callable[[np.ndarray], np.ndarray]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """4th-order compact Numerov discretization for -u'' + kappa^2 u = f with u(0)=u(1)=0."""
    h = 1.0 / n
    x = np.linspace(0.0, 1.0, n + 1)
    m = n - 1
    k2 = kappa * kappa
    main_diag = np.full(m, 2.0 / (h * h) + (10.0 / 12.0) * k2, dtype=np.float64)
    off_diag = np.full(m - 1, -1.0 / (h * h) + (1.0 / 12.0) * k2, dtype=np.float64)
    A = np.diag(main_diag) + np.diag(off_diag, 1) + np.diag(off_diag, -1)
    f_all = rhs_fn(x)
    rhs = (f_all[:-2] + 10.0 * f_all[1:-1] + f_all[2:]) / 12.0
    u_int = np.linalg.solve(A, rhs)
    u = np.zeros(n + 1, dtype=np.float64)
    u[1:-1] = u_int
    return x, u, A


def _solve_chebyshev_once(n: int, kappa: float, rhs_fn: Callable[[np.ndarray], np.ndarray]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    xi, D = chebyshev_diff_matrix(n)
    x = 0.5 * (1.0 + xi)
    D2 = 4.0 * (D @ D)
    A = -D2[1:-1, 1:-1] + (kappa * kappa) * np.eye(n - 1)
    u_int = np.linalg.solve(A, rhs_fn(x[1:-1]))
    u = np.zeros(n + 1, dtype=np.float64)
    u[1:-1] = u_int
    return x, u, A


def _run_timed_solver(
    fn: Callable[[int, float, Callable[[np.ndarray], np.ndarray]], tuple[np.ndarray, np.ndarray, np.ndarray]],
    n: int,
    kappa: float,
    rhs_fn: Callable[[np.ndarray], np.ndarray],
    repeats: int = 7,
) -> tuple[np.ndarray, np.ndarray, float, float]:
    # Warm-up run + median wall time across repeated solves; exact SVD cond_2 computed outside timing
    x, u, A = fn(n, kappa, rhs_fn)
    cond = float(np.linalg.cond(A))
    timings: list[float] = []
    for _ in range(repeats):
        t0 = time.perf_counter()
        fn(n, kappa, rhs_fn)
        timings.append(time.perf_counter() - t0)
    return x, u, float(statistics.median(timings)), cond


def run_regime(
    name: str,
    kappa: float,
    u_exact_fn: Callable[[np.ndarray], np.ndarray],
    rhs_fn: Callable[[np.ndarray], np.ndarray],
    fd2_ns: list[int],
    fd4_ns: list[int],
    cheb_ns: list[int],
) -> dict[str, Any]:
    out: dict[str, Any] = {"name": name, "kappa": kappa, "methods": {}}
    solvers = [
        ("FD2", _solve_fd2_once, fd2_ns),
        ("Numerov_FD4", _solve_numerov_fd4_once, fd4_ns),
        ("Chebyshev", _solve_chebyshev_once, cheb_ns),
    ]
    for label, fn, ns in solvers:
        rows: list[dict[str, Any]] = []
        for idx, n in enumerate(ns):
            x, u, elapsed_med, cond = _run_timed_solver(fn, n, kappa, rhs_fn)
            u_ex = u_exact_fn(x)
            diff = np.abs(u - u_ex)
            l_inf = float(np.max(diff))
            nodal_rms = float(np.sqrt(np.mean(diff * diff)))
            mae = float(np.mean(diff))
            assert mae <= nodal_rms + 1e-16 and nodal_rms <= l_inf + 1e-16, "Error norm invariant violated!"
            order = None
            if idx > 0 and rows[-1]["l_inf"] > 1e-14 and l_inf > 1e-14:
                order = float(math.log(rows[-1]["l_inf"] / l_inf) / math.log(n / rows[-1]["N"]))
            rows.append(
                {
                    "N": n,
                    "l_inf": l_inf,
                    "l2_rms": nodal_rms,
                    "mae": mae,
                    "observed_order": round(order, 4) if order is not None else None,
                    "cond_2": cond,
                    "runtime_median_sec": round(elapsed_med, 6),
                }
            )
        out["methods"][label] = rows
    return out


def plot_figures(metrics: dict[str, Any]) -> None:
    OUT_FIG_DIR.mkdir(parents=True, exist_ok=True)
    plt.rcParams.update(
        {
            "font.size": 10,
            "axes.titlesize": 11,
            "axes.labelsize": 10,
            "legend.fontsize": 9,
            "axes.grid": True,
            "grid.alpha": 0.3,
            "savefig.dpi": 300,
        }
    )

    colors = {"FD2": "#0072B2", "Numerov_FD4": "#009E73", "Chebyshev": "#D55E00"}
    markers = {"FD2": "o", "Numerov_FD4": "s", "Chebyshev": "^"}
    labels = {"FD2": "FD2 (2nd-order central)", "Numerov_FD4": "Numerov FD4 (4th-order)", "Chebyshev": "Chebyshev collocation"}

    # Figure 1: Convergence across all 3 regimes
    fig, axes = plt.subplots(1, 3, figsize=(13.5, 4.2), sharey=True)
    regime_keys = [
        ("smooth_k2", r"(a) Smooth $u^*(x)=\sin(\pi x)$, $\kappa=2$"),
        ("boundary_layer_k20", r"(b) Boundary Layer, $\kappa=20$"),
        ("nonsmooth_c2_k2", r"(c) $C^2 \setminus C^3$: $\frac{1}{8}-|x-\frac{1}{2}|^3$"),
    ]
    for ax, (rk, title) in zip(axes, regime_keys):
        reg = metrics["regimes"][rk]
        for mkey in ("FD2", "Numerov_FD4", "Chebyshev"):
            rows = reg["methods"][mkey]
            ns = [r["N"] for r in rows]
            errs = [max(r["l_inf"], 1e-16) for r in rows]
            ax.loglog(ns, errs, marker=markers[mkey], color=colors[mkey], linewidth=1.8, markersize=5.5, label=labels[mkey])
        ax.set_title(title)
        ax.set_xlabel("Grid / Polynomial Degree $N$")
        ax.set_ylim(1e-16, 1e0)
    axes[0].set_ylabel(r"Nodal Max Error $\|u_N - u^*\|_{\infty,\mathrm{nodal}}$")
    axes[0].legend(loc="upper right", frameon=True, fontsize=8.5)
    fig.tight_layout()
    fig.savefig(OUT_FIG_DIR / "fig1_convergence_and_regimes.png", bbox_inches="tight")
    plt.close(fig)

    # Figure 2: Conditioning & Boundary Layer Resolution
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(10.4, 4.2))
    reg_s = metrics["regimes"]["smooth_k2"]
    for mkey in ("FD2", "Numerov_FD4", "Chebyshev"):
        rows = reg_s["methods"][mkey]
        ns = [r["N"] for r in rows]
        conds = [r["cond_2"] for r in rows]
        ax1.loglog(ns, conds, marker=markers[mkey], color=colors[mkey], linewidth=1.8, label=labels[mkey])

    # Exact log-log reference slopes: O(N^2) and O(N^4) with matched X and Y arrays
    n_ref2 = np.array([16.0, 256.0])
    n_ref4 = np.array([8.0, 64.0])
    ax1.loglog(n_ref2, 0.35 * n_ref2**2, "k--", alpha=0.55, linewidth=1.1, label=r"$O(N^2)$ slope guide")
    ax1.loglog(n_ref4, 0.02 * n_ref4**4, "k:", alpha=0.65, linewidth=1.2, label=r"$O(N^4)$ slope guide")
    ax1.set_title(r"(a) Exact Matrix Condition Number $\kappa_2(A)$ ($\kappa=2$)")
    ax1.set_xlabel("Discrete Size $N$")
    ax1.set_ylabel(r"Condition Number $\kappa_2(A)$")
    ax1.legend(loc="upper left", frameon=True, fontsize=8.3)

    x_fine = np.linspace(0.0, 1.0, 400)
    k = 20.0
    u_bl = 1.0 - np.cosh(k * (x_fine - 0.5)) / np.cosh(0.5 * k)
    x_cheb, u_cheb, _ = _solve_chebyshev_once(16, k, lambda arr: np.full_like(arr, k * k))
    x_fd2, u_fd2, _ = _solve_fd2_once(16, k, lambda arr: np.full_like(arr, k * k))
    ax2.plot(x_fine, u_bl, "k-", linewidth=2.0, label=r"Exact ($\kappa=20$)")
    ax2.plot(x_cheb, u_cheb, "^", color=colors["Chebyshev"], markersize=6.5, label="Chebyshev ($N=16$)")
    ax2.plot(x_fd2, u_fd2, "o--", color=colors["FD2"], markersize=4.5, alpha=0.85, label="FD2 ($N=16$)")
    ax2.set_title(r"(b) Stiff Boundary Layer Resolution at $N=16$ ($\kappa=20$)")
    ax2.set_xlabel("$x$")
    ax2.set_ylabel("$u(x)$")
    ax2.legend(loc="lower center", frameon=True, fontsize=8.5)

    fig.tight_layout()
    fig.savefig(OUT_FIG_DIR / "fig2_conditioning_and_boundary_layer.png", bbox_inches="tight")
    plt.close(fig)


def main() -> int:
    k_smooth = 2.0
    reg_a = run_regime(
        name="Smooth analytical solution u*(x) = sin(pi x)",
        kappa=k_smooth,
        u_exact_fn=lambda x: np.sin(math.pi * x),
        rhs_fn=lambda x: (math.pi**2 + k_smooth**2) * np.sin(math.pi * x),
        fd2_ns=[16, 32, 64, 128, 256, 512],
        fd4_ns=[16, 32, 64, 128, 256],
        cheb_ns=[4, 8, 12, 16, 24, 32, 48, 64],
    )

    k_bl = 20.0
    reg_b = run_regime(
        name="Stiff boundary layer u*(x) = 1 - cosh(20(x-1/2))/cosh(10)",
        kappa=k_bl,
        u_exact_fn=lambda x: 1.0 - np.cosh(k_bl * (x - 0.5)) / np.cosh(0.5 * k_bl),
        rhs_fn=lambda x: np.full_like(x, k_bl * k_bl),
        fd2_ns=[16, 32, 64, 128, 256],
        fd4_ns=[16, 32, 64, 128, 256],
        cheb_ns=[8, 16, 24, 32, 48, 64],
    )

    # C^2 \ C^3 solution: u''(x) = -6|x - 1/2| is continuous, u''' has a jump discontinuity at x = 1/2
    k_ns = 2.0
    reg_c = run_regime(
        name="C^2 \\ C^3 solution u*(x) = 1/8 - |x - 1/2|^3 (even N places x=1/2 on a node)",
        kappa=k_ns,
        u_exact_fn=lambda x: 0.125 - np.abs(x - 0.5) ** 3,
        rhs_fn=lambda x: 6.0 * np.abs(x - 0.5) + (k_ns**2) * (0.125 - np.abs(x - 0.5) ** 3),
        fd2_ns=[16, 32, 64, 128, 256],
        fd4_ns=[16, 32, 64, 128, 256],
        cheb_ns=[8, 16, 32, 64, 128],
    )

    metrics = {
        "article_id": "AIR-2026-0001",
        "provenance": _provenance_header(),
        "norm_note": "l_inf, l2_rms, and mae are unweighted discrete nodal errors over all N+1 grid/collocation points including zero-error Dirichlet endpoints.",
        "regimes": {
            "smooth_k2": reg_a,
            "boundary_layer_k20": reg_b,
            "nonsmooth_c2_k2": reg_c,
        },
    }

    OUT_METRICS.parent.mkdir(parents=True, exist_ok=True)
    OUT_METRICS.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    plot_figures(metrics)
    print(f"[AIR-2026-0001 Benchmark] Saved metrics -> {OUT_METRICS} and figures -> {OUT_FIG_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
