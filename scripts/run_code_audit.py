#!/usr/bin/env python3
"""Execute attached code reproducibility benchmark in an isolated working copy."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import yaml


def load_yaml(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def run_code_audit(
    sub_dir: Path,
    config_path: Path,
    install_deps: bool = False,
) -> dict[str, Any]:
    cfg = load_yaml(config_path)
    timeout_sec = int(cfg.get("code_audit", {}).get("timeout_seconds", 180))
    meta = load_yaml(sub_dir / "metadata.yaml")
    code_cfg = meta.get("code_attachment", {}) or {}

    if not code_cfg.get("included"):
        return {
            "executed": False,
            "status": "no_code_attached",
            "exit_code": None,
            "elapsed_sec": 0.0,
            "artifacts_verified": [],
            "artifacts_missing": [],
            "stdout_tail": "",
            "stderr_tail": "",
            "artifact_previews": {},
        }

    code_rel = str(code_cfg.get("path", "code")).strip()
    src_code_dir = sub_dir / code_rel
    reproduce_cmd = str(code_cfg.get("reproduce_command", "")).strip()
    install_cmd = str(code_cfg.get("install_command", "")).strip()
    expected_artifacts = [str(x) for x in (code_cfg.get("expected_artifacts") or [])]

    if not src_code_dir.is_dir():
        return {
            "executed": False,
            "status": "code_dir_missing",
            "exit_code": None,
            "elapsed_sec": 0.0,
            "artifacts_verified": [],
            "artifacts_missing": expected_artifacts,
            "stdout_tail": "",
            "stderr_tail": f"Directory {src_code_dir} does not exist.",
            "artifact_previews": {},
        }

    if not reproduce_cmd:
        return {
            "executed": False,
            "status": "no_reproduce_command",
            "exit_code": None,
            "elapsed_sec": 0.0,
            "artifacts_verified": [],
            "artifacts_missing": expected_artifacts,
            "stdout_tail": "",
            "stderr_tail": "No reproduce_command declared in metadata.yaml.",
            "artifact_previews": {},
        }

    # Copy code directory into a temporary sandbox so runs cannot mutate the submission tree
    with tempfile.TemporaryDirectory(prefix="airesearch_audit_") as tmp_root:
        work_dir = Path(tmp_root) / "code"
        shutil.copytree(src_code_dir, work_dir)

        # Strip sensitive environment variables (API keys, tokens) before running untrusted code
        clean_env = {
            k: v
            for k, v in os.environ.items()
            if not any(secret in k.upper() for secret in ("KEY", "TOKEN", "SECRET", "PASSWORD"))
        }
        clean_env["PYTHONUNBUFFERED"] = "1"

        if install_deps and install_cmd:
            dep_proc = subprocess.run(
                install_cmd,
                shell=True,
                cwd=work_dir,
                env=clean_env,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
            )
            if dep_proc.returncode != 0:
                return {
                    "executed": False,
                    "status": "dependency_install_failed",
                    "exit_code": dep_proc.returncode,
                    "elapsed_sec": 0.0,
                    "artifacts_verified": [],
                    "artifacts_missing": expected_artifacts,
                    "stdout_tail": dep_proc.stdout[-3000:],
                    "stderr_tail": dep_proc.stderr[-3000:],
                    "artifact_previews": {},
                }

        t0 = time.perf_counter()
        try:
            proc = subprocess.run(
                reproduce_cmd,
                shell=True,
                cwd=work_dir,
                env=clean_env,
                capture_output=True,
                text=True,
                timeout=timeout_sec,
            )
            elapsed = time.perf_counter() - t0
            verified: list[str] = []
            missing: list[str] = []
            previews: dict[str, str] = {}

            for rel_art in expected_artifacts:
                art_path = work_dir / rel_art
                if art_path.is_file() and art_path.stat().st_size > 0:
                    verified.append(rel_art)
                    if art_path.suffix.lower() in {".json", ".csv", ".txt", ".md"}:
                        previews[rel_art] = art_path.read_text(encoding="utf-8", errors="replace")[:4000]
                else:
                    missing.append(rel_art)

            passed = proc.returncode == 0 and len(missing) == 0
            return {
                "executed": True,
                "status": "passed" if passed else "failed",
                "command": reproduce_cmd,
                "exit_code": proc.returncode,
                "elapsed_sec": round(elapsed, 4),
                "artifacts_verified": verified,
                "artifacts_missing": missing,
                "stdout_tail": proc.stdout[-4000:],
                "stderr_tail": proc.stderr[-4000:],
                "artifact_previews": previews,
            }
        except subprocess.TimeoutExpired as exc:
            elapsed = time.perf_counter() - t0
            return {
                "executed": True,
                "status": "timeout",
                "command": reproduce_cmd,
                "exit_code": -1,
                "elapsed_sec": round(elapsed, 4),
                "artifacts_verified": [],
                "artifacts_missing": expected_artifacts,
                "stdout_tail": (exc.stdout or "")[-2000:] if isinstance(exc.stdout, str) else "",
                "stderr_tail": f"Execution exceeded timeout of {timeout_sec}s.",
                "artifact_previews": {},
            }


def main() -> int:
    parser = argparse.ArgumentParser(description="Run reproducibility code audit for a submission.")
    parser.add_argument("submission_dir", type=Path)
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--install-deps", action="store_true", help="Run install_command before reproduce_command")
    parser.add_argument("--json-out", type=Path, default=None)
    args = parser.parse_args()

    result = run_code_audit(args.submission_dir, args.config, install_deps=args.install_deps)
    rendered = json.dumps(result, ensure_ascii=False, indent=2)
    print(rendered)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(rendered, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
