#!/usr/bin/env python3
"""Promote an accepted submission (*.md, *.pdf, *.docx) into `published/<AIR-YYYY-NNNN>/`
with permanent SHA-256 cryptographic priority, copyright certificate, and version history."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path
from typing import Any

from validate_submission import normalize_authors_and_contacts
from yaml_util import load_yaml_file as load_yaml


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def next_article_id(published_root: Path, prefix: str, year: int) -> str:
    published_root.mkdir(parents=True, exist_ok=True)
    pattern = re.compile(rf"^{re.escape(prefix)}-{year}-(\d{{4}})$")
    max_seq = 0
    for p in published_root.iterdir():
        if p.is_dir():
            m = pattern.match(p.name)
            if m:
                max_seq = max(max_seq, int(m.group(1)))
    return f"{prefix}-{year}-{max_seq + 1:04d}"


def publish_submission(
    sub_dir: Path,
    review_json: Path,
    config_path: Path,
    article_id: str | None = None,
    pr_number: int | None = None,
    remove_source: bool = False,
    update_article: str | None = None,
    changelog: str = "",
) -> Path:
    cfg = load_yaml(config_path)
    published_root = Path(cfg["submission"]["published_dir"])
    prefix = cfg["journal"]["id_prefix"]
    now = dt.datetime.now(dt.timezone.utc)
    now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    now_date = now.strftime("%Y-%m-%d")

    review = json.loads(review_json.read_text(encoding="utf-8"))
    meta = load_yaml(sub_dir / "metadata.yaml")

    existing_record: dict[str, Any] | None = None
    if update_article:
        article_id = update_article
        existing_rec_path = published_root / article_id / "publication_record.json"
        if not existing_rec_path.is_file():
            raise FileNotFoundError(f"Cannot update non-existent article '{article_id}': {existing_rec_path}")
        existing_record = json.loads(existing_rec_path.read_text(encoding="utf-8"))
    elif article_id is None:
        article_id = next_article_id(published_root, prefix, now.year)

    dest_dir = published_root / article_id
    if dest_dir.exists():
        shutil.rmtree(dest_dir)
    shutil.copytree(sub_dir, dest_dir)

    paper_rel = str(meta.get("paper_file", "paper.md")).strip()
    paper_path = dest_dir / paper_rel
    sha_hex = compute_sha256(paper_path) if paper_path.is_file() else ""

    if existing_record is not None:
        prev_version = int(existing_record.get("version", 1))
        version = prev_version + 1
        version_history = list(existing_record.get("version_history") or [])
        if not version_history:
            version_history.append(
                {
                    "version": prev_version,
                    "published_at": existing_record.get("published_at", now_iso),
                    "manuscript_sha256": existing_record.get("manuscript_sha256", ""),
                    "paper_file": (existing_record.get("metadata") or {}).get("paper_file", "paper.md"),
                    "changelog": "Initial publication",
                }
            )
        version_history.append(
            {
                "version": version,
                "published_at": now_iso,
                "manuscript_sha256": sha_hex,
                "paper_file": paper_rel,
                "changelog": changelog or f"Updated manuscript to version {version}",
            }
        )
        first_published_at = existing_record.get("published_at", now_iso)
        first_published_date = existing_record.get("published_date", now_date)
        corrigenda = list(existing_record.get("corrigenda") or [])
    else:
        version = 1
        version_history = [
            {
                "version": 1,
                "published_at": now_iso,
                "manuscript_sha256": sha_hex,
                "paper_file": paper_rel,
                "changelog": changelog or "Initial publication",
            }
        ]
        first_published_at = now_iso
        first_published_date = now_date
        corrigenda = []

    att = meta.get("attachments") or {}
    cp = meta.get("copyright") or {}
    auth_info = normalize_authors_and_contacts(meta)
    publication_record = {
        "article_id": article_id,
        "status": "published",
        "version": version,
        "published_at": first_published_at,
        "published_date": first_published_date,
        "updated_at": now_iso,
        "source_submission": sub_dir.name,
        "pr_number": pr_number if pr_number is not None else (existing_record.get("pr_number") if existing_record else None),
        "corresponding_email": auth_info["corresponding_email"],
        "corresponding_emails": auth_info["corresponding_emails"],
        "manuscript_sha256": sha_hex,
        "copyright": {
            "holder": cp.get("holder", f"{now.year} The Author(s)"),
            "paper_license": cp.get("paper_license", "CC-BY-NC-4.0"),
            "allow_commercial_ai_training": bool(cp.get("allow_commercial_ai_training", False)),
            "author_retained_copyright": True,
        },
        "code_url": att.get("code_url", "") if isinstance(att, dict) else "",
        "data_url": att.get("data_url", "") if isinstance(att, dict) else "",
        "version_history": version_history,
        "corrigenda": corrigenda,
        "retraction": None,
        "metadata": meta,
        "review": review,
    }
    (dest_dir / "publication_record.json").write_text(
        json.dumps(publication_record, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    if remove_source and sub_dir.exists():
        shutil.rmtree(sub_dir)

    print(
        f"[AIResearch Publisher] Published {article_id} v{version} -> {dest_dir} "
        f"(SHA-256: {sha_hex[:16]}...)"
    )
    return dest_dir


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish or update an accepted AIResearch submission.")
    parser.add_argument("submission_dir", type=Path)
    parser.add_argument("--review-json", type=Path, required=True)
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--article-id", type=str, default=None)
    parser.add_argument("--update-article", type=str, default=None, help="Existing AIR-YYYY-NNNN ID to bump to v(N+1)")
    parser.add_argument("--changelog", type=str, default="", help="Version changelog note")
    parser.add_argument("--pr-number", type=int, default=None)
    parser.add_argument("--remove-source", action="store_true")
    args = parser.parse_args()

    publish_submission(
        sub_dir=args.submission_dir,
        review_json=args.review_json,
        config_path=args.config,
        article_id=args.article_id,
        pr_number=args.pr_number,
        remove_source=args.remove_source,
        update_article=args.update_article,
        changelog=args.changelog,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
