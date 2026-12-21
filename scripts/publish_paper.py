#!/usr/bin/env python3
"""Promote an accepted submission (*.md, *.pdf, *.docx) into `published/<AIR-YYYY-NNNN>/`
with permanent SHA-256 cryptographic priority & copyright certificate record."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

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
) -> Path:
    cfg = load_yaml(config_path)
    published_root = Path(cfg["submission"]["published_dir"])
    prefix = cfg["journal"]["id_prefix"]
    now = dt.datetime.now(dt.timezone.utc)

    review = json.loads(review_json.read_text(encoding="utf-8"))
    meta = load_yaml(sub_dir / "metadata.yaml")

    if article_id is None:
        article_id = next_article_id(published_root, prefix, now.year)

    dest_dir = published_root / article_id
    if dest_dir.exists():
        shutil.rmtree(dest_dir)
    shutil.copytree(sub_dir, dest_dir)

    paper_rel = str(meta.get("paper_file", "paper.md")).strip()
    paper_path = dest_dir / paper_rel
    sha_hex = compute_sha256(paper_path) if paper_path.is_file() else ""

    att = meta.get("attachments") or {}
    cp = meta.get("copyright") or {}
    publication_record = {
        "article_id": article_id,
        "published_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "published_date": now.strftime("%Y-%m-%d"),
        "source_submission": sub_dir.name,
        "pr_number": pr_number,
        "corresponding_email": meta.get("corresponding_email", ""),
        "manuscript_sha256": sha_hex,
        "copyright": {
            "holder": cp.get("holder", f"{now.year} The Author(s)"),
            "paper_license": cp.get("paper_license", "CC-BY-NC-4.0"),
            "allow_commercial_ai_training": bool(cp.get("allow_commercial_ai_training", False)),
            "author_retained_copyright": True,
        },
        "code_url": att.get("code_url", "") if isinstance(att, dict) else "",
        "data_url": att.get("data_url", "") if isinstance(att, dict) else "",
        "metadata": meta,
        "review": review,
    }
    (dest_dir / "publication_record.json").write_text(
        json.dumps(publication_record, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    if remove_source and sub_dir.exists():
        shutil.rmtree(sub_dir)

    print(f"[AIResearch Publisher] Published {article_id} -> {dest_dir} (SHA-256: {sha_hex[:16]}...)")
    return dest_dir


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish an accepted AIResearch submission.")
    parser.add_argument("submission_dir", type=Path)
    parser.add_argument("--review-json", type=Path, required=True)
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--article-id", type=str, default=None)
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
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
