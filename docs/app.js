(function () {
  "use strict";

  let catalog = null;
  let allPapers = [];
  let currentPaperId = null;
  let currentTabId = "tab-manuscript";
  let currentLang = (() => {
    try {
      const qLang = new URLSearchParams(window.location.search).get("lang");
      if (qLang === "en" || qLang === "zh") {
        localStorage.setItem("airesearch_lang", qLang);
        return qLang;
      }
    } catch {
      // ignore
    }
    return localStorage.getItem("airesearch_lang") || "zh";
  })();
  let readerTheme = localStorage.getItem("airesearch_reader_theme") || "light";
  let readerFontSize = Number(localStorage.getItem("airesearch_reader_font") || "16.5");
  if (!Number.isFinite(readerFontSize) || readerFontSize < 13 || readerFontSize > 23) readerFontSize = 16.5;
  let readerTocHidden = localStorage.getItem("airesearch_reader_toc_hidden") === "1";
  let lastRenderedWithKatex = false;
  let ratingGatewayOnline = false;
  let ratingApiBase = "";

  const I18N = {
    zh: {
      subtitle: "面向人类与 AI 双读者 · 推荐 *.md / *.tex / *.pdf / *.docx 并鼓励提供 AI 可直读数据化链接（JSON/CSV/API）· 作者保留 100% 著作权 · 公开五维量化审稿",
      navSubmit: "📤 在线上传投稿",
      navVerify: "🔒 SHA-256 存证验真",
      navGuide: "🤖 AI 自动投稿",
      navRepo: "GitHub 主库",
      statTotal: "已录用发表论文",
      statAvg: "平均审稿综合得分",
      statCode: "附可核验代码/数据链接比例",
      statThreshold: "录用分数线 / 精选线",
      searchPlaceholder: "搜索论文标题、摘要、关键词、AI模型、SHA-256 或刊号 (按 / 快捷聚焦，如 AIR-2026-0001)...",
      codeOnly: "仅看附已核验代码/数据链接",
      aiDataOnly: "仅看含 AI 可直读数据 (AI-Native / JSON)",
      resetFilters: "重置筛选",
      tabManuscript: "📄 论文正文",
      tabReview: "🤖 AI 审稿",
      tabRatings: "⭐ 读者评分",
      tabCode: "⚖️ 版权与 AI 包",
      copyLink: "🔗 链接",
      copiedLink: "✓ 已复制",
      printPaper: "🖨️",
      readPaperBtn: "阅读论文 & 公开审稿意见",
      ratePaperBtn: "⭐ 读者评分",
      ipCertBtn: "⚖️ 版权与 AI 数据包",
      downloadOrig: "📥 下载原稿",
      codeLinkBtn: "🔗 代码附件链接",
      dataLinkBtn: "📊 数据附件链接",
      metricsLinkBtn: "📈 AI 指标直链",
      aiPkgBtn: "🤖 ai_package.json",
      noMatch: "未找到符合当前筛选条件的已发表论文。",
      overallLabel: "AI 审稿综合评分",
      publishedOn: "发表于",
      reviewerStamp: "审阅模型",
      featuredBadge: "★ 精选论文 (Featured)",
      verifiedBadge: "✓ 附已核验代码/数据链接",
      retractedBadge: "⚠️ 已撤稿 (RETRACTED)",
      countTpl: (shown, total) => `显示 ${shown} / ${total} 篇`,
    },
    en: {
      subtitle: "Dual-audience open journal for Humans & AI Agents (*.md / *.tex / *.pdf / *.docx + machine-readable JSON/CSV/API data links) · 100% Author-Retained Copyright · SHA-256 Priority Proof",
      navSubmit: "📤 Submit Paper",
      navVerify: "🔒 Verify SHA-256",
      navGuide: "🤖 Agent Protocol",
      navRepo: "GitHub Repo",
      statTotal: "Published Articles",
      statAvg: "Mean Review Score",
      statCode: "Verified Code/Data Rate",
      statThreshold: "Accept / Featured Cutoffs",
      searchPlaceholder: "Search title, abstract, keywords, AI model, SHA-256, or ID (press / to focus, e.g. AIR-2026-0001)...",
      codeOnly: "Verified code/data links only",
      aiDataOnly: "AI-readable data only (AI-Native / JSON)",
      resetFilters: "Reset Filters",
      tabManuscript: "📄 Manuscript",
      tabReview: "🤖 AI Review",
      tabRatings: "⭐ Ratings",
      tabCode: "⚖️ IP & AI Pack",
      copyLink: "🔗 Link",
      copiedLink: "✓ Copied",
      printPaper: "🖨️",
      readPaperBtn: "Read Paper & Peer Review",
      ratePaperBtn: "⭐ Rate Paper",
      ipCertBtn: "⚖️ IP & AI Package",
      downloadOrig: "📥 Download",
      codeLinkBtn: "🔗 Code Link",
      dataLinkBtn: "📊 Data Link",
      metricsLinkBtn: "📈 Metrics Data",
      aiPkgBtn: "🤖 ai_package.json",
      noMatch: "No published articles match your current filter criteria.",
      overallLabel: "AI Peer-Review Score",
      publishedOn: "Published",
      reviewerStamp: "Reviewer",
      featuredBadge: "★ Featured",
      verifiedBadge: "✓ Verified Code/Data Link",
      retractedBadge: "⚠️ RETRACTED",
      countTpl: (shown, total) => `Showing ${shown} / ${total}`,
    },
  };

  const LICENSE_EXPLAIN = {
    "CC-BY-4.0": "知识共享 署名 4.0 国际（允许分享与演绎，但必须完整保留原作者署名与 AIResearch 刊号）",
    "CC-BY-NC-4.0": "署名-非商业性使用 4.0（允许非商业学术传播，严禁未经作者书面许可的任何商业用途）",
    "CC-BY-NC-ND-4.0": "署名-非商业-禁止演绎 4.0（严禁商业用途，且严禁未经授权修改、翻译洗稿或篡改原文）",
    "All-Rights-Reserved-Academic-View": "作者保留全部著作权（仅授权 AIResearch 在线展示与读者标准学术引用，禁止未授权全文转载）",
  };

  function t(key) {
    return (I18N[currentLang] || I18N.zh)[key] || I18N.zh[key] || key;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isSafeHref(url) {
    const s = String(url || "").trim();
    return /^(https?:\/\/|mailto:|papers\/|\?)/i.test(s);
  }

  function formatLatexExpr(expr) {
    let s = expr;
    // Handle \frac / \tfrac / \dfrac (non-nested) and \sqrt{a}
    s = s.replace(/\\(?:t|d)?frac\{([^{}]+)\}\{([^{}]+)\}/g, '<span class="math-frac"><span>$1</span><span>$2</span></span>');
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|boldsymbol)\{([^{}]+)\}/g, "$1");
    s = s.replace(/\\mathcal\{([^{}]+)\}/g, "<em>$1</em>");
    s = s.replace(/\\left|\\right/g, "");
    s = s.replace(/\\\|/g, "‖");
    const symMap = [
      [/\\alpha/g, "α"], [/\\beta/g, "β"], [/\\gamma/g, "γ"], [/\\delta/g, "δ"],
      [/\\epsilon/g, "ε"], [/\\varepsilon/g, "ε"], [/\\zeta/g, "ζ"], [/\\eta/g, "η"],
      [/\\theta/g, "θ"], [/\\vartheta/g, "ϑ"], [/\\kappa/g, "κ"], [/\\lambda/g, "λ"],
      [/\\mu/g, "μ"], [/\\nu/g, "ν"], [/\\xi/g, "ξ"], [/\\pi/g, "π"],
      [/\\rho/g, "ρ"], [/\\sigma/g, "σ"], [/\\tau/g, "τ"], [/\\phi/g, "φ"],
      [/\\varphi/g, "φ"], [/\\chi/g, "χ"], [/\\psi/g, "ψ"], [/\\omega/g, "ω"],
      [/\\Gamma/g, "Γ"], [/\\Delta/g, "Δ"], [/\\Theta/g, "Θ"], [/\\Lambda/g, "Λ"],
      [/\\Sigma/g, "Σ"], [/\\Phi/g, "Φ"], [/\\Psi/g, "Ψ"], [/\\Omega/g, "Ω"],
      [/\\infty/g, "∞"], [/\\times/g, "×"], [/\\cdot/g, "·"], [/\\pm/g, "±"],
      [/\\leq/g, "≤"], [/\\le\b/g, "≤"], [/\\geq/g, "≥"], [/\\ge\b/g, "≥"],
      [/\\neq/g, "≠"], [/\\approx/g, "≈"], [/\\equiv/g, "≡"], [/\\sim/g, "∼"],
      [/\\in\b/g, "∈"], [/\\notin/g, "∉"], [/\\subset/g, "⊂"], [/\\forall/g, "∀"],
      [/\\exists/g, "∃"], [/\\partial/g, "∂"], [/\\nabla/g, "∇"], [/\\sum/g, "∑"],
      [/\\prod/g, "∏"], [/\\int/g, "∫"], [/\\to\b/g, "→"], [/\\rightarrow/g, "→"],
      [/\\leftarrow/g, "←"], [/\\implies/g, "⇒"], [/\\iff/g, "⇔"],
      [/\\ldots|\\dots|\\cdots/g, "…"], [/\\quad|\\qquad/g, "  "], [/\\,/g, " "],
    ];
    for (const [rx, rep] of symMap) {
      s = s.replace(rx, rep);
    }
    s = s.replace(/\^\{([^{}]+)\}/g, "<sup>$1</sup>");
    s = s.replace(/\^([0-9a-zA-Z+\-*])/g, "<sup>$1</sup>");
    s = s.replace(/_\{([^{}]+)\}/g, "<sub>$1</sub>");
    s = s.replace(/_([0-9a-zA-Z+\-*])/g, "<sub>$1</sub>");
    return s;
  }

  function renderMathExpr(rawExpr, displayMode = false) {
    const clean = String(rawExpr || "").trim();
    if (!clean) return "";
    if (window.katex && typeof window.katex.renderToString === "function") {
      try {
        // KaTeX forbids attaching ^/_ directly to spacing primitives (e.g. X\,^2\Sigma_u^+ or 2\,^3S_1)
        const katexSafe = clean.replace(/(\\[,:;!]|\\q?quad)\s*([_^])/g, "$1{}$2");
        return window.katex.renderToString(katexSafe, {
          displayMode,
          throwOnError: false,
          strict: "ignore",
          trust: false,
        });
      } catch {
        // fall through to offline renderer
      }
    }
    const htmlFallback = formatLatexExpr(escapeHtml(clean));
    return displayMode ? htmlFallback : `<span class="math-inline"><em>${htmlFallback}</em></span>`;
  }

  function resolveAsset(src, articleId) {
    const raw = String(src || "").trim();
    if (!raw || /^(https?:|data:|\/)/i.test(raw) || !articleId) return raw;
    return `papers/${articleId}/${raw.replace(/^\.\//, "")}`;
  }

  function formatInline(text, articleId) {
    // 1. Protect inline code spans first so `$...$` or `*` inside code are untouched
    const codeTokens = [];
    let raw = String(text ?? "").replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeTokens.length;
      codeTokens.push(`<code>${escapeHtml(code)}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    // 2. Protect inline LaTeX math BEFORE HTML escaping so `<`, `>`, `&`, `'` render faithfully in KaTeX
    const mathTokens = [];
    raw = raw.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_, expr) => {
      const idx = mathTokens.length;
      mathTokens.push(renderMathExpr(expr, false));
      return `\u0000MATH${idx}\u0000`;
    });

    // 2b. Protect escaped Markdown asterisks (e.g. `He\*`) so they render as literal `*` without breaking italics
    raw = raw.replace(/\\\*/g, "\u0000AST\u0000");

    let s = escapeHtml(raw);
    // 3. Inline manuscript images ![alt](src) — eager load so printing never drops below-the-fold figures
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
      const url = resolveAsset(src, articleId);
      return `<img class="manuscript-figure" alt="${alt}" src="${url}" />`;
    });
    // 4. Markdown links [label](url) — protect them from bare-URL auto-linking
    const linkTokens = [];
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
      if (isSafeHref(href)) {
        const idx = linkTokens.length;
        linkTokens.push(`<a href="${href}" target="_blank" rel="noopener">${label}</a>`);
        return `\u0000LINK${idx}\u0000`;
      }
      return label;
    });
    // 4b. Auto-link bare http(s) URLs (trimming trailing punctuation like `.` or `)`)
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)\]]+)/g, (_, pre, url) => {
      const cleanUrl = url.replace(/[.,;:!?]+$/, "");
      const trail = url.slice(cleanUrl.length);
      const idx = linkTokens.length;
      linkTokens.push(`<a href="${cleanUrl}" target="_blank" rel="noopener">${cleanUrl}</a>`);
      return `${pre}\u0000LINK${idx}\u0000${trail}`;
    });
    // 5. Citations [@key]
    s = s.replace(/\[@([^\]]+)\]/g, '<span class="badge badge-id">[$1]</span>');
    // 6. Bold and italic
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    // 7. Restore protected spans
    s = s.replace(/\u0000AST\u0000/g, "*");
    s = s.replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => linkTokens[Number(idx)] || "");
    s = s.replace(/\u0000MATH(\d+)\u0000/g, (_, idx) => mathTokens[Number(idx)] || "");
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)] || "");
    return s;
  }

  function renderMarkdown(md, articleId, options = {}) {
    if (!md) return "<p><em>暂无正文文本预览，请点击上方原文档按钮查看或下载。</em></p>";
    const stripTitleText = String(options.stripDuplicateTitle || "").trim().toLowerCase();
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;
    let firstHeadingChecked = false;
    let secCounter = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith("```")) {
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(escapeHtml(lines[i]));
          i++;
        }
        i++;
        out.push(`<pre><code>${codeLines.join("\n")}</code></pre>`);
        continue;
      }

      if (trimmed.startsWith("$$")) {
        const mathLines = [];
        if (trimmed !== "$$" && trimmed.endsWith("$$") && trimmed.length > 4) {
          mathLines.push(trimmed.slice(2, -2));
          i++;
        } else {
          i++;
          while (i < lines.length && !lines[i].trim().startsWith("$$")) {
            mathLines.push(lines[i]);
            i++;
          }
          i++;
        }
        out.push(`<div class="math-block">${renderMathExpr(mathLines.join("\n"), true)}</div>`);
        continue;
      }

      if (/^([-*_]){3,}$/.test(trimmed)) {
        out.push("<hr />");
        i++;
        continue;
      }

      if (trimmed.startsWith("> ")) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          qLines.push(formatInline(lines[i].trim().replace(/^>\s?/, ""), articleId));
          i++;
        }
        out.push(`<blockquote>${qLines.join("<br />")}</blockquote>`);
        continue;
      }

      if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[i + 1])) {
        const parseRow = (r) =>
          r
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => formatInline(c.trim(), articleId));
        const headers = parseRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
          rows.push(parseRow(lines[i]));
          i++;
        }
        out.push(
          `<div class="table-scroll-wrap"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
            .join("")}</tbody></table></div>`
        );
        continue;
      }

      const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const hText = hMatch[2].trim();
        if (!firstHeadingChecked) {
          firstHeadingChecked = true;
          // Skip redundant top H1 that duplicates the hero paper title
          if (level === 1 && stripTitleText && hText.toLowerCase() === stripTitleText) {
            i++;
            continue;
          }
        }
        const idAttr = level === 2 || level === 3 ? ` id="sec-${++secCounter}"` : "";
        out.push(`<h${level}${idAttr}>${formatInline(hText, articleId)}</h${level}>`);
        i++;
        continue;
      }

      if (/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(line)) {
        const imgHtml = formatInline(line.trim(), articleId);
        // Bind an immediately following **Figure N.** / **图 N** / *Figure N* caption inside the SAME <figure>
        // so figures and their captions NEVER split across printed page breaks!
        let nextIdx = i + 1;
        while (nextIdx < lines.length && lines[nextIdx].trim() === "") nextIdx++;
        let capHtml = "";
        if (nextIdx < lines.length && /^\s*(?:\*\*|\*)?(?:Figure|Fig\.?|图)\s*\d+/i.test(lines[nextIdx])) {
          const capLines = [];
          let j = nextIdx;
          while (
            j < lines.length &&
            lines[j].trim() !== "" &&
            !lines[j].trim().startsWith("#") &&
            !/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(lines[j])
          ) {
            capLines.push(formatInline(lines[j].trim(), articleId));
            j++;
          }
          capHtml = `<figcaption style="font-size:0.88em;line-height:1.55;color:var(--reader-ink-secondary, #4a5568);margin-top:8px;text-align:left">${capLines.join(" ")}</figcaption>`;
          i = j;
        } else {
          i++;
        }
        out.push(`<figure class="manuscript-figure-wrap">${imgHtml}${capHtml}</figure>`);
        continue;
      }

      if (/^\s*[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(`<li>${formatInline(lines[i].replace(/^\s*[-*]\s+/, ""), articleId)}</li>`);
          i++;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${formatInline(lines[i].replace(/^\s*\d+\.\s+/, ""), articleId)}</li>`);
          i++;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      if (trimmed === "") {
        i++;
        continue;
      }

      const pLines = [];
      const rawFirstTrimmed = lines[i].trim();
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !lines[i].trim().startsWith("#") &&
        !lines[i].trim().startsWith("```") &&
        !lines[i].trim().startsWith("$$") &&
        !lines[i].trim().startsWith("> ") &&
        !/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(lines[i]) &&
        !/^\s*[-*]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i])
      ) {
        pLines.push(formatInline(lines[i].trim(), articleId));
        i++;
      }
      const isTableCaption = /^\*\*(?:Table|表)\s*\d+/i.test(rawFirstTrimmed);
      out.push(`<p${isTableCaption ? ' class="table-caption-p"' : ""}>${pLines.join(" ")}</p>`);
    }
    return out.join("\n");
  }

  function formatTexInline(text) {
    const mathTokens = [];
    let raw = String(text ?? "").replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_, expr) => {
      const idx = mathTokens.length;
      mathTokens.push(renderMathExpr(expr, false));
      return `\u0000TMATH${idx}\u0000`;
    });
    let s = escapeHtml(raw);
    s = s.replace(/\\textbf\{([^{}]+)\}/g, "<strong>$1</strong>");
    s = s.replace(/\\(?:emph|textit)\{([^{}]+)\}/g, "<em>$1</em>");
    s = s.replace(/\\texttt\{([^{}]+)\}/g, "<code>$1</code>");
    s = s.replace(/\\cite\w*(?:\[[^\]]*\])?\{([^}]+)\}/g, '<span class="badge badge-id">[$1]</span>');
    s = s.replace(/\\href\{(https?:\/\/[^}]+)\}\{([^}]+)\}/g, '<a href="$1" target="_blank" rel="noopener">$2</a>');
    s = s.replace(/\\url\{(https?:\/\/[^}]+)\}/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\\ref\{([^}]+)\}/g, "[$1]");
    s = s.replace(/\\eqref\{([^}]+)\}/g, "($1)");
    s = s.replace(/\u0000TMATH(\d+)\u0000/g, (_, idx) => mathTokens[Number(idx)] || "");
    return s;
  }

  function renderLatex(tex, articleId) {
    if (!tex) return "<p><em>暂无 LaTeX 源码预览，请点击上方原稿按钮下载 .tex 文件。</em></p>";
    let body = String(tex).replace(/\r\n/g, "\n").replace(/(?<!\\)%[^\n]*/g, "");
    const mDoc = body.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
    if (mDoc) body = mDoc[1];
    body = body
      .replace(/\\(?:maketitle|tableofcontents|newpage|clearpage)\b/g, "")
      .replace(/\\(?:label|bibliographystyle|bibliography)\{[^}]*\}/g, "")
      .replace(/(\\(?:section|subsection|subsubsection)\*?\{[^}]+\})/g, "\n\n$1\n\n")
      .replace(/(\\begin\{(?:figure\*?|table\*?|abstract|itemize|enumerate)\}(?:\[[^\]]*\])?)/g, "\n\n$1")
      .replace(/(\\end\{(?:figure\*?|table\*?|abstract|itemize|enumerate)\})/g, "$1\n\n");

    const out = [];
    let secCounter = 0;
    const chunks = body.split(
      /(\\begin\{(?:equation|align|gather|multline|eqnarray)\*?\}[\s\S]*?\\end\{(?:equation|align|gather|multline|eqnarray)\*?\}|\\\[[\s\S]*?\\\]|\\begin\{tabular\}[\s\S]*?\\end\{tabular\})/
    );

    chunks.forEach((chunk) => {
      const c = chunk.trim();
      if (!c) return;
      if (/^\\(?:begin\{(?:equation|align|gather|multline|eqnarray)|\[)/.test(c)) {
        const inner = c.replace(/^\\begin\{[^}]+\}|\\end\{[^}]+\}$|^\\\[|\\\]$/g, "").trim();
        out.push(`<div class="math-block">${renderMathExpr(inner, true)}</div>`);
        return;
      }
      if (c.startsWith("\\begin{tabular}")) {
        const inner = c
          .replace(/^\\begin\{tabular\}\{[^}]*\}/, "")
          .replace(/\\end\{tabular\}$/, "")
          .replace(/\\(?:toprule|midrule|bottomrule|hline)\b/g, "")
          .trim();
        const rows = inner
          .split(/\\\\/)
          .map((r) => r.trim())
          .filter(Boolean)
          .map((r) => r.split("&").map((cell) => formatTexInline(cell.trim())));
        if (rows.length > 0) {
          out.push(
            `<div class="table-scroll-wrap"><table><thead><tr>${rows[0].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
              .slice(1)
              .map((r) => `<tr>${r.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
              .join("")}</tbody></table></div>`
          );
        }
        return;
      }

      c.split(/\n\s*\n+/).forEach((para) => {
        const p = para.trim();
        if (!p) return;
        const mSec = p.match(/^\\(section|subsection|subsubsection)\*?\{([^}]+)\}([\s\S]*)$/);
        if (mSec) {
          const lvl = mSec[1] === "section" ? 2 : mSec[1] === "subsection" ? 3 : 4;
          const idAttr = lvl === 2 || lvl === 3 ? ` id="sec-${++secCounter}"` : "";
          out.push(`<h${lvl}${idAttr}>${formatTexInline(mSec[2])}</h${lvl}>`);
          if (mSec[3].trim()) out.push(`<p>${formatTexInline(mSec[3].trim())}</p>`);
          return;
        }
        const mImg = p.match(/\\includegraphics(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}/);
        if (mImg) {
          const src = mImg[1].trim();
          const url = resolveAsset(src, articleId);
          const mCap = p.match(/\\caption\{([^}]+)\}/);
          const cap = mCap ? `<figcaption style="text-align:left;font-size:0.88em;color:var(--reader-ink-secondary, #4a5568);margin-top:8px">${formatTexInline(mCap[1])}</figcaption>` : "";
          if (/\.(png|jpg|jpeg|svg|webp|gif)$/i.test(src)) {
            out.push(`<figure class="manuscript-figure-wrap"><img class="manuscript-figure" src="${escapeHtml(url)}" alt="${escapeHtml(src)}" />${cap}</figure>`);
          } else {
            out.push(`<p><a href="${escapeHtml(url)}" target="_blank" rel="noopener">📎 查看插图文件 (${escapeHtml(src)})</a> ${cap}</p>`);
          }
          return;
        }
        if (/\\begin\{(?:itemize|enumerate)\}/.test(p)) {
          const tag = p.includes("\\begin{enumerate}") ? "ol" : "ul";
          const items = p
            .replace(/\\begin\{(?:itemize|enumerate)\}|\\end\{(?:itemize|enumerate)\}/g, "")
            .split(/\\item\b/)
            .map((x) => x.trim())
            .filter(Boolean);
          if (items.length > 0) {
            out.push(`<${tag}>${items.map((it) => `<li>${formatTexInline(it)}</li>`).join("")}</${tag}>`);
            return;
          }
        }
        const cleaned = p
          .replace(/\\begin\{(?:abstract|figure\*?|table\*?|center)\}(?:\[[^\]]*\])?|\\end\{(?:abstract|figure\*?|table\*?|center)\}/g, "")
          .trim();
        if (cleaned) out.push(`<p>${formatTexInline(cleaned)}</p>`);
      });
    });

    out.push(
      `<details class="print-hide-bib" style="margin-top:18px"><summary style="cursor:pointer;color:var(--reader-accent);font-weight:600">📜 展开查看完整 LaTeX 源码 (.tex)</summary><pre class="code-box" style="max-height:460px;overflow:auto">${escapeHtml(
        tex
      )}</pre></details>`
    );
    return out.join("\n");
  }

  function renderRadarSvg(dims) {
    const keys = Object.keys(dims || {});
    if (keys.length < 3) return "";
    const cx = 140;
    const cy = 128;
    const maxR = 82;
    const n = keys.length;

    const pt = (idx, ratio) => {
      const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
      return [cx + Math.cos(ang) * maxR * ratio, cy + Math.sin(ang) * maxR * ratio];
    };

    const rings = [0.25, 0.5, 0.75, 1.0]
      .map((r) => {
        const coords = keys.map((_, idx) => pt(idx, r).map((v) => v.toFixed(1)).join(",")).join(" ");
        return `<polygon points="${coords}" fill="none" stroke="#dbe3f0" stroke-width="1" />`;
      })
      .join("");

    const axes = keys
      .map((_, idx) => {
        const [x, y] = pt(idx, 1.0);
        return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#dbe3f0" stroke-width="1" />`;
      })
      .join("");

    const dataPts = keys.map((k, idx) => pt(idx, Math.max(0.05, Math.min(1, Number(dims[k].score || 0) / 10))));
    const polyCoords = dataPts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ");
    const dots = dataPts
      .map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="#1a4b8c" stroke="#ffffff" stroke-width="1.5" />`)
      .join("");

    const labels = keys
      .map((k, idx) => {
        const [x, y] = pt(idx, 1.24);
        const label = currentLang === "en" ? dims[k].label_en || k : dims[k].label_zh || k;
        const shortLabel = label.length > 10 ? label.slice(0, 10) : label;
        const scoreStr = Number(dims[k].score || 0).toFixed(1);
        return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="10.5" fill="#2d3748" font-weight="600">${escapeHtml(shortLabel)} (${scoreStr})</text>`;
      })
      .join("");

    return `
      <svg class="radar-svg" viewBox="0 0 280 256" width="280" height="256" role="img" aria-label="Five-dimension peer review radar chart">
        ${rings}
        ${axes}
        <polygon points="${polyCoords}" fill="rgba(26, 75, 140, 0.2)" stroke="#1a4b8c" stroke-width="2" />
        ${dots}
        ${labels}
      </svg>`;
  }

  async function computeSha256Hex(file) {
    const buf = await file.arrayBuffer();
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error("Web Crypto API (SHA-256) is unavailable in this browser context.");
    }
    const hashBuf = await window.crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function formatAuthors(authors, corrEmail, cpHolder, corrEmails) {
    const base =
      !Array.isArray(authors) || authors.length === 0
        ? "Unknown"
        : authors
            .map((a) => {
              const marks = `${a.equal_contribution ? '<sup title="共同第一作者 / Co-First">†</sup>' : ""}${
                a.corresponding ? '<sup title="通讯/共同通讯作者 / Corresponding">*</sup>' : ""
              }`;
              const modelTag = a.model ? ` [${escapeHtml(a.model)}]` : "";
              const orcidTag = a.orcid
                ? ` <a class="orcid-pill" href="https://orcid.org/${escapeHtml(a.orcid)}" target="_blank" rel="noopener" title="ORCID: ${escapeHtml(
                    a.orcid
                  )}">iD</a>`
                : "";
              return `${escapeHtml(a.name)}${marks}${modelTag}${orcidTag}`;
            })
            .join(" · ");
    const parts = [base];
    const allCorr = Array.isArray(corrEmails) && corrEmails.length > 0 ? corrEmails : corrEmail ? [corrEmail] : [];
    if (allCorr.length > 0) {
      const links = allCorr
        .map(
          (em) =>
            `<a href="mailto:${escapeHtml(em)}" style="color:var(--accent);text-decoration:none">${escapeHtml(em)}</a>`
        )
        .join(", ");
      parts.push(`✉️ ${links}`);
    }
    if (cpHolder) {
      parts.push(`© ${escapeHtml(cpHolder)}`);
    }
    return parts.join(" · ");
  }

  function applyLanguage() {
    document.documentElement.lang = currentLang === "en" ? "en" : "zh-CN";
    document.getElementById("btn-lang-toggle").textContent = currentLang === "en" ? "中文" : "EN";
    document.getElementById("masthead-subtitle").textContent = t("subtitle");
    document.getElementById("nav-submit-btn").textContent = t("navSubmit");
    document.getElementById("btn-verify-tool").textContent = t("navVerify");
    document.getElementById("btn-submit-guide").textContent = t("navGuide");
    document.getElementById("repo-link").textContent = t("navRepo");
    document.getElementById("lbl-stat-total").textContent = t("statTotal");
    document.getElementById("lbl-stat-avg").textContent = t("statAvg");
    document.getElementById("lbl-stat-code").textContent = t("statCode");
    document.getElementById("lbl-stat-threshold").textContent = t("statThreshold");
    document.getElementById("search-input").placeholder = t("searchPlaceholder");
    document.getElementById("lbl-code-only").textContent = t("codeOnly");
    const aiDataLbl = document.getElementById("lbl-ai-data-only");
    if (aiDataLbl) aiDataLbl.textContent = t("aiDataOnly");
    document.getElementById("btn-reset-filters").textContent = t("resetFilters");
    document.getElementById("tab-btn-manuscript").textContent = t("tabManuscript");
    document.getElementById("tab-btn-review").textContent = t("tabReview");
    document.getElementById("tab-btn-ratings").textContent = t("tabRatings");
    document.getElementById("tab-btn-code").textContent = t("tabCode");
    document.getElementById("btn-copy-permalink").textContent = t("copyLink");
    document.getElementById("btn-print-paper").textContent = t("printPaper");
    renderPapersList();
    if (currentPaperId && !document.getElementById("paper-modal").classList.contains("hidden")) {
      openPaperModal(currentPaperId, currentTabId, false);
    }
  }

  function renderStats(papers, journalMeta) {
    const active = papers.filter((p) => p.status !== "retracted");
    document.getElementById("stat-total").textContent = String(active.length);
    if (active.length > 0) {
      const avg = active.reduce((acc, p) => acc + Number(p.overall_score || 0), 0) / active.length;
      const verifiedCount = active.filter((p) => p.code_verified).length;
      document.getElementById("stat-avg-score").textContent = `${avg.toFixed(2)} / 10`;
      document.getElementById("stat-code-rate").textContent = `${Math.round((verifiedCount / active.length) * 100)}%`;
    }
    if (journalMeta) {
      document.getElementById("stat-threshold").textContent = `${journalMeta.accept_threshold} / ${journalMeta.featured_threshold}`;
    }
  }

  function populateDisciplineFilter(papers) {
    const select = document.getElementById("filter-discipline");
    const disciplines = Array.from(new Set(papers.map((p) => p.discipline).filter(Boolean))).sort();
    disciplines.forEach((d) => {
      const opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      select.appendChild(opt);
    });
  }

  function buildAttachmentButtons(p) {
    const btns = [];
    const fmt = (p.manuscript_format || "md").toLowerCase();
    if (p.links?.manuscript) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.manuscript)}" target="_blank" rel="noopener" download>${t("downloadOrig")} (.${escapeHtml(fmt)})</a>`
      );
    }
    if (p.links?.code_url) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">${t("codeLinkBtn")}</a>`
      );
    }
    if (p.links?.metrics_url) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.metrics_url)}" target="_blank" rel="noopener">${t("metricsLinkBtn")}</a>`
      );
    } else if (p.links?.data_url) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">${t("dataLinkBtn")}</a>`
      );
    }
    if (p.links?.ai_package) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.ai_package)}" target="_blank" rel="noopener" title="Zero-HTML JSON manifest for AI Agents">${t("aiPkgBtn")}</a>`
      );
    }
    return btns.join("");
  }

  function renderPapersList() {
    const q = document.getElementById("search-input").value.trim().toLowerCase();
    const disc = document.getElementById("filter-discipline").value;
    const auto = document.getElementById("filter-autonomy").value;
    const lic = document.getElementById("filter-license").value;
    const fmt = document.getElementById("filter-format").value;
    const tier = document.getElementById("filter-tier").value;
    const sortBy = document.getElementById("sort-by").value;
    const codeOnly = document.getElementById("filter-code-only").checked;
    const aiDataOnly = Boolean(document.getElementById("filter-ai-data-only")?.checked);

    const hasActiveFilters = Boolean(
      q || disc !== "ALL" || auto !== "ALL" || lic !== "ALL" || fmt !== "ALL" || tier !== "ALL" || codeOnly || aiDataOnly
    );
    document.getElementById("btn-reset-filters").classList.toggle("hidden", !hasActiveFilters);

    let filtered = allPapers.filter((p) => {
      if (disc !== "ALL" && p.discipline !== disc) return false;
      if (auto !== "ALL" && p.autonomy_level !== auto) return false;
      if (lic !== "ALL" && (p.copyright?.paper_license || "") !== lic) return false;
      if (fmt !== "ALL" && (p.manuscript_format || "md").toLowerCase() !== fmt) return false;
      if (tier === "FEATURED" && p.tier !== "Featured") return false;
      if (codeOnly && !p.code_verified) return false;
      if (aiDataOnly && !(p.ai_readiness?.tier === "AI-Native" || p.ai_readiness?.has_machine_data_link)) return false;
      if (q) {
        const hay = [
          p.article_id,
          p.title,
          p.abstract,
          p.discipline,
          p.corresponding_email || "",
          p.copyright?.manuscript_sha256 || "",
          p.copyright?.holder || "",
          ...(p.keywords || []),
          ...(p.authors || []).map((a) => `${a.name} ${a.model || ""}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === "reader_desc") {
        // Rank established (>=3 ratings) papers above provisional (<3) ones, then by protected Bayesian score
        const ca = Number(a.reader_ratings?.count || 0) >= Number(a.reader_ratings?.min_votes_for_established || 3) ? 1 : 0;
        const cb = Number(b.reader_ratings?.count || 0) >= Number(b.reader_ratings?.min_votes_for_established || 3) ? 1 : 0;
        if (cb !== ca) return cb - ca;
        const ra = Number(a.reader_ratings?.protected_score ?? -1);
        const rb = Number(b.reader_ratings?.protected_score ?? -1);
        return rb - ra || b.overall_score - a.overall_score;
      }
      if (sortBy === "date_desc") {
        return String(b.published_at).localeCompare(String(a.published_at));
      }
      if (sortBy === "repro_desc") {
        const ra = a.dimension_scores?.reproducibility?.score || 0;
        const rb = b.dimension_scores?.reproducibility?.score || 0;
        return rb - ra || b.overall_score - a.overall_score;
      }
      return b.overall_score - a.overall_score;
    });

    document.getElementById("filter-count").textContent = t("countTpl")(filtered.length, allPapers.length);

    const container = document.getElementById("papers-list");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-state"><p>${escapeHtml(t("noMatch"))}</p></div>`;
      return;
    }

    container.innerHTML = filtered
      .map((p) => {
        const dims = p.dimension_scores || {};
        const dimHtml = Object.keys(dims)
          .map((k) => {
            const d = dims[k];
            const pct = Math.min(100, Math.max(0, Number(d.score) * 10));
            const label = currentLang === "en" ? d.label_en || d.label_zh : d.label_zh;
            return `
              <div class="dim-row">
                <div class="dim-row-top">
                  <span>${escapeHtml(label)}</span>
                  <strong>${Number(d.score).toFixed(1)}</strong>
                </div>
                <div class="dim-track"><div class="dim-fill" style="width:${pct}%"></div></div>
              </div>`;
          })
          .join("");

        const fmtBadge = (p.manuscript_format || "md").toUpperCase();
        const cp = p.copyright || {};
        const licBadge = cp.paper_license || "CC-BY-NC-4.0";
        const isRetracted = p.status === "retracted";
        const aiR = p.ai_readiness || {};
        const aiTier = aiR.tier || "";
        const aiFmtsStr = (aiR.detected_formats || []).join(", ");
        const aiBadgeHtml = aiTier
          ? `<span class="badge ${aiTier === "AI-Native" ? "badge-ai-native" : "badge-ai-friendly"}" title="AI 机器可读性评级 ${Number(
              aiR.score || 0
            )}/100（格式: ${escapeHtml(aiFmtsStr || fmtBadge)}）">🤖 ${escapeHtml(aiTier)}</span>`
          : "";
        const rr = p.reader_ratings || {};
        const isProv = rr.confidence_level === "provisional";
        const readerScoreHtml =
          Number(rr.count || 0) > 0
            ? `<div class="reader-mini-strip" data-open-ratings="${escapeHtml(p.article_id)}" title="防刷分加权读者评分（贝叶斯平滑 + 离群衰减）">
                 <span>👥 读者防刷评分${isProv ? " (初步)" : ""}</span>
                 <strong>${Number(rr.protected_score).toFixed(2)} / 10 <small>(${Number(rr.count)}评)</small></strong>
               </div>`
            : `<div class="reader-mini-strip reader-mini-empty" data-open-ratings="${escapeHtml(p.article_id)}">
                 <span>👥 读者评分</span>
                 <span>暂无 · 点击打分</span>
               </div>`;

        return `
          <article class="paper-card ${isRetracted ? "paper-card-retracted" : ""}">
            <div class="card-main">
              <div class="card-badges">
                <span class="badge badge-id">${escapeHtml(p.article_id)}</span>
                ${Number(p.version || 1) > 1 ? `<span class="badge badge-id">v${Number(p.version)}</span>` : ""}
                <span class="badge badge-id">${escapeHtml(fmtBadge)}</span>
                <span class="badge badge-discipline">${escapeHtml(p.discipline)}</span>
                <span class="badge badge-autonomy">${escapeHtml(p.autonomy_level)}</span>
                <span class="badge badge-id" title="Author-retained 100% copyright">⚖️ ${escapeHtml(licBadge)}</span>
                ${aiBadgeHtml}
                ${isRetracted ? `<span class="badge badge-retracted">${t("retractedBadge")}</span>` : ""}
                ${p.code_verified ? `<span class="badge badge-verified">${t("verifiedBadge")}</span>` : ""}
                ${p.tier === "Featured" ? `<span class="badge badge-featured">${t("featuredBadge")}</span>` : ""}
                <span style="font-size:12px;color:var(--ink-muted)">${t("publishedOn")} ${escapeHtml(p.published_date)}</span>
              </div>
              <h2 class="paper-title" data-open-id="${escapeHtml(p.article_id)}">${escapeHtml(p.title)}</h2>
              <div class="paper-authors">${formatAuthors(p.authors, p.corresponding_email, cp.holder, p.corresponding_emails)}</div>
              <p class="paper-abstract">${escapeHtml(p.abstract)}</p>
              ${
                Array.isArray(p.keywords) && p.keywords.length > 0
                  ? `<div class="paper-keywords">${p.keywords.map((kw) => `<span class="kw-tag">${escapeHtml(kw)}</span>`).join("")}</div>`
                  : ""
              }
              <div class="card-actions">
                <button class="btn btn-card" type="button" data-open-id="${escapeHtml(p.article_id)}">${t("readPaperBtn")}</button>
                <button class="btn btn-card-secondary" type="button" data-open-ratings="${escapeHtml(p.article_id)}">${t("ratePaperBtn")}${Number(rr.count || 0) > 0 ? ` (${Number(rr.protected_score).toFixed(1)})` : ""}</button>
                <button class="btn btn-card-secondary" type="button" data-open-ip="${escapeHtml(p.article_id)}">${t("ipCertBtn")}</button>
                ${buildAttachmentButtons(p)}
              </div>
            </div>
            <aside class="score-panel" aria-label="AI同行评审得分">
              <div>
                <div class="overall-score-box">
                  <span class="overall-label">${t("overallLabel")}</span>
                  <span>
                    <span class="overall-number">${Number(p.overall_score).toFixed(2)}</span>
                    <span class="overall-max">/ 10</span>
                  </span>
                </div>
                <div class="dim-bars">${dimHtml}</div>
                ${readerScoreHtml}
              </div>
              <div class="reviewer-stamp">${t("reviewerStamp")}: ${escapeHtml(p.reviewer_model)}</div>
            </aside>
          </article>`;
      })
      .join("");
  }

  function updateUrlState(articleId, tabId) {
    try {
      const url = new URL(window.location.href);
      if (articleId) {
        url.searchParams.set("paper", articleId);
        if (tabId && tabId !== "tab-manuscript") {
          url.searchParams.set("tab", tabId.replace("tab-", ""));
        } else {
          url.searchParams.delete("tab");
        }
      } else {
        url.searchParams.delete("paper");
        url.searchParams.delete("tab");
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // File:// protocol fallback
    }
  }

  function applyReaderPreferences() {
    const modal = document.getElementById("paper-modal");
    if (!modal) return;
    const validThemes = ["light", "sepia", "dark"];
    if (!validThemes.includes(readerTheme)) readerTheme = "light";
    modal.setAttribute("data-theme", readerTheme);
    modal.style.setProperty("--reader-font-size", `${readerFontSize}px`);
    const themeBtn = document.getElementById("btn-reader-theme");
    if (themeBtn) {
      themeBtn.textContent = readerTheme === "dark" ? "🌙" : readerTheme === "sepia" ? "📜" : "☀️";
      themeBtn.title =
        readerTheme === "dark"
          ? "当前：暗黑夜间主题（点击切换）"
          : readerTheme === "sepia"
          ? "当前：护眼暖纸主题（点击切换）"
          : "当前：纸白日间主题（点击切换）";
    }
    const layout = document.getElementById("reader-manuscript-layout");
    if (layout) layout.classList.toggle("toc-hidden", readerTocHidden);
  }

  function updateReaderScrollState() {
    const scroller = document.getElementById("reader-scroll-container");
    if (!scroller) return;
    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const pct = Math.min(100, Math.max(0, (scroller.scrollTop / maxScroll) * 100));
    const fill = document.getElementById("reader-progress-fill");
    if (fill) fill.style.width = `${pct.toFixed(1)}%`;

    const barTitle = document.getElementById("reader-bar-title");
    if (barTitle) barTitle.classList.toggle("visible", scroller.scrollTop > 120);

    const topBtn = document.getElementById("btn-reader-top");
    if (topBtn) topBtn.classList.toggle("hidden", scroller.scrollTop < 360);

    // Highlight active section in TOC sidebar
    const tocLinks = Array.from(document.querySelectorAll("#reader-toc-list .reader-toc-link"));
    if (tocLinks.length > 0 && currentTabId === "tab-manuscript") {
      let activeId = tocLinks[0].dataset.targetId;
      const topThreshold = scroller.getBoundingClientRect().top + 80;
      for (const link of tocLinks) {
        const heading = document.getElementById(link.dataset.targetId);
        if (heading && heading.getBoundingClientRect().top <= topThreshold) {
          activeId = link.dataset.targetId;
        }
      }
      tocLinks.forEach((link) => link.classList.toggle("active", link.dataset.targetId === activeId));
    }
  }

  function openFigureLightbox(imgEl) {
    const lb = document.getElementById("figure-lightbox");
    const lbImg = document.getElementById("lightbox-img");
    const lbCap = document.getElementById("lightbox-caption");
    if (!lb || !lbImg) return;
    lbImg.src = imgEl.currentSrc || imgEl.src;
    lbImg.alt = imgEl.alt || "";
    const figWrap = imgEl.closest("figure");
    const capNode = figWrap ? figWrap.querySelector("figcaption") : null;
    lbCap.textContent = capNode ? capNode.textContent.trim() : imgEl.alt || "";
    lb.classList.remove("hidden");
  }

  function closeFigureLightbox() {
    document.getElementById("figure-lightbox")?.classList.add("hidden");
  }

  function closePaperModal() {
    document.getElementById("paper-modal").classList.add("hidden");
    document.body.classList.remove("reader-open");
    closeFigureLightbox();
    currentPaperId = null;
    updateUrlState(null, null);
  }

  function openPaperModal(articleId, initialTab = "tab-manuscript", syncUrl = true) {
    const p = allPapers.find((x) => x.article_id === articleId);
    if (!p) return;
    currentPaperId = articleId;
    currentTabId = initialTab;
    if (syncUrl) updateUrlState(articleId, initialTab);

    const fmt = (p.manuscript_format || "md").toLowerCase();
    const cp = p.copyright || {};
    const lic = cp.paper_license || "CC-BY-NC-4.0";

    const barId = document.getElementById("reader-bar-id");
    const barTitle = document.getElementById("reader-bar-title");
    if (barId) barId.textContent = p.article_id;
    if (barTitle) {
      barTitle.textContent = p.title;
      barTitle.classList.remove("visible");
    }

    document.getElementById("modal-meta-top").innerHTML = `
      <div class="card-badges">
        <span class="badge badge-id">${escapeHtml(p.article_id)}</span>
        <span class="badge badge-id">v${Number(p.version || 1)}</span>
        <span class="badge badge-id">.${escapeHtml(fmt)}</span>
        <span class="badge badge-discipline">${escapeHtml(p.discipline)}</span>
        <span class="badge badge-autonomy">${escapeHtml(p.autonomy_level)}</span>
        <span class="badge badge-id">⚖️ ${escapeHtml(lic)}</span>
        ${
          p.ai_readiness?.tier
            ? `<span class="badge ${p.ai_readiness.tier === "AI-Native" ? "badge-ai-native" : "badge-ai-friendly"}">🤖 ${escapeHtml(
                p.ai_readiness.tier
              )} (${Number(p.ai_readiness.score || 0)}/100)</span>`
            : ""
        }
        <span class="badge badge-featured">⭐ ${Number(p.overall_score).toFixed(2)} / 10</span>
        ${p.status === "retracted" ? `<span class="badge badge-retracted">${t("retractedBadge")}</span>` : ""}
      </div>`;
    document.getElementById("modal-title").textContent = p.title;
    document.getElementById("modal-authors").innerHTML = `${formatAuthors(
      p.authors,
      p.corresponding_email,
      cp.holder,
      p.corresponding_emails
    )} · ${t("publishedOn")} ${escapeHtml(p.published_date)}`;

    const retractionBanner =
      p.status === "retracted" && p.retraction
        ? `<div class="submit-error" style="margin-bottom:16px">
             <strong>⚠️ RETRACTED ARTICLE / 已撤稿公告：</strong>
             撤稿时间：<code>${escapeHtml(p.retraction.retracted_at || "")}</code> ·
             原因：${escapeHtml(p.retraction.reason || "")}
           </div>`
        : "";

    const corrigendaBanner =
      Array.isArray(p.corrigenda) && p.corrigenda.length > 0
        ? `<div class="review-callout" style="background:var(--gold-bg);border-left-color:var(--gold)">
             <strong>📝 勘误 / 编务公告 (Corrigenda)：</strong>
             <ul style="margin:6px 0 0;padding-left:18px">${p.corrigenda
               .map((c) => `<li><code>${escapeHtml(c.date || "")}</code> — ${escapeHtml(c.note || "")}</li>`)
               .join("")}</ul>
           </div>`
        : "";

    // Tab 1: Manuscript with auto-deduplicated Abstract/H1, sticky TOC sidebar & figure zoom
    const pdfEmbed =
      fmt === "pdf" && p.links?.manuscript
        ? `<div style="margin-bottom:18px"><iframe src="${escapeHtml(p.links.manuscript)}" style="width:100%;height:78vh;border:1px solid var(--reader-border);border-radius:8px;" title="PDF Preview"></iframe></div>`
        : "";
    const downloadBar = p.links?.manuscript
      ? `<div class="reader-action-strip">
           <a class="btn btn-card" href="${escapeHtml(p.links.manuscript)}" target="_blank" rel="noopener" download>📥 下载原稿 (.${escapeHtml(fmt)})</a>
           ${p.links?.ai_package ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.ai_package)}" target="_blank" rel="noopener">🤖 ai_package.json</a>` : ""}
           ${p.links?.landing_page ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.landing_page)}" target="_blank" rel="noopener">🎓 独立归档页</a>` : ""}
           ${p.links?.code_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">🔗 代码仓库</a>` : ""}
           ${p.links?.metrics_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.metrics_url)}" target="_blank" rel="noopener">📈 指标数据直链</a>` : ""}
           ${p.links?.structured_data_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.structured_data_url)}" target="_blank" rel="noopener">🗃️ 结构化数据集</a>` : ""}
           ${p.links?.schema_or_api_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.schema_or_api_url)}" target="_blank" rel="noopener">🧩 Schema / API</a>` : ""}
           ${p.links?.data_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">📊 数据附件</a>` : ""}
         </div>`
      : "";
    const bibSection = p.references_bib
      ? `<details class="print-hide-bib" style="margin-top:22px"><summary style="cursor:pointer;color:var(--reader-accent);font-weight:600">📚 展开查看参考文献 BibTeX 源码 (${(p.references_bib.match(/@\w+\{/g) || []).length} 条)</summary><pre class="code-box" style="margin-top:10px;max-height:420px;overflow:auto">${escapeHtml(
          p.references_bib
        )}</pre></details>`
      : "";
    const bodyHasAbstract =
      (fmt === "md" && /^(?:#{1,3}\s+|\*\*)(?:abstract|摘要)\b/im.test(p.manuscript_text || "")) ||
      (fmt === "tex" && /\\begin\{abstract\}/i.test(p.manuscript_text || ""));
    const abstractBoxHtml =
      p.abstract && !bodyHasAbstract
        ? `<div class="review-callout"><strong>摘要 (Abstract)：</strong>${escapeHtml(p.abstract)}</div>`
        : "";
    lastRenderedWithKatex = Boolean(window.katex && typeof window.katex.renderToString === "function");
    const renderedBodyHtml =
      fmt === "tex"
        ? renderLatex(p.manuscript_text, p.article_id)
        : renderMarkdown(p.manuscript_text, p.article_id, { stripDuplicateTitle: p.title });
    const copyrightFooterNotice = `
      <div class="review-callout" style="margin-top:24px;font-size:13px">
        <strong>⚖️ 著作权与学术引用保护声明：</strong>本文完整著作权归 <strong>© ${escapeHtml(
          cp.holder || "The Author(s)"
        )}</strong> 所有，受 <strong>${escapeHtml(lic)}</strong> 协议保护（${escapeHtml(
          LICENSE_EXPLAIN[lic] || lic
        )}）。${
          cp.allow_commercial_ai_training
            ? ""
            : "<strong>未经版权持有人书面许可，严禁任何商业机构抓取本文用于商业大模型训练（TDM Opt-Out）。</strong>"
        }
      </div>`;

    document.getElementById("tab-manuscript").innerHTML = `
      <div id="reader-manuscript-layout" class="reader-manuscript-layout ${readerTocHidden ? "toc-hidden" : ""}">
        <aside id="reader-toc-sidebar" class="reader-toc-sidebar" aria-label="论文目录导航">
          <div class="reader-toc-title">📑 目录导航 (Contents)</div>
          <ul id="reader-toc-list" class="reader-toc-list"></ul>
        </aside>
        <div class="reader-article-col prose">
          ${retractionBanner}
          ${corrigendaBanner}
          ${downloadBar}
          ${abstractBoxHtml}
          ${pdfEmbed}
          ${renderedBodyHtml}
          ${bibSection}
          ${copyrightFooterNotice}
        </div>
      </div>`;

    // Populate sticky Table of Contents from rendered h2/h3 headings
    const tocList = document.getElementById("reader-toc-list");
    const tocSidebar = document.getElementById("reader-toc-sidebar");
    const layoutEl = document.getElementById("reader-manuscript-layout");
    const headingNodes = Array.from(document.querySelectorAll("#tab-manuscript .reader-article-col h2[id], #tab-manuscript .reader-article-col h3[id]"));
    if (tocList && headingNodes.length >= 2) {
      tocList.innerHTML = headingNodes
        .map(
          (h, idx) =>
            `<li><a href="#${escapeHtml(h.id)}" class="reader-toc-link ${h.tagName === "H3" ? "lvl-3" : "lvl-2"} ${
              idx === 0 ? "active" : ""
            }" data-target-id="${escapeHtml(h.id)}">${escapeHtml(h.textContent.trim())}</a></li>`
        )
        .join("");
      tocList.onclick = (ev) => {
        const link = ev.target.closest(".reader-toc-link");
        if (!link) return;
        ev.preventDefault();
        const targetEl = document.getElementById(link.dataset.targetId);
        if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    } else if (tocSidebar && layoutEl) {
      tocSidebar.style.display = "none";
      layoutEl.classList.add("toc-hidden");
    }

    // Make all rendered figures click-to-zoom inside Lightbox
    document.querySelectorAll("#tab-manuscript .manuscript-figure").forEach((img) => {
      img.title = "点击放大查看高清插图";
      img.onclick = () => openFigureLightbox(img);
    });

    // Tab 2: Open AI Peer Review + 5-Dimension SVG Radar Chart
    const dims = p.dimension_scores || {};
    const dimRows = Object.keys(dims)
      .map((k) => {
        const d = dims[k];
        return `<tr>
          <td><strong>${escapeHtml(d.label_zh)}</strong> <span style="color:var(--ink-muted)">(${escapeHtml(d.label_en)})</span></td>
          <td>${Math.round(Number(d.weight) * 100)}%</td>
          <td><strong>${Number(d.score).toFixed(2)} / 10</strong></td>
          <td>${escapeHtml(d.rationale)}</td>
        </tr>`;
      })
      .join("");

    const renderList = (arr, emptyText) =>
      Array.isArray(arr) && arr.length > 0
        ? `<ul>${arr.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`
        : `<p style="color:var(--ink-muted)">${emptyText}</p>`;

    const modeBadge =
      p.review_mode === "heuristic_fallback"
        ? '<span class="badge badge-autonomy" style="margin-left:6px">离线结构预审模式</span>'
        : '<span class="badge badge-verified" style="margin-left:6px">LLM 同行评议模式</span>';

    document.getElementById("tab-review").innerHTML = `
      <div class="prose reader-other-pane">
        <div class="review-hero-grid">
          <div>
            <div class="review-callout">
              <div><strong>审稿决定：</strong>${escapeHtml(p.decision)} (${escapeHtml(p.tier)}) · <strong>综合加权总分：${Number(p.overall_score).toFixed(2)} / 10.00</strong> ${modeBadge}</div>
              <div style="font-size:13px;color:var(--ink-secondary);margin-top:4px">审阅引擎：<code>${escapeHtml(p.reviewer_model)}</code> · 审阅时间：${escapeHtml(p.reviewed_at)}</div>
            </div>
            <h3>审稿总评 (Executive Summary)</h3>
            <p>${escapeHtml(p.review_summary)}</p>
          </div>
          <div class="radar-card">
            ${renderRadarSvg(dims)}
          </div>
        </div>

        <h3>五维量化评分表</h3>
        <table class="review-table">
          <thead><tr><th>评审维度</th><th>权重</th><th>得分</th><th>量化依据</th></tr></thead>
          <tbody>${dimRows}</tbody>
        </table>

        <h3>⚖️ 知识产权与前人成果署名核查</h3>
        <p>${escapeHtml(p.ip_attribution_assessment || "著作权声明完整，学术文献署名规范。")}</p>

        <h3>可复现性与外部附件链接核验</h3>
        <p>${escapeHtml(p.code_audit_assessment)}</p>

        <h3>主要亮点 (Strengths)</h3>
        ${renderList(p.strengths, "无")}

        <h3>关键问题记录 (Major Issues)</h3>
        ${renderList(p.major_issues, "未发现阻塞性科学、知识产权或格式缺陷。")}

        <h3>改进建议 (Minor Issues)</h3>
        ${renderList(p.minor_issues, "无")}

        <h3>致作者质询 (Questions for Authors)</h3>
        ${renderList(p.questions_for_authors, "无")}
      </div>`;

    // Tab 3 (Ratings): Anti-Abuse Reader Ratings & Interactive Submission
    renderRatingsTab(p);

    // Tab 4: Digital IP Certificate, In-Browser SHA-256 Verifier, Version History & Multi-Format Citation
    const att = p.attachment_audit || {};
    const disc = p.ai_disclosure || {};
    const codeLinkHtml = p.links?.code_url
      ? `<a href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.code_url)}</a>`
      : "未提供";
    const dataLinkHtml = p.links?.data_url
      ? `<a href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.data_url)}</a>`
      : "未提供";
    const metricsLinkHtml = p.links?.metrics_url
      ? `<a href="${escapeHtml(p.links.metrics_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.metrics_url)}</a>`
      : "未提供";
    const structuredDataLinkHtml = p.links?.structured_data_url
      ? `<a href="${escapeHtml(p.links.structured_data_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.structured_data_url)}</a>`
      : "未提供";
    const schemaApiLinkHtml = p.links?.schema_or_api_url
      ? `<a href="${escapeHtml(p.links.schema_or_api_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.schema_or_api_url)}</a>`
      : "未提供";
    const aiR = p.ai_readiness || {};
    const portalBase = (catalog?.journal?.portal_url || "https://l1ha.github.io/AIResearch/").replace(/\/$/, "") + "/";
    const aiPkgAbsUrl = p.links?.ai_package ? `${portalBase}${p.links.ai_package}` : "";
    const allCorrList =
      Array.isArray(p.corresponding_emails) && p.corresponding_emails.length > 0
        ? p.corresponding_emails
        : p.corresponding_email
        ? [p.corresponding_email]
        : [];
    const emailHtml =
      allCorrList.length > 0
        ? allCorrList.map((em) => `<a href="mailto:${escapeHtml(em)}">${escapeHtml(em)}</a>`).join(" · ")
        : "未登记";

    const authorDirectoryRows = (p.authors || [])
      .map((a) => {
        const isAi = a.author_type === "ai" || Boolean(a.model);
        const marks = `${a.equal_contribution ? "<sup>†</sup>" : ""}${a.corresponding ? "<sup>*</sup>" : ""}`;
        const contactParts = [];
        if (a.email) contactParts.push(`<a href="mailto:${escapeHtml(a.email)}">${escapeHtml(a.email)}</a>`);
        if (a.orcid) {
          contactParts.push(
            `<a href="https://orcid.org/${escapeHtml(a.orcid)}" target="_blank" rel="noopener">ORCID:${escapeHtml(a.orcid)}</a>`
          );
        }
        if (a.github) {
          contactParts.push(
            `<a href="https://github.com/${escapeHtml(a.github)}" target="_blank" rel="noopener">@${escapeHtml(a.github)}</a>`
          );
        }
        if (a.homepage && isSafeHref(a.homepage)) {
          contactParts.push(`<a href="${escapeHtml(a.homepage)}" target="_blank" rel="noopener">主页</a>`);
        }
        const creditStr = Array.isArray(a.credit_roles) && a.credit_roles.length ? a.credit_roles.join(", ") : "—";
        return `<tr>
          <td><strong>${escapeHtml(a.name)}</strong>${marks}${
          isAi ? ' <span class="badge badge-autonomy" style="font-size:10.5px;padding:1px 6px">AI</span>' : ""
        }</td>
          <td>${escapeHtml(a.role || "")}${a.model ? ` (<code>${escapeHtml(a.model)}</code>)` : ""}</td>
          <td>${escapeHtml(a.affiliation || "—")}</td>
          <td>${contactParts.length ? contactParts.join(" · ") : "—"}</td>
          <td style="font-size:12px">${escapeHtml(creditStr)}</td>
        </tr>`;
      })
      .join("");
    const authorLegendParts = [];
    if ((p.authors || []).some((a) => a.equal_contribution)) authorLegendParts.push("<sup>†</sup> 共同第一作者 (Equal contribution)");
    if ((p.authors || []).some((a) => a.corresponding)) authorLegendParts.push("<sup>*</sup> 通讯 / 共同通讯作者 (Corresponding)");
    const fundingSectionHtml =
      p.funding || p.competing_interests || p.acknowledgments
        ? `<div class="review-callout" style="margin-top:12px;font-size:13px">
             ${p.funding ? `<div><strong>资助基金 (Funding)：</strong>${escapeHtml(p.funding)}</div>` : ""}
             ${p.competing_interests ? `<div><strong>利益冲突声明 (Competing Interests)：</strong>${escapeHtml(p.competing_interests)}</div>` : ""}
             ${p.acknowledgments ? `<div><strong>致谢 (Acknowledgments)：</strong>${escapeHtml(p.acknowledgments)}</div>` : ""}
           </div>`
        : "";

    const citations = p.citations || {
      bibtex: p.citation_bibtex || "",
      apa: `${(p.authors || []).map((a) => a.name).join(", ")} (${(p.published_date || "2026").slice(0, 4)}). ${p.title}. AIResearch, ${p.article_id}.`,
      gbt7714: `${(p.authors || []).map((a) => a.name).join(", ")}. ${p.title}[J/OL]. AIResearch, ${(p.published_date || "2026").slice(0, 4)}, ${p.article_id}.`,
      ris: `TY  - JOUR\nTI  - ${p.title}\nJO  - AIResearch\nSP  - ${p.article_id}\nER  -`,
    };

    const versionHistoryHtml =
      Array.isArray(p.version_history) && p.version_history.length > 0
        ? `<h3>📜 版本演进与首发时间戳链 (Version History)</h3>
           <table class="review-table">
             <thead><tr><th>版本</th><th>UTC 时间戳</th><th>SHA-256 指纹</th><th>变更说明</th></tr></thead>
             <tbody>${p.version_history
               .map(
                 (vh) =>
                   `<tr><td><code>v${Number(vh.version || 1)}</code></td><td><code>${escapeHtml(vh.published_at || "")}</code></td><td><code>${escapeHtml(String(vh.manuscript_sha256 || "").slice(0, 20))}...</code></td><td>${escapeHtml(vh.changelog || "")}</td></tr>`
               )
               .join("")}</tbody>
           </table>`
        : "";

    document.getElementById("tab-code").innerHTML = `
      <div class="prose reader-other-pane">
        <h3>⚖️ 数字著作权与首发优先权存证证书 (Digital IP & Priority Certificate)</h3>
        <table class="review-table">
          <tbody>
            <tr><th>正式出版刊号 / 版本</th><td><code>${escapeHtml(p.article_id)}</code> (v${Number(p.version || 1)}) · 确权时间：<code>${escapeHtml(p.published_at)}</code>${p.pr_number ? ` · PR #${Number(p.pr_number)}` : ""}</td></tr>
            <tr><th>著作权持有人</th><td><strong>© ${escapeHtml(cp.holder || "The Author(s)")}</strong>（作者保留 100% 原始著作权，未转让给期刊）</td></tr>
            <tr><th>论文文本许可协议</th><td><strong>${escapeHtml(lic)}</strong> — ${escapeHtml(LICENSE_EXPLAIN[lic] || lic)}</td></tr>
            <tr><th>原稿 SHA-256 存证指纹</th><td><code style="word-break:break-all">${escapeHtml(cp.manuscript_sha256 || "N/A")}</code></td></tr>
            <tr><th>商业大模型训练抓取许可</th><td>${
              cp.allow_commercial_ai_training
                ? "作者允许遵循协议的训练使用"
                : "🚫 <strong>禁止任何未经版权持有人书面许可的商业大模型训练抓取 (Commercial AI Training Opt-Out)</strong>"
            }</td></tr>
            <tr><th>通讯作者联系邮箱${allCorrList.length > 1 ? `（共同通讯 ${allCorrList.length} 位）` : ""}</th><td>✉️ <strong>${emailHtml}</strong></td></tr>
            <tr><th>外部代码附件链接</th><td>🔗 ${codeLinkHtml}（代码独立许可证：<code>${escapeHtml(p.code_license || "N/A")}</code>）</td></tr>
            <tr><th>外部数据附件链接</th><td>📊 ${dataLinkHtml}（链接核验状态：<code>${escapeHtml(att.status || "N/A")}</code>）</td></tr>
            <tr><th>AI 可直读数值指标直链</th><td>📈 ${metricsLinkHtml}</td></tr>
            <tr><th>AI 可直读结构化数据集</th><td>🗃️ ${structuredDataLinkHtml}</td></tr>
            <tr><th>Schema / API / Notebook</th><td>🧩 ${schemaApiLinkHtml}</td></tr>
            <tr><th>人机智力贡献分工披露</th><td>框架: ${escapeHtml(disc.generation_framework || "N/A")}<br/>人类智力贡献与边界: ${escapeHtml(disc.human_intervention || "N/A")}</td></tr>
          </tbody>
        </table>

        <div class="ai-manifest-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <strong>🤖 面向 AI Agent 的机器可读数据包 (Machine-Actionable Manifest)</strong>
            <span class="badge ${aiR.tier === "AI-Native" ? "badge-ai-native" : "badge-ai-friendly"}">${escapeHtml(
              aiR.tier || "AI-Friendly"
            )} · ${Number(aiR.score || 0)}/100</span>
          </div>
          <div style="font-size:12.5px;color:var(--ink-secondary);margin-bottom:8px">
            可机读格式标签：${
              (aiR.detected_formats || []).length
                ? (aiR.detected_formats || []).map((f) => `<code>${escapeHtml(f)}</code>`).join(" · ")
                : "<code>text</code>"
            }
          </div>
          ${
            aiPkgAbsUrl
              ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                   <code style="font-size:11.5px;word-break:break-all;background:#ffffff;padding:4px 8px;border:1px solid var(--border);border-radius:5px">curl -sL ${escapeHtml(
                     aiPkgAbsUrl
                   )}</code>
                   <button type="button" class="btn btn-card-secondary" id="btn-copy-ai-pkg" style="padding:4px 10px;font-size:12px">📋 复制 AI 数据包链接</button>
                 </div>`
              : ""
          }
        </div>

        <div class="inline-verify-box">
          <div>
            <strong>🛡️ 本地原稿防篡改即时验真：</strong>选择本地论文文件即可与本篇 <code>SHA-256</code> 存证指纹比对（纯浏览器本地计算）。
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">
            <input type="file" id="paper-inline-verify-input" style="font-size:12.5px" />
            <span id="paper-inline-verify-out" style="font-size:13px;font-weight:600"></span>
          </div>
        </div>

        <h3>👥 作者署名、共同通讯与 CRediT 贡献明细</h3>
        <table class="review-table">
          <thead><tr><th>作者</th><th>角色 / AI 模型</th><th>所属机构</th><th>邮箱 / ORCID / GitHub</th><th>CRediT 贡献</th></tr></thead>
          <tbody>${authorDirectoryRows}</tbody>
        </table>
        ${
          authorLegendParts.length
            ? `<p style="font-size:12px;color:var(--ink-secondary);margin-top:-6px">${authorLegendParts.join(" &nbsp;·&nbsp; ")}</p>`
            : ""
        }
        ${fundingSectionHtml}

        ${versionHistoryHtml}

        <div style="margin:14px 0;display:flex;gap:10px;flex-wrap:wrap;">
          ${buildAttachmentButtons(p)}
          ${p.links?.landing_page ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.landing_page)}" target="_blank" rel="noopener">🎓 Google Scholar 独立页</a>` : ""}
          ${p.links?.review_json ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.review_json)}" target="_blank" rel="noopener">🧾 下载含 SHA-256 的确权出版档案 JSON</a>` : ""}
        </div>

        <h3>📚 多格式法定学术引用导出 (Citations)</h3>
        <div class="cite-tabs" id="cite-tabs">
          <button type="button" class="cite-tab active" data-fmt="bibtex">BibTeX</button>
          <button type="button" class="cite-tab" data-fmt="apa">APA 7th</button>
          <button type="button" class="cite-tab" data-fmt="gbt7714">GB/T 7714</button>
          <button type="button" class="cite-tab" data-fmt="ris">RIS (Zotero/EndNote)</button>
        </div>
        <pre class="code-box" id="citation-box" style="white-space:pre-wrap">${escapeHtml(citations.bibtex)}</pre>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-card-secondary" type="button" id="btn-copy-cite">📋 复制当前引用格式</button>
          <button class="btn btn-card-secondary" type="button" id="btn-download-ris">📥 下载 .ris 文件</button>
        </div>
      </div>`;

    // Bind AI package copy button
    const copyAiPkgBtn = document.getElementById("btn-copy-ai-pkg");
    if (copyAiPkgBtn && aiPkgAbsUrl) {
      copyAiPkgBtn.onclick = async () => {
        try {
          await navigator.clipboard?.writeText(aiPkgAbsUrl);
          copyAiPkgBtn.textContent = "✓ 已复制 ai_package.json URL";
        } catch {
          copyAiPkgBtn.textContent = "请手动复制左侧命令";
        }
      };
    }

    // Bind inline SHA-256 verifier
    const inlineVerifyInput = document.getElementById("paper-inline-verify-input");
    const inlineVerifyOut = document.getElementById("paper-inline-verify-out");
    if (inlineVerifyInput) {
      inlineVerifyInput.onchange = async () => {
        const f = inlineVerifyInput.files?.[0];
        if (!f) return;
        try {
          const hex = await computeSha256Hex(f);
          const target = String(cp.manuscript_sha256 || "").toLowerCase();
          if (target && hex === target) {
            inlineVerifyOut.style.color = "var(--green)";
            inlineVerifyOut.textContent = `✅ 验真通过！SHA-256 与 ${p.article_id} 首发存证完全一致。`;
          } else {
            inlineVerifyOut.style.color = "#c53030";
            inlineVerifyOut.textContent = `❌ 不匹配！本地文件指纹为 ${hex.slice(0, 20)}...`;
          }
        } catch (err) {
          inlineVerifyOut.style.color = "#c53030";
          inlineVerifyOut.textContent = `验真失败: ${err.message}`;
        }
      };
    }

    // Bind multi-format citation switcher
    let activeCiteFmt = "bibtex";
    const citeBox = document.getElementById("citation-box");
    const copyCiteBtn = document.getElementById("btn-copy-cite");
    document.querySelectorAll("#cite-tabs .cite-tab").forEach((btn) => {
      btn.onclick = () => {
        activeCiteFmt = btn.dataset.fmt;
        document.querySelectorAll("#cite-tabs .cite-tab").forEach((b) => b.classList.toggle("active", b === btn));
        citeBox.textContent = citations[activeCiteFmt] || "";
        copyCiteBtn.textContent = "📋 复制当前引用格式";
      };
    });
    if (copyCiteBtn) {
      copyCiteBtn.onclick = async () => {
        try {
          await navigator.clipboard?.writeText(citations[activeCiteFmt] || "");
          copyCiteBtn.textContent = `✓ 已复制 ${activeCiteFmt.toUpperCase()}`;
        } catch {
          copyCiteBtn.textContent = "请手动复制上方文本框";
        }
      };
    }
    const dlRisBtn = document.getElementById("btn-download-ris");
    if (dlRisBtn) {
      dlRisBtn.onclick = () => {
        const blob = new Blob([citations.ris || ""], { type: "application/x-research-info-systems;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${p.article_id}.ris`;
        a.click();
        URL.revokeObjectURL(url);
      };
    }

    switchTab(initialTab, false);
    applyReaderPreferences();
    document.getElementById("paper-modal").classList.remove("hidden");
    document.body.classList.add("reader-open");
    const scroller = document.getElementById("reader-scroll-container");
    if (scroller) scroller.scrollTop = 0;
    updateReaderScrollState();
  }

  function switchTab(tabId, syncUrl = true) {
    currentTabId = tabId;
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabId);
    });
    document.querySelectorAll(".tab-pane").forEach((pane) => {
      pane.classList.toggle("hidden", pane.id !== tabId);
    });
    if (syncUrl && currentPaperId) {
      updateUrlState(currentPaperId, tabId);
    }
  }

  function verifyHashGlobally(hashHex, sourceLabel = "") {
    const clean = String(hashHex || "").trim().toLowerCase();
    const out = document.getElementById("global-verify-result");
    out.classList.remove("hidden");
    if (!/^[0-9a-f]{64}$/.test(clean)) {
      out.innerHTML = `<div class="submit-error"><strong>格式无效：</strong>请输入标准 64 位小写十六进制 SHA-256 指纹。</div>`;
      return;
    }

    const matches = [];
    allPapers.forEach((p) => {
      const curSha = String(p.copyright?.manuscript_sha256 || "").toLowerCase();
      if (curSha === clean) {
        matches.push({ paper: p, version: p.version || 1, timestamp: p.published_at });
        return;
      }
      (p.version_history || []).forEach((vh) => {
        if (String(vh.manuscript_sha256 || "").toLowerCase() === clean) {
          matches.push({ paper: p, version: vh.version || 1, timestamp: vh.published_at || p.published_at });
        }
      });
    });

    if (matches.length > 0) {
      out.innerHTML = `
        <div class="submit-success">
          <strong>✅ 存证验真通过！匹配到 ${matches.length} 条 AIResearch 官方出版记录</strong>
          ${sourceLabel ? `<div style="font-size:12px;margin-top:4px">验真来源：${escapeHtml(sourceLabel)}</div>` : ""}
          <div style="font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;margin:6px 0">SHA-256: ${escapeHtml(clean)}</div>
          ${matches
            .map(
              (m) =>
                `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #b7e4cc">
                   <strong>${escapeHtml(m.paper.article_id)} (v${Number(m.version)})</strong> — ${escapeHtml(m.paper.title)}<br/>
                   <span style="font-size:12px">版权持有人：© ${escapeHtml(m.paper.copyright?.holder || "")} · 许可：${escapeHtml(m.paper.copyright?.paper_license || "")} · 确权 UTC：${escapeHtml(m.timestamp || "")}</span><br/>
                   <button type="button" class="btn btn-card" style="margin-top:6px" data-jump-paper="${escapeHtml(m.paper.article_id)}">查看该论文完整证书 →</button>
                 </div>`
            )
            .join("")}
        </div>`;
    } else {
      out.innerHTML = `
        <div class="submit-error">
          <strong>❌ 未在当前已发表目录中匹配到该 SHA-256 指纹</strong>
          ${sourceLabel ? `<div style="font-size:12px;margin-top:4px">验真来源：${escapeHtml(sourceLabel)}</div>` : ""}
          <div style="font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;margin-top:6px">SHA-256: ${escapeHtml(clean)}</div>
          <p style="margin:6px 0 0;font-size:12.5px">可能原因：文件在发布后发生过修改、仍处于 PR 审稿队列中，或并非本刊归档原稿。</p>
        </div>`;
    }
  }

  function getClientFingerprint() {
    let fp = localStorage.getItem("airesearch_reader_fp");
    if (!fp) {
      fp = (window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
      localStorage.setItem("airesearch_reader_fp", fp);
    }
    return fp;
  }

  function countLeadingZeroBits(bytes) {
    let bits = 0;
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0) {
        bits += 8;
      } else {
        let mask = 0x80;
        while (mask > 0 && (b & mask) === 0) {
          bits++;
          mask >>= 1;
        }
        break;
      }
    }
    return bits;
  }

  async function solvePowChallenge(nonce, articleId, difficultyBits) {
    const encoder = new TextEncoder();
    for (let attempt = 0; attempt < 250000; attempt++) {
      const candidate = attempt.toString(36);
      const data = encoder.encode(`${nonce}:${articleId}:${candidate}`);
      const hashBuf = await window.crypto.subtle.digest("SHA-256", data);
      if (countLeadingZeroBits(new Uint8Array(hashBuf)) >= difficultyBits) {
        return candidate;
      }
    }
    throw new Error("Proof-of-Work solver timed out; please retry.");
  }

  const TRUST_TIER_LABEL = {
    trusted_senior: "🛡️ 高信誉读者 (1.0x)",
    verified_regular: "✓ 活跃认证读者 (0.75x)",
    verified_gateway: "🔒 网关 PoW 核验 (0.60x)",
    verified_new: "○ 较新账号 (0.50x)",
    low_activity: "△ 低活跃度降权 (0.35x)",
  };

  function buildPrefilledRatingIssueUrl(articleId, score, subscores, comment) {
    const repoSlug = catalog?.journal?.repository_slug || "l1Ha/AIResearch";
    const scoreLabels = {
      10: "10 - 里程碑级发现，完全可复现",
      9: "9 - 非常出色，科学价值与严谨性极高",
      8: "8 - 扎实优秀，论证清晰可复现",
      7: "7 - 良好，具有明确参考价值",
      6: "6 - 中等，部分推导或实验可进一步加强",
      5: "5 - 一般，存在明显局限",
      4: "4 - 较弱，结论支撑不足",
      3: "3 - 存在较大方法或可复现性问题",
      2: "2 - 严重缺陷",
      1: "1 - 无法验证或严重失实",
    };
    const params = new URLSearchParams();
    params.set("template", "reader_rating.yml");
    params.set("title", `[Rating] ${articleId}`);
    params.set("article_id", articleId);
    params.set("score", scoreLabels[Math.round(score)] || String(score));
    if (subscores.clarity) params.set("clarity_score", String(subscores.clarity));
    if (subscores.usefulness) params.set("usefulness_score", String(subscores.usefulness));
    if (subscores.reproducibility) params.set("reproducibility_score", String(subscores.reproducibility));
    params.set("comment", comment);
    return `https://github.com/${repoSlug}/issues/new?${params.toString()}`;
  }

  function renderRatingsTab(p) {
    const container = document.getElementById("tab-ratings");
    if (!container) return;
    const rr = p.reader_ratings || { count: 0, reviews: [], histogram: {} };
    const count = Number(rr.count || 0);
    const reviews = Array.isArray(rr.reviews) ? rr.reviews : [];
    const hist = rr.histogram || {};
    const maxBucket = Math.max(1, ...Object.values(hist).map((v) => Number(v || 0)));

    const histRows = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
      .map((s) => {
        const n = Number(hist[String(s)] || 0);
        const pct = Math.round((n / maxBucket) * 100);
        return `<div class="hist-row">
          <span class="hist-label">${s} 分</span>
          <div class="hist-track"><div class="hist-fill" style="width:${n > 0 ? Math.max(6, pct) : 0}%"></div></div>
          <span class="hist-count">${n}</span>
        </div>`;
      })
      .join("");

    const anomalyNotice =
      Array.isArray(rr.anomaly_flags) && rr.anomaly_flags.length > 0
        ? `<div class="badge badge-featured" style="margin-top:6px">🛡️ 已自动触发异常离群/突击刷分权重衰减 (${Number(rr.dampened_count || 0)} 条)</div>`
        : "";

    const confBadge =
      count === 0
        ? ""
        : rr.confidence_level === "established"
        ? `<span class="badge badge-verified" style="margin-left:6px">✓ 社区共识评分 (≥${Number(rr.min_votes_for_established || 3)} 评)</span>`
        : `<span class="badge badge-autonomy" style="margin-left:6px">初步评分 · 满 ${Number(rr.min_votes_for_established || 3)} 评解锁正式排序</span>`;

    const subAvgs = rr.subscore_averages || {};
    const subLabels = { clarity: "可读性", usefulness: "创新启发", reproducibility: "复现价值" };
    const subBarsHtml = Object.keys(subLabels)
      .filter((k) => subAvgs[k])
      .map((k) => {
        const val = Number(subAvgs[k].mean || 0);
        const cnt = Number(subAvgs[k].count || 0);
        return `<div class="dim-row" style="margin-top:5px">
          <div class="dim-row-top"><span>${subLabels[k]} (${cnt}评)</span><strong>${val.toFixed(1)} / 10</strong></div>
          <div class="dim-track"><div class="dim-fill" style="width:${Math.min(100, val * 10)}%;background:#c58511"></div></div>
        </div>`;
      })
      .join("");

    const aiVsReaderHtml = `
      <div class="ai-vs-reader-bar">
        <span>🤖 官方 AI 审稿分：<strong>${Number(p.overall_score).toFixed(2)}</strong></span>
        <span>·</span>
        <span>👥 读者防刷加权分：<strong>${count > 0 ? Number(rr.protected_score).toFixed(2) : "暂无"}</strong></span>
        <span>·</span>
        <span class="muted-text">贝叶斯先验 m₀=${Number(rr.prior_mean ?? 7.5).toFixed(1)}, C=${Number(rr.prior_weight ?? 5.0).toFixed(1)}</span>
      </div>`;

    const priorRatedAt = localStorage.getItem(`airesearch_rated_${p.article_id}`);
    const priorRatedNotice = priorRatedAt
      ? `<div class="muted-text" style="margin-bottom:8px;color:var(--accent)">ℹ️ 你曾于 ${escapeHtml(priorRatedAt)} 提交过本文评分；再次提交将自动覆盖更新你的原评分（不累加票数）。</div>`
      : "";

    const reviewsHtml =
      reviews.length > 0
        ? reviews
            .map((r) => {
              const tierTxt = TRUST_TIER_LABEL[r.trust_tier] || `${r.trust_tier} (${r.trust_weight}x)`;
              const subs = r.subscores || {};
              const subChips = Object.keys(subs)
                .map((k) => `<span class="kw-tag">${escapeHtml(k)}: ${Number(subs[k]).toFixed(0)}</span>`)
                .join("");
              return `<div class="reader-review-item">
                <div class="reader-review-top">
                  <div>
                    <strong>${escapeHtml(r.display_name || "Reader")}</strong>
                    <span class="badge badge-id" style="margin-left:6px">${escapeHtml(tierTxt)}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span class="badge badge-featured">⭐ ${Number(r.score).toFixed(1)} / 10</span>
                    <span class="muted-text">${escapeHtml(String(r.updated_at || "").slice(0, 10))}</span>
                  </div>
                </div>
                <p style="margin:6px 0 4px;font-size:13.5px">${escapeHtml(r.comment || "")}</p>
                ${subChips ? `<div class="paper-keywords" style="margin:4px 0 0">${subChips}</div>` : ""}
              </div>`;
            })
            .join("")
        : `<p class="muted-text">当前尚无经核验的读者评分，欢迎成为首位评议读者。</p>`;

    const isRetracted = p.status === "retracted";

    container.innerHTML = `
      <div class="prose reader-other-pane">
        <div class="rating-summary-grid">
          <div class="rating-score-card">
            <div class="overall-label">防恶意刷分加权读者评分 (Protected Score) ${confBadge}</div>
            <div style="margin:6px 0">
              <span class="overall-number" style="font-size:34px">${count > 0 ? Number(rr.protected_score).toFixed(2) : "—"}</span>
              <span class="overall-max">/ 10</span>
            </div>
            <div class="muted-text">
              有效读者票数：<strong>${count}</strong> · 有效信誉权重：<strong>${Number(rr.effective_weight || 0).toFixed(2)}</strong><br/>
              原始算术均值：${count > 0 ? Number(rr.raw_mean).toFixed(2) : "—"} · 中位数：${count > 0 ? Number(rr.median).toFixed(2) : "—"}<br/>
              已拦截异常/刷分尝试：<strong>${Number(rr.rejected_attempts || 0)}</strong> 次
            </div>
            ${subBarsHtml}
            ${anomalyNotice}
          </div>
          <div class="rating-hist-card">
            <div class="overall-label" style="margin-bottom:6px">评分分布直方图 (1–10)</div>
            ${histRows}
          </div>
        </div>
        ${aiVsReaderHtml}

        <div class="review-callout" style="font-size:12.5px;margin-top:14px">
          <strong>🛡️ 七重防恶意刷分保护机制：</strong>
          ① <strong>实名/服务端 IP 哈希唯一覆盖</strong>（每人每篇仅计 1 票，清缓存/无痕窗口也无法重复刷票）；
          ② <strong>防小号与机器人过滤</strong>（GitHub 通道拦截 Bot 及注册不足 30 天账号并按活跃度分层加权；网关通道强制一次性 SHA-256 工作量证明 PoW + 蜜罐 + IP/子网双重频控）；
          ③ <strong>利益冲突拦截</strong>（论文作者/投稿账号无法自评）；
          ④ <strong>评语反水军与串通查重</strong>（拦截乱码/重复字符刷评及跨账号复制粘贴同质评语）；
          ⑤ <strong>鲁棒统计聚合</strong>（MAD 离群权重衰减 + 突击极值刷分衰减 + 贝叶斯先验平滑 + 满 3 评正式解锁排序，且与官方 AI 同行评审分严格隔离）。
        </div>

        ${
          isRetracted
            ? `<div class="submit-error">本文已撤稿，读者评分入口已关闭。</div>`
            : `<form id="reader-rating-form" class="rating-form-box">
                <h3 style="margin-top:0">✍️ 提交你的读者评分 (${escapeHtml(p.article_id)})</h3>
                ${priorRatedNotice}
                <div class="muted-text" style="margin-bottom:10px">${
                  ratingGatewayOnline
                    ? "🟢 网关直连模式已就绪：提交时将在浏览器自动完成 SHA-256 防刷工作量证明（约 0.1 秒）并实时更新评分。"
                    : "🛡️ GitHub 实名认证模式：点击提交将一键打开已预填的 GitHub 评分核验单，由 GitHub Actions 自动校验账号年龄（≥30天）与非作者身份后计入档案。"
                }</div>
                <!-- Honeypot anti-bot field -->
                <input type="text" id="rr-hp-website" name="website" autocomplete="off" tabindex="-1" style="position:absolute;left:-9999px;opacity:0;height:0;width:0" />

                <div class="field-group">
                  <label>综合评分 (1–10 分) <span class="req">*</span></label>
                  <div class="score-picker" id="rr-score-picker">
                    ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
                      .map(
                        (n) =>
                          `<button type="button" class="score-pill ${n === 8 ? "active" : ""}" data-score="${n}">${n}</button>`
                      )
                      .join("")}
                  </div>
                </div>

                <div class="field-row-3">
                  <div class="field-group">
                    <label for="rr-clarity">可读性 (可选)</label>
                    <select id="rr-clarity">
                      <option value="">不单独打分</option>
                      ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} 分</option>`).join("")}
                    </select>
                  </div>
                  <div class="field-group">
                    <label for="rr-usefulness">创新启发 (可选)</label>
                    <select id="rr-usefulness">
                      <option value="">不单独打分</option>
                      ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} 分</option>`).join("")}
                    </select>
                  </div>
                  <div class="field-group">
                    <label for="rr-repro">复现价值 (可选)</label>
                    <select id="rr-repro">
                      <option value="">不单独打分</option>
                      ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n} 分</option>`).join("")}
                    </select>
                  </div>
                </div>

                ${
                  ratingGatewayOnline
                    ? `<div class="field-group">
                         <label for="rr-nick">读者署名 / 昵称 (可选)</label>
                         <input type="text" id="rr-nick" maxlength="32" placeholder="例如：Dr. Li / 物理系读者（留空自动生成匿名编号）" />
                       </div>`
                    : ""
                }

                <div class="field-group">
                  <div class="label-with-btn">
                    <label for="rr-comment">打分理由与学术简评 <span class="req">*</span></label>
                    <span id="rr-comment-count" class="muted-text">0 / 10 字符起</span>
                  </div>
                  <textarea id="rr-comment" rows="3" maxlength="1000" placeholder="请写下至少 10 字的实质评语（如方法亮点、复现体验或局限建议），防止无意义刷分..."></textarea>
                </div>

                <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
                  <button type="submit" id="btn-submit-rating" class="btn btn-card" disabled>
                    ${ratingGatewayOnline ? "🛡️ 完成防刷验证并提交评分" : "🛡️ 通过 GitHub 实名提交防刷评分 →"}
                  </button>
                  <span id="rr-status-msg" style="font-size:13px"></span>
                </div>
              </form>`
        }

        <h3>💬 已核验读者评议记录 (${reviews.length})</h3>
        <div class="reader-reviews-list">${reviewsHtml}</div>
      </div>`;

    if (isRetracted) return;

    let selectedScore = 8;
    const scoreBtns = container.querySelectorAll("#rr-score-picker .score-pill");
    scoreBtns.forEach((btn) => {
      btn.onclick = () => {
        selectedScore = Number(btn.dataset.score);
        scoreBtns.forEach((b) => b.classList.toggle("active", b === btn));
      };
    });

    const commentEl = document.getElementById("rr-comment");
    const countEl = document.getElementById("rr-comment-count");
    const submitBtn = document.getElementById("btn-submit-rating");
    const statusEl = document.getElementById("rr-status-msg");

    const updateBtn = () => {
      const len = commentEl.value.trim().length;
      countEl.textContent = `${len} / 10 字符起`;
      submitBtn.disabled = len < 10;
    };
    commentEl.addEventListener("input", updateBtn);
    updateBtn();

    document.getElementById("reader-rating-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const comment = commentEl.value.trim();
      if (comment.length < 10) return;

      const subscores = {};
      const cVal = document.getElementById("rr-clarity").value;
      const uVal = document.getElementById("rr-usefulness").value;
      const rVal = document.getElementById("rr-repro").value;
      if (cVal) subscores.clarity = Number(cVal);
      if (uVal) subscores.usefulness = Number(uVal);
      if (rVal) subscores.reproducibility = Number(rVal);

      if (!ratingGatewayOnline) {
        const issueUrl = buildPrefilledRatingIssueUrl(p.article_id, selectedScore, subscores, comment);
        localStorage.setItem(`airesearch_rated_${p.article_id}`, new Date().toLocaleDateString());
        window.open(issueUrl, "_blank", "noopener");
        statusEl.style.color = "var(--green)";
        statusEl.innerHTML = `✓ 已打开预填的 GitHub 实名评分单（若被拦截弹窗，请 <a href="${escapeHtml(issueUrl)}" target="_blank" rel="noopener">点击此处打开</a>）。`;
        return;
      }

      submitBtn.disabled = true;
      statusEl.style.color = "var(--ink-secondary)";
      statusEl.textContent = "🛡️ 正在获取防刷挑战并计算浏览器 SHA-256 工作量证明...";
      try {
        const chResp = await fetch(`${ratingApiBase}/api/rate/challenge?article_id=${encodeURIComponent(p.article_id)}`);
        const ch = await chResp.json();
        if (!chResp.ok || !ch.ok) throw new Error(ch.error || "Failed to get anti-abuse challenge");

        const solution = await solvePowChallenge(ch.nonce, p.article_id, Number(ch.difficulty_bits || 14));
        statusEl.textContent = "⏳ 正在核验并写入防刷评分档案...";

        const resp = await fetch(`${ratingApiBase}/api/rate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            article_id: p.article_id,
            score: selectedScore,
            subscores,
            comment,
            display_name: document.getElementById("rr-nick")?.value?.trim() || "",
            website: document.getElementById("rr-hp-website")?.value || "",
            challenge_token: ch.token,
            pow_solution: solution,
            client_fingerprint: getClientFingerprint(),
          }),
        });
        const res = await resp.json();
        if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);

        p.reader_ratings = res.reader_ratings;
        localStorage.setItem(`airesearch_rated_${p.article_id}`, new Date().toLocaleDateString());
        renderPapersList();
        renderRatingsTab(p);
        const newStatus = document.getElementById("rr-status-msg");
        if (newStatus) {
          newStatus.style.color = "var(--green)";
          newStatus.textContent =
            res.action === "updated"
              ? "✅ 防刷核验通过！已覆盖更新你此前对该论文的评分。"
              : "✅ 防刷核验通过！你的读者评分已实时计入防刷加权得分。";
        }
      } catch (err) {
        statusEl.style.color = "#c53030";
        statusEl.textContent = `拦截或失败：${err.message}`;
        submitBtn.disabled = false;
      }
    };
  }

  async function probeRatingGateway() {
    try {
      const resp = await fetch("/api/health", { method: "GET" });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok && Array.isArray(data.endpoints) && data.endpoints.includes("/api/rate")) {
          ratingGatewayOnline = true;
          ratingApiBase = "";
        }
      }
    } catch {
      ratingGatewayOnline = false;
    }
  }

  function handleDeepLinkFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const paperId = params.get("paper");
      const tabParam = params.get("tab");
      if (paperId) {
        const tabMap = {
          manuscript: "tab-manuscript",
          review: "tab-review",
          ratings: "tab-ratings",
          code: "tab-code",
          ip: "tab-code",
        };
        openPaperModal(paperId, tabMap[tabParam] || "tab-manuscript", false);
      }
    } catch {
      // ignore
    }
  }

  async function loadCatalog() {
    // Always revalidate catalog so newly published papers and verified reader ratings
    // bypass GitHub Pages' 10-minute CDN cache; fall back to bundled papers.js offline.
    try {
      const resp = await fetch(`data/papers.json?v=${Date.now()}`, { cache: "no-store" });
      if (resp.ok) {
        const fresh = await resp.json();
        if (fresh && Array.isArray(fresh.papers)) {
          return fresh;
        }
      }
    } catch {
      // offline or file:// protocol; fall back below
    }
    if (window.AIRESEARCH_CATALOG) {
      return window.AIRESEARCH_CATALOG;
    }
    const resp = await fetch("data/papers.json");
    return await resp.json();
  }

  async function init() {
    try {
      await probeRatingGateway();
      catalog = await loadCatalog();
      allPapers = catalog.papers || [];
      renderStats(allPapers, catalog.journal);
      populateDisciplineFilter(allPapers);
      applyLanguage();
      if (catalog.generated_at) {
        document.getElementById("catalog-updated").textContent = `Updated ${catalog.generated_at}`;
      }
      handleDeepLinkFromUrl();
    } catch (err) {
      document.getElementById("papers-list").innerHTML = `<div class="empty-state"><p>加载论文目录失败：${escapeHtml(err.message)}</p></div>`;
    }

    [
      "search-input",
      "filter-discipline",
      "filter-autonomy",
      "filter-license",
      "filter-format",
      "filter-tier",
      "sort-by",
      "filter-code-only",
      "filter-ai-data-only",
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", renderPapersList);
      el.addEventListener("change", renderPapersList);
    });

    document.getElementById("btn-reset-filters").onclick = () => {
      document.getElementById("search-input").value = "";
      document.getElementById("filter-discipline").value = "ALL";
      document.getElementById("filter-autonomy").value = "ALL";
      document.getElementById("filter-license").value = "ALL";
      document.getElementById("filter-format").value = "ALL";
      document.getElementById("filter-tier").value = "ALL";
      document.getElementById("filter-code-only").checked = false;
      const aiDataChk = document.getElementById("filter-ai-data-only");
      if (aiDataChk) aiDataChk.checked = false;
      renderPapersList();
    };

    document.getElementById("btn-lang-toggle").onclick = () => {
      currentLang = currentLang === "zh" ? "en" : "zh";
      localStorage.setItem("airesearch_lang", currentLang);
      applyLanguage();
    };

    document.getElementById("papers-list").addEventListener("click", (e) => {
      const openEl = e.target.closest("[data-open-id]");
      if (openEl) {
        openPaperModal(openEl.dataset.openId, "tab-manuscript");
        return;
      }
      const rateEl = e.target.closest("[data-open-ratings]");
      if (rateEl) {
        openPaperModal(rateEl.dataset.openRatings, "tab-ratings");
        return;
      }
      const ipEl = e.target.closest("[data-open-ip]");
      if (ipEl) {
        openPaperModal(ipEl.dataset.openIp, "tab-code");
      }
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("modal-close").onclick = closePaperModal;
    const closeXBtn = document.getElementById("modal-close-x");
    if (closeXBtn) closeXBtn.onclick = closePaperModal;
    document.getElementById("paper-modal").addEventListener("click", (e) => {
      if (e.target.id === "paper-modal") closePaperModal();
    });

    const readerScroller = document.getElementById("reader-scroll-container");
    if (readerScroller) {
      readerScroller.addEventListener("scroll", updateReaderScrollState, { passive: true });
    }
    const backTopBtn = document.getElementById("btn-reader-top");
    if (backTopBtn && readerScroller) {
      backTopBtn.onclick = () => readerScroller.scrollTo({ top: 0, behavior: "smooth" });
    }
    const toggleTocBtn = document.getElementById("btn-toggle-toc");
    if (toggleTocBtn) {
      toggleTocBtn.onclick = () => {
        readerTocHidden = !readerTocHidden;
        localStorage.setItem("airesearch_reader_toc_hidden", readerTocHidden ? "1" : "0");
        applyReaderPreferences();
      };
    }
    const fontDecBtn = document.getElementById("btn-font-dec");
    const fontIncBtn = document.getElementById("btn-font-inc");
    if (fontDecBtn) {
      fontDecBtn.onclick = () => {
        readerFontSize = Math.max(13.5, Number((readerFontSize - 1).toFixed(1)));
        localStorage.setItem("airesearch_reader_font", String(readerFontSize));
        applyReaderPreferences();
      };
    }
    if (fontIncBtn) {
      fontIncBtn.onclick = () => {
        readerFontSize = Math.min(22, Number((readerFontSize + 1).toFixed(1)));
        localStorage.setItem("airesearch_reader_font", String(readerFontSize));
        applyReaderPreferences();
      };
    }
    const themeBtn = document.getElementById("btn-reader-theme");
    if (themeBtn) {
      themeBtn.onclick = () => {
        const order = ["light", "sepia", "dark"];
        readerTheme = order[(order.indexOf(readerTheme) + 1) % order.length];
        localStorage.setItem("airesearch_reader_theme", readerTheme);
        applyReaderPreferences();
      };
    }

    // Figure lightbox close handlers
    const lbBackdrop = document.getElementById("figure-lightbox");
    const lbClose = document.getElementById("lightbox-close");
    if (lbClose) lbClose.onclick = closeFigureLightbox;
    if (lbBackdrop) {
      lbBackdrop.addEventListener("click", (e) => {
        if (e.target === lbBackdrop) closeFigureLightbox();
      });
    }

    document.getElementById("btn-copy-permalink").onclick = async () => {
      const btn = document.getElementById("btn-copy-permalink");
      try {
        await navigator.clipboard?.writeText(window.location.href);
        btn.textContent = t("copiedLink");
        setTimeout(() => (btn.textContent = t("copyLink")), 1800);
      } catch {
        // ignore
      }
    };

    document.getElementById("btn-print-paper").onclick = () => {
      const activePaper = allPapers.find((x) => x.article_id === currentPaperId);
      // For native PDF manuscripts on the Manuscript tab, open the original PDF directly so the browser prints crisp native vector PDF pages
      if (
        activePaper &&
        currentTabId === "tab-manuscript" &&
        (activePaper.manuscript_format || "").toLowerCase() === "pdf" &&
        activePaper.links?.manuscript
      ) {
        window.open(activePaper.links.manuscript, "_blank", "noopener");
        return;
      }
      const origTitle = document.title;
      if (activePaper) {
        document.title = `${activePaper.article_id} — ${activePaper.title} — AIResearch`;
      }
      const restore = () => {
        document.title = origTitle;
        window.removeEventListener("afterprint", restore);
      };
      window.addEventListener("afterprint", restore);
      window.print();
      setTimeout(restore, 1500);
    };

    // If KaTeX finished loading asynchronously after a paper was already opened, seamlessly upgrade math in place
    window.addEventListener("airesearch-katex-ready", () => {
      if (currentPaperId && !lastRenderedWithKatex && !document.getElementById("paper-modal").classList.contains("hidden")) {
        const scroller = document.getElementById("reader-scroll-container");
        const savedScroll = scroller ? scroller.scrollTop : 0;
        openPaperModal(currentPaperId, currentTabId, false);
        if (scroller) scroller.scrollTop = savedScroll;
      }
    });

    // Global SHA-256 Verifier Modal
    const verifyModal = document.getElementById("verify-modal");
    const verifyDrop = document.getElementById("global-verify-dropzone");
    const verifyFile = document.getElementById("global-verify-file");
    const verifyHashInput = document.getElementById("global-verify-hash");

    document.getElementById("btn-verify-tool").onclick = () => verifyModal.classList.remove("hidden");
    document.getElementById("verify-close").onclick = () => verifyModal.classList.add("hidden");
    verifyModal.addEventListener("click", (e) => {
      if (e.target.id === "verify-modal") verifyModal.classList.add("hidden");
    });

    verifyDrop.onclick = () => verifyFile.click();
    verifyDrop.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        verifyFile.click();
      }
    };
    const handleVerifyFile = async (f) => {
      if (!f) return;
      try {
        const hex = await computeSha256Hex(f);
        verifyHashInput.value = hex;
        verifyHashGlobally(hex, f.name);
      } catch (err) {
        document.getElementById("global-verify-result").classList.remove("hidden");
        document.getElementById("global-verify-result").innerHTML = `<div class="submit-error">${escapeHtml(err.message)}</div>`;
      }
    };
    verifyFile.onchange = () => handleVerifyFile(verifyFile.files?.[0]);
    ["dragenter", "dragover"].forEach((ev) =>
      verifyDrop.addEventListener(ev, (e) => {
        e.preventDefault();
        verifyDrop.classList.add("drag-active");
      })
    );
    ["dragleave", "drop"].forEach((ev) =>
      verifyDrop.addEventListener(ev, (e) => {
        e.preventDefault();
        verifyDrop.classList.remove("drag-active");
      })
    );
    verifyDrop.addEventListener("drop", (e) => handleVerifyFile(e.dataTransfer?.files?.[0]));
    document.getElementById("btn-run-hash-verify").onclick = () => verifyHashGlobally(verifyHashInput.value);
    document.getElementById("global-verify-result").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-jump-paper]");
      if (btn) {
        verifyModal.classList.add("hidden");
        openPaperModal(btn.dataset.jumpPaper, "tab-code");
      }
    });

    // Submission Guide Modal
    document.getElementById("btn-submit-guide").onclick = () => document.getElementById("guide-modal").classList.remove("hidden");
    document.getElementById("guide-close").onclick = () => document.getElementById("guide-modal").classList.add("hidden");
    document.getElementById("guide-modal").addEventListener("click", (e) => {
      if (e.target.id === "guide-modal") document.getElementById("guide-modal").classList.add("hidden");
    });

    // Keyboard shortcuts: Escape closes lightbox/modals, '/' focuses search
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const lb = document.getElementById("figure-lightbox");
        if (lb && !lb.classList.contains("hidden")) {
          closeFigureLightbox();
          return;
        }
        if (!document.getElementById("paper-modal").classList.contains("hidden")) closePaperModal();
        document.getElementById("guide-modal").classList.add("hidden");
        verifyModal.classList.add("hidden");
      } else if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")) {
        e.preventDefault();
        document.getElementById("search-input").focus();
      }
    });

    window.addEventListener("popstate", handleDeepLinkFromUrl);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
