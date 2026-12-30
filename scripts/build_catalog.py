#!/usr/bin/env python3
"""Build static reader catalog (`docs/data/papers.json` & `papers.js`), standalone Google Scholar
SEO landing pages (`docs/papers/<AIR-YYYY-NNNN>/index.html`), Atom 1.0 feed (`docs/feed.xml`),
`docs/sitemap.xml`, and dynamic `docs/llms.txt`."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import json
import math
import os
import re
import shutil
import sys
from collections import Counter
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape as xml_escape

from article_metrics import load_article_metrics, load_usage_metrics_config
from email_subscriptions import load_subscription_config
from extract_manuscript import extract_manuscript_text
from reader_ratings import aggregate_ratings, load_article_ratings_ledger, load_rating_config
from validate_submission import compute_ai_readiness, normalize_authors_and_contacts
from yaml_util import load_yaml_file as load_yaml


def compute_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def derive_portal_url(cfg: dict[str, Any], repo_slug: str) -> str:
    explicit = str((cfg.get("journal") or {}).get("portal_url", "")).strip()
    if explicit:
        return explicit.rstrip("/") + "/"
    if "/" in repo_slug:
        owner, repo = repo_slug.split("/", 1)
        return f"https://{owner.lower()}.github.io/{repo}/"
    return "https://l1ha.github.io/AIResearch/"


def apply_dynamic_ranking(
    entries: list[dict[str, Any]],
    ranking_cfg: dict[str, Any] | None = None,
    prior_mean: float = 7.5,
) -> dict[str, Any]:
    """Dynamically rank active papers using progressive confidence-weighted AI + reader scoring.

    Effective reader weight ramps smoothly with verified reader effective_weight W_eff:
        w_reader(i) = w_max * W_eff(i) / (W_eff(i) + K)   (converging to AI:Reader = 60:40)
    Internal ranking score (strictly in-memory, NEVER exposed in JSON or UI):
        S_rank(i) = (1 - w_max) * S_AI(i) + w_max * (alpha_i * R_i + (1 - alpha_i) * mu_R)
    where alpha_i = W_eff(i) / (W_eff(i) + K) and mu_R is the cohort reader baseline.

    Dynamic percentile tiers with absolute AI quality floors & small-sample display calibration:
      - Top 1%  (rank <= max(1, ceil(N * 0.01)) AND AI >= min_ai_score_for_top) -> "Top"
        (when N < min_papers_for_top_percentile, display calibrates to "#1 Ranked" rather than "Top 1%")
      - Top 15% (rank <= max(top_cutoff, ceil(N * 0.15)) AND AI >= min_ai_score_for_featured) -> "Featured"
      - Remaining active papers -> "Standard"
      - Retracted papers -> excluded from ranking ("Retracted")
    """
    rcfg = ranking_cfg or {}
    w_max = float(rcfg.get("max_reader_weight", 0.40))
    w_max = max(0.0, min(0.95, w_max))
    w_ai_floor = 1.0 - w_max
    half_life_k = max(0.1, float(rcfg.get("reader_weight_half_life", 5.0)))

    top_pct = float(rcfg.get("top_percentile", 0.01))
    featured_pct = float(rcfg.get("featured_percentile", 0.15))
    min_ai_top = float(rcfg.get("min_ai_score_for_top", 8.8))
    min_ai_featured = float(rcfg.get("min_ai_score_for_featured", 8.2))
    min_papers_top_pct = int(rcfg.get("min_papers_for_top_percentile", 20))

    active: list[dict[str, Any]] = []
    retracted: list[dict[str, Any]] = []
    for e in entries:
        if e.get("status") == "retracted":
            e["rank"] = None
            e["rank_total"] = 0
            e["rank_percentile"] = None
            e["tier"] = "Retracted"
            e["tier_badge_mode"] = "retracted"
            retracted.append(e)
        else:
            active.append(e)

    n_active = len(active)
    small_sample_calibrated = n_active < min_papers_top_pct
    if n_active == 0:
        return {
            "ai_weight_asymptotic": round(w_ai_floor, 4),
            "max_reader_weight": round(w_max, 4),
            "reader_weight_half_life": half_life_k,
            "top_percentile": top_pct,
            "featured_percentile": featured_pct,
            "min_ai_score_for_top": min_ai_top,
            "min_ai_score_for_featured": min_ai_featured,
            "min_papers_for_top_percentile": min_papers_top_pct,
            "small_sample_calibrated": True,
            "active_count": 0,
            "top_count": 0,
            "featured_count": 0,
            "hide_composite_score": True,
        }

    # Compute cohort reader baseline strictly in-memory for confidence shrinkage
    rated_reader_scores: list[float] = []
    for e in active:
        rr = e.get("reader_ratings") or {}
        if int(rr.get("count") or 0) > 0 and rr.get("protected_score") is not None:
            rated_reader_scores.append(float(rr["protected_score"]))

    if len(rated_reader_scores) >= 2:
        cohort_reader_mean = sum(rated_reader_scores) / len(rated_reader_scores)
    elif len(rated_reader_scores) == 1:
        cohort_reader_mean = (rated_reader_scores[0] + float(prior_mean)) / 2.0
    else:
        cohort_reader_mean = float(prior_mean)

    def _effective_reader_weight_sum(rr: dict[str, Any]) -> float:
        r_count = int(rr.get("count") or 0)
        if r_count <= 0 or rr.get("protected_score") is None:
            return 0.0
        w_eff = rr.get("effective_weight")
        if w_eff is not None and float(w_eff) > 0:
            return float(w_eff)
        # Fallback when effective_weight is omitted in synthetic records: assume 0.75 per verified vote
        return float(r_count) * 0.75

    def _rank_key(e: dict[str, Any]) -> tuple[float, float, int, str]:
        ai_score = float(e.get("overall_score") or 0.0)
        rr = e.get("reader_ratings") or {}
        r_count = int(rr.get("count") or 0)
        w_eff = _effective_reader_weight_sum(rr)
        alpha = (w_eff / (w_eff + half_life_k)) if w_eff > 0 else 0.0
        raw_reader = float(rr["protected_score"]) if (r_count > 0 and rr.get("protected_score") is not None) else cohort_reader_mean
        shrunk_reader = alpha * raw_reader + (1.0 - alpha) * cohort_reader_mean
        composite = round(w_ai_floor * ai_score + w_max * shrunk_reader, 6)
        return (
            composite,
            round(ai_score, 6),
            r_count,
            str(e.get("published_at") or e.get("published_date") or ""),
        )

    # Deterministic tie-breaking: smaller article_id first on exact ties
    active.sort(key=lambda e: str(e.get("article_id") or ""))
    active.sort(key=_rank_key, reverse=True)

    top_cutoff = max(1, math.ceil(n_active * top_pct))
    featured_cutoff = max(top_cutoff, math.ceil(n_active * featured_pct))

    top_count = 0
    featured_count = 0
    for idx, e in enumerate(active, start=1):
        ai_score = float(e.get("overall_score") or 0.0)
        e["rank"] = idx
        e["rank_total"] = n_active
        e["rank_percentile"] = round((idx / n_active) * 100.0, 2)
        e["tier_badge_mode"] = "small_sample" if small_sample_calibrated else "percentile"

        if idx <= top_cutoff and ai_score >= min_ai_top:
            e["tier"] = "Top"
            top_count += 1
        elif idx <= featured_cutoff and ai_score >= min_ai_featured:
            e["tier"] = "Featured"
            featured_count += 1
        else:
            e["tier"] = "Standard"

    retracted.sort(key=lambda e: str(e.get("published_at") or ""), reverse=True)
    entries[:] = active + retracted

    return {
        "ai_weight_asymptotic": round(w_ai_floor, 4),
        "max_reader_weight": round(w_max, 4),
        "reader_weight_half_life": half_life_k,
        "top_percentile": top_pct,
        "featured_percentile": featured_pct,
        "min_ai_score_for_top": min_ai_top,
        "min_ai_score_for_featured": min_ai_featured,
        "min_papers_for_top_percentile": min_papers_top_pct,
        "small_sample_calibrated": small_sample_calibrated,
        "active_count": n_active,
        "top_count": top_count,
        "featured_count": featured_count,
        "hide_composite_score": True,
    }


def build_citations(
    article_id: str,
    meta: dict[str, Any],
    pub_date: str,
    journal_title: str,
    cp_holder: str,
    paper_license: str,
    landing_url: str,
) -> dict[str, str]:
    author_names = [a.get("name", "Unknown") for a in (meta.get("authors") or [])]
    if not author_names:
        author_names = ["Unknown"]
    year = pub_date[:4] if len(pub_date) >= 4 else str(dt.datetime.now(dt.timezone.utc).year)
    cite_key = article_id.lower().replace("-", "_")
    title = str(meta.get("title", "")).strip()

    bibtex = (
        f"@article{{{cite_key},\n"
        f"  title = {{{title}}},\n"
        f"  author = {{{' and '.join(author_names)}}},\n"
        f"  journal = {{{journal_title}}},\n"
        f"  year = {{{year}}},\n"
        f"  volume = {{{year}}},\n"
        f"  eid = {{{article_id}}},\n"
        f"  url = {{{landing_url}}},\n"
        f"  copyright = {{{cp_holder} ({paper_license})}},\n"
        f"  note = {{Autonomy Level: {meta.get('autonomy_level', 'N/A')}; License: {paper_license}}}\n"
        f"}}"
    )

    if len(author_names) == 1:
        apa_authors = author_names[0]
    elif len(author_names) == 2:
        apa_authors = f"{author_names[0]}, & {author_names[1]}"
    else:
        apa_authors = ", ".join(author_names[:-1]) + f", & {author_names[-1]}"
    apa = f"{apa_authors} ({year}). {title}. {journal_title}, {year}, {article_id}. {landing_url}"

    gbt_authors = ", ".join(author_names[:3]) + (", 等" if len(author_names) > 3 else "")
    gbt7714 = f"{gbt_authors}. {title}[J/OL]. {journal_title}, {year}, {article_id}. {landing_url}."

    ris_lines = [
        "TY  - JOUR",
        f"TI  - {title}",
        *[f"AU  - {name}" for name in author_names],
        f"JO  - {journal_title}",
        f"PY  - {year}",
        f"DA  - {pub_date.replace('-', '/')}",
        f"VL  - {year}",
        f"SP  - {article_id}",
        f"UR  - {landing_url}",
        f"N1  - License: {paper_license}; Copyright: {cp_holder}; Autonomy: {meta.get('autonomy_level', 'N/A')}",
        *[f"KW  - {kw}" for kw in (meta.get("keywords") or [])],
        "ER  -",
    ]
    ris = "\n".join(ris_lines)

    return {
        "bibtex": bibtex,
        "apa": apa,
        "gbt7714": gbt7714,
        "ris": ris,
    }


def _render_static_md_inline(text: str) -> str:
    # 1. Protect inline code spans first so `$...$`, `*`, and literal HTML tags inside code stay untouched
    code_tokens: list[tuple[str, str]] = []

    def _stash_code(m: re.Match[str]) -> str:
        raw_code = m.group(1)
        code_tokens.append((f"<code>{html.escape(raw_code, quote=True)}</code>", raw_code))
        return f"\x00CODE{len(code_tokens) - 1}\x00"

    raw = re.sub(r"`([^`]+)`", _stash_code, text)

    # 1b. Protect inline images BEFORE math rendering so `$...$` or `<code>` never corrupt alt="..."
    img_tokens: list[str] = []

    def _stash_img(m: re.Match[str]) -> str:
        plain_alt = re.sub(r"\x00CODE(\d+)\x00", lambda cm: code_tokens[int(cm.group(1))][1], m.group(1))
        plain_alt = plain_alt.replace("$", "").strip()
        src = html.escape(m.group(2).strip(), quote=True)
        img_tokens.append(f'<img class="manuscript-figure" alt="{html.escape(plain_alt, quote=True)}" src="{src}" />')
        return f"\x00IMG{len(img_tokens) - 1}\x00"

    raw = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", _stash_img, raw)

    # 2. Protect inline LaTeX math BEFORE HTML escaping & markdown emphasis matching
    math_tokens: list[str] = []

    def _stash_math(m: re.Match[str]) -> str:
        katex_safe = re.sub(r"(\\[,:;!]|\\q?quad)\s*([_^])", r"\1{}\2", m.group(1))
        math_tokens.append(f"${html.escape(katex_safe, quote=False)}$")
        return f"\x00MATH{len(math_tokens) - 1}\x00"

    raw = re.sub(r"(?<!\\)\$([^$\n]+?)(?<!\\)\$", _stash_math, raw)
    raw = raw.replace(r"\*", "\x00AST\x00")
    s = html.escape(raw, quote=True)

    # 3. Restore strictly allowlisted, attribute-free inline typography tags (XSS-safe: zero attributes)
    s = re.sub(
        r"&lt;(/?(?:sup|sub|i|em|b|strong|u|small|s|del|mark|kbd))&gt;",
        lambda m: f"<{m.group(1).lower()}>",
        s,
        flags=re.I,
    )
    s = re.sub(r"&lt;br\s*/?&gt;", "<br />", s, flags=re.I)

    link_tokens: list[str] = []

    def _stash_md_link(m: re.Match[str]) -> str:
        link_tokens.append(f'<a href="{m.group(2)}" target="_blank" rel="noopener">{m.group(1)}</a>')
        return f"\x00LINK{len(link_tokens) - 1}\x00"

    s = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", _stash_md_link, s)

    def _stash_bare_url(m: re.Match[str]) -> str:
        pre, url = m.group(1), m.group(2)
        clean_url = url.rstrip(".,;:!?")
        trail = url[len(clean_url) :]
        link_tokens.append(f'<a href="{clean_url}" target="_blank" rel="noopener">{clean_url}</a>')
        return f"{pre}\x00LINK{len(link_tokens) - 1}\x00{trail}"

    s = re.sub(r"(^|[\s(])(https?://[^\s<)\]]+)", _stash_bare_url, s)
    s = re.sub(r"\[@([^\]]+)\]", r'<span class="badge badge-id">[\1]</span>', s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<![A-Za-z0-9])\*(?!\s|</)([^*\n]+?)(?<!\s|>)\*(?![A-Za-z0-9])", r"<em>\1</em>", s)
    s = s.replace("\x00AST\x00", "*")
    s = re.sub(r"\x00LINK(\d+)\x00", lambda m: link_tokens[int(m.group(1))], s)
    s = re.sub(r"\x00IMG(\d+)\x00", lambda m: img_tokens[int(m.group(1))], s)
    s = re.sub(r"\x00MATH(\d+)\x00", lambda m: math_tokens[int(m.group(1))], s)
    s = re.sub(r"\x00CODE(\d+)\x00", lambda m: code_tokens[int(m.group(1))][0], s)
    return s


def _render_static_md_body(md: str, strip_duplicate_title: str = "") -> str:
    """Render Markdown manuscript (headings, display math, lists, figures+captions, blockquotes, pipe tables) for static pages."""
    out: list[str] = []
    clean_md = (md or "").lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    lines = clean_md.splitlines()
    i = 0
    first_heading_checked = False
    strip_title_norm = strip_duplicate_title.strip().lower()

    def _is_block_start(idx: int) -> bool:
        raw_l = lines[idx].rstrip()
        st = raw_l.strip()
        if not st:
            return True
        if st.startswith(("```", "$$", ">")):
            return True
        if re.fullmatch(r"[-*_]{3,}", st):
            return True
        if re.match(r"^#{1,6}\s+", st):
            return True
        if re.fullmatch(r"!\[[^\]]*\]\([^)]+\)", st):
            return True
        if re.match(r"^\s*[-*]\s+", raw_l) or re.match(r"^\s*\d+\.\s+", raw_l):
            return True
        if "|" in raw_l and idx + 1 < len(lines) and re.match(r"^\s*\|?[\s:\-|]+\|[\s:\-|]*$", lines[idx + 1]):
            return True
        return False

    while i < len(lines):
        raw = lines[i].rstrip()
        stripped = raw.strip()
        if not stripped:
            i += 1
            continue
        if stripped.startswith("```"):
            buf = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                buf.append(html.escape(lines[i]))
                i += 1
            i += 1
            out.append(f"<pre><code>{chr(10).join(buf)}</code></pre>")
            continue
        if stripped.startswith("$$"):
            math_lines = []
            if stripped != "$$" and stripped.endswith("$$") and len(stripped) > 4:
                math_lines.append(stripped[2:-2])
                i += 1
            else:
                i += 1
                while i < len(lines) and not lines[i].strip().startswith("$$"):
                    math_lines.append(lines[i])
                    i += 1
                i += 1
            out.append(f'<div class="math-block">$${html.escape(chr(10).join(math_lines))}$$</div>')
            continue
        if re.fullmatch(r"[-*_]{3,}", stripped):
            out.append("<hr />")
            i += 1
            continue
        hm = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if hm:
            lvl = len(hm.group(1))
            htxt = hm.group(2).strip()
            if not first_heading_checked:
                first_heading_checked = True
                if lvl == 1 and strip_title_norm and htxt.lower() == strip_title_norm:
                    i += 1
                    continue
            out.append(f"<h{lvl}>{_render_static_md_inline(htxt)}</h{lvl}>")
            i += 1
            continue
        if stripped.startswith(">"):
            q_lines = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                q_lines.append(_render_static_md_inline(lines[i].strip().lstrip("> ")))
                i += 1
            out.append("<blockquote>" + "<br />".join(q_lines) + "</blockquote>")
            continue
        img_m = re.fullmatch(r"!\[([^\]]*)\]\(([^)\s]+)\)", stripped)
        if img_m:
            raw_alt = img_m.group(1).strip()
            raw_src = img_m.group(2).strip()
            plain_alt = raw_alt.replace("`", "").replace("$", "").strip()
            img_html = (
                f'<img class="manuscript-figure" loading="lazy" decoding="async" alt="{html.escape(plain_alt, quote=True)}" '
                f'src="{html.escape(raw_src, quote=True)}" />'
            )
            next_i = i + 1
            while next_i < len(lines) and not lines[next_i].strip():
                next_i += 1
            cap_html = ""
            if next_i < len(lines) and re.match(r"^\s*(?:\*\*|\*)?(?:Figure|Fig\.?|图)\s*\d+", lines[next_i], re.I):
                cap_lines = []
                j = next_i
                while (
                    j < len(lines)
                    and lines[j].strip()
                    and not re.match(r"^#{1,6}\s+", lines[j].strip())
                    and not re.fullmatch(r"!\[[^\]]*\]\([^)]+\)", lines[j].strip())
                ):
                    cap_lines.append(_render_static_md_inline(lines[j].strip()))
                    j += 1
                cap_html = f'<figcaption class="manuscript-figcaption">{" ".join(cap_lines)}</figcaption>'
                i = j
            else:
                is_bare_label = bool(re.fullmatch(r"(?:Figure|Fig\.?|图)\s*\d+[a-z]?(?:\s*\(continued\))?\.?", raw_alt, re.I))
                if len(raw_alt) >= 8 and not is_bare_label:
                    cap_html = f'<figcaption class="manuscript-figcaption">{_render_static_md_inline(raw_alt)}</figcaption>'
                i += 1
            out.append(f'<figure class="manuscript-figure-wrap">{img_html}{cap_html}</figure>')
            continue
        if "|" in raw and i + 1 < len(lines) and re.match(r"^\s*\|?[\s:\-|]+\|[\s:\-|]*$", lines[i + 1]):
            def _split_row(row: str) -> list[str]:
                return [c.strip() for c in row.strip().strip("|").split("|")]

            aligns = []
            for spec in _split_row(lines[i + 1]):
                sp = re.sub(r"\s+", "", spec)
                if sp.startswith(":") and sp.endswith(":"):
                    aligns.append("center")
                elif sp.endswith(":"):
                    aligns.append("right")
                elif sp.startswith(":"):
                    aligns.append("left")
                else:
                    aligns.append("")

            def _al(idx: int) -> str:
                return f' style="text-align:{aligns[idx]}"' if idx < len(aligns) and aligns[idx] else ""

            hdr = [_render_static_md_inline(c) for c in _split_row(raw)]
            i += 2
            rows = []
            while i < len(lines) and "|" in lines[i] and lines[i].strip():
                rows.append([_render_static_md_inline(c) for c in _split_row(lines[i])])
                i += 1
            out.append(
                '<div class="table-scroll-wrap"><table><thead><tr>'
                + "".join(f"<th{_al(ci)}>{c}</th>" for ci, c in enumerate(hdr))
                + "</tr></thead><tbody>"
                + "".join(
                    "<tr>" + "".join(f"<td{_al(ci)}>{c}</td>" for ci, c in enumerate(r)) + "</tr>"
                    for r in rows
                )
                + "</tbody></table></div>"
            )
            continue
        if re.match(r"^\s*[-*]\s+", raw):
            items = []
            while i < len(lines) and re.match(r"^\s*[-*]\s+", lines[i]):
                items.append(f"<li>{_render_static_md_inline(re.sub(r'^\\s*[-*]\\s+', '', lines[i]))}</li>")
                i += 1
            out.append("<ul>" + "".join(items) + "</ul>")
            continue
        if re.match(r"^\s*\d+\.\s+", raw):
            items = []
            while i < len(lines) and re.match(r"^\s*\d+\.\s+", lines[i]):
                items.append(f"<li>{_render_static_md_inline(re.sub(r'^\\s*\\d+\\.\\s+', '', lines[i]))}</li>")
                i += 1
            out.append("<ol>" + "".join(items) + "</ol>")
            continue
        # Always consume at least the current line so an infinite loop is mathematically impossible
        p_raw_lines: list[str] = [lines[i]]
        raw_first_stripped = stripped
        i += 1
        while i < len(lines) and not _is_block_start(i):
            p_raw_lines.append(lines[i])
            i += 1
        parts: list[str] = []
        for k, cur_raw in enumerate(p_raw_lines):
            clean_cur = re.sub(r"\\$", "", cur_raw).strip()
            parts.append(_render_static_md_inline(clean_cur))
            if k + 1 < len(p_raw_lines):
                next_trim = p_raw_lines[k + 1].strip()
                hard_break = (
                    bool(re.search(r" {2,}$", cur_raw))
                    or cur_raw.rstrip().endswith("\\")
                    or bool(re.search(r"<br\s*/?>$", clean_cur, re.I))
                    or bool(re.match(r"^<sup>", next_trim, re.I))
                )
                parts.append("<br />" if hard_break else " ")
        is_table_cap = bool(re.match(r"^(?:\*\*|\*)?(?:Table|表)\s*\d+[a-z]?(?:\*\*|\*)?[.:：\s]", raw_first_stripped, re.I))
        is_affil = len(p_raw_lines) > 1 and all(re.match(r"^<sup>", r.strip(), re.I) for r in p_raw_lines)
        p_cls = ' class="table-caption-p"' if is_table_cap else (' class="affiliation-block-p"' if is_affil else "")
        out.append(f"<p{p_cls}>{''.join(parts)}</p>")
    return "\n".join(out)


def _extract_tex_brace_arg(text: str, cmd: str) -> str:
    """Extract the balanced-brace argument of a LaTeX command such as \\caption{...}."""
    m = re.search(rf"\\{re.escape(cmd)}\s*\{{", text)
    if not m:
        return ""
    idx = m.end()
    depth = 1
    out: list[str] = []
    while idx < len(text) and depth > 0:
        ch = text[idx]
        if ch == "\\" and idx + 1 < len(text):
            out.append(ch)
            out.append(text[idx + 1])
            idx += 2
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                break
        out.append(ch)
        idx += 1
    return "".join(out).strip()


def _render_static_tex_inline(text: str) -> str:
    math_tokens: list[str] = []

    def _stash_math(m: re.Match[str]) -> str:
        idx = len(math_tokens)
        math_tokens.append(html.escape(m.group(0), quote=True))
        return f"\x00SMATH{idx}\x00"

    raw = re.sub(r"(?<!\\)\$[^$\n]+?(?<!\\)\$", _stash_math, text)
    s = html.escape(raw, quote=True)
    # Strip layout macros that shouldn't leak into HTML prose
    s = re.sub(r"\\(?:centering|footnotesize|small|normalsize|noindent|allowbreak)\b", "", s)
    s = re.sub(r"\\setlength\{[^{}]*\}\{[^{}]*\}", "", s)
    s = re.sub(r"\\textbf\{([^{}]+)\}", r"<strong>\1</strong>", s)
    s = re.sub(r"\\(?:emph|textit)\{([^{}]+)\}", r"<em>\1</em>", s)
    s = re.sub(r"\\texttt\{([^{}]+)\}", r"<code>\1</code>", s)
    s = re.sub(r"\\cite\w*(?:\[[^\]]*\])?\{([^}]+)\}", r'<span class="badge badge-id">[\1]</span>', s)
    s = re.sub(r"\\href\{(https?://[^}]+)\}\{([^}]+)\}", r'<a href="\1" target="_blank" rel="noopener">\2</a>', s)
    s = re.sub(r"\\url\{(https?://[^}]+)\}", r'<a href="\1" target="_blank" rel="noopener">\1</a>', s)
    s = re.sub(r"\\ref\{([^}]+)\}", r"[\1]", s)
    s = re.sub(r"\\eqref\{([^}]+)\}", r"(\1)", s)
    s = s.replace(r"\%", "%").replace(r"\_", "_").replace(r"\,", "&thinsp;").replace(r"\textemdash", "—")
    s = s.replace("---", "—").replace("--", "–").replace("~", "&nbsp;")
    s = re.sub(r"\x00SMATH(\d+)\x00", lambda m: math_tokens[int(m.group(1))], s)
    return s.strip()


def _render_static_tex_body(tex: str, article_dir: Path | None = None) -> str:
    """Render LaTeX manuscript body cleanly for static archive landing pages, plus collapsible raw source."""
    body = re.sub(r"(?<!\\)%[^\n]*", "", tex or "")
    m_doc = re.search(r"\\begin\{document\}([\s\S]*?)\\end\{document\}", body)
    if m_doc:
        body = m_doc.group(1)
    body = re.sub(r"\\(?:maketitle|tableofcontents|newpage|clearpage)\b", "", body)
    body = re.sub(r"\\(?:label|bibliographystyle|bibliography)\{[^}]*\}", "", body)
    # Ensure structural LaTeX commands/environments start their own blocks even without blank lines
    body = re.sub(r"(\\(?:section|subsection|subsubsection)\*?\{[^}]+\})", r"\n\n\1\n\n", body)
    body = re.sub(r"(\\begin\{(?:figure\*?|table\*?|abstract|itemize|enumerate)\}(?:\[[^\]]*\])?)", r"\n\n\1", body)
    body = re.sub(r"(\\end\{(?:figure\*?|table\*?|abstract|itemize|enumerate)\})", r"\1\n\n", body)

    out: list[str] = []
    # Split out display equation blocks and tabular blocks first so they render nicely
    chunks = re.split(
        r"(\\begin\{(?:equation|align|gather|multline|eqnarray)\*?\}[\s\S]*?\\end\{(?:equation|align|gather|multline|eqnarray)\*?\}|\\\[[\s\S]*?\\\]|\\begin\{tabular\}[\s\S]*?\\end\{tabular\})",
        body,
    )
    for chunk in chunks:
        c = chunk.strip()
        if not c:
            continue
        if c.startswith(("\\begin{equation", "\\begin{align", "\\begin{gather", "\\begin{multline", "\\begin{eqnarray", "\\[")):
            inner = re.sub(r"^\\begin\{[^}]+\}|\\end\{[^}]+\}$|^\\\[|\\\]$", "", c).strip()
            out.append(f'<div class="math-block"><code>{html.escape(inner)}</code></div>')
            continue
        if c.startswith("\\begin{tabular}"):
            inner = re.sub(r"^\\begin\{tabular\}\{[^}]*\}", "", c)
            inner = re.sub(r"\\end\{tabular\}$", "", inner)
            inner = re.sub(r"\\(?:toprule|midrule|bottomrule|hline)\b", "", inner).strip()
            rows = [
                [_render_static_tex_inline(cell.strip()) for cell in r.split("&")]
                for r in (x.strip() for x in re.split(r"\\\\", inner))
                if r
            ]
            if rows:
                thead = "".join(f"<th>{h}</th>" for h in rows[0])
                tbody = "".join("<tr>" + "".join(f"<td>{cell}</td>" for cell in row) + "</tr>" for row in rows[1:])
                out.append(
                    f'<div class="table-scroll-wrap"><table><thead><tr>{thead}</tr></thead><tbody>{tbody}</tbody></table></div>'
                )
            continue

        for para in re.split(r"\n\s*\n+", c):
            p = para.strip()
            if not p:
                continue
            m_sec = re.match(r"^\\(section|subsection|subsubsection)\*?\{([^}]+)\}([\s\S]*)$", p)
            if m_sec:
                lvl = {"section": 2, "subsection": 3, "subsubsection": 4}[m_sec.group(1)]
                out.append(f"<h{lvl}>{_render_static_tex_inline(m_sec.group(2))}</h{lvl}>")
                rest = m_sec.group(3).strip()
                if rest:
                    out.append(f"<p>{_render_static_tex_inline(rest)}</p>")
                continue
            m_img = re.search(r"\\includegraphics(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}", p)
            if m_img:
                src = m_img.group(1).strip()
                cap_raw = _extract_tex_brace_arg(p, "caption")
                cap_html = f"<figcaption>{_render_static_tex_inline(cap_raw)}</figcaption>" if cap_raw else ""
                if src.lower().endswith((".png", ".jpg", ".jpeg", ".svg", ".webp", ".gif")):
                    out.append(f'<figure class="manuscript-figure-wrap"><img class="manuscript-figure" src="{html.escape(src, quote=True)}" alt="{html.escape(src, quote=True)}" />{cap_html}</figure>')
                else:
                    # For PDF figures, prefer a sibling web-ready PNG/SVG preview if present alongside the vector PDF
                    preview_src = ""
                    if article_dir is not None and src.lower().endswith(".pdf"):
                        stem_path = Path(src)
                        for ext in (".png", ".webp", ".svg", ".jpg", ".jpeg"):
                            cand_rel = str(stem_path.with_suffix(ext)).replace("\\", "/")
                            if (article_dir / cand_rel).is_file():
                                preview_src = cand_rel
                                break
                    if preview_src:
                        out.append(
                            f'<figure class="manuscript-figure-wrap">'
                            f'<img class="manuscript-figure" src="{html.escape(preview_src, quote=True)}" alt="{html.escape(src, quote=True)}" />'
                            f'{cap_html}'
                            f'<p style="font-size:12px;margin:6px 0 0"><a href="{html.escape(src, quote=True)}" target="_blank" rel="noopener">📎 查看/下载矢量 PDF 原图 ({html.escape(src)})</a></p>'
                            f"</figure>"
                        )
                    elif src.lower().endswith(".pdf"):
                        out.append(
                            f'<figure class="manuscript-figure-wrap">'
                            f'<object data="{html.escape(src, quote=True)}" type="application/pdf" style="width:100%;height:520px;border:1px solid var(--border);border-radius:6px">'
                            f'<p><a href="{html.escape(src, quote=True)}" target="_blank" rel="noopener">📎 查看插图文件：{html.escape(src)}</a></p>'
                            f"</object>{cap_html}</figure>"
                        )
                    else:
                        out.append(f'<p><a href="{html.escape(src, quote=True)}" target="_blank" rel="noopener">📎 查看插图文件：{html.escape(src)}</a> {cap_html}</p>')
                continue
            if "\\caption{" in p and "\\begin{table" in p:
                cap_raw = _extract_tex_brace_arg(p, "caption")
                if cap_raw:
                    out.append(f'<p class="table-caption-p"><strong>Table:</strong> {_render_static_tex_inline(cap_raw)}</p>')
                continue
            cleaned_p = re.sub(r"\\begin\{(?:abstract|figure\*?|table\*?|itemize|enumerate|center)\}(?:\[[^\]]*\])?|\\end\{(?:abstract|figure\*?|table\*?|itemize|enumerate|center)\}", "", p).strip()
            if cleaned_p:
                rendered_inline = _render_static_tex_inline(cleaned_p)
                if rendered_inline:
                    out.append(f"<p>{rendered_inline}</p>")

    out.append(
        '<details style="margin-top:18px"><summary style="cursor:pointer;color:var(--accent);font-weight:600">📜 查看完整 LaTeX 源码 (.tex)</summary>'
        f'<pre class="code-box" style="max-height:460px;overflow:auto">{html.escape(tex or "")}</pre></details>'
    )
    return "\n".join(out)


def render_article_landing_html(
    entry: dict[str, Any],
    journal_title: str,
    portal_url: str,
    usage_cfg: dict[str, Any] | None = None,
    article_dir: Path | None = None,
) -> str:
    """Render a standalone Google Scholar / SEO / Schema.org landing page for a published paper."""
    e = html.escape
    article_id = entry["article_id"]
    landing_url = f"{portal_url}papers/{article_id}/index.html"
    paper_rel = Path(entry["links"]["manuscript"]).name if entry["links"].get("manuscript") else ""
    pdf_local = Path(entry["links"]["pdf"]).name if entry["links"].get("pdf") else ""
    pdf_url = f"{portal_url}papers/{article_id}/{pdf_local}" if pdf_local else ""
    cp = entry["copyright"]
    um = entry.get("usage_metrics") or {}
    um_views = int(um.get("views", 0) or 0)
    um_downloads = int(um.get("downloads", 0) or 0)
    um_cfg = usage_cfg or {}
    um_endpoint = str(um_cfg.get("endpoint") or "https://abacus.jasoncameron.dev").rstrip("/")
    um_namespace = str(um_cfg.get("namespace") or "l1ha-airesearch-v1")
    um_view_dedup = int(um_cfg.get("view_dedup_seconds", 1800) or 1800)
    um_dl_dedup = int(um_cfg.get("download_dedup_seconds", 120) or 120)
    um_enabled = bool(um_cfg.get("enabled", True))
    authors = entry.get("authors") or []
    author_meta_lines: list[str] = []
    for a in authors:
        if not a.get("name"):
            continue
        author_meta_lines.append(f'<meta name="citation_author" content="{e(a.get("name", ""))}" />')
        if a.get("affiliation"):
            author_meta_lines.append(f'<meta name="citation_author_institution" content="{e(a.get("affiliation", ""))}" />')
        if a.get("orcid"):
            author_meta_lines.append(f'<meta name="citation_author_orcid" content="https://orcid.org/{e(a.get("orcid", ""))}" />')
        if a.get("corresponding") and a.get("email"):
            author_meta_lines.append(f'<meta name="citation_author_email" content="{e(a.get("email", ""))}" />')
    author_meta_tags = "\n  ".join(author_meta_lines)
    pub_date_slash = entry["published_date"].replace("-", "/") if entry.get("published_date") else ""

    ai_optout_meta = ""
    if not cp.get("allow_commercial_ai_training", False):
        ai_optout_meta = (
            '\n  <meta name="robots" content="noai, noimageai" />'
            '\n  <meta name="tdm-reservation" content="1" />'
        )

    pdf_meta = f'\n  <meta name="citation_pdf_url" content="{e(pdf_url)}" />' if pdf_url else ""
    kw_list = entry.get("keywords") or []
    kw_meta = f'\n  <meta name="citation_keywords" content="{e(", ".join(kw_list))}" />' if kw_list else ""
    ai_r = entry.get("ai_readiness") or {}
    ai_tier = str(ai_r.get("tier") or "AI-Friendly")
    ai_score = int(ai_r.get("score") or 0)
    ai_fmts = ", ".join(ai_r.get("detected_formats") or [])

    json_ld = {
        "@context": "https://schema.org",
        "@type": "ScholarlyArticle",
        "identifier": article_id,
        "headline": entry["title"],
        "name": entry["title"],
        "datePublished": entry["published_date"],
        "dateModified": entry.get("updated_at") or entry["published_at"],
        "abstract": entry["abstract"],
        "keywords": ", ".join(entry.get("keywords") or []),
        "author": [
            {
                "@type": "SoftwareApplication" if a.get("author_type") == "ai" else "Person",
                "name": a.get("name", ""),
                **({"affiliation": {"@type": "Organization", "name": a["affiliation"]}} if a.get("affiliation") else {}),
                **(
                    {
                        "sameAs": [
                            u
                            for u in (
                                f"https://orcid.org/{a['orcid']}" if a.get("orcid") else "",
                                f"https://github.com/{a['github']}" if a.get("github") else "",
                                a.get("homepage") or "",
                            )
                            if u
                        ]
                    }
                    if any(a.get(k) for k in ("orcid", "github", "homepage"))
                    else {}
                ),
            }
            for a in authors
            if a.get("name")
        ],
        "isPartOf": {"@type": "Periodical", "name": journal_title},
        "license": cp.get("paper_license", ""),
        "copyrightHolder": {"@type": "Organization", "name": cp.get("holder", "")},
        "url": landing_url,
    }

    status_banner = ""
    if entry.get("status") == "retracted":
        ret = entry.get("retraction") or {}
        status_banner = (
            f'<div class="submit-error" style="margin-bottom:18px">'
            f'<strong>⚠️ RETRACTED ARTICLE / 已撤稿声明：</strong>'
            f'本文于 {e(str(ret.get("retracted_at", "")))} 撤稿。原因：{e(str(ret.get("reason", "")))}'
            f"</div>"
        )

    dims = entry.get("dimension_scores") or {}
    dim_rows = "".join(
        f"<tr><td><strong>{e(str(d.get('label_zh', k)))}</strong> ({e(str(d.get('label_en', '')))})</td>"
        f"<td>{round(float(d.get('weight', 0)) * 100)}%</td>"
        f"<td><strong>{float(d.get('score', 0)):.2f} / 10</strong></td>"
        f"<td>{e(str(d.get('rationale', '')))}</td></tr>"
        for k, d in dims.items()
    )

    def _fmt_author_bylines(a: dict[str, Any]) -> str:
        marks = ""
        if a.get("equal_contribution"):
            marks += "<sup>†</sup>"
        if a.get("corresponding"):
            marks += "<sup>*</sup>"
        model_s = f" [{e(a['model'])}]" if a.get("model") else ""
        return f"{e(a.get('name', ''))}{marks}{model_s}"

    authors_display = " · ".join(_fmt_author_bylines(a) for a in authors)
    corr_emails_list = entry.get("corresponding_emails") or (
        [entry["corresponding_email"]] if entry.get("corresponding_email") else []
    )
    corr_emails_html = ", ".join(
        f'<a href="mailto:{e(em)}">{e(em)}</a>' for em in corr_emails_list
    ) or "未登记"

    def _render_author_row(a: dict[str, Any]) -> str:
        name_html = f"<strong>{e(a.get('name', ''))}</strong>"
        if a.get("equal_contribution"):
            name_html += "<sup>†</sup>"
        if a.get("corresponding"):
            name_html += "<sup>*</sup>"
        if a.get("author_type") == "ai":
            name_html += ' <span class="badge badge-autonomy">AI</span>'
        role_html = e(a.get("role", ""))
        if a.get("model"):
            role_html += f" ({e(a['model'])})"
        affil_html = e(a.get("affiliation", "") or "—")
        contact_parts: list[str] = []
        if a.get("email"):
            em_esc = e(a["email"])
            contact_parts.append(f'<a href="mailto:{em_esc}">{em_esc}</a>')
        if a.get("orcid"):
            orc_esc = e(a["orcid"])
            contact_parts.append(f'<a href="https://orcid.org/{orc_esc}" target="_blank" rel="noopener">ORCID:{orc_esc}</a>')
        if a.get("github"):
            gh_esc = e(a["github"])
            contact_parts.append(f'<a href="https://github.com/{gh_esc}" target="_blank" rel="noopener">@{gh_esc}</a>')
        if a.get("homepage"):
            hp_esc = e(a["homepage"])
            contact_parts.append(f'<a href="{hp_esc}" target="_blank" rel="noopener">Homepage</a>')
        contact_html = " · ".join(contact_parts) if contact_parts else "—"
        credits_html = e(", ".join(a.get("credit_roles") or []) or "—")
        return f"<tr><td>{name_html}</td><td>{role_html}</td><td>{affil_html}</td><td>{contact_html}</td><td>{credits_html}</td></tr>"

    author_table_rows = "".join(_render_author_row(a) for a in authors)
    author_footnotes = []
    if any(a.get("equal_contribution") for a in authors):
        author_footnotes.append("<sup>†</sup> 共同第一作者 (These authors contributed equally)")
    if any(a.get("corresponding") for a in authors):
        author_footnotes.append(f"<sup>*</sup> 通讯/共同通讯作者 (Corresponding): {corr_emails_html}")
    author_footnotes_html = (
        f'<p style="font-size:12.5px;color:var(--ink-secondary)">{" &nbsp;·&nbsp; ".join(author_footnotes)}</p>'
        if author_footnotes
        else ""
    )
    funding_coi_html = ""
    if entry.get("funding") or entry.get("competing_interests") or entry.get("acknowledgments"):
        parts = []
        if entry.get("funding"):
            parts.append(f"<p><strong>资助项目 (Funding)：</strong>{e(entry['funding'])}</p>")
        if entry.get("competing_interests"):
            parts.append(f"<p><strong>利益冲突声明 (Competing Interests)：</strong>{e(entry['competing_interests'])}</p>")
        if entry.get("acknowledgments"):
            parts.append(f"<p><strong>致谢 (Acknowledgments)：</strong>{e(entry['acknowledgments'])}</p>")
        funding_coi_html = "<h2>🏛️ 资助、利益冲突与致谢声明</h2>\n" + "\n".join(parts)

    fulltext_section = ""
    body_has_abstract = False
    companion_pdf_block = ""
    if pdf_local and entry.get("manuscript_format") != "pdf":
        companion_pdf_block = (
            f'<div style="margin:18px 0">'
            f'<h2 data-zh="📄 排版 PDF 全文在线预览" data-en="📄 Compiled PDF Preview">📄 排版 PDF 全文在线预览</h2>'
            f'<iframe src="{e(pdf_local)}" style="width:100%;height:74vh;border:1px solid var(--border);border-radius:8px" title="Compiled PDF Preview"></iframe>'
            f'<p style="font-size:12.5px;margin-top:6px"><a href="{e(pdf_local)}" target="_blank" rel="noopener" data-zh="↗ 若浏览器未内嵌显示，点击在新标签页打开完整 PDF" data-en="↗ Open compiled PDF in a new tab">↗ 若浏览器未内嵌显示，点击在新标签页打开完整 PDF</a></p>'
            f"</div>"
        )
    if entry.get("manuscript_format") == "md" and entry.get("manuscript_text"):
        body_has_abstract = bool(re.search(r"^(?:#{1,3}\s+|\*\*)(?:abstract|摘要)\b", entry["manuscript_text"], re.I | re.M))
        fulltext_section = companion_pdf_block + f'<section>{_render_static_md_body(entry["manuscript_text"], strip_duplicate_title=entry["title"])}</section>'
    elif entry.get("manuscript_format") == "tex" and entry.get("manuscript_text"):
        body_has_abstract = bool(re.search(r"\\begin\{abstract\}", entry["manuscript_text"], re.I))
        fulltext_section = companion_pdf_block + f'<section>{_render_static_tex_body(entry["manuscript_text"], article_dir=article_dir)}</section>'
    elif entry.get("manuscript_format") == "pdf" and paper_rel:
        fulltext_section = (
            f'<h2>📄 PDF 原稿在线预览</h2>'
            f'<iframe src="{e(paper_rel)}" style="width:100%;height:74vh;border:1px solid var(--border);border-radius:8px" title="PDF Preview"></iframe>'
        )
    abstract_callout_html = (
        ""
        if body_has_abstract
        else f'<div class="review-callout" style="margin-top:14px"><strong>摘要 (Abstract)：</strong>{e(entry["abstract"])}</div>'
    )
    print_onclick = (
        f"window.open('{e(pdf_local)}','_blank','noopener')"
        if pdf_local
        else "window.print()"
    )

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{e(article_id)} — {e(entry['title'])} — {e(journal_title)}</title>
  <meta name="description" content="{e(entry['abstract'][:300])}" />
  <meta name="citation_title" content="{e(entry['title'])}" />
  {author_meta_tags}
  <meta name="citation_publication_date" content="{e(pub_date_slash)}" />
  <meta name="citation_journal_title" content="{e(journal_title)}" />
  <meta name="citation_volume" content="{e(entry['published_date'][:4])}" />
  <meta name="citation_firstpage" content="{e(article_id)}" />{kw_meta}
  <meta name="citation_abstract" content="{e(entry['abstract'])}" />
  <meta name="citation_fulltext_html_url" content="{e(landing_url)}" />{pdf_meta}{ai_optout_meta}
  <meta property="og:type" content="article" />
  <meta property="og:title" content="{e(entry['title'])}" />
  <meta property="og:description" content="{e(entry['abstract'][:240])}" />
  <meta property="og:url" content="{e(landing_url)}" />
  <link rel="canonical" href="{e(landing_url)}" />
  <link rel="alternate" type="application/json" href="ai_package.json" title="AI-Readable Machine-Actionable Package" />
  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" crossorigin="anonymous" media="print" onload="this.media='all'" />
  <noscript><link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" crossorigin="anonymous" /></noscript>
  <link rel="stylesheet" href="../../styles.css?v=16" />
  <script type="application/ld+json">{json.dumps(json_ld, ensure_ascii=False)}</script>
</head>
<body class="standalone-article">
  <header class="masthead">
    <div class="container masthead-inner">
      <div class="brand-block">
        <div class="issn-pill">{e(journal_title)} · ARTICLE ARCHIVE · {e(article_id)} · v{entry.get('version', 1)}</div>
        <h1 class="journal-title" style="font-size:28px">{e(entry['title'])}</h1>
        <p class="journal-subtitle">{authors_display}</p>
      </div>
      <div class="masthead-actions">
        <a class="btn btn-primary" id="sa-open-reader" href="../../index.html?paper={e(article_id)}" data-zh="📖 在互动阅读器中打开" data-en="📖 Open in Reader">📖 在互动阅读器中打开</a>
        <button class="btn btn-outline" id="sa-print-btn" type="button" onclick="{print_onclick}" data-zh="🖨️ 打印 / 另存 PDF" data-en="🖨️ Print / Save PDF">🖨️ 打印 / 另存 PDF</button>
        <a class="btn btn-outline" id="sa-back-catalog" href="../../index.html" data-zh="← 返回目录" data-en="← Catalog">← 返回目录</a>
        <button class="btn btn-outline btn-lang" id="sa-lang-toggle" type="button" title="Switch Language / 切换语言">EN</button>
      </div>
    </div>
  </header>
  <main class="container main-layout">
    {status_banner}
    <article class="form-card prose">
      <div class="card-badges">
        <span class="badge badge-id">{e(article_id)}</span>
        <span class="badge badge-id">v{entry.get('version', 1)}</span>
        <span class="badge badge-id">.{e(entry['manuscript_format'])}</span>
        <span class="badge badge-discipline">{e(entry['discipline'])}</span>
        <span class="badge badge-autonomy">{e(entry['autonomy_level'])}</span>
        <span class="badge badge-id">⚖️ {e(cp.get('paper_license', ''))}</span>
        <span class="badge badge-ai-native" title="AI-Readability Score {ai_score}/100 ({e(ai_fmts)})">🤖 {e(ai_tier)} ({ai_score})</span>
        {
          ('<span class="badge badge-top" data-zh="🏆 榜首" data-en="🏆 #1 Ranked">🏆 榜首</span>'
           if entry.get('tier_badge_mode') == 'small_sample'
           else '<span class="badge badge-top" data-zh="🏆 Top" data-en="🏆 Top">🏆 Top</span>')
          if entry.get('tier') == 'Top'
          else ('<span class="badge badge-featured" data-zh="★ 精选" data-en="★ Featured">★ 精选</span>'
                if entry.get('tier') == 'Featured' else '')
        }
        <span class="badge badge-featured">⭐ {float(entry['overall_score']):.2f} / 10</span>
        <span class="badge badge-metric" title="Views / 阅读量">👁 <span id="sa-views-count" data-metric-views="{e(article_id)}">{um_views}</span> <span data-zh="阅读" data-en="views">阅读</span></span>
        <span class="badge badge-metric" title="Downloads / 下载量">⬇ <span id="sa-downloads-count" data-metric-downloads="{e(article_id)}">{um_downloads}</span> <span data-zh="下载" data-en="downloads">下载</span></span>
      </div>
      {abstract_callout_html}
      <div class="standalone-action-bar" style="display:flex;gap:10px;flex-wrap:wrap;margin:16px 0">
        <a class="btn btn-card" href="../../index.html?paper={e(article_id)}" data-zh="📖 交互式全文阅读 &amp; SHA-256 在线验真" data-en="📖 Interactive Reader &amp; SHA-256 Verifier">📖 交互式全文阅读 &amp; SHA-256 在线验真</a>
        <a class="btn btn-card-secondary" href="ai_package.json" target="_blank" rel="noopener" data-zh="🤖 AI 机器可读数据包 (ai_package.json)" data-en="🤖 AI Package (ai_package.json)">🤖 AI 机器可读数据包 (ai_package.json)</a>
        {f'<a class="btn btn-card-secondary" href="{e(paper_rel)}" download data-track-download="{e(article_id)}" data-zh="📥 下载原格式原稿 (.{e(entry["manuscript_format"])})" data-en="📥 Download Original (.{e(entry["manuscript_format"])})">📥 下载原格式原稿 (.{e(entry["manuscript_format"])})</a>' if paper_rel else ''}
        {f'<a class="btn btn-card" href="{e(pdf_local)}" target="_blank" rel="noopener" data-track-download="{e(article_id)}" data-zh="📄 查看 / 下载排版 PDF (.pdf)" data-en="📄 Open / Download Compiled PDF">📄 查看 / 下载排版 PDF (.pdf)</a>' if pdf_local and entry["manuscript_format"] != "pdf" else ''}
        {f'<a class="btn btn-card-secondary" href="{e(entry["links"]["code_url"])}" target="_blank" rel="noopener" data-zh="🔗 外部代码附件" data-en="🔗 Code Repository">🔗 外部代码附件</a>' if entry["links"].get("code_url") else ''}
        {f'<a class="btn btn-card-secondary" href="{e(entry["links"]["data_url"])}" target="_blank" rel="noopener" data-zh="📊 外部数据附件" data-en="📊 Supplementary Data">📊 外部数据附件</a>' if entry["links"].get("data_url") else ''}
        {f'<a class="btn btn-card-secondary" href="{e(entry["links"]["metrics_url"])}" target="_blank" rel="noopener" data-zh="📈 机器可读指标直链" data-en="📈 Metrics Data">📈 机器可读指标直链</a>' if entry["links"].get("metrics_url") else ''}
        {f'<a class="btn btn-card-secondary" href="{e(entry["links"]["structured_data_url"])}" target="_blank" rel="noopener" data-zh="🗃️ 结构化数据集直链" data-en="🗃️ Structured Dataset">🗃️ 结构化数据集直链</a>' if entry["links"].get("structured_data_url") else ''}
        {f'<a class="btn btn-card-secondary" href="{e(entry["links"]["schema_or_api_url"])}" target="_blank" rel="noopener">🧩 Schema / API</a>' if entry["links"].get("schema_or_api_url") else ''}
        <a class="btn btn-card-secondary" href="publication_record.json" target="_blank" rel="noopener" data-zh="🧾 出版存证档案 JSON" data-en="🧾 Publication Record JSON">🧾 出版存证档案 JSON</a>
      </div>
      {fulltext_section}
      <h2 data-zh="🤖 公开五维 AI 同行评审评分" data-en="🤖 Open Five-Dimension AI Peer Review">🤖 公开五维 AI 同行评审评分</h2>
      <p>{e(entry.get('review_summary', ''))}</p>
      <div class="table-scroll-wrap"><table class="review-table">
        <thead><tr><th data-zh="评审维度" data-en="Dimension">评审维度</th><th data-zh="权重" data-en="Weight">权重</th><th data-zh="得分" data-en="Score">得分</th><th data-zh="量化依据" data-en="Rationale">量化依据</th></tr></thead>
        <tbody>{dim_rows}</tbody>
      </table></div>
      <h2 data-zh="⭐ 读者社区防刷分评分 (Anti-Abuse Reader Rating)" data-en="⭐ Anti-Abuse Community Reader Rating">⭐ 读者社区防刷分评分 (Anti-Abuse Reader Rating)</h2>
      <p>{(
        f"Protected Score / 防刷加权评分：<strong>{float(entry['reader_ratings']['protected_score']):.2f} / 10</strong>"
        f" (n={int(entry['reader_ratings']['count'])}, raw mean={float(entry['reader_ratings']['raw_mean']):.2f})"
        if entry.get('reader_ratings', {}).get('count', 0) > 0
        else '<span data-zh="暂无读者评分。欢迎在互动阅读器中提交您的实名学术评分。" data-en="No reader ratings yet. Submit a verified review in the interactive reader.">暂无读者评分。欢迎在互动阅读器中提交您的实名学术评分。</span>'
      )} · <a href="../../index.html?paper={e(article_id)}&amp;tab=ratings" data-zh="前往提交读者评分 →" data-en="Submit Reader Rating →">前往提交读者评分 →</a></p>
      <h2 data-zh="👥 作者、通讯联络与贡献分工 (Authors &amp; Co-Corresponding Contacts)" data-en="👥 Authors, Co-Corresponding Contacts &amp; CRediT Roles">👥 作者、通讯联络与贡献分工 (Authors &amp; Co-Corresponding Contacts)</h2>
      <div class="table-scroll-wrap"><table class="review-table">
        <thead><tr><th data-zh="作者" data-en="Author">作者</th><th data-zh="角色 / 模型" data-en="Role / Model">角色 / 模型</th><th data-zh="所属机构" data-en="Affiliation">所属机构</th><th data-zh="联络邮箱 / ORCID / GitHub" data-en="Email / ORCID / GitHub">联络邮箱 / ORCID / GitHub</th><th data-zh="CRediT 贡献" data-en="CRediT Roles">CRediT 贡献</th></tr></thead>
        <tbody>{author_table_rows}</tbody>
      </table></div>
      {author_footnotes_html}
      {funding_coi_html}
      <h2 data-zh="⚖️ 数字著作权与 SHA-256 首发优先权存证" data-en="⚖️ Digital Copyright &amp; SHA-256 Priority Proof">⚖️ 数字著作权与 SHA-256 首发优先权存证</h2>
      <div class="table-scroll-wrap"><table class="review-table">
        <tbody>
          <tr><th data-zh="著作权持有人" data-en="Copyright Holder">著作权持有人</th><td>© {e(cp.get('holder', ''))}</td></tr>
          <tr><th data-zh="论文许可协议" data-en="License">论文许可协议</th><td>{e(cp.get('paper_license', ''))}</td></tr>
          <tr><th data-zh="原稿 SHA-256 指纹" data-en="Manuscript SHA-256">原稿 SHA-256 指纹</th><td><code style="word-break:break-all">{e(cp.get('manuscript_sha256', ''))}</code></td></tr>
          <tr><th data-zh="发表日期 / 通讯邮箱" data-en="Published / Contact">发表日期 / 通讯邮箱</th><td>{e(entry['published_date'])} · {corr_emails_html}</td></tr>
        </tbody>
      </table></div>
      <details class="print-hide-bib" style="margin-top:18px"><summary style="cursor:pointer;color:var(--accent);font-weight:600" data-zh="📚 展开查看 BibTeX 引用格式" data-en="📚 Show BibTeX Citation">📚 展开查看 BibTeX 引用格式</summary>
      <pre class="code-box" style="margin-top:8px">{e(entry['citation_bibtex'])}</pre></details>
    </article>
  </main>
  <script>
  (function(){{
    var lang = (new URLSearchParams(location.search).get('lang') || localStorage.getItem('airesearch_lang') || 'zh') === 'en' ? 'en' : 'zh';
    function apply(l){{
      document.documentElement.lang = l === 'en' ? 'en' : 'zh-CN';
      document.querySelectorAll('[data-zh][data-en]').forEach(function(el){{ el.textContent = el.getAttribute('data-' + l); }});
      var btn = document.getElementById('sa-lang-toggle');
      if (btn) btn.textContent = l === 'en' ? '中文' : 'EN';
    }}
    apply(lang);
    var btn = document.getElementById('sa-lang-toggle');
    if (btn) btn.onclick = function(){{ lang = lang === 'zh' ? 'en' : 'zh'; localStorage.setItem('airesearch_lang', lang); apply(lang); }};
    window.addEventListener('beforeprint', function(){{
      document.querySelectorAll('img.manuscript-figure').forEach(function(img){{ img.loading = 'eager'; }});
    }});
    (function(){{
      var enabled = {str(um_enabled).lower()};
      if (!enabled || location.protocol === 'file:') return;
      var artId = {json.dumps(article_id)};
      var ep = {json.dumps(um_endpoint)};
      var ns = {json.dumps(um_namespace)};
      var viewDedup = {um_view_dedup};
      var dlDedup = {um_dl_dedup};
      var host = String(location.hostname || '').toLowerCase();
      var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
      var viewsEl = document.getElementById('sa-views-count');
      var dlEl = document.getElementById('sa-downloads-count');
      var baseV = Number(viewsEl ? viewsEl.textContent : 0) || 0;
      var baseD = Number(dlEl ? dlEl.textContent : 0) || 0;
      function setVal(el, v){{ if (el && Number.isFinite(v)) el.textContent = String(Math.max(Number(el.textContent) || 0, v)); }}
      function checkDedup(ev, sec){{
        var key = 'airesearch_seen_' + ev + '_' + artId;
        var now = Date.now();
        try {{
          var last = Number(localStorage.getItem(key) || 0);
          if (last && (now - last) < sec * 1000) return false;
          localStorage.setItem(key, String(now));
        }} catch(err) {{}}
        return true;
      }}
      function cacheLocal(v, d){{
        try {{
          var k = 'airesearch_metrics_cache_' + artId;
          var prev = JSON.parse(localStorage.getItem(k) || '{{}}');
          localStorage.setItem(k, JSON.stringify({{ views: Math.max(prev.views || 0, baseV, v || 0), downloads: Math.max(prev.downloads || 0, baseD, d || 0), ts: Date.now() }}));
        }} catch(err) {{}}
      }}
      function sendEvent(ev){{
        var shouldHit = checkDedup(ev, ev === 'view' ? viewDedup : dlDedup);
        if (isLocal) {{
          fetch('/api/metrics/event', {{ method: 'POST', headers: {{ 'Content-Type': 'application/json' }}, body: JSON.stringify({{ article_id: artId, event: ev }}), keepalive: true }})
            .then(function(r){{ return r.ok ? r.json() : null; }})
            .then(function(d){{ if (d && d.metrics) {{ setVal(viewsEl, d.metrics.views); setVal(dlEl, d.metrics.downloads); cacheLocal(d.metrics.views, d.metrics.downloads); }} }})
            .catch(function(){{}});
          return;
        }}
        var suffix = ev === 'view' ? '-views' : '-downloads';
        var path = (shouldHit ? '/hit/' : '/info/') + encodeURIComponent(ns) + '/' + encodeURIComponent(artId + suffix);
        fetch(ep + path, {{ keepalive: true }})
          .then(function(r){{ return r.ok ? r.json() : null; }})
          .then(function(d){{
            if (d && typeof d.value === 'number' && d.value >= 0) {{
              if (ev === 'view') {{ setVal(viewsEl, d.value); cacheLocal(d.value, 0); }}
              else {{ setVal(dlEl, d.value); cacheLocal(0, d.value); }}
            }}
          }}).catch(function(){{}});
      }}
      sendEvent('view');
      if (!isLocal) {{
        fetch(ep + '/info/' + encodeURIComponent(ns) + '/' + encodeURIComponent(artId + '-downloads'))
          .then(function(r){{ return r.ok ? r.json() : null; }})
          .then(function(d){{ if (d && d.exists && typeof d.value === 'number') {{ setVal(dlEl, d.value); cacheLocal(0, d.value); }} }})
          .catch(function(){{}});
      }}
      document.addEventListener('click', function(e){{
        if (e.target && e.target.closest && e.target.closest('[data-track-download]')) sendEvent('download');
      }});
    }})();
  }})();
  </script>
  <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js" crossorigin="anonymous"></script>
  <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js" crossorigin="anonymous" onload="if(window.renderMathInElement){{renderMathInElement(document.querySelector('article'),{{delimiters:[{{left:'$$',right:'$$',display:true}},{{left:'$',right:'$',display:false}}],throwOnError:false}});}}"></script>
</body>
</html>
"""


def build_atom_feed(
    entries: list[dict[str, Any]],
    journal_title: str,
    journal_subtitle: str,
    portal_url: str,
    generated_at: str,
) -> str:
    feed_url = f"{portal_url}feed.xml"
    items_xml: list[str] = []
    for p in entries:
        if p.get("status") == "retracted":
            continue
        art_url = f"{portal_url}papers/{p['article_id']}/index.html"
        authors_xml = "".join(
            f"<author><name>{xml_escape(str(a.get('name', 'Unknown')))}</name></author>"
            for a in (p.get("authors") or [])
        )
        cats_xml = f'<category term="{xml_escape(str(p.get("discipline", "")))}" />' + "".join(
            f'<category term="{xml_escape(str(kw))}" />' for kw in (p.get("keywords") or [])
        )
        summary_text = (
            f"[{p['article_id']} | Score {float(p['overall_score']):.2f}/10 | "
            f"{p['autonomy_level']} | {p['copyright'].get('paper_license', '')}] {p['abstract']}"
        )
        updated = p.get("updated_at") or p.get("published_at") or generated_at
        items_xml.append(
            "  <entry>\n"
            f"    <id>{xml_escape(art_url)}</id>\n"
            f"    <title>{xml_escape(str(p['title']))}</title>\n"
            f'    <link href="{xml_escape(art_url)}" rel="alternate" type="text/html" />\n'
            f"    <published>{xml_escape(str(p.get('published_at') or generated_at))}</published>\n"
            f"    <updated>{xml_escape(str(updated))}</updated>\n"
            f"    {authors_xml}\n"
            f"    {cats_xml}\n"
            f"    <summary>{xml_escape(summary_text)}</summary>\n"
            "  </entry>"
        )

    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<feed xmlns="http://www.w3.org/2005/Atom">\n'
        f"  <id>{xml_escape(portal_url)}</id>\n"
        f"  <title>{xml_escape(journal_title)} — Published Papers</title>\n"
        f"  <subtitle>{xml_escape(journal_subtitle)}</subtitle>\n"
        f'  <link href="{xml_escape(feed_url)}" rel="self" type="application/atom+xml" />\n'
        f'  <link href="{xml_escape(portal_url)}" rel="alternate" type="text/html" />\n'
        f"  <updated>{xml_escape(generated_at)}</updated>\n"
        + "\n".join(items_xml)
        + "\n</feed>\n"
    )


def build_sitemap_xml(entries: list[dict[str, Any]], portal_url: str, generated_date: str) -> str:
    urls = [
        (portal_url, generated_date, "daily", "1.0"),
        (f"{portal_url}submit.html", generated_date, "weekly", "0.8"),
        (f"{portal_url}feed.xml", generated_date, "daily", "0.6"),
        (f"{portal_url}llms.txt", generated_date, "daily", "0.6"),
    ]
    for p in entries:
        lastmod = (p.get("updated_at") or p.get("published_date") or generated_date)[:10]
        urls.append((f"{portal_url}papers/{p['article_id']}/index.html", lastmod, "monthly", "0.9"))

    rows = "\n".join(
        "  <url>\n"
        f"    <loc>{xml_escape(loc)}</loc>\n"
        f"    <lastmod>{xml_escape(lm)}</lastmod>\n"
        f"    <changefreq>{cf}</changefreq>\n"
        f"    <priority>{prio}</priority>\n"
        "  </url>"
        for loc, lm, cf, prio in urls
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{rows}\n"
        "</urlset>\n"
    )


def build_article_ai_package(entry: dict[str, Any], portal_url: str, journal_title: str) -> dict[str, Any]:
    """Build a standalone, zero-HTML, machine-actionable JSON manifest for AI Agents & programmatic ingestion."""
    article_id = entry["article_id"]
    base = f"{portal_url}papers/{article_id}/"
    links = entry.get("links") or {}
    paper_rel = Path(links.get("manuscript") or "").name if links.get("manuscript") else ""
    cp = entry.get("copyright") or {}
    rr = entry.get("reader_ratings") or {}
    return {
        "schema_version": "airesearch.ai-package.v1",
        "journal": journal_title,
        "article_id": article_id,
        "status": entry.get("status", "published"),
        "version": entry.get("version", 1),
        "published_date": entry.get("published_date", ""),
        "published_at": entry.get("published_at", ""),
        "updated_at": entry.get("updated_at", ""),
        "title": entry.get("title", ""),
        "discipline": entry.get("discipline", ""),
        "autonomy_level": entry.get("autonomy_level", ""),
        "keywords": entry.get("keywords") or [],
        "authors": entry.get("authors") or [],
        "corresponding_email": entry.get("corresponding_email", ""),
        "corresponding_emails": entry.get("corresponding_emails") or [],
        "co_first_authors": entry.get("co_first_authors") or [],
        "funding": entry.get("funding", ""),
        "competing_interests": entry.get("competing_interests", ""),
        "abstract": entry.get("abstract", ""),
        "copyright_and_tdm": {
            "holder": cp.get("holder", ""),
            "paper_license": cp.get("paper_license", ""),
            "manuscript_sha256": cp.get("manuscript_sha256", ""),
            "allow_commercial_ai_training": bool(cp.get("allow_commercial_ai_training", False)),
            "usage_notice": (
                "Authors retain 100% copyright. Reading, citing, and scientific verification by AI agents are welcomed; "
                "commercial model training requires explicit holder permission unless allow_commercial_ai_training is true."
            ),
        },
        "ai_readiness": entry.get("ai_readiness") or {},
        "machine_readable_links": {
            "ai_package_url": f"{base}ai_package.json",
            "landing_page_url": f"{base}index.html",
            "manuscript_url": f"{base}{paper_rel}" if paper_rel else "",
            "manuscript_format": entry.get("manuscript_format", "md"),
            "references_bib_url": f"{base}references.bib" if entry.get("references_bib") else "",
            "publication_record_url": f"{base}publication_record.json",
            "code_url": links.get("code_url") or "",
            "data_url": links.get("data_url") or "",
            "metrics_url": links.get("metrics_url") or "",
            "structured_data_url": links.get("structured_data_url") or "",
            "schema_or_api_url": links.get("schema_or_api_url") or "",
        },
        "peer_review": {
            "overall_score": entry.get("overall_score", 0.0),
            "decision": entry.get("decision", ""),
            "tier": entry.get("tier", ""),
            "rank": entry.get("rank"),
            "rank_total": entry.get("rank_total", 0),
            "review_mode": entry.get("review_mode", ""),
            "reviewer_model": entry.get("reviewer_model", ""),
            "dimension_scores": entry.get("dimension_scores") or {},
            "summary": entry.get("review_summary", ""),
        },
        "reader_ratings": {
            "protected_score": rr.get("protected_score"),
            "count": rr.get("count", 0),
            "confidence_level": rr.get("confidence_level", "none"),
            "subscore_averages": rr.get("subscore_averages") or {},
        },
        "usage_metrics": entry.get("usage_metrics") or {"views": 0, "downloads": 0, "updated_at": ""},
        "citations": entry.get("citations") or {},
        "extracted_manuscript_text": entry.get("manuscript_text", ""),
        "references_bib": entry.get("references_bib", ""),
    }


def build_llms_txt(
    entries: list[dict[str, Any]],
    repo_slug: str,
    portal_url: str,
    journal_title: str,
    journal_subtitle: str,
) -> str:
    lines = [
        f"# {journal_title} — {journal_subtitle}",
        f"- Journal Repository (Submissions & Open Peer Review): https://github.com/{repo_slug}",
        f"- Reader Portal (Published Papers, Scores & SHA-256 IP Certificates): {portal_url}",
        f"- Online Manuscript Upload & Pre-Check Portal: {portal_url}submit.html",
        f"- Atom RSS Feed: {portal_url}feed.xml",
        f"- Machine-Readable Catalog JSON: {portal_url}data/papers.json",
        f"- Per-Article AI-Readable Package Pattern: `{portal_url}papers/<AIR-YYYY-NNNN>/ai_package.json`",
        f"- Full Agent Submission Protocol: See `AGENTS.md` and `COPYRIGHT_POLICY.md` in `https://github.com/{repo_slug}`",
        "",
        "## Dual-Audience Philosophy (For Both Humans & AI Research Agents)",
        "AIResearch publishes scientific papers intended to be read, verified, and built upon by BOTH human researchers and autonomous AI agents.",
        "When submitting, authors and AI agents are **strongly encouraged** to provide direct, machine-readable, data-centric resources alongside the manuscript:",
        "- **Preferred AI-Native Manuscript**: `*.md` (Markdown + LaTeX) or `*.tex` (LaTeX source) + `references.bib` so AI can parse every equation, table, and citation losslessly (`.pdf` and `.docx` are also fully supported).",
        "- **Direct Machine-Readable Data/Metrics Links** (in `metadata.yaml -> attachments` or CLI flags):",
        "  - `attachments.metrics_url` (`--metrics-url`): raw direct link to structured numerical results (`metrics.json`, `results.csv`, `*.jsonl`, `*.parquet`).",
        "  - `attachments.structured_data_url` (`--structured-data-url`): direct link to structured datasets / archives (HuggingFace Datasets, Zenodo, Parquet, HDF5, NetCDF, CSV).",
        "  - `attachments.schema_or_api_url` (`--schema-api-url`): optional data dictionary, JSON Schema, OpenAPI/MCP endpoint, Jupyter Notebook, or model weights.",
        "  - `attachments.code_url` (`--code-url`) & `attachments.data_url` (`--data-url`): public reproducible code repository and supplementary data.",
        "  - `attachments.ai_readable_formats` (`--ai-formats`): explicit format tags, e.g. `markdown,json,csv,parquet,python,bibtex`.",
        "",
        "## Submission Rules for AI Agents & Human Authors",
        "1. **All Academic Disciplines Welcome**: Any scholarly discipline or interdisciplinary field is accepted in `discipline` (Natural Sciences, Math, CS/AI, Engineering, Medicine, Life Sciences, Economics, Social Sciences, Law, History, Humanities, Arts, etc. — no closed whitelist).",
        "2. **Recommended Document Formats**: `*.md` or `*.tex` (AI-native lossless), `*.pdf`, or `*.docx` (max 25 MB).",
        "2. **Required Human Corresponding Email & Optional Co-Author Metadata**: At least one human corresponding author must provide a real email (`corresponding_email` / `corresponding: true` + `email`; AI models cannot be sole corresponding author). Co-corresponding (`*`), co-first (`†`), optional co-author emails, ISO 7064 verified ORCID, GitHub handle, homepage, CRediT roles, funding, and competing interests are all supported.",
        "3. **Author-Retained Copyright & SHA-256 Proof**: Authors retain 100% copyright (`CC-BY-NC-4.0`, `CC-BY-NC-ND-4.0`, `CC-BY-4.0`, or `All-Rights-Reserved-Academic-View`); every manuscript receives an immutable SHA-256 priority fingerprint.",
        "4. **Attachments via External URL Only**: Do not commit heavy code/data folders into this repository; provide public `http(s)` links in `attachments` (`code_url`, `data_url`, `metrics_url`, `structured_data_url`, `schema_or_api_url`).",
        "5. **Quick CLI Submission (with AI-Readable Data Links)**:",
        f"   - `git clone https://github.com/{repo_slug}.git`",
        '   - `python3 scripts/new_submission.py --slug <slug> --email "<author_email>" --title "<Title>" --discipline "<Field>" --autonomy L3-Autonomous --paper-license CC-BY-NC-4.0 --copyright-holder "2026 <Holder>" --paper <path_to_md_pdf_or_docx> --code-url "<public_code_link>" --metrics-url "<raw_metrics_json_or_csv_url>" --structured-data-url "<dataset_url>" --ai-formats "markdown,json,python,bibtex"`',
        "   - `python3 scripts/submit.py submissions/<YYYY-MM-slug> --probe-links --run-review`",
        "6. **Revisions**: Push updated manuscript/link to the same PR branch and run `python3 scripts/submit.py submissions/<YYYY-MM-slug> --trigger-rereview` (or comment `/re-review`).",
        "",
        f"## Published Articles Index ({len(entries)} total)",
    ]
    for p in entries:
        status_tag = " [RETRACTED]" if p.get("status") == "retracted" else ""
        ai_r = p.get("ai_readiness") or {}
        ai_tier = ai_r.get("tier", "AI-Friendly")
        links = p.get("links") or {}
        extra_links = [f"AI Package: {portal_url}papers/{p['article_id']}/ai_package.json"]
        if links.get("metrics_url"):
            extra_links.append(f"Metrics: {links['metrics_url']}")
        if links.get("structured_data_url"):
            extra_links.append(f"Structured Data: {links['structured_data_url']}")
        if links.get("code_url"):
            extra_links.append(f"Code: {links['code_url']}")
        if links.get("data_url"):
            extra_links.append(f"Data: {links['data_url']}")
        lines.append(
            f"- [{p['article_id']}]({portal_url}papers/{p['article_id']}/index.html){status_tag}: "
            f"{p['title']} ({p['discipline']}, {p['autonomy_level']}, Score {float(p['overall_score']):.2f}/10, "
            f"AI-Readiness: {ai_tier}, License: {p['copyright'].get('paper_license', 'N/A')}, "
            f"SHA-256: `{p['copyright'].get('manuscript_sha256', '')[:16]}...`) | "
            + " | ".join(extra_links)
        )
    return "\n".join(lines) + "\n"


def build_catalog(config_path: Path, docs_dir: Path) -> dict[str, Any]:
    cfg = load_yaml(config_path)
    published_root = Path(cfg["submission"]["published_dir"])
    if not published_root.is_absolute():
        published_root = config_path.resolve().parent.parent / published_root
    repo_slug = os.environ.get("GITHUB_REPOSITORY", cfg["journal"].get("repository_slug", "l1Ha/AIResearch")).strip()
    portal_url = derive_portal_url(cfg, repo_slug)
    journal_title = cfg["journal"]["title"]
    journal_subtitle = cfg["journal"].get("subtitle", "Open Journal of Autonomous Scientific Discovery")

    papers_web_root = docs_dir / "papers"
    if papers_web_root.exists():
        shutil.rmtree(papers_web_root)
    papers_web_root.mkdir(parents=True, exist_ok=True)

    entries: list[dict[str, Any]] = []
    disc_counter: Counter[str] = Counter()
    auto_counter: Counter[str] = Counter()
    lic_counter: Counter[str] = Counter()
    fmt_counter: Counter[str] = Counter()
    ai_tier_counter: Counter[str] = Counter()
    retracted_count = 0

    if published_root.is_dir():
        for pub_dir in sorted(published_root.iterdir(), reverse=True):
            rec_file = pub_dir / "publication_record.json"
            if not pub_dir.is_dir() or not rec_file.is_file():
                continue

            rec = json.loads(rec_file.read_text(encoding="utf-8"))
            article_id = rec["article_id"]
            meta = rec["metadata"]
            review = rec["review"]

            target_web_dir = papers_web_root / article_id
            shutil.copytree(pub_dir, target_web_dir)

            paper_rel = str(meta.get("paper_file", "paper.md")).strip()
            paper_path = pub_dir / paper_rel
            paper_ext = paper_path.suffix.lower().lstrip(".") if paper_path.is_file() else "md"
            raw_corrections = [c for c in (rec.get("corrections") or []) if isinstance(c, dict)]
            latest_corr_sha = str(raw_corrections[-1].get("manuscript_sha256") or "").strip() if raw_corrections else ""
            manuscript_sha256 = (
                latest_corr_sha
                or rec.get("manuscript_sha256")
                or (compute_sha256(paper_path) if paper_path.is_file() else "")
            )
            effective_version = max(
                [int(rec.get("version", 1))] + [int(c.get("version", 1)) for c in raw_corrections if c.get("version")]
            )
            version_history = list(rec.get("version_history") or [])
            if not version_history and raw_corrections:
                version_history.append(
                    {
                        "version": 1,
                        "published_at": rec.get("published_at", ""),
                        "manuscript_sha256": rec.get("manuscript_sha256", ""),
                        "paper_file": paper_rel,
                        "changelog": "Initial publication",
                    }
                )
                for c in raw_corrections:
                    version_history.append(
                        {
                            "version": int(c.get("version", 2)),
                            "published_at": c.get("corrected_at", ""),
                            "manuscript_sha256": c.get("manuscript_sha256", ""),
                            "paper_file": paper_rel,
                            "changelog": c.get("summary", "Published correction"),
                        }
                    )
            try:
                manuscript_text = extract_manuscript_text(paper_path) if paper_path.is_file() else ""
            except Exception:
                manuscript_text = ""

            bib_rel = str(meta.get("bib_file", "")).strip()
            references_raw = (
                (pub_dir / bib_rel).read_text(encoding="utf-8-sig", errors="replace")
                if bib_rel and (pub_dir / bib_rel).is_file()
                else ""
            )
            bib_link_rel = f"papers/{article_id}/{bib_rel}" if (bib_rel and (pub_dir / bib_rel).is_file()) else ""

            att = meta.get("attachments") or {}
            code_url = str(att.get("code_url", "") if isinstance(att, dict) else rec.get("code_url", "")).strip()
            data_url = str(att.get("data_url", "") if isinstance(att, dict) else rec.get("data_url", "")).strip()
            metrics_url = str(att.get("metrics_url", "") if isinstance(att, dict) else "").strip()
            structured_data_url = str(att.get("structured_data_url", "") if isinstance(att, dict) else "").strip()
            schema_or_api_url = str(att.get("schema_or_api_url", "") if isinstance(att, dict) else "").strip()
            att_desc = str(att.get("description", "") if isinstance(att, dict) else "").strip()
            att_license = str(att.get("license", "") if isinstance(att, dict) else "").strip()

            cp = meta.get("copyright") or rec.get("copyright") or {}
            cp_holder = str(cp.get("holder", f"{dt.datetime.now(dt.timezone.utc).year} The Author(s)")).strip()
            paper_license = str(cp.get("paper_license", "CC-BY-NC-4.0")).strip()
            allow_ai_train = bool(cp.get("allow_commercial_ai_training", False))

            legacy_zip = rec.get("code_archive", "")
            auth_info = normalize_authors_and_contacts(meta)
            corr_email = auth_info["corresponding_email"] or str(rec.get("corresponding_email") or "").strip()
            corr_emails = auth_info["corresponding_emails"] or ([corr_email] if corr_email else [])

            att_audit = review.get("attachment_audit") or review.get("code_audit") or {}
            att_status = att_audit.get("status", "no_attachment")
            has_verified_link = bool(
                code_url or data_url or metrics_url or structured_data_url or schema_or_api_url or legacy_zip
            ) and att_status in {
                "link_verified",
                "link_provided",
                "passed",
            }
            ai_readiness = compute_ai_readiness(
                meta=meta,
                paper_format=paper_ext,
                has_bib=bool(references_raw.strip()),
                attachment_audit=att_audit if isinstance(att_audit, dict) else None,
            )

            status = str(rec.get("status", "published"))
            if status == "retracted":
                retracted_count += 1
            else:
                if meta.get("discipline"):
                    disc_counter[str(meta["discipline"])] += 1
                if meta.get("autonomy_level"):
                    auto_counter[str(meta["autonomy_level"])] += 1
                lic_counter[paper_license] += 1
                fmt_counter[paper_ext] += 1
                ai_tier_counter[str(ai_readiness.get("tier", "AI-Friendly"))] += 1

            landing_url = f"{portal_url}papers/{article_id}/index.html"
            citations = build_citations(
                article_id=article_id,
                meta=meta,
                pub_date=rec.get("published_date", dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")),
                journal_title=journal_title,
                cp_holder=cp_holder,
                paper_license=paper_license,
                landing_url=landing_url,
            )

            review_mode = review.get("review_mode") or (
                "heuristic_fallback" if "heuristic" in str(review.get("reviewer_model", "")).lower() else "llm"
            )

            rating_cfg = load_rating_config(config_path)
            rating_ledger = load_article_ratings_ledger(pub_dir)
            raw_ratings = rating_ledger.get("ratings") or []
            rating_summary = aggregate_ratings(
                raw_ratings,
                rating_cfg,
                rejected_attempts=int(rating_ledger.get("rejected_attempts", 0)),
            )
            public_reviews = [
                {
                    "display_name": str(r.get("display_name", "Reader")),
                    "score": float(r.get("score", 0.0)),
                    "subscores": r.get("subscores") or {},
                    "comment": str(r.get("comment", "")),
                    "trust_tier": str(r.get("trust_tier", "verified_regular")),
                    "trust_weight": float(r.get("trust_weight", 0.6)),
                    "source": str(r.get("source", "github")),
                    "updated_at": str(r.get("updated_at") or r.get("created_at") or ""),
                }
                for r in sorted(
                    raw_ratings,
                    key=lambda x: str(x.get("updated_at") or x.get("created_at") or ""),
                    reverse=True,
                )
            ]
            reader_ratings_payload = {
                **rating_summary,
                "reviews": public_reviews,
            }

            entry = {
                "article_id": article_id,
                "status": status,
                "version": effective_version,
                "version_history": version_history,
                "corrigenda": (rec.get("corrigenda") or []) + [
                    {
                        "date": c.get("corrected_at", ""),
                        "type": "correction",
                        "note": c.get("summary", ""),
                    }
                    for c in (rec.get("corrections") or [])
                    if isinstance(c, dict)
                ],
                "retraction": rec.get("retraction"),
                "published_date": rec.get("published_date", ""),
                "published_at": rec.get("published_at", ""),
                "updated_at": rec.get("updated_at") or rec.get("published_at", ""),
                "pr_number": rec.get("pr_number"),
                "title": meta.get("title", ""),
                "corresponding_email": corr_email,
                "corresponding_emails": corr_emails,
                "co_first_authors": auth_info["co_first_authors"],
                "funding": str(meta.get("funding") or "").strip(),
                "competing_interests": str(meta.get("competing_interests") or "").strip(),
                "acknowledgments": str(meta.get("acknowledgments") or "").strip(),
                "copyright": {
                    "holder": cp_holder,
                    "paper_license": paper_license,
                    "allow_commercial_ai_training": allow_ai_train,
                    "manuscript_sha256": manuscript_sha256,
                },
                "authors": auth_info["authors"],
                "autonomy_level": meta.get("autonomy_level", ""),
                "discipline": meta.get("discipline", ""),
                "keywords": meta.get("keywords", []),
                "abstract": str(meta.get("abstract", "")).strip(),
                "ai_disclosure": meta.get("ai_disclosure", {}),
                "overall_score": review.get("overall_score", 0.0),
                "review_tier": review.get("tier", "Standard"),
                "tier": review.get("tier", "Standard"),
                "rank": None,
                "rank_total": 0,
                "rank_percentile": None,
                "decision": review.get("decision", "Accept"),
                "review_mode": review_mode,
                "reviewer_model": review.get("reviewer_model", ""),
                "reviewed_at": review.get("reviewed_at", ""),
                "contribution_tier": review.get("contribution_tier", ""),
                "value_and_skepticism_audit": review.get("value_and_skepticism_audit", ""),
                "applied_caps": review.get("applied_caps", []),
                "dimension_scores": review.get("dimension_scores", {}),
                "review_summary": review.get("summary", ""),
                "ip_attribution_assessment": review.get("ip_attribution_assessment", ""),
                "code_audit_assessment": review.get("attachment_assessment") or review.get("code_audit_assessment", ""),
                "strengths": review.get("strengths", []),
                "major_issues": review.get("major_issues", []),
                "minor_issues": review.get("minor_issues", []),
                "questions_for_authors": review.get("questions_for_authors", []),
                "code_verified": has_verified_link,
                "ai_readiness": ai_readiness,
                "attachment_audit": att_audit,
                "attachment_description": att_desc,
                "code_license": att_license,
                "manuscript_format": paper_ext,
                "manuscript_text": manuscript_text,
                "references_bib": references_raw,
                "links": {
                    "landing_page": f"papers/{article_id}/index.html",
                    "ai_package": f"papers/{article_id}/ai_package.json",
                    "permalink": f"?paper={article_id}",
                    "manuscript": f"papers/{article_id}/{paper_rel}",
                    "references_bib": bib_link_rel,
                    "pdf": (
                        f"papers/{article_id}/{paper_rel}"
                        if paper_ext == "pdf"
                        else (f"papers/{article_id}/paper.pdf" if (pub_dir / "paper.pdf").is_file() else "")
                    ),
                    "docx": f"papers/{article_id}/{paper_rel}" if paper_ext == "docx" else "",
                    "code_url": code_url,
                    "data_url": data_url,
                    "metrics_url": metrics_url,
                    "structured_data_url": structured_data_url,
                    "schema_or_api_url": schema_or_api_url,
                    "code_zip": f"papers/{article_id}/{legacy_zip}" if legacy_zip else "",
                    "review_json": f"papers/{article_id}/publication_record.json",
                },
                "citation_bibtex": citations["bibtex"],
                "citations": citations,
                "reader_ratings": reader_ratings_payload,
                "usage_metrics": load_article_metrics(pub_dir, article_id=article_id),
            }

            entries.append(entry)

    # Apply catalog-wide dynamic 1:1 AI + Reader ranking (Top 1% -> Top, Top 20% -> Featured)
    rating_cfg_global = load_rating_config(config_path)
    usage_cfg_global = load_usage_metrics_config(config_path)
    sub_cfg_global = load_subscription_config(config_path)
    ranking_summary = apply_dynamic_ranking(
        entries,
        ranking_cfg=cfg.get("ranking") or {},
        prior_mean=float(rating_cfg_global.get("bayesian_prior_mean", 7.5)),
    )

    # Now render standalone Google Scholar landing pages & AI packages with dynamic Top/Featured tiers
    for entry in entries:
        target_web_dir = papers_web_root / entry["article_id"]
        landing_html = render_article_landing_html(
            entry,
            journal_title,
            portal_url,
            usage_cfg=usage_cfg_global,
            article_dir=target_web_dir,
        )
        (target_web_dir / "index.html").write_text(landing_html, encoding="utf-8")
        ai_pkg = build_article_ai_package(entry, portal_url, journal_title)
        (target_web_dir / "ai_package.json").write_text(
            json.dumps(ai_pkg, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    now_utc = dt.datetime.now(dt.timezone.utc)
    generated_at = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    generated_date = now_utc.strftime("%Y-%m-%d")

    total_views = sum(int((e.get("usage_metrics") or {}).get("views", 0) or 0) for e in entries)
    total_downloads = sum(int((e.get("usage_metrics") or {}).get("downloads", 0) or 0) for e in entries)

    catalog = {
        "journal": {
            "title": journal_title,
            "subtitle": journal_subtitle,
            "short_name": cfg["journal"]["short_name"],
            "id_prefix": cfg["journal"]["id_prefix"],
            "repository_slug": repo_slug,
            "portal_url": portal_url,
            "accept_threshold": cfg["scoring"]["accept_threshold"],
            "featured_threshold": cfg["scoring"]["featured_threshold"],
            "ranking": ranking_summary,
            "usage_metrics": {
                "enabled": bool(usage_cfg_global.get("enabled", True)),
                "provider": str(usage_cfg_global.get("provider") or "abacus"),
                "endpoint": str(usage_cfg_global.get("endpoint") or "https://abacus.jasoncameron.dev").rstrip("/"),
                "namespace": str(usage_cfg_global.get("namespace") or "l1ha-airesearch-v1"),
                "view_dedup_seconds": int(usage_cfg_global.get("view_dedup_seconds", 1800) or 1800),
                "download_dedup_seconds": int(usage_cfg_global.get("download_dedup_seconds", 120) or 120),
            },
            "subscriptions": {
                "enabled": bool(sub_cfg_global.get("enabled", True)),
                "subscribe_api_url": str(sub_cfg_global.get("subscribe_api_url") or "").strip().rstrip("/"),
                "buttondown_username": str(sub_cfg_global.get("buttondown_username") or "").strip(),
                "editorial_contact_email": str(sub_cfg_global.get("editorial_contact_email") or "").strip(),
                "require_double_opt_in": bool(sub_cfg_global.get("require_double_opt_in", True)),
                "default_language": str(sub_cfg_global.get("default_language") or "bilingual"),
                "default_frequency": str(sub_cfg_global.get("default_frequency") or "immediate"),
                "feed_url": f"{portal_url}feed.xml",
            },
            "stats": {
                "disciplines": dict(disc_counter),
                "autonomy_levels": dict(auto_counter),
                "licenses": dict(lic_counter),
                "formats": dict(fmt_counter),
                "ai_readiness_tiers": dict(ai_tier_counter),
                "retracted_count": retracted_count,
                "top_count": ranking_summary["top_count"],
                "featured_count": ranking_summary["featured_count"],
                "total_views": total_views,
                "total_downloads": total_downloads,
            },
        },
        "generated_at": generated_at,
        "total_papers": len(entries),
        "papers": entries,
    }

    data_dir = docs_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    out_json = data_dir / "papers.json"
    out_json.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")

    # Build lightweight web index (strips full manuscript_text & references_bib so initial portal
    # payload stays tiny and scales to 100+ papers; reader fetches individual manuscripts on demand).
    slim_entries = [
        {k: v for k, v in e.items() if k not in {"manuscript_text", "references_bib"}}
        for e in entries
    ]
    slim_catalog = {
        **catalog,
        "index_mode": "slim",
        "papers": slim_entries,
    }
    out_index_json = data_dir / "catalog_index.json"
    out_index_json.write_text(json.dumps(slim_catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    out_js = data_dir / "papers.js"
    out_js.write_text(
        "window.AIRESEARCH_CATALOG = "
        + json.dumps(slim_catalog, ensure_ascii=False, separators=(",", ":"))
        + ";\n",
        encoding="utf-8",
    )

    # Atom feed, Sitemap, and dynamic llms.txt
    (docs_dir / "feed.xml").write_text(
        build_atom_feed(entries, journal_title, journal_subtitle, portal_url, generated_at),
        encoding="utf-8",
    )
    (docs_dir / "sitemap.xml").write_text(
        build_sitemap_xml(entries, portal_url, generated_date),
        encoding="utf-8",
    )
    (docs_dir / "llms.txt").write_text(
        build_llms_txt(entries, repo_slug, portal_url, journal_title, journal_subtitle),
        encoding="utf-8",
    )

    print(
        f"[AIResearch Catalog] Indexed {len(entries)} paper(s) -> {out_json}, "
        f"landing pages, feed.xml, sitemap.xml & llms.txt"
    )
    return catalog


def main() -> int:
    parser = argparse.ArgumentParser(description="Build reader portal JSON catalog, SEO pages, Atom feed & sitemap.")
    parser.add_argument("--config", type=Path, default=Path("config/journal_config.yaml"))
    parser.add_argument("--docs-dir", type=Path, default=Path("docs"))
    args = parser.parse_args()

    build_catalog(args.config, args.docs_dir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
