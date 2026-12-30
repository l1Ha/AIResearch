#!/usr/bin/env python3
"""Article Read (View) and Download Metrics Engine for AIResearch.

Provides:
  1. Durable archival snapshots stored per published article in
     `published/<ARTICLE_ID>/article_metrics.json` (never touching the manuscript
     file itself, so SHA-256 priority digests remain untouched).
  2. Server-side anti-inflation dedup & IP rate limiting (`UsageAntiSpamGuard`)
     used by `scripts/submission_portal_server.py` (`POST /api/metrics/event`).
  3. Optional CLI synchronization (`--sync-remote`) that reads live public
     counter totals (e.g., Abacus `GET /info/<namespace>/<key>`) and merges
     monotonic `max(local, remote)` snapshots into `published/*/article_metrics.json`
     so counts are archived in git and rolling TTLs never expire.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any

from yaml_util import load_yaml_file

DEFAULT_CONFIG_PATH = Path("config/journal_config.yaml")
ARTICLE_ID_RE = re.compile(r"^[A-Z]+-\d{4}-\d{4}$")
VALID_EVENTS = {"view", "download"}


def load_usage_metrics_config(config_path: Path = DEFAULT_CONFIG_PATH) -> dict[str, Any]:
    defaults: dict[str, Any] = {
        "enabled": True,
        "provider": "abacus",
        "endpoint": "https://abacus.jasoncameron.dev",
        "namespace": "l1ha-airesearch-v1",
        "view_dedup_seconds": 1800,
        "download_dedup_seconds": 120,
        "gateway_max_events_per_ip_per_hour": 120,
    }
    if config_path and config_path.is_file():
        cfg = load_yaml_file(config_path)
        raw = cfg.get("usage_metrics")
        if isinstance(raw, dict):
            defaults.update({k: v for k, v in raw.items() if v is not None})
    return defaults


def _utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def metrics_file_for_article(pub_dir: Path) -> Path:
    return pub_dir / "article_metrics.json"


def load_article_metrics(pub_dir: Path, article_id: str | None = None) -> dict[str, Any]:
    art_id = article_id or pub_dir.name
    default_payload = {
        "article_id": art_id,
        "views": 0,
        "downloads": 0,
        "updated_at": "",
    }
    path = metrics_file_for_article(pub_dir)
    if not path.is_file():
        return default_payload
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return default_payload
        return {
            "article_id": str(raw.get("article_id") or art_id),
            "views": max(0, int(raw.get("views", 0) or 0)),
            "downloads": max(0, int(raw.get("downloads", 0) or 0)),
            "updated_at": str(raw.get("updated_at") or ""),
        }
    except Exception:
        return default_payload


def save_article_metrics(pub_dir: Path, payload: dict[str, Any]) -> Path:
    path = metrics_file_for_article(pub_dir)
    clean = {
        "article_id": str(payload.get("article_id") or pub_dir.name),
        "views": max(0, int(payload.get("views", 0) or 0)),
        "downloads": max(0, int(payload.get("downloads", 0) or 0)),
        "updated_at": str(payload.get("updated_at") or _utc_now_iso()),
    }
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(clean, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)
    return path


def load_all_article_metrics(published_root: Path) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    if not published_root.is_dir():
        return result
    for pub_dir in sorted(published_root.iterdir()):
        if not pub_dir.is_dir() or not (pub_dir / "publication_record.json").is_file():
            continue
        art_id = pub_dir.name
        result[art_id] = load_article_metrics(pub_dir, article_id=art_id)
    return result


def record_article_metric_event(
    published_root: Path,
    article_id: str,
    event: str,
    *,
    increment: bool = True,
) -> dict[str, Any]:
    art_id = str(article_id or "").strip().upper()
    ev = str(event or "").strip().lower()
    if not ARTICLE_ID_RE.fullmatch(art_id):
        return {"ok": False, "error": "Invalid article_id."}
    if ev not in VALID_EVENTS:
        return {"ok": False, "error": f"Invalid event '{ev}'; expected 'view' or 'download'."}

    pub_dir = (published_root / art_id).resolve()
    if pub_dir.parent != published_root.resolve() or not (pub_dir / "publication_record.json").is_file():
        return {"ok": False, "error": f"Published article '{art_id}' not found."}

    current = load_article_metrics(pub_dir, article_id=art_id)
    if increment:
        if ev == "view":
            current["views"] = int(current["views"]) + 1
        else:
            current["downloads"] = int(current["downloads"]) + 1
        current["updated_at"] = _utc_now_iso()
        save_article_metrics(pub_dir, current)

    return {
        "ok": True,
        "counted": bool(increment),
        "article_id": art_id,
        "event": ev,
        "metrics": current,
    }


class UsageAntiSpamGuard:
    """In-memory per-IP deduplication and hourly cap for view/download telemetry."""

    def __init__(self, secret_salt: str = "") -> None:
        self._salt = secret_salt or os.environ.get("AIRESEARCH_METRICS_SALT", "airesearch-metrics-v1")
        self._last_seen: dict[tuple[str, str, str], float] = {}
        self._ip_events: dict[str, list[float]] = defaultdict(list)

    def _client_key(self, client_ip: str, user_agent: str = "") -> str:
        raw = f"{self._salt}|{client_ip.strip()}|{user_agent.strip()[:120]}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]

    def should_count(
        self,
        *,
        client_ip: str,
        article_id: str,
        event: str,
        user_agent: str = "",
        view_dedup_seconds: int = 1800,
        download_dedup_seconds: int = 120,
        max_events_per_hour: int = 120,
        now_ts: float | None = None,
    ) -> tuple[bool, str]:
        now = time.time() if now_ts is None else float(now_ts)
        # Prune stale hourly events
        hour_ago = now - 3600.0
        ip_hist = [ts for ts in self._ip_events[client_ip] if ts > hour_ago]
        self._ip_events[client_ip] = ip_hist
        if len(ip_hist) >= max(1, int(max_events_per_hour)):
            return False, "hourly_rate_cap"

        ck = self._client_key(client_ip, user_agent)
        dedup_key = (ck, article_id.upper(), event.lower())
        window = max(0, int(view_dedup_seconds if event == "view" else download_dedup_seconds))
        last_ts = self._last_seen.get(dedup_key)
        if last_ts is not None and (now - last_ts) < window:
            return False, "deduplicated"

        # Opportunistic cleanup so memory stays bounded on long-lived servers
        if len(self._last_seen) > 20000:
            cutoff = now - max(view_dedup_seconds, download_dedup_seconds, 3600)
            self._last_seen = {k: v for k, v in self._last_seen.items() if v > cutoff}

        self._last_seen[dedup_key] = now
        self._ip_events[client_ip].append(now)
        return True, "counted"


def fetch_abacus_counter(endpoint: str, namespace: str, key: str, timeout: float = 8.0) -> int | None:
    """Query Abacus `/info/:namespace/:key` without incrementing; returns non-negative int or None on error."""
    base = endpoint.rstrip("/")
    ns = urllib.parse.quote(namespace, safe="")
    k = urllib.parse.quote(key, safe="")
    url = f"{base}/info/{ns}/{k}"
    req = urllib.request.Request(url, headers={"User-Agent": "AIResearch-Metrics-Sync/1.0", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        if not isinstance(data, dict):
            return None
        if not data.get("exists"):
            return 0
        val = int(data.get("value", 0))
        return max(0, val)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, OSError):
        return None


def sync_remote_counter_snapshots(
    published_root: Path,
    config_path: Path = DEFAULT_CONFIG_PATH,
    *,
    timeout: float = 8.0,
    delay_seconds: float = 0.25,
) -> dict[str, Any]:
    """Pull live counts from configured public counter API and monotonically merge into article_metrics.json."""
    cfg = load_usage_metrics_config(config_path)
    if not cfg.get("enabled", True):
        return {"ok": True, "skipped": True, "reason": "disabled", "updated": 0}

    provider = str(cfg.get("provider") or "abacus").lower()
    endpoint = str(cfg.get("endpoint") or "").strip()
    namespace = str(cfg.get("namespace") or "").strip()
    if provider != "abacus" or not endpoint or not namespace:
        return {"ok": True, "skipped": True, "reason": f"unsupported_or_unconfigured_provider:{provider}", "updated": 0}

    updated_ids: list[str] = []
    checked = 0
    errors = 0

    if not published_root.is_dir():
        return {"ok": True, "checked": 0, "updated": 0, "updated_ids": [], "errors": 0}

    for pub_dir in sorted(published_root.iterdir()):
        if not pub_dir.is_dir() or not (pub_dir / "publication_record.json").is_file():
            continue
        art_id = pub_dir.name
        if not ARTICLE_ID_RE.fullmatch(art_id):
            continue
        checked += 1

        cur = load_article_metrics(pub_dir, article_id=art_id)
        remote_views = fetch_abacus_counter(endpoint, namespace, f"{art_id}-views", timeout=timeout)
        if delay_seconds > 0:
            time.sleep(delay_seconds)
        remote_downloads = fetch_abacus_counter(endpoint, namespace, f"{art_id}-downloads", timeout=timeout)
        if delay_seconds > 0:
            time.sleep(delay_seconds)

        if remote_views is None or remote_downloads is None:
            errors += 1

        new_views = max(cur["views"], remote_views or 0)
        new_downloads = max(cur["downloads"], remote_downloads or 0)

        if new_views != cur["views"] or new_downloads != cur["downloads"]:
            save_article_metrics(
                pub_dir,
                {
                    "article_id": art_id,
                    "views": new_views,
                    "downloads": new_downloads,
                    "updated_at": _utc_now_iso(),
                },
            )
            updated_ids.append(art_id)

    return {
        "ok": True,
        "checked": checked,
        "updated": len(updated_ids),
        "updated_ids": updated_ids,
        "errors": errors,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Manage or sync AIResearch paper view and download metrics.")
    parser.add_argument("--published-dir", type=Path, default=Path("published"))
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG_PATH)
    parser.add_argument("--sync-remote", action="store_true", help="Pull live public counters into published/*/article_metrics.json")
    parser.add_argument("--record", nargs=2, metavar=("ARTICLE_ID", "EVENT"), help="Record one view or download event locally")
    args = parser.parse_args()

    if args.record:
        res = record_article_metric_event(args.published_dir, args.record[0], args.record[1])
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res.get("ok") else 1

    if args.sync_remote:
        res = sync_remote_counter_snapshots(args.published_dir, args.config)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    summary = load_all_article_metrics(args.published_dir)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
