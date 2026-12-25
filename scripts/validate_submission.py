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
    "corresponding_email",
    "authors",
    "autonomy_level",
    "discipline",
    "keywords",
    "abstract",
    "paper_file",
    "copyright",
    "ai_disclosure",
]

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")
ORCID_RE = re.compile(r"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$")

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

    # 1. Validate corresponding author email
    corr_email = str(meta.get("corresponding_email", "")).strip()
    if corr_email:
        if not EMAIL_RE.match(corr_email):
            errors.append(f"Invalid corresponding_email format: '{corr_email}'. Must be a valid email address.")
        elif not allow_placeholder_email and (
            corr_email.lower() in PLACEHOLDER_EMAILS or corr_email.lower().endswith(("@example.com", "@example.org"))
        ):
            errors.append(
                f"Please replace template placeholder email '{corr_email}' with the author's real contact email."
            )

    if meta.get("autonomy_level") and allowed_levels and meta["autonomy_level"] not in allowed_levels:
        errors.append(f"Invalid autonomy_level '{meta['autonomy_level']}'. Allowed: {sorted(allowed_levels)}")

    authors = meta.get("authors", [])
    if not isinstance(authors, list) or len(authors) == 0:
        errors.append("'authors' must be a non-empty list.")
    else:
        has_ai_info = any(isinstance(a, dict) and (a.get("model") or "AI" in str(a.get("role", ""))) for a in authors)
        if not has_ai_info:
            warnings.append("No author entry specifies an AI 'model' or AI role; recommend recording exact model version.")
        for idx, author in enumerate(authors, start=1):
            if not isinstance(author, dict):
                errors.append(f"Author #{idx} must be a YAML mapping with at least 'name'.")
                continue
            if not str(author.get("name", "")).strip():
                errors.append(f"Author #{idx} is missing a non-empty 'name'.")
            if author.get("email"):
                a_email = str(author["email"]).strip()
                if not EMAIL_RE.match(a_email):
                    errors.append(f"Author #{idx} has invalid email format: '{a_email}'.")
            if author.get("orcid"):
                a_orcid = str(author["orcid"]).strip()
                if not ORCID_RE.match(a_orcid):
                    errors.append(
                        f"Author #{idx} has invalid ORCID format '{a_orcid}' (expected XXXX-XXXX-XXXX-XXX[0-9X])."
                    )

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

    # 5. Validate optional BibTeX integrity & local Markdown figure references (with path confinement)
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

    # 6. Validate external attachment URLs
    attachments = meta.get("attachments") or {}
    code_url = ""
    data_url = ""
    if isinstance(attachments, dict):
        code_url = str(attachments.get("code_url", "") or "").strip()
        data_url = str(attachments.get("data_url", "") or "").strip()
        if code_url and not is_valid_http_url(code_url):
            errors.append(f"Invalid attachments.code_url '{code_url}'. Must be a valid http(s) link.")
        if data_url and not is_valid_http_url(data_url):
            errors.append(f"Invalid attachments.data_url '{data_url}'. Must be a valid http(s) link.")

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
        "copyright_holder": cp_holder,
        "paper_license": paper_license,
        "manuscript_sha256": manuscript_sha256,
        "paper_file": paper_rel,
        "paper_format": paper_ext.lstrip("."),
        "discipline": meta.get("discipline", ""),
        "autonomy_level": meta.get("autonomy_level", ""),
        "has_attachment_link": bool(code_url or data_url),
        "code_url": code_url,
        "data_url": data_url,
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
