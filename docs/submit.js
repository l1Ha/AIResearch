(function () {
  "use strict";

  const DRAFT_KEY = "airesearch_submission_draft_v3";
  const EMAIL_RE = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;
  const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
  const GITHUB_RE = /^[A-Za-z0-9](?:[A-Za-z0-9\-]{0,37}[A-Za-z0-9])?$/;
  const CREDIT_ROLES = [
    "Conceptualization",
    "Methodology",
    "Software",
    "Validation",
    "Formal Analysis",
    "Data Curation",
    "Visualization",
    "Writing - Original Draft",
    "Writing - Review & Editing",
    "Supervision",
  ];
  const PLACEHOLDER_EMAILS = new Set([
    "your.real.email@institution.edu",
    "your@email.com",
    "author@example.com",
    "test@example.com",
    "example@example.com",
    "name@university.edu",
  ]);
  const PLACEHOLDER_MARKERS = ["在此填写论文标题", "在此填写论文摘要", "corresponding author name", "your institution"];
  const ALLOWED_EXTS = new Set(["md", "tex", "pdf", "docx"]);
  const MAX_MB = 25;

  function isPlaceholderEmail(email) {
    const low = String(email || "").trim().toLowerCase();
    return Boolean(low) && (PLACEHOLDER_EMAILS.has(low) || low.endsWith("@example.com") || low.endsWith("@example.org"));
  }

  function isValidOrcid(raw) {
    const clean = String(raw || "")
      .trim()
      .replace(/^https?:\/\/orcid\.org\//i, "")
      .toUpperCase();
    if (!clean) return { ok: true, clean: "" };
    if (!ORCID_RE.test(clean) || clean === "0000-0000-0000-0000") {
      return { ok: false, clean, reason: "ORCID 格式应为 0000-0002-1825-0097（不能为全零占位符）" };
    }
    const digits = clean.replace(/-/g, "");
    let total = 0;
    for (let i = 0; i < 15; i++) {
      total = (total + Number(digits[i])) * 2;
    }
    const rem = total % 11;
    const res = (12 - rem) % 11;
    const expected = res === 10 ? "X" : String(res);
    if (digits[15] !== expected) {
      return { ok: false, clean, reason: `ORCID 校验位错误（应以 ${expected} 结尾）` };
    }
    return { ok: true, clean };
  }

  let selectedFile = null;
  let selectedFileSha256 = "";
  let extractedPreviewText = "";
  let currentBlobUrl = null;
  let directApiAvailable = false;
  let apiBaseUrl = "";
  let mdPreviewMode = "rendered";

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isValidHttpUrl(str) {
    if (!str) return true;
    try {
      const u = new URL(str.trim());
      return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.includes(".");
    } catch {
      return false;
    }
  }

  function slugify(title) {
    const ascii = String(title || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36);
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const rand = Math.random().toString(36).slice(2, 6);
    return `${ym}-${ascii || "manuscript"}-${rand}`;
  }

  async function computeSha256Hex(file) {
    const buf = await file.arrayBuffer();
    if (window.crypto && window.crypto.subtle) {
      const hashBuf = await window.crypto.subtle.digest("SHA-256", buf);
      return Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    return "";
  }

  /**
   * Robust browser .docx text extractor using ZIP End-of-Central-Directory (EOCD) + Central Directory.
   * Works reliably even when Word/Google Docs/LibreOffice sets bit 3 (data descriptor, local compSize == 0).
   */
  async function extractDocxInBrowser(file) {
    const buf = await file.arrayBuffer();
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const decoder = new TextDecoder("utf-8");

    // 1. Locate End of Central Directory (signature 0x06054b50) scanning backwards
    let eocdOffset = -1;
    const minOff = Math.max(0, bytes.length - 65557);
    for (let pos = bytes.length - 22; pos >= minOff; pos--) {
      if (view.getUint32(pos, true) === 0x06054b50) {
        eocdOffset = pos;
        break;
      }
    }
    if (eocdOffset < 0) {
      return `[Word 文档已加载: ${file.name} (${(file.size / 1024).toFixed(1)} KB)]`;
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    // 2. Walk Central Directory to find word/document.xml with exact compSize & localHeaderOffset
    let pos = cdOffset;
    for (let i = 0; i < totalEntries && pos + 46 <= bytes.length; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const method = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localHeaderOffset = view.getUint32(pos + 42, true);
      const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

      if (name === "word/document.xml") {
        if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
          break;
        }
        const localNameLen = view.getUint16(localHeaderOffset + 26, true);
        const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const compData = bytes.subarray(dataStart, dataStart + compSize);

        let xmlText = "";
        if (method === 0) {
          xmlText = decoder.decode(compData);
        } else if (method === 8 && typeof DecompressionStream !== "undefined") {
          const ds = new DecompressionStream("deflate-raw");
          const writer = ds.writable.getWriter();
          writer.write(compData);
          writer.close();
          const decompBuf = await new Response(ds.readable).arrayBuffer();
          xmlText = decoder.decode(decompBuf);
        } else {
          return `[Word 文档已就绪: ${file.name} (${(file.size / 1024).toFixed(1)} KB)]`;
        }

        const xmlDoc = new DOMParser().parseFromString(xmlText, "application/xml");
        const paras = [];
        const pNodes = xmlDoc.getElementsByTagNameNS("*", "p");
        for (let pi = 0; pi < pNodes.length; pi++) {
          const tNodes = pNodes[pi].getElementsByTagNameNS("*", "t");
          let line = "";
          for (let ti = 0; ti < tNodes.length; ti++) {
            line += tNodes[ti].textContent || "";
          }
          if (line.trim()) paras.push(line.trim());
        }
        return paras.join("\n\n");
      }

      pos += 46 + nameLen + extraLen + commentLen;
    }

    return `[Word 文档已加载: ${file.name} (${(file.size / 1024).toFixed(1)} KB)]`;
  }

  function renderSimpleMarkdownPreview(md) {
    const lines = String(md || "").replace(/\r\n/g, "\n").slice(0, 8000).split("\n");
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim().startsWith("```")) {
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          buf.push(escapeHtml(lines[i]));
          i++;
        }
        i++;
        out.push(`<pre><code>${buf.join("\n")}</code></pre>`);
        continue;
      }
      const hm = line.match(/^(#{1,4})\s+(.+)$/);
      if (hm) {
        out.push(`<h${hm[1].length}>${escapeHtml(hm[2])}</h${hm[1].length}>`);
        i++;
        continue;
      }
      if (line.trim().startsWith("$$")) {
        const mb = [];
        if (line.trim().length > 4 && line.trim().endsWith("$$")) {
          mb.push(line.trim().slice(2, -2));
          i++;
        } else {
          i++;
          while (i < lines.length && !lines[i].trim().startsWith("$$")) {
            mb.push(lines[i]);
            i++;
          }
          i++;
        }
        out.push(`<div class="math-block">${escapeHtml(mb.join(" "))}</div>`);
        continue;
      }
      if (line.trim() === "") {
        i++;
        continue;
      }
      out.push(`<p>${escapeHtml(line)}</p>`);
      i++;
    }
    return out.join("\n");
  }

  function renderSimpleLatexPreview(tex) {
    let body = String(tex || "").replace(/(?<!\\)%[^\n]*/g, "");
    const mDoc = body.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
    if (mDoc) body = mDoc[1];
    body = body
      .slice(0, 10000)
      .replace(/\\(?:maketitle|tableofcontents|newpage|clearpage)\b/g, "")
      .replace(/(\\(?:section|subsection|subsubsection)\*?\{[^}]+\})/g, "\n\n$1\n\n")
      .replace(/(\\begin\{(?:figure\*?|table\*?|abstract|itemize|enumerate)\}(?:\[[^\]]*\])?)/g, "\n\n$1")
      .replace(/(\\end\{(?:figure\*?|table\*?|abstract|itemize|enumerate)\})/g, "$1\n\n");
    const fmtInline = (s) =>
      escapeHtml(s)
        .replace(/\\textbf\{([^{}]+)\}/g, "<strong>$1</strong>")
        .replace(/\\(?:emph|textit)\{([^{}]+)\}/g, "<em>$1</em>")
        .replace(/\\texttt\{([^{}]+)\}/g, "<code>$1</code>")
        .replace(/\\cite\w*(?:\[[^\]]*\])?\{([^}]+)\}/g, '<span class="badge badge-id">[$1]</span>');
    const out = [];
    const chunks = body.split(
      /(\\begin\{(?:equation|align|gather|multline|eqnarray)\*?\}[\s\S]*?\\end\{(?:equation|align|gather|multline|eqnarray)\*?\}|\\\[[\s\S]*?\\\])/
    );
    chunks.forEach((ch) => {
      const c = ch.trim();
      if (!c) return;
      if (/^\\(?:begin\{(?:equation|align|gather|multline|eqnarray)|\[)/.test(c)) {
        const inner = c.replace(/^\\begin\{[^}]+\}|\\end\{[^}]+\}$|^\\\[|\\\]$/g, "").trim();
        out.push(`<div class="math-block"><code>${escapeHtml(inner)}</code></div>`);
        return;
      }
      c.split(/\n\s*\n+/).forEach((para) => {
        const p = para.trim();
        if (!p) return;
        const ms = p.match(/^\\(section|subsection|subsubsection)\*?\{([^}]+)\}([\s\S]*)$/);
        if (ms) {
          const lvl = ms[1] === "section" ? 2 : ms[1] === "subsection" ? 3 : 4;
          out.push(`<h${lvl}>${fmtInline(ms[2])}</h${lvl}>`);
          if (ms[3].trim()) out.push(`<p>${fmtInline(ms[3].trim())}</p>`);
          return;
        }
        const cleaned = p
          .replace(/\\begin\{(?:abstract|figure\*?|table\*?|itemize|enumerate|center)\}(?:\[[^\]]*\])?|\\end\{(?:abstract|figure\*?|table\*?|itemize|enumerate|center)\}/g, "")
          .trim();
        if (cleaned) out.push(`<p>${fmtInline(cleaned)}</p>`);
      });
    });
    return out.join("\n") || `<pre>${escapeHtml(String(tex || "").slice(0, 4000))}</pre>`;
  }

  function renderMdPreviewBox() {
    const previewBox = document.getElementById("manuscript-preview-box");
    const ext = selectedFile ? selectedFile.name.split(".").pop().toLowerCase() : "md";
    if (mdPreviewMode === "rendered") {
      previewBox.innerHTML =
        ext === "tex" ? renderSimpleLatexPreview(extractedPreviewText) : renderSimpleMarkdownPreview(extractedPreviewText);
    } else {
      previewBox.innerHTML = `<pre style="white-space:pre-wrap;background:#fafbfd;color:var(--ink);border:1px solid var(--border)">${escapeHtml(
        extractedPreviewText.slice(0, 6000)
      )}</pre>`;
    }
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunk = 0x8000;
    const parts = [];
    for (let i = 0; i < bytes.length; i += chunk) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
    }
    return btoa(parts.join(""));
  }

  function createAuthorRow(defaults = {}) {
    const inferredType =
      defaults.author_type || (defaults.model ? "ai" : "human");
    const isAi = inferredType === "ai";
    const isCorr = !isAi && Boolean(defaults.corresponding);
    const isCoFirst = Boolean(defaults.equal_contribution);
    const selectedCredits = new Set(Array.isArray(defaults.credit_roles) ? defaults.credit_roles : []);
    const hasExtra = Boolean(defaults.orcid || defaults.github || defaults.homepage || selectedCredits.size > 0);

    const row = document.createElement("div");
    row.className = "author-card";
    row.innerHTML = `
      <div class="author-card-row1">
        <select class="a-type" aria-label="作者类型">
          <option value="human" ${!isAi ? "selected" : ""}>👤 人类作者</option>
          <option value="ai" ${isAi ? "selected" : ""}>🤖 AI 模型</option>
        </select>
        <input type="text" class="a-name" placeholder="${isAi ? "AI Agent 名称 *" : "人类作者姓名 *"}" value="${escapeHtml(defaults.name || "")}" />
        <input type="text" class="a-role" placeholder="${isAi ? "角色 (如 AI Lead Researcher)" : "角色 (如 第一作者 / 通讯作者)"}" value="${escapeHtml(defaults.role || "")}" />
        <input type="text" class="a-affil" placeholder="所属机构 / 实验室" value="${escapeHtml(defaults.affiliation || "")}" />
        <div class="author-card-controls">
          <button type="button" class="btn-move-up" title="上移作者顺序">↑</button>
          <button type="button" class="btn-move-down" title="下移作者顺序">↓</button>
          <button type="button" class="btn-remove-author" title="移除该作者">✕</button>
        </div>
      </div>
      <div class="author-card-row2">
        <input type="email" class="a-email ${isAi ? "hidden" : ""}" placeholder="${
      isCorr ? "通讯作者必填邮箱 (name@university.edu)" : "选填：其他人类作者可留邮箱或留空"
    }" value="${escapeHtml(defaults.email || "")}" />
        <input type="text" class="a-model ${isAi ? "" : "hidden"}" placeholder="AI 模型版本 * (如 gemini-2.5-pro / deepseek-r1)" value="${escapeHtml(
      defaults.model || ""
    )}" />
        <label class="author-flag-pill ${isAi ? "hidden" : ""}" title="支持对多位人类作者勾选，表示共同通讯作者 (*)">
          <input type="checkbox" class="a-corr" ${isCorr ? "checked" : ""} /> * 通讯 / 共同通讯
        </label>
        <label class="author-flag-pill" title="勾选多位作者表示共同第一作者 (†)">
          <input type="checkbox" class="a-cofirst" ${isCoFirst ? "checked" : ""} /> † 共同第一作者
        </label>
      </div>
      <details class="author-extra-details" ${hasExtra ? "open" : ""}>
        <summary>选填更多信息：ORCID、GitHub、个人主页、CRediT 贡献标签</summary>
        <div class="author-extra-grid">
          <input type="text" class="a-orcid ${isAi ? "hidden" : ""}" placeholder="ORCID (选填，如 0000-0002-1825-0097)" value="${escapeHtml(
      defaults.orcid || ""
    )}" />
          <input type="text" class="a-github ${isAi ? "hidden" : ""}" placeholder="GitHub 用户名 (选填，如 alice-lab)" value="${escapeHtml(
      defaults.github || ""
    )}" />
          <input type="url" class="a-homepage" placeholder="个人主页 / Google Scholar / 模型页 URL (选填)" value="${escapeHtml(
      defaults.homepage || ""
    )}" />
        </div>
        <div class="credit-pills-row">
          ${CREDIT_ROLES.map(
            (r) =>
              `<label class="ai-format-pill" style="padding:3px 8px;font-size:11px"><input type="checkbox" class="a-credit" value="${escapeHtml(
                r
              )}" ${selectedCredits.has(r) ? "checked" : ""} /> ${escapeHtml(r)}</label>`
          ).join("")}
        </div>
      </details>
    `;

    const syncRowMode = () => {
      const aiNow = row.querySelector(".a-type").value === "ai";
      const corrCb = row.querySelector(".a-corr");
      if (aiNow) corrCb.checked = false;
      row.querySelector(".a-email").classList.toggle("hidden", aiNow);
      row.querySelector(".a-model").classList.toggle("hidden", !aiNow);
      row.querySelector(".a-corr").closest("label").classList.toggle("hidden", aiNow);
      row.querySelector(".a-orcid").classList.toggle("hidden", aiNow);
      row.querySelector(".a-github").classList.toggle("hidden", aiNow);
      row.querySelector(".a-name").placeholder = aiNow ? "AI Agent 名称 *" : "人类作者姓名 *";
      row.querySelector(".a-email").placeholder = corrCb.checked
        ? "通讯作者必填邮箱 (name@university.edu)"
        : "选填：其他人类作者可留邮箱或留空";
    };

    row.querySelector(".a-type").addEventListener("change", () => {
      syncRowMode();
      updateLiveState();
    });
    row.querySelector(".a-corr").addEventListener("change", () => {
      syncRowMode();
      // If newly checked corresponding author has no email yet and top-level #f-email has one, keep synced cleanly
      const topEmailEl = document.getElementById("f-email");
      const rowEmailEl = row.querySelector(".a-email");
      const checkedCorrs = Array.from(document.querySelectorAll(".author-card .a-corr:checked"));
      if (row.querySelector(".a-corr").checked && !rowEmailEl.value.trim() && checkedCorrs.length === 1 && topEmailEl.value.trim()) {
        rowEmailEl.value = topEmailEl.value.trim();
      }
      updateLiveState();
    });
    row.querySelector(".a-email").addEventListener("input", () => {
      // Sync first corresponding author's email into top-level primary #f-email automatically
      const firstCorrEmail = Array.from(document.querySelectorAll(".author-card"))
        .filter((c) => c.querySelector(".a-corr").checked && c.querySelector(".a-email").value.trim())
        .map((c) => c.querySelector(".a-email").value.trim())[0];
      if (firstCorrEmail) {
        document.getElementById("f-email").value = firstCorrEmail;
      }
      updateLiveState();
    });

    row.querySelector(".btn-move-up").onclick = () => {
      if (row.previousElementSibling) {
        row.parentNode.insertBefore(row, row.previousElementSibling);
        updateLiveState();
      }
    };
    row.querySelector(".btn-move-down").onclick = () => {
      if (row.nextElementSibling) {
        row.parentNode.insertBefore(row.nextElementSibling, row);
        updateLiveState();
      }
    };
    row.querySelector(".btn-remove-author").onclick = () => {
      if (document.querySelectorAll(".author-card").length > 1) {
        row.remove();
        updateLiveState();
      }
    };
    row.querySelectorAll("input, select").forEach((inp) => {
      if (!inp.classList.contains("a-type") && !inp.classList.contains("a-corr") && !inp.classList.contains("a-email")) {
        inp.addEventListener("input", updateLiveState);
        inp.addEventListener("change", updateLiveState);
      }
    });
    return row;
  }

  function collectFormData() {
    const title = document.getElementById("f-title").value.trim();
    const topEmailInput = document.getElementById("f-email").value.trim();
    const discipline = document.getElementById("f-discipline").value.trim();
    const autonomy = document.querySelector('input[name="autonomy_level"]:checked')?.value || "L3-Autonomous";
    const keywords = document
      .getElementById("f-keywords")
      .value.split(/[,，;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const abstract = document.getElementById("f-abstract").value.trim();
    const funding = document.getElementById("f-funding")?.value.trim() || "";
    const competingInterests = document.getElementById("f-competing-interests")?.value.trim() || "";
    const acknowledgments = document.getElementById("f-acknowledgments")?.value.trim() || "";
    const codeUrl = document.getElementById("f-code-url").value.trim();
    const dataUrl = document.getElementById("f-data-url").value.trim();
    const metricsUrl = document.getElementById("f-metrics-url").value.trim();
    const structuredDataUrl = document.getElementById("f-structured-data-url").value.trim();
    const schemaApiUrl = document.getElementById("f-schema-api-url").value.trim();
    const aiFormats = Array.from(document.querySelectorAll('#ai-formats-picker input[type="checkbox"]:checked')).map(
      (cb) => cb.value
    );
    const attDesc = document.getElementById("f-att-desc").value.trim();
    const license = document.getElementById("f-license").value;
    const bibText = document.getElementById("f-bib").value.trim();

    const copyrightHolder = document.getElementById("f-copyright-holder").value.trim();
    const paperLicense = document.getElementById("f-paper-license").value;
    const optOutTraining = document.getElementById("f-optout-training").checked;
    const framework = document.getElementById("f-framework").value.trim() || "AIResearch Web Submission";
    const intervention = document.getElementById("f-intervention").value.trim();
    const pledge = document.getElementById("f-pledge").checked;

    const authors = [];
    const corrEmails = [];
    document.querySelectorAll(".author-card").forEach((row) => {
      const aType = row.querySelector(".a-type").value;
      const name = row.querySelector(".a-name").value.trim();
      const role = row.querySelector(".a-role").value.trim() || (aType === "ai" ? "AI Researcher" : "Author");
      const model = aType === "ai" ? row.querySelector(".a-model").value.trim() : "";
      const affiliation = row.querySelector(".a-affil").value.trim();
      const email = aType === "human" ? row.querySelector(".a-email").value.trim() : "";
      const corresponding = aType === "human" && row.querySelector(".a-corr").checked;
      const equalContribution = row.querySelector(".a-cofirst").checked;
      const orcid =
        aType === "human"
          ? row
              .querySelector(".a-orcid")
              .value.trim()
              .replace(/^https?:\/\/orcid\.org\//i, "")
              .toUpperCase()
          : "";
      const github =
        aType === "human"
          ? row
              .querySelector(".a-github")
              .value.trim()
              .replace(/^https?:\/\/github\.com\//i, "")
              .replace(/^@/, "")
              .replace(/\/+$/, "")
          : "";
      const homepage = row.querySelector(".a-homepage").value.trim();
      const creditRoles = Array.from(row.querySelectorAll(".a-credit:checked")).map((cb) => cb.value);

      if (name) {
        const entry = { name, author_type: aType, role };
        if (model) entry.model = model;
        if (corresponding) entry.corresponding = true;
        if (equalContribution) entry.equal_contribution = true;
        if (email) entry.email = email;
        if (orcid) entry.orcid = orcid;
        if (github) entry.github = github;
        if (homepage) entry.homepage = homepage;
        if (affiliation) entry.affiliation = affiliation;
        if (creditRoles.length > 0) entry.credit_roles = creditRoles;
        authors.push(entry);
        if (corresponding && email && !corrEmails.includes(email)) {
          corrEmails.push(email);
        }
      }
    });

    if (topEmailInput) {
      topEmailInput
        .split(/[,，;；]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((em) => {
          if (!corrEmails.includes(em)) corrEmails.push(em);
        });
    }
    const primaryEmail = corrEmails[0] || topEmailInput;

    const ext = selectedFile ? selectedFile.name.split(".").pop().toLowerCase() : "md";
    const paperFile = `paper.${ext}`;

    return {
      title,
      corresponding_email: primaryEmail,
      corresponding_emails: corrEmails,
      authors,
      autonomy_level: autonomy,
      discipline,
      keywords,
      abstract,
      funding,
      competing_interests: competingInterests,
      acknowledgments,
      paper_file: paperFile,
      bib_file: bibText ? "references.bib" : "",
      attachments: {
        code_url: codeUrl,
        data_url: dataUrl,
        metrics_url: metricsUrl,
        structured_data_url: structuredDataUrl,
        schema_or_api_url: schemaApiUrl,
        ai_readable_formats: aiFormats,
        description: attDesc || "External attachment & AI-readable data links submitted via web portal.",
        license,
      },
      copyright: {
        holder: copyrightHolder,
        paper_license: paperLicense,
        manuscript_sha256: selectedFileSha256,
        allow_commercial_ai_training: !optOutTraining,
        originality_and_ip_pledge: pledge,
      },
      ai_disclosure: {
        generation_framework: framework,
        human_intervention: intervention,
        data_integrity_pledge: pledge,
      },
    };
  }

  function saveDraft() {
    try {
      const rows = [];
      document.querySelectorAll(".author-card").forEach((row) => {
        rows.push({
          author_type: row.querySelector(".a-type").value,
          name: row.querySelector(".a-name").value,
          role: row.querySelector(".a-role").value,
          model: row.querySelector(".a-model").value,
          affiliation: row.querySelector(".a-affil").value,
          email: row.querySelector(".a-email").value,
          corresponding: row.querySelector(".a-corr").checked,
          equal_contribution: row.querySelector(".a-cofirst").checked,
          orcid: row.querySelector(".a-orcid").value,
          github: row.querySelector(".a-github").value,
          homepage: row.querySelector(".a-homepage").value,
          credit_roles: Array.from(row.querySelectorAll(".a-credit:checked")).map((cb) => cb.value),
        });
      });
      const draft = {
        title: document.getElementById("f-title").value,
        email: document.getElementById("f-email").value,
        discipline: document.getElementById("f-discipline").value,
        autonomy: document.querySelector('input[name="autonomy_level"]:checked')?.value || "L3-Autonomous",
        keywords: document.getElementById("f-keywords").value,
        abstract: document.getElementById("f-abstract").value,
        funding: document.getElementById("f-funding")?.value || "",
        competingInterests: document.getElementById("f-competing-interests")?.value || "",
        acknowledgments: document.getElementById("f-acknowledgments")?.value || "",
        codeUrl: document.getElementById("f-code-url").value,
        dataUrl: document.getElementById("f-data-url").value,
        metricsUrl: document.getElementById("f-metrics-url").value,
        structuredDataUrl: document.getElementById("f-structured-data-url").value,
        schemaApiUrl: document.getElementById("f-schema-api-url").value,
        aiFormats: Array.from(document.querySelectorAll('#ai-formats-picker input[type="checkbox"]:checked')).map(
          (cb) => cb.value
        ),
        attDesc: document.getElementById("f-att-desc").value,
        license: document.getElementById("f-license").value,
        bib: document.getElementById("f-bib").value,
        copyrightHolder: document.getElementById("f-copyright-holder").value,
        paperLicense: document.getElementById("f-paper-license").value,
        optOutTraining: document.getElementById("f-optout-training").checked,
        framework: document.getElementById("f-framework").value,
        intervention: document.getElementById("f-intervention").value,
        authors: rows,
        savedAt: new Date().toLocaleTimeString(),
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      document.getElementById("draft-status").textContent = `✓ 草稿已自动保存于 ${draft.savedAt}`;
    } catch {
      // ignore storage quota errors
    }
  }

  function restoreDraft(authorsContainer) {
    const defaultHolder = `${new Date().getFullYear()} The Author(s)`;
    document.getElementById("f-copyright-holder").value = defaultHolder;

    try {
      const raw = localStorage.getItem(DRAFT_KEY) || localStorage.getItem("airesearch_submission_draft_v2");
      if (!raw) return false;
      const d = JSON.parse(raw);
      if (!d || typeof d !== "object") return false;
      document.getElementById("f-title").value = d.title || "";
      document.getElementById("f-email").value = d.email || "";
      if (d.discipline) document.getElementById("f-discipline").value = d.discipline;
      if (d.autonomy) {
        const radio = document.querySelector(`input[name="autonomy_level"][value="${d.autonomy}"]`);
        if (radio) {
          radio.checked = true;
          document.querySelectorAll(".autonomy-card").forEach((c) => c.classList.toggle("selected", c.contains(radio)));
        }
      }
      document.getElementById("f-keywords").value = d.keywords || "";
      document.getElementById("f-abstract").value = d.abstract || "";
      if (document.getElementById("f-funding")) document.getElementById("f-funding").value = d.funding || "";
      if (document.getElementById("f-competing-interests") && d.competingInterests !== undefined) {
        document.getElementById("f-competing-interests").value = d.competingInterests;
      }
      if (document.getElementById("f-acknowledgments")) document.getElementById("f-acknowledgments").value = d.acknowledgments || "";
      document.getElementById("f-code-url").value = d.codeUrl || "";
      document.getElementById("f-data-url").value = d.dataUrl || "";
      document.getElementById("f-metrics-url").value = d.metricsUrl || "";
      document.getElementById("f-structured-data-url").value = d.structuredDataUrl || "";
      document.getElementById("f-schema-api-url").value = d.schemaApiUrl || "";
      if (Array.isArray(d.aiFormats)) {
        const fmtSet = new Set(d.aiFormats);
        document.querySelectorAll('#ai-formats-picker input[type="checkbox"]').forEach((cb) => {
          cb.checked = fmtSet.has(cb.value);
        });
      }
      document.getElementById("f-att-desc").value = d.attDesc || "";
      if (d.license) document.getElementById("f-license").value = d.license;
      document.getElementById("f-bib").value = d.bib || "";
      document.getElementById("f-copyright-holder").value = d.copyrightHolder || defaultHolder;
      if (d.paperLicense) document.getElementById("f-paper-license").value = d.paperLicense;
      if (typeof d.optOutTraining === "boolean") document.getElementById("f-optout-training").checked = d.optOutTraining;
      document.getElementById("f-framework").value = d.framework || "";
      document.getElementById("f-intervention").value = d.intervention || "";

      if (Array.isArray(d.authors) && d.authors.length > 0) {
        authorsContainer.innerHTML = "";
        d.authors.forEach((a) => authorsContainer.appendChild(createAuthorRow(a)));
        document.getElementById("draft-status").textContent = `✓ 已恢复上次本地草稿 (${d.savedAt || ""})`;
        return true;
      }
    } catch {
      // ignore corrupted draft
    }
    return false;
  }

  function buildYamlString(meta) {
    const q = (s) => JSON.stringify(String(s ?? ""));
    const lines = [
      `title: ${q(meta.title)}`,
      `corresponding_email: ${q(meta.corresponding_email)}`,
    ];
    if (Array.isArray(meta.corresponding_emails) && meta.corresponding_emails.length > 1) {
      lines.push(`corresponding_emails:`);
      meta.corresponding_emails.forEach((em) => lines.push(`  - ${q(em)}`));
    }
    lines.push(`authors:`);
    (meta.authors.length ? meta.authors : [{ name: "Pending", author_type: "human", role: "Author" }]).forEach((a) => {
      lines.push(`  - name: ${q(a.name)}`);
      if (a.author_type) lines.push(`    author_type: ${q(a.author_type)}`);
      lines.push(`    role: ${q(a.role)}`);
      if (a.model) lines.push(`    model: ${q(a.model)}`);
      if (a.corresponding) lines.push(`    corresponding: true`);
      if (a.equal_contribution) lines.push(`    equal_contribution: true`);
      if (a.email) lines.push(`    email: ${q(a.email)}`);
      if (a.orcid) lines.push(`    orcid: ${q(a.orcid)}`);
      if (a.github) lines.push(`    github: ${q(a.github)}`);
      if (a.homepage) lines.push(`    homepage: ${q(a.homepage)}`);
      if (a.affiliation) lines.push(`    affiliation: ${q(a.affiliation)}`);
      if (Array.isArray(a.credit_roles) && a.credit_roles.length > 0) {
        lines.push(`    credit_roles: [${a.credit_roles.map((r) => q(r)).join(", ")}]`);
      }
    });
    lines.push(`autonomy_level: ${q(meta.autonomy_level)}`);
    lines.push(`discipline: ${q(meta.discipline)}`);
    if (meta.keywords.length > 0) {
      lines.push(`keywords:`);
      meta.keywords.forEach((k) => lines.push(`  - ${q(k)}`));
    } else {
      lines.push(`keywords: []`);
    }
    lines.push(`abstract: ${q(meta.abstract)}`);
    if (meta.funding) lines.push(`funding: ${q(meta.funding)}`);
    if (meta.competing_interests) lines.push(`competing_interests: ${q(meta.competing_interests)}`);
    if (meta.acknowledgments) lines.push(`acknowledgments: ${q(meta.acknowledgments)}`);
    lines.push(`paper_file: ${q(meta.paper_file)}`);
    lines.push(`bib_file: ${q(meta.bib_file)}`);
    lines.push(`attachments:`);
    lines.push(`  code_url: ${q(meta.attachments.code_url)}`);
    lines.push(`  data_url: ${q(meta.attachments.data_url)}`);
    if (meta.attachments.metrics_url) lines.push(`  metrics_url: ${q(meta.attachments.metrics_url)}`);
    if (meta.attachments.structured_data_url) lines.push(`  structured_data_url: ${q(meta.attachments.structured_data_url)}`);
    if (meta.attachments.schema_or_api_url) lines.push(`  schema_or_api_url: ${q(meta.attachments.schema_or_api_url)}`);
    if (Array.isArray(meta.attachments.ai_readable_formats) && meta.attachments.ai_readable_formats.length > 0) {
      lines.push(`  ai_readable_formats:`);
      meta.attachments.ai_readable_formats.forEach((f) => lines.push(`    - ${q(f)}`));
    }
    lines.push(`  description: ${q(meta.attachments.description)}`);
    lines.push(`  license: ${q(meta.attachments.license)}`);
    lines.push(`copyright:`);
    lines.push(`  holder: ${q(meta.copyright.holder)}`);
    lines.push(`  paper_license: ${q(meta.copyright.paper_license)}`);
    if (meta.copyright.manuscript_sha256) {
      lines.push(`  manuscript_sha256: ${q(meta.copyright.manuscript_sha256)}`);
    }
    lines.push(`  allow_commercial_ai_training: ${meta.copyright.allow_commercial_ai_training ? "true" : "false"}`);
    lines.push(`  originality_and_ip_pledge: ${meta.copyright.originality_and_ip_pledge ? "true" : "false"}`);
    lines.push(`ai_disclosure:`);
    lines.push(`  generation_framework: ${q(meta.ai_disclosure.generation_framework)}`);
    lines.push(`  human_intervention: ${q(meta.ai_disclosure.human_intervention)}`);
    lines.push(`  data_integrity_pledge: ${meta.ai_disclosure.data_integrity_pledge ? "true" : "false"}`);
    return lines.join("\n") + "\n";
  }

  function validateFormState(meta) {
    const checks = [];

    // 1. Manuscript file + SHA-256
    if (!selectedFile) {
      checks.push({ ok: false, label: "上传论文原稿 (*.md / *.tex / *.pdf / *.docx)" });
    } else {
      const ext = selectedFile.name.split(".").pop().toLowerCase();
      const sizeMb = selectedFile.size / (1024 * 1024);
      if (!ALLOWED_EXTS.has(ext)) {
        checks.push({ ok: false, label: `不支持的格式 .${ext}（仅限 .md / .tex / .pdf / .docx）` });
      } else if (sizeMb > MAX_MB) {
        checks.push({ ok: false, label: `文件体积 ${sizeMb.toFixed(1)} MB 超过 25 MB 上限` });
      } else {
        checks.push({ ok: true, label: `原稿已就绪 & SHA-256 已生成 (${selectedFile.name})` });
      }
    }

    // 2. Title, discipline & placeholder check
    const combinedLow = `${meta.title} ${meta.abstract} ${meta.authors.map((a) => `${a.name} ${a.affiliation || ""}`).join(" ")}`.toLowerCase();
    const hasPlaceholder = PLACEHOLDER_MARKERS.some((m) => combinedLow.includes(m));
    const titleAndDiscOk = meta.title.length >= 5 && meta.discipline.length >= 2 && !hasPlaceholder;
    checks.push({
      ok: titleAndDiscOk,
      label: hasPlaceholder
        ? "检测到模板占位词，请替换为真实论文信息"
        : meta.title.length < 5
        ? "填写论文标题（至少 5 个字符）"
        : meta.discipline.length < 2
        ? "填写学科领域（全学科开放，可自由输入）"
        : `标题与学科已填写 (${meta.discipline})`,
    });

    // 3. Corresponding & Co-Corresponding Emails (at least 1 real corresponding email; optional emails for other human authors)
    const corrAuthors = meta.authors.filter((a) => a.corresponding);
    const missingCorrEmailAuthors = corrAuthors.filter(
      (a) => !a.email && (corrAuthors.length > 1 || !meta.corresponding_email)
    );
    const invalidEmails = [];
    for (const em of meta.corresponding_emails || []) {
      if (!EMAIL_RE.test(em) || isPlaceholderEmail(em)) invalidEmails.push(em);
    }
    for (const a of meta.authors) {
      if (a.email && (!EMAIL_RE.test(a.email) || isPlaceholderEmail(a.email))) {
        invalidEmails.push(`${a.name}: ${a.email}`);
      }
    }
    const corrEmailsValid =
      (meta.corresponding_emails || []).length >= 1 &&
      missingCorrEmailAuthors.length === 0 &&
      invalidEmails.length === 0;
    let emailLabel = "至少有一位人类通讯作者留有真实邮箱";
    if (missingCorrEmailAuthors.length > 0) {
      emailLabel = `共同通讯作者 ${missingCorrEmailAuthors.map((a) => a.name).join("、")} 尚未填写联系邮箱`;
    } else if (invalidEmails.length > 0) {
      emailLabel = `检测到无效或占位邮箱：${invalidEmails[0]}`;
    } else if (corrEmailsValid) {
      const nCorr = (meta.corresponding_emails || []).length;
      emailLabel =
        nCorr > 1
          ? `已登记 ${nCorr} 位共同通讯邮箱 (${meta.corresponding_emails[0]} 等)`
          : `通讯邮箱有效 (${meta.corresponding_email})`;
    }
    checks.push({ ok: corrEmailsValid, label: emailLabel });

    // 4. Authors, optional ORCID checksum, GitHub & homepage validation
    const authorFieldErrs = [];
    for (const a of meta.authors) {
      if (a.orcid) {
        const res = isValidOrcid(a.orcid);
        if (!res.ok) authorFieldErrs.push(`${a.name} ${res.reason}`);
      }
      if (a.github && !GITHUB_RE.test(a.github)) {
        authorFieldErrs.push(`${a.name} GitHub 用户名格式无效`);
      }
      if (a.homepage && !isValidHttpUrl(a.homepage)) {
        authorFieldErrs.push(`${a.name} 主页需为合法 http(s) 链接`);
      }
    }
    const authorsOk = meta.authors.length >= 1 && authorFieldErrs.length === 0;
    const nHumans = meta.authors.filter((a) => a.author_type === "human").length;
    const nAi = meta.authors.filter((a) => a.author_type === "ai").length;
    checks.push({
      ok: authorsOk,
      label:
        authorFieldErrs.length > 0
          ? authorFieldErrs[0]
          : meta.authors.length >= 1
          ? `已登记 ${meta.authors.length} 位作者（人类 ${nHumans} · AI ${nAi}）`
          : "至少填写 1 位作者或主导 AI 模型",
    });

    // 5. Abstract (keywords are optional)
    const absOk = meta.abstract.length >= 40;
    checks.push({
      ok: absOk,
      label: absOk ? "论文摘要完整" : "填写论文摘要（≥ 40 字符）",
    });

    // 6. Copyright Holder, License, Attachment & AI-Readable URLs & IP Pledge
    const urlsOk =
      isValidHttpUrl(meta.attachments.code_url) &&
      isValidHttpUrl(meta.attachments.data_url) &&
      isValidHttpUrl(meta.attachments.metrics_url) &&
      isValidHttpUrl(meta.attachments.structured_data_url) &&
      isValidHttpUrl(meta.attachments.schema_or_api_url);
    const ipOk =
      meta.copyright.holder.length >= 3 &&
      Boolean(meta.copyright.paper_license) &&
      meta.ai_disclosure.human_intervention.length >= 2 &&
      meta.copyright.originality_and_ip_pledge;
    if (!urlsOk) {
      checks.push({ ok: false, label: "外部代码 / 数据 / AI 指标链接需为合法的 http(s) 网址" });
    } else {
      checks.push({
        ok: ipOk,
        label: ipOk
          ? `知识产权确权已就绪 (© ${meta.copyright.paper_license})`
          : "确认版权持有人、人机贡献边界并勾选知识产权原创声明",
      });
    }

    return { allValid: checks.every((c) => c.ok), checks };
  }

  function computeClientAiReadiness(meta) {
    const ext = selectedFile ? selectedFile.name.split(".").pop().toLowerCase() : "";
    const plainText = ext === "md" || ext === "tex";
    const hasBib = Boolean(meta.bib_file);
    const att = meta.attachments || {};
    let score = 0;
    if (plainText) score += 20;
    if (hasBib) score += 10;
    if (att.code_url) score += 20;
    if (att.data_url) score += 20;
    if (att.metrics_url) score += 20;
    if (att.structured_data_url) score += 15;
    if (att.schema_or_api_url) score += 10;
    score = Math.min(100, score);

    const hasMachineData = Boolean(
      att.metrics_url ||
        att.structured_data_url ||
        att.schema_or_api_url ||
        att.data_url ||
        (att.ai_readable_formats || []).some((f) => ["json", "csv", "parquet", "hdf5", "yaml", "api"].includes(f))
    );
    const tier = score >= 70 && hasMachineData ? "AI-Native" : score >= 30 ? "AI-Friendly" : "Human-Centric";

    const tips = [];
    if (!plainText && selectedFile) tips.push("PDF/DOCX 投稿鼓励额外附带 JSON/CSV 指标直链，免去 AI OCR 损耗");
    if (!att.metrics_url) tips.push("补充 metrics.json / results.csv 直链可立即加 20 分");
    if (!att.structured_data_url && !att.data_url) tips.push("可补充结构化开放数据集链接（HuggingFace/Zenodo/Parquet）");
    if (!att.code_url) tips.push("补充可复现代码仓库链接可显著提升可复现性评分");
    return { score, tier, tips };
  }

  function updateLiveState() {
    const meta = collectFormData();
    document.getElementById("abstract-counter").textContent = `${meta.abstract.length} 字符（需 ≥ 40 字符）`;
    const corrSumEl = document.getElementById("corr-emails-summary");
    if (corrSumEl) {
      if ((meta.corresponding_emails || []).length > 1) {
        corrSumEl.textContent = `✓ 已汇总 ${meta.corresponding_emails.length} 位共同通讯邮箱：${meta.corresponding_emails.join(", ")}`;
      } else {
        corrSumEl.textContent =
          "必填：至少一位人类通讯作者须留真实邮箱；如需共同通讯，请在下方作者卡片勾选多位「* 通讯作者」并填各自邮箱";
      }
    }
    document.getElementById("live-yaml-preview").textContent = buildYamlString(meta);

    const { allValid, checks } = validateFormState(meta);
    const listEl = document.getElementById("precheck-list");
    listEl.innerHTML = checks
      .map(
        (c) => `<li class="${c.ok ? "check-ok" : "check-pending"}">
          <span>${c.ok ? "✓" : "○"}</span>
          <span>${escapeHtml(c.label)}</span>
        </li>`
      )
      .join("");

    const aiR = computeClientAiReadiness(meta);
    const aiCard = document.getElementById("ai-readiness-card");
    if (aiCard) {
      const badgeCls = aiR.tier === "AI-Native" ? "badge-ai-native" : "badge-ai-friendly";
      aiCard.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px">
          <strong style="font-size:12.5px">🤖 AI 机器可读性指数（鼓励项）</strong>
          <span class="badge ${badgeCls}">${escapeHtml(aiR.tier)} · ${aiR.score}/100</span>
        </div>
        <div class="dim-track" style="margin-bottom:6px"><div class="dim-fill" style="width:${aiR.score}%;background:${
        aiR.tier === "AI-Native" ? "#0d9488" : "var(--accent)"
      }"></div></div>
        <div style="font-size:11.5px;color:var(--ink-secondary);line-height:1.45">${
          aiR.tier === "AI-Native"
            ? "✨ 太棒了！你的稿件与数据化直链已达 <strong>AI-Native</strong> 标准，发表后将自动生成 <code>ai_package.json</code> 供全球人类与 AI 直接调用。"
            : escapeHtml(aiR.tips[0] || "鼓励补充结构化指标/数据集直链以点亮 AI-Native 徽章（不影响正常投稿）。")
        }</div>`;
    }

    document.getElementById("btn-direct-submit").disabled = !allValid;
    document.getElementById("btn-server-validate").disabled = !selectedFile;
    saveDraft();
  }

  async function handleFileSelection(file) {
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      alert("仅支持上传 *.md、*.tex、*.pdf 或 *.docx 格式的论文文档！");
      return;
    }

    selectedFile = file;
    selectedFileSha256 = await computeSha256Hex(file);
    if (currentBlobUrl) {
      URL.revokeObjectURL(currentBlobUrl);
      currentBlobUrl = null;
    }

    document.getElementById("dropzone").classList.add("hidden");
    document.getElementById("file-summary-card").classList.remove("hidden");
    document.getElementById("file-ext-badge").textContent = ext.toUpperCase();
    document.getElementById("file-name-display").textContent = file.name;
    document.getElementById("file-size-display").textContent = `(${(file.size / 1024).toFixed(1)} KB)`;
    document.getElementById("file-sha256-bar").textContent = selectedFileSha256
      ? `🔒 原稿 SHA-256 首发存证指纹: ${selectedFileSha256}`
      : `🔒 原稿已加载 (${file.size} bytes)`;

    const previewWrap = document.getElementById("manuscript-preview-wrap");
    const previewBox = document.getElementById("manuscript-preview-box");
    const countSpan = document.getElementById("preview-char-count");
    const statusBadge = document.getElementById("file-extract-status");
    const mdToggle = document.getElementById("md-preview-toggle");
    previewWrap.classList.remove("hidden");
    mdToggle.classList.toggle("hidden", ext !== "md" && ext !== "tex");

    if (ext === "md") {
      extractedPreviewText = await file.text();
      statusBadge.textContent = "✓ Markdown 全文已加载";
      countSpan.textContent = `${extractedPreviewText.length} 字符`;
      renderMdPreviewBox();
    } else if (ext === "tex") {
      extractedPreviewText = await file.text();
      statusBadge.textContent = "✓ LaTeX (.tex) 源码已加载";
      countSpan.textContent = `${extractedPreviewText.length} 字符`;
      renderMdPreviewBox();
      // Auto-extract \title{...} and \begin{abstract}...\end{abstract} if empty
      const titleEl = document.getElementById("f-title");
      if (!titleEl.value.trim()) {
        const mt = extractedPreviewText.match(/\\title(?:\[[^\]]*\])?\{([^}]+)\}/);
        if (mt && mt[1].trim().length >= 5) {
          titleEl.value = mt[1].replace(/\\\\/g, " ").replace(/\s+/g, " ").trim();
        }
      }
      const absEl = document.getElementById("f-abstract");
      if (!absEl.value.trim()) {
        const ma = extractedPreviewText.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/);
        if (ma && ma[1].trim().length >= 40) {
          absEl.value = ma[1].replace(/\s+/g, " ").trim();
        }
      }
    } else if (ext === "docx") {
      statusBadge.textContent = "正在解析 Word 文档...";
      extractedPreviewText = await extractDocxInBrowser(file);
      statusBadge.textContent = "✓ Word 正文已解析";
      countSpan.textContent = `提取正文 ${extractedPreviewText.length} 字符`;
      previewBox.innerHTML = `<div style="white-space:pre-wrap;font-size:13.5px">${escapeHtml(
        extractedPreviewText.slice(0, 5000)
      )}</div>`;
    } else if (ext === "pdf") {
      currentBlobUrl = URL.createObjectURL(file);
      extractedPreviewText = `[PDF 原稿将原样上传，由审稿流水线 pypdf 提取全文送审]`;
      statusBadge.textContent = "✓ PDF 原稿已就绪";
      countSpan.textContent = "内嵌 PDF 预览";
      previewBox.innerHTML = `<iframe src="${currentBlobUrl}" style="width:100%;height:420px;border:1px solid var(--border);border-radius:6px" title="PDF 原稿预览"></iframe>`;
    }

    const titleInput = document.getElementById("f-title");
    if (!titleInput.value.trim()) {
      const baseName = file.name.replace(/\.(md|tex|pdf|docx)$/i, "").replace(/[_\-]+/g, " ").trim();
      if (baseName.length >= 5 && baseName.toLowerCase() !== "paper") {
        titleInput.value = baseName;
      }
    }

    updateLiveState();
  }

  function downloadMetadataYaml() {
    const meta = collectFormData();
    const yamlStr = buildYamlString(meta);
    const blob = new Blob([yamlStr], { type: "text/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "metadata.yaml";
    a.click();
    URL.revokeObjectURL(url);
  }

  function formatAuthorForIssue(a) {
    const marks = `${a.equal_contribution ? "†" : ""}${a.corresponding ? "*" : ""}`;
    const parts = [`${a.name}${marks}`];
    if (a.model) parts.push(`[${a.model}]`);
    if (a.email) parts.push(`<${a.email}>`);
    if (a.orcid) parts.push(`(orcid:${a.orcid})`);
    if (a.github) parts.push(`@${a.github}`);
    return parts.join(" ");
  }

  function buildPrefilledIssueUrl(meta, manuscriptFieldText) {
    const repoSlug = window.AIRESEARCH_CATALOG?.journal?.repository_slug || "l1Ha/AIResearch";
    const base = `https://github.com/${repoSlug}/issues/new`;
    const authorsFormatted = meta.authors.map(formatAuthorForIssue).join(", ");
    const bibText = document.getElementById("f-bib").value.trim();

    const params = new URLSearchParams();
    params.set("template", "submit_paper.yml");
    params.set("title", `[Submission] ${meta.title}`);
    params.set("paper_title", meta.title);
    params.set(
      "corresponding_email",
      (meta.corresponding_emails && meta.corresponding_emails.length > 0
        ? meta.corresponding_emails.join(", ")
        : meta.corresponding_email) || ""
    );
    params.set("authors_info", authorsFormatted);
    params.set("copyright_holder", meta.copyright.holder);
    params.set("paper_license", meta.copyright.paper_license);
    params.set("autonomy_level", meta.autonomy_level);
    params.set("discipline", meta.discipline);
    if (meta.keywords.length > 0) params.set("keywords", meta.keywords.join(", "));
    params.set("abstract", meta.abstract);
    if (meta.funding || (meta.competing_interests && meta.competing_interests !== "The authors declare no competing interests.")) {
      params.set("funding_and_coi", [meta.funding, meta.competing_interests].filter(Boolean).join(" | "));
    }
    if (meta.attachments.code_url) params.set("code_url", meta.attachments.code_url);
    if (meta.attachments.data_url) params.set("data_url", meta.attachments.data_url);
    if (meta.attachments.metrics_url) params.set("metrics_url", meta.attachments.metrics_url);
    if (meta.attachments.structured_data_url) params.set("structured_data_url", meta.attachments.structured_data_url);
    if (meta.attachments.schema_or_api_url) params.set("schema_or_api_url", meta.attachments.schema_or_api_url);
    if (Array.isArray(meta.attachments.ai_readable_formats) && meta.attachments.ai_readable_formats.length > 0) {
      params.set("ai_readable_formats", meta.attachments.ai_readable_formats.join(", "));
    }
    if (bibText && bibText.length < 1800) params.set("references_bib", bibText);

    // Pre-fill manuscript field only when URL stays safely within browser/GitHub limits (~6500 chars)
    const testWithBody = new URLSearchParams(params);
    testWithBody.set("manuscript_content", manuscriptFieldText);
    if (`${base}?${testWithBody.toString()}`.length <= 6500) {
      return { url: `${base}?${testWithBody.toString()}`, bodyIncluded: true };
    }

    const shortHint = `[请直接将原文件 ${selectedFile.name} 拖入此框上传，或按 Ctrl/Cmd+V 粘贴已复制的正文；原稿 SHA-256 指纹: ${selectedFileSha256}]`;
    params.set("manuscript_content", shortHint);
    return { url: `${base}?${params.toString()}`, bodyIncluded: false };
  }

  async function probeSubmissionGateway() {
    const catalogGateway = window.AIRESEARCH_CATALOG?.journal?.submission_api_url || "";
    const candidates = catalogGateway ? [catalogGateway.replace(/\/$/, "")] : [""];
    const banner = document.getElementById("gateway-banner");

    for (const base of candidates) {
      try {
        const resp = await fetch(`${base}/api/health`, { method: "GET" });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.ok) {
            directApiAvailable = true;
            apiBaseUrl = base;
            document.getElementById("btn-server-validate").classList.remove("hidden");
            banner.className = "gateway-banner gateway-online";
            banner.innerHTML = `<strong>🟢 在线直传与版权确权网关已连接：</strong>点击右侧「确权上传稿件并提交审稿」即可将你的 <code>.md</code> / <code>.pdf</code> / <code>.docx</code> 原稿连同 SHA-256 指纹、BibTeX 与版权声明一键直传至 <strong>AIResearch</strong> 并自动创建审稿 PR。`;
            return;
          }
        }
      } catch {
        // Static GitHub Pages mode
      }
    }

    directApiAvailable = false;
    banner.className = "gateway-banner gateway-static";
    banner.innerHTML = `<strong>⚖️ 在线稿件上传、SHA-256 首发指纹确权与预填投稿工作台：</strong>上传你的 <code>.md</code> / <code>.pdf</code> / <code>.docx</code> 原稿并选定版权协议（作者保留 100% 原始著作权），系统将在浏览器本地生成防篡改哈希凭证并一键预填 GitHub 投稿单。`;
  }

  async function runServerPrecheck() {
    if (!directApiAvailable || !selectedFile) return;
    const meta = collectFormData();
    const resultBox = document.getElementById("submission-result-box");
    resultBox.classList.remove("hidden");
    resultBox.innerHTML = `<p>⏳ 正在执行服务器端深度预检（模板占位符、SHA-256 查重与附件校验）...</p>`;

    try {
      const buf = await selectedFile.arrayBuffer();
      const resp = await fetch(`${apiBaseUrl}/api/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: selectedFile.name,
          file_base64: arrayBufferToBase64(buf),
          metadata: meta,
          references_bib: document.getElementById("f-bib").value.trim(),
        }),
      });
      const res = await resp.json();
      if (!resp.ok || !res.ok) {
        throw new Error(res.error || `HTTP ${resp.status}`);
      }
      if (res.valid) {
        resultBox.innerHTML = `<div class="submit-success"><strong>✅ 服务器端深度预检全部通过！</strong><br/>SHA-256：<code>${escapeHtml(
          (res.computed_sha256 || "").slice(0, 24)
        )}...</code> · 附件状态：<code>${escapeHtml(res.attachment_audit?.status || "")}</code></div>`;
      } else {
        const errs = res.validation?.errors || [];
        resultBox.innerHTML = `<div class="submit-error"><strong>⚠️ 服务器端预检发现以下问题：</strong><ul style="margin:6px 0 0;padding-left:18px">${errs
          .map((e) => `<li>${escapeHtml(e)}</li>`)
          .join("")}</ul></div>`;
      }
    } catch (err) {
      resultBox.innerHTML = `<div class="submit-error"><strong>预检请求失败：</strong>${escapeHtml(err.message)}</div>`;
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    const meta = collectFormData();
    const { allValid } = validateFormState(meta);
    if (!allValid || !selectedFile) return;

    const btn = document.getElementById("btn-direct-submit");
    const resultBox = document.getElementById("submission-result-box");
    resultBox.classList.remove("hidden");

    if (directApiAvailable) {
      btn.disabled = true;
      btn.textContent = "⏳ 正在确权上传原稿并创建审稿 PR...";
      resultBox.innerHTML = `<p>正在上传 <strong>${escapeHtml(selectedFile.name)}</strong> 并校验 SHA-256 指纹，请稍候...</p>`;

      try {
        const buf = await selectedFile.arrayBuffer();
        const payload = {
          slug: slugify(meta.title),
          filename: selectedFile.name,
          file_base64: arrayBufferToBase64(buf),
          metadata: meta,
          metadata_yaml: buildYamlString(meta),
          references_bib: document.getElementById("f-bib").value.trim(),
        };

        const resp = await fetch(`${apiBaseUrl}/api/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const res = await resp.json();
        if (!resp.ok || !res.ok) {
          throw new Error(res.error || `HTTP ${resp.status}`);
        }

        resultBox.innerHTML = `
          <div class="submit-success">
            <strong>🎉 稿件上传与版权存证成功！</strong>
            <p>投稿目录：<code>${escapeHtml(res.sub_dir)}</code><br/>SHA-256：<code>${escapeHtml(
              (res.manuscript_sha256 || selectedFileSha256).slice(0, 24)
            )}...</code></p>
            ${
              res.pr_url
                ? `<p><a class="btn btn-card" href="${escapeHtml(res.pr_url)}" target="_blank" rel="noopener">前往审稿 PR 查看 AI 审稿进度 →</a></p>`
                : `<p>${escapeHtml(res.message || "稿件已成功写入待审队列。")}</p>`
            }
          </div>`;
      } catch (err) {
        resultBox.innerHTML = `<div class="submit-error"><strong>上传出错：</strong>${escapeHtml(err.message)}</div>`;
      } finally {
        btn.disabled = false;
        btn.textContent = "📤 确权上传稿件并提交审稿";
      }
      return;
    }

    const ext = selectedFile.name.split(".").pop().toLowerCase();
    const authorsFormatted = meta.authors.map(formatAuthorForIssue).join(", ");

    let manuscriptFieldText = "";
    if (ext === "md" || ext === "tex") {
      manuscriptFieldText = extractedPreviewText;
    } else if (ext === "docx" && extractedPreviewText && !extractedPreviewText.startsWith("[Word")) {
      manuscriptFieldText = `[以下正文由在线投稿系统从 ${selectedFile.name} 提取；原稿 SHA-256: ${selectedFileSha256}；推荐将原 .docx 文件直接拖入本框替换]\n\n${extractedPreviewText}`;
    } else {
      manuscriptFieldText = `[请将原文件 ${selectedFile.name} 直接拖入此框上传；原稿首发 SHA-256 指纹: ${selectedFileSha256}]`;
    }

    const prefilled = buildPrefilledIssueUrl(meta, manuscriptFieldText);

    const corrListStr =
      meta.corresponding_emails && meta.corresponding_emails.length > 0
        ? meta.corresponding_emails.join(", ")
        : meta.corresponding_email;
    const summaryClipboard = [
      `论文标题: ${meta.title}`,
      `通讯邮箱: ${corrListStr}`,
      `作者与模型: ${authorsFormatted}`,
      `著作权声明: © ${meta.copyright.holder} (${meta.copyright.paper_license})`,
      `原稿 SHA-256: ${selectedFileSha256}`,
      `商业大模型训练许可: ${meta.copyright.allow_commercial_ai_training ? "允许" : "禁止未授权商业训练抓取"}`,
      `代码附件链接: ${meta.attachments.code_url || "无"} (${meta.attachments.license})`,
      meta.attachments.metrics_url ? `AI 指标直链: ${meta.attachments.metrics_url}` : "",
      `\n摘要:\n${meta.abstract}`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard?.writeText(manuscriptFieldText);
    } catch {
      // Clipboard optional
    }

    downloadMetadataYaml();

    resultBox.innerHTML = `
      <div class="submit-success">
        <strong>✓ 版权确权与预检通过！已导出含 SHA-256 指纹的 <code>metadata.yaml</code>。</strong>
        <p style="margin:8px 0">已自动将所有表单字段预填入 GitHub 投稿单：点击下方按钮打开预填好的提交页${
          prefilled.bodyIncluded
            ? "，确认无误直接点击 <strong>Submit new issue</strong> 即可！"
            : `，再将 <code>${escapeHtml(selectedFile.name)}</code> 拖入正文框（或粘贴已复制的正文）提交！`
        }</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <a class="btn btn-card" href="${escapeHtml(prefilled.url)}" target="_blank" rel="noopener">
            🚀 一键打开已预填的 GitHub 投稿表单 →
          </a>
        </div>
        <details style="margin-top:10px">
          <summary style="cursor:pointer;font-size:12px;color:var(--accent)">查看版权存证与投稿摘要</summary>
          <pre class="code-box" style="font-size:11.5px;white-space:pre-wrap">${escapeHtml(summaryClipboard)}</pre>
        </details>
      </div>`;
  }

  function init() {
    const authorsContainer = document.getElementById("authors-container");
    const restored = restoreDraft(authorsContainer);
    if (!restored) {
      authorsContainer.appendChild(
        createAuthorRow({
          author_type: "ai",
          name: "SciAgent-01",
          role: "AI Lead Researcher",
          model: "gemini-2.5-pro",
          affiliation: "",
        })
      );
      authorsContainer.appendChild(
        createAuthorRow({
          author_type: "human",
          name: "",
          role: "Corresponding Author",
          corresponding: true,
          affiliation: "",
        })
      );
    }

    document.getElementById("btn-add-human-author").onclick = () => {
      authorsContainer.appendChild(createAuthorRow({ author_type: "human", role: "Co-Author" }));
      updateLiveState();
    };
    document.getElementById("btn-add-ai-author").onclick = () => {
      authorsContainer.appendChild(createAuthorRow({ author_type: "ai", role: "AI Research Agent" }));
      updateLiveState();
    };

    // Sync top-level primary email into the first corresponding author row if it's currently blank
    document.getElementById("f-email").addEventListener("input", () => {
      const topVal = document.getElementById("f-email").value.trim();
      const firstCorrRow = Array.from(document.querySelectorAll(".author-card")).find((c) =>
        c.querySelector(".a-corr").checked
      );
      if (firstCorrRow && !firstCorrRow.querySelector(".a-email").value.trim() && topVal && !topVal.includes(",")) {
        firstCorrRow.querySelector(".a-email").value = topVal;
      }
      updateLiveState();
    });

    document.getElementById("btn-reset-draft").onclick = () => {
      if (!confirm("确定清空当前表单草稿并重置吗？")) return;
      localStorage.removeItem(DRAFT_KEY);
      localStorage.removeItem("airesearch_submission_draft_v2");
      window.location.reload();
    };

    document.querySelectorAll('input[name="autonomy_level"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        document.querySelectorAll(".autonomy-card").forEach((card) => {
          card.classList.toggle("selected", card.contains(radio) && radio.checked);
        });
        updateLiveState();
      });
    });

    document.querySelectorAll("#md-preview-toggle button").forEach((btn) => {
      btn.onclick = () => {
        mdPreviewMode = btn.dataset.mdMode;
        document.querySelectorAll("#md-preview-toggle button").forEach((b) => b.classList.toggle("active", b === btn));
        renderMdPreviewBox();
      };
    });

    const bibFileInput = document.getElementById("bib-file-input");
    document.getElementById("btn-load-bib").onclick = () => bibFileInput.click();
    bibFileInput.onchange = async () => {
      const f = bibFileInput.files?.[0];
      if (!f) return;
      document.getElementById("f-bib").value = await f.text();
      updateLiveState();
    };

    const dropzone = document.getElementById("dropzone");
    const fileInput = document.getElementById("paper-file-input");

    dropzone.onclick = () => fileInput.click();
    dropzone.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
      }
    };
    fileInput.onchange = () => {
      if (fileInput.files && fileInput.files[0]) {
        handleFileSelection(fileInput.files[0]);
      }
    };

    ["dragenter", "dragover"].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add("drag-active");
      });
    });
    ["dragleave", "drop"].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove("drag-active");
      });
    });
    dropzone.addEventListener("drop", (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (f) handleFileSelection(f);
    });

    document.getElementById("btn-clear-file").onclick = () => {
      selectedFile = null;
      selectedFileSha256 = "";
      extractedPreviewText = "";
      fileInput.value = "";
      document.getElementById("file-summary-card").classList.add("hidden");
      document.getElementById("manuscript-preview-wrap").classList.add("hidden");
      document.getElementById("dropzone").classList.remove("hidden");
      updateLiveState();
    };

    document.querySelectorAll("#submission-form input, #submission-form textarea, #submission-form select").forEach((el) => {
      el.addEventListener("input", updateLiveState);
      el.addEventListener("change", updateLiveState);
    });

    document.getElementById("btn-download-pkg").onclick = downloadMetadataYaml;
    document.getElementById("btn-server-validate").onclick = runServerPrecheck;
    document.getElementById("submission-form").addEventListener("submit", handleFormSubmit);

    updateLiveState();
    probeSubmissionGateway();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
