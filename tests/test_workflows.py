"""Guards for the GitHub Actions workflows in `.github/workflows/`.

Regression for bf34b3e: the lines of an embedded `python3 -c '...'` snippet were
indented to satisfy the YAML block scalar, and the code passed to Python kept that
indentation, so the step (the submission-folder detection every PR depends on) died
with `IndentationError: unexpected indent` before anything ran.  These tests check
every `steps[].run` script: valid YAML, valid bash, and every inline Python snippet
compiles.
"""

from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
WORKFLOW_DIR = REPO_ROOT / ".github" / "workflows"

GH_EXPR = re.compile(r"\$\{\{.*?\}\}", re.S)
# `python3 -c '...'` / `python -c "..."` (the code itself contains no matching quote)
PY_INLINE = re.compile(r"""python3?\s+-c\s+(['"])(.*?)\1""", re.S)


def _run_scripts() -> list[tuple[str, str, str, str]]:
    items: list[tuple[str, str, str, str]] = []
    for wf in sorted(list(WORKFLOW_DIR.glob("*.yml")) + list(WORKFLOW_DIR.glob("*.yaml"))):
        data = yaml.safe_load(wf.read_text(encoding="utf-8"))
        for job_id, job in ((data or {}).get("jobs") or {}).items():
            for idx, step in enumerate((job or {}).get("steps") or []):
                run = step.get("run")
                if isinstance(run, str) and run.strip():
                    items.append((wf.name, str(job_id), str(step.get("name") or f"step {idx}"), run))
    return items


ALL_RUNS = _run_scripts()
IDS = [f"{wf}:{job}:{step[:48]}" for wf, job, step, _ in ALL_RUNS]


def test_workflows_are_loaded() -> None:
    files = list(WORKFLOW_DIR.glob("*.yml")) + list(WORKFLOW_DIR.glob("*.yaml"))
    assert files, "no workflow files found"
    assert len(ALL_RUNS) >= 20, f"expected the run scripts of all workflow jobs, found {len(ALL_RUNS)}"


@pytest.mark.parametrize("wf,job,step,run", ALL_RUNS, ids=IDS)
def test_run_blocks_are_valid_yaml_and_bash(wf: str, job: str, step: str, run: str) -> None:
    assert run.strip(), f"{wf}:{job}:{step} is empty"
    if shutil.which("bash") is None:
        pytest.skip("bash not available")
    script = GH_EXPR.sub("GH_EXPR", run)
    proc = subprocess.run(["bash", "-n"], input=script, text=True, capture_output=True, check=False)
    assert proc.returncode == 0, f"{wf}:{job}:{step} is not valid bash:\n{proc.stderr}"


@pytest.mark.parametrize("wf,job,step,run", ALL_RUNS, ids=IDS)
def test_inline_python_snippets_compile(wf: str, job: str, step: str, run: str) -> None:
    for _quote, code in PY_INLINE.findall(run):
        try:
            compile(code, f"{wf}:{job}:{step}", "exec")
        except SyntaxError as exc:  # pragma: no cover - only on a broken workflow
            pytest.fail(
                f"{wf}:{job}:{step}: inline Python does not compile ({exc.msg}, line {exc.lineno}). "
                "A multi-line `python3 -c '...'` snippet must not be indented inside the YAML block "
                "scalar: keep it on one line or dedent it at run time.\n--- code ---\n" + code
            )
