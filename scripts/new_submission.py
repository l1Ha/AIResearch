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
from typing import Any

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


def parse_authors_cli(raw: str, email: str) -> list[dict[str, str]]:
    """Parse comma-separated author entries such as 'SciAgent-01 [gemini-2.5-pro], Alice Smith'."""
    authors: list[dict[str, str]] = []
    for part in [x.strip() for x in re.split(r"[,，]+", raw) if x.strip()]:
        m = re.match(r"^(.+?)\s*\[([^\]]+)\]\s*$", part)
        if m:
            authors.append(
                {
                    "name": m.group(1).strip(),
                    "role": "AI Lead Researcher",
                    "model": m.group(2).strip(),
                    "affiliation": "Autonomous Research Group",
                }
            )
        else:
            authors.append(
                {
                    "name": part,
                    "role": "Corresponding Author",
                    "email": email,
                    "affiliation": "Independent / Academic Research",
                }
            )
    if authors and not any("email" in a for a in authors):
        authors[-1]["email"] = email
    return authors


def main() -> int:
    parser = argparse.ArgumentParser(description="Create a new AIResearch submission folder with IP protection.")
    parser.add_argument("--slug", required=True, help="Short identifier, e.g. spectral-helmholtz-solver")
    parser.add_argument("--email", required=True, help="Corresponding author contact email (required)")
    parser.add_argument("--title", default=None, help="Paper title to pre-fill in metadata.yaml")
    parser.add_argument("--discipline", default=None, help="Discipline to pre-fill")
    parser.add_argument("--abstract", default=None, help="Paper abstract (>= 40 chars)")
    parser.add_argument("--keywords", default=None, help="Comma-separated keywords")
    parser.add_argument(
        "--authors",
        default=None,
        help="Comma-separated authors, e.g. 'SciAgent [gemini-2.5-pro], Jane Doe'",
    )
    parser.add_argument(
        "--paper",
        type=Path,
        default=None,
        help="Optional path to an existing *.md, *.pdf, or *.docx manuscript file to import",
    )
    parser.add_argument("--bib", type=Path, default=None, help="Optional path to an existing .bib file to import")
    parser.add_argument("--code-url", default="", help="Optional URL link to external code repository/archive")
    parser.add_argument("--data-url", default="", help="Optional URL link to external dataset/supplementary files")
    parser.add_argument(
        "--metrics-url",
        default="",
        help="Encouraged (AI-readable): direct URL to machine-readable numerical results (JSON/CSV/Parquet, e.g. metrics.json)",
    )
    parser.add_argument(
        "--structured-data-url",
        default="",
        help="Encouraged (AI-readable): direct URL to structured dataset/benchmark archive (HuggingFace/Zenodo/Parquet/HDF5/CSV)",
    )
    parser.add_argument(
        "--schema-api-url",
        default="",
        help="Optional (AI-readable): direct URL to Data Dictionary, JSON Schema, OpenAPI, Notebook, or inference endpoint",
    )
    parser.add_argument(
        "--ai-formats",
        default="",
        help="Optional comma-separated AI-readable format tags (e.g. 'markdown,json,csv,python,bibtex')",
    )
    parser.add_argument("--framework", default=None, help="AI generation framework / agent toolchain")
    parser.add_argument("--human-intervention", default=None, help="Description of human contribution & oversight")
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
        "--allow-commercial-ai-training",
        action="store_true",
        help="Opt in to commercial AI training (default: false / opt-out protected)",
    )
    parser.add_argument(
        "--autonomy",
        choices=["L1-Assisted", "L2-CoScientist", "L3-Autonomous"],
        default="L3-Autonomous",
    )
    args = parser.parse_args()

    now = dt.datetime.now(dt.timezone.utc)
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
    meta: dict[str, Any] = load_yaml_file(meta_path)

    meta["corresponding_email"] = args.email.strip()
    if args.authors:
        parsed_authors = parse_authors_cli(args.authors, args.email.strip())
        if parsed_authors:
            meta["authors"] = parsed_authors
    elif isinstance(meta.get("authors"), list) and len(meta["authors"]) > 1 and isinstance(meta["authors"][-1], dict):
        meta["authors"][-1]["email"] = args.email.strip()
        meta["authors"][-1].pop("orcid", None)

    if args.title:
        meta["title"] = args.title.strip()
    if args.discipline:
        meta["discipline"] = args.discipline.strip()
    if args.abstract:
        meta["abstract"] = args.abstract.strip()
    if args.keywords:
        kws = [k.strip() for k in re.split(r"[,，;；]+", args.keywords) if k.strip()]
        if kws:
            meta["keywords"] = kws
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

    if args.bib is not None:
        src_bib = args.bib.resolve()
        if not src_bib.is_file():
            print(f"Error: BibTeX file not found: {src_bib}", file=sys.stderr)
            shutil.rmtree(dest, ignore_errors=True)
            return 1
        shutil.copy2(src_bib, dest / "references.bib")
        meta["bib_file"] = "references.bib"

    if "attachments" not in meta or not isinstance(meta["attachments"], dict):
        meta["attachments"] = {}
    if args.code_url:
        meta["attachments"]["code_url"] = args.code_url.strip()
    if args.data_url:
        meta["attachments"]["data_url"] = args.data_url.strip()
    if args.metrics_url:
        meta["attachments"]["metrics_url"] = args.metrics_url.strip()
    if args.structured_data_url:
        meta["attachments"]["structured_data_url"] = args.structured_data_url.strip()
    if args.schema_api_url:
        meta["attachments"]["schema_or_api_url"] = args.schema_api_url.strip()
    if args.ai_formats:
        fmts = [f.strip().lower() for f in re.split(r"[,，;；\s]+", args.ai_formats) if f.strip()]
        if fmts:
            meta["attachments"]["ai_readable_formats"] = fmts

    if "ai_disclosure" not in meta or not isinstance(meta["ai_disclosure"], dict):
        meta["ai_disclosure"] = {"data_integrity_pledge": True}
    if args.framework:
        meta["ai_disclosure"]["generation_framework"] = args.framework.strip()
    if args.human_intervention:
        meta["ai_disclosure"]["human_intervention"] = args.human_intervention.strip()
    meta["ai_disclosure"]["data_integrity_pledge"] = True

    paper_target = dest / str(meta.get("paper_file", "paper.md"))
    sha_hex = compute_sha256(paper_target) if paper_target.is_file() else ""

    meta["copyright"] = {
        "holder": args.copyright_holder.strip() if args.copyright_holder else f"{now.year} The Author(s)",
        "paper_license": args.paper_license,
        "manuscript_sha256": sha_hex,
        "allow_commercial_ai_training": bool(args.allow_commercial_ai_training),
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
        f"  2. Pre-flight check + local review: python3 scripts/submit.py {dest} --check-only --run-review\n"
        f"  3. Validate & submit PR in one command: python3 scripts/submit.py {dest} --probe-links"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
