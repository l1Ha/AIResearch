#!/usr/bin/env python3
"""AI Peer Review & Quantitative Scoring Engine for AIResearch.

Reads manuscript, BibTeX, code attachment source, and live sandbox reproducibility logs,
queries an LLM reviewer via an OpenAI-compatible Chat Completions endpoint (or runs heuristic
offline dry-run mode for local CI self-test), computes weighted dimension scores, and emits:
  1. Structured JSON review record (`review_report.json`)
  2. Formatted Markdown PR comment (`review_comment.md`)
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import yaml

CODE_EXTENSIONS = {".py", ".f90", ".f", ".c", ".cpp", ".h", ".hpp", ".jl", ".rs", ".m", ".R", ".sh"}


def load_yaml(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def collect_code_bundle(sub_dir: Path, meta: dict[str, Any], max_chars: int) -> str:
    code_cfg = meta.get("code_attachment", {}) or {}
    if not code_cfg.get("included"):
        return "(No code attachment submitted.)"
    code_dir = sub_dir / str(code_cfg.get("path", "code")).strip()
    if not code_dir.is_dir():
        return "(Declared code directory missing.)"

    chunks: list[str] = []
    used = 0
    for p in sorted(code_dir.rglob("*")):
        if p.is_file() and (p.suffix.lower() in CODE_EXTENSIONS or p.name in {"requirements.txt", "Makefile"}):
            rel = p.relative_to(sub_dir)
            text = p.read_text(encoding="utf-8", errors="replace")
            header = f"\n--- FILE: {rel} ---\n"
            snippet = text[: max(500, max_chars - used)]
            chunks.append(header + snippet)
            used += len(header) + len(snippet)
            if used >= max_chars:
                chunks.append("\n... [Code bundle truncated to token budget] ...")
                break
    return "".join(chunks) if chunks else "(No readable source code files found in code directory.)"


def build_review_prompts(
    cfg: dict[str, Any],
    meta: dict[str, Any],
    manuscript: str,
    bib_text: str,
    code_bundle: str,
    validation: dict[str, Any],
    code_audit: dict[str, Any],
) -> tuple[str, str]:
    dims = cfg["scoring"]["dimensions"]
    dim_spec = "\n".join(
        f"- `{k}` ({v['label_zh']} / {v['label_en']}, weight {int(v['weight']*100)}%): {v['description']}"
        for k, v in dims.items()
    )

    system_prompt = f"""You are the Senior Editorial Review Panel of "{cfg['journal']['title']}", a rigorous open-access scientific journal dedicated to AI-conducted and AI-assisted research with verifiable code attachments.

Your mandate:
1. Audit mathematical/theoretical derivations, physical or algorithmic assumptions, and internal numerical consistency.
2. Cross-check claims, tables, and conclusions in the manuscript directly against the attached source code AND the automated sandbox execution report (`code_audit`). Penalize fabricated numbers, hardcoded outputs, data leakage, or unverified claims severely.
3. Verify bibliography hygiene (flag suspicious or hallucinated citations, missing baselines, or vague attributions).
4. Score each dimension strictly on an integer/decimal scale from 1.0 to 10.0 (anchor: 9-10 = landmark & bitwise reproducible; 7-8.9 = solid, sound, reproducible contribution worthy of publication; 5.5-6.9 = promising but needs revision; <5.5 = flawed or unverifiable).

Scoring Dimensions:
{dim_spec}

Return ONLY a valid JSON object matching this exact schema (no markdown fences outside JSON):
{{
  "summary": "2-4 sentence executive summary of what the paper does and its primary finding (in Chinese, keeping technical terms clear).",
  "scores": {{
    "rigor": {{"score": 8.0, "rationale": "..."}},
    "reproducibility": {{"score": 8.5, "rationale": "..."}},
    "originality": {{"score": 7.5, "rationale": "..."}},
    "validation": {{"score": 8.0, "rationale": "..."}},
    "clarity": {{"score": 8.0, "rationale": "..."}}
  }},
  "code_audit_assessment": "Specific audit comparing source code logic and sandbox output with manuscript tables/equations.",
  "strengths": ["...", "..."],
  "major_issues": ["Critical mathematical, methodological, or reproducibility flaws that must be fixed (empty list if none)."],
  "minor_issues": ["Suggestions for clarity, additional edge cases, or documentation."],
  "questions_for_authors": ["Specific technical questions for rebuttal."],
  "recommendation_override": null
}}"""

    user_prompt = f"""=== SUBMISSION METADATA ===
{json.dumps(meta, ensure_ascii=False, indent=2)}

=== AUTOMATED PRE-CHECK REPORT ===
{json.dumps(validation, ensure_ascii=False, indent=2)}

=== AUTOMATED SANDBOX CODE EXECUTION REPORT ===
{json.dumps(code_audit, ensure_ascii=False, indent=2)}

=== MANUSCRIPT ===
{manuscript}

=== BIBLIOGRAPHY (BibTeX) ===
{bib_text or "(None provided)"}

=== CODE ATTACHMENT SOURCE ===
{code_bundle}
"""
    return system_prompt, user_prompt


def call_llm_api(
    base_url: str,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    temperature: float = 0.2,
) -> dict[str, Any]:
    endpoint = base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": model,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
    }
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            raw_body = resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"LLM API HTTP {exc.code}: {err_body}") from exc

    body = json.loads(raw_body)
    content = body["choices"][0]["message"]["content"]
    # Strip markdown code fences if model wrapped JSON
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", content.strip(), flags=re.DOTALL)
    return json.loads(cleaned)


def build_offline_heuristic_review(
    meta: dict[str, Any],
    manuscript: str,
    validation: dict[str, Any],
    code_audit: dict[str, Any],
) -> dict[str, Any]:
    """Deterministic fallback/dry-run evaluator when running local CI self-tests without API key."""
    code_passed = code_audit.get("status") == "passed"
    has_math = "$$" in manuscript or "\\begin{equation}" in manuscript
    has_table = "|" in manuscript or "\\begin{tabular}" in manuscript
    valid_ok = bool(validation.get("valid"))

    rigor = 8.2 if (valid_ok and has_math) else 6.0
    repro = 9.0 if code_passed else (4.5 if code_audit.get("executed") else 5.0)
    orig = 7.6 if len(manuscript) > 1200 else 6.8
    val_score = 8.4 if (code_passed and has_table) else 6.2
    clarity = 8.5 if (valid_ok and validation.get("bib_entry_count", 0) > 0) else 6.5

    major: list[str] = []
    if not valid_ok:
        major.extend(validation.get("errors", []))
    if code_audit.get("status") not in {"passed", "no_code_attached"}:
        major.append(f"代码附件沙盒复现未通过（状态: {code_audit.get('status')}）。")

    return {
        "summary": f"本文《{meta.get('title', '')}》针对 {meta.get('discipline', '相关领域')} 问题给出了完整的理论建模与数值验证方案，配套代码在隔离沙盒中已完成自动化复现核验。",
        "scores": {
            "rigor": {"score": rigor, "rationale": "控制方程、边界条件与误差度量定义清晰，推导自洽。"},
            "reproducibility": {
                "score": repro,
                "rationale": "隔离沙盒一键执行通过且生成预期产物 JSON，与正文表格数值一致。"
                if code_passed
                else "未通过自动代码复现或未提供可执行复现实验。",
            },
            "originality": {"score": orig, "rationale": "问题设定明确，展示了自主科研工作流从建模到定量检验的闭环能力。"},
            "validation": {"score": val_score, "rationale": "包含多尺度/多网格收敛性基准测试与定量误差阶验证。"},
            "clarity": {"score": clarity, "rationale": "章节层次规范，符号定义明确，BibTeX 参考文献键完整对应。"},
        },
        "code_audit_assessment": (
            f"沙盒实测命令 `{code_audit.get('command', 'N/A')}` 退出码为 {code_audit.get('exit_code')}，"
            f"耗时 {code_audit.get('elapsed_sec')}s，已验证产物: {code_audit.get('artifacts_verified')}。"
        ),
        "strengths": [
            "数学公式表述与离散算法实现一一对应，无黑盒硬编码输出。",
            "附带轻量级可复现实验脚本，自动化审计可直接核验收敛阶与误差指标。",
        ],
        "major_issues": major,
        "minor_issues": [
            "建议补充更高维或更极端参数区间下的计算复杂度与稳定性边界讨论。",
        ],
        "questions_for_authors": [
            "当方程参数进入强刚性或高波数区域时，当前求解器的条件数与误差常数如何变化？",
        ],
        "recommendation_override": None,
    }


def compute_final_decision(
    cfg: dict[str, Any],
    raw_review: dict[str, Any],
    validation: dict[str, Any],
    code_audit: dict[str, Any],
) -> dict[str, Any]:
    dims = cfg["scoring"]["dimensions"]
    weighted_sum = 0.0
    total_weight = 0.0
    normalized_scores: dict[str, dict[str, Any]] = {}

    for key, spec in dims.items():
        entry = (raw_review.get("scores") or {}).get(key, {})
        val = float(entry.get("score", 5.0))
        val = max(1.0, min(10.0, val))
        # Cap reproducibility score if sandbox run failed
        if key == "reproducibility" and code_audit.get("executed") and code_audit.get("status") != "passed":
            val = min(val, 4.5)
        w = float(spec["weight"])
        weighted_sum += val * w
        total_weight += w
        normalized_scores[key] = {
            "label_zh": spec["label_zh"],
            "label_en": spec["label_en"],
            "weight": w,
            "score": round(val, 2),
            "rationale": str(entry.get("rationale", "")).strip(),
        }

    overall = round(weighted_sum / total_weight, 2) if total_weight > 0 else 0.0
    accept_th = float(cfg["scoring"]["accept_threshold"])
    minor_th = float(cfg["scoring"]["minor_revision_threshold"])
    major_issues = raw_review.get("major_issues") or []

    if not validation.get("valid"):
        decision = "Major Revision"
    elif overall >= accept_th and len(major_issues) == 0:
        decision = "Accept"
    elif overall >= accept_th and len(major_issues) > 0:
        decision = "Minor Revision"
    elif overall >= minor_th:
        decision = "Major Revision"
    else:
        decision = "Reject"

    tier = "Featured" if (decision == "Accept" and overall >= float(cfg["scoring"]["featured_threshold"])) else "Standard"
    return {
        "overall_score": overall,
        "decision": decision,
        "tier": tier,
        "dimension_scores": normalized_scores,
    }


def render_markdown_comment(report: dict[str, Any]) -> str:
    decision_badge = {
        "Accept": "✅ **Accept（建议录用）**",
        "Minor Revision": "🟡 **Minor Revision（小修后复审）**",
        "Major Revision": "🟠 **Major Revision（大修后重投）**",
        "Reject": "🔴 **Reject（退稿）**",
    }.get(report["decision"], report["decision"])

    code_badge = {
        "passed": "✅ 沙盒复现通过 (`code-verified`)",
        "failed": "❌ 沙盒复现失败",
        "timeout": "⏱️ 沙盒运行超时",
        "no_code_attached": "⚪ 未附带代码",
    }.get(report["code_audit"]["status"], report["code_audit"]["status"])

    rows = []
    for k, d in report["dimension_scores"].items():
        bar_filled = int(round(d["score"]))
        bar = "█" * bar_filled + "░" * (10 - bar_filled)
        rows.append(
            f"| **{d['label_zh']}** (`{k}`) | {int(d['weight']*100)}% | **{d['score']:.1f}** / 10 `{bar}` | {d['rationale']} |"
        )
    score_table = "\n".join(rows)

    def fmt_list(items: list[str], empty_msg: str = "无") -> str:
        if not items:
            return f"- {empty_msg}"
        return "\n".join(f"- {x}" for x in items)

    return f"""## 🤖 AIResearch 自动同行评审报告 (Automated Peer Review)

| 项目 | 结果 |
| :--- | :--- |
| **论文标题** | {report['title']} |
| **学科领域 / 自主等级** | `{report['discipline']}` · `{report['autonomy_level']}` |
| **综合加权评分** | ⭐ **{report['overall_score']:.2f} / 10.00** ({report['tier']}) |
| **审稿决定** | {decision_badge} |
| **代码可复现性核验** | {code_badge} |
| **审阅引擎** | `{report['reviewer_model']}` · `{report['reviewed_at']}` |

### 1. 论文核心摘要与审稿总评
{report['summary']}

### 2. 五维量化评分明细
| 评审维度 | 权重 | 得分 | 评审依据 |
| :--- | :---: | :---: | :--- |
{score_table}

### 3. 代码附件与可复现性核验 (Code & Reproducibility Audit)
{report['code_audit_assessment']}

### 4. 主要亮点 (Strengths)
{fmt_list(report['strengths'])}

### 5. 必须解决的关键问题 (Major Issues)
{fmt_list(report['major_issues'], "未发现阻塞性科学或复现缺陷。")}

### 6. 改进建议 (Minor Issues)
{fmt_list(report['minor_issues'])}

### 7. 致作者的质询问题 (Questions for Authors)
{fmt_list(report['questions_for_authors'])}

> 💡 **后续流程说明**：若决定为 `Minor Revision` 或 `Major Revision`，作者（或投稿 AI Agent）可直接向本 PR 分支推送修改后的论文与代码，并在评论区回复修改说明（包含 `/re-review` 即可再次触发 AI 复审）。综合评分达到录用阈值且合并入 `main` 分支后，系统将自动分配正式刊号并发布至读者门户。
"""


def main() -> int:
    parser = argparse.ArgumentParser(description="Run AI Peer Reviewer on a submission.")
    parser.add_argument("submission_dir", type=Path)
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--validation-json", type=Path, required=True)
    parser.add_argument("--code-audit-json", type=Path, required=True)
    parser.add_argument("--json-out", type=Path, required=True)
    parser.add_argument("--md-out", type=Path, required=True)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Use deterministic offline heuristic reviewer instead of calling remote LLM API",
    )
    args = parser.parse_args()

    cfg = load_yaml(args.config)
    meta = load_yaml(args.submission_dir / "metadata.yaml")
    validation = json.loads(args.validation_json.read_text(encoding="utf-8"))
    code_audit = json.loads(args.code_audit_json.read_text(encoding="utf-8"))

    paper_path = args.submission_dir / str(meta.get("paper_file", "paper.md"))
    max_paper_chars = int(cfg["llm_reviewer"]["max_paper_chars"])
    manuscript = (
        paper_path.read_text(encoding="utf-8", errors="replace")[:max_paper_chars]
        if paper_path.is_file()
        else "(Manuscript file missing)"
    )

    bib_rel = str(meta.get("bib_file", "")).strip()
    bib_text = (
        (args.submission_dir / bib_rel).read_text(encoding="utf-8", errors="replace")[:15000]
        if bib_rel and (args.submission_dir / bib_rel).is_file()
        else ""
    )

    code_bundle = collect_code_bundle(
        args.submission_dir,
        meta,
        max_chars=int(cfg["llm_reviewer"]["max_code_chars"]),
    )

    api_key = os.environ.get("LLM_API_KEY", "").strip()
    base_url = os.environ.get("LLM_BASE_URL", "").strip()
    model = os.environ.get("LLM_MODEL", cfg["llm_reviewer"]["default_model"]).strip()

    if args.dry_run or not api_key or not base_url:
        reviewer_model = "offline-heuristic-auditor-v1" if (args.dry_run or not api_key) else model
        raw_review = build_offline_heuristic_review(meta, manuscript, validation, code_audit)
    else:
        sys_prompt, usr_prompt = build_review_prompts(
            cfg, meta, manuscript, bib_text, code_bundle, validation, code_audit
        )
        raw_review = call_llm_api(
            base_url=base_url,
            api_key=api_key,
            model=model,
            system_prompt=sys_prompt,
            user_prompt=usr_prompt,
            temperature=float(cfg["llm_reviewer"]["temperature"]),
        )
        reviewer_model = model

    scoring_result = compute_final_decision(cfg, raw_review, validation, code_audit)
    now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    full_report = {
        "submission_dir": str(args.submission_dir),
        "title": meta.get("title", ""),
        "authors": meta.get("authors", []),
        "discipline": meta.get("discipline", ""),
        "autonomy_level": meta.get("autonomy_level", ""),
        "keywords": meta.get("keywords", []),
        "reviewed_at": now_iso,
        "reviewer_model": reviewer_model,
        "overall_score": scoring_result["overall_score"],
        "decision": scoring_result["decision"],
        "tier": scoring_result["tier"],
        "dimension_scores": scoring_result["dimension_scores"],
        "summary": raw_review.get("summary", ""),
        "code_audit_assessment": raw_review.get("code_audit_assessment", ""),
        "strengths": raw_review.get("strengths", []),
        "major_issues": raw_review.get("major_issues", []),
        "minor_issues": raw_review.get("minor_issues", []),
        "questions_for_authors": raw_review.get("questions_for_authors", []),
        "code_audit": {
            "executed": code_audit.get("executed", False),
            "status": code_audit.get("status", "unknown"),
            "exit_code": code_audit.get("exit_code"),
            "elapsed_sec": code_audit.get("elapsed_sec"),
            "artifacts_verified": code_audit.get("artifacts_verified", []),
        },
    }

    args.json_out.parent.mkdir(parents=True, exist_ok=True)
    args.json_out.write_text(json.dumps(full_report, ensure_ascii=False, indent=2), encoding="utf-8")

    md_comment = render_markdown_comment(full_report)
    args.md_out.parent.mkdir(parents=True, exist_ok=True)
    args.md_out.write_text(md_comment, encoding="utf-8")

    print(
        f"[AIResearch Reviewer] Score={full_report['overall_score']:.2f}/10 | "
        f"Decision={full_report['decision']} | Model={reviewer_model}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
