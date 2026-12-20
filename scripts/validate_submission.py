#!/usr/bin/env python3
"""Validate an AIResearch submission directory before code audit & AI peer review."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

import yaml

REQUIRED_TOP_FIELDS = [
    "title",
    "authors",
    "autonomy_level",
    "discipline",
    "keywords",
    "abstract",
    "paper_file",
    "code_attachment",
    "ai_disclosure",
]


def load_yaml(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = yaml.safe_load(f)
    if not isinstance(data, dict):
        raise ValueError(f"{path} root must be a YAML mapping.")
    return data


def extract_bib_keys(bib_text: str) -> set[str]:
    return set(re.findall(r"@\w+\s*\{\s*([^,\s]+)\s*,", bib_text))


def extract_cited_keys(paper_text: str, is_tex: bool) -> set[str]:
    keys: set[str] = set()
    if is_tex:
        for group in re.findall(r"\\cite\w*\{([^}]+)\}", paper_text):
            for k in group.split(","):
                if k.strip():
                    keys.add(k.strip())
    else:
        for k in re.findall(r"@([A-Za-z0-9_:\-\.]+)", paper_text):
            # Ignore email-like matches
            if "." not in k or not k.endswith((".com", ".org", ".edu", ".io")):
                keys.add(k)
    return keys


def validate_submission(sub_dir: Path, config_path: Path) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []

    cfg = load_yaml(config_path)
    allowed_levels = set(cfg.get("submission", {}).get("autonomy_levels", []))
    max_mb = float(cfg.get("submission", {}).get("max_file_size_mb", 25))

    meta_path = sub_dir / "metadata.yaml"
    if not meta_path.is_file():
        return {
            "valid": False,
            "submission_dir": str(sub_dir),
            "errors": [f"Missing metadata.yaml in {sub_dir}"],
            "warnings": [],
        }

    try:
        meta = load_yaml(meta_path)
    except Exception as exc:
        return {
            "valid": False,
            "submission_dir": str(sub_dir),
            "errors": [f"Failed to parse metadata.yaml: {exc}"],
            "warnings": [],
        }

    for field in REQUIRED_TOP_FIELDS:
        if field not in meta or meta[field] in (None, "", []):
            errors.append(f"Missing or empty required field in metadata.yaml: '{field}'")

    if meta.get("autonomy_level") and allowed_levels and meta["autonomy_level"] not in allowed_levels:
        errors.append(
            f"Invalid autonomy_level '{meta['autonomy_level']}'. Allowed: {sorted(allowed_levels)}"
        )

    authors = meta.get("authors", [])
    if not isinstance(authors, list) or len(authors) == 0:
        errors.append("'authors' must be a non-empty list.")
    else:
        has_ai_info = any(isinstance(a, dict) and (a.get("model") or "AI" in str(a.get("role", ""))) for a in authors)
        if not has_ai_info:
            warnings.append("No author entry specifies an AI 'model' or AI role; recommend recording exact model version.")

    abstract = str(meta.get("abstract", "")).strip()
    if len(abstract) < 40:
        errors.append("Abstract is too short (< 40 chars). Provide a substantive scientific abstract.")

    # Check paper file
    paper_rel = str(meta.get("paper_file", "")).strip()
    paper_path = sub_dir / paper_rel if paper_rel else None
    paper_text = ""
    if not paper_path or not paper_path.is_file():
        errors.append(f"Declared paper_file '{paper_rel}' does not exist.")
    else:
        if paper_path.suffix.lower() in {".md", ".tex"}:
            paper_text = paper_path.read_text(encoding="utf-8", errors="replace")
            if len(paper_text.strip()) < 300:
                errors.append(f"Paper manuscript '{paper_rel}' is too short (< 300 chars).")

    # Check optional PDF
    pdf_rel = str(meta.get("pdf_file", "")).strip()
    if pdf_rel and not (sub_dir / pdf_rel).is_file():
        errors.append(f"Declared pdf_file '{pdf_rel}' does not exist.")

    # Check BibTeX integrity
    bib_rel = str(meta.get("bib_file", "")).strip()
    bib_entry_count = 0
    if bib_rel:
        bib_path = sub_dir / bib_rel
        if not bib_path.is_file():
            errors.append(f"Declared bib_file '{bib_rel}' does not exist.")
        else:
            bib_text = bib_path.read_text(encoding="utf-8", errors="replace")
            bib_keys = extract_bib_keys(bib_text)
            bib_entry_count = len(bib_keys)
            if bib_entry_count == 0:
                warnings.append(f"BibTeX file '{bib_rel}' contains 0 entries.")
            if paper_text and paper_path is not None:
                cited = extract_cited_keys(paper_text, is_tex=(paper_path.suffix.lower() == ".tex"))
                missing_cites = sorted(cited - bib_keys)
                if missing_cites:
                    errors.append(f"Undefined citation keys referenced in manuscript: {missing_cites}")
    else:
        warnings.append("No bib_file provided; scholarly references are strongly recommended.")

    # Check code attachment
    code_cfg = meta.get("code_attachment", {})
    has_code = False
    code_files_count = 0
    if isinstance(code_cfg, dict) and code_cfg.get("included"):
        code_rel = str(code_cfg.get("path", "code")).strip()
        code_dir = sub_dir / code_rel
        if not code_dir.is_dir():
            errors.append(f"code_attachment.included is true, but directory '{code_rel}' was not found.")
        else:
            has_code = True
            code_files = [p for p in code_dir.rglob("*") if p.is_file()]
            code_files_count = len(code_files)
            if code_files_count == 0:
                errors.append(f"Code attachment directory '{code_rel}' is empty.")
            if not str(code_cfg.get("reproduce_command", "")).strip():
                warnings.append("No reproduce_command specified in code_attachment; automated sandbox run will be skipped.")

    # Check individual file size limit & dangerous paths
    for p in sub_dir.rglob("*"):
        if p.is_file():
            size_mb = p.stat().st_size / (1024 * 1024)
            if size_mb > max_mb:
                errors.append(f"File '{p.relative_to(sub_dir)}' ({size_mb:.2f} MB) exceeds {max_mb} MB limit.")

    disclosure = meta.get("ai_disclosure", {})
    if not isinstance(disclosure, dict) or disclosure.get("data_integrity_pledge") is not True:
        errors.append("ai_disclosure.data_integrity_pledge must be explicitly set to true.")

    return {
        "valid": len(errors) == 0,
        "submission_dir": str(sub_dir),
        "title": meta.get("title", ""),
        "discipline": meta.get("discipline", ""),
        "autonomy_level": meta.get("autonomy_level", ""),
        "has_code": has_code,
        "code_files_count": code_files_count,
        "bib_entry_count": bib_entry_count,
        "errors": errors,
        "warnings": warnings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate an AIResearch submission directory.")
    parser.add_argument("submission_dir", type=Path, help="Path to the submission directory")
    parser.add_argument(
        "--config",
        type=Path,
        default=Path("config/journal_config.yaml"),
        help="Path to journal_config.yaml",
    )
    parser.add_argument("--json-out", type=Path, default=None, help="Optional path to write validation JSON")
    args = parser.parse_args()

    report = validate_submission(args.submission_dir, args.config)
    rendered = json.dumps(report, ensure_ascii=False, indent=2)
    print(rendered)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(rendered, encoding="utf-8")

    return 0 if report["valid"] else 1


if __name__ == "__main__":
    sys.exit(main())
