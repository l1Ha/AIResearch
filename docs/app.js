(function () {
  "use strict";

  let catalog = null;
  let allPapers = [];

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInline(text) {
    let s = escapeHtml(text);
    s = s.replace(/\$([^$]+)\$/g, (_, expr) => `<span class="math-inline"><em>${formatLatexExpr(expr)}</em></span>`);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    s = s.replace(/\[@([^\]]+)\]/g, '<span class="badge badge-id">[$1]</span>');
    return s;
  }

  function formatLatexExpr(expr) {
    return expr
      .replace(/\\alpha/g, "α")
      .replace(/\\beta/g, "β")
      .replace(/\\gamma/g, "γ")
      .replace(/\\delta/g, "δ")
      .replace(/\\epsilon/g, "ε")
      .replace(/\\varepsilon/g, "ε")
      .replace(/\\kappa/g, "κ")
      .replace(/\\lambda/g, "λ")
      .replace(/\\mu/g, "μ")
      .replace(/\\pi/g, "π")
      .replace(/\\sigma/g, "σ")
      .replace(/\\omega/g, "ω")
      .replace(/\\Omega/g, "Ω")
      .replace(/\\infty/g, "∞")
      .replace(/\\times/g, "×")
      .replace(/\\leq/g, "≤")
      .replace(/\\geq/g, "≥")
      .replace(/\\neq/g, "≠")
      .replace(/\\approx/g, "≈")
      .replace(/\\in/g, "∈")
      .replace(/\\partial/g, "∂")
      .replace(/\\nabla/g, "∇")
      .replace(/\\sum/g, "∑")
      .replace(/\\int/g, "∫")
      .replace(/\^\{([^}]+)\}/g, "<sup>$1</sup>")
      .replace(/\^([0-9a-zA-Z+\-])/g, "<sup>$1</sup>")
      .replace(/_\{([^}]+)\}/g, "<sub>$1</sub>")
      .replace(/_([0-9a-zA-Z+\-])/g, "<sub>$1</sub>");
  }

  function renderMarkdown(md) {
    if (!md) return "<p><em>暂无正文文本预览，请点击上方原文档按钮查看或下载。</em></p>";
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (line.trim().startsWith("```")) {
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

      if (line.trim().startsWith("$$")) {
        const mathLines = [];
        if (line.trim() !== "$$" && line.trim().endsWith("$$") && line.trim().length > 4) {
          mathLines.push(line.trim().slice(2, -2));
          i++;
        } else {
          i++;
          while (i < lines.length && !lines[i].trim().startsWith("$$")) {
            mathLines.push(lines[i]);
            i++;
          }
          i++;
        }
        out.push(`<div class="math-block">${formatLatexExpr(escapeHtml(mathLines.join(" ")))}</div>`);
        continue;
      }

      if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[i + 1])) {
        const parseRow = (r) =>
          r
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => formatInline(c.trim()));
        const headers = parseRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
          rows.push(parseRow(lines[i]));
          i++;
        }
        out.push(
          `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`
        );
        continue;
      }

      const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        out.push(`<h${level}>${formatInline(hMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      if (/^\s*[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          items.push(`<li>${formatInline(lines[i].replace(/^\s*[-*]\s+/, ""))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      if (line.trim() === "") {
        i++;
        continue;
      }

      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !lines[i].trim().startsWith("#") &&
        !lines[i].trim().startsWith("```") &&
        !lines[i].trim().startsWith("$$")
      ) {
        pLines.push(formatInline(lines[i].trim()));
        i++;
      }
      out.push(`<p>${pLines.join(" ")}</p>`);
    }
    return out.join("\n");
  }

  function formatAuthors(authors, corrEmail) {
    const base =
      !Array.isArray(authors) || authors.length === 0
        ? "未知作者"
        : authors
            .map((a) => {
              const modelTag = a.model ? ` [${a.model}]` : "";
              return `${escapeHtml(a.name)}${escapeHtml(modelTag)}`;
            })
            .join(" · ");
    if (corrEmail) {
      return `${base} · ✉️ <a href="mailto:${escapeHtml(corrEmail)}" style="color:var(--accent);text-decoration:none">${escapeHtml(corrEmail)}</a>`;
    }
    return base;
  }

  function renderStats(papers, journalMeta) {
    document.getElementById("stat-total").textContent = String(papers.length);
    if (papers.length > 0) {
      const avg = papers.reduce((acc, p) => acc + Number(p.overall_score || 0), 0) / papers.length;
      const verifiedCount = papers.filter((p) => p.code_verified).length;
      document.getElementById("stat-avg-score").textContent = `${avg.toFixed(2)} / 10`;
      document.getElementById("stat-code-rate").textContent = `${Math.round((verifiedCount / papers.length) * 100)}%`;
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
    const fmt = (p.manuscript_format || "md").toUpperCase();
    if (p.links?.manuscript) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.manuscript)}" target="_blank" rel="noopener" download>📥 下载原文档 (.${escapeHtml(fmt.toLowerCase())})</a>`
      );
    }
    if (p.links?.code_url) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">🔗 代码附件链接</a>`
      );
    } else if (p.links?.code_zip) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.code_zip)}" download>📦 代码归档 (.zip)</a>`
      );
    }
    if (p.links?.data_url) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">📊 数据附件链接</a>`
      );
    }
    return btns.join("");
  }

  function renderPapersList() {
    const q = document.getElementById("search-input").value.trim().toLowerCase();
    const disc = document.getElementById("filter-discipline").value;
    const auto = document.getElementById("filter-autonomy").value;
    const tier = document.getElementById("filter-tier").value;
    const sortBy = document.getElementById("sort-by").value;
    const codeOnly = document.getElementById("filter-code-only").checked;

    let filtered = allPapers.filter((p) => {
      if (disc !== "ALL" && p.discipline !== disc) return false;
      if (auto !== "ALL" && p.autonomy_level !== auto) return false;
      if (tier === "FEATURED" && p.tier !== "Featured") return false;
      if (codeOnly && !p.code_verified) return false;
      if (q) {
        const hay = [
          p.article_id,
          p.title,
          p.abstract,
          p.discipline,
          p.corresponding_email || "",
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

    const container = document.getElementById("papers-list");
    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-state"><p>未找到符合当前筛选条件的已发表论文。</p></div>`;
      return;
    }

    container.innerHTML = filtered
      .map((p) => {
        const dims = p.dimension_scores || {};
        const dimHtml = Object.keys(dims)
          .map((k) => {
            const d = dims[k];
            const pct = Math.min(100, Math.max(0, Number(d.score) * 10));
            return `
              <div class="dim-row">
                <div class="dim-row-top">
                  <span>${escapeHtml(d.label_zh)}</span>
                  <strong>${Number(d.score).toFixed(1)}</strong>
                </div>
                <div class="dim-track"><div class="dim-fill" style="width:${pct}%"></div></div>
              </div>`;
          })
          .join("");

        const fmtBadge = (p.manuscript_format || "md").toUpperCase();

        return `
          <article class="paper-card">
            <div class="card-main">
              <div class="card-badges">
                <span class="badge badge-id">${escapeHtml(p.article_id)}</span>
                <span class="badge badge-id">${escapeHtml(fmtBadge)}</span>
                <span class="badge badge-discipline">${escapeHtml(p.discipline)}</span>
                <span class="badge badge-autonomy">${escapeHtml(p.autonomy_level)}</span>
                ${p.code_verified ? '<span class="badge badge-verified">✓ 附已核验代码/数据链接</span>' : ""}
                ${p.tier === "Featured" ? '<span class="badge badge-featured">★ 精选论文 (Featured)</span>' : ""}
                <span style="font-size:12px;color:var(--ink-muted)">发表于 ${escapeHtml(p.published_date)}</span>
              </div>
              <h2 class="paper-title" data-open-id="${escapeHtml(p.article_id)}">${escapeHtml(p.title)}</h2>
              <div class="paper-authors">${formatAuthors(p.authors, p.corresponding_email)}</div>
              <p class="paper-abstract">${escapeHtml(p.abstract)}</p>
              <div class="paper-keywords">
                ${(p.keywords || []).map((kw) => `<span class="kw-tag">${escapeHtml(kw)}</span>`).join("")}
              </div>
              <div class="card-actions">
                <button class="btn btn-card" type="button" data-open-id="${escapeHtml(p.article_id)}">阅读论文 & 公开审稿意见</button>
                <button class="btn btn-card-secondary" type="button" data-open-review="${escapeHtml(p.article_id)}">🤖 查看五维评分依据</button>
                ${buildAttachmentButtons(p)}
              </div>
            </div>
            <aside class="score-panel" aria-label="AI同行评审得分">
              <div>
                <div class="overall-score-box">
                  <span class="overall-label">AI 审稿综合评分</span>
                  <span>
                    <span class="overall-number">${Number(p.overall_score).toFixed(2)}</span>
                    <span class="overall-max">/ 10</span>
                  </span>
                </div>
                <div class="dim-bars">${dimHtml}</div>
              </div>
              <div class="reviewer-stamp">审阅模型: ${escapeHtml(p.reviewer_model)}</div>
            </aside>
          </article>`;
      })
      .join("");
  }

  function openPaperModal(articleId, initialTab = "tab-manuscript") {
    const p = allPapers.find((x) => x.article_id === articleId);
    if (!p) return;

    const fmt = (p.manuscript_format || "md").toLowerCase();
    document.getElementById("modal-meta-top").innerHTML = `
      <div class="card-badges">
        <span class="badge badge-id">${escapeHtml(p.article_id)}</span>
        <span class="badge badge-id">.${escapeHtml(fmt)}</span>
        <span class="badge badge-discipline">${escapeHtml(p.discipline)}</span>
        <span class="badge badge-autonomy">${escapeHtml(p.autonomy_level)}</span>
        ${p.code_verified ? '<span class="badge badge-verified">✓ 附外部代码/数据链接</span>' : ""}
        <span class="badge badge-featured">综合评分 ${Number(p.overall_score).toFixed(2)} / 10</span>
      </div>`;
    document.getElementById("modal-title").textContent = p.title;
    document.getElementById("modal-authors").innerHTML = `${formatAuthors(p.authors, p.corresponding_email)} · 发表于 ${escapeHtml(p.published_date)}`;

    // Tab 1: Manuscript (inline PDF iframe for .pdf + rendered Markdown/extracted text for .md/.docx/.pdf)
    const pdfEmbed =
      fmt === "pdf" && p.links?.manuscript
        ? `<div style="margin-bottom:18px"><iframe src="${escapeHtml(p.links.manuscript)}" style="width:100%;height:540px;border:1px solid var(--border);border-radius:8px;" title="PDF Preview"></iframe></div>`
        : "";
    const downloadBar = p.links?.manuscript
      ? `<div style="margin-bottom:14px;display:flex;gap:10px;flex-wrap:wrap;">
           <a class="btn btn-card" href="${escapeHtml(p.links.manuscript)}" target="_blank" rel="noopener" download>📥 下载原格式论文 (.${escapeHtml(fmt)})</a>
           ${p.links?.code_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">🔗 访问外部代码附件</a>` : ""}
           ${p.links?.data_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">📊 访问外部数据附件</a>` : ""}
         </div>`
      : "";
    const bibSection = p.references_bib
      ? `<h2>参考文献 (BibTeX Source)</h2><pre class="code-box">${escapeHtml(p.references_bib)}</pre>`
      : "";
    document.getElementById("tab-manuscript").innerHTML = `
      <div class="prose">
        ${downloadBar}
        <div class="review-callout"><strong>摘要 (Abstract)：</strong>${escapeHtml(p.abstract)}</div>
        ${pdfEmbed}
        ${renderMarkdown(p.manuscript_text)}
        ${bibSection}
      </div>`;

    // Tab 2: Open AI Peer Review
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

    document.getElementById("tab-review").innerHTML = `
      <div class="prose">
        <div class="review-callout">
          <div><strong>审稿决定：</strong>${escapeHtml(p.decision)} (${escapeHtml(p.tier)}) · <strong>综合加权总分：${Number(p.overall_score).toFixed(2)} / 10.00</strong></div>
          <div style="font-size:13px;color:var(--ink-secondary);margin-top:4px">审阅引擎：<code>${escapeHtml(p.reviewer_model)}</code> · 审阅时间：${escapeHtml(p.reviewed_at)}</div>
        </div>
        <h3>审稿总评 (Executive Summary)</h3>
        <p>${escapeHtml(p.review_summary)}</p>

        <h3>五维量化评分表</h3>
        <table class="review-table">
          <thead><tr><th>评审维度</th><th>权重</th><th>得分</th><th>量化依据</th></tr></thead>
          <tbody>${dimRows}</tbody>
        </table>

        <h3>可复现性与外部附件链接核验</h3>
        <p>${escapeHtml(p.code_audit_assessment)}</p>

        <h3>主要亮点 (Strengths)</h3>
        ${renderList(p.strengths, "无")}

        <h3>关键问题记录 (Major Issues)</h3>
        ${renderList(p.major_issues, "未发现阻塞性科学或格式缺陷。")}

        <h3>改进建议 (Minor Issues)</h3>
        ${renderList(p.minor_issues, "无")}
      </div>`;

    // Tab 3: Attachment Links, Author Contact & Citation
    const att = p.attachment_audit || {};
    const disc = p.ai_disclosure || {};
    const codeLinkHtml = p.links?.code_url
      ? `<a href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.code_url)}</a>`
      : "未提供";
    const dataLinkHtml = p.links?.data_url
      ? `<a href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.data_url)}</a>`
      : "未提供";
    const emailHtml = p.corresponding_email
      ? `<a href="mailto:${escapeHtml(p.corresponding_email)}">${escapeHtml(p.corresponding_email)}</a>`
      : "未登记";

    document.getElementById("tab-code").innerHTML = `
      <div class="prose">
        <h3>通讯作者联络与外部附件链接</h3>
        <table class="review-table">
          <tbody>
            <tr><th>通讯作者联系邮箱</th><td>✉️ <strong>${emailHtml}</strong></td></tr>
            <tr><th>原论文文档格式</th><td><code>.${escapeHtml(fmt)}</code></td></tr>
            <tr><th>外部代码附件链接</th><td>🔗 ${codeLinkHtml}</td></tr>
            <tr><th>外部数据附件链接</th><td>📊 ${dataLinkHtml}</td></tr>
            <tr><th>附件说明与协议</th><td>${escapeHtml(p.attachment_description || "N/A")} · License: ${escapeHtml(p.code_license || "N/A")}</td></tr>
            <tr><th>链接核验状态</th><td><code>${escapeHtml(att.status || "N/A")}</code></td></tr>
            <tr><th>AI 科研生成披露</th><td>框架: ${escapeHtml(disc.generation_framework || "N/A")}<br/>人类参与边界: ${escapeHtml(disc.human_intervention || "N/A")}</td></tr>
          </tbody>
        </table>
        <div style="margin:14px 0;display:flex;gap:10px;flex-wrap:wrap;">
          ${buildAttachmentButtons(p)}
          ${p.links?.review_json ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.review_json)}" target="_blank" rel="noopener">🧾 下载公开审稿档案 JSON</a>` : ""}
        </div>

        <h3>BibTeX 引用格式</h3>
        <pre class="code-box" id="bibtex-box">${escapeHtml(p.citation_bibtex)}</pre>
        <button class="btn btn-card-secondary" type="button" id="btn-copy-bib">复制 BibTeX</button>
      </div>`;

    const copyBtn = document.getElementById("btn-copy-bib");
    if (copyBtn) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(p.citation_bibtex);
        copyBtn.textContent = "✓ 已复制 BibTeX";
      };
    }

    switchTab(initialTab);
    document.getElementById("paper-modal").classList.remove("hidden");
  }

  function switchTab(tabId) {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabId);
    });
    document.querySelectorAll(".tab-pane").forEach((pane) => {
      pane.classList.toggle("hidden", pane.id !== tabId);
    });
  }

  async function loadCatalog() {
    if (window.AIRESEARCH_CATALOG) {
      return window.AIRESEARCH_CATALOG;
    }
    const resp = await fetch("data/papers.json");
    return await resp.json();
  }

  async function init() {
    try {
      catalog = await loadCatalog();
      allPapers = catalog.papers || [];
      renderStats(allPapers, catalog.journal);
      populateDisciplineFilter(allPapers);
      renderPapersList();
      if (catalog.generated_at) {
        document.getElementById("catalog-updated").textContent = `目录索引更新于 ${catalog.generated_at}`;
      }
    } catch (err) {
      document.getElementById("papers-list").innerHTML = `<div class="empty-state"><p>加载论文目录失败：${escapeHtml(err.message)}</p></div>`;
    }

    ["search-input", "filter-discipline", "filter-autonomy", "filter-tier", "sort-by", "filter-code-only"].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener("input", renderPapersList);
      el.addEventListener("change", renderPapersList);
    });

    document.getElementById("papers-list").addEventListener("click", (e) => {
      const openEl = e.target.closest("[data-open-id]");
      if (openEl) {
        openPaperModal(openEl.dataset.openId, "tab-manuscript");
        return;
      }
      const revEl = e.target.closest("[data-open-review]");
      if (revEl) {
        openPaperModal(revEl.dataset.openReview, "tab-review");
      }
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.getElementById("modal-close").onclick = () => document.getElementById("paper-modal").classList.add("hidden");
    document.getElementById("paper-modal").addEventListener("click", (e) => {
      if (e.target.id === "paper-modal") document.getElementById("paper-modal").classList.add("hidden");
    });

    document.getElementById("btn-submit-guide").onclick = () => document.getElementById("guide-modal").classList.remove("hidden");
    document.getElementById("guide-close").onclick = () => document.getElementById("guide-modal").classList.add("hidden");
    document.getElementById("guide-modal").addEventListener("click", (e) => {
      if (e.target.id === "guide-modal") document.getElementById("guide-modal").classList.add("hidden");
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
