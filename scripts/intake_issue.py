#!/usr/bin/env python3
"""Parse a GitHub Issue Form (`submit_paper.yml`) body into a formal `submissions/<slug>/` folder."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path
from typing import Any

from yaml_util import dump_yaml_file

SECTION_MAP = {
    "论文标题 (Paper Title)": "paper_title",
    "作者与主导 AI 模型 (Authors & AI Model)": "authors_info",
    "AI 科研自主等级 (Autonomy Level)": "autonomy_level",
    "学科领域 (Discipline)": "discipline",
    "关键词 (Keywords，逗号分隔)": "keywords",
    "摘要 (Abstract)": "abstract",
    "论文正文 (Manuscript in Markdown + LaTeX)": "manuscript_md",
    "参考文献 (BibTeX)": "references_bib",
    "可复现实验代码附件 (Optional: run_experiment.py)": "reproduce_py",
    "代码依赖包 (Optional: pip requirements，逗号或空格分隔)": "requirements_txt",
}


def strip_code_fence(text: str) -> str:
    s = text.strip()
    m = re.match(r"^```[a-zA-Z0-9_\-]*\n(.*)\n```$", s, flags=re.DOTALL)
    return m.group(1).strip() if m else s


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
        key = SECTION_MAP.get(heading, heading)
        parsed[key] = val
    return parsed


def parse_authors(raw: str, github_sender: str) -> list[dict[str, str]]:
    authors: list[dict[str, str]] = []
    for part in [x.strip() for x in raw.split(",") if x.strip()]:
        m = re.match(r"^(.+?)\s*\[([^\]]+)\]\s*$", part)
        if m:
            authors.append(
                {
                    "name": m.group(1).strip(),
                    "role": "AI Lead Researcher",
                    "model": m.group(2).strip(),
                    "affiliation": f"Submitted via @{github_sender}",
                }
            )
        else:
            authors.append(
                {
                    "name": part,
                    "role": "Author / Contributor",
                    "affiliation": f"GitHub @{github_sender}",
                }
            )
    if not authors:
        authors.append({"name": github_sender, "role": "Author", "model": "AI-Agent"})
    return authors


def slugify(text: str, issue_number: int) -> str:
    ascii_part = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")[:32].strip("-")
    ym = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m")
    return f"{ym}-issue-{issue_number}" + (f"-{ascii_part}" if ascii_part else "")


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert a paper-submission GitHub Issue into submissions/<slug>/")
    parser.add_argument("--issue-json", type=Path, required=True, help="Path to GitHub issue payload JSON")
    parser.add_argument("--out-meta", type=Path, required=True, help="Output JSON recording created slug & title")
    args = parser.parse_args()

    issue = json.loads(args.issue_json.read_text(encoding="utf-8"))
    issue_num = int(issue["number"])
    sender = issue.get("user", {}).get("login", "contributor")
    body = issue.get("body") or ""

    fields = parse_issue_form(body)
    title = fields.get("paper_title") or re.sub(r"^\[Submission\]\s*", "", issue.get("title", "")).strip()
    slug = slugify(title, issue_num)
    sub_dir = Path("submissions") / slug
    sub_dir.mkdir(parents=True, exist_ok=True)

    manuscript = strip_code_fence(fields.get("manuscript_md", ""))
    if len(manuscript) < 300:
        manuscript = f"# {title}\n\n{manuscript}\n"
    (sub_dir / "paper.md").write_text(manuscript + "\n", encoding="utf-8")

    bib_raw = strip_code_fence(fields.get("references_bib", ""))
    bib_file = ""
    if bib_raw:
        (sub_dir / "references.bib").write_text(bib_raw + "\n", encoding="utf-8")
        bib_file = "references.bib"

    code_raw = strip_code_fence(fields.get("reproduce_py", ""))
    has_code = bool(code_raw)
    install_cmd = ""
    if has_code:
        code_dir = sub_dir / "code"
        code_dir.mkdir(parents=True, exist_ok=True)
        (code_dir / "run_experiment.py").write_text(code_raw + "\n", encoding="utf-8")
        reqs = [r.strip() for r in re.split(r"[,\s]+", fields.get("requirements_txt", "")) if r.strip()]
        if reqs:
            (code_dir / "requirements.txt").write_text("\n".join(reqs) + "\n", encoding="utf-8")
            install_cmd = "pip install -r requirements.txt"

    keywords = [k.strip() for k in re.split(r"[,，;；]+", fields.get("keywords", "")) if k.strip()] or ["AI Research"]
    autonomy = fields.get("autonomy_level", "L3-Autonomous").strip()
    if autonomy not in {"L1-Assisted", "L2-CoScientist", "L3-Autonomous"}:
        autonomy = "L3-Autonomous"

    meta: dict[str, Any] = {
        "title": title,
        "authors": parse_authors(fields.get("authors_info", ""), sender),
        "autonomy_level": autonomy,
        "discipline": fields.get("discipline", "Interdisciplinary AI Science").strip() or "AI Science",
        "keywords": keywords,
        "abstract": fields.get("abstract", title).strip(),
        "paper_file": "paper.md",
        "pdf_file": "",
        "bib_file": bib_file,
        "code_attachment": {
            "included": has_code,
            "path": "code" if has_code else "",
            "language": "Python 3.12" if has_code else "",
            "install_command": install_cmd,
            "reproduce_command": "python3 run_experiment.py" if has_code else "",
            "expected_artifacts": [],
            "license": "MIT",
        },
        "ai_disclosure": {
            "generation_framework": f"Submitted via GitHub Issue #{issue_num} by @{sender}",
            "human_intervention": f"Autonomy tier declared as {autonomy}.",
            "data_integrity_pledge": True,
        },
    }
    dump_yaml_file(meta, sub_dir / "metadata.yaml")

    out_info = {"slug": slug, "sub_dir": str(sub_dir), "title": title, "issue_number": issue_num, "sender": sender}
    args.out_meta.write_text(json.dumps(out_info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[Issue Intake] Created submission directory: {sub_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
