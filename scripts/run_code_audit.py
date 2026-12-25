#!/usr/bin/env python3
"""Audit external code/data attachment links for AIResearch submissions with SSRF protection
and smart GitHub repository metadata/README inspection."""

from __future__ import annotations

import argparse
import html
import ipaddress
import json
import os
import re
import socket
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


def check_ssrf_safe(url: str) -> tuple[bool, str]:
    """Block loopback, private, link-local, metadata, and internal hostnames before outbound requests."""
    try:
        parsed = urlparse(url.strip())
    except Exception as exc:
        return False, f"Malformed URL: {exc}"

    if parsed.scheme not in {"http", "https"}:
        return False, f"Disallowed URL scheme '{parsed.scheme}'"

    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host:
        return False, "Missing hostname"

    if host in {"localhost", "localhost.localdomain", "metadata.google.internal"} or host.endswith(
        (".local", ".internal", ".localhost", ".home.arpa")
    ):
        return False, f"Blocked local/internal hostname: {host}"

    fake_ip_net = ipaddress.ip_network("198.18.0.0/15")
    in_ci = bool(os.environ.get("GITHUB_ACTIONS"))

    def _is_public_ip(ip_str: str, allow_local_tun_fakeip: bool = False) -> bool:
        try:
            ip_obj = ipaddress.ip_address(ip_str)
        except ValueError:
            return False
        if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
            ip_obj = ip_obj.ipv4_mapped
        if allow_local_tun_fakeip and not in_ci and isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in fake_ip_net:
            # Allow local desktop TUN/Fake-IP DNS proxies (e.g. Clash/Surge) for real external domain names outside CI
            return True
        return ip_obj.is_global and not (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        )

    try:
        ipaddress.ip_address(host)
        if not _is_public_ip(host, allow_local_tun_fakeip=False):
            return False, f"Blocked non-public IP address: {host}"
        return True, ""
    except ValueError:
        pass

    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        return False, f"DNS resolution failed for '{host}': {exc}"

    if not infos:
        return False, f"No DNS records resolved for '{host}'"

    for info in infos:
        ip_str = info[4][0]
        if not _is_public_ip(ip_str, allow_local_tun_fakeip=True):
            return False, f"Blocked hostname '{host}' resolving to non-public IP '{ip_str}'"

    return True, ""


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Ensure every HTTP redirect target passes SSRF validation."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        safe, reason = check_ssrf_safe(newurl)
        if not safe:
            raise urllib.error.URLError(f"SSRF redirect blocked: {reason}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def strip_html_tags(raw_html: str) -> str:
    no_script = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw_html, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", no_script)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _extract_github_repo(url: str) -> tuple[str, str] | None:
    parsed = urlparse(url.strip())
    if (parsed.hostname or "").lower() not in {"github.com", "www.github.com"}:
        return None
    parts = [p for p in parsed.path.strip("/").split("/") if p]
    if len(parts) == 2:
        owner, repo = parts[0], parts[1].removesuffix(".git")
        if owner and repo:
            return owner, repo
    return None


def _inspect_github_repo(owner: str, repo: str, timeout_sec: int = 10) -> str:
    """Fetch structured repository metadata and README excerpt for a GitHub repository."""
    headers = {
        "User-Agent": "AIResearch-Editorial-LinkAuditor/2.0",
        "Accept": "application/vnd.github+json",
    }
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or ""
    if token.strip():
        headers["Authorization"] = f"Bearer {token.strip()}"

    opener = urllib.request.build_opener(_SafeRedirectHandler())
    api_url = f"https://api.github.com/repos/{owner}/{repo}"
    try:
        req = urllib.request.Request(api_url, headers=headers, method="GET")
        with opener.open(req, timeout=timeout_sec) as resp:
            meta = json.loads(resp.read(65536).decode("utf-8", "replace"))
    except Exception:
        return ""

    default_branch = meta.get("default_branch") or "main"
    lic = (meta.get("license") or {}).get("spdx_id") or "Unspecified"
    summary_lines = [
        f"GitHub Repo: {meta.get('full_name', f'{owner}/{repo}')}",
        f"Description: {meta.get('description') or 'None'}",
        f"Primary Language: {meta.get('language') or 'Unknown'} | License: {lic} | Default Branch: {default_branch}",
        f"Stars: {meta.get('stargazers_count', 0)} | Last Pushed: {meta.get('pushed_at', 'N/A')}",
    ]

    readme_excerpt = ""
    for readme_name in ("README.md", "readme.md", "README.rst", "README.txt"):
        raw_url = f"https://raw.githubusercontent.com/{owner}/{repo}/{default_branch}/{readme_name}"
        try:
            r_req = urllib.request.Request(raw_url, headers={"User-Agent": "AIResearch-Editorial-LinkAuditor/2.0"})
            with opener.open(r_req, timeout=min(timeout_sec, 8)) as r_resp:
                readme_excerpt = r_resp.read(4096).decode("utf-8", "replace").strip()
                break
        except Exception:
            continue

    if readme_excerpt:
        summary_lines.append("README Excerpt:\n" + readme_excerpt[:1800])

    return "\n".join(summary_lines)


def probe_url(url: str, timeout_sec: int = 15, skip_ssrf: bool = False) -> dict[str, Any]:
    t0 = time.perf_counter()
    if not skip_ssrf:
        safe, reason = check_ssrf_safe(url)
        if not safe:
            return {
                "url": url,
                "final_url": url,
                "reachable": False,
                "http_status": None,
                "content_type": "",
                "elapsed_sec": round(time.perf_counter() - t0, 4),
                "preview": "",
                "error": f"Security check blocked URL: {reason}",
            }

    opener = urllib.request.build_opener(_SafeRedirectHandler())
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "AIResearch-Editorial-LinkAuditor/2.0"},
        method="GET",
    )
    try:
        with opener.open(req, timeout=timeout_sec) as resp:
            status_code = getattr(resp, "status", 200)
            final_url = resp.geturl() or url
            content_type = resp.headers.get("Content-Type", "")
            raw_bytes = resp.read(32768)
            elapsed = round(time.perf_counter() - t0, 4)

            preview = ""
            gh_repo = _extract_github_repo(final_url) or _extract_github_repo(url)
            if gh_repo is not None:
                preview = _inspect_github_repo(gh_repo[0], gh_repo[1], timeout_sec=min(timeout_sec, 10))

            if not preview:
                if "html" in content_type.lower():
                    decoded = raw_bytes.decode("utf-8", "replace")
                    title_m = re.search(r"<title[^>]*>(.*?)</title>", decoded, re.I | re.S)
                    page_title = html.unescape(title_m.group(1)).strip() if title_m else ""
                    body_snippet = strip_html_tags(decoded)[:1500]
                    preview = f"Title: {page_title}\nExcerpt: {body_snippet}"
                elif any(t in content_type.lower() for t in ("text", "json", "xml", "yaml")):
                    preview = raw_bytes.decode("utf-8", "replace")[:2000]
                else:
                    preview = f"[Binary/Archive attachment, Content-Type={content_type}, first_chunk={len(raw_bytes)} bytes]"

            return {
                "url": url,
                "final_url": final_url,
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
            "final_url": url,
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
            "final_url": url,
            "reachable": False,
            "http_status": None,
            "content_type": "",
            "elapsed_sec": round(time.perf_counter() - t0, 4),
            "preview": "",
            "error": str(exc),
        }


def _detect_machine_format(url: str, content_type: str = "") -> str:
    """Detect whether an attachment URL or HTTP Content-Type is directly machine-readable."""
    ct = (content_type or "").lower()
    path_low = (urlparse(url).path or "").lower()
    if "application/json" in ct or path_low.endswith(".json"):
        return "json"
    if "ndjson" in ct or "jsonl" in ct or path_low.endswith((".jsonl", ".ndjson")):
        return "jsonl"
    if "text/csv" in ct or path_low.endswith(".csv"):
        return "csv"
    if "tab-separated-values" in ct or path_low.endswith(".tsv"):
        return "tsv"
    if "parquet" in ct or path_low.endswith(".parquet"):
        return "parquet"
    if "yaml" in ct or path_low.endswith((".yaml", ".yml")):
        return "yaml"
    if "markdown" in ct or path_low.endswith(".md"):
        return "markdown"
    if path_low.endswith((".h5", ".hdf5")):
        return "hdf5"
    if path_low.endswith(".nc"):
        return "netcdf"
    if path_low.endswith((".npz", ".npy")):
        return "numpy"
    if path_low.endswith(".ipynb"):
        return "jupyter"
    if path_low.endswith(".py"):
        return "python"
    if "text/plain" in ct:
        return "text"
    return ""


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
    metrics_url = str(attachments.get("metrics_url", "") or "").strip() if isinstance(attachments, dict) else ""
    structured_data_url = str(attachments.get("structured_data_url", "") or "").strip() if isinstance(attachments, dict) else ""
    schema_or_api_url = str(attachments.get("schema_or_api_url", "") or "").strip() if isinstance(attachments, dict) else ""
    description = str(attachments.get("description", "") or "").strip() if isinstance(attachments, dict) else ""

    urls_to_check: list[tuple[str, str]] = []
    for field_name, u_val in (
        ("code_url", code_url),
        ("data_url", data_url),
        ("metrics_url", metrics_url),
        ("structured_data_url", structured_data_url),
        ("schema_or_api_url", schema_or_api_url),
    ):
        if u_val:
            urls_to_check.append((field_name, u_val))

    if not urls_to_check:
        return {
            "has_links": False,
            "status": "no_attachment",
            "code_url": "",
            "data_url": "",
            "metrics_url": "",
            "structured_data_url": "",
            "schema_or_api_url": "",
            "machine_readable_links_count": 0,
            "detected_machine_formats": [],
            "description": description,
            "checks": [],
        }

    checks: list[dict[str, Any]] = []
    any_invalid = False
    all_probed_ok = True
    detected_machine_formats: list[str] = []
    machine_readable_links_count = 0

    for label, u in urls_to_check:
        if not is_valid_http_url(u):
            any_invalid = True
            all_probed_ok = False
            checks.append({"field": label, "url": u, "valid_format": False, "reachable": False, "error": "Invalid URL"})
        elif probe_network:
            probe_res = probe_url(u, timeout_sec=timeout_sec)
            probe_res["field"] = label
            probe_res["valid_format"] = True
            fmt_hit = _detect_machine_format(probe_res.get("final_url") or u, probe_res.get("content_type", ""))
            probe_res["detected_format"] = fmt_hit
            if fmt_hit or label in {"metrics_url", "structured_data_url", "schema_or_api_url"}:
                machine_readable_links_count += 1
                if fmt_hit and fmt_hit not in detected_machine_formats:
                    detected_machine_formats.append(fmt_hit)
            if not probe_res["reachable"]:
                all_probed_ok = False
            checks.append(probe_res)
        else:
            fmt_hit = _detect_machine_format(u)
            if fmt_hit or label in {"metrics_url", "structured_data_url", "schema_or_api_url"}:
                machine_readable_links_count += 1
                if fmt_hit and fmt_hit not in detected_machine_formats:
                    detected_machine_formats.append(fmt_hit)
            checks.append(
                {
                    "field": label,
                    "url": u,
                    "valid_format": True,
                    "reachable": None,
                    "detected_format": fmt_hit,
                    "error": "",
                }
            )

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
        "metrics_url": metrics_url,
        "structured_data_url": structured_data_url,
        "schema_or_api_url": schema_or_api_url,
        "machine_readable_links_count": machine_readable_links_count,
        "detected_machine_formats": detected_machine_formats,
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
