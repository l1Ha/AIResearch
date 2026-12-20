"""Pure-stdlib reproducible benchmark comparing FD2 and Chebyshev spectral collocation."""

from __future__ import annotations

import json
import math
from pathlib import Path


def solve_fd2(n: int, kappa: float = 2.0) -> float:
    h = 1.0 / n
    xs = [i * h for i in range(1, n)]
    factor = math.pi**2 + kappa**2
    diag = [2.0 + (h * kappa) ** 2] * (n - 1)
    rhs = [(h**2) * factor * math.sin(math.pi * x) for x in xs]

    for i in range(1, n - 1):
        w = -1.0 / diag[i - 1]
        diag[i] -= -w
        rhs[i] -= w * rhs[i - 1]

    u = [0.0] * (n - 1)
    u[-1] = rhs[-1] / diag[-1]
    for i in range(n - 3, -1, -1):
        u[i] = (rhs[i] + u[i + 1]) / diag[i]

    return max(abs(ui - math.sin(math.pi * x)) for ui, x in zip(u, xs))


def gaussian_elimination(a: list[list[float]], b: list[float]) -> list[float]:
    m = len(b)
    mat = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(m):
        pivot = max(range(col, m), key=lambda r: abs(mat[r][col]))
        mat[col], mat[pivot] = mat[pivot], mat[col]
        for r in range(col + 1, m):
            factor = mat[r][col] / mat[col][col]
            for c in range(col, m + 1):
                mat[r][c] -= factor * mat[col][c]
    x = [0.0] * m
    for r in range(m - 1, -1, -1):
        s = mat[r][m] - sum(mat[r][c] * x[c] for c in range(r + 1, m))
        x[r] = s / mat[r][r]
    return x


def solve_chebyshev(n: int, kappa: float = 2.0) -> float:
    xi = [math.cos(j * math.pi / n) for j in range(n + 1)]
    c = [2.0 if (j == 0 or j == n) else 1.0 for j in range(n + 1)]
    d = [[0.0] * (n + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        for j in range(n + 1):
            if i != j:
                sign = -1.0 if ((i + j) % 2 == 1) else 1.0
                d[i][j] = (c[i] / c[j]) * sign / (xi[i] - xi[j])
        d[i][i] = -sum(d[i][k] for k in range(n + 1) if k != i)

    # Second derivative on [0, 1]: d/dx = 2 d/dxi => d^2/dx^2 = 4 D^2
    d2 = [[0.0] * (n + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        for j in range(n + 1):
            d2[i][j] = 4.0 * sum(d[i][k] * d[k][j] for k in range(n + 1))

    # Interior nodes i = 1..n-1: (-D2 + kappa^2 I) u = f(x_i)
    factor = math.pi**2 + kappa**2
    xs_int = [0.5 * (1.0 + xi[i]) for i in range(1, n)]
    lhs = []
    for idx_i, i in enumerate(range(1, n)):
        row = []
        for j in range(1, n):
            val = -d2[i][j] + (kappa**2 if i == j else 0.0)
            row.append(val)
        lhs.append(row)
    rhs = [factor * math.sin(math.pi * x) for x in xs_int]
    u_int = gaussian_elimination(lhs, rhs)
    return max(abs(ui - math.sin(math.pi * x)) for ui, x in zip(u_int, xs_int))


def main() -> None:
    fd_rows = []
    prev = None
    for n in (32, 64, 128):
        err = solve_fd2(n)
        order = math.log2(prev / err) if prev is not None else None
        fd_rows.append({"n": n, "max_error": err, "order": round(order, 4) if order else None})
        prev = err

    cheb_rows = [{"n": n, "max_error": solve_chebyshev(n)} for n in (8, 12, 16)]

    summary = {
        "fd2": fd_rows,
        "chebyshev": cheb_rows,
        "spectral_machine_precision_reached": cheb_rows[-1]["max_error"] < 1e-14,
        "fd2_second_order_verified": abs(fd_rows[-1]["order"] - 2.0) < 0.01,
    }
    out_dir = Path("results")
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    assert summary["spectral_machine_precision_reached"]
    assert summary["fd2_second_order_verified"]


if __name__ == "__main__":
    main()
