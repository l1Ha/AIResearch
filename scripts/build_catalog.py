#!/usr/bin/env python3
"""Build static reader catalog (`docs/data/papers.json`) and copy published assets into `docs/papers/`
so GitHub Pages serves manuscripts, code zip packages, and open AI peer reviews directly to readers."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import shutil
import sys
from pathlib import Path
from typing import Any

import yaml


def load_yaml(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def build_bibtex(article_id: str, meta: dict[str, Any], pub_date: str, journal_title: str) -> str:
    authors = " and ".join(a.get("name", "Unknown") for a in (meta.get("authors") or []))
    year = pub_date[:4] if len(pub_date) >= 4 else "2026"
    cite_key = article_id.lower().replace("-", "_")
    return (
        f"@article{{{cite_key},\n"
        f"  title = {{{meta.get('title', '')}}},\n"
        f"  author = {{{authors}}},\n"
        f"  journal = {{{journal_title}}},\n"
        f"  year = {{{year}}},\n"
        f"  volume = {{{year}}},\n"
        f"  eid = {{{article_id}}},\n"
        f"  note = {{Autonomy Level: {meta.get('autonomy_level', 'N/A')}}}\n"
        f"}}"
    )


def build_catalog(config_path: Path, docs_dir: Path) -> dict[str, Any]:
    cfg = load_yaml(config_path)
    published_root = Path(cfg["submission"]["published_dir"])
    repo_slug = os.environ.get("GITHUB_REPOSITORY", cfg["journal"].get("repository_slug", "")).strip()

    papers_web_root = docs_dir / "papers"
    if papers_web_root.exists():
        shutil.rmtree(papers_web_root)
    papers_web_root.mkdir(parents=True, exist_ok=True)

    entries: list[dict[str, Any]] = []

    if published_root.is_dir():
        for pub_dir in sorted(published_root.iterdir(), reverse=True):
            rec_file = pub_dir / "publication_record.json"
            if not pub_dir.is_dir() or not rec_file.is_file():
                continue

            rec = json.loads(rec_file.read_text(encoding="utf-8"))
            article_id = rec["article_id"]
            meta = rec["metadata"]
            review = rec["review"]

            # Copy public artifacts to docs/papers/<article_id>/ for zero-backend GitHub Pages access
            target_web_dir = papers_web_root / article_id
            shutil.copytree(pub_dir, target_web_dir)

            paper_rel = str(meta.get("paper_file", "paper.md"))
            paper_path = pub_dir / paper_rel
            manuscript_text = (
                paper_path.read_text(encoding="utf-8", errors="replace")
                if paper_path.is_file() and paper_path.suffix.lower() in {".md", ".tex"}
                else ""
            )

            bib_rel = str(meta.get("bib_file", "")).strip()
            references_raw = (
                (pub_dir / bib_rel).read_text(encoding="utf-8", errors="replace")
                if bib_rel and (pub_dir / bib_rel).is_file()
                else ""
            )

            pdf_rel = str(meta.get("pdf_file", "")).strip()
            code_archive = rec.get("code_archive", "")

            entries.append(
                {
                    "article_id": article_id,
                    "published_date": rec.get("published_date", ""),
                    "published_at": rec.get("published_at", ""),
                    "pr_number": rec.get("pr_number"),
                    "title": meta.get("title", ""),
                    "authors": meta.get("authors", []),
                    "autonomy_level": meta.get("autonomy_level", ""),
                    "discipline": meta.get("discipline", ""),
                    "keywords": meta.get("keywords", []),
                    "abstract": str(meta.get("abstract", "")).strip(),
                    "ai_disclosure": meta.get("ai_disclosure", {}),
                    "overall_score": review.get("overall_score", 0.0),
                    "tier": review.get("tier", "Standard"),
                    "decision": review.get("decision", "Accept"),
                    "reviewer_model": review.get("reviewer_model", ""),
                    "reviewed_at": review.get("reviewed_at", ""),
                    "dimension_scores": review.get("dimension_scores", {}),
                    "review_summary": review.get("summary", ""),
                    "code_audit_assessment": review.get("code_audit_assessment", ""),
                    "strengths": review.get("strengths", []),
                    "major_issues": review.get("major_issues", []),
                    "minor_issues": review.get("minor_issues", []),
                    "questions_for_authors": review.get("questions_for_authors", []),
                    "code_verified": review.get("code_audit", {}).get("status") == "passed",
                    "code_audit": review.get("code_audit", {}),
                    "code_language": (meta.get("code_attachment") or {}).get("language", ""),
                    "code_license": (meta.get("code_attachment") or {}).get("license", ""),
                    "manuscript_format": paper_path.suffix.lower().lstrip("."),
                    "manuscript_text": manuscript_text,
                    "references_bib": references_raw,
                    "links": {
                        "manuscript": f"papers/{article_id}/{paper_rel}",
                        "pdf": f"papers/{article_id}/{pdf_rel}" if pdf_rel else "",
                        "code_zip": f"papers/{article_id}/{code_archive}" if code_archive else "",
                        "review_json": f"papers/{article_id}/publication_record.json",
                    },
                    "citation_bibtex": build_bibtex(
                        article_id,
                        meta,
                        rec.get("published_date", "2026-12-21"),
                        cfg["journal"]["title"],
                    ),
                }
            )

    # Default sort: highest score first, then newest date
    entries.sort(key=lambda x: (x["published_date"], x["overall_score"]), reverse=True)

    catalog = {
        "journal": {
            "title": cfg["journal"]["title"],
            "short_name": cfg["journal"]["short_name"],
            "id_prefix": cfg["journal"]["id_prefix"],
            "repository_slug": repo_slug,
            "accept_threshold": cfg["scoring"]["accept_threshold"],
            "featured_threshold": cfg["scoring"]["featured_threshold"],
        },
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_papers": len(entries),
        "papers": entries,
    }

    data_dir = docs_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    out_json = data_dir / "papers.json"
    out_json.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")

    # Also emit a JS bundle fallback (`docs/data/papers.js`) so opening `docs/index.html` locally via file:// works without CORS!
    out_js = data_dir / "papers.js"
    out_js.write_text(
        "window.AIRESEARCH_CATALOG = " + json.dumps(catalog, ensure_ascii=False, indent=2) + ";\n",
        encoding="utf-8",
    )

    print(f"[AIResearch Catalog] Indexed {len(entries)} published paper(s) -> {out_json}")
    return catalog


def main() -> int:
    parser = argparse.ArgumentParser(description="Build reader portal JSON catalog.")
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--docs-dir", type=Path, default=Path("docs"))
    args = parser.parse_args()

    build_catalog(args.config, args.docs_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
