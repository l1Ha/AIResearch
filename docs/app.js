(function () {
  "use strict";

  let catalog = null;
  let allPapers = [];
  let readerRatings = { papers: {} };

  function ratingSummary(p) {
    const r = readerRatings.papers?.[p.article_id] || {};
    return { median: Number(r.median || 0), count: Number(r.count || 0), activeDays: Number(r.active_days || 0), status: r.status || "collecting", distribution: r.distribution || {} };
  }

  function readerRatingHtml(p) {
    const r = ratingSummary(p);
    const dist = [1, 2, 3, 4, 5].map((score) => `${score}★ ${Number(r.distribution[String(score)] || 0)}`).join(" · ");
    if (r.status !== "published") return `<div class="reader-rating"><strong>读者评分</strong><span class="reader-rating-muted">评分收集中（${r.count}/${Number(readerRatings.min_votes) || 10} 个合格账号，${r.activeDays}/${Number(readerRatings.min_vote_days) || 3} 个 UTC 日期）</span></div>`;
    return `<div class="reader-rating"><strong>读者评分</strong><span class="reader-rating-number">${r.median.toFixed(1)} / 5</span><span class="reader-rating-muted">${r.count} 个合格账号 · 中位数 · ${dist}</span></div>`;
  }

  function readerRatingUrl(p) {
    return `https://github.com/l1Ha/AIResearch/issues/new?template=reader_rating.yml&title=${encodeURIComponent(`[Reader Rating] ${p.article_id}`)}`;
  }

  function readerRatingControls(p) {
    const issueUrl = readerRatingUrl(p);
    return `<div class="reader-rating-box">
      <h3>读者评分（与 AI 审稿分开）</h3>
      ${readerRatingHtml(p)}
      <p class="reader-rating-muted">每个 GitHub 账号每篇论文一票；账号需注册满 30 天。重复账号只计最早一票，至少 10 个合格账号且投票跨越 3 个 UTC 日期后才显示分数。投票 Issue 公开；每个账号滚动 24 小时最多计入 10 篇。每日更新中位数与分布，读者评分不影响录用。关闭自己的投票 Issue 可撤回，管理员可排除无效票。GitHub 登录与年龄门槛不能彻底消除多账号攻击，请结合票数与分布解读。</p>
      <a class="btn btn-card-secondary" target="_blank" rel="noopener" href="${escapeHtml(issueUrl)}">使用 GitHub 账号评分</a>
    </div>`;
  }

  const LICENSE_EXPLAIN = {
    "CC-BY-4.0": "知识共享 署名 4.0 国际（允许分享与演绎，但必须完整保留原作者署名与 AIResearch 刊号）",
    "CC-BY-NC-4.0": "署名-非商业性使用 4.0（允许非商业学术传播，严禁未经作者书面许可的任何商业用途）",
    "CC-BY-NC-ND-4.0": "署名-非商业-禁止演绎 4.0（严禁商业用途，且严禁未经授权修改、翻译洗稿或篡改原文）",
    "All-Rights-Reserved-Academic-View": "作者保留全部著作权（仅授权 AIResearch 在线展示与读者标准学术引用，禁止未授权全文转载）",
  };

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function resolveAsset(src, articleId) {
    const raw = String(src || "").trim();
    if (!raw || /^(https?:|data:|\/)/.test(raw) || !articleId) return raw;
    return `papers/${articleId}/${raw.replace(/^\.\//, "")}`;
  }

  function formatInline(text, articleId) {
    let s = escapeHtml(text);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
      const url = resolveAsset(src, articleId);
      return `<img class="manuscript-figure" alt="${alt}" src="${url}" loading="lazy">`;
    });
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

  function renderMarkdown(md, articleId) {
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

      if (/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(line)) {
        out.push(`<figure class="manuscript-figure-wrap">${formatInline(line.trim(), articleId)}</figure>`);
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
        pLines.push(formatInline(lines[i].trim(), articleId));
        i++;
      }
      out.push(`<p>${pLines.join(" ")}</p>`);
    }
    return out.join("\n");
  }

  function formatAuthors(authors, corrEmail, cpHolder) {
    const base =
      !Array.isArray(authors) || authors.length === 0
        ? "未知作者"
        : authors
            .map((a) => {
              const modelTag = a.model ? ` [${a.model}]` : "";
              return `${escapeHtml(a.name)}${escapeHtml(modelTag)}`;
            })
            .join(" · ");
    const parts = [base];
    if (corrEmail) {
      parts.push(
        `✉️ <a href="mailto:${escapeHtml(corrEmail)}" style="color:var(--accent);text-decoration:none">${escapeHtml(corrEmail)}</a>`
      );
    }
    if (cpHolder) {
      parts.push(`© ${escapeHtml(cpHolder)}`);
    }
    return parts.join(" · ");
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
    const fmt = (p.manuscript_format || "md").toLowerCase();
    if (p.links?.manuscript) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.manuscript)}" target="_blank" rel="noopener" download>📥 下载原稿 (.${escapeHtml(fmt)})</a>`
      );
    }
    if (p.links?.code_url) {
      btns.push(
        `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">🔗 代码附件链接</a>`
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
        const cp = p.copyright || {};
        const licBadge = cp.paper_license || "CC-BY-NC-4.0";

        return `
          <article class="paper-card">
            <div class="card-main">
              <div class="card-badges">
                <span class="badge badge-id">${escapeHtml(p.article_id)}</span>
                <span class="badge badge-id">${escapeHtml(fmtBadge)}</span>
                <span class="badge badge-discipline">${escapeHtml(p.discipline)}</span>
                <span class="badge badge-autonomy">${escapeHtml(p.autonomy_level)}</span>
                <span class="badge badge-id" title="作者保留 100% 原始著作权">⚖️ ${escapeHtml(licBadge)}</span>
                ${p.code_verified ? '<span class="badge badge-verified">✓ 附已核验代码/数据链接</span>' : ""}
                ${p.tier === "Featured" ? '<span class="badge badge-featured">★ 精选论文 (Featured)</span>' : ""}
                <span style="font-size:12px;color:var(--ink-muted)">发表于 ${escapeHtml(p.published_date)}</span>
              </div>
              <h2 class="paper-title" data-open-id="${escapeHtml(p.article_id)}">${escapeHtml(p.title)}</h2>
              <div class="paper-authors">${formatAuthors(p.authors, p.corresponding_email, cp.holder)}</div>
              <p class="paper-abstract">${escapeHtml(p.abstract)}</p>
              ${readerRatingHtml(p)}
              <div class="paper-keywords">
                ${(p.keywords || []).map((kw) => `<span class="kw-tag">${escapeHtml(kw)}</span>`).join("")}
              </div>
              <div class="card-actions">
                <button class="btn btn-card" type="button" data-open-id="${escapeHtml(p.article_id)}">阅读论文 & 公开审稿意见</button>
                <button class="btn btn-card-secondary" type="button" data-open-ip="${escapeHtml(p.article_id)}">⚖️ 版权存证与引用</button>
                <a class="btn btn-card-secondary" href="${escapeHtml(readerRatingUrl(p))}" target="_blank" rel="noopener">提交公开读者评分</a>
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
    const cp = p.copyright || {};
    const lic = cp.paper_license || "CC-BY-NC-4.0";

    document.getElementById("modal-meta-top").innerHTML = `
      <div class="card-badges">
        <span class="badge badge-id">${escapeHtml(p.article_id)}</span>
        <span class="badge badge-id">.${escapeHtml(fmt)}</span>
        <span class="badge badge-discipline">${escapeHtml(p.discipline)}</span>
        <span class="badge badge-autonomy">${escapeHtml(p.autonomy_level)}</span>
        <span class="badge badge-id">⚖️ ${escapeHtml(lic)}</span>
        <span class="badge badge-featured">综合评分 ${Number(p.overall_score).toFixed(2)} / 10</span>
      </div>`;
    document.getElementById("modal-title").textContent = p.title;
    document.getElementById("modal-authors").innerHTML = `${formatAuthors(
      p.authors,
      p.corresponding_email,
      cp.holder
    )} · 发表于 ${escapeHtml(p.published_date)}`;

    // Tab 1: Manuscript with Copyright Protection Notice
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
      <div class="prose">
        ${downloadBar}
        <div class="review-callout"><strong>摘要 (Abstract)：</strong>${escapeHtml(p.abstract)}</div>
        ${pdfEmbed}
        ${renderMarkdown(p.manuscript_text, p.article_id)}
        ${bibSection}
        ${copyrightFooterNotice}
      </div>`;

    // Tab 2: Open AI Peer Review & IP Attribution Audit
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
        ${readerRatingControls(p)}
        <h3>审稿总评 (Executive Summary)</h3>
        <p>${escapeHtml(p.review_summary)}</p>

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
      </div>`;

    // Tab 3: Digital Copyright Certificate, Attachment Links & BibTeX Citation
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
        <h3>⚖️ 数字著作权与首发优先权存证证书 (Digital IP & Priority Certificate)</h3>
        <table class="review-table">
          <tbody>
            <tr><th>正式出版刊号</th><td><code>${escapeHtml(p.article_id)}</code> · 确权发布时间：<code>${escapeHtml(p.published_at)}</code></td></tr>
            <tr><th>著作权持有人</th><td><strong>© ${escapeHtml(cp.holder || "The Author(s)")}</strong>（作者保留 100% 原始著作权，未转让给期刊）</td></tr>
            <tr><th>论文文本许可协议</th><td><strong>${escapeHtml(lic)}</strong> — ${escapeHtml(LICENSE_EXPLAIN[lic] || lic)}</td></tr>
            <tr><th>原稿 SHA-256 存证指纹</th><td><code style="word-break:break-all">${escapeHtml(cp.manuscript_sha256 || "N/A")}</code></td></tr>
            <tr><th>商业大模型训练抓取许可</th><td>${
              cp.allow_commercial_ai_training
                ? "作者允许遵循协议的训练使用"
                : "🚫 <strong>禁止任何未经版权持有人书面许可的商业大模型训练抓取 (Commercial AI Training Opt-Out)</strong>"
            }</td></tr>
            <tr><th>通讯作者联系邮箱</th><td>✉️ <strong>${emailHtml}</strong></td></tr>
            <tr><th>外部代码附件链接</th><td>🔗 ${codeLinkHtml}（代码独立许可证：<code>${escapeHtml(p.code_license || "N/A")}</code>）</td></tr>
            <tr><th>外部数据附件链接</th><td>📊 ${dataLinkHtml}（链接核验状态：<code>${escapeHtml(att.status || "N/A")}</code>）</td></tr>
            <tr><th>人机智力贡献分工披露</th><td>框架: ${escapeHtml(disc.generation_framework || "N/A")}<br/>人类智力贡献与边界: ${escapeHtml(disc.human_intervention || "N/A")}</td></tr>
          </tbody>
        </table>
        <div style="margin:14px 0;display:flex;gap:10px;flex-wrap:wrap;">
          ${buildAttachmentButtons(p)}
          ${p.links?.review_json ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.review_json)}" target="_blank" rel="noopener">🧾 下载含 SHA-256 的确权出版档案 JSON</a>` : ""}
        </div>

        <h3>法定学术引用格式 (BibTeX — 引用或演绎必须保留完整署名)</h3>
        <pre class="code-box" id="bibtex-box">${escapeHtml(p.citation_bibtex)}</pre>
        <button class="btn btn-card-secondary" type="button" id="btn-copy-bib">复制 BibTeX 标准署名引用</button>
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
    // Always revalidate the catalog: papers.js/papers.json are served with a
    // 10-minute CDN max-age, which made newly published articles invisible to
    // returning readers until the cache expired. Fall back to the preloaded
    // inline catalog only when the live request fails.
    try {
      const resp = await fetch(`data/papers.json?v=${Date.now()}`, { cache: "no-store" });
      if (resp.ok) {
        const fresh = await resp.json();
        if (fresh && Array.isArray(fresh.papers)) {
          return fresh;
        }
      }
    } catch (err) {
      // offline or blocked; use the bundled snapshot below
    }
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
      try {
        const ratingResp = await fetch(`data/reader_ratings.json?v=${Date.now()}`, { cache: "no-store" });
        if (ratingResp.ok) readerRatings = await ratingResp.json();
      } catch (err) {
        readerRatings = { papers: {} };
      }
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
      const ipEl = e.target.closest("[data-open-ip]");
      if (ipEl) {
        openPaperModal(ipEl.dataset.openIp, "tab-code");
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
