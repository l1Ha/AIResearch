#!/usr/bin/env python3
"""Render static per-article HTML pages (`docs/papers/<ARTICLE_ID>/index.html`).

Delegates to `build_catalog.py` so every static article page consistently includes
full Markdown/figure/PDF rendering, Google Scholar Highwire meta tags, Schema.org
JSON-LD, AI-training opt-out headers, and anti-abuse reader rating summaries.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from build_catalog import build_catalog


def main() -> int:
    parser = argparse.ArgumentParser(description="Build static per-article HTML pages via unified catalog builder.")
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--docs-dir", type=Path, default=Path("docs"))
    parser.add_argument("--published-dir", type=Path, default=Path("published"))
    args = parser.parse_args()
    del args.published_dir  # Resolved authoritatively from config/journal_config.yaml
    build_catalog(args.config, args.docs_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
