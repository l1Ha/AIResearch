#!/usr/bin/env python3
"""Privacy-Safe Email Subscription & New-Paper Digest Mailer for AIResearch.

Security & Privacy Design:
  - Subscriber emails are NEVER committed to the public repository or stored inside `docs/`.
    Default private ledger lives at `.private/subscribers.json` (gitignored, mode 0600).
  - Strict email validation rejects malformed syntax, placeholder addresses, and known
    throwaway/disposable domains, and detects common domain typos.
  - Double opt-in confirmation & one-click unsubscribe (RFC 8058) use HMAC-SHA256 signed tokens.
  - Email delivery supports standard SMTP (STARTTLS / SSL via pure Python stdlib) as well as
    Resend HTTPS API (`RESEND_API_KEY`), with per-subscriber `notified_article_ids` dedup so
    the same article is never sent twice.
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import email.message
import hashlib
import hmac
import html
import json
import os
import re
import smtplib
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any

from yaml_util import load_yaml_file

DEFAULT_CONFIG_PATH = Path("config/journal_config.yaml")
DEFAULT_STORE_PATH = Path(".private/subscribers.json")
EMAIL_RE = re.compile(
    r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@"
    r"(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$"
)
BLOCKED_DOMAINS = {
    "example.com",
    "example.org",
    "example.net",
    "test.com",
    "localhost",
    "invalid",
    "mailinator.com",
    "guerrillamail.com",
    "10minutemail.com",
    "tempmail.com",
    "throwawaymail.com",
    "yopmail.com",
    "sharklasers.com",
    "trashmail.com",
}
BLOCKED_LOCAL_PARTS = {"test", "example", "your.email", "yourname", "placeholder", "noreply", "no-reply"}
COMMON_TYPOS = {
    "gmial.com": "gmail.com",
    "gamil.com": "gmail.com",
    "gmai.com": "gmail.com",
    "gmail.con": "gmail.com",
    "outlok.com": "outlook.com",
    "outllok.com": "outlook.com",
    "hotmial.com": "hotmail.com",
    "qq.con": "qq.com",
    "163.con": "163.com",
    "126.con": "126.com",
}
VALID_LANGUAGES = {"zh", "en", "bilingual"}
VALID_FREQUENCIES = {"immediate", "weekly"}


def _utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_subscription_config(config_path: Path = DEFAULT_CONFIG_PATH) -> dict[str, Any]:
    defaults: dict[str, Any] = {
        "enabled": True,
        "subscribe_api_url": "",
        "buttondown_username": "",
        "editorial_contact_email": "",
        "require_double_opt_in": True,
        "max_subscribes_per_ip_per_hour": 6,
        "default_language": "bilingual",
        "default_frequency": "immediate",
    }
    if config_path and config_path.is_file():
        cfg = load_yaml_file(config_path)
        raw = cfg.get("subscriptions")
        if isinstance(raw, dict):
            defaults.update({k: v for k, v in raw.items() if v is not None})
    return defaults


def validate_subscriber_email(raw_email: str) -> tuple[bool, str, str]:
    """Validate email address strictly. Returns (ok, normalized_email, error_or_hint)."""
    em = str(raw_email or "").strip().lower()
    if not em:
        return False, "", "Please enter an email address."
    if len(em) > 254 or ".." in em or not EMAIL_RE.fullmatch(em):
        return False, "", "Invalid email format. Please check your email address."

    local, domain = em.rsplit("@", 1)
    if local in BLOCKED_LOCAL_PARTS or domain in BLOCKED_DOMAINS:
        return False, "", f"Placeholder or disposable email domain '{domain}' is not allowed."
    if domain in COMMON_TYPOS:
        return False, "", f"Did you mean '{local}@{COMMON_TYPOS[domain]}'? Please fix the email domain typo."
    return True, em, ""


def _token_secret(secret_key: bytes | str | None = None) -> bytes:
    if isinstance(secret_key, bytes) and secret_key:
        return secret_key
    if isinstance(secret_key, str) and secret_key:
        return secret_key.encode("utf-8")
    env_secret = os.environ.get("AIRESEARCH_SUBSCRIBE_SECRET", "").strip()
    if env_secret:
        return env_secret.encode("utf-8")
    # Ephemeral process fallback when env var is unset (local dev)
    return b"airesearch-local-dev-subscribe-secret"


def create_signed_token(
    email_addr: str,
    action: str,
    *,
    secret_key: bytes | str | None = None,
    ttl_seconds: int = 86400 * 7,
) -> str:
    payload = {
        "e": email_addr.strip().lower(),
        "a": action,
        "exp": int(time.time()) + int(ttl_seconds),
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_token_secret(secret_key), b64.encode("ascii"), hashlib.sha256).hexdigest()[:32]
    return f"{b64}.{sig}"


def verify_signed_token(
    token: str,
    expected_action: str,
    *,
    secret_key: bytes | str | None = None,
    now_ts: float | None = None,
) -> tuple[bool, str, str]:
    """Verify signed token. Returns (ok, email_addr, error_msg)."""
    parts = str(token or "").strip().split(".")
    if len(parts) != 2:
        return False, "", "Malformed token."
    b64, sig = parts
    expected_sig = hmac.new(_token_secret(secret_key), b64.encode("ascii"), hashlib.sha256).hexdigest()[:32]
    if not hmac.compare_digest(sig, expected_sig):
        return False, "", "Invalid token signature."
    try:
        padded = b64 + "=" * (-len(b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except Exception:
        return False, "", "Corrupted token payload."
    if payload.get("a") != expected_action:
        return False, "", "Token action mismatch."
    now = time.time() if now_ts is None else float(now_ts)
    if expected_action != "unsubscribe" and float(payload.get("exp", 0)) < now:
        return False, "", "Confirmation link has expired. Please subscribe again."
    em = str(payload.get("e") or "").strip().lower()
    if not em:
        return False, "", "Missing email in token."
    return True, em, ""


def load_subscribers_store(store_path: Path = DEFAULT_STORE_PATH) -> dict[str, Any]:
    if not store_path.is_file():
        return {"schema_version": 1, "updated_at": "", "subscribers": {}}
    try:
        data = json.loads(store_path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("subscribers"), dict):
            return data
    except Exception:
        pass
    return {"schema_version": 1, "updated_at": "", "subscribers": {}}


def save_subscribers_store(store_path: Path, store: dict[str, Any]) -> Path:
    store_path.parent.mkdir(parents=True, exist_ok=True)
    store["updated_at"] = _utc_now_iso()
    tmp = store_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(store, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, store_path)
    return store_path


def _clean_disciplines(raw: Any) -> list[str]:
    if not raw:
        return ["ALL"]
    if isinstance(raw, str):
        items = [s.strip() for s in raw.split(",") if s.strip()]
    elif isinstance(raw, list):
        items = [str(s).strip() for s in raw if str(s).strip()]
    else:
        return ["ALL"]
    cleaned = []
    for it in items[:12]:
        if it.upper() == "ALL":
            return ["ALL"]
        if it not in cleaned:
            cleaned.append(it[:80])
    return cleaned or ["ALL"]


def register_subscriber(
    store_path: Path,
    email_addr: str,
    *,
    disciplines: Any = None,
    language: str = "bilingual",
    frequency: str = "immediate",
    require_double_opt_in: bool = True,
    secret_key: bytes | str | None = None,
) -> dict[str, Any]:
    ok, norm_email, err = validate_subscriber_email(email_addr)
    if not ok:
        return {"ok": False, "error": err}

    lang = str(language or "bilingual").strip().lower()
    if lang not in VALID_LANGUAGES:
        lang = "bilingual"
    freq = str(frequency or "immediate").strip().lower()
    if freq not in VALID_FREQUENCIES:
        freq = "immediate"
    disc_list = _clean_disciplines(disciplines)

    store = load_subscribers_store(store_path)
    subs: dict[str, Any] = store["subscribers"]
    now = _utc_now_iso()
    existing = subs.get(norm_email)

    if existing and existing.get("status") == "confirmed":
        existing["disciplines"] = disc_list
        existing["language"] = lang
        existing["frequency"] = freq
        existing["updated_at"] = now
        save_subscribers_store(store_path, store)
        return {
            "ok": True,
            "status": "confirmed",
            "action": "updated",
            "email": norm_email,
            "disciplines": disc_list,
            "language": lang,
            "frequency": freq,
            "unsubscribe_token": create_signed_token(norm_email, "unsubscribe", secret_key=secret_key, ttl_seconds=86400 * 3650),
        }

    status = "pending" if require_double_opt_in else "confirmed"
    subs[norm_email] = {
        "email": norm_email,
        "status": status,
        "disciplines": disc_list,
        "language": lang,
        "frequency": freq,
        "created_at": existing.get("created_at", now) if existing else now,
        "confirmed_at": "" if status == "pending" else now,
        "updated_at": now,
        "notified_article_ids": list(existing.get("notified_article_ids") or []) if existing else [],
    }
    save_subscribers_store(store_path, store)

    return {
        "ok": True,
        "status": status,
        "action": "created" if not existing else "resubscribed",
        "email": norm_email,
        "disciplines": disc_list,
        "language": lang,
        "frequency": freq,
        "confirm_token": create_signed_token(norm_email, "confirm", secret_key=secret_key, ttl_seconds=86400 * 3),
        "unsubscribe_token": create_signed_token(norm_email, "unsubscribe", secret_key=secret_key, ttl_seconds=86400 * 3650),
    }


def confirm_subscriber(
    store_path: Path,
    token: str,
    *,
    secret_key: bytes | str | None = None,
) -> dict[str, Any]:
    ok, norm_email, err = verify_signed_token(token, "confirm", secret_key=secret_key)
    if not ok:
        return {"ok": False, "error": err}
    store = load_subscribers_store(store_path)
    sub = store["subscribers"].get(norm_email)
    if not sub:
        return {"ok": False, "error": "Subscriber record not found."}
    now = _utc_now_iso()
    sub["status"] = "confirmed"
    sub["confirmed_at"] = sub.get("confirmed_at") or now
    sub["updated_at"] = now
    save_subscribers_store(store_path, store)
    return {"ok": True, "email": norm_email, "status": "confirmed"}


def unsubscribe_by_token(
    store_path: Path,
    token: str,
    *,
    secret_key: bytes | str | None = None,
) -> dict[str, Any]:
    ok, norm_email, err = verify_signed_token(token, "unsubscribe", secret_key=secret_key)
    if not ok:
        return {"ok": False, "error": err}
    store = load_subscribers_store(store_path)
    sub = store["subscribers"].get(norm_email)
    if not sub:
        return {"ok": True, "email": norm_email, "status": "unsubscribed"}
    sub["status"] = "unsubscribed"
    sub["updated_at"] = _utc_now_iso()
    save_subscribers_store(store_path, store)
    return {"ok": True, "email": norm_email, "status": "unsubscribed"}


class SubscriptionAntiAbuseGuard:
    """Per-IP hourly sliding-window rate limiter for subscription requests."""

    def __init__(self) -> None:
        self._ip_events: dict[str, list[float]] = defaultdict(list)

    def check_and_record(
        self,
        client_ip: str,
        *,
        max_per_hour: int = 6,
        now_ts: float | None = None,
    ) -> tuple[bool, str]:
        now = time.time() if now_ts is None else float(now_ts)
        hour_ago = now - 3600.0
        hist = [ts for ts in self._ip_events[client_ip] if ts > hour_ago]
        self._ip_events[client_ip] = hist
        if len(hist) >= max(1, int(max_per_hour)):
            return False, f"Too many subscription attempts from this IP (max {max_per_hour}/hour)."
        hist.append(now)
        return True, ""


def _trim_abstract(text: str, limit: int = 320) -> str:
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if len(clean) <= limit:
        return clean
    return clean[: limit - 1].rstrip(" ,.;:") + "…"


def build_confirmation_email(
    *,
    journal_title: str,
    portal_url: str,
    confirm_url: str,
    unsubscribe_url: str,
    language: str = "bilingual",
) -> tuple[str, str, str]:
    """Return (subject, plain_text, html_body) for double opt-in verification."""
    if language == "en":
        subject = f"[{journal_title}] Confirm your new-paper email alert subscription"
    elif language == "zh":
        subject = f"[{journal_title}] 请确认订阅最新论文邮件推送"
    else:
        subject = f"[{journal_title}] 请确认订阅最新论文推送 / Confirm Paper Alert Subscription"

    text = (
        f"{journal_title} — New Paper Alert Subscription\n\n"
        f"请点击以下链接确认订阅最新发表论文简要推送：\n"
        f"Please click the link below to confirm your subscription:\n\n"
        f"{confirm_url}\n\n"
        f"如非本人操作，请忽略此邮件或点击退订 / Ignore or unsubscribe: {unsubscribe_url}\n"
        f"Portal: {portal_url}\n"
    )
    e = html.escape
    body_html = f"""<!DOCTYPE html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#faf8f4;color:#18202c;padding:28px 16px;margin:0">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e6e0d4;border-radius:12px;overflow:hidden">
    <div style="background:#0f2342;color:#ffffff;padding:22px 26px">
      <div style="font-size:11px;letter-spacing:0.12em;opacity:0.78">OPEN SCIENTIFIC JOURNAL · PAPER ALERTS</div>
      <h1 style="margin:6px 0 0;font-size:22px;font-family:Georgia,serif">{e(journal_title)}</h1>
    </div>
    <div style="padding:26px">
      <p style="margin:0 0 12px;font-size:15px;line-height:1.65">感谢订阅 <strong>{e(journal_title)}</strong> 最新论文推送！点击下方按钮确认邮箱后，当有新论文正式发表时，您将收到简洁的摘要与直达链接。</p>
      <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#4a5568">Thank you for subscribing to <strong>{e(journal_title)}</strong> paper alerts. Click below to confirm your email and receive concise digests of newly published articles.</p>
      <p style="margin:0 0 24px">
        <a href="{e(confirm_url)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px;font-size:14px">✓ 确认订阅 / Confirm Subscription</a>
      </p>
      <p style="margin:0;font-size:12px;color:#64748b;line-height:1.6">
        如果按钮无法点击，请复制链接：<br/><a href="{e(confirm_url)}" style="color:#1d4ed8;word-break:break-all">{e(confirm_url)}</a><br/><br/>
        随时一键退订 / Unsubscribe anytime: <a href="{e(unsubscribe_url)}" style="color:#64748b">{e(unsubscribe_url)}</a>
      </p>
    </div>
  </div>
</body></html>"""
    return subject, text, body_html


def build_paper_digest_email(
    papers: list[dict[str, Any]],
    *,
    journal_title: str = "AIResearch",
    portal_url: str = "https://l1ha.github.io/AIResearch/",
    unsubscribe_url: str = "",
    language: str = "bilingual",
) -> tuple[str, str, str]:
    """Build concise, scannable (subject, plain_text, html_body) digest for 1..N published papers."""
    portal = portal_url.rstrip("/") + "/"
    count = len(papers)
    first_title = str(papers[0].get("title", "New Article")) if papers else "New Articles"
    short_title = first_title if len(first_title) <= 68 else first_title[:67].rstrip() + "…"

    if count == 1:
        if language == "en":
            subject = f"[{journal_title}] New Paper: {short_title}"
        elif language == "zh":
            subject = f"[{journal_title}] 最新论文推送：{short_title}"
        else:
            subject = f"[{journal_title}] 新论文 / New Paper: {short_title}"
    else:
        if language == "en":
            subject = f"[{journal_title}] {count} New Published Papers"
        elif language == "zh":
            subject = f"[{journal_title}] 最新发表 {count} 篇论文简要速览"
        else:
            subject = f"[{journal_title}] 最新发表 {count} 篇论文 / {count} New Papers"

    text_lines = [
        f"{journal_title} — Latest Published Papers Digest ({count})",
        f"Portal: {portal}",
        "=" * 64,
        "",
    ]
    e = html.escape
    cards_html: list[str] = []

    for p in papers:
        art_id = str(p.get("article_id", ""))
        title = str(p.get("title", ""))
        disc = str(p.get("discipline", ""))
        pub_date = str(p.get("published_date", ""))
        score = float(p.get("overall_score", 0.0) or 0.0)
        autonomy = str(p.get("autonomy_level", ""))
        authors = ", ".join(str(a.get("name", "")) for a in (p.get("authors") or []) if a.get("name"))
        abstract_short = _trim_abstract(p.get("abstract", ""), limit=320)
        reader_url = f"{portal}?paper={urllib.parse.quote(art_id)}"
        archival_url = f"{portal}papers/{urllib.parse.quote(art_id)}/index.html"
        ai_pkg_url = f"{portal}papers/{urllib.parse.quote(art_id)}/ai_package.json"
        code_url = str((p.get("links") or {}).get("code_url") or "")
        metrics_url = str((p.get("links") or {}).get("metrics_url") or "")

        text_lines.extend(
            [
                f"[{art_id}] {title}",
                f"Discipline: {disc} | Published: {pub_date} | AI Score: {score:.2f}/10 | {autonomy}",
                f"Authors: {authors}",
                f"Summary: {abstract_short}",
                f"Read Online : {reader_url}",
                f"Archival    : {archival_url}",
                f"AI Package  : {ai_pkg_url}",
            ]
        )
        if code_url:
            text_lines.append(f"Code Repo   : {code_url}")
        if metrics_url:
            text_lines.append(f"Metrics Data: {metrics_url}")
        text_lines.append("-" * 64)
        text_lines.append("")

        extra_links = [
            f'<a href="{e(reader_url)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;padding:7px 14px;border-radius:6px;font-size:13px;font-weight:600;margin-right:8px">📖 在线阅读 / Read</a>',
            f'<a href="{e(archival_url)}" style="display:inline-block;border:1px solid #d4cfc3;color:#18202c;text-decoration:none;padding:6px 12px;border-radius:6px;font-size:12.5px;margin-right:8px">🎓 归档页 / Archive</a>',
            f'<a href="{e(ai_pkg_url)}" style="display:inline-block;border:1px solid #d4cfc3;color:#18202c;text-decoration:none;padding:6px 12px;border-radius:6px;font-size:12.5px;margin-right:8px">🤖 ai_package.json</a>',
        ]
        if code_url:
            extra_links.append(
                f'<a href="{e(code_url)}" style="display:inline-block;border:1px solid #d4cfc3;color:#18202c;text-decoration:none;padding:6px 12px;border-radius:6px;font-size:12.5px">🔗 Code</a>'
            )

        cards_html.append(
            f"""<div style="border:1px solid #e6e0d4;border-radius:10px;padding:18px 20px;margin-bottom:16px;background:#ffffff">
  <div style="font-size:12px;color:#5a6577;margin-bottom:6px">
    <strong style="color:#0f2342;font-family:ui-monospace,monospace">{e(art_id)}</strong> ·
    <span style="color:#1d4ed8;font-weight:600">{e(disc)}</span> ·
    <span>{e(pub_date)}</span> ·
    <span>⭐ {score:.2f}/10</span> ·
    <span>{e(autonomy)}</span>
  </div>
  <h2 style="margin:0 0 8px;font-size:17px;line-height:1.38;font-family:Georgia,serif;color:#111827">
    <a href="{e(reader_url)}" style="color:#111827;text-decoration:none">{e(title)}</a>
  </h2>
  <div style="font-size:12.5px;color:#4a5568;margin-bottom:10px">{e(authors)}</div>
  <p style="margin:0 0 14px;font-size:13.5px;line-height:1.62;color:#334155">{e(abstract_short)}</p>
  <div>{"".join(extra_links)}</div>
</div>"""
        )

    if unsubscribe_url:
        text_lines.append(f"Unsubscribe: {unsubscribe_url}")

    unsub_html = (
        f'<a href="{e(unsubscribe_url)}" style="color:#64748b">一键退订 / Unsubscribe</a>'
        if unsubscribe_url
        else f'<a href="{e(portal)}" style="color:#64748b">{e(portal)}</a>'
    )
    html_body = f"""<!DOCTYPE html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#faf8f4;color:#18202c;padding:24px 14px;margin:0">
  <div style="max-width:640px;margin:0 auto">
    <div style="background:#0f2342;color:#ffffff;padding:22px 24px;border-radius:12px 12px 0 0">
      <div style="font-size:11px;letter-spacing:0.12em;opacity:0.78">OPEN SCIENTIFIC JOURNAL · NEW PAPER BRIEFING</div>
      <h1 style="margin:6px 0 2px;font-size:22px;font-family:Georgia,serif">{e(journal_title)}</h1>
      <div style="font-size:13px;opacity:0.85">最新发表论文简要推送 · Latest Published Papers Digest</div>
    </div>
    <div style="background:#f5f1e8;padding:20px;border:1px solid #e6e0d4;border-top:none;border-radius:0 0 12px 12px">
      {"".join(cards_html)}
      <div style="text-align:center;font-size:12px;color:#64748b;padding-top:8px">
        <a href="{e(portal)}" style="color:#1d4ed8;text-decoration:none">浏览全部论文 / Browse All Papers</a> ·
        <a href="{e(portal)}feed.xml" style="color:#64748b;text-decoration:none">Atom RSS</a> ·
        {unsub_html}
      </div>
    </div>
  </div>
</body></html>"""
    return subject, "\n".join(text_lines), html_body


def mailer_is_configured() -> bool:
    return bool(
        os.environ.get("BREVO_API_KEY", "").strip()
        or os.environ.get("RESEND_API_KEY", "").strip()
        or os.environ.get("SMTP_HOST", "").strip()
    )


def send_email_message(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str,
    unsubscribe_url: str = "",
) -> tuple[bool, str]:
    """Send an email via Brevo API (BREVO_API_KEY), Resend API (RESEND_API_KEY), or standard SMTP (SMTP_HOST)."""
    brevo_key = os.environ.get("BREVO_API_KEY", "").strip()
    resend_key = os.environ.get("RESEND_API_KEY", "").strip()
    sender = os.environ.get("SMTP_FROM", "").strip() or os.environ.get("SMTP_USER", "").strip() or "AIResearch <alerts@airesearch.local>"

    if brevo_key:
        m = re.match(r"^(.+?)\s*<([^<>@\s]+@[^<>@\s]+)>$", sender)
        sender_obj = (
            {"name": m.group(1).strip(" \"'") or "AIResearch", "email": m.group(2).strip()}
            if m
            else {"name": "AIResearch", "email": sender}
        )
        headers_map: dict[str, str] = {}
        if unsubscribe_url:
            headers_map["List-Unsubscribe"] = f"<{unsubscribe_url}>"
            headers_map["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
        payload = {
            "sender": sender_obj,
            "to": [{"email": to_email}],
            "subject": subject,
            "textContent": text_body,
            "htmlContent": html_body,
            **({"headers": headers_map} if headers_map else {}),
        }
        req = urllib.request.Request(
            "https://api.brevo.com/v3/smtp/email",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "api-key": brevo_key,
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "AIResearch-Mailer/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                if 200 <= resp.status < 300:
                    return True, "sent_via_brevo"
                return False, f"Brevo HTTP {resp.status}"
        except (urllib.error.URLError, urllib.error.HTTPError, OSError) as exc:
            return False, f"Brevo delivery failed: {exc}"

    if resend_key:
        headers_map: dict[str, str] = {}
        if unsubscribe_url:
            headers_map["List-Unsubscribe"] = f"<{unsubscribe_url}>"
            headers_map["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
        payload = {
            "from": sender,
            "to": [to_email],
            "subject": subject,
            "text": text_body,
            "html": html_body,
            **({"headers": headers_map} if headers_map else {}),
        }
        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {resend_key}",
                "Content-Type": "application/json",
                "User-Agent": "AIResearch-Mailer/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                if 200 <= resp.status < 300:
                    return True, "sent_via_resend"
                return False, f"Resend HTTP {resp.status}"
        except (urllib.error.URLError, urllib.error.HTTPError, OSError) as exc:
            return False, f"Resend delivery failed: {exc}"

    smtp_host = os.environ.get("SMTP_HOST", "").strip()
    if not smtp_host:
        return False, "No mail transport configured (set SMTP_HOST or RESEND_API_KEY)."

    smtp_port = int(os.environ.get("SMTP_PORT", "587") or "587")
    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_pass = os.environ.get("SMTP_PASS", "").strip()
    use_ssl = os.environ.get("SMTP_USE_SSL", "").strip().lower() in {"1", "true", "yes"} or smtp_port == 465

    msg = email.message.EmailMessage()
    msg["From"] = sender
    msg["To"] = to_email
    msg["Subject"] = subject
    if unsubscribe_url:
        msg["List-Unsubscribe"] = f"<{unsubscribe_url}>"
        msg["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    try:
        ctx = ssl.create_default_context()
        if use_ssl:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, context=ctx, timeout=20) as srv:
                if smtp_user:
                    srv.login(smtp_user, smtp_pass)
                srv.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=20) as srv:
                srv.starttls(context=ctx)
                if smtp_user:
                    srv.login(smtp_user, smtp_pass)
                srv.send_message(msg)
        return True, "sent_via_smtp"
    except Exception as exc:
        return False, f"SMTP delivery failed: {exc}"


def filter_papers_for_subscriber(papers: list[dict[str, Any]], sub: dict[str, Any]) -> list[dict[str, Any]]:
    already = set(sub.get("notified_article_ids") or [])
    wanted = [str(d).strip().lower() for d in (sub.get("disciplines") or ["ALL"])]
    want_all = "all" in wanted or not wanted
    matched: list[dict[str, Any]] = []
    for p in papers:
        if p.get("status") == "retracted":
            continue
        aid = str(p.get("article_id") or "")
        if not aid or aid in already:
            continue
        disc = str(p.get("discipline") or "").strip().lower()
        if want_all or disc in wanted:
            matched.append(p)
    return matched


def send_digest_to_subscribers(
    *,
    catalog_path: Path,
    store_path: Path = DEFAULT_STORE_PATH,
    config_path: Path = DEFAULT_CONFIG_PATH,
    article_ids: list[str] | None = None,
    dry_run: bool = False,
    secret_key: bytes | str | None = None,
) -> dict[str, Any]:
    """Dispatch concise digests of newly published papers to confirmed subscribers."""
    if not catalog_path.is_file():
        return {"ok": False, "error": f"Catalog not found: {catalog_path}"}
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    all_papers = [p for p in (catalog.get("papers") or []) if p.get("status") != "retracted"]
    if article_ids:
        wanted_ids = {aid.strip().upper() for aid in article_ids if aid.strip()}
        target_papers = [p for p in all_papers if str(p.get("article_id", "")).upper() in wanted_ids]
    else:
        target_papers = sorted(all_papers, key=lambda x: str(x.get("published_at", "")), reverse=True)

    journal = catalog.get("journal") or {}
    journal_title = str(journal.get("title") or "AIResearch")
    portal_url = str(journal.get("portal_url") or "https://l1ha.github.io/AIResearch/").rstrip("/") + "/"
    sub_cfg = load_subscription_config(config_path)
    api_base = str(sub_cfg.get("subscribe_api_url") or "").rstrip("/")

    store = load_subscribers_store(store_path)
    sent = 0
    skipped = 0
    failed = 0
    previews: list[dict[str, Any]] = []

    for norm_email, sub in (store.get("subscribers") or {}).items():
        if sub.get("status") != "confirmed":
            skipped += 1
            continue
        matched = filter_papers_for_subscriber(target_papers, sub)
        if not matched:
            skipped += 1
            continue
        unsub_token = create_signed_token(norm_email, "unsubscribe", secret_key=secret_key, ttl_seconds=86400 * 3650)
        unsub_url = f"{api_base}/api/unsubscribe?token={urllib.parse.quote(unsub_token)}" if api_base else ""
        subject, text_body, html_body = build_paper_digest_email(
            matched,
            journal_title=journal_title,
            portal_url=portal_url,
            unsubscribe_url=unsub_url,
            language=str(sub.get("language") or "bilingual"),
        )
        if dry_run:
            previews.append(
                {
                    "to": norm_email,
                    "subject": subject,
                    "paper_ids": [p["article_id"] for p in matched],
                }
            )
            sent += 1
            continue
        ok, info = send_email_message(
            to_email=norm_email,
            subject=subject,
            text_body=text_body,
            html_body=html_body,
            unsubscribe_url=unsub_url,
        )
        if ok:
            sent += 1
            existing_notified = list(sub.get("notified_article_ids") or [])
            for p in matched:
                if p["article_id"] not in existing_notified:
                    existing_notified.append(p["article_id"])
            sub["notified_article_ids"] = existing_notified[-500:]
            sub["last_notified_at"] = _utc_now_iso()
        else:
            failed += 1
            previews.append({"to": norm_email, "error": info})

    if not dry_run and sent > 0:
        save_subscribers_store(store_path, store)

    return {
        "ok": failed == 0,
        "dry_run": dry_run,
        "sent": sent,
        "skipped": skipped,
        "failed": failed,
        "details": previews,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="AIResearch private subscriber management and digest mailer.")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG_PATH)
    parser.add_argument("--store", type=Path, default=DEFAULT_STORE_PATH)
    parser.add_argument("--catalog", type=Path, default=Path("docs/data/catalog_index.json"))
    parser.add_argument("--articles", default="", help="Comma-separated article IDs to notify (default: latest unnotified)")
    parser.add_argument("--send-digest", action="store_true", help="Send concise digest emails to confirmed subscribers")
    parser.add_argument("--broadcast-url", default="", help="POST paper digest payload to external Worker/gateway broadcast URL")
    parser.add_argument("--dry-run", action="store_true", help="Render digest preview without sending emails")
    parser.add_argument("--preview-html", type=Path, default=None, help="Write sample HTML digest of latest papers to path")
    args = parser.parse_args()

    if args.broadcast_url:
        catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
        all_papers = [p for p in (catalog.get("papers") or []) if p.get("status") != "retracted"]
        wanted_ids = {x.strip().upper() for x in args.articles.split(",") if x.strip()}
        papers = [p for p in all_papers if not wanted_ids or str(p.get("article_id", "")).upper() in wanted_ids]
        if not papers:
            print(json.dumps({"ok": True, "sent": 0, "skipped": 0, "reason": "no_matching_papers"}))
            return 0
        secret = os.environ.get("SUBSCRIBE_BROADCAST_SECRET", "").strip()
        payload = json.dumps({"papers": papers, "dry_run": args.dry_run}, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            args.broadcast_url,
            data=payload,
            headers={
                "Authorization": f"Bearer {secret}",
                "Content-Type": "application/json",
                "User-Agent": "AIResearch-Actions-Alert/1.0",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            print(resp.read().decode("utf-8", errors="replace"))
        return 0

    if args.preview_html:
        catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
        papers = sorted(catalog.get("papers") or [], key=lambda x: str(x.get("published_at", "")), reverse=True)[:3]
        subject, _, html_body = build_paper_digest_email(
            papers,
            journal_title=(catalog.get("journal") or {}).get("title", "AIResearch"),
            portal_url=(catalog.get("journal") or {}).get("portal_url", "https://l1ha.github.io/AIResearch/"),
        )
        args.preview_html.write_text(html_body, encoding="utf-8")
        print(f"Preview written to {args.preview_html} (Subject: {subject})")
        return 0

    if args.send_digest:
        ids = [x.strip() for x in args.articles.split(",") if x.strip()] or None
        res = send_digest_to_subscribers(
            catalog_path=args.catalog,
            store_path=args.store,
            config_path=args.config,
            article_ids=ids,
            dry_run=args.dry_run,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res.get("ok") else 1

    store = load_subscribers_store(args.store)
    subs = store.get("subscribers") or {}
    confirmed = sum(1 for s in subs.values() if s.get("status") == "confirmed")
    pending = sum(1 for s in subs.values() if s.get("status") == "pending")
    unsub = sum(1 for s in subs.values() if s.get("status") == "unsubscribed")
    print(json.dumps({"total": len(subs), "confirmed": confirmed, "pending": pending, "unsubscribed": unsub}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
