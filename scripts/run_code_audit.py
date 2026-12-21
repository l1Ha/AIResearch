#!/usr/bin/env python3
"""Audit external code/data attachment links (and optional legacy inline code) for AIResearch submissions."""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from yaml_util import load_yaml_file as load_yaml


def is_valid_http_url(url_str: str) -> bool:
    try:
        parsed = urlparse(url_str.strip())
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc) and "." in parsed.netloc
    except Exception:
        return False


def strip_html_tags(raw_html: str) -> str:
    no_script = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw_html, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", no_script)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def probe_url(url: str, timeout_sec: int = 15) -> dict[str, Any]:
    t0 = time.perf_counter()
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "AIResearch-Editorial-LinkAuditor/1.0"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            status_code = getattr(resp, "status", 200)
            content_type = resp.headers.get("Content-Type", "")
            raw_bytes = resp.read(32768)
            elapsed = round(time.perf_counter() - t0, 4)
            preview = ""
            if "html" in content_type.lower():
                title_m = re.search(r"<title[^>]*>(.*?)</title>", raw_bytes.decode("utf-8", "replace"), re.I | re.S)
                page_title = html.unescape(title_m.group(1)).strip() if title_m else ""
                body_snippet = strip_html_tags(raw_bytes.decode("utf-8", "replace"))[:1500]
                preview = f"Title: {page_title}\nExcerpt: {body_snippet}"
            elif any(t in content_type.lower() for t in ("text", "json", "xml", "yaml")):
                preview = raw_bytes.decode("utf-8", "replace")[:2000]
            else:
                preview = f"[Binary/Archive attachment, Content-Type={content_type}, first_chunk={len(raw_bytes)} bytes]"
            return {
                "url": url,
                "reachable": 200 <= status_code < 400,
                "http_status": status_code,
                "content_type": content_type,
                "elapsed_sec": elapsed,
                "preview": preview,
                "error": "",
            }
    except urllib.error.HTTPError as exc:
        return {
            "url": url,
            "reachable": False,
            "http_status": exc.code,
            "content_type": "",
            "elapsed_sec": round(time.perf_counter() - t0, 4),
            "preview": "",
            "error": f"HTTP {exc.code}: {exc.reason}",
        }
    except Exception as exc:
        return {
            "url": url,
            "reachable": False,
            "http_status": None,
            "content_type": "",
            "elapsed_sec": round(time.perf_counter() - t0, 4),
            "preview": "",
            "error": str(exc),
        }


def run_code_audit(
    sub_dir: Path,
    config_path: Path,
    probe_network: bool = False,
    install_deps: bool = False,
) -> dict[str, Any]:
    del install_deps  # Kept for CLI backward compatibility
    cfg = load_yaml(config_path)
    timeout_sec = int(cfg.get("attachment_audit", {}).get("probe_timeout_seconds", 15))
    meta = load_yaml(sub_dir / "metadata.yaml")

    attachments = meta.get("attachments") or {}
    code_url = str(attachments.get("code_url", "") or "").strip() if isinstance(attachments, dict) else ""
    data_url = str(attachments.get("data_url", "") or "").strip() if isinstance(attachments, dict) else ""
    description = str(attachments.get("description", "") or "").strip() if isinstance(attachments, dict) else ""

    urls_to_check: list[tuple[str, str]] = []
    if code_url:
        urls_to_check.append(("code_url", code_url))
    if data_url:
        urls_to_check.append(("data_url", data_url))

    if not urls_to_check:
        return {
            "has_links": False,
            "status": "no_attachment",
            "code_url": "",
            "data_url": "",
            "description": description,
            "checks": [],
        }

    checks: list[dict[str, Any]] = []
    any_invalid = False
    all_probed_ok = True

    for label, u in urls_to_check:
        if not is_valid_http_url(u):
            any_invalid = True
            all_probed_ok = False
            checks.append({"field": label, "url": u, "valid_format": False, "reachable": False, "error": "Invalid URL"})
        elif probe_network:
            probe_res = probe_url(u, timeout_sec=timeout_sec)
            probe_res["field"] = label
            probe_res["valid_format"] = True
            if not probe_res["reachable"]:
                all_probed_ok = False
            checks.append(probe_res)
        else:
            checks.append({"field": label, "url": u, "valid_format": True, "reachable": None, "error": ""})

    if any_invalid:
        status = "broken_link"
    elif probe_network:
        status = "link_verified" if all_probed_ok else "broken_link"
    else:
        status = "link_provided"

    return {
        "has_links": True,
        "status": status,
        "code_url": code_url,
        "data_url": data_url,
        "description": description,
        "checks": checks,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit attachment URLs for an AIResearch submission.")
    parser.add_argument("submission_dir", type=Path)
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--probe-network", action="store_true", help="Probe HTTP reachability of attachment links")
    parser.add_argument("--install-deps", action="store_true", help="Deprecated compatibility flag")
    parser.add_argument("--json-out", type=Path, default=None)
    args = parser.parse_args()

    result = run_code_audit(
        args.submission_dir,
        args.config,
        probe_network=args.probe_network,
    )
    rendered = json.dumps(result, ensure_ascii=False, indent=2)
    print(rendered)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(rendered, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
