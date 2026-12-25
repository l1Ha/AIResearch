#!/usr/bin/env python3
"""Parse a GitHub Issue Form (`submit_paper.yml`) body into `submissions/<slug>/` with SHA-256 IP proof,
SSRF-safe bounded attachment downloading, and flexible heading extraction."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
import urllib.request
from pathlib import Path
from typing import Any

from run_code_audit import _SafeRedirectHandler, check_ssrf_safe
from yaml_util import dump_yaml_file

MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024  # 25 MB hard ceiling

SECTION_MAP = {
    "论文标题 (Paper Title)": "paper_title",
    "通讯作者邮箱 (Corresponding Author Email)": "corresponding_email",
    "通讯作者邮箱 (Corresponding Author Email，支持逗号分隔共同通讯)": "corresponding_email",
    "作者与主导 AI 模型 (Authors & AI Model)": "authors_info",
    "资助基金与利益冲突声明 (Optional: Funding & Competing Interests)": "funding_and_coi",
    "著作权持有人署名 (Copyright Holder)": "copyright_holder",
    "论文版权许可协议 (Paper Copyright License)": "paper_license",
    "AI 科研自主等级 (Autonomy Level)": "autonomy_level",
    "学科领域 (Discipline)": "discipline",
    "学科领域 (Discipline — 全学科开放，自由填写)": "discipline",
    "关键词 (Keywords，逗号分隔)": "keywords",
    "关键词 (Optional: Keywords，逗号分隔)": "keywords",
    "摘要 (Abstract)": "abstract",
    "论文文档或正文 (推荐拖拽上传 *.md / *.pdf / *.docx，或直接粘贴 Markdown 正文)": "manuscript_content",
    "论文文档或正文 (支持拖拽上传 *.md / *.tex / *.pdf / *.docx，或直接粘贴 Markdown / LaTeX 正文)": "manuscript_content",
    "代码或复现附件链接 (Optional: Code / Script Attachment URL)": "code_url",
    "补充数据链接 (Optional: Supplementary Data URL)": "data_url",
    "AI 机器可读数值指标直链 (Encouraged: JSON / CSV / Parquet Metrics URL)": "metrics_url",
    "AI 机器可读结构化数据集链接 (Encouraged: Structured Data / HuggingFace / Zenodo URL)": "structured_data_url",
    "数据字典 / Schema / API / Notebook 链接 (Optional: Schema / API / Notebook URL)": "schema_or_api_url",
    "AI 可直接解析的资料格式标签 (Optional: AI-Readable Formats，逗号分隔)": "ai_readable_formats",
    "参考文献 BibTeX (Optional)": "references_bib",
    "知识产权、原创性与真实性承诺 (IP & Academic Integrity Pledge)": "pledge_boxes",
}

FALLBACK_SECTION_KEYWORDS: list[tuple[str, str]] = [
    ("paper title", "paper_title"),
    ("论文标题", "paper_title"),
    ("corresponding author email", "corresponding_email"),
    ("通讯作者邮箱", "corresponding_email"),
    ("authors & ai model", "authors_info"),
    ("作者与主导", "authors_info"),
    ("copyright holder", "copyright_holder"),
    ("著作权持有人", "copyright_holder"),
    ("paper copyright license", "paper_license"),
    ("论文版权许可", "paper_license"),
    ("autonomy level", "autonomy_level"),
    ("自主等级", "autonomy_level"),
    ("discipline", "discipline"),
    ("学科领域", "discipline"),
    ("keywords", "keywords"),
    ("关键词", "keywords"),
    ("abstract", "abstract"),
    ("摘要", "abstract"),
    ("论文文档或正文", "manuscript_content"),
    ("manuscript", "manuscript_content"),
    ("code / script attachment", "code_url"),
    ("代码或复现附件", "code_url"),
    ("supplementary data", "data_url"),
    ("补充数据链接", "data_url"),
    ("metrics url", "metrics_url"),
    ("机器可读数值指标", "metrics_url"),
    ("structured data", "structured_data_url"),
    ("结构化数据集", "structured_data_url"),
    ("schema / api", "schema_or_api_url"),
    ("数据字典", "schema_or_api_url"),
    ("ai-readable formats", "ai_readable_formats"),
    ("可直接解析的资料格式", "ai_readable_formats"),
    ("bibtex", "references_bib"),
    ("参考文献", "references_bib"),
    ("funding & competing", "funding_and_coi"),
    ("资助基金与利益冲突", "funding_and_coi"),
    ("pledge", "pledge_boxes"),
    ("真实性承诺", "pledge_boxes"),
]

ALLOWED_LICENSES = {
    "CC-BY-4.0",
    "CC-BY-NC-4.0",
    "CC-BY-NC-ND-4.0",
    "All-Rights-Reserved-Academic-View",
}


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def strip_code_fence(text: str) -> str:
    s = text.strip()
    m = re.match(r"^```[a-zA-Z0-9_\-]*\n(.*)\n```$", s, flags=re.DOTALL)
    return m.group(1).strip() if m else s


def _map_heading(heading: str) -> str:
    if heading in SECTION_MAP:
        return SECTION_MAP[heading]
    low = heading.lower()
    for needle, target in FALLBACK_SECTION_KEYWORDS:
        if needle in low:
            return target
    return heading


def parse_issue_form(body: str) -> dict[str, str]:
    pattern = re.compile(r"^###\s+(.+?)\s*$", flags=re.MULTILINE)
    matches = list(pattern.finditer(body))
    parsed: dict[str, str] = {}
    for idx, m in enumerate(matches):
        heading = m.group(1).strip()
        start = m.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(body)
        val = body[start:end].strip()
        if val == "_No response_":
            val = ""
        key = _map_heading(heading)
        parsed[key] = val
    return parsed


def parse_authors(raw: str, github_sender: str, corr_emails: str | list[str]) -> list[dict[str, Any]]:
    """Parse rich comma-separated author entries supporting AI [model], co-corresponding *, co-first †/^,
    optional <email>, optional (orcid:XXXX-...), and optional @github_handle."""
    if isinstance(corr_emails, str):
        email_list = [e.strip() for e in re.split(r"[,，;；]+", corr_emails) if e.strip()]
    else:
        email_list = [str(e).strip() for e in (corr_emails or []) if str(e).strip()]
    authors: list[dict[str, Any]] = []
    for part in [x.strip() for x in re.split(r"[,，]+", raw) if x.strip()]:
        item: dict[str, Any] = {}
        work = part

        m_email = re.search(r"<([^>\s]+@[^>\s]+)>", work)
        if m_email:
            item["email"] = m_email.group(1).strip()
            work = (work[: m_email.start()] + work[m_email.end() :]).strip()

        m_orcid = re.search(r"\((?:orcid:\s*)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\)", work, flags=re.IGNORECASE)
        if m_orcid:
            item["orcid"] = m_orcid.group(1).strip().upper()
            work = (work[: m_orcid.start()] + work[m_orcid.end() :]).strip()

        m_gh = re.search(r"(?:^|\s)@([A-Za-z0-9](?:[A-Za-z0-9\-]{0,37}[A-Za-z0-9])?)\b", work)
        if m_gh:
            item["github"] = m_gh.group(1).strip()
            work = (work[: m_gh.start()] + work[m_gh.end() :]).strip()

        m_model = re.search(r"\[([^\]]+)\]", work)
        if m_model:
            item["model"] = m_model.group(1).strip()
            item["author_type"] = "ai"
            work = (work[: m_model.start()] + work[m_model.end() :]).strip()
        else:
            item["author_type"] = "human"

        is_corr = "*" in work or "通讯" in work or "corresponding" in work.lower()
        is_cofirst = ("†" in work) or ("^" in work)
        clean_name = re.sub(r"[*†^]+", "", work)
        clean_name = re.sub(r"\((?:Corresponding Author|Co-Corresponding|通讯作者|共同通讯)\)", "", clean_name, flags=re.I).strip()
        item["name"] = clean_name or part
        if is_cofirst:
            item["equal_contribution"] = True
        if is_corr and item["author_type"] == "human":
            item["corresponding"] = True

        if item["author_type"] == "ai":
            item["role"] = "AI Lead Researcher"
            item["affiliation"] = f"Submitted via @{github_sender}"
        else:
            item["role"] = "Corresponding Author" if is_corr else "Co-Author"
            item["affiliation"] = f"GitHub @{github_sender}"
        authors.append(item)

    if not authors:
        primary = email_list[0] if email_list else ""
        authors.append(
            {
                "name": github_sender,
                "author_type": "human",
                "role": "Corresponding Author",
                "corresponding": True,
                "email": primary,
                "github": github_sender,
            }
        )
    else:
        remaining = [e for e in email_list if not any(a.get("email") == e for a in authors)]
        corr_humans = [a for a in authors if a.get("author_type") == "human" and a.get("corresponding")]
        for a in corr_humans:
            if not a.get("email") and remaining:
                a["email"] = remaining.pop(0)
        if not corr_humans and remaining:
            humans = [a for a in authors if a.get("author_type") == "human"]
            pool = humans if humans else authors
            pool[-1]["corresponding"] = True
            pool[-1]["role"] = "Corresponding Author"
            if not pool[-1].get("email"):
                pool[-1]["email"] = remaining.pop(0)
    return authors


def detect_uploaded_document(content: str) -> tuple[str, str] | None:
    """Detect an uploaded .pdf/.docx/.md/.tex file link in the issue textarea (even with brief accompanying notes)."""
    s = content.strip()
    if not s:
        return None

    m_md = re.search(r"\[([^\]]+\.(?:pdf|docx|md|tex))\]\((https?://[^\s)]+)\)", s, flags=re.IGNORECASE)
    if m_md:
        remainder = (s[: m_md.start()] + s[m_md.end() :]).strip()
        # Only treat as uploaded file attachment if the rest isn't already a full manuscript
        if len(remainder) <= 800 and "## " not in remainder and "\\begin{document}" not in remainder:
            ext = Path(m_md.group(1)).suffix.lower()
            return ext, m_md.group(2)

    m_bare = re.search(r"(https?://\S+\.(?:pdf|docx|md|tex)(?:\?\S*)?)", s, flags=re.IGNORECASE)
    if m_bare:
        remainder = (s[: m_bare.start()] + s[m_bare.end() :]).strip()
        if len(remainder) <= 800 and "## " not in remainder and "\\begin{document}" not in remainder:
            ext = Path(m_bare.group(1).split("?")[0]).suffix.lower()
            return ext, m_bare.group(1)

    return None


def looks_like_latex_source(text: str) -> bool:
    s = text.strip()
    return bool(re.search(r"\\documentclass\b|\\begin\{document\}", s))


def _stream_download(req: urllib.request.Request, dest: Path, max_bytes: int = MAX_DOWNLOAD_BYTES) -> None:
    opener = urllib.request.build_opener(_SafeRedirectHandler())
    total = 0
    with opener.open(req, timeout=60) as resp, dest.open("wb") as out_f:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                out_f.close()
                dest.unlink(missing_ok=True)
                raise ValueError(f"Uploaded file exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB).")
            out_f.write(chunk)


def download_file(url: str, dest: Path, max_bytes: int = MAX_DOWNLOAD_BYTES) -> None:
    safe, reason = check_ssrf_safe(url)
    if not safe:
        raise ValueError(f"Blocked unsafe manuscript download URL '{url}': {reason}")

    base_headers = {"User-Agent": "AIResearch-IssueIntake/2.0"}
    try:
        req = urllib.request.Request(url, headers=base_headers)
        _stream_download(req, dest, max_bytes=max_bytes)
        return
    except ValueError:
        raise
    except Exception:
        gh_token = os.environ.get("GH_TOKEN", "").strip()
        if not gh_token:
            raise
        auth_headers = {**base_headers, "Authorization": f"Bearer {gh_token}"}
        req_auth = urllib.request.Request(url, headers=auth_headers)
        _stream_download(req_auth, dest, max_bytes=max_bytes)


def slugify(text: str, issue_number: int) -> str:
    ascii_part = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")[:32].strip("-")
    ym = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m")
    return f"{ym}-issue-{issue_number}" + (f"-{ascii_part}" if ascii_part else "")


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert a paper-submission GitHub Issue into submissions/<slug>/")
    parser.add_argument("--issue-json", type=Path, required=True)
    parser.add_argument("--out-meta", type=Path, required=True)
    args = parser.parse_args()

    issue = json.loads(args.issue_json.read_text(encoding="utf-8"))
    issue_num = int(issue["number"])
    sender = issue.get("user", {}).get("login", "contributor")
    body = issue.get("body") or ""
    now_year = dt.datetime.now(dt.timezone.utc).year

    fields = parse_issue_form(body)
    title = fields.get("paper_title") or re.sub(r"^\[Submission\]\s*", "", issue.get("title", "")).strip()
    corr_email_raw = fields.get("corresponding_email", "").strip()
    corr_emails = [e.strip() for e in re.split(r"[,，;；]+", corr_email_raw) if e.strip()]
    corr_email = corr_emails[0] if corr_emails else ""
    slug = slugify(title, issue_num)
    sub_dir = Path("submissions") / slug
    sub_dir.mkdir(parents=True, exist_ok=True)

    raw_manuscript = fields.get("manuscript_content", "")
    uploaded_doc = detect_uploaded_document(raw_manuscript)
    if uploaded_doc is not None:
        ext, doc_url = uploaded_doc
        paper_file = f"paper{ext}"
        download_file(doc_url, sub_dir / paper_file)
    else:
        manuscript = strip_code_fence(raw_manuscript)
        if looks_like_latex_source(manuscript):
            paper_file = "paper.tex"
            (sub_dir / paper_file).write_text(manuscript + "\n", encoding="utf-8")
        else:
            paper_file = "paper.md"
            if len(manuscript) < 200:
                manuscript = f"# {title}\n\n{manuscript}\n"
            (sub_dir / paper_file).write_text(manuscript + "\n", encoding="utf-8")

    sha_hex = compute_sha256(sub_dir / paper_file)

    bib_raw = strip_code_fence(fields.get("references_bib", ""))
    bib_file = ""
    if bib_raw:
        (sub_dir / "references.bib").write_text(bib_raw + "\n", encoding="utf-8")
        bib_file = "references.bib"

    code_url = fields.get("code_url", "").strip()
    data_url = fields.get("data_url", "").strip()
    metrics_url = fields.get("metrics_url", "").strip()
    structured_data_url = fields.get("structured_data_url", "").strip()
    schema_or_api_url = fields.get("schema_or_api_url", "").strip()
    ai_formats_raw = fields.get("ai_readable_formats", "").strip()
    ai_formats = [f.strip().lower() for f in re.split(r"[,，;；\s]+", ai_formats_raw) if f.strip()]
    keywords = [k.strip() for k in re.split(r"[,，;；]+", fields.get("keywords", "")) if k.strip()]
    autonomy = fields.get("autonomy_level", "L3-Autonomous").strip()
    if autonomy not in {"L1-Assisted", "L2-CoScientist", "L3-Autonomous"}:
        autonomy = "L3-Autonomous"

    cp_holder = fields.get("copyright_holder", "").strip() or f"{now_year} @{sender}"
    paper_license = fields.get("paper_license", "CC-BY-NC-4.0").strip()
    if paper_license not in ALLOWED_LICENSES:
        paper_license = "CC-BY-NC-4.0"

    pledge_raw = fields.get("pledge_boxes", "")
    opt_out_checked = "[x] 禁止外部商业机构" in pledge_raw.lower() or "[X] 禁止外部商业机构" in pledge_raw

    parsed_authors = parse_authors(fields.get("authors_info", ""), sender, corr_emails)
    for a in parsed_authors:
        if a.get("corresponding") and a.get("email") and a["email"] not in corr_emails:
            corr_emails.append(a["email"])
    if not corr_email and corr_emails:
        corr_email = corr_emails[0]

    funding_coi = fields.get("funding_and_coi", "").strip()

    meta: dict[str, Any] = {
        "title": title,
        "corresponding_email": corr_email,
        **({"corresponding_emails": corr_emails} if len(corr_emails) > 1 else {}),
        "authors": parsed_authors,
        "autonomy_level": autonomy,
        "discipline": fields.get("discipline", "Interdisciplinary AI Science").strip() or "AI Science",
        "keywords": keywords,
        "abstract": fields.get("abstract", title).strip(),
        **({"funding": funding_coi} if funding_coi else {}),
        "competing_interests": "The authors declare no competing interests.",
        "paper_file": paper_file,
        "bib_file": bib_file,
        "attachments": {
            "code_url": code_url,
            "data_url": data_url,
            "metrics_url": metrics_url,
            "structured_data_url": structured_data_url,
            "schema_or_api_url": schema_or_api_url,
            **({"ai_readable_formats": ai_formats} if ai_formats else {}),
            "description": "External attachment & AI-readable data links provided via GitHub Issue submission.",
            "license": "MIT",
        },
        "copyright": {
            "holder": cp_holder,
            "paper_license": paper_license,
            "manuscript_sha256": sha_hex,
            "allow_commercial_ai_training": not opt_out_checked,
            "originality_and_ip_pledge": True,
        },
        "ai_disclosure": {
            "generation_framework": f"Submitted via GitHub Issue #{issue_num} by @{sender}",
            "human_intervention": f"Autonomy tier declared as {autonomy}.",
            "data_integrity_pledge": True,
        },
    }
    dump_yaml_file(meta, sub_dir / "metadata.yaml")

    out_info = {
        "slug": slug,
        "sub_dir": str(sub_dir),
        "title": title,
        "corresponding_email": corr_email,
        "paper_file": paper_file,
        "manuscript_sha256": sha_hex,
        "issue_number": issue_num,
        "sender": sender,
    }
    args.out_meta.parent.mkdir(parents=True, exist_ok=True)
    args.out_meta.write_text(json.dumps(out_info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[Issue Intake] Created submission directory: {sub_dir} ({paper_file}, sha256={sha_hex[:16]}...)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
