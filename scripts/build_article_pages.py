#!/usr/bin/env python3
"""Render a static, cache-independent reading page for every published article.

Each `published/<ARTICLE_ID>/` folder is turned into `docs/papers/<ARTICLE_ID>/index.html`, so a
paper keeps a stable shareable URL (`papers/<ARTICLE_ID>/`) that does not depend on the
client-side catalog or on the 10-minute CDN cache of `data/papers.js`.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path

from yaml_util import load_yaml_file


def esc(text: object) -> str:
    return html.escape(str(text), quote=True)


def inline(text: str) -> str:
    """Escape, then apply the small inline subset used by the manuscripts."""
    text = esc(text)
    text = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", r'<img alt="\1" src="\2" loading="lazy">', text)
    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", r'<a href="\2">\1</a>', text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    return text


def render_markdown(md: str) -> str:
    """Minimal block renderer: headings, rules, images and paragraphs."""
    out: list[str] = []
    paragraph: list[str] = []

    def flush() -> None:
        if paragraph:
            out.append("<p>" + "<br>".join(inline(line) for line in paragraph) + "</p>")
            paragraph.clear()

    for raw in md.splitlines():
        line = raw.rstrip()
        if not line.strip():
            flush()
            continue
        if re.fullmatch(r"-{3,}", line.strip()):
            flush()
            out.append("<hr>")
            continue
        heading = re.match(r"^(#{1,4})\s+(.*)$", line)
        if heading:
            flush()
            level = len(heading.group(1))
            out.append(f"<h{level}>{inline(heading.group(2))}</h{level}>")
            continue
        if line.startswith(">"):
            flush()
            out.append("<blockquote>" + inline(line.lstrip("> ")) + "</blockquote>")
            continue
        if re.fullmatch(r"!\[[^\]]*\]\([^)]+\)", line.strip()):
            flush()
            out.append("<figure>" + inline(line.strip()) + "</figure>")
            continue
        paragraph.append(line)
    flush()
    return "\n".join(out)


def dimension_rows(record: dict) -> str:
    dims = (record.get("review") or {}).get("dimension_scores") or {}
    if not dims:
        return ""
    rows = []
    for key, d in dims.items():
        score = float(d.get("score", 0))
        rows.append(
            "<tr>"
            f"<td>{esc(d.get('label_zh', key))}</td>"
            f"<td>{int(round(float(d.get('weight', 0)) * 100))}%</td>"
            f"<td>{score:.1f}</td>"
            f"<td>{esc(d.get('rationale', ''))}</td>"
            "</tr>"
        )
    return (
        '<table class="review-table"><thead><tr><th>维度</th><th>权重</th><th>得分</th><th>评审依据</th></tr></thead>'
        "<tbody>" + "".join(rows) + "</tbody></table>"
    )


def build_page(article_dir: Path, docs_dir: Path, published_dir: Path) -> Path:
    article_id = article_dir.name
    meta = load_yaml_file(article_dir / "metadata.yaml")
    record_path = article_dir / "publication_record.json"
    record = json.loads(record_path.read_text(encoding="utf-8")) if record_path.is_file() else {}

    title = meta.get("title", article_id)
    authors = meta.get("authors") or []
    author_line = " · ".join(
        esc(a.get("name", "")) + (f"（{esc(a.get('affiliation'))}）" if a.get("affiliation") else "")
        for a in authors
        if isinstance(a, dict)
    )
    cp = meta.get("copyright") or {}
    review = record.get("review") or {}
    score = review.get("overall_score")
    decision = review.get("decision")
    tier = review.get("tier")
    corrections = record.get("corrections") or []
    correction_html = "".join(
        "<p><strong>校正版本：v" + esc(item.get("version", "")) + "（" + esc(item.get("corrected_at", "")) + "）</strong> "
        + esc(item.get("summary", ""))
        + "<br><strong>校正版 SHA-256：</strong><code>" + esc(item.get("manuscript_sha256", "")) + "</code></p>"
        for item in corrections
    )

    paper_file = meta.get("paper_file", "paper.md")
    manuscript_html = ""
    md_path = article_dir / paper_file
    if md_path.is_file() and md_path.suffix.lower() == ".md":
        manuscript_html = render_markdown(md_path.read_text(encoding="utf-8"))
    else:
        manuscript_html = f'<p><a href="{esc(paper_file)}">下载原稿（{esc(paper_file)}）</a></p>'

    attachments = meta.get("attachments") or {}
    links = []
    if attachments.get("code_url"):
        links.append(f'<a class="chip" href="{esc(attachments["code_url"])}" target="_blank" rel="noopener">代码附件</a>')
    if attachments.get("data_url"):
        links.append(f'<a class="chip" href="{esc(attachments["data_url"])}" target="_blank" rel="noopener">数据附件</a>')

    depth = len(article_dir.relative_to(published_dir).parts)
    css = "../" * (depth + 1) + "styles.css"

    page = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)} · AIResearch {esc(article_id)}</title>
<meta name="description" content="{esc((meta.get('abstract') or '')[:180])}">
<link rel="stylesheet" href="{css}">
<style>
  .article-wrap{{max-width:900px;margin:0 auto;padding:32px 20px 80px}}
  .article-head h1{{font-size:1.9rem;line-height:1.35;margin:8px 0 12px}}
  .chips{{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}}
  .chip{{display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(127,127,127,.14);font-size:.82rem;text-decoration:none;color:inherit}}
  .article-abstract{{background:rgba(127,127,127,.08);border-left:3px solid #4f7cff;padding:16px 18px;border-radius:8px;margin:22px 0}}
  .review-table{{width:100%;border-collapse:collapse;font-size:.88rem;margin:12px 0 24px}}
  .review-table th,.review-table td{{border-bottom:1px solid rgba(127,127,127,.25);padding:6px 8px;text-align:left;vertical-align:top}}
  .manuscript img{{max-width:100%;height:auto;display:block;margin:18px auto;border-radius:6px}}
  .manuscript h1{{font-size:1.6rem}} .manuscript h2{{margin-top:2em;border-bottom:1px solid rgba(127,127,127,.25);padding-bottom:.3em}}
  .manuscript table{{border-collapse:collapse}} .manuscript td,.manuscript th{{border:1px solid rgba(127,127,127,.3);padding:6px 8px}}
  .back{{display:inline-block;margin-bottom:18px;text-decoration:none}}
  footer.article-foot{{margin-top:56px;font-size:.82rem;opacity:.75;line-height:1.7}}
</style>
</head>
<body>
<main class="article-wrap">
  <a class="back" href="../../">← 返回 AIResearch 论文库</a>
  <header class="article-head">
    <div class="chips">
      <span class="chip">{esc(article_id)}</span>
      <span class="chip">{esc(meta.get('discipline', ''))}</span>
      <span class="chip">{esc(meta.get('autonomy_level', ''))}</span>
      {f'<span class="chip">综合评分 {float(score):.2f}</span>' if score is not None else ''}
      {f'<span class="chip">{esc(tier)}</span>' if tier else ''}
      {f'<span class="chip">{esc(decision)}</span>' if decision else ''}
    </div>
    <h1>{esc(title)}</h1>
    <p class="authors">{author_line}</p>
    <div class="chips">{''.join(links)}</div>
  </header>

  <section class="article-abstract">
    <h2>摘要</h2>
    <p>{esc(meta.get('abstract', ''))}</p>
    <p><a href="{esc(paper_file)}">下载原稿（{esc(paper_file)}）</a></p>
  </section>

  <section>
    <h2>同行评审与版权存证</h2>
    {dimension_rows(record)}
    <p><strong>审稿结论：</strong>{esc(review.get('summary', ''))}</p>
    <p><strong>著作权：</strong>© {esc(cp.get('holder', ''))} · {esc(cp.get('paper_license', ''))}（作者保留原始著作权）</p>
    <p><strong>首发 SHA-256：</strong><code>{esc(cp.get('manuscript_sha256', ''))}</code></p>
    {correction_html}
    <p><strong>人机分工：</strong>{esc((meta.get('ai_disclosure') or {}).get('human_intervention', ''))}</p>
  </section>

  <section class="reader-rating-box" data-reader-rating data-article-id="{esc(article_id)}" data-ratings-url="../../data/reader_ratings.json">
    <h2>读者评分</h2>
    <p>读取经审核的读者评分汇总……</p>
  </section>
  <script src="../../reader_ratings.js" defer></script>
  <article class="manuscript">
    {manuscript_html}
  </article>

  <footer class="article-foot">
    <p>本页由 AIResearch 出版流程静态生成，URL 稳定，可直接分享与引用。引用信息见 <a href="{esc(paper_file)}">原稿</a>。</p>
  </footer>
</main>
</body>
</html>
"""
    out_path = docs_dir / "papers" / article_id / "index.html"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(page, encoding="utf-8")
    return out_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Render static per-article reading pages for AIResearch.")
    parser.add_argument("--docs-dir", type=Path, default=Path("docs"))
    parser.add_argument("--published-dir", type=Path, default=Path("published"))
    args = parser.parse_args()

    if not args.published_dir.is_dir():
        print("No published/ directory; nothing to render.", file=sys.stderr)
        return 0

    count = 0
    for article_dir in sorted(args.published_dir.iterdir()):
        if not article_dir.is_dir() or not (article_dir / "metadata.yaml").is_file():
            continue
        out = build_page(article_dir, args.docs_dir, args.published_dir)
        print(f"static page: {out}")
        count += 1
    print(f"[AIResearch] rendered {count} static article page(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
