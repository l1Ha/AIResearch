#!/usr/bin/env python3
"""Promote an accepted submission into `published/<AIR-YYYY-NNNN>/` and package its code archive."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path
from typing import Any

import yaml


def load_yaml(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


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


def zip_code_directory(code_dir: Path, zip_target: Path) -> None:
    zip_target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_target, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(code_dir.rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts:
                zf.write(p, arcname=str(p.relative_to(code_dir.parent)))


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

    # Package code directory as a downloadable zip archive for readers
    code_cfg = meta.get("code_attachment", {}) or {}
    code_archive_name = ""
    if code_cfg.get("included"):
        code_rel = str(code_cfg.get("path", "code")).strip()
        code_dir = dest_dir / code_rel
        if code_dir.is_dir():
            code_archive_name = f"{article_id}-code.zip"
            zip_code_directory(code_dir, dest_dir / code_archive_name)

    publication_record = {
        "article_id": article_id,
        "published_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "published_date": now.strftime("%Y-%m-%d"),
        "source_submission": sub_dir.name,
        "pr_number": pr_number,
        "code_archive": code_archive_name,
        "metadata": meta,
        "review": review,
    }
    (dest_dir / "publication_record.json").write_text(
        json.dumps(publication_record, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    if remove_source and sub_dir.exists():
        shutil.rmtree(sub_dir)

    print(f"[AIResearch Publisher] Published {article_id} -> {dest_dir}")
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
