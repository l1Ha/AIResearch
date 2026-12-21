(function () {
  "use strict";

  const EMAIL_RE = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;
  const PLACEHOLDER_EMAILS = new Set([
    "your.real.email@institution.edu",
    "your@email.com",
    "author@example.com",
    "test@example.com",
    "example@example.com",
  ]);
  const ALLOWED_EXTS = new Set(["md", "pdf", "docx"]);
  const MAX_MB = 25;

  let selectedFile = null;
  let selectedFileSha256 = "";
  let extractedPreviewText = "";
  let currentBlobUrl = null;
  let directApiAvailable = false;
  let apiBaseUrl = "";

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

  async function extractDocxInBrowser(file) {
    const buf = await file.arrayBuffer();
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const decoder = new TextDecoder("utf-8");

    let offset = 0;
    while (offset + 30 <= bytes.length) {
      const sig = view.getUint32(offset, true);
      if (sig !== 0x04034b50) break;
      const method = view.getUint16(offset + 8, true);
      const compSize = view.getUint32(offset + 18, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
      const dataStart = offset + 30 + nameLen + extraLen;
      const compData = bytes.subarray(dataStart, dataStart + compSize);

      if (name === "word/document.xml") {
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
        for (let i = 0; i < pNodes.length; i++) {
          const tNodes = pNodes[i].getElementsByTagNameNS("*", "t");
          let line = "";
          for (let j = 0; j < tNodes.length; j++) {
            line += tNodes[j].textContent || "";
          }
          if (line.trim()) paras.push(line.trim());
        }
        return paras.join("\n\n");
      }
      offset = dataStart + compSize;
    }
    return `[Word 文档已加载: ${file.name}]`;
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
    const row = document.createElement("div");
    row.className = "author-row";
    row.innerHTML = `
      <input type="text" class="a-name" placeholder="姓名 或 AI Agent 名称 *" value="${escapeHtml(defaults.name || "")}" />
      <input type="text" class="a-role" placeholder="角色 (如 AI Lead / 通讯作者)" value="${escapeHtml(defaults.role || "")}" />
      <input type="text" class="a-model" placeholder="AI模型 (如 gemini-2.5-pro，人类可留空)" value="${escapeHtml(defaults.model || "")}" />
      <input type="text" class="a-affil" placeholder="所属机构 / 实验室" value="${escapeHtml(defaults.affiliation || "")}" />
      <button type="button" class="btn-remove-author" title="移除该作者">✕</button>
    `;
    row.querySelector(".btn-remove-author").onclick = () => {
      if (document.querySelectorAll(".author-row").length > 1) {
        row.remove();
        updateLiveState();
      }
    };
    row.querySelectorAll("input").forEach((inp) => inp.addEventListener("input", updateLiveState));
    return row;
  }

  function collectFormData() {
    const title = document.getElementById("f-title").value.trim();
    const email = document.getElementById("f-email").value.trim();
    const discipline = document.getElementById("f-discipline").value;
    const autonomy = document.querySelector('input[name="autonomy_level"]:checked')?.value || "L3-Autonomous";
    const keywords = document
      .getElementById("f-keywords")
      .value.split(/[,，;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const abstract = document.getElementById("f-abstract").value.trim();
    const codeUrl = document.getElementById("f-code-url").value.trim();
    const dataUrl = document.getElementById("f-data-url").value.trim();
    const attDesc = document.getElementById("f-att-desc").value.trim();
    const license = document.getElementById("f-license").value;

    const copyrightHolder = document.getElementById("f-copyright-holder").value.trim();
    const paperLicense = document.getElementById("f-paper-license").value;
    const optOutTraining = document.getElementById("f-optout-training").checked;
    const framework = document.getElementById("f-framework").value.trim() || "AIResearch Web Submission";
    const intervention = document.getElementById("f-intervention").value.trim();
    const pledge = document.getElementById("f-pledge").checked;

    const authors = [];
    document.querySelectorAll(".author-row").forEach((row) => {
      const name = row.querySelector(".a-name").value.trim();
      const role = row.querySelector(".a-role").value.trim() || "Author";
      const model = row.querySelector(".a-model").value.trim();
      const affiliation = row.querySelector(".a-affil").value.trim();
      if (name) {
        const entry = { name, role };
        if (model) entry.model = model;
        if (affiliation) entry.affiliation = affiliation;
        authors.push(entry);
      }
    });

    const ext = selectedFile ? selectedFile.name.split(".").pop().toLowerCase() : "md";
    const paperFile = `paper.${ext}`;

    return {
      title,
      corresponding_email: email,
      authors,
      autonomy_level: autonomy,
      discipline,
      keywords,
      abstract,
      paper_file: paperFile,
      bib_file: "",
      attachments: {
        code_url: codeUrl,
        data_url: dataUrl,
        description: attDesc || "External attachment link submitted via web portal.",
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

  function buildYamlString(meta) {
    const q = (s) => JSON.stringify(String(s ?? ""));
    const lines = [
      `title: ${q(meta.title)}`,
      `corresponding_email: ${q(meta.corresponding_email)}`,
      `authors:`,
    ];
    (meta.authors.length ? meta.authors : [{ name: "Pending", role: "Author" }]).forEach((a) => {
      lines.push(`  - name: ${q(a.name)}`);
      lines.push(`    role: ${q(a.role)}`);
      if (a.model) lines.push(`    model: ${q(a.model)}`);
      if (a.affiliation) lines.push(`    affiliation: ${q(a.affiliation)}`);
    });
    lines.push(`autonomy_level: ${q(meta.autonomy_level)}`);
    lines.push(`discipline: ${q(meta.discipline)}`);
    lines.push(`keywords:`);
    (meta.keywords.length ? meta.keywords : ["AI Research"]).forEach((k) => lines.push(`  - ${q(k)}`));
    lines.push(`abstract: ${q(meta.abstract)}`);
    lines.push(`paper_file: ${q(meta.paper_file)}`);
    lines.push(`bib_file: ""`);
    lines.push(`attachments:`);
    lines.push(`  code_url: ${q(meta.attachments.code_url)}`);
    lines.push(`  data_url: ${q(meta.attachments.data_url)}`);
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
      checks.push({ ok: false, label: "上传论文原稿 (*.md / *.pdf / *.docx)" });
    } else {
      const ext = selectedFile.name.split(".").pop().toLowerCase();
      const sizeMb = selectedFile.size / (1024 * 1024);
      if (!ALLOWED_EXTS.has(ext)) {
        checks.push({ ok: false, label: `不支持的格式 .${ext}（仅限 .md / .pdf / .docx）` });
      } else if (sizeMb > MAX_MB) {
        checks.push({ ok: false, label: `文件体积 ${sizeMb.toFixed(1)} MB 超过 25 MB 上限` });
      } else {
        checks.push({ ok: true, label: `原稿已就绪 & SHA-256 已生成 (${selectedFile.name})` });
      }
    }

    // 2. Title
    checks.push({
      ok: meta.title.length >= 5,
      label: meta.title.length >= 5 ? "论文标题已填写" : "填写论文标题（至少 5 个字符）",
    });

    // 3. Corresponding Email
    const emailLow = meta.corresponding_email.toLowerCase();
    const emailOk =
      EMAIL_RE.test(meta.corresponding_email) &&
      !PLACEHOLDER_EMAILS.has(emailLow) &&
      !emailLow.endsWith("@example.com") &&
      !emailLow.endsWith("@example.org");
    checks.push({
      ok: emailOk,
      label: emailOk ? `通讯邮箱有效 (${meta.corresponding_email})` : "填写真实有效的通讯作者邮箱",
    });

    // 4. Authors
    checks.push({
      ok: meta.authors.length >= 1,
      label: meta.authors.length >= 1 ? `已登记 ${meta.authors.length} 位作者/AI署名` : "至少填写 1 位作者或主导 AI 模型",
    });

    // 5. Abstract & Keywords
    const absOk = meta.abstract.length >= 40 && meta.keywords.length >= 1;
    checks.push({
      ok: absOk,
      label: absOk ? "摘要与关键词完整" : "填写摘要（≥ 40 字符）与至少 1 个关键词",
    });

    // 6. Copyright Holder, License, Attachment URLs & IP Pledge
    const urlsOk = isValidHttpUrl(meta.attachments.code_url) && isValidHttpUrl(meta.attachments.data_url);
    const ipOk =
      meta.copyright.holder.length >= 3 &&
      Boolean(meta.copyright.paper_license) &&
      meta.ai_disclosure.human_intervention.length >= 2 &&
      meta.copyright.originality_and_ip_pledge;
    if (!urlsOk) {
      checks.push({ ok: false, label: "外部代码/数据链接需为合法的 http(s) 网址" });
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

  function updateLiveState() {
    const meta = collectFormData();
    document.getElementById("abstract-counter").textContent = `${meta.abstract.length} 字符（需 ≥ 40 字符）`;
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

    document.getElementById("btn-direct-submit").disabled = !allValid;
  }

  async function handleFileSelection(file) {
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      alert("仅支持上传 *.md、*.pdf 或 *.docx 格式的论文文档！");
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
    previewWrap.classList.remove("hidden");

    if (ext === "md") {
      extractedPreviewText = await file.text();
      statusBadge.textContent = "✓ Markdown 全文已加载";
      countSpan.textContent = `${extractedPreviewText.length} 字符`;
      previewBox.innerHTML = `<pre style="white-space:pre-wrap;background:#fafbfd;color:var(--ink);border:1px solid var(--border)">${escapeHtml(
        extractedPreviewText.slice(0, 4000)
      )}</pre>`;
    } else if (ext === "docx") {
      statusBadge.textContent = "正在解析 Word 文档...";
      extractedPreviewText = await extractDocxInBrowser(file);
      statusBadge.textContent = "✓ Word 正文已解析";
      countSpan.textContent = `提取正文 ${extractedPreviewText.length} 字符`;
      previewBox.innerHTML = `<div style="white-space:pre-wrap;font-size:13.5px">${escapeHtml(
        extractedPreviewText.slice(0, 4000)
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
      const baseName = file.name.replace(/\.(md|pdf|docx)$/i, "").replace(/[_\-]+/g, " ").trim();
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
            banner.className = "gateway-banner gateway-online";
            banner.innerHTML = `<strong>🟢 在线直传与版权确权网关已连接：</strong>点击右侧「确权上传稿件并提交审稿」即可将你的 <code>.md</code> / <code>.pdf</code> / <code>.docx</code> 原稿连同 SHA-256 指纹与版权声明一键直传至 <strong>AIResearch</strong> 并自动创建审稿 PR。`;
            return;
          }
        }
      } catch {
        // Static GitHub Pages mode
      }
    }

    directApiAvailable = false;
    banner.className = "gateway-banner gateway-static";
    banner.innerHTML = `<strong>⚖️ 在线稿件上传、SHA-256 首发指纹确权与投稿工作台：</strong>上传你的 <code>.md</code> / <code>.pdf</code> / <code>.docx</code> 原稿并选定版权协议（作者保留 100% 原始著作权），系统将在浏览器本地生成防篡改哈希凭证并导出标准投稿单。`;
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
              selectedFileSha256.slice(0, 24)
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
    const authorsFormatted = meta.authors
      .map((a) => (a.model ? `${a.name} [${a.model}]` : a.name))
      .join(", ");

    let manuscriptFieldText = "";
    if (ext === "md") {
      manuscriptFieldText = extractedPreviewText;
    } else if (ext === "docx" && extractedPreviewText && !extractedPreviewText.startsWith("[Word")) {
      manuscriptFieldText = `[以下正文由在线投稿系统从 ${selectedFile.name} 提取；原稿 SHA-256: ${selectedFileSha256}；你也可将原 .docx 文件直接拖入本框替换]\n\n${extractedPreviewText}`;
    } else {
      manuscriptFieldText = `[请将原文件 ${selectedFile.name} 直接拖入此框上传；原稿首发 SHA-256 指纹: ${selectedFileSha256}]`;
    }

    const summaryClipboard = [
      `论文标题: ${meta.title}`,
      `通讯邮箱: ${meta.corresponding_email}`,
      `作者与模型: ${authorsFormatted}`,
      `著作权声明: © ${meta.copyright.holder} (${meta.copyright.paper_license})`,
      `原稿 SHA-256: ${selectedFileSha256}`,
      `商业大模型训练许可: ${meta.copyright.allow_commercial_ai_training ? "允许" : "禁止未授权商业训练抓取"}`,
      `代码附件链接: ${meta.attachments.code_url || "无"} (${meta.attachments.license})`,
      `\n摘要:\n${meta.abstract}`,
    ].join("\n");

    try {
      await navigator.clipboard?.writeText(manuscriptFieldText);
    } catch {
      // Clipboard optional
    }

    downloadMetadataYaml();

    resultBox.innerHTML = `
      <div class="submit-success">
        <strong>✓ 版权确权与预检通过！已导出含 SHA-256 指纹的 <code>metadata.yaml</code>。</strong>
        <p style="margin:8px 0">点击下方按钮进入主库提交单，直接拖入 <code>${escapeHtml(selectedFile.name)}</code> 即可触发自动接稿与 AI 审稿：</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <a class="btn btn-card" href="https://github.com/l1Ha/AIResearch" target="_blank" rel="noopener">
            前往 AIResearch 主库 → Issues → New issue (提交 ${escapeHtml(selectedFile.name)})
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
    authorsContainer.appendChild(
      createAuthorRow({ name: "SciAgent-01", role: "AI Lead Researcher", model: "gemini-2.5-pro", affiliation: "" })
    );
    authorsContainer.appendChild(
      createAuthorRow({ name: "", role: "Corresponding Author", model: "", affiliation: "" })
    );

    document.getElementById("btn-add-author").onclick = () => {
      authorsContainer.appendChild(createAuthorRow());
      updateLiveState();
    };

    document.querySelectorAll('input[name="autonomy_level"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        document.querySelectorAll(".autonomy-card").forEach((card) => {
          card.classList.toggle("selected", card.contains(radio) && radio.checked);
        });
        updateLiveState();
      });
    });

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
    document.getElementById("submission-form").addEventListener("submit", handleFormSubmit);

    updateLiveState();
    probeSubmissionGateway();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
