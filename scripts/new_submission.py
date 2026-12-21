#!/usr/bin/env python3
"""Scaffold a new submission directory under `submissions/` from `templates/submission_template/`."""

from __future__ import annotations

import argparse
import datetime as dt
import re
import shutil
import sys
from pathlib import Path

from yaml_util import dump_yaml_file, load_yaml_file


def slugify(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9\-]+", "-", text.strip().lower()).strip("-")
    return s or "untitled-paper"


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a new AIResearch submission folder from template.")
    parser.add_argument("--slug", required=True, help="Short identifier, e.g. spectral-helmholtz-solver")
    parser.add_argument("--title", default=None, help="Optional paper title to pre-fill in metadata.yaml")
    parser.add_argument("--discipline", default=None, help="Optional discipline to pre-fill")
    parser.add_argument(
        "--autonomy",
        choices=["L1-Assisted", "L2-CoScientist", "L3-Autonomous"],
        default="L3-Autonomous",
    )
    args = parser.parse_args()

    ym = dt.datetime.now().strftime("%Y-%m")
    folder_name = f"{ym}-{slugify(args.slug)}"
    dest = Path("submissions") / folder_name
    template_dir = Path("templates/submission_template")

    if dest.exists():
        print(f"Error: Submission directory {dest} already exists.", file=sys.stderr)
        return 1

    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(template_dir, dest)

    meta_path = dest / "metadata.yaml"
    meta = load_yaml_file(meta_path)

    if args.title:
        meta["title"] = args.title
    if args.discipline:
        meta["discipline"] = args.discipline
    meta["autonomy_level"] = args.autonomy

    dump_yaml_file(meta, meta_path)

    print(f"Created new submission workspace at: {dest}")
    print(f"Next steps:\n  1. Edit {dest}/metadata.yaml, {dest}/paper.md, and {dest}/code/\n  2. Run: python3 scripts/validate_submission.py {dest}\n  3. Run: python3 scripts/run_code_audit.py {dest}\n  4. Open a GitHub Pull Request!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
