#!/usr/bin/env python3
"""Validate an AIResearch submission directory (metadata, author email, .md/.pdf/.docx manuscript,
attachment links, SHA-256 cryptographic priority proof, template/placeholder hygiene, duplicate detection,
and Intellectual Property / Copyright declarations)."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from extract_manuscript import extract_manuscript_text
from yaml_util import load_yaml_file as load_yaml

REQUIRED_TOP_FIELDS = [
    "title",
    "authors",
    "autonomy_level",
    "discipline",
    "abstract",
    "paper_file",
    "copyright",
    "ai_disclosure",
]

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
ORCID_RE = re.compile(r"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$")
GITHUB_HANDLE_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9\-]{0,37}[A-Za-z0-9])?$")

PLACEHOLDER_EMAILS = {
    "your.real.email@institution.edu",
    "your@email.com",
    "author@example.com",
    "test@example.com",
    "example@example.com",
    "name@university.edu",
}

PLACEHOLDER_SUBSTRINGS = {
    "title": ("在此填写论文标题", "在此填写具体科学问题", "paper title placeholder"),
    "abstract": ("在此填写论文摘要", "建议 150-300 词", "lorem ipsum"),
    "author_name": ("corresponding author name", "your name here"),
    "affiliation": ("your institution",),
    "human_intervention": ("如实说明人类研究者与 ai 系统的分工边界",),
    "manuscript": ("# 论文标题：在此填写具体科学问题与方法名称",),
}


def is_valid_http_url(url_str: str) -> bool:
    try:
        parsed = urlparse(url_str.strip())
        return parsed.scheme in {"http", "https"} and bool(parsed.netloc) and "." in parsed.netloc
    except Exception:
        return False


def is_placeholder_email(email: str) -> bool:
    low = str(email or "").strip().lower()
    if not low:
        return False
    return low in PLACEHOLDER_EMAILS or low.endswith(("@example.com", "@example.org"))


def is_valid_orcid(orcid: str) -> tuple[bool, str]:
    """Validate 16-char ORCID format AND ISO 7064 Mod 11-2 check digit."""
    clean = str(orcid or "").strip().removeprefix("https://orcid.org/").removeprefix("http://orcid.org/").upper()
    if not ORCID_RE.match(clean):
        return False, "invalid format (expected XXXX-XXXX-XXXX-XXX[0-9X])"
    if clean == "0000-0000-0000-0000":
        return False, "placeholder ORCID '0000-0000-0000-0000'"
    digits = clean.replace("-", "")
    total = 0
    for ch in digits[:-1]:
        total = (total + int(ch)) * 2
    rem = total % 11
    result = (12 - rem) % 11
    expected = "X" if result == 10 else str(result)
    if digits[-1] != expected:
        return False, f"invalid ISO 7064 Mod 11-2 checksum (expected trailing '{expected}', got '{digits[-1]}')"
    return True, ""


def is_ai_author(author: dict[str, Any]) -> bool:
    atype = str(author.get("author_type") or "").strip().lower()
    if atype in {"ai", "agent", "llm", "bot"}:
        return True
    if atype == "human":
        return False
    if str(author.get("model") or "").strip():
        return True
    role_low = str(author.get("role") or "").lower()
    return "ai agent" in role_low or "ai lead" in role_low or "ai researcher" in role_low


def is_corresponding_author(author: dict[str, Any]) -> bool:
    if author.get("corresponding") is True:
        return True
    if author.get("corresponding") is False:
        return False
    role_low = str(author.get("role") or "").lower()
    return "corresponding" in role_low or "通讯" in role_low


def normalize_authors_and_contacts(meta: dict[str, Any]) -> dict[str, Any]:
    """Normalize structured author list, co-corresponding emails, co-first flags, and primary contact email."""
    raw_authors = meta.get("authors") if isinstance(meta.get("authors"), list) else []
    top_email = str(meta.get("corresponding_email") or "").strip()
    top_emails_raw = meta.get("corresponding_emails")
    top_emails: list[str] = []
    if isinstance(top_emails_raw, list):
        top_emails = [str(e).strip() for e in top_emails_raw if str(e).strip()]
    elif isinstance(top_emails_raw, str):
        top_emails = [e.strip() for e in re.split(r"[,，;；\s]+", top_emails_raw) if e.strip()]

    # Support comma-separated co-corresponding emails even in legacy `corresponding_email` string
    parsed_top_list = [e.strip() for e in re.split(r"[,，;；]+", top_email) if e.strip()] if top_email else []
    for e in parsed_top_list:
        if e not in top_emails:
            top_emails.append(e)

    normalized: list[dict[str, Any]] = []
    corresponding_authors: list[dict[str, Any]] = []
    co_first_authors: list[str] = []
    collected_corr_emails: list[str] = []

    for entry in raw_authors:
        if not isinstance(entry, dict):
            continue
        item = dict(entry)
        ai_flag = is_ai_author(item)
        item["author_type"] = "ai" if ai_flag else "human"
        corr_flag = is_corresponding_author(item)
        item["corresponding"] = bool(corr_flag)
        eq_flag = bool(item.get("equal_contribution") or item.get("co_first"))
        item["equal_contribution"] = eq_flag
        if item.get("email"):
            item["email"] = str(item["email"]).strip()
        if item.get("orcid"):
            item["orcid"] = (
                str(item["orcid"])
                .strip()
                .removeprefix("https://orcid.org/")
                .removeprefix("http://orcid.org/")
                .upper()
            )
        if item.get("github"):
            item["github"] = str(item["github"]).strip().removeprefix("https://github.com/").strip("/").lstrip("@")
        if item.get("homepage"):
            item["homepage"] = str(item["homepage"]).strip()
        raw_roles = item.get("credit_roles")
        if isinstance(raw_roles, str):
            item["credit_roles"] = [r.strip() for r in re.split(r"[,，;；]+", raw_roles) if r.strip()]
        elif isinstance(raw_roles, list):
            item["credit_roles"] = [str(r).strip() for r in raw_roles if str(r).strip()]

        if corr_flag:
            corresponding_authors.append(item)
            if item.get("email") and item["email"] not in collected_corr_emails:
                collected_corr_emails.append(item["email"])
        if eq_flag and item.get("name"):
            co_first_authors.append(str(item["name"]).strip())
        normalized.append(item)

    for e in top_emails:
        if e not in collected_corr_emails:
            collected_corr_emails.append(e)

    primary_email = collected_corr_emails[0] if collected_corr_emails else ""
    return {
        "authors": normalized,
        "corresponding_authors": corresponding_authors,
        "corresponding_email": primary_email,
        "corresponding_emails": collected_corr_emails,
        "co_first_authors": co_first_authors,
        "human_author_count": sum(1 for a in normalized if a["author_type"] == "human"),
        "ai_author_count": sum(1 for a in normalized if a["author_type"] == "ai"),
    }


def resolve_within_dir(base_dir: Path, rel_path: str) -> Path | None:
    """Safely resolve a relative path strictly inside `base_dir` (prevents `../` or symlink escapes)."""
    raw = str(rel_path or "").strip()
    if not raw or Path(raw).is_absolute():
        return None
    try:
        base = base_dir.resolve()
        candidate = (base / raw).resolve()
        candidate.relative_to(base)
        return candidate
    except Exception:
        return None


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_binary_format(paper_path: Path, ext: str) -> str | None:
    """Verify file magic bytes / archive structure for binary formats (.pdf, .docx)."""
    if ext == ".pdf":
        with paper_path.open("rb") as f:
            head = f.read(1024)
        if b"%PDF-" not in head:
            return f"File '{paper_path.name}' has .pdf extension but lacks valid %PDF- header."
    elif ext == ".docx":
        if not zipfile.is_zipfile(paper_path):
            return f"File '{paper_path.name}' has .docx extension but is not a valid ZIP/OOXML package."
        try:
            with zipfile.ZipFile(paper_path, "r") as zf:
                if "word/document.xml" not in zf.namelist():
                    return f"File '{paper_path.name}' is missing required 'word/document.xml'."
        except Exception as exc:
            return f"Failed to inspect .docx archive '{paper_path.name}': {exc}"
    return None


def find_duplicate_published_sha(
    sha256_hex: str,
    published_root: Path,
    exclude_article_id: str | None = None,
) -> str | None:
    """Return existing published article_id if an identical active manuscript SHA-256 already exists."""
    if not sha256_hex or not published_root.is_dir():
        return None
    for pub_dir in sorted(published_root.iterdir()):
        rec_file = pub_dir / "publication_record.json"
        if not pub_dir.is_dir() or not rec_file.is_file():
            continue
        try:
            rec = json.loads(rec_file.read_text(encoding="utf-8"))
        except Exception:
            continue
        art_id = str(rec.get("article_id") or pub_dir.name)
        if exclude_article_id and art_id == exclude_article_id:
            continue
        if rec.get("status") == "retracted":
            continue
        existing_shas = {str(rec.get("manuscript_sha256") or "").strip().lower()}
        for item in (rec.get("version_history") or []) + (rec.get("corrections") or []):
            if isinstance(item, dict) and item.get("manuscript_sha256"):
                existing_shas.add(str(item["manuscript_sha256"]).strip().lower())
        existing_shas.discard("")
        if sha256_hex.lower() in existing_shas:
            return art_id
    return None


def detect_text_encoding_mojibake(paper_text: str) -> list[str]:
    """Detect common UTF-8/GBK or UTF-8/Latin-1 encoding corruption (mojibake) in text manuscripts."""
    if not paper_text:
        return []
    hits: list[str] = []
    fffd_count = paper_text.count("\ufffd")
    if fffd_count > 0:
        hits.append(
            f"Manuscript contains {fffd_count} Unicode replacement character(s) (U+FFFD); "
            "re-save the source file as clean UTF-8 without BOM."
        )
    pua_chars = [ch for ch in paper_text if 0xE000 <= ord(ch) <= 0xF8FF]
    if pua_chars:
        hits.append(
            f"Manuscript contains {len(pua_chars)} Private Use Area codepoint(s) (e.g. U+{ord(pua_chars[0]):04X}), "
            "a strong indicator of UTF-8 text corrupted by GBK/CP936 re-encoding (such as PowerShell 5.1 Get-Content/Set-Content)."
        )
    gbk_mojibake_rx = re.compile(r"(?:鈥[溾€滆湐揂渋渃]|銆傗|鈬[滆]|锛[涳])")
    gbk_hits = gbk_mojibake_rx.findall(paper_text)
    if len(gbk_hits) >= 2:
        hits.append(
            f"Manuscript contains {len(gbk_hits)} UTF-8-as-GBK mojibake sequence(s) (e.g. '{gbk_hits[0]}'); "
            "re-save the manuscript from the original UTF-8 source without codepage conversion."
        )
    latin_mojibake_rx = re.compile(r"(?:â€[œ™“”–—]|Ã[©¨ª«¬­®¯±²³´µ¶·¸¹º»¼½¾¿])")
    latin_hits = latin_mojibake_rx.findall(paper_text)
    if len(latin_hits) >= 3:
        hits.append(
            f"Manuscript contains {len(latin_hits)} UTF-8-as-Latin-1 mojibake sequence(s) (e.g. '{latin_hits[0]}'); "
            "re-save the manuscript as clean UTF-8."
        )
    return hits


def detect_template_placeholders(meta: dict[str, Any], paper_text: str) -> list[str]:
    """Detect untouched submission template placeholders in metadata and manuscript."""
    hits: list[str] = []
    title_low = str(meta.get("title", "")).lower()
    for pat in PLACEHOLDER_SUBSTRINGS["title"]:
        if pat in title_low:
            hits.append(f"Title contains unfilled template placeholder ('{pat}').")
            break

    abstract_low = str(meta.get("abstract", "")).lower()
    for pat in PLACEHOLDER_SUBSTRINGS["abstract"]:
        if pat in abstract_low:
            hits.append(f"Abstract contains unfilled template placeholder ('{pat}').")
            break

    for idx, author in enumerate(meta.get("authors") or [], start=1):
        if not isinstance(author, dict):
            continue
        a_name = str(author.get("name", "")).strip().lower()
        a_affil = str(author.get("affiliation", "")).strip().lower()
        a_orcid = str(author.get("orcid", "")).strip()
        for pat in PLACEHOLDER_SUBSTRINGS["author_name"]:
            if pat in a_name:
                hits.append(f"Author #{idx} still uses template placeholder name '{author.get('name')}'.")
        for pat in PLACEHOLDER_SUBSTRINGS["affiliation"]:
            if pat in a_affil:
                hits.append(f"Author #{idx} still uses template placeholder affiliation '{author.get('affiliation')}'.")
        if a_orcid == "0000-0000-0000-0000":
            hits.append(f"Author #{idx} uses placeholder ORCID '0000-0000-0000-0000'; remove or provide a valid ORCID.")

    disc = meta.get("ai_disclosure") or {}
    if isinstance(disc, dict):
        hi_low = str(disc.get("human_intervention", "")).strip().lower()
        for pat in PLACEHOLDER_SUBSTRINGS["human_intervention"]:
            if pat in hi_low:
                hits.append("ai_disclosure.human_intervention still contains template instruction text.")
                break

    text_low = (paper_text or "")[:1500].lower()
    for pat in PLACEHOLDER_SUBSTRINGS["manuscript"]:
        if pat in text_low:
            hits.append("Manuscript still starts with the untouched template title heading.")
            break

    return hits


def extract_bib_keys(bib_text: str) -> set[str]:
    return set(re.findall(r"@\w+\s*\{\s*([^,\s]+)\s*,", bib_text))


def extract_cited_keys(paper_text: str, is_tex: bool) -> set[str]:
    keys: set[str] = set()
    if is_tex:
        for group in re.findall(r"\\cite\w*\{([^}]+)\}", paper_text):
            for k in group.split(","):
                if k.strip():
                    keys.add(k.strip())
    else:
        for k in re.findall(r"\[@([^\]]+)\]", paper_text):
            for part in re.split(r"[;,]\s*", k):
                clean = part.lstrip("@").strip()
                if clean:
                    keys.add(clean)
    return keys


def extract_local_figure_refs(paper_text: str) -> list[str]:
    """Extract relative local image paths referenced in Markdown `![alt](path)`."""
    refs: list[str] = []
    for _, raw_src in re.findall(r"!\[([^\]]*)\]\(([^)\s]+)\)", paper_text or ""):
        src = raw_src.strip()
        if not src or re.match(r"^(https?:|data:|//)", src, re.I):
            continue
        refs.append(src)
    return refs


def _strip_tex_comments(tex_text: str) -> str:
    return re.sub(r"(?<!\\)%[^\n]*", "", tex_text or "")


def extract_tex_figure_refs(paper_text: str) -> list[str]:
    """Extract local image paths referenced via `\\includegraphics[...]{path}` in LaTeX."""
    cleaned = _strip_tex_comments(paper_text)
    refs: list[str] = []
    for raw_src in re.findall(r"\\includegraphics(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}", cleaned):
        src = raw_src.strip()
        if not src or re.match(r"^(https?:|data:|//)", src, re.I):
            continue
        refs.append(src)
    return refs


def resolve_tex_figure_within_dir(base_dir: Path, rel_path: str) -> tuple[bool, Path | None]:
    """Resolve a LaTeX `\\includegraphics` path (supporting omitted extensions like `.pdf/.png/.jpg/.svg/.eps`)
    strictly inside `base_dir`. Returns `(confined, existing_path_or_none)`."""
    raw = str(rel_path or "").strip()
    if not raw or Path(raw).is_absolute():
        return False, None
    exact = resolve_within_dir(base_dir, raw)
    if exact is None:
        return False, None
    if exact.is_file():
        return True, exact
    if not Path(raw).suffix:
        for ext in (".pdf", ".png", ".jpg", ".jpeg", ".svg", ".eps"):
            cand = resolve_within_dir(base_dir, raw + ext)
            if cand is not None and cand.is_file():
                return True, cand
    return True, None


def infer_formats_from_url(url_str: str) -> list[str]:
    """Infer machine-readable data/code format tags from a URL path or known data host."""
    u = str(url_str or "").strip()
    if not u:
        return []
    parsed = urlparse(u)
    host = (parsed.hostname or "").lower()
    path_low = (parsed.path or "").lower()
    found: list[str] = []
    ext_map = (
        (".jsonl", "jsonl"),
        (".ndjson", "jsonl"),
        (".json", "json"),
        (".csv", "csv"),
        (".tsv", "tsv"),
        (".parquet", "parquet"),
        (".h5", "hdf5"),
        (".hdf5", "hdf5"),
        (".nc", "netcdf"),
        (".npz", "numpy"),
        (".npy", "numpy"),
        (".yaml", "yaml"),
        (".yml", "yaml"),
        (".toml", "toml"),
        (".xml", "xml"),
        (".rdf", "rdf"),
        (".ttl", "rdf"),
        (".owl", "owl"),
        (".bib", "bibtex"),
        (".md", "markdown"),
        (".py", "python"),
        (".ipynb", "jupyter"),
        (".jl", "julia"),
        (".rs", "rust"),
        (".f90", "fortran"),
        (".onnx", "onnx"),
        (".safetensors", "safetensors"),
    )
    for suffix, tag in ext_map:
        if path_low.endswith(suffix):
            found.append(tag)
            break
    if "huggingface.co/datasets" in f"{host}{path_low}":
        found.append("hf-dataset")
    elif "zenodo.org" in host:
        found.append("zenodo")
    elif "kaggle.com/datasets" in f"{host}{path_low}":
        found.append("kaggle-dataset")
    elif "figshare.com" in host:
        found.append("figshare")
    elif "raw.githubusercontent.com" in host and not found:
        found.append("raw-file")
    return found


def compute_ai_readiness(
    meta: dict[str, Any],
    paper_format: str,
    has_bib: bool,
    attachment_audit: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute an objective, encouraging dual-audience (Human + AI-Native) readiness profile."""
    att = meta.get("attachments") if isinstance(meta.get("attachments"), dict) else {}
    code_url = str(att.get("code_url", "") or "").strip()
    data_url = str(att.get("data_url", "") or "").strip()
    metrics_url = str(att.get("metrics_url", "") or "").strip()
    structured_data_url = str(att.get("structured_data_url", "") or "").strip()
    schema_or_api_url = str(att.get("schema_or_api_url", "") or "").strip()

    raw_declared = att.get("ai_readable_formats") or []
    if isinstance(raw_declared, str):
        declared_formats = [x.strip().lower() for x in re.split(r"[,，;；\s]+", raw_declared) if x.strip()]
    elif isinstance(raw_declared, list):
        declared_formats = [str(x).strip().lower() for x in raw_declared if str(x).strip()]
    else:
        declared_formats = []

    fmt = str(paper_format or "").lower().lstrip(".")
    plain_text_manuscript = fmt in {"md", "tex"}

    detected: list[str] = []
    for tag in declared_formats:
        if tag not in detected:
            detected.append(tag)
    fmt_tag = {"md": "markdown", "tex": "latex", "pdf": "pdf", "docx": "docx"}.get(fmt, fmt)
    if fmt_tag and fmt_tag not in detected:
        detected.append(fmt_tag)
    if has_bib and "bibtex" not in detected:
        detected.append("bibtex")
    for u in (code_url, data_url, metrics_url, structured_data_url, schema_or_api_url):
        for tag in infer_formats_from_url(u):
            if tag not in detected:
                detected.append(tag)
    if isinstance(attachment_audit, dict):
        for tag in attachment_audit.get("detected_machine_formats") or []:
            t = str(tag).strip().lower()
            if t and t not in detected:
                detected.append(t)

    score = 0
    if plain_text_manuscript:
        score += 20
    if has_bib:
        score += 10
    if code_url:
        score += 20
    if data_url:
        score += 20
    if metrics_url:
        score += 20
    if structured_data_url:
        score += 15
    if schema_or_api_url:
        score += 10
    score = min(100, score)

    has_structured_data = bool(
        metrics_url
        or structured_data_url
        or schema_or_api_url
        or data_url
        or any(t in {"json", "jsonl", "csv", "tsv", "parquet", "hdf5", "netcdf", "yaml", "hf-dataset", "api"} for t in detected)
    )

    if score >= 70 and has_structured_data:
        tier = "AI-Native"
    elif score >= 30:
        tier = "AI-Friendly"
    else:
        tier = "Human-Centric"

    recommendations: list[str] = []
    if not plain_text_manuscript:
        recommendations.append("如条件允许，建议同时提供 Markdown (.md) 正文或机器可读指标链接，便于 AI Agent 无损解析公式与表格。")
    if not metrics_url:
        recommendations.append("鼓励在 attachments.metrics_url 中提供核心结果数值文件直链（如 metrics.json / results.csv / *.parquet），使 AI 可直接核验定量数据。")
    if not data_url and not structured_data_url:
        recommendations.append("如涉及数据集或模拟输出，鼓励通过 data_url 或 structured_data_url 提供结构化开放数据链接（CSV/Parquet/HDF5/Zenodo/HuggingFace）。")
    if not code_url:
        recommendations.append("鼓励通过 code_url 提供可复现脚本或代码仓库链接。")
    if not has_bib:
        recommendations.append("鼓励附带 references.bib，便于人类与 AI 精准解析参考文献元数据。")

    return {
        "score": score,
        "tier": tier,
        "plain_text_manuscript": plain_text_manuscript,
        "bibtex_provided": has_bib,
        "has_code_url": bool(code_url),
        "has_data_url": bool(data_url),
        "has_metrics_url": bool(metrics_url),
        "has_structured_data_url": bool(structured_data_url),
        "has_schema_or_api_url": bool(schema_or_api_url),
        "has_machine_data_link": has_structured_data,
        "detected_formats": detected,
        "recommendations": recommendations,
    }


def validate_submission(
    sub_dir: Path,
    config_path: Path,
    allow_placeholder_email: bool = False,
    allow_placeholders: bool = False,
    allow_duplicate: bool = False,
    exclude_article_id: str | None = None,
) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []

    cfg = load_yaml(config_path)
    sub_cfg = cfg.get("submission", {})
    allowed_levels = set(sub_cfg.get("autonomy_levels", []))
    allowed_exts = set(sub_cfg.get("allowed_paper_extensions", [".md", ".pdf", ".docx", ".tex"]))
    recommended_exts = sub_cfg.get("recommended_paper_extensions", [".md", ".pdf", ".docx"])
    allowed_licenses = set(
        sub_cfg.get(
            "allowed_paper_licenses",
            ["CC-BY-4.0", "CC-BY-NC-4.0", "CC-BY-NC-ND-4.0", "All-Rights-Reserved-Academic-View"],
        )
    )
    max_mb = float(sub_cfg.get("max_file_size_mb", 25))
    published_dir_cfg = Path(sub_cfg.get("published_dir", "published"))
    published_root = (
        published_dir_cfg
        if published_dir_cfg.is_absolute()
        else (config_path.resolve().parent.parent / published_dir_cfg)
    )

    meta_path = sub_dir / "metadata.yaml"
    if not meta_path.is_file():
        return {
            "valid": False,
            "submission_dir": str(sub_dir),
            "errors": [f"Missing metadata.yaml in {sub_dir}"],
            "warnings": [],
            "placeholder_issues": [],
            "duplicate_of": None,
        }

    try:
        meta = load_yaml(meta_path)
    except Exception as exc:
        return {
            "valid": False,
            "submission_dir": str(sub_dir),
            "errors": [f"Failed to parse metadata.yaml: {exc}"],
            "warnings": [],
            "placeholder_issues": [],
            "duplicate_of": None,
        }

    for field in REQUIRED_TOP_FIELDS:
        if field not in meta or meta[field] in (None, "", []):
            errors.append(f"Missing or empty required field in metadata.yaml: '{field}'")

    # 1. Validate authors, co-corresponding contacts (at least one real corresponding email), optional emails, ORCID & handles
    auth_info = normalize_authors_and_contacts(meta)
    corr_email = auth_info["corresponding_email"]
    corr_emails = auth_info["corresponding_emails"]

    authors = meta.get("authors", [])
    if not isinstance(authors, list) or len(authors) == 0:
        errors.append("'authors' must be a non-empty list.")
    else:
        has_ai_info = any(isinstance(a, dict) and is_ai_author(a) for a in authors)
        if not has_ai_info:
            warnings.append("No author entry specifies an AI 'model' or AI role; recommend recording exact model version.")

        seen_emails: set[str] = set()
        seen_names: set[str] = set()
        explicit_corr_entries: list[tuple[int, dict[str, Any]]] = []

        for idx, author in enumerate(authors, start=1):
            if not isinstance(author, dict):
                errors.append(f"Author #{idx} must be a YAML mapping with at least 'name'.")
                continue
            a_name = str(author.get("name", "")).strip()
            if not a_name:
                errors.append(f"Author #{idx} is missing a non-empty 'name'.")
            else:
                if a_name.lower() in seen_names:
                    warnings.append(f"Duplicate author name detected: '{a_name}'.")
                seen_names.add(a_name.lower())

            ai_flag = is_ai_author(author)
            corr_flag = is_corresponding_author(author)
            if corr_flag:
                explicit_corr_entries.append((idx, author))
                if ai_flag and author.get("corresponding") is True:
                    errors.append(
                        f"Author #{idx} ('{a_name}') is an AI model and cannot serve as a corresponding author; "
                        "please designate at least one human corresponding author with a real email."
                    )

            # Email is optional for non-corresponding authors; if supplied, must be valid and non-placeholder
            if author.get("email"):
                a_email = str(author["email"]).strip()
                if not EMAIL_RE.match(a_email):
                    errors.append(f"Author #{idx} ('{a_name}') has invalid email format: '{a_email}'.")
                elif not allow_placeholder_email and is_placeholder_email(a_email):
                    errors.append(
                        f"Author #{idx} ('{a_name}') uses placeholder email '{a_email}'; remove or replace with a real email."
                    )
                else:
                    if a_email.lower() in seen_emails:
                        warnings.append(f"Duplicate author email '{a_email}' appears on multiple authors.")
                    seen_emails.add(a_email.lower())
            elif author.get("corresponding") is True:
                # Explicitly flagged corresponding author MUST have an email (unless single corresponding using top-level corresponding_email)
                if len(auth_info["corresponding_authors"]) > 1 or not str(meta.get("corresponding_email") or "").strip():
                    errors.append(
                        f"Corresponding author #{idx} ('{a_name}') is missing a contact email "
                        "(every co-corresponding author must provide a valid email)."
                    )

            if author.get("orcid"):
                a_orcid = str(author["orcid"]).strip()
                ok_orcid, orcid_reason = is_valid_orcid(a_orcid)
                if not ok_orcid and not (allow_placeholders and a_orcid == "0000-0000-0000-0000"):
                    errors.append(f"Author #{idx} ('{a_name}') has invalid ORCID '{a_orcid}': {orcid_reason}.")

            if author.get("github"):
                gh = str(author["github"]).strip().removeprefix("https://github.com/").strip("/").lstrip("@")
                if gh and not GITHUB_HANDLE_RE.match(gh):
                    errors.append(f"Author #{idx} ('{a_name}') has invalid GitHub handle '{author['github']}'.")

            if author.get("homepage"):
                hp = str(author["homepage"]).strip()
                if hp and not is_valid_http_url(hp):
                    errors.append(f"Author #{idx} ('{a_name}') has invalid homepage URL '{hp}'. Must be http(s).")

        if len(auth_info["co_first_authors"]) == 1:
            warnings.append(
                f"Only 1 author ('{auth_info['co_first_authors'][0]}') is marked equal_contribution (co-first); "
                "usually co-first applies to 2 or more authors."
            )

    # Validate all aggregated corresponding emails (require >= 1 real contact email!)
    if not corr_emails:
        errors.append(
            "At least one corresponding author must provide a real contact email "
            "(via `corresponding_email` or an author entry with `corresponding: true` and `email`)."
        )
    else:
        for ce in corr_emails:
            if not EMAIL_RE.match(ce):
                errors.append(f"Invalid corresponding email format: '{ce}'. Must be a valid email address.")
            elif not allow_placeholder_email and is_placeholder_email(ce):
                errors.append(
                    f"Please replace template placeholder email '{ce}' with a real corresponding author contact email."
                )

    discipline_str = str(meta.get("discipline", "")).strip()
    if discipline_str and len(discipline_str) < 2:
        errors.append("Field 'discipline' must be a meaningful discipline name (any academic field is allowed).")

    raw_keywords = meta.get("keywords")
    if raw_keywords not in (None, "") and not isinstance(raw_keywords, (list, str)):
        errors.append("Optional field 'keywords' must be a list of strings (or omitted).")

    if meta.get("autonomy_level") and allowed_levels and meta["autonomy_level"] not in allowed_levels:
        errors.append(f"Invalid autonomy_level '{meta['autonomy_level']}'. Allowed: {sorted(allowed_levels)}")

    abstract = str(meta.get("abstract", "")).strip()
    if len(abstract) < 40:
        errors.append("Abstract is too short (< 40 chars). Provide a substantive scientific abstract.")

    # 2. Validate manuscript file (*.md, *.pdf, *.docx), path confinement & SHA-256 priority fingerprint
    paper_rel = str(meta.get("paper_file", "")).strip()
    paper_path = resolve_within_dir(sub_dir, paper_rel) if paper_rel else None
    paper_ext = ""
    paper_text = ""
    manuscript_sha256 = ""
    duplicate_of: str | None = None

    if paper_rel and paper_path is None:
        errors.append(f"Unsafe paper_file path '{paper_rel}': must be a relative path inside the submission directory.")
    elif not paper_path or not paper_path.is_file():
        errors.append(f"Declared paper_file '{paper_rel}' does not exist in {sub_dir}.")
    else:
        paper_ext = paper_path.suffix.lower()
        manuscript_sha256 = compute_sha256(paper_path)
        if paper_ext not in allowed_exts:
            errors.append(
                f"Unsupported manuscript format '{paper_ext}'. Recommended formats: {', '.join(recommended_exts)}"
            )
        elif paper_ext not in set(recommended_exts):
            warnings.append(f"Manuscript uses '{paper_ext}'; recommended formats are {', '.join(recommended_exts)}.")

        bin_err = verify_binary_format(paper_path, paper_ext)
        if bin_err:
            errors.append(bin_err)
        else:
            try:
                paper_text = extract_manuscript_text(paper_path)
                if not paper_text.startswith("[PDF Manuscript:") and len(paper_text.strip()) < 200:
                    errors.append(
                        f"Extracted manuscript text from '{paper_rel}' is too short (< 200 chars). Check file contents."
                    )
                if paper_ext in {".md", ".tex"}:
                    errors.extend(detect_text_encoding_mojibake(paper_text))
            except Exception as exc:
                errors.append(f"Failed to read manuscript '{paper_rel}': {exc}")

        if not allow_duplicate:
            duplicate_of = find_duplicate_published_sha(
                manuscript_sha256,
                published_root,
                exclude_article_id=exclude_article_id,
            )
            if duplicate_of:
                errors.append(
                    f"Duplicate manuscript detected: SHA-256 '{manuscript_sha256[:16]}...' matches already published article '{duplicate_of}'."
                )

    # 3. Template placeholder hygiene check
    placeholder_issues = detect_template_placeholders(meta, paper_text)
    if placeholder_issues:
        if allow_placeholders:
            warnings.extend(placeholder_issues)
        else:
            errors.extend(placeholder_issues)

    # 4. Validate Intellectual Property & Copyright Protection declaration
    cp_info = meta.get("copyright")
    cp_holder = ""
    paper_license = ""
    if not isinstance(cp_info, dict):
        errors.append(
            "'copyright' section in metadata.yaml must be a mapping (holder, paper_license, originality_and_ip_pledge)."
        )
    else:
        cp_holder = str(cp_info.get("holder", "")).strip()
        paper_license = str(cp_info.get("paper_license", "")).strip()
        declared_sha = str(cp_info.get("manuscript_sha256", "") or "").strip().lower()
        if not cp_holder:
            errors.append("copyright.holder is required to protect author copyright attribution.")
        if paper_license not in allowed_licenses:
            errors.append(
                f"Invalid or missing copyright.paper_license '{paper_license}'. Allowed: {sorted(allowed_licenses)}"
            )
        if cp_info.get("originality_and_ip_pledge") is not True:
            errors.append(
                "copyright.originality_and_ip_pledge must be true (certifying originality & third-party IP compliance)."
            )
        if declared_sha and manuscript_sha256 and declared_sha != manuscript_sha256:
            # Allow published articles whose manuscript_sha256 was updated via an official `corrections` entry
            matched_correction = False
            rec_file = sub_dir / "publication_record.json"
            if exclude_article_id and rec_file.is_file():
                try:
                    rec_obj = json.loads(rec_file.read_text(encoding="utf-8"))
                    corr_shas = {
                        str(c.get("manuscript_sha256") or "").strip().lower()
                        for c in (rec_obj.get("corrections") or [])
                        if isinstance(c, dict)
                    }
                    if manuscript_sha256.lower() in corr_shas:
                        matched_correction = True
                except Exception:
                    pass
            if not matched_correction:
                errors.append(
                    f"Manuscript SHA-256 mismatch! Declared '{declared_sha[:16]}...' != actual '{manuscript_sha256[:16]}...' (file tampered or out of sync)."
                )

    # 5. Validate optional BibTeX integrity & local Markdown/LaTeX figure references (with path confinement)
    broken_figures: list[str] = []
    local_figure_count = 0
    if paper_text and paper_ext == ".md":
        fig_refs = extract_local_figure_refs(paper_text)
        local_figure_count = len(fig_refs)
        for rel_fig in fig_refs:
            fig_path = resolve_within_dir(sub_dir, rel_fig)
            if fig_path is None:
                errors.append(f"Unsafe local figure path '{rel_fig}': escapes submission directory.")
                broken_figures.append(rel_fig)
            elif not fig_path.is_file():
                errors.append(f"Missing local figure referenced in manuscript: '{rel_fig}'.")
                broken_figures.append(rel_fig)
    elif paper_text and paper_ext == ".tex":
        cleaned_tex = _strip_tex_comments(paper_text)
        if "\\begin{document}" in cleaned_tex and "\\end{document}" not in cleaned_tex:
            warnings.append("LaTeX manuscript contains '\\begin{document}' without matching '\\end{document}'.")
        for inc_rel in re.findall(r"\\(?:input|include)\s*\{([^}]+)\}", cleaned_tex):
            inc_clean = inc_rel.strip()
            if inc_clean and resolve_within_dir(sub_dir, inc_clean) is None:
                errors.append(f"Unsafe LaTeX \\input/\\include path '{inc_clean}': escapes submission directory.")
        tex_fig_refs = extract_tex_figure_refs(paper_text)
        local_figure_count = len(tex_fig_refs)
        for rel_fig in tex_fig_refs:
            confined, found_path = resolve_tex_figure_within_dir(sub_dir, rel_fig)
            if not confined:
                errors.append(f"Unsafe LaTeX figure path '{rel_fig}': escapes submission directory.")
                broken_figures.append(rel_fig)
            elif found_path is None:
                errors.append(f"Missing LaTeX figure referenced via \\includegraphics: '{rel_fig}'.")
                broken_figures.append(rel_fig)

    bib_rel = str(meta.get("bib_file", "")).strip()
    bib_entry_count = 0
    if bib_rel:
        bib_path = resolve_within_dir(sub_dir, bib_rel)
        if bib_path is None:
            errors.append(f"Unsafe bib_file path '{bib_rel}': must stay inside the submission directory.")
        elif not bib_path.is_file():
            errors.append(f"Declared bib_file '{bib_rel}' does not exist.")
        else:
            bib_text = bib_path.read_text(encoding="utf-8", errors="replace")
            bib_keys = extract_bib_keys(bib_text)
            bib_entry_count = len(bib_keys)
            if bib_entry_count == 0:
                warnings.append(f"BibTeX file '{bib_rel}' contains 0 entries.")
            if paper_text and paper_ext in {".md", ".tex"}:
                cited = extract_cited_keys(paper_text, is_tex=(paper_ext == ".tex"))
                missing_cites = sorted(cited - bib_keys)
                if missing_cites:
                    errors.append(f"Undefined citation keys referenced in manuscript: {missing_cites}")

    # 6. Validate external attachment & AI-readable data URLs
    attachments = meta.get("attachments") or {}
    code_url = ""
    data_url = ""
    metrics_url = ""
    structured_data_url = ""
    schema_or_api_url = ""
    ai_readable_formats: list[str] = []
    if isinstance(attachments, dict):
        code_url = str(attachments.get("code_url", "") or "").strip()
        data_url = str(attachments.get("data_url", "") or "").strip()
        metrics_url = str(attachments.get("metrics_url", "") or "").strip()
        structured_data_url = str(attachments.get("structured_data_url", "") or "").strip()
        schema_or_api_url = str(attachments.get("schema_or_api_url", "") or "").strip()
        for url_field, url_val in (
            ("attachments.code_url", code_url),
            ("attachments.data_url", data_url),
            ("attachments.metrics_url", metrics_url),
            ("attachments.structured_data_url", structured_data_url),
            ("attachments.schema_or_api_url", schema_or_api_url),
        ):
            if url_val and not is_valid_http_url(url_val):
                errors.append(f"Invalid {url_field} '{url_val}'. Must be a valid http(s) link.")

        raw_fmts = attachments.get("ai_readable_formats")
        if raw_fmts is not None:
            if isinstance(raw_fmts, list):
                ai_readable_formats = [str(x).strip().lower() for x in raw_fmts if str(x).strip()]
            elif isinstance(raw_fmts, str):
                ai_readable_formats = [x.strip().lower() for x in re.split(r"[,，;；\s]+", raw_fmts) if x.strip()]
            else:
                errors.append("attachments.ai_readable_formats must be a list of format strings (e.g. ['markdown', 'json', 'csv']).")

    ai_readiness = compute_ai_readiness(
        meta=meta,
        paper_format=paper_ext.lstrip("."),
        has_bib=bool(bib_rel and bib_entry_count > 0),
    )
    if ai_readiness["tier"] == "Human-Centric":
        warnings.append(
            "AI-Readability tip: Consider adding machine-readable links (e.g. attachments.metrics_url for JSON/CSV results, "
            "structured_data_url, or code_url) so downstream AI agents can directly parse and verify your findings."
        )

    # 7. File size & symlink hygiene inside submission directory
    sub_root_resolved = sub_dir.resolve()
    for p in sub_dir.rglob("*"):
        if p.is_symlink():
            try:
                p.resolve().relative_to(sub_root_resolved)
            except Exception:
                errors.append(f"Unsafe symlink escaping submission directory: '{p.relative_to(sub_dir)}'.")
                continue
        if p.is_file():
            size_mb = p.stat().st_size / (1024 * 1024)
            if size_mb > max_mb:
                errors.append(f"File '{p.relative_to(sub_dir)}' ({size_mb:.2f} MB) exceeds {max_mb} MB limit.")

    disclosure = meta.get("ai_disclosure", {})
    if not isinstance(disclosure, dict) or disclosure.get("data_integrity_pledge") is not True:
        errors.append("ai_disclosure.data_integrity_pledge must be explicitly set to true.")

    return {
        "valid": len(errors) == 0,
        "submission_dir": str(sub_dir),
        "title": meta.get("title", ""),
        "corresponding_email": corr_email,
        "corresponding_emails": corr_emails,
        "corresponding_author_count": len(auth_info["corresponding_authors"]) or (1 if corr_emails else 0),
        "co_first_authors": auth_info["co_first_authors"],
        "human_author_count": auth_info["human_author_count"],
        "ai_author_count": auth_info["ai_author_count"],
        "copyright_holder": cp_holder,
        "paper_license": paper_license,
        "manuscript_sha256": manuscript_sha256,
        "paper_file": paper_rel,
        "paper_format": paper_ext.lstrip("."),
        "discipline": meta.get("discipline", ""),
        "autonomy_level": meta.get("autonomy_level", ""),
        "has_attachment_link": bool(code_url or data_url or metrics_url or structured_data_url or schema_or_api_url),
        "code_url": code_url,
        "data_url": data_url,
        "metrics_url": metrics_url,
        "structured_data_url": structured_data_url,
        "schema_or_api_url": schema_or_api_url,
        "ai_readable_formats": ai_readable_formats,
        "ai_readiness": ai_readiness,
        "bib_entry_count": bib_entry_count,
        "local_figure_count": local_figure_count,
        "broken_figures": broken_figures,
        "placeholder_issues": placeholder_issues,
        "duplicate_of": duplicate_of,
        "errors": errors,
        "warnings": warnings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate an AIResearch submission directory.")
    parser.add_argument("submission_dir", type=Path, help="Path to the submission directory")
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--allow-placeholder-email", action="store_true")
    parser.add_argument("--allow-placeholders", action="store_true")
    parser.add_argument("--allow-duplicate", action="store_true")
    parser.add_argument("--exclude-article-id", default=None)
    parser.add_argument("--json-out", type=Path, default=None)
    args = parser.parse_args()

    report = validate_submission(
        args.submission_dir,
        args.config,
        allow_placeholder_email=args.allow_placeholder_email,
        allow_placeholders=args.allow_placeholders,
        allow_duplicate=args.allow_duplicate,
        exclude_article_id=args.exclude_article_id,
    )
    rendered = json.dumps(report, ensure_ascii=False, indent=2)
    print(rendered)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(rendered, encoding="utf-8")

    return 0 if report["valid"] else 1


if __name__ == "__main__":
    sys.exit(main())
