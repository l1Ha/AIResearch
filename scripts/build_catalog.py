#!/usr/bin/env python3
"""Build static reader catalog (`docs/data/papers.json` & `papers.js`) supporting *.md, *.pdf, *.docx manuscripts,
author contact email, external attachment links, and SHA-256 Intellectual Property certificates."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import shutil
import sys
from pathlib import Path
from typing import Any

from extract_manuscript import extract_manuscript_text
from yaml_util import load_yaml_file as load_yaml


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def build_bibtex(
    article_id: str,
    meta: dict[str, Any],
    pub_date: str,
    journal_title: str,
    cp_holder: str,
    paper_license: str,
) -> str:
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
        f"  copyright = {{{cp_holder} ({paper_license})}},\n"
        f"  note = {{Autonomy Level: {meta.get('autonomy_level', 'N/A')}; License: {paper_license}}}\n"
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

            target_web_dir = papers_web_root / article_id
            shutil.copytree(pub_dir, target_web_dir)

            paper_rel = str(meta.get("paper_file", "paper.md")).strip()
            paper_path = pub_dir / paper_rel
            paper_ext = paper_path.suffix.lower().lstrip(".") if paper_path.is_file() else "md"
            manuscript_sha256 = rec.get("manuscript_sha256") or (
                compute_sha256(paper_path) if paper_path.is_file() else ""
            )
            try:
                manuscript_text = extract_manuscript_text(paper_path) if paper_path.is_file() else ""
            except Exception:
                manuscript_text = ""

            bib_rel = str(meta.get("bib_file", "")).strip()
            references_raw = (
                (pub_dir / bib_rel).read_text(encoding="utf-8", errors="replace")
                if bib_rel and (pub_dir / bib_rel).is_file()
                else ""
            )

            att = meta.get("attachments") or {}
            code_url = str(att.get("code_url", "") if isinstance(att, dict) else rec.get("code_url", "")).strip()
            data_url = str(att.get("data_url", "") if isinstance(att, dict) else rec.get("data_url", "")).strip()
            att_desc = str(att.get("description", "") if isinstance(att, dict) else "").strip()
            att_license = str(att.get("license", "") if isinstance(att, dict) else "").strip()

            cp = meta.get("copyright") or rec.get("copyright") or {}
            cp_holder = str(cp.get("holder", "2026 The Author(s)")).strip()
            paper_license = str(cp.get("paper_license", "CC-BY-NC-4.0")).strip()
            allow_ai_train = bool(cp.get("allow_commercial_ai_training", False))

            legacy_zip = rec.get("code_archive", "")
            corr_email = str(meta.get("corresponding_email") or rec.get("corresponding_email") or "").strip()

            att_audit = review.get("attachment_audit") or review.get("code_audit") or {}
            att_status = att_audit.get("status", "no_attachment")
            has_verified_link = bool(code_url or data_url or legacy_zip) and att_status in {
                "link_verified",
                "link_provided",
                "passed",
            }

            entries.append(
                {
                    "article_id": article_id,
                    "published_date": rec.get("published_date", ""),
                    "published_at": rec.get("published_at", ""),
                    "pr_number": rec.get("pr_number"),
                    "title": meta.get("title", ""),
                    "corresponding_email": corr_email,
                    "copyright": {
                        "holder": cp_holder,
                        "paper_license": paper_license,
                        "allow_commercial_ai_training": allow_ai_train,
                        "manuscript_sha256": manuscript_sha256,
                    },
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
                    "ip_attribution_assessment": review.get("ip_attribution_assessment", ""),
                    "code_audit_assessment": review.get("attachment_assessment") or review.get("code_audit_assessment", ""),
                    "strengths": review.get("strengths", []),
                    "major_issues": review.get("major_issues", []),
                    "minor_issues": review.get("minor_issues", []),
                    "questions_for_authors": review.get("questions_for_authors", []),
                    "code_verified": has_verified_link,
                    "attachment_audit": att_audit,
                    "attachment_description": att_desc,
                    "code_license": att_license,
                    "manuscript_format": paper_ext,
                    "manuscript_text": manuscript_text,
                    "references_bib": references_raw,
                    "links": {
                        "manuscript": f"papers/{article_id}/{paper_rel}",
                        "pdf": f"papers/{article_id}/{paper_rel}" if paper_ext == "pdf" else "",
                        "docx": f"papers/{article_id}/{paper_rel}" if paper_ext == "docx" else "",
                        "code_url": code_url,
                        "data_url": data_url,
                        "code_zip": f"papers/{article_id}/{legacy_zip}" if legacy_zip else "",
                        "review_json": f"papers/{article_id}/publication_record.json",
                    },
                    "citation_bibtex": build_bibtex(
                        article_id,
                        meta,
                        rec.get("published_date", "2026-12-21"),
                        cfg["journal"]["title"],
                        cp_holder,
                        paper_license,
                    ),
                }
            )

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
