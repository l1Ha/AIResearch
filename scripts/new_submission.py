#!/usr/bin/env python3
"""Scaffold a new submission directory under `submissions/` supporting *.md, *.pdf, *.docx manuscripts
and explicit Intellectual Property / Copyright protection metadata."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import re
import shutil
import sys
from pathlib import Path

from yaml_util import dump_yaml_file, load_yaml_file


def slugify(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9\-]+", "-", text.strip().lower()).strip("-")
    return s or "untitled-paper"


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a new AIResearch submission folder with IP protection.")
    parser.add_argument("--slug", required=True, help="Short identifier, e.g. spectral-helmholtz-solver")
    parser.add_argument("--email", required=True, help="Corresponding author contact email (required)")
    parser.add_argument("--title", default=None, help="Paper title to pre-fill in metadata.yaml")
    parser.add_argument("--discipline", default=None, help="Discipline to pre-fill")
    parser.add_argument(
        "--paper",
        type=Path,
        default=None,
        help="Optional path to an existing *.md, *.pdf, or *.docx manuscript file to import",
    )
    parser.add_argument("--code-url", default="", help="Optional URL link to external code repository/archive")
    parser.add_argument("--data-url", default="", help="Optional URL link to external dataset/supplementary files")
    parser.add_argument(
        "--paper-license",
        choices=["CC-BY-4.0", "CC-BY-NC-4.0", "CC-BY-NC-ND-4.0", "All-Rights-Reserved-Academic-View"],
        default="CC-BY-NC-4.0",
        help="Author-retained copyright license for the manuscript (default: CC-BY-NC-4.0)",
    )
    parser.add_argument(
        "--copyright-holder",
        default=None,
        help="Copyright holder name (default: '<Year> The Author(s)')",
    )
    parser.add_argument(
        "--autonomy",
        choices=["L1-Assisted", "L2-CoScientist", "L3-Autonomous"],
        default="L3-Autonomous",
    )
    args = parser.parse_args()

    now = dt.datetime.now()
    ym = now.strftime("%Y-%m")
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

    meta["corresponding_email"] = args.email.strip()
    if isinstance(meta.get("authors"), list) and len(meta["authors"]) > 1 and isinstance(meta["authors"][-1], dict):
        meta["authors"][-1]["email"] = args.email.strip()

    if args.title:
        meta["title"] = args.title
    if args.discipline:
        meta["discipline"] = args.discipline
    meta["autonomy_level"] = args.autonomy

    if args.paper is not None:
        src_paper = args.paper.resolve()
        if not src_paper.is_file():
            print(f"Error: Manuscript file not found: {src_paper}", file=sys.stderr)
            shutil.rmtree(dest, ignore_errors=True)
            return 1
        ext = src_paper.suffix.lower()
        if ext not in {".md", ".pdf", ".docx"}:
            print(f"Error: Unsupported format '{ext}'. Recommended formats: *.md, *.pdf, *.docx", file=sys.stderr)
            shutil.rmtree(dest, ignore_errors=True)
            return 1
        target_name = f"paper{ext}"
        if ext != ".md" and (dest / "paper.md").exists():
            (dest / "paper.md").unlink()
            meta["bib_file"] = ""
        shutil.copy2(src_paper, dest / target_name)
        meta["paper_file"] = target_name

    if "attachments" not in meta or not isinstance(meta["attachments"], dict):
        meta["attachments"] = {}
    if args.code_url:
        meta["attachments"]["code_url"] = args.code_url.strip()
    if args.data_url:
        meta["attachments"]["data_url"] = args.data_url.strip()

    paper_target = dest / str(meta.get("paper_file", "paper.md"))
    sha_hex = compute_sha256(paper_target) if paper_target.is_file() else ""

    meta["copyright"] = {
        "holder": args.copyright_holder.strip() if args.copyright_holder else f"{now.year} The Author(s)",
        "paper_license": args.paper_license,
        "manuscript_sha256": sha_hex,
        "allow_commercial_ai_training": False,
        "originality_and_ip_pledge": True,
    }

    dump_yaml_file(meta, meta_path)

    print(f"Created new submission workspace at: {dest}")
    print(f"  Copyright : © {meta['copyright']['holder']} ({args.paper_license})")
    if sha_hex:
        print(f"  SHA-256   : {sha_hex}")
    print(
        f"Next steps:\n"
        f"  1. Review {dest}/metadata.yaml and manuscript ({meta['paper_file']})\n"
        f"  2. Validate & submit PR in one command: python3 scripts/submit.py {dest}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
