"""Minimal reproducible experiment template for AIResearch submissions."""

from __future__ import annotations

import json
import math
import time
from pathlib import Path


def solve_helmholtz_1d(n: int, kappa: float = 2.0) -> tuple[float, float]:
    """Second-order finite-difference verification against exact solution u(x)=sin(pi*x)."""
    t0 = time.perf_counter()
    h = 1.0 / n
    xs = [i * h for i in range(1, n)]
    rhs_factor = math.pi**2 + kappa**2

    # Tridiagonal Thomas solver: (-u_{i-1} + (2 + h^2 kappa^2) u_i - u_{i+1}) / h^2 = f_i
    diag = [2.0 + (h * kappa) ** 2] * (n - 1)
    rhs = [(h**2) * rhs_factor * math.sin(math.pi * x) for x in xs]

    for i in range(1, n - 1):
        w = -1.0 / diag[i - 1]
        diag[i] -= w * (-1.0)
        rhs[i] -= w * rhs[i - 1]

    u = [0.0] * (n - 1)
    u[-1] = rhs[-1] / diag[-1]
    for i in range(n - 3, -1, -1):
        u[i] = (rhs[i] + u[i + 1]) / diag[i]

    max_err = max(abs(ui - math.sin(math.pi * x)) for ui, x in zip(u, xs))
    elapsed = time.perf_counter() - t0
    return max_err, elapsed


def main() -> None:
    records = []
    prev_err = None
    for n in (32, 64, 128):
        err, elapsed = solve_helmholtz_1d(n)
        order = math.log2(prev_err / err) if prev_err is not None else None
        records.append(
            {
                "grid_n": n,
                "max_abs_error": round(err, 10),
                "observed_order": round(order, 4) if order is not None else None,
                "elapsed_sec": round(elapsed, 6),
            }
        )
        prev_err = err

    out_dir = Path("results")
    out_dir.mkdir(parents=True, exist_ok=True)
    summary = {"benchmark": "1D Helmholtz FD2", "records": records, "verified_second_order": records[-1]["observed_order"] > 1.98}
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    assert summary["verified_second_order"], "Convergence order verification failed!"


if __name__ == "__main__":
    main()
