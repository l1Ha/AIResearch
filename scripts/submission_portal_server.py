#!/usr/bin/env python3
"""AIResearch Direct Web Upload, Validation, SHA-256 Verification, Anti-Abuse Reader Rating
& Submission Portal Server.

Serves the Reader Portal (`/` -> `docs/index.html`) and the Online Submission Webpage
(`/submit.html` -> `docs/submit.html`), AND provides REST APIs:
  - `GET  /api/health`          : Gateway health and mode capabilities
  - `GET  /api/papers`          : Machine-readable published catalog JSON
  - `POST /api/validate`        : Authoritative server-side pre-flight validation (no disk mutation)
  - `GET|POST /api/verify`      : Cryptographic SHA-256 manuscript priority verification against published archive
  - `GET  /api/rate/challenge`  : Issue HMAC-signed, single-use SHA-256 Proof-of-Work challenge for reader ratings
  - `GET  /api/ratings`         : Fetch live anti-abuse reader rating summary & reviews for an article
  - `POST /api/rate`            : Submit reader rating protected by PoW + IP rate limit + honeypot + 1-voter-1-vote upsert
  - `GET  /api/metrics`         : Fetch live read (view) & download counts across published articles
  - `POST /api/metrics/event`   : Record a deduplicated paper view or manuscript download event
  - `POST /api/subscribe`       : Subscribe an email address for latest paper digests (honeypot + IP rate limit + double opt-in)
  - `GET  /api/subscribe/confirm`: Confirm double opt-in email subscription via HMAC-SHA256 token
  - `GET|POST /api/unsubscribe` : One-click RFC 8058 unsubscribe via HMAC-SHA256 token
  - `POST /api/submit`          : Direct *.md / *.pdf / *.docx upload (+ optional BibTeX) and automated GitHub PR creation
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import functools
import hashlib
import hmac
import http.server
import ipaddress
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from collections import defaultdict
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from article_metrics import (
    UsageAntiSpamGuard,
    load_all_article_metrics,
    load_article_metrics,
    load_usage_metrics_config,
    record_article_metric_event,
)
from build_catalog import build_catalog
from email_subscriptions import (
    SubscriptionAntiAbuseGuard,
    build_confirmation_email,
    confirm_subscriber,
    load_subscription_config,
    mailer_is_configured,
    register_subscriber,
    send_email_message,
    unsubscribe_by_token,
)
from reader_ratings import (
    aggregate_ratings,
    load_article_ratings_ledger,
    load_rating_config,
    upsert_reader_rating,
)
from run_code_audit import run_code_audit
from validate_submission import validate_submission
from yaml_util import dump_yaml_file

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = REPO_ROOT / "docs"
CONFIG_PATH = REPO_ROOT / "config" / "journal_config.yaml"
GIT_LOCK = threading.Lock()
RATING_LOCK = threading.Lock()
METRICS_LOCK = threading.Lock()
SUBSCRIBE_LOCK = threading.Lock()


def run_cmd(cmd: list[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, cwd=REPO_ROOT, text=True, capture_output=True, check=check)


def safe_submission_slug(raw_value: Any) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9\-]+", "-", str(raw_value or "")).strip("-")[:64].strip("-")
    if not cleaned:
        ym = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m")
        cleaned = f"{ym}-submission-{uuid.uuid4().hex[:6]}"
    return cleaned


def allocate_unique_submission_dir(submissions_root: Path, slug: str) -> tuple[str, Path]:
    submissions_root.mkdir(parents=True, exist_ok=True)
    root_resolved = submissions_root.resolve()
    candidate_slug = slug
    candidate_dir = (root_resolved / candidate_slug).resolve()
    if candidate_dir.parent != root_resolved or not candidate_slug:
        raise ValueError("Invalid submission slug.")
    if candidate_dir.exists():
        candidate_slug = f"{slug[:56]}-{uuid.uuid4().hex[:6]}"
        candidate_dir = (root_resolved / candidate_slug).resolve()
    if candidate_dir.parent != root_resolved:
        raise ValueError("Resolved submission path escaped submissions root.")
    return candidate_slug, candidate_dir


def verify_sha256_against_published(
    published_root: Path,
    sha256_hex: str,
    article_id: str | None = None,
) -> dict[str, Any]:
    target = sha256_hex.strip().lower()
    if not re.fullmatch(r"[0-9a-f]{64}", target):
        return {"ok": False, "error": "Invalid SHA-256 hex digest (expected 64 lowercase hex characters)."}

    matches: list[dict[str, Any]] = []
    if published_root.is_dir():
        dirs = [published_root / article_id] if article_id else sorted(published_root.iterdir())
        for pub_dir in dirs:
            rec_file = pub_dir / "publication_record.json"
            if not pub_dir.is_dir() or not rec_file.is_file():
                continue
            try:
                rec = json.loads(rec_file.read_text(encoding="utf-8"))
            except Exception:
                continue
            art_id = str(rec.get("article_id") or pub_dir.name)
            cur_sha = str(rec.get("manuscript_sha256") or "").strip().lower()
            if cur_sha == target:
                matches.append(
                    {
                        "article_id": art_id,
                        "version": int(rec.get("version", 1)),
                        "status": rec.get("status", "published"),
                        "title": (rec.get("metadata") or {}).get("title", ""),
                        "published_at": rec.get("published_at", ""),
                        "copyright_holder": (rec.get("copyright") or {}).get("holder", ""),
                        "paper_license": (rec.get("copyright") or {}).get("paper_license", ""),
                    }
                )
                continue
            for hist in (rec.get("version_history") or []) + (rec.get("corrections") or []):
                if isinstance(hist, dict) and str(hist.get("manuscript_sha256") or "").strip().lower() == target:
                    matches.append(
                        {
                            "article_id": art_id,
                            "version": int(hist.get("version", 1)),
                            "status": rec.get("status", "published"),
                            "title": (rec.get("metadata") or {}).get("title", ""),
                            "published_at": hist.get("published_at") or hist.get("corrected_at") or rec.get("published_at", ""),
                            "copyright_holder": (rec.get("copyright") or {}).get("holder", ""),
                            "paper_license": (rec.get("copyright") or {}).get("paper_license", ""),
                        }
                    )
                    break

    return {
        "ok": True,
        "sha256": target,
        "article_id_filter": article_id,
        "matched": len(matches) > 0,
        "matches": matches,
    }


def _count_leading_zero_bits(digest: bytes) -> int:
    bits = 0
    for byte in digest:
        if byte == 0:
            bits += 8
        else:
            bits += 8 - byte.bit_length()
            break
    return bits


class RatingAntiAbuseGuard:
    """In-memory Proof-of-Work challenge issuer, single-use nonce store, and per-IP / per-subnet rate limiter."""

    def __init__(self, secret_key: bytes | None = None) -> None:
        self._secret = secret_key or os.environ.get("RATING_SECRET_KEY", "").encode("utf-8") or secrets.token_bytes(32)
        self._lock = threading.Lock()
        self._used_nonces: dict[str, float] = {}
        self._ip_events: dict[str, list[float]] = defaultdict(list)
        self._subnet_events: dict[str, list[float]] = defaultdict(list)

    def _sign(self, payload_str: str) -> str:
        return hmac.new(self._secret, payload_str.encode("utf-8"), hashlib.sha256).hexdigest()

    @staticmethod
    def _subnet_bucket(client_ip: str) -> str:
        try:
            ip_obj = ipaddress.ip_address(client_ip.strip())
            if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
                ip_obj = ip_obj.ipv4_mapped
            prefix = 24 if isinstance(ip_obj, ipaddress.IPv4Address) else 48
            return str(ipaddress.ip_network(f"{ip_obj}/{prefix}", strict=False))
        except ValueError:
            return f"raw:{client_ip.strip()}"

    def make_voter_key(self, client_ip: str, user_agent: str = "", client_fp: str = "") -> str:
        """Bind gateway voter identity strictly to salted server-side client IP (prevents Incognito/cookie-clear bypass)."""
        del user_agent, client_fp  # Intentionally ignore client-spoofable strings for deduplication
        return "gw:" + hmac.new(self._secret, client_ip.strip().encode("utf-8"), hashlib.sha256).hexdigest()[:20]

    def issue_challenge(self, article_id: str, difficulty_bits: int = 14, ttl_seconds: int = 180) -> dict[str, Any]:
        nonce = secrets.token_hex(12)
        expires_at = int(time.time()) + ttl_seconds
        payload_str = f"{article_id}|{nonce}|{difficulty_bits}|{expires_at}"
        sig = self._sign(payload_str)
        return {
            "article_id": article_id,
            "nonce": nonce,
            "difficulty_bits": difficulty_bits,
            "expires_at": expires_at,
            "token": f"{payload_str}|{sig}",
        }

    def verify_and_consume_pow(self, token: str, article_id: str, solution: str) -> tuple[bool, str]:
        parts = str(token or "").split("|")
        if len(parts) != 5:
            return False, "Invalid Proof-of-Work challenge token."
        tok_art, nonce, diff_s, exp_s, sig = parts
        if tok_art != article_id:
            return False, "Proof-of-Work challenge does not match target article_id."
        payload_str = f"{tok_art}|{nonce}|{diff_s}|{exp_s}"
        expected_sig = self._sign(payload_str)
        if not hmac.compare_digest(sig, expected_sig):
            return False, "Invalid Proof-of-Work challenge signature."

        now = time.time()
        try:
            difficulty = int(diff_s)
            expires_at = int(exp_s)
        except ValueError:
            return False, "Corrupted Proof-of-Work metadata."
        if now > expires_at:
            return False, "Proof-of-Work challenge expired; please request a fresh challenge."

        sol_str = str(solution or "").strip()
        if not sol_str or len(sol_str) > 64:
            return False, "Missing or invalid Proof-of-Work solution."

        digest = hashlib.sha256(f"{nonce}:{article_id}:{sol_str}".encode("utf-8")).digest()
        if _count_leading_zero_bits(digest) < difficulty:
            return False, f"Proof-of-Work solution failed difficulty check ({difficulty} leading zero bits)."

        with self._lock:
            # Prune expired used nonces
            expired = [n for n, exp in self._used_nonces.items() if exp < now]
            for n in expired:
                self._used_nonces.pop(n, None)
            if nonce in self._used_nonces:
                return False, "Proof-of-Work challenge already consumed (replay blocked)."
            self._used_nonces[nonce] = float(expires_at)

        return True, ""

    def check_and_record_ip_rate(
        self,
        client_ip: str,
        max_per_hour: int = 5,
        cooldown_seconds: int = 30,
        max_per_subnet_per_hour: int = 10,
    ) -> tuple[bool, str]:
        now = time.time()
        hour_ago = now - 3600.0
        subnet = self._subnet_bucket(client_ip)
        with self._lock:
            history = [t for t in self._ip_events[client_ip] if t >= hour_ago]
            self._ip_events[client_ip] = history
            sub_history = [t for t in self._subnet_events[subnet] if t >= hour_ago]
            self._subnet_events[subnet] = sub_history

            if history and (now - history[-1]) < cooldown_seconds:
                wait_s = int(cooldown_seconds - (now - history[-1])) + 1
                return False, f"Too fast: please wait {wait_s}s before submitting another rating."
            if len(history) >= max_per_hour:
                return False, f"Rate limit exceeded: max {max_per_hour} ratings per hour from this IP."
            if len(sub_history) >= max_per_subnet_per_hour:
                return False, f"Subnet rate limit exceeded: max {max_per_subnet_per_hour} ratings per hour from this network block."
            history.append(now)
            sub_history.append(now)
        return True, ""


DEFAULT_RATING_GUARD = RatingAntiAbuseGuard()
DEFAULT_METRICS_GUARD = UsageAntiSpamGuard()
DEFAULT_SUBSCRIBE_GUARD = SubscriptionAntiAbuseGuard()


class SubmissionPortalHandler(http.server.SimpleHTTPRequestHandler):
    push_github: bool = False
    probe_links: bool = False
    trust_proxy: bool = False
    upstream_repo: str = "l1Ha/AIResearch"
    repo_root: Path = REPO_ROOT
    docs_dir: Path = DOCS_DIR
    config_path: Path = CONFIG_PATH
    rating_guard: RatingAntiAbuseGuard = DEFAULT_RATING_GUARD
    metrics_guard: UsageAntiSpamGuard = DEFAULT_METRICS_GUARD
    subscribe_guard: SubscriptionAntiAbuseGuard = DEFAULT_SUBSCRIBE_GUARD
    rebuild_catalog_on_rate: bool = True

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(self.docs_dir), **kwargs)

    def _send_html(self, status: int, body_html: str) -> None:
        raw = body_html.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _subscribers_store_path(self) -> Path:
        return self.repo_root / ".private" / "subscribers.json"

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json_body(self, max_bytes: int = 35 * 1024 * 1024) -> dict[str, Any] | None:
        content_len = int(self.headers.get("Content-Length", "0"))
        if content_len <= 0 or content_len > max_bytes:
            self._send_json(400, {"ok": False, "error": "Payload size invalid or exceeds 25 MB file limit."})
            return None
        try:
            data = json.loads(self.rfile.read(content_len).decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"ok": False, "error": f"Malformed JSON payload: {exc}"})
            return None
        if not isinstance(data, dict):
            self._send_json(400, {"ok": False, "error": "JSON body must be an object."})
            return None
        return data

    def _client_ip(self) -> str:
        # Never trust X-Forwarded-For unless explicitly deployed behind a reverse proxy (--trust-proxy)
        if self.trust_proxy:
            forwarded = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
            if forwarded:
                return forwarded
        return self.client_address[0] if self.client_address else "127.0.0.1"

    def _stage_payload_files(self, body: dict[str, Any], target_dir: Path) -> tuple[str, dict[str, Any], str]:
        orig_filename = Path(str(body.get("filename", "paper.md"))).name
        ext = Path(orig_filename).suffix.lower()
        if ext not in {".md", ".tex", ".pdf", ".docx"}:
            raise ValueError(f"Unsupported file format '{ext}'. Use .md, .tex, .pdf, or .docx.")
        file_b64 = body.get("file_base64")
        if not isinstance(file_b64, str) or not file_b64:
            raise ValueError("Missing base64-encoded manuscript file.")
        file_bytes = base64.b64decode(file_b64)
        meta = body.get("metadata")
        if not isinstance(meta, dict):
            raise ValueError("Missing structured metadata.")
        meta = json.loads(json.dumps(meta))  # Deep copy

        paper_filename = f"paper{ext}"
        meta["paper_file"] = paper_filename
        (target_dir / paper_filename).write_bytes(file_bytes)
        computed_sha = hashlib.sha256(file_bytes).hexdigest()

        bib_text = str(body.get("references_bib") or "").strip()
        if bib_text:
            (target_dir / "references.bib").write_text(bib_text + "\n", encoding="utf-8")
            meta["bib_file"] = "references.bib"

        dump_yaml_file(meta, target_dir / "metadata.yaml")
        return paper_filename, meta, computed_sha

    def do_OPTIONS(self) -> None:
        self._send_json(200, {"ok": True})

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json(
                200,
                {
                    "ok": True,
                    "service": "AIResearch Direct Submission, Rating & Verification Gateway",
                    "push_github": self.push_github,
                    "probe_links": self.probe_links,
                    "upstream_repo": self.upstream_repo,
                    "endpoints": [
                        "/api/health",
                        "/api/papers",
                        "/api/validate",
                        "/api/verify",
                        "/api/rate/challenge",
                        "/api/ratings",
                        "/api/rate",
                        "/api/metrics",
                        "/api/metrics/event",
                        "/api/subscribe",
                        "/api/subscribe/confirm",
                        "/api/unsubscribe",
                        "/api/submit",
                    ],
                },
            )
            return

        if path == "/api/papers":
            catalog_path = self.docs_dir / "data" / "papers.json"
            if not catalog_path.is_file():
                self._send_json(404, {"ok": False, "error": "Catalog papers.json not built yet."})
                return
            self._send_json(200, json.loads(catalog_path.read_text(encoding="utf-8")))
            return

        if path == "/api/verify":
            qs = parse_qs(parsed.query)
            sha_hex = (qs.get("sha256") or [""])[0]
            art_id = (qs.get("article_id") or [None])[0]
            result = verify_sha256_against_published(self.repo_root / "published", sha_hex, article_id=art_id)
            self._send_json(200 if result.get("ok") else 400, result)
            return

        if path == "/api/rate/challenge":
            qs = parse_qs(parsed.query)
            art_id = str((qs.get("article_id") or [""])[0]).strip().upper()
            if not re.fullmatch(r"[A-Z]+-\d{4}-\d{4}", art_id):
                self._send_json(400, {"ok": False, "error": "Invalid or missing article_id."})
                return
            rating_cfg = load_rating_config(self.config_path)
            diff_bits = int(rating_cfg.get("gateway_pow_difficulty_bits", 14))
            challenge = self.rating_guard.issue_challenge(art_id, difficulty_bits=diff_bits)
            self._send_json(200, {"ok": True, **challenge})
            return

        if path == "/api/ratings":
            qs = parse_qs(parsed.query)
            art_id = str((qs.get("article_id") or [""])[0]).strip().upper()
            pub_dir = self.repo_root / "published" / art_id
            if not art_id or not (pub_dir / "publication_record.json").is_file():
                self._send_json(404, {"ok": False, "error": f"Published article '{art_id}' not found."})
                return
            rating_cfg = load_rating_config(self.config_path)
            ledger = load_article_ratings_ledger(pub_dir)
            raw_ratings = ledger.get("ratings") or []
            summary = aggregate_ratings(
                raw_ratings,
                rating_cfg,
                rejected_attempts=int(ledger.get("rejected_attempts", 0)),
            )
            public_reviews = [
                {
                    "display_name": r.get("display_name", "Reader"),
                    "score": r.get("score", 0),
                    "subscores": r.get("subscores") or {},
                    "comment": r.get("comment", ""),
                    "trust_tier": r.get("trust_tier", "verified_gateway"),
                    "trust_weight": r.get("trust_weight", 0.6),
                    "source": r.get("source", "gateway"),
                    "updated_at": r.get("updated_at") or r.get("created_at") or "",
                }
                for r in sorted(
                    raw_ratings,
                    key=lambda x: str(x.get("updated_at") or x.get("created_at") or ""),
                    reverse=True,
                )
            ]
            self._send_json(200, {"ok": True, "article_id": art_id, "reader_ratings": {**summary, "reviews": public_reviews}})
            return

        if path == "/api/metrics":
            qs = parse_qs(parsed.query)
            art_id = str((qs.get("article_id") or [""])[0]).strip().upper()
            pub_root = self.repo_root / "published"
            if art_id:
                pub_dir = (pub_root / art_id).resolve()
                if pub_dir.parent != pub_root.resolve() or not (pub_dir / "publication_record.json").is_file():
                    self._send_json(404, {"ok": False, "error": f"Published article '{art_id}' not found."})
                    return
                self._send_json(200, {"ok": True, "article_id": art_id, "metrics": load_article_metrics(pub_dir, art_id)})
                return
            self._send_json(200, {"ok": True, "metrics": load_all_article_metrics(pub_root)})
            return

        if path == "/api/subscribe/confirm":
            qs = parse_qs(parsed.query)
            token = str((qs.get("token") or [""])[0]).strip()
            with SUBSCRIBE_LOCK:
                res = confirm_subscriber(self._subscribers_store_path(), token)
            if res.get("ok"):
                self._send_html(
                    200,
                    "<!DOCTYPE html><html><head><meta charset='UTF-8'><title>AIResearch Subscription Confirmed</title></head>"
                    "<body style='font-family:system-ui,sans-serif;max-width:540px;margin:60px auto;padding:24px;background:#faf8f4;color:#18202c'>"
                    "<div style='background:#fff;border:1px solid #e6e0d4;border-radius:12px;padding:28px'>"
                    "<h2 style='margin-top:0;color:#15803d'>✅ 订阅确认成功 / Subscription Confirmed</h2>"
                    "<p>您的邮箱已激活 AIResearch 最新论文推送，后续有新论文发表时将自动收到简要摘要与直达链接。</p>"
                    "<p style='color:#4a5568'>Your email is now confirmed for AIResearch new-paper digests.</p>"
                    "<p><a href='/index.html' style='color:#1d4ed8;font-weight:600'>← 返回 AIResearch 期刊门户 / Back to Journal</a></p>"
                    "</div></body></html>",
                )
            else:
                self._send_html(
                    400,
                    "<!DOCTYPE html><html><head><meta charset='UTF-8'><title>Invalid Confirmation Link</title></head>"
                    "<body style='font-family:system-ui,sans-serif;max-width:540px;margin:60px auto;padding:24px'>"
                    f"<h2>⚠️ 确认链接无效或已过期</h2><p>{res.get('error', 'Invalid token')}</p>"
                    "<p><a href='/index.html'>← 返回 AIResearch</a></p></body></html>",
                )
            return

        if path == "/api/unsubscribe":
            qs = parse_qs(parsed.query)
            token = str((qs.get("token") or [""])[0]).strip()
            with SUBSCRIBE_LOCK:
                res = unsubscribe_by_token(self._subscribers_store_path(), token)
            if res.get("ok"):
                self._send_html(
                    200,
                    "<!DOCTYPE html><html><head><meta charset='UTF-8'><title>Unsubscribed — AIResearch</title></head>"
                    "<body style='font-family:system-ui,sans-serif;max-width:540px;margin:60px auto;padding:24px;background:#faf8f4;color:#18202c'>"
                    "<div style='background:#fff;border:1px solid #e6e0d4;border-radius:12px;padding:28px'>"
                    "<h2 style='margin-top:0'>✓ 已退订 / Unsubscribed</h2>"
                    "<p>您已成功退订 AIResearch 论文邮件推送，不会再收到提醒邮件。</p>"
                    "<p style='color:#4a5568'>You have been unsubscribed from AIResearch paper alerts.</p>"
                    "<p><a href='/index.html' style='color:#1d4ed8;font-weight:600'>← 返回 AIResearch 期刊门户</a></p>"
                    "</div></body></html>",
                )
            else:
                self._send_html(400, f"<p>Invalid unsubscribe link: {res.get('error', '')}</p>")
            return

        super().do_GET()

    def do_POST(self) -> None:
        path = urlparse(self.path).path

        if path == "/api/verify":
            body = self._read_json_body()
            if body is None:
                return
            sha_hex = str(body.get("sha256") or "").strip()
            if not sha_hex and isinstance(body.get("file_base64"), str):
                try:
                    raw = base64.b64decode(body["file_base64"])
                    sha_hex = hashlib.sha256(raw).hexdigest()
                except Exception as exc:
                    self._send_json(400, {"ok": False, "error": f"Invalid file_base64: {exc}"})
                    return
            art_id = str(body.get("article_id") or "").strip() or None
            result = verify_sha256_against_published(self.repo_root / "published", sha_hex, article_id=art_id)
            self._send_json(200 if result.get("ok") else 400, result)
            return

        if path == "/api/rate":
            body = self._read_json_body(max_bytes=64 * 1024)
            if body is None:
                return
            # 1. Honeypot trap for automated spam bots
            if str(body.get("website") or "").strip():
                self._send_json(400, {"ok": False, "error": "Automated bot submission rejected."})
                return

            art_id = str(body.get("article_id") or "").strip().upper()
            if not re.fullmatch(r"[A-Z]+-\d{4}-\d{4}", art_id):
                self._send_json(400, {"ok": False, "error": "Invalid article_id."})
                return

            # 2. Verify signed single-use SHA-256 Proof-of-Work challenge
            pow_ok, pow_err = self.rating_guard.verify_and_consume_pow(
                token=str(body.get("challenge_token") or ""),
                article_id=art_id,
                solution=str(body.get("pow_solution") or ""),
            )
            if not pow_ok:
                self._send_json(400, {"ok": False, "error": pow_err})
                return

            # 3. Per-IP sliding-window rate limit & cooldown
            rating_cfg = load_rating_config(self.config_path)
            client_ip = self._client_ip()
            rate_ok, rate_err = self.rating_guard.check_and_record_ip_rate(
                client_ip,
                max_per_hour=int(rating_cfg.get("gateway_max_ratings_per_ip_per_hour", 5)),
                cooldown_seconds=int(rating_cfg.get("gateway_cooldown_seconds", 30)),
                max_per_subnet_per_hour=int(rating_cfg.get("gateway_max_ratings_per_subnet_per_hour", 10)),
            )
            if not rate_ok:
                self._send_json(429, {"ok": False, "error": rate_err})
                return

            # 4. Salted HMAC voter identity -> 1-voter-1-vote upsert
            voter_key = self.rating_guard.make_voter_key(
                client_ip=client_ip,
                user_agent=str(self.headers.get("User-Agent") or ""),
                client_fp=str(body.get("client_fingerprint") or ""),
            )
            raw_nick = re.sub(r"[^\w\u4e00-\u9fff\-\. ]+", "", str(body.get("display_name") or "")).strip()[:32]
            display_name = raw_nick or f"Reader-{voter_key[-6:]}"

            with RATING_LOCK:
                res = upsert_reader_rating(
                    published_root=self.repo_root / "published",
                    article_id=art_id,
                    voter_profile={
                        "source": "gateway",
                        "voter_key": voter_key,
                        "display_name": display_name,
                    },
                    score=body.get("score", 0),
                    comment=str(body.get("comment") or ""),
                    config_path=self.config_path,
                    subscores=body.get("subscores") if isinstance(body.get("subscores"), dict) else None,
                )
                if not res.get("accepted"):
                    self._send_json(400, {"ok": False, "error": res.get("error", "Rating rejected.")})
                    return

                if self.rebuild_catalog_on_rate:
                    try:
                        build_catalog(self.config_path, self.docs_dir)
                    except Exception:
                        pass

                ledger = load_article_ratings_ledger(self.repo_root / "published" / art_id)
                public_reviews = [
                    {
                        "display_name": r.get("display_name", "Reader"),
                        "score": r.get("score", 0),
                        "subscores": r.get("subscores") or {},
                        "comment": r.get("comment", ""),
                        "trust_tier": r.get("trust_tier", "verified_gateway"),
                        "trust_weight": r.get("trust_weight", 0.6),
                        "source": r.get("source", "gateway"),
                        "updated_at": r.get("updated_at") or r.get("created_at") or "",
                    }
                    for r in sorted(
                        ledger.get("ratings") or [],
                        key=lambda x: str(x.get("updated_at") or x.get("created_at") or ""),
                        reverse=True,
                    )
                ]

            self._send_json(
                200,
                {
                    "ok": True,
                    "action": res["action"],
                    "article_id": art_id,
                    "reader_ratings": {**res["summary"], "reviews": public_reviews},
                },
            )
            return

        if path == "/api/metrics/event":
            body = self._read_json_body(max_bytes=16 * 1024)
            if body is None:
                return
            art_id = str(body.get("article_id") or "").strip().upper()
            event = str(body.get("event") or "").strip().lower()
            if not re.fullmatch(r"[A-Z]+-\d{4}-\d{4}", art_id):
                self._send_json(400, {"ok": False, "error": "Invalid article_id."})
                return
            if event not in {"view", "download"}:
                self._send_json(400, {"ok": False, "error": "Invalid event; expected 'view' or 'download'."})
                return

            m_cfg = load_usage_metrics_config(self.config_path)
            client_ip = self._client_ip()
            user_agent = str(self.headers.get("User-Agent") or "")
            with METRICS_LOCK:
                should_inc, reason = self.metrics_guard.should_count(
                    client_ip=client_ip,
                    article_id=art_id,
                    event=event,
                    user_agent=user_agent,
                    view_dedup_seconds=int(m_cfg.get("view_dedup_seconds", 1800)),
                    download_dedup_seconds=int(m_cfg.get("download_dedup_seconds", 120)),
                    max_events_per_hour=int(m_cfg.get("gateway_max_events_per_ip_per_hour", 120)),
                )
                res = record_article_metric_event(
                    self.repo_root / "published",
                    art_id,
                    event,
                    increment=should_inc,
                )
            if not res.get("ok"):
                status_code = 404 if "not found" in str(res.get("error", "")).lower() else 400
                self._send_json(status_code, res)
                return
            self._send_json(200, {**res, "reason": reason})
            return

        if path == "/api/subscribe":
            body = self._read_json_body(max_bytes=16 * 1024)
            if body is None:
                return
            if str(body.get("website") or "").strip():
                self._send_json(400, {"ok": False, "error": "Automated bot submission rejected."})
                return
            sub_cfg = load_subscription_config(self.config_path)
            if not sub_cfg.get("enabled", True):
                self._send_json(403, {"ok": False, "error": "Email subscriptions are currently disabled."})
                return
            client_ip = self._client_ip()
            rate_ok, rate_err = self.subscribe_guard.check_and_record(
                client_ip,
                max_per_hour=int(sub_cfg.get("max_subscribes_per_ip_per_hour", 6)),
            )
            if not rate_ok:
                self._send_json(429, {"ok": False, "error": rate_err})
                return

            has_mailer = mailer_is_configured()
            want_double_opt_in = bool(sub_cfg.get("require_double_opt_in", True)) and has_mailer
            with SUBSCRIBE_LOCK:
                res = register_subscriber(
                    self._subscribers_store_path(),
                    str(body.get("email") or ""),
                    disciplines=body.get("disciplines"),
                    language=str(body.get("language") or sub_cfg.get("default_language", "bilingual")),
                    frequency=str(body.get("frequency") or sub_cfg.get("default_frequency", "immediate")),
                    require_double_opt_in=want_double_opt_in,
                )
            if not res.get("ok"):
                self._send_json(400, {"ok": False, "error": res.get("error", "Invalid subscription request.")})
                return

            confirmation_sent = False
            if res.get("status") == "pending" and has_mailer and res.get("confirm_token"):
                host_hdr = str(self.headers.get("Host") or "127.0.0.1:8765")
                scheme = "https" if self.headers.get("X-Forwarded-Proto") == "https" else "http"
                base_origin = str(sub_cfg.get("subscribe_api_url") or f"{scheme}://{host_hdr}").rstrip("/")
                confirm_url = f"{base_origin}/api/subscribe/confirm?token={res['confirm_token']}"
                unsub_url = f"{base_origin}/api/unsubscribe?token={res['unsubscribe_token']}"
                subj, txt, html_b = build_confirmation_email(
                    journal_title="AIResearch",
                    portal_url="https://l1ha.github.io/AIResearch/",
                    confirm_url=confirm_url,
                    unsubscribe_url=unsub_url,
                    language=res["language"],
                )
                sent_ok, _ = send_email_message(
                    to_email=res["email"],
                    subject=subj,
                    text_body=txt,
                    html_body=html_b,
                    unsubscribe_url=unsub_url,
                )
                confirmation_sent = sent_ok

            self._send_json(
                200,
                {
                    "ok": True,
                    "status": res["status"],
                    "action": res["action"],
                    "confirmation_sent": confirmation_sent,
                    "disciplines": res["disciplines"],
                    "language": res["language"],
                    "frequency": res["frequency"],
                },
            )
            return

        if path == "/api/unsubscribe":
            parsed_post = urlparse(self.path)
            qs = parse_qs(parsed_post.query)
            token = str((qs.get("token") or [""])[0]).strip()
            if not token:
                body = self._read_json_body(max_bytes=8 * 1024) or {}
                token = str(body.get("token") or "").strip()
            with SUBSCRIBE_LOCK:
                res = unsubscribe_by_token(self._subscribers_store_path(), token)
            self._send_json(200 if res.get("ok") else 400, res)
            return

        if path == "/api/validate":
            body = self._read_json_body()
            if body is None:
                return
            try:
                with tempfile.TemporaryDirectory(prefix="airesearch_val_") as tmp:
                    tmp_dir = Path(tmp)
                    _, _, computed_sha = self._stage_payload_files(body, tmp_dir)
                    val = validate_submission(tmp_dir, self.config_path)
                    att = run_code_audit(tmp_dir, self.config_path, probe_network=self.probe_links)
                ok = bool(val["valid"]) and att["status"] != "broken_link"
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "valid": ok,
                        "computed_sha256": computed_sha,
                        "validation": val,
                        "attachment_audit": att,
                    },
                )
            except ValueError as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
            except Exception as exc:
                self._send_json(500, {"ok": False, "error": str(exc)})
            return

        if path != "/api/submit":
            self._send_json(404, {"ok": False, "error": "Unknown endpoint"})
            return

        body = self._read_json_body()
        if body is None:
            return

        sub_dir: Path | None = None
        submissions_root = (self.repo_root / "submissions").resolve()
        try:
            slug = safe_submission_slug(body.get("slug"))
            raw_slug, sub_dir = allocate_unique_submission_dir(submissions_root, slug)
            sub_dir.mkdir(parents=True, exist_ok=False)

            paper_filename, meta, computed_sha = self._stage_payload_files(body, sub_dir)

            val = validate_submission(sub_dir, self.config_path)
            if not val["valid"]:
                shutil.rmtree(sub_dir, ignore_errors=True)
                self._send_json(400, {"ok": False, "error": "; ".join(val["errors"]), "validation": val})
                return

            att = run_code_audit(sub_dir, self.config_path, probe_network=self.probe_links)
            if att["status"] == "broken_link":
                shutil.rmtree(sub_dir, ignore_errors=True)
                self._send_json(
                    400,
                    {"ok": False, "error": "Invalid or unreachable external attachment URL.", "attachment_audit": att},
                )
                return

            rel_sub = str(sub_dir.relative_to(self.repo_root.resolve()))
            pr_url = ""
            msg = f"稿件已通过预检并保存至 {rel_sub}。"

            if self.push_github:
                with GIT_LOCK:
                    branch = f"submit/{raw_slug}"
                    orig_branch = run_cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"]).stdout.strip() or "main"
                    try:
                        run_cmd(["git", "checkout", "-B", branch])
                        run_cmd(["git", "add", rel_sub])
                        run_cmd(
                            [
                                "git",
                                "-c",
                                "user.name=AIResearch Web Portal",
                                "-c",
                                "user.email=portal@airesearch.local",
                                "commit",
                                "-m",
                                f"submission(web): {meta.get('title', raw_slug)}",
                            ]
                        )
                        run_cmd(["git", "push", "-u", "origin", branch, "--force"])
                        authors_str = ", ".join(a.get("name", "") for a in (meta.get("authors") or []))
                        cp = meta.get("copyright") or {}
                        pr_body = (
                            f"## 📄 Web Portal Manuscript Submission\n\n"
                            f"- **Title**: {meta.get('title', '')}\n"
                            f"- **Corresponding Email**: `{meta.get('corresponding_email', '')}`\n"
                            f"- **Authors**: {authors_str}\n"
                            f"- **Copyright**: `© {cp.get('holder', 'The Author(s)')}` (`{cp.get('paper_license', 'CC-BY-NC-4.0')}`)\n"
                            f"- **SHA-256**: `{computed_sha}`\n"
                            f"- **Manuscript**: `{rel_sub}/{paper_filename}`\n"
                            f"- **Code Attachment URL**: {(meta.get('attachments') or {}).get('code_url') or 'None'}\n"
                        )
                        pr_res = run_cmd(
                            [
                                "gh",
                                "pr",
                                "create",
                                "--repo",
                                self.upstream_repo,
                                "--base",
                                "main",
                                "--head",
                                branch,
                                "--title",
                                f"[Submission] {meta.get('title', raw_slug)}",
                                "--body",
                                pr_body,
                            ]
                        )
                        pr_url = pr_res.stdout.strip()
                        msg = "已成功上传原稿并在 GitHub 自动创建审稿 Pull Request！"
                    finally:
                        run_cmd(["git", "checkout", orig_branch], check=False)

            self._send_json(
                200,
                {
                    "ok": True,
                    "slug": raw_slug,
                    "sub_dir": rel_sub,
                    "paper_file": paper_filename,
                    "manuscript_sha256": computed_sha,
                    "pr_url": pr_url,
                    "message": msg,
                },
            )
        except ValueError as exc:
            if sub_dir is not None and sub_dir.parent.resolve() == submissions_root:
                shutil.rmtree(sub_dir, ignore_errors=True)
            self._send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:
            if sub_dir is not None and sub_dir.parent.resolve() == submissions_root:
                shutil.rmtree(sub_dir, ignore_errors=True)
            self._send_json(500, {"ok": False, "error": str(exc)})


def main() -> int:
    parser = argparse.ArgumentParser(description="Run AIResearch Web Portal, Rating & Direct Manuscript Upload Server.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    parser.add_argument(
        "--push-github",
        action="store_true",
        help="Automatically push uploaded manuscripts to GitHub and open review PRs via `gh`",
    )
    parser.add_argument(
        "--probe-links",
        action="store_true",
        help="Probe external attachment URL reachability during /api/validate and /api/submit",
    )
    parser.add_argument(
        "--trust-proxy",
        action="store_true",
        help="Trust X-Forwarded-For header for client IP (enable ONLY when behind a trusted reverse proxy)",
    )
    parser.add_argument("--repo", default="l1Ha/AIResearch", help="Target GitHub repository")
    args = parser.parse_args()

    handler_cls = functools.partial(SubmissionPortalHandler)
    SubmissionPortalHandler.push_github = args.push_github
    SubmissionPortalHandler.probe_links = args.probe_links
    SubmissionPortalHandler.trust_proxy = args.trust_proxy
    SubmissionPortalHandler.upstream_repo = args.repo

    server = http.server.ThreadingHTTPServer((args.host, args.port), handler_cls)
    mode = "LIVE GITHUB PR AUTO-PUSH" if args.push_github else "LOCAL STAGING"
    print("============================================================")
    print(f"AIResearch Journal, Anti-Abuse Rating & Upload Server [{mode}]")
    print(f"  Reader Portal     : http://{args.host}:{args.port}/index.html")
    print(f"  Online Submission : http://{args.host}:{args.port}/submit.html")
    print(f"  Health / API      : http://{args.host}:{args.port}/api/health")
    print("============================================================")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
