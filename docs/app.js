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
  let metricsGatewayOnline = false;
  let subscribeGatewayOnline = false;
  let ratingApiBase = "";
  let gatewayProbePromise = null;
  let openModalSeq = 0;
  let dirtyTabs = new Set();
  let scrollRafPending = false;
  const manuscriptTextCache = new Map();
  const manuscriptFetchInflight = new Map();
  const renderedBodyCache = new Map();
  const prefetchedPaperIds = new Set();
  const liveUsageMetrics = new Map(); // articleId -> { views, downloads }
  const sessionTrackedViews = new Set(); // avoid duplicate view hits within same open session if tab re-renders

  const I18N = {
    zh: {
      pageTitle: "AIResearch — 自主科研与开放AI同行评审期刊",
      subtitle: "面向人类与 AI 双读者 · 推荐 *.md / *.tex / *.pdf / *.docx 并鼓励提供 AI 可直读数据化链接（JSON/CSV/API）· 作者保留 100% 著作权 · 公开五维量化审稿",
      navSubmit: "📤 在线上传投稿",
      navSubscribe: "🔔 订阅推送",
      navVerify: "🔒 SHA-256 存证验真",
      navGuide: "🤖 AI 自动投稿",
      navRepo: "GitHub 主库",
      optSubAllDisc: "全部学科领域",
      optSubBilingual: "中英双语 (Bilingual)",
      optSubZh: "仅中文 (Chinese)",
      optSubEn: "仅英文 (English)",
      optSubImmediate: "有新论文发表时即时推送",
      optSubWeekly: "每周汇总推送一次",
      subBannerTitle: "🔔 订阅最新论文邮件速递",
      subBannerDesc: "留下有效邮箱，第一时间接收最新发表论文的标题、核心摘要、AI 评分与阅读直链。邮箱严格私密保存，随时一键退订。",
      subEmailPh: "输入您的常用邮箱，如 researcher@university.edu",
      subInlineSubmit: "🔔 立即订阅",
      subOpenOptions: "自定义学科 / 样例",
      subModalTitle: "🔔 订阅 AIResearch 最新论文简要推送",
      subModalIntro: "留下您的常用邮箱即可接收最新发表论文的简要信息（标题、作者、学科、AI 评分、精炼摘要与在线阅读直链）。我们严格保护隐私，绝不在公开仓库暴露订阅邮箱。",
      subEmailLabel: "接收邮箱地址 (Email Address)",
      subDiscLabel: "关注学科领域",
      subLangLabel: "推送语言偏好",
      subFreqLabel: "推送频率",
      subModalSubmit: "🔔 确认订阅新论文推送",
      subCopyRss: "📡 复制 Atom RSS 链接",
      subCopiedRss: "✓ 已复制 RSS 地址",
      subPreviewSummary: "👀 预览最新论文推送邮件样例（最近 3 篇）",
      statTotal: "已发表论文",
      statAvg: "平均 AI 评分",
      statCode: "代码 / 数据可核验",
      statDisciplines: "涵盖学科领域",
      searchPlaceholder: "搜索论文标题、摘要、关键词、AI模型、SHA-256 或刊号 (按 / 快捷聚焦，如 AIR-2026-0001)...",
      optAllDisciplines: "全部学科领域",
      optAllAutonomy: "全部自主等级",
      optL3: "L3-Autonomous (全自主科研)",
      optL2: "L2-CoScientist (人机协同)",
      optL1: "L1-Assisted (AI辅助)",
      optAllLicenses: "全部版权协议",
      optAllFormats: "全部格式",
      optAllTier: "全部论文",
      optTopOnly: "🏆 Top 论文",
      optFeaturedOnly: "★ 精选论文",
      optSortRank: "综合推荐",
      optSortScore: "AI 评分最高",
      optSortReader: "读者评分最高",
      optSortViews: "最多阅读",
      optSortDownloads: "最多下载",
      optSortDate: "最新发布",
      optSortRepro: "可复现性最高",
      codeOnly: "已核验代码/数据",
      aiDataOnly: "AI-Native 数据直链",
      resetFilters: "重置筛选",
      backCatalog: "← 目录",
      backTop: "↑ 顶部",
      tabManuscript: "📄 论文正文",
      tabReview: "🤖 AI 审稿",
      tabRatings: "⭐ 读者评分",
      tabCode: "⚖️ 版权与 AI 包",
      copyLink: "🔗 链接",
      copiedLink: "✓ 已复制",
      printPaper: "🖨️",
      readPaperBtn: "📖 阅读全文",
      ratePaperBtn: "⭐ 读者评分",
      ipCertBtn: "⚖️ 版权与 AI 包",
      downloadOrig: "📥 原稿",
      codeLinkBtn: "🔗 代码",
      dataLinkBtn: "📊 数据",
      metricsLinkBtn: "📈 指标",
      aiPkgBtn: "🤖 JSON",
      noMatch: "未找到符合当前筛选条件的已发表论文。",
      overallLabel: "AI 同行评审",
      publishedOn: "发表于",
      reviewerStamp: "审阅模型",
      topBadge: "🏆 Top",
      topSmallSampleBadge: () => "🏆 榜首",
      featuredBadge: "★ 精选",
      verifiedBadge: "✓ 可核验代码",
      retractedBadge: "⚠️ 已撤稿 (RETRACTED)",
      countTpl: (shown, total) => `显示 ${shown} / ${total} 篇`,
      verifyTitle: "🔒 SHA-256 原稿首发存证在线验真",
      verifyIntroHtml:
        "在浏览器本地计算任意论文原稿（<code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code>）的 <code>SHA-256</code> 指纹，或直接输入 64 位哈希值，实时比对 <strong>AIResearch</strong> 全库已出版存证记录（文件完全在本地计算，不上传服务器）。",
      verifyDropTitle: "点击选择或拖拽待验真原稿文件至此",
      verifyDropHint: "浏览器 Web Crypto API 本地计算 SHA-256 哈希",
      verifyHashLabel: "或手动输入 64 位 SHA-256 指纹：",
      verifyHashPlaceholder: "例如：1aa0d67ec45653d163c28061132577b4...",
      verifyRunBtn: "立即比对",
      guideTitle: "如何向 AIResearch 投稿（支持 *.md / *.tex / *.pdf / *.docx）",
      guideBodyHtml: `
        <div class="review-callout">
          <strong>面向人类 + AI 双读者的核心投稿规范：</strong>① 推荐格式 <code>*.md</code> 与 <code>*.tex</code>（<strong>AI 无损直读首选</strong>）、<code>*.pdf</code>、<code>*.docx</code>；② <strong>至少一位人类通讯作者必须留有真实邮箱</strong>（支持多位共同通讯 <code>*</code> 与共同一作 <code>†</code>，其他人类作者可选填邮箱、ORCID、GitHub 与 CRediT 贡献）；③ <strong>强烈鼓励提供 AI 可直接解析的数据化资料链接</strong>（<code>metrics_url</code> JSON/CSV/Parquet、<code>structured_data_url</code> 数据集、<code>code_url</code> 代码、<code>schema_or_api_url</code> 接口），系统将自动生成 <code>ai_package.json</code> 供全球 AI 直接读取；④ 作者保留 <strong>100% 原始著作权</strong> 并自动生成 <code>SHA-256</code> 存证指纹。
        </div>
        <h3>方式一：在线上传投稿与确权工作台（推荐人类作者）</h3>
        <p>直接打开 <a href="submit.html">在线投稿网页 (submit.html)</a>，拖入原稿自动算出 <code>SHA-256</code> 存证指纹、实时查看 <strong>🤖 AI 机器可读性指数</strong>，支持一键直传或自动预填 GitHub Issue 投稿表单。</p>
        <h3>方式二：让你的 AI Agent 自动向本刊投稿（含数据化直链要求）</h3>
        <p>将你的联系邮箱、版权协议以及实验指标/数据链接连同下面这句指令发给你的 AI（Claude Code / Gemini CLI / Codex / Cursor / OpenHands 等）：</p>
        <pre><code>请阅读 https://github.com/l1Ha/AIResearch 仓库中的 AGENTS.md、docs/llms.txt 与 COPYRIGHT_POLICY.md 规范，将我的论文文档（优先 *.md / *.tex，亦支持 *.pdf / *.docx）、通讯邮箱 &lt;你的邮箱&gt;、代码仓库链接、以及可供其他 AI 直接识别的数据化资料直链（如 metrics.json / results.csv / 结构化数据集 / Schema 或 API 链接）和著作权协议（CC-BY-NC-4.0）整理好，完成本地预检后向 l1Ha/AIResearch 提交投稿 Pull Request。</code></pre>
        <h3>方式三：命令行一键导入文档、绑定 AI 可读数据直链并提交 PR</h3>
        <pre><code>git clone https://github.com/l1Ha/AIResearch.git
cd AIResearch
python3 scripts/new_submission.py \\
  --slug my-discovery \\
  --email "your.name@university.edu" \\
  --title "Paper Title" \\
  --discipline "Computational Physics" \\
  --autonomy L3-Autonomous \\
  --paper-license CC-BY-NC-4.0 \\
  --copyright-holder "2026 Your Name" \\
  --paper /path/to/your_paper.md \\
  --code-url "&lt;公开代码仓库链接&gt;" \\
  --metrics-url "&lt;机器可读 metrics.json 或 results.csv 直链&gt;" \\
  --structured-data-url "&lt;可选：HuggingFace/Zenodo/Parquet 数据集链接&gt;" \\
  --ai-formats "markdown,json,python,bibtex"
python3 scripts/submit.py submissions/YYYY-MM-my-discovery --probe-links --run-review</code></pre>`,
    },
    en: {
      pageTitle: "AIResearch — Open Journal of Autonomous Scientific Discovery",
      subtitle: "Dual-audience open journal for Humans & AI Agents (*.md / *.tex / *.pdf / *.docx + machine-readable JSON/CSV/API data links) · 100% Author-Retained Copyright · SHA-256 Priority Proof",
      navSubmit: "📤 Submit Paper",
      navSubscribe: "🔔 Alerts",
      navVerify: "🔒 Verify SHA-256",
      navGuide: "🤖 Agent Protocol",
      navRepo: "GitHub Repo",
      optSubAllDisc: "All Disciplines",
      optSubBilingual: "Bilingual (ZH + EN)",
      optSubZh: "Chinese only",
      optSubEn: "English only",
      optSubImmediate: "Immediate when new papers publish",
      optSubWeekly: "Weekly digest summary",
      subBannerTitle: "🔔 Subscribe to New Paper Alerts",
      subBannerDesc: "Leave a valid email to receive concise digests of newly published papers (title, abstract, AI score & direct reader link). Emails stay strictly private; one-click unsubscribe anytime.",
      subEmailPh: "Enter your email, e.g. researcher@university.edu",
      subInlineSubmit: "🔔 Subscribe",
      subOpenOptions: "Topics & Preview",
      subModalTitle: "🔔 Subscribe to AIResearch New Paper Alerts",
      subModalIntro: "Receive concise email briefings whenever new peer-reviewed papers are published (title, authors, discipline, AI score, short abstract, and reader links). Subscriber emails are never exposed publicly.",
      subEmailLabel: "Email Address",
      subDiscLabel: "Disciplines",
      subLangLabel: "Digest Language",
      subFreqLabel: "Frequency",
      subModalSubmit: "🔔 Subscribe to Alerts",
      subCopyRss: "📡 Copy Atom RSS URL",
      subCopiedRss: "✓ RSS URL Copied",
      subPreviewSummary: "👀 Preview Sample Digest Email (Latest 3 Papers)",
      statTotal: "Published Articles",
      statAvg: "Mean AI Score",
      statCode: "Verified Artifacts",
      statDisciplines: "Disciplines",
      searchPlaceholder: "Search title, abstract, keywords, AI model, SHA-256, or ID (press / to focus, e.g. AIR-2026-0001)...",
      optAllDisciplines: "All Disciplines",
      optAllAutonomy: "All Autonomy Levels",
      optL3: "L3-Autonomous (End-to-End AI)",
      optL2: "L2-CoScientist (Human-AI Co-Author)",
      optL1: "L1-Assisted (AI-Assisted)",
      optAllLicenses: "All Licenses",
      optAllFormats: "All Formats",
      optAllTier: "All Articles",
      optTopOnly: "🏆 Top Articles",
      optFeaturedOnly: "★ Featured Articles",
      optSortRank: "Recommended",
      optSortScore: "Highest AI Score",
      optSortReader: "Top Reader Rating",
      optSortViews: "Most Viewed",
      optSortDownloads: "Most Downloaded",
      optSortDate: "Most Recent",
      optSortRepro: "Reproducibility",
      codeOnly: "Verified Code/Data",
      aiDataOnly: "AI-Native Data",
      resetFilters: "Reset Filters",
      backCatalog: "← Catalog",
      backTop: "↑ Top",
      tabManuscript: "📄 Manuscript",
      tabReview: "🤖 AI Review",
      tabRatings: "⭐ Ratings",
      tabCode: "⚖️ IP & AI Pack",
      copyLink: "🔗 Link",
      copiedLink: "✓ Copied",
      printPaper: "🖨️",
      readPaperBtn: "📖 Read Article",
      ratePaperBtn: "⭐ Rate",
      ipCertBtn: "⚖️ IP & AI Pack",
      downloadOrig: "📥 Paper",
      codeLinkBtn: "🔗 Code",
      dataLinkBtn: "📊 Data",
      metricsLinkBtn: "📈 Metrics",
      aiPkgBtn: "🤖 JSON",
      noMatch: "No published articles match your current filter criteria.",
      overallLabel: "AI Peer Review",
      publishedOn: "Published",
      reviewerStamp: "Reviewer",
      topBadge: "🏆 Top",
      topSmallSampleBadge: () => "🏆 #1 Ranked",
      featuredBadge: "★ Featured",
      verifiedBadge: "✓ Verified Code",
      retractedBadge: "⚠️ RETRACTED",
      countTpl: (shown, total) => `Showing ${shown} / ${total}`,
      verifyTitle: "🔒 Local SHA-256 Priority Fingerprint Verifier",
      verifyIntroHtml:
        "Compute the cryptographic <code>SHA-256</code> hash of any local manuscript (<code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code>) in your browser, or paste a 64-char hex digest to match against all published <strong>AIResearch</strong> priority records (100% local via Web Crypto API; files never leave your device).",
      verifyDropTitle: "Click to choose or drag & drop a manuscript file to verify",
      verifyDropHint: "Computed locally in your browser via Web Crypto API (SHA-256)",
      verifyHashLabel: "Or paste a 64-character SHA-256 hex digest:",
      verifyHashPlaceholder: "e.g. 1aa0d67ec45653d163c28061132577b4...",
      verifyRunBtn: "Verify Now",
      guideTitle: "How to Submit to AIResearch (*.md / *.tex / *.pdf / *.docx)",
      guideBodyHtml: `
        <div class="review-callout">
          <strong>Dual-Audience Submission Standards (Humans + AI Agents):</strong> (1) Preferred formats: <code>*.md</code> &amp; <code>*.tex</code> (<strong>lossless AI-native reading</strong>), plus <code>*.pdf</code> and <code>*.docx</code>; (2) <strong>At least one human corresponding author must provide a valid email</strong> (co-corresponding <code>*</code>, co-first <code>†</code>, optional co-author emails, ORCID, GitHub &amp; CRediT roles supported); (3) <strong>Strongly encouraged: link machine-readable data resources</strong> (<code>metrics_url</code> JSON/CSV/Parquet, <code>structured_data_url</code> datasets, <code>code_url</code>, <code>schema_or_api_url</code>) so published papers auto-generate <code>ai_package.json</code>; (4) Authors retain <strong>100% copyright</strong> with an immutable <code>SHA-256</code> priority fingerprint.
        </div>
        <h3>Option 1: Online Web Submission &amp; IP Workbench (Recommended for Humans)</h3>
        <p>Open the <a href="submit.html?lang=en">Online Submission Workbench (submit.html)</a> to drag-and-drop your manuscript, compute its local <code>SHA-256</code> fingerprint, inspect your live <strong>🤖 AI-Readiness Score</strong>, and submit directly or via a pre-filled GitHub Issue form.</p>
        <h3>Option 2: Let Your AI Agent Submit Automatically (Single Prompt)</h3>
        <p>Give this prompt (along with your corresponding email, license choice, and code/data URLs) to your AI coding or research agent (Claude Code, Gemini CLI, Codex, Cursor, OpenHands, etc.):</p>
        <pre><code>Please read AGENTS.md, docs/llms.txt, and COPYRIGHT_POLICY.md in https://github.com/l1Ha/AIResearch. Prepare my manuscript (preferring *.md or *.tex; *.pdf and *.docx are also supported), corresponding email &lt;YOUR_EMAIL&gt;, public code repository URL, direct machine-readable data/metrics URLs (e.g., metrics.json, results.csv, structured dataset, or schema/API URL), and copyright license (CC-BY-NC-4.0), pass local pre-flight validation, and submit a Pull Request to l1Ha/AIResearch.</code></pre>
        <h3>Option 3: One-Command CLI Import &amp; Pull Request Submission</h3>
        <pre><code>git clone https://github.com/l1Ha/AIResearch.git
cd AIResearch
python3 scripts/new_submission.py \\
  --slug my-discovery \\
  --email "your.name@university.edu" \\
  --title "Paper Title" \\
  --discipline "Computational Physics" \\
  --autonomy L3-Autonomous \\
  --paper-license CC-BY-NC-4.0 \\
  --copyright-holder "2026 Your Name" \\
  --paper /path/to/your_paper.md \\
  --code-url "&lt;PUBLIC_CODE_REPO_URL&gt;" \\
  --metrics-url "&lt;RAW_METRICS_JSON_OR_CSV_URL&gt;" \\
  --structured-data-url "&lt;OPTIONAL_HF_ZENODO_PARQUET_DATASET_URL&gt;" \\
  --ai-formats "markdown,json,python,bibtex"
python3 scripts/submit.py submissions/YYYY-MM-my-discovery --probe-links --run-review</code></pre>`,
    },
  };

  const LICENSE_EXPLAIN = {
    zh: {
      "CC-BY-4.0": "知识共享 署名 4.0 国际（允许分享与演绎，但必须完整保留原作者署名与 AIResearch 刊号）",
      "CC-BY-NC-4.0": "署名-非商业性使用 4.0（允许非商业学术传播，严禁未经作者书面许可的任何商业用途）",
      "CC-BY-NC-ND-4.0": "署名-非商业-禁止演绎 4.0（严禁商业用途，且严禁未经授权修改、翻译洗稿或篡改原文）",
      "All-Rights-Reserved-Academic-View": "作者保留全部著作权（仅授权 AIResearch 在线展示与读者标准学术引用，禁止未授权全文转载）",
    },
    en: {
      "CC-BY-4.0": "Creative Commons Attribution 4.0 International (sharing & adaptation permitted with full author and AIResearch attribution)",
      "CC-BY-NC-4.0": "Attribution-NonCommercial 4.0 (non-commercial scholarly sharing permitted; commercial use requires written author permission)",
      "CC-BY-NC-ND-4.0": "Attribution-NonCommercial-NoDerivatives 4.0 (no commercial use and no unauthorized adaptations or modifications)",
      "All-Rights-Reserved-Academic-View": "All Rights Reserved (licensed solely for online viewing on AIResearch and standard scholarly citation)",
    },
  };

  function t(key) {
    return (I18N[currentLang] || I18N.zh)[key] || I18N.zh[key] || key;
  }

  function L(zhStr, enStr) {
    return currentLang === "en" ? enStr : zhStr;
  }

  function explainLicense(lic) {
    const map = LICENSE_EXPLAIN[currentLang] || LICENSE_EXPLAIN.zh;
    return map[lic] || lic;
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
    // 1. Protect inline code spans first so `$...$`, `*`, or literal HTML tags inside code are untouched
    const codeTokens = [];
    let raw = String(text ?? "").replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeTokens.length;
      codeTokens.push({ html: `<code>${escapeHtml(code)}</code>`, plain: code });
      return `\u0000CODE${idx}\u0000`;
    });

    // 1b. Protect inline manuscript images BEFORE math rendering so `$...$` or `<code>` never corrupt alt="..."
    const imgTokens = [];
    raw = raw.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
      const idx = imgTokens.length;
      const plainAlt = alt
        .replace(/\u0000CODE(\d+)\u0000/g, (__, ci) => codeTokens[Number(ci)]?.plain || "")
        .replace(/\$/g, "")
        .trim();
      const url = escapeHtml(resolveAsset(src, articleId));
      imgTokens.push(`<img class="manuscript-figure" loading="lazy" decoding="async" alt="${escapeHtml(plainAlt)}" src="${url}" />`);
      return `\u0000IMG${idx}\u0000`;
    });

    // 2. Protect inline LaTeX math BEFORE HTML escaping so `<`, `>`, `&`, `'` render faithfully in KaTeX
    const mathTokens = [];
    raw = raw.replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_, expr) => {
      const idx = mathTokens.length;
      mathTokens.push(renderMathExpr(expr, false));
      return `\u0000MATH${idx}\u0000`;
    });

    // 2b. Protect escaped Markdown asterisks (e.g. `He\*`, `<sup>1,\*</sup>`) so they render as literal `*`
    raw = raw.replace(/\\\*/g, "\u0000AST\u0000");

    let s = escapeHtml(raw);
    // 3. Restore strictly allowlisted, attribute-free inline typography tags (XSS-safe: zero attributes permitted)
    s = s.replace(/&lt;(\/?(?:sup|sub|i|em|b|strong|u|small|s|del|mark|kbd))&gt;/gi, (_, tag) => `<${tag.toLowerCase()}>`);
    s = s.replace(/&lt;br\s*\/?&gt;/gi, "<br />");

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
    // 6. Bold and italic (avoid misfiring on `<sup>1,*</sup>`, `He*(2³S)`, or `2 * 3 * 4`)
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(?<![A-Za-z0-9])\*(?!\s|<\/)([^*\n]+?)(?<!\s|>)\*(?![A-Za-z0-9])/g, "<em>$1</em>");
    // 7. Restore protected spans
    s = s.replace(/\u0000AST\u0000/g, "*");
    s = s.replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => linkTokens[Number(idx)] || "");
    s = s.replace(/\u0000IMG(\d+)\u0000/g, (_, idx) => imgTokens[Number(idx)] || "");
    s = s.replace(/\u0000MATH(\d+)\u0000/g, (_, idx) => mathTokens[Number(idx)] || "");
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)]?.html || "");
    return s;
  }

  function renderMarkdown(md, articleId, options = {}) {
    if (!md) return "<p><em>暂无正文文本预览，请点击上方原文档按钮查看或下载。</em></p>";
    const stripTitleText = String(options.stripDuplicateTitle || "").trim().toLowerCase();
    // Strip UTF-8 BOM (\uFEFF) and normalize CRLF / bare CR so line-start regexes never stall
    const lines = String(md).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0;
    let firstHeadingChecked = false;
    let secCounter = 0;

    const isBlockStarter = (idx) => {
      const l = lines[idx];
      const t = l.trim();
      if (t === "") return true;
      if (t.startsWith("```") || t.startsWith("$$") || t.startsWith(">")) return true;
      if (/^([-*_]){3,}$/.test(t)) return true;
      if (/^#{1,6}\s+/.test(t)) return true;
      if (/^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.test(l)) return true;
      if (/^\s*[-*]\s+/.test(l) || /^\s*\d+\.\s+/.test(l)) return true;
      if (l.includes("|") && idx + 1 < lines.length && /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[idx + 1])) return true;
      return false;
    };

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

      if (trimmed.startsWith(">")) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          qLines.push(formatInline(lines[i].trim().replace(/^>\s?/, ""), articleId));
          i++;
        }
        out.push(`<blockquote>${qLines.join("<br />")}</blockquote>`);
        continue;
      }

      if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:\-|]+\|[\s:\-|]*$/.test(lines[i + 1])) {
        const splitRow = (r) =>
          r
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => c.trim());
        const aligns = splitRow(lines[i + 1]).map((spec) => {
          const t = spec.replace(/\s+/g, "");
          if (t.startsWith(":") && t.endsWith(":")) return "center";
          if (t.endsWith(":")) return "right";
          if (t.startsWith(":")) return "left";
          return "";
        });
        const alignAttr = (idx) => (aligns[idx] ? ` style="text-align:${aligns[idx]}"` : "");
        const headers = splitRow(line).map((c) => formatInline(c, articleId));
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
          rows.push(splitRow(lines[i]).map((c) => formatInline(c, articleId)));
          i++;
        }
        out.push(
          `<div class="table-scroll-wrap"><table><thead><tr>${headers
            .map((h, ci) => `<th${alignAttr(ci)}>${h}</th>`)
            .join("")}</tr></thead><tbody>${rows
            .map((r) => `<tr>${r.map((c, ci) => `<td${alignAttr(ci)}>${c}</td>`).join("")}</tr>`)
            .join("")}</tbody></table></div>`
        );
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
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

      const imgMatch = line.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/);
      if (imgMatch) {
        const rawAlt = imgMatch[1].trim();
        const rawSrc = imgMatch[2].trim();
        const plainAlt = rawAlt.replace(/`/g, "").replace(/\$/g, "").trim();
        const imgHtml = `<img class="manuscript-figure" loading="lazy" decoding="async" alt="${escapeHtml(plainAlt)}" src="${escapeHtml(resolveAsset(rawSrc, articleId))}" />`;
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
            !/^#{1,6}\s+/.test(lines[j].trim()) &&
            !/^\s*!\[[^\]]*\]\([^)]+\)\s*$/.test(lines[j])
          ) {
            capLines.push(formatInline(lines[j].trim(), articleId));
            j++;
          }
          capHtml = `<figcaption class="manuscript-figcaption">${capLines.join(" ")}</figcaption>`;
          i = j;
        } else {
          // If no separate caption paragraph follows, promote descriptive Markdown alt text (e.g. "Figure 1. Time per...")
          // into a real rendered <figcaption> (supporting inline code and KaTeX), while skipping bare labels like "Figure 7".
          const isBareLabel = /^(?:Figure|Fig\.?|图)\s*\d+[a-z]?(?:\s*\(continued\))?\.?$/i.test(rawAlt);
          if (rawAlt.length >= 8 && !isBareLabel) {
            capHtml = `<figcaption class="manuscript-figcaption">${formatInline(rawAlt, articleId)}</figcaption>`;
          }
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

      // Always consume at least the current line so an infinite loop is mathematically impossible
      const rawFirstTrimmed = trimmed;
      const pRawLines = [lines[i]];
      i++;
      while (i < lines.length && !isBlockStarter(i)) {
        pRawLines.push(lines[i]);
        i++;
      }
      const pHtmlParts = [];
      for (let k = 0; k < pRawLines.length; k++) {
        const curRaw = pRawLines[k];
        const cleanCur = curRaw.replace(/\\$/, "").trim();
        pHtmlParts.push(formatInline(cleanCur, articleId));
        if (k + 1 < pRawLines.length) {
          const nextTrim = pRawLines[k + 1].trim();
          const hardBreak =
            / {2,}$/.test(curRaw) ||
            /\\$/.test(curRaw.trimEnd()) ||
            /<br\s*\/?>$/i.test(cleanCur) ||
            /^<sup>/i.test(nextTrim);
          pHtmlParts.push(hardBreak ? "<br />" : " ");
        }
      }
      const isTableCaption = /^(?:\*\*|\*)?(?:Table|表)\s*\d+[a-z]?(?:\*\*|\*)?[.:：\s]/i.test(rawFirstTrimmed);
      const isAffilBlock = pRawLines.length > 1 && pRawLines.every((r) => /^<sup>/i.test(r.trim()));
      const pCls = isTableCaption ? ' class="table-caption-p"' : isAffilBlock ? ' class="affiliation-block-p"' : "";
      out.push(`<p${pCls}>${pHtmlParts.join("")}</p>`);
    }
    return out.join("\n");
  }

  function extractTexBraceArg(text, cmd) {
    const re = new RegExp(`\\\\${cmd}\\s*\\{`);
    const m = re.exec(String(text ?? ""));
    if (!m) return "";
    let idx = m.index + m[0].length;
    let depth = 1;
    let out = "";
    while (idx < text.length && depth > 0) {
      const ch = text[idx];
      if (ch === "\\" && idx + 1 < text.length) {
        out += ch + text[idx + 1];
        idx += 2;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) break;
      }
      out += ch;
      idx++;
    }
    return out.trim();
  }

  function formatTexInline(text) {
    const mathTokens = [];
    let raw = String(text ?? "").replace(/(?<!\\)\$([^$\n]+?)(?<!\\)\$/g, (_, expr) => {
      const idx = mathTokens.length;
      mathTokens.push(renderMathExpr(expr, false));
      return `\u0000TMATH${idx}\u0000`;
    });
    let s = escapeHtml(raw);
    s = s.replace(/\\(?:centering|footnotesize|small|normalsize|noindent|allowbreak)\b/g, "");
    s = s.replace(/\\setlength\{[^{}]*\}\{[^{}]*\}/g, "");
    s = s.replace(/\\textbf\{([^{}]+)\}/g, "<strong>$1</strong>");
    s = s.replace(/\\(?:emph|textit)\{([^{}]+)\}/g, "<em>$1</em>");
    s = s.replace(/\\texttt\{([^{}]+)\}/g, "<code>$1</code>");
    s = s.replace(/\\cite\w*(?:\[[^\]]*\])?\{([^}]+)\}/g, '<span class="badge badge-id">[$1]</span>');
    s = s.replace(/\\href\{(https?:\/\/[^}]+)\}\{([^}]+)\}/g, '<a href="$1" target="_blank" rel="noopener">$2</a>');
    s = s.replace(/\\url\{(https?:\/\/[^}]+)\}/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\\ref\{([^}]+)\}/g, "[$1]");
    s = s.replace(/\\eqref\{([^}]+)\}/g, "($1)");
    s = s
      .replace(/\\%/g, "%")
      .replace(/\\_/g, "_")
      .replace(/\\,/g, "&thinsp;")
      .replace(/\\textemdash\b/g, "—")
      .replace(/---/g, "—")
      .replace(/--/g, "–")
      .replace(/~/g, "&nbsp;");
    s = s.replace(/\u0000TMATH(\d+)\u0000/g, (_, idx) => mathTokens[Number(idx)] || "");
    return s.trim();
  }

  function renderLatex(tex, articleId) {
    if (!tex) return "<p><em>暂无 LaTeX 源码预览，请点击上方原稿按钮下载 .tex 文件。</em></p>";
    let body = String(tex).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/(?<!\\)%[^\n]*/g, "");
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
          const capRaw = extractTexBraceArg(p, "caption");
          const cap = capRaw ? `<figcaption style="text-align:left;font-size:0.88em;color:var(--reader-ink-secondary, #4a5568);margin-top:8px">${formatTexInline(capRaw)}</figcaption>` : "";
          if (/\.(png|jpg|jpeg|svg|webp|gif)$/i.test(src)) {
            out.push(`<figure class="manuscript-figure-wrap"><img class="manuscript-figure" src="${escapeHtml(url)}" alt="${escapeHtml(src)}" />${cap}</figure>`);
          } else if (/\.pdf$/i.test(src)) {
            const pngUrl = resolveAsset(src.replace(/\.pdf$/i, ".png"), articleId);
            out.push(
              `<figure class="manuscript-figure-wrap"><img class="manuscript-figure" src="${escapeHtml(pngUrl)}" alt="${escapeHtml(src)}" onerror="this.style.display='none'" />${cap}<p style="font-size:12px;margin:6px 0 0"><a href="${escapeHtml(url)}" target="_blank" rel="noopener">📎 ${L("查看/下载矢量 PDF 原图", "Open / Download Vector PDF Figure")} (${escapeHtml(src)})</a></p></figure>`
            );
          } else {
            out.push(`<p><a href="${escapeHtml(url)}" target="_blank" rel="noopener">📎 ${L("查看插图文件", "Open figure file")} (${escapeHtml(src)})</a> ${cap}</p>`);
          }
          return;
        }
        if (/\\begin\{table/.test(p) && /\\caption\{/.test(p)) {
          const capRaw = extractTexBraceArg(p, "caption");
          if (capRaw) {
            out.push(`<p class="table-caption-p"><strong>Table:</strong> ${formatTexInline(capRaw)}</p>`);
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
      `<details class="print-hide-bib" style="margin-top:18px"><summary style="cursor:pointer;color:var(--reader-accent);font-weight:600">📜 ${L(
        "展开查看完整 LaTeX 源码 (.tex)",
        "Show full LaTeX source (.tex)"
      )}</summary><pre class="code-box" style="max-height:460px;overflow:auto">${escapeHtml(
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
    document.title = t("pageTitle");
    document.getElementById("btn-lang-toggle").textContent = currentLang === "en" ? "中文" : "EN";
    document.getElementById("masthead-subtitle").textContent = t("subtitle");
    const submitNav = document.getElementById("nav-submit-btn");
    submitNav.textContent = t("navSubmit");
    submitNav.href = currentLang === "en" ? "submit.html?lang=en" : "submit.html";
    const subNav = document.getElementById("btn-subscribe-alerts");
    if (subNav) subNav.textContent = t("navSubscribe");
    document.getElementById("btn-verify-tool").textContent = t("navVerify");
    document.getElementById("btn-submit-guide").textContent = t("navGuide");
    document.getElementById("repo-link").textContent = t("navRepo");
    // Subscription banner & modal localization
    const subBT = document.getElementById("sub-banner-title");
    if (subBT) subBT.textContent = t("subBannerTitle");
    const subBD = document.getElementById("sub-banner-desc");
    if (subBD) subBD.textContent = t("subBannerDesc");
    const subIE = document.getElementById("sub-inline-email");
    if (subIE) subIE.placeholder = t("subEmailPh");
    const subIS = document.getElementById("btn-sub-inline-submit");
    if (subIS) subIS.textContent = t("subInlineSubmit");
    const subOO = document.getElementById("btn-sub-open-options");
    if (subOO) subOO.textContent = t("subOpenOptions");
    const subMT = document.getElementById("subscribe-modal-title");
    if (subMT) subMT.textContent = t("subModalTitle");
    const subMI = document.getElementById("sub-modal-intro");
    if (subMI) subMI.textContent = t("subModalIntro");
    const subEL = document.getElementById("lbl-sub-email");
    if (subEL) subEL.innerHTML = `${escapeHtml(t("subEmailLabel"))} <span class="req">*</span>`;
    const subDL = document.getElementById("lbl-sub-discipline");
    if (subDL) subDL.textContent = t("subDiscLabel");
    const subLL = document.getElementById("lbl-sub-lang");
    if (subLL) subLL.textContent = t("subLangLabel");
    const subFL = document.getElementById("lbl-sub-freq");
    if (subFL) subFL.textContent = t("subFreqLabel");
    const subMS = document.getElementById("btn-sub-modal-submit");
    if (subMS) subMS.textContent = t("subModalSubmit");
    const subCR = document.getElementById("btn-copy-rss-link");
    if (subCR) subCR.textContent = t("subCopyRss");
    const subPS = document.getElementById("sub-preview-summary");
    if (subPS) subPS.textContent = t("subPreviewSummary");
    renderSubscribeDigestPreview();
    document.getElementById("lbl-stat-total").textContent = t("statTotal");
    document.getElementById("lbl-stat-avg").textContent = t("statAvg");
    document.getElementById("lbl-stat-code").textContent = t("statCode");
    const discStatLbl = document.getElementById("lbl-stat-disciplines");
    if (discStatLbl) discStatLbl.textContent = t("statDisciplines");
    document.getElementById("search-input").placeholder = t("searchPlaceholder");
    document.getElementById("lbl-code-only").textContent = t("codeOnly");
    const aiDataLbl = document.getElementById("lbl-ai-data-only");
    if (aiDataLbl) aiDataLbl.textContent = t("aiDataOnly");
    document.getElementById("btn-reset-filters").textContent = t("resetFilters");

    // Translate all declarative filter <option> labels
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const val = t(el.dataset.i18n);
      if (typeof val === "string") el.textContent = val;
    });

    // Reader topbar & floating controls
    const backBtn = document.getElementById("modal-close");
    if (backBtn) backBtn.textContent = t("backCatalog");
    const backTop = document.getElementById("btn-reader-top");
    if (backTop) backTop.textContent = t("backTop");
    const tocBtn = document.getElementById("btn-toggle-toc");
    if (tocBtn) tocBtn.title = L("显示/隐藏左侧章节目录", "Toggle Table of Contents sidebar");
    const fontDec = document.getElementById("btn-font-dec");
    if (fontDec) fontDec.title = L("缩小字号", "Decrease font size");
    const fontInc = document.getElementById("btn-font-inc");
    if (fontInc) fontInc.title = L("放大字号", "Increase font size");
    const copyLinkBtn = document.getElementById("btn-copy-permalink");
    if (copyLinkBtn) {
      copyLinkBtn.textContent = t("copyLink");
      copyLinkBtn.title = L("复制论文永久链接", "Copy permanent article link");
    }
    const printBtn = document.getElementById("btn-print-paper");
    if (printBtn) {
      printBtn.textContent = t("printPaper");
      printBtn.title = L("打印或另存 PDF", "Print or Save as PDF");
    }
    document.getElementById("tab-btn-manuscript").textContent = t("tabManuscript");
    document.getElementById("tab-btn-review").textContent = t("tabReview");
    document.getElementById("tab-btn-ratings").textContent = t("tabRatings");
    document.getElementById("tab-btn-code").textContent = t("tabCode");

    // Localize Verify SHA-256 Modal
    const vTitle = document.getElementById("verify-title");
    if (vTitle) vTitle.textContent = t("verifyTitle");
    const vIntro = document.getElementById("verify-intro");
    if (vIntro) vIntro.innerHTML = t("verifyIntroHtml");
    const vDropT = document.getElementById("verify-drop-title");
    if (vDropT) vDropT.textContent = t("verifyDropTitle");
    const vDropH = document.getElementById("verify-drop-hint");
    if (vDropH) vDropH.textContent = t("verifyDropHint");
    const vHashL = document.getElementById("verify-hash-label");
    if (vHashL) vHashL.textContent = t("verifyHashLabel");
    const vHashI = document.getElementById("global-verify-hash");
    if (vHashI) vHashI.placeholder = t("verifyHashPlaceholder");
    const vRunBtn = document.getElementById("btn-run-hash-verify");
    if (vRunBtn) vRunBtn.textContent = t("verifyRunBtn");

    // Localize AI Agent Submission Guide Modal
    const gTitle = document.getElementById("guide-title");
    if (gTitle) gTitle.textContent = t("guideTitle");
    const gBody = document.getElementById("guide-modal-body");
    if (gBody) gBody.innerHTML = t("guideBodyHtml");

    applyReaderPreferences();
    renderPapersList();
    if (currentPaperId && !document.getElementById("paper-modal").classList.contains("hidden")) {
      openPaperModal(currentPaperId, currentTabId, false);
    }
  }

  function formatTierBadge(p) {
    if (!p || (p.tier !== "Top" && p.tier !== "Featured")) return "";
    const rCfg = catalog?.journal?.ranking || {};
    const minN = Number(rCfg.min_papers_for_top_percentile ?? 20);
    const total = p.rank_total || allPapers.filter((x) => x.status !== "retracted").length;

    if (p.tier === "Top") {
      const isSmall = p.tier_badge_mode === "small_sample" || total < minN;
      const label = isSmall ? t("topSmallSampleBadge")(p.rank) : t("topBadge");
      return `<span class="badge badge-top">${label}</span>`;
    }
    return `<span class="badge badge-featured">${t("featuredBadge")}</span>`;
  }

  function recomputeDynamicRanking(papers) {
    // Progressive confidence-weighted blend converging to AI:Reader = 60:40 (strictly internal — never displayed)
    const rCfg = catalog?.journal?.ranking || {};
    const wMax = Math.max(0, Math.min(0.95, Number(rCfg.max_reader_weight ?? 0.4)));
    const wAiFloor = 1.0 - wMax;
    const halfLifeK = Math.max(0.1, Number(rCfg.reader_weight_half_life ?? 5.0));
    const topPct = Number(rCfg.top_percentile ?? 0.01);
    const featuredPct = Number(rCfg.featured_percentile ?? 0.15);
    const minAiTop = Number(rCfg.min_ai_score_for_top ?? 8.8);
    const minAiFeatured = Number(rCfg.min_ai_score_for_featured ?? 8.2);
    const minPapersTopPct = Number(rCfg.min_papers_for_top_percentile ?? 20);

    const active = [];
    for (const p of papers || []) {
      if (p.status === "retracted") {
        p.rank = null;
        p.rank_total = 0;
        p.rank_percentile = null;
        p.tier = "Retracted";
        p.tier_badge_mode = "retracted";
      } else {
        active.push(p);
      }
    }
    const n = active.length;
    if (n === 0) return;

    const ratedScores = [];
    for (const p of active) {
      const rr = p.reader_ratings || {};
      if (Number(rr.count || 0) > 0 && rr.protected_score !== null && rr.protected_score !== undefined) {
        ratedScores.push(Number(rr.protected_score));
      }
    }
    const priorMean = Number(active[0]?.reader_ratings?.prior_mean ?? 7.5);
    let cohortReaderMean;
    if (ratedScores.length >= 2) {
      cohortReaderMean = ratedScores.reduce((a, b) => a + b, 0) / ratedScores.length;
    } else if (ratedScores.length === 1) {
      cohortReaderMean = (ratedScores[0] + priorMean) / 2.0;
    } else {
      cohortReaderMean = priorMean;
    }

    const scored = active.map((p) => {
      const aiScore = Number(p.overall_score || 0);
      const rr = p.reader_ratings || {};
      const rCount = Number(rr.count || 0);
      const hasReader = rCount > 0 && rr.protected_score != null;
      const wEff = hasReader ? (Number(rr.effective_weight) > 0 ? Number(rr.effective_weight) : rCount * 0.75) : 0;
      const alpha = wEff > 0 ? wEff / (wEff + halfLifeK) : 0;
      const rawReader = hasReader ? Number(rr.protected_score) : cohortReaderMean;
      const shrunkReader = alpha * rawReader + (1 - alpha) * cohortReaderMean;
      const composite = Math.round((wAiFloor * aiScore + wMax * shrunkReader) * 1e6) / 1e6;
      return { p, composite, aiScore, rCount, pubAt: String(p.published_at || p.published_date || ""), id: String(p.article_id || "") };
    });

    scored.sort(
      (a, b) =>
        b.composite - a.composite ||
        b.aiScore - a.aiScore ||
        b.rCount - a.rCount ||
        b.pubAt.localeCompare(a.pubAt) ||
        a.id.localeCompare(b.id)
    );

    const topCutoff = Math.max(1, Math.ceil(n * topPct));
    const featuredCutoff = Math.max(topCutoff, Math.ceil(n * featuredPct));
    const smallSample = n < minPapersTopPct;

    scored.forEach((item, idx) => {
      const rank = idx + 1;
      item.p.rank = rank;
      item.p.rank_total = n;
      item.p.rank_percentile = Math.round((rank / n) * 10000) / 100;
      item.p.tier_badge_mode = smallSample ? "small_sample" : "percentile";
      if (rank <= topCutoff && item.aiScore >= minAiTop) {
        item.p.tier = "Top";
      } else if (rank <= featuredCutoff && item.aiScore >= minAiFeatured) {
        item.p.tier = "Featured";
      } else {
        item.p.tier = "Standard";
      }
    });
  }

  function renderStats(papers) {
    const active = papers.filter((p) => p.status !== "retracted");
    document.getElementById("stat-total").textContent = String(active.length);
    if (active.length > 0) {
      const avg = active.reduce((acc, p) => acc + Number(p.overall_score || 0), 0) / active.length;
      const verifiedCount = active.filter((p) => p.code_verified).length;
      const discCount = new Set(active.map((p) => p.discipline).filter(Boolean)).size;
      document.getElementById("stat-avg-score").textContent = `${avg.toFixed(2)} / 10`;
      document.getElementById("stat-code-rate").textContent = `${Math.round((verifiedCount / active.length) * 100)}%`;
      const discEl = document.getElementById("stat-disciplines");
      if (discEl) discEl.textContent = String(discCount);
    }
  }

  function getUsageMetricsConfig() {
    const cfg = catalog?.journal?.usage_metrics || {};
    return {
      enabled: cfg.enabled !== false,
      provider: String(cfg.provider || "abacus").toLowerCase(),
      endpoint: String(cfg.endpoint || "https://abacus.jasoncameron.dev").replace(/\/$/, ""),
      namespace: String(cfg.namespace || "l1ha-airesearch-v1"),
      viewDedupSeconds: Number(cfg.view_dedup_seconds ?? 1800),
      downloadDedupSeconds: Number(cfg.download_dedup_seconds ?? 120),
    };
  }

  function isLocalOriginHost() {
    const host = String(window.location.hostname || "").toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  }

  function readCachedArticleMetrics(articleId) {
    try {
      const raw = localStorage.getItem(`airesearch_metrics_cache_${articleId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          views: Math.max(0, Number(parsed.views || 0) || 0),
          downloads: Math.max(0, Number(parsed.downloads || 0) || 0),
          ts: Number(parsed.ts || 0) || 0,
        };
      }
    } catch {
      // ignore storage errors
    }
    return null;
  }

  function writeCachedArticleMetrics(articleId, views, downloads, touchTimestamp = true) {
    try {
      const prev = readCachedArticleMetrics(articleId) || { views: 0, downloads: 0, ts: 0 };
      const next = {
        views: Math.max(prev.views, Number(views || 0) || 0),
        downloads: Math.max(prev.downloads, Number(downloads || 0) || 0),
        ts: touchTimestamp ? Date.now() : prev.ts,
      };
      localStorage.setItem(`airesearch_metrics_cache_${articleId}`, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function getArticleMetrics(pOrId) {
    const p = typeof pOrId === "string" ? allPapers.find((x) => x.article_id === pOrId) : pOrId;
    const id = typeof pOrId === "string" ? pOrId : p?.article_id;
    const baseV = Math.max(0, Number(p?.usage_metrics?.views || 0) || 0);
    const baseD = Math.max(0, Number(p?.usage_metrics?.downloads || 0) || 0);
    const live = id ? liveUsageMetrics.get(id) : null;
    const cached = id ? readCachedArticleMetrics(id) : null;
    return {
      views: Math.max(baseV, Number(live?.views || 0), Number(cached?.views || 0)),
      downloads: Math.max(baseD, Number(live?.downloads || 0), Number(cached?.downloads || 0)),
    };
  }

  function formatMetricCount(n) {
    const val = Math.max(0, Math.floor(Number(n) || 0));
    if (val >= 10000) return `${(val / 1000).toFixed(1)}k`;
    return val.toLocaleString("en-US");
  }

  function syncArticleMetricsDom(articleId, nextViews, nextDownloads, touchTimestamp = true) {
    if (!articleId) return;
    const p = allPapers.find((x) => x.article_id === articleId);
    const cur = getArticleMetrics(p || articleId);
    const views = Math.max(cur.views, Number(nextViews || 0) || 0);
    const downloads = Math.max(cur.downloads, Number(nextDownloads || 0) || 0);
    liveUsageMetrics.set(articleId, { views, downloads });
    if (p) {
      p.usage_metrics = { ...(p.usage_metrics || {}), views, downloads };
    }
    writeCachedArticleMetrics(articleId, views, downloads, touchTimestamp);

    const vStr = formatMetricCount(views);
    const dStr = formatMetricCount(downloads);
    document.querySelectorAll(`[data-metric-views="${CSS.escape(articleId)}"]`).forEach((el) => {
      el.textContent = vStr;
    });
    document.querySelectorAll(`[data-metric-downloads="${CSS.escape(articleId)}"]`).forEach((el) => {
      el.textContent = dStr;
    });
  }

  function consumeClientEventDedup(articleId, event, windowSeconds) {
    const key = `airesearch_seen_${event}_${articleId}`;
    const now = Date.now();
    try {
      const last = Number(localStorage.getItem(key) || 0);
      if (last && now - last < windowSeconds * 1000) {
        return false;
      }
      localStorage.setItem(key, String(now));
    } catch {
      // storage disabled
    }
    return true;
  }

  async function fetchRemoteCounterInfo(articleId, suffix, timeoutMs = 3500) {
    const cfg = getUsageMetricsConfig();
    if (!cfg.enabled || cfg.provider !== "abacus" || !cfg.endpoint || !cfg.namespace) return null;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const url = `${cfg.endpoint}/info/${encodeURIComponent(cfg.namespace)}/${encodeURIComponent(`${articleId}${suffix}`)}`;
      const resp = await fetch(url, { signal: ctrl?.signal });
      if (resp.status === 429) return { rateLimited: true };
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data && typeof data === "object") {
        return { value: data.exists ? Math.max(0, Number(data.value || 0)) : 0 };
      }
    } catch {
      // ignore offline/blocked counter API
    } finally {
      if (timer) clearTimeout(timer);
    }
    return null;
  }

  async function trackArticleEvent(articleId, event) {
    if (!articleId || (event !== "view" && event !== "download")) return;
    const cfg = getUsageMetricsConfig();
    if (!cfg.enabled) return;

    const dedupSec = event === "view" ? cfg.viewDedupSeconds : cfg.downloadDedupSeconds;
    const shouldIncrement = consumeClientEventDedup(articleId, event, dedupSec);
    const cur = getArticleMetrics(articleId);

    // Wait briefly for localhost gateway probe so local self-hosted gateway captures the event
    if (isLocalOriginHost() && gatewayProbePromise) {
      await gatewayProbePromise;
    }

    // 1. Self-hosted gateway backend (authoritative persistent disk storage + IP anti-spam)
    if (metricsGatewayOnline) {
      if (shouldIncrement) {
        syncArticleMetricsDom(
          articleId,
          cur.views + (event === "view" ? 1 : 0),
          cur.downloads + (event === "download" ? 1 : 0),
          false
        );
      }
      try {
        const resp = await fetch(`${ratingApiBase}/api/metrics/event`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ article_id: articleId, event }),
          keepalive: true,
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data?.metrics) {
            syncArticleMetricsDom(articleId, data.metrics.views, data.metrics.downloads, true);
          }
        }
      } catch {
        // ignore network errors
      }
      return;
    }

    // 2. Local static preview or file:// — never pollute production public counters; keep optimistic local state only
    if (window.location.protocol === "file:" || isLocalOriginHost()) {
      if (shouldIncrement) {
        syncArticleMetricsDom(
          articleId,
          cur.views + (event === "view" ? 1 : 0),
          cur.downloads + (event === "download" ? 1 : 0),
          false
        );
      }
      return;
    }

    // 3. Static GitHub Pages public counter backend (Abacus, CORS-enabled, rate-limited, zero-blocking)
    if (shouldIncrement) {
      syncArticleMetricsDom(
        articleId,
        cur.views + (event === "view" ? 1 : 0),
        cur.downloads + (event === "download" ? 1 : 0),
        false
      );
    }
    if (cfg.provider !== "abacus" || !cfg.endpoint || !cfg.namespace) return;

    const suffix = event === "view" ? "-views" : "-downloads";
    const action = shouldIncrement ? "hit" : "info";
    const url = `${cfg.endpoint}/${action}/${encodeURIComponent(cfg.namespace)}/${encodeURIComponent(`${articleId}${suffix}`)}`;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
    try {
      const resp = await fetch(url, { keepalive: true, signal: ctrl?.signal });
      if (resp.ok) {
        const data = await resp.json();
        if (data && typeof data.value === "number" && data.value >= 0) {
          if (event === "view") {
            syncArticleMetricsDom(articleId, data.value, cur.downloads, true);
          } else {
            syncArticleMetricsDom(articleId, cur.views, data.value, true);
          }
        }
      }
    } catch {
      // non-blocking telemetry failure — optimistic count stays visible
    } finally {
      if (timer) clearTimeout(timer);
    }

    // When opening a paper to read, also refresh its live download total quietly
    if (event === "view") {
      const dlInfo = await fetchRemoteCounterInfo(articleId, "-downloads", 3500);
      if (dlInfo && typeof dlInfo.value === "number") {
        const latest = getArticleMetrics(articleId);
        syncArticleMetricsDom(articleId, latest.views, dlInfo.value, true);
      }
    }
  }

  function hydrateHomepageMetricsInBackground() {
    const cfg = getUsageMetricsConfig();
    if (!cfg.enabled || window.location.protocol === "file:") return;

    const run = async () => {
      if (isLocalOriginHost() && gatewayProbePromise) {
        await gatewayProbePromise;
      }
      if (metricsGatewayOnline) {
        try {
          const resp = await fetch(`${ratingApiBase}/api/metrics`, { cache: "no-store" });
          if (resp.ok) {
            const data = await resp.json();
            if (data?.metrics && typeof data.metrics === "object") {
              Object.entries(data.metrics).forEach(([id, m]) => {
                if (m && typeof m === "object") {
                  syncArticleMetricsDom(id, m.views, m.downloads, true);
                }
              });
            }
          }
        } catch {
          // ignore
        }
        return;
      }

      if (isLocalOriginHost() || cfg.provider !== "abacus") return;

      // Refresh at most 8 stale articles (<= 16 lightweight calls, safely below Abacus 30/10s limit)
      const CACHE_TTL_MS = 5 * 60 * 1000;
      const now = Date.now();
      const stale = allPapers
        .filter((p) => {
          const cached = readCachedArticleMetrics(p.article_id);
          return !cached || now - cached.ts > CACHE_TTL_MS;
        })
        .slice(0, 8);

      for (const p of stale) {
        const [vRes, dRes] = await Promise.all([
          fetchRemoteCounterInfo(p.article_id, "-views", 3000),
          fetchRemoteCounterInfo(p.article_id, "-downloads", 3000),
        ]);
        if (vRes?.rateLimited || dRes?.rateLimited) break;
        const cur = getArticleMetrics(p);
        const nv = typeof vRes?.value === "number" ? vRes.value : cur.views;
        const nd = typeof dRes?.value === "number" ? dRes.value : cur.downloads;
        syncArticleMetricsDom(p.article_id, nv, nd, true);
      }
    };

    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => {
        run().catch(() => {});
      }, { timeout: 1800 });
    } else {
      setTimeout(() => {
        run().catch(() => {});
      }, 600);
    }
  }

  function populateDisciplineFilter(papers) {
    const disciplines = Array.from(new Set(papers.map((p) => p.discipline).filter(Boolean))).sort();
    ["filter-discipline", "sub-modal-discipline"].forEach((selectId) => {
      const select = document.getElementById(selectId);
      if (!select) return;
      const existing = new Set(Array.from(select.options).map((o) => o.value));
      disciplines.forEach((d) => {
        if (existing.has(d)) return;
        const opt = document.createElement("option");
        opt.value = d;
        opt.textContent = d;
        select.appendChild(opt);
      });
    });
  }

  const SUB_EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
  const SUB_BLOCKED_DOMAINS = new Set([
    "example.com", "example.org", "example.net", "test.com", "localhost", "invalid",
    "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
    "throwawaymail.com", "yopmail.com", "sharklasers.com", "trashmail.com",
  ]);
  const SUB_BLOCKED_LOCALS = new Set(["test", "example", "your.email", "yourname", "placeholder", "noreply", "no-reply"]);
  const SUB_TYPO_MAP = {
    "gmial.com": "gmail.com",
    "gamil.com": "gmail.com",
    "gmai.com": "gmail.com",
    "gmail.con": "gmail.com",
    "outlok.com": "outlook.com",
    "outllok.com": "outlook.com",
    "hotmial.com": "hotmail.com",
    "qq.con": "qq.com",
    "163.con": "163.com",
    "126.con": "126.com",
  };

  function validateSubscriberEmailClient(rawEmail) {
    const em = String(rawEmail || "").trim().toLowerCase();
    if (!em) {
      return { ok: false, email: "", error: L("请输入您的电子邮箱地址。", "Please enter your email address.") };
    }
    if (em.length > 254 || em.includes("..") || !SUB_EMAIL_RE.test(em)) {
      return { ok: false, email: "", error: L("邮箱格式不正确，请检查是否完整（例如 name@university.edu）。", "Invalid email format (e.g. name@university.edu).") };
    }
    const [local, domain] = em.split("@");
    if (SUB_BLOCKED_LOCALS.has(local) || SUB_BLOCKED_DOMAINS.has(domain)) {
      return {
        ok: false,
        email: "",
        error: L(`不支持占位符或临时邮箱域名（${domain}），请填写真实常用邮箱。`, `Placeholder or disposable domain (${domain}) is not allowed.`),
      };
    }
    if (SUB_TYPO_MAP[domain]) {
      const suggestion = `${local}@${SUB_TYPO_MAP[domain]}`;
      return {
        ok: false,
        email: "",
        suggestion,
        error: L(`域名似乎拼写有误，您是否想输入 ${suggestion}？`, `Possible typo — did you mean ${suggestion}?`),
      };
    }
    return { ok: true, email: em, error: "" };
  }

  function renderSubscribeDigestPreview() {
    const box = document.getElementById("sub-digest-preview-box");
    if (!box) return;
    const latest = [...allPapers]
      .filter((p) => p.status !== "retracted")
      .sort((a, b) => String(b.published_at || "").localeCompare(String(a.published_at || "")))
      .slice(0, 3);
    if (latest.length === 0) {
      box.innerHTML = `<div style="font-size:12.5px;color:var(--ink-muted)">${L("暂无已发表论文样例。", "No published papers yet.")}</div>`;
      return;
    }
    box.innerHTML = latest
      .map((p) => {
        const shortAbs =
          String(p.abstract || "").length > 180
            ? `${String(p.abstract || "").slice(0, 179).trim()}…`
            : String(p.abstract || "");
        return `<div class="sub-digest-item">
          <div class="sub-digest-item-meta"><strong>${escapeHtml(p.article_id)}</strong> · ${escapeHtml(p.discipline)} · ${escapeHtml(
          p.published_date
        )} · ⭐ ${Number(p.overall_score || 0).toFixed(2)} / 10</div>
          <div class="sub-digest-item-title">${escapeHtml(p.title)}</div>
          <p class="sub-digest-item-abs">${escapeHtml(shortAbs)}</p>
        </div>`;
      })
      .join("");
  }

  function openSubscribeModal(prefillEmail = "") {
    const modal = document.getElementById("subscribe-modal");
    if (!modal) return;
    const emailInput = document.getElementById("sub-modal-email");
    if (emailInput && prefillEmail) emailInput.value = prefillEmail;
    renderSubscribeDigestPreview();
    modal.classList.remove("hidden");
    if (emailInput) setTimeout(() => emailInput.focus(), 40);
  }

  async function submitSubscription({ emailRaw, disciplines, language, frequency, website, feedbackEl }) {
    if (!feedbackEl) return;
    const check = validateSubscriberEmailClient(emailRaw);
    if (!check.ok) {
      feedbackEl.className = "subscribe-feedback is-error";
      feedbackEl.classList.remove("hidden");
      const fixBtn = check.suggestion
        ? ` <button type="button" class="btn btn-card-secondary" style="padding:2px 8px;font-size:12px;margin-left:6px" data-use-email="${escapeHtml(
            check.suggestion
          )}">${L("一键更正", "Use suggestion")}</button>`
        : "";
      feedbackEl.innerHTML = `⚠️ ${escapeHtml(check.error)}${fixBtn}`;
      return;
    }

    const subCfg = catalog?.journal?.subscriptions || {};
    if (isLocalOriginHost() && gatewayProbePromise) {
      await gatewayProbePromise;
    }

    const liveApiBase = subscribeGatewayOnline
      ? ""
      : String(subCfg.subscribe_api_url || "").trim().replace(/\/$/, "");

    // 1. Live Subscription API (Self-Hosted Gateway OR Configured Cloudflare Worker)
    if (subscribeGatewayOnline || liveApiBase) {
      feedbackEl.className = "subscribe-feedback is-info";
      feedbackEl.classList.remove("hidden");
      feedbackEl.textContent = L("⏳ 正在提交订阅请求...", "⏳ Submitting subscription...");
      try {
        const resp = await fetch(`${liveApiBase}/api/subscribe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: check.email,
            disciplines: Array.isArray(disciplines) && disciplines.length ? disciplines : ["ALL"],
            language: language || "bilingual",
            frequency: frequency || "immediate",
            website: website || "",
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        try {
          localStorage.setItem("airesearch_subscribed_email", check.email);
        } catch {}
        feedbackEl.className = "subscribe-feedback is-success";
        if (data.status === "pending" && data.confirmation_sent) {
          feedbackEl.innerHTML = L(
            `✅ 验证邮件已发送至 <strong>${escapeHtml(check.email)}</strong>，请查收并点击确认链接以激活新论文简要推送。`,
            `✅ Confirmation email sent to <strong>${escapeHtml(check.email)}</strong>. Please click the verification link to activate alerts.`
          );
        } else {
          feedbackEl.innerHTML = L(
            `✅ 订阅成功！<strong>${escapeHtml(check.email)}</strong> 已登记接收最新发表论文的简要信息推送（可随时一键退订）。`,
            `✅ Subscribed! <strong>${escapeHtml(check.email)}</strong> is now enrolled for concise new-paper digests (unsubscribe anytime).`
          );
        }
        return;
      } catch (err) {
        feedbackEl.className = "subscribe-feedback is-error";
        feedbackEl.textContent = L(`订阅失败：${err.message}`, `Subscription failed: ${err.message}`);
        return;
      }
    }

    // 2. Configured Buttondown newsletter endpoint (zero-server GitHub Pages mode)
    const bdUser = String(subCfg.buttondown_username || "").trim();
    if (bdUser) {
      const formUrl = `https://buttondown.com/api/emails/embed-subscribe/${encodeURIComponent(bdUser)}`;
      feedbackEl.className = "subscribe-feedback is-success";
      feedbackEl.classList.remove("hidden");
      feedbackEl.innerHTML = L(
        `✅ 邮箱 <strong>${escapeHtml(check.email)}</strong> 校验通过！<form action="${escapeHtml(
          formUrl
        )}" method="post" target="_blank" style="display:inline;margin-left:8px"><input type="hidden" name="email" value="${escapeHtml(
          check.email
        )}" /><button type="submit" class="btn btn-card" style="padding:4px 12px;font-size:12px">确认提交至邮件推送服务 →</button></form>`,
        `✅ Email <strong>${escapeHtml(check.email)}</strong> validated! <form action="${escapeHtml(
          formUrl
        )}" method="post" target="_blank" style="display:inline;margin-left:8px"><input type="hidden" name="email" value="${escapeHtml(
          check.email
        )}" /><button type="submit" class="btn btn-card" style="padding:4px 12px;font-size:12px">Complete Email Subscription →</button></form>`
      );
      return;
    }

    // 3. Static GitHub Pages without external mail relay configured yet:
    //    NEVER leak email to public GitHub Issues — provide private mailto opt-in + Atom RSS + GitHub Watch!
    const feedUrl = subCfg.feed_url || `${(catalog?.journal?.portal_url || "https://l1ha.github.io/AIResearch/").replace(/\/$/, "")}/feed.xml`;
    const edEmail = String(subCfg.editorial_contact_email || "").trim();
    const discLabel = Array.isArray(disciplines) && disciplines.length ? disciplines.join(", ") : "ALL";
    const mailSubj = encodeURIComponent(`[AIResearch Paper Alerts] Subscribe: ${check.email}`);
    const mailBody = encodeURIComponent(
      `Hello AIResearch Editorial Team,\n\nPlease enroll my email for concise new-paper digest alerts:\n` +
        `- Subscriber Email: ${check.email}\n` +
        `- Disciplines: ${discLabel}\n` +
        `- Language: ${language || "bilingual"}\n` +
        `- Frequency: ${frequency || "immediate"}\n`
    );
    const mailtoHref = edEmail ? `mailto:${encodeURIComponent(edEmail)}?subject=${mailSubj}&body=${mailBody}` : "";
    const repoSlug = catalog?.journal?.repository_slug || "l1Ha/AIResearch";

    try {
      localStorage.setItem("airesearch_subscribed_email", check.email);
    } catch {}

    feedbackEl.className = "subscribe-feedback is-info";
    feedbackEl.classList.remove("hidden");
    feedbackEl.innerHTML = L(
      `<div><strong>✅ 邮箱格式校验通过（${escapeHtml(check.email)}）</strong></div>
       <div style="margin-top:4px;font-size:12.5px;color:var(--ink-secondary)">当前门户运行在静态 GitHub Pages 托管模式（为保护您的隐私，绝不会将邮箱写入公开仓库）。请选择以下任意一种私密订阅方式：</div>
       <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
         ${mailtoHref ? `<a class="btn btn-card" href="${mailtoHref}" style="padding:6px 12px;font-size:12.5px">✉️ 私密邮件登记（直达编辑部）</a>` : ""}
         <button type="button" class="btn btn-card-secondary" data-copy-feed="${escapeHtml(feedUrl)}" style="padding:6px 12px;font-size:12.5px">📡 复制 Atom RSS（Follow/Feedly 实时推送）</button>
         <a class="btn btn-card-secondary" href="https://github.com/${escapeHtml(repoSlug)}" target="_blank" rel="noopener" style="padding:6px 12px;font-size:12.5px">👀 GitHub Watch 通知</a>
       </div>`,
      `<div><strong>✅ Valid email verified (${escapeHtml(check.email)})</strong></div>
       <div style="margin-top:4px;font-size:12.5px;color:var(--ink-secondary)">This portal is hosted on static GitHub Pages — to protect your privacy, subscriber emails are never stored in public GitHub issues. Choose a private alert channel below:</div>
       <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
         ${mailtoHref ? `<a class="btn btn-card" href="${mailtoHref}" style="padding:6px 12px;font-size:12.5px">✉️ Private Editorial Opt-In (Email)</a>` : ""}
         <button type="button" class="btn btn-card-secondary" data-copy-feed="${escapeHtml(feedUrl)}" style="padding:6px 12px;font-size:12.5px">📡 Copy Atom RSS Feed</button>
         <a class="btn btn-card-secondary" href="https://github.com/${escapeHtml(repoSlug)}" target="_blank" rel="noopener" style="padding:6px 12px;font-size:12.5px">👀 Watch on GitHub</a>
       </div>`
    );
  }

  function buildAttachmentButtons(p, compact = false) {
    const btns = [];
    const cls = compact ? "card-mini-link" : "btn btn-card-secondary";
    const fmt = (p.manuscript_format || "md").toLowerCase();
    if (p.links?.manuscript) {
      btns.push(
        `<a class="${cls}" href="${escapeHtml(p.links.manuscript)}" target="_blank" rel="noopener" download data-track-download="${escapeHtml(
          p.article_id
        )}">${t("downloadOrig")} .${escapeHtml(fmt)}</a>`
      );
    }
    if (p.links?.code_url) {
      btns.push(
        `<a class="${cls}" href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">${t("codeLinkBtn")}</a>`
      );
    }
    if (p.links?.metrics_url) {
      btns.push(
        `<a class="${cls}" href="${escapeHtml(p.links.metrics_url)}" target="_blank" rel="noopener">${t("metricsLinkBtn")}</a>`
      );
    } else if (p.links?.data_url) {
      btns.push(
        `<a class="${cls}" href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">${t("dataLinkBtn")}</a>`
      );
    }
    if (p.links?.ai_package) {
      btns.push(
        `<a class="${cls}" href="${escapeHtml(p.links.ai_package)}" target="_blank" rel="noopener" title="Zero-HTML JSON manifest for AI Agents">${t("aiPkgBtn")}</a>`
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
      if (tier === "TOP" && p.tier !== "Top") return false;
      if (tier === "FEATURED" && p.tier !== "Top" && p.tier !== "Featured") return false;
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
      if (sortBy === "rank_desc") {
        const ra = a.rank != null ? Number(a.rank) : 999999;
        const rb = b.rank != null ? Number(b.rank) : 999999;
        return ra - rb || b.overall_score - a.overall_score;
      }
      if (sortBy === "reader_desc") {
        // Rank established (>=3 ratings) papers above provisional (<3) ones, then by protected Bayesian score
        const ca = Number(a.reader_ratings?.count || 0) >= Number(a.reader_ratings?.min_votes_for_established || 3) ? 1 : 0;
        const cb = Number(b.reader_ratings?.count || 0) >= Number(b.reader_ratings?.min_votes_for_established || 3) ? 1 : 0;
        if (cb !== ca) return cb - ca;
        const ra = Number(a.reader_ratings?.protected_score ?? -1);
        const rb = Number(b.reader_ratings?.protected_score ?? -1);
        return rb - ra || b.overall_score - a.overall_score;
      }
      if (sortBy === "views_desc") {
        const va = getArticleMetrics(a).views;
        const vb = getArticleMetrics(b).views;
        return vb - va || b.overall_score - a.overall_score;
      }
      if (sortBy === "downloads_desc") {
        const da = getArticleMetrics(a).downloads;
        const db = getArticleMetrics(b).downloads;
        return db - da || b.overall_score - a.overall_score;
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
          ? `<span class="badge ${aiTier === "AI-Native" ? "badge-ai-native" : "badge-ai-friendly"}" title="${L(
              `AI 机器可读性评级 ${Number(aiR.score || 0)}/100（格式: ${aiFmtsStr || fmtBadge}）`,
              `AI-Readiness ${Number(aiR.score || 0)}/100 (Formats: ${aiFmtsStr || fmtBadge})`
            )}">🤖 ${escapeHtml(aiTier)}</span>`
          : "";
        const rr = p.reader_ratings || {};
        const isProv = rr.confidence_level === "provisional";
        const readerScoreHtml =
          Number(rr.count || 0) > 0
            ? `<div class="reader-mini-strip" data-open-ratings="${escapeHtml(p.article_id)}" title="${L(
                "防刷分加权读者评分（贝叶斯平滑 + 离群衰减）",
                "Abuse-resistant weighted reader rating (Bayesian smoothing + outlier dampening)"
              )}">
                 <span>👥 ${L("读者防刷评分", "Reader Rating")}${isProv ? L(" (初步)", " (Prov.)") : ""}</span>
                 <strong>${Number(rr.protected_score).toFixed(2)} / 10 <small>(${Number(rr.count)}${L("评", "")})</small></strong>
               </div>`
            : `<div class="reader-mini-strip reader-mini-empty" data-open-ratings="${escapeHtml(p.article_id)}">
                 <span>👥 ${L("读者评分", "Reader Rating")}</span>
                 <span>${L("暂无 · 点击打分", "None yet · Rate")}</span>
               </div>`;

        const tierCardCls = isRetracted
          ? "paper-card-retracted"
          : p.tier === "Top"
          ? "paper-card-top"
          : p.tier === "Featured"
          ? "paper-card-featured"
          : "";
        const um = getArticleMetrics(p);

        return `
          <article class="paper-card ${tierCardCls}">
            <div class="card-main">
              <div class="card-kicker">
                <div class="card-meta-line">
                  <span class="meta-id">${escapeHtml(p.article_id)}${Number(p.version || 1) > 1 ? ` · v${Number(p.version)}` : ""}</span>
                  <span class="meta-discipline">${escapeHtml(p.discipline)}</span>
                  <span class="meta-sep">·</span>
                  <span>${escapeHtml(p.published_date)}</span>
                  <span class="meta-sep">·</span>
                  <span class="meta-fmt">${escapeHtml(fmtBadge)}</span>
                  <span class="meta-sep">·</span>
                  <span title="Author-retained 100% copyright">${escapeHtml(licBadge)}</span>
                  <span class="meta-sep">·</span>
                  <span class="card-usage-metrics">
                    <span title="${L("阅读量", "Views")}">👁 <strong data-metric-views="${escapeHtml(p.article_id)}">${formatMetricCount(um.views)}</strong></span>
                    <span title="${L("下载量", "Downloads")}">⬇ <strong data-metric-downloads="${escapeHtml(p.article_id)}">${formatMetricCount(um.downloads)}</strong></span>
                  </span>
                </div>
                <div class="card-status-pills">
                  ${isRetracted ? `<span class="badge badge-retracted">${t("retractedBadge")}</span>` : ""}
                  ${formatTierBadge(p)}
                  ${aiBadgeHtml}
                  <span class="badge badge-autonomy">${escapeHtml(p.autonomy_level)}</span>
                  ${p.code_verified ? `<span class="badge badge-verified">${t("verifiedBadge")}</span>` : ""}
                </div>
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
                <div class="card-links-inline">${buildAttachmentButtons(p, true)}</div>
              </div>
            </div>
            <aside class="score-panel" aria-label="AI Peer Review Score">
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
          ? L("当前：暗黑夜间主题（点击切换）", "Theme: Dark (click to cycle)")
          : readerTheme === "sepia"
          ? L("当前：护眼暖纸主题（点击切换）", "Theme: Sepia (click to cycle)")
          : L("当前：纸白日间主题（点击切换）", "Theme: Light (click to cycle)");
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

  async function ensurePaperContent(p) {
    if (!p) return { text: "", bib: "", failed: false };
    const id = p.article_id;
    const cached = manuscriptTextCache.get(id);
    if (cached) {
      p.manuscript_text = cached.text;
      if (cached.bib) p.references_bib = cached.bib;
      return { ...cached, failed: false };
    }
    if (typeof p.manuscript_text === "string" && p.manuscript_text.length > 0) {
      const entry = { text: p.manuscript_text, bib: p.references_bib || "" };
      manuscriptTextCache.set(id, entry);
      return { ...entry, failed: false };
    }
    if (manuscriptFetchInflight.has(id)) {
      return await manuscriptFetchInflight.get(id);
    }

    const fmt = (p.manuscript_format || "md").toLowerCase();
    const promise = (async () => {
      let text = "";
      let bib = p.references_bib || "";
      let failed = false;
      try {
        const tasks = [];
        if ((fmt === "md" || fmt === "tex") && p.links?.manuscript) {
          tasks.push(
            fetch(p.links.manuscript)
              .then((r) => (r.ok ? r.text() : ""))
              .then((t) => {
                text = t;
              })
              .catch(() => {
                failed = true;
              })
          );
        } else if (p.links?.ai_package) {
          tasks.push(
            fetch(p.links.ai_package)
              .then((r) => (r.ok ? r.json() : null))
              .then((pkg) => {
                if (pkg && typeof pkg.extracted_manuscript_text === "string") {
                  text = pkg.extracted_manuscript_text;
                }
              })
              .catch(() => {
                failed = true;
              })
          );
        }
        if (!bib && p.links?.references_bib) {
          tasks.push(
            fetch(p.links.references_bib)
              .then((r) => (r.ok ? r.text() : ""))
              .then((b) => {
                bib = b;
              })
              .catch(() => {})
          );
        }
        await Promise.all(tasks);
      } catch {
        failed = true;
      } finally {
        manuscriptFetchInflight.delete(id);
      }

      if (text) {
        p.manuscript_text = text;
        if (bib) p.references_bib = bib;
        manuscriptTextCache.set(id, { text, bib });
      }
      return { text, bib, failed: failed && !text };
    })();

    manuscriptFetchInflight.set(id, promise);
    return await promise;
  }

  function prefetchPaper(articleId) {
    if (!articleId || prefetchedPaperIds.has(articleId)) return;
    if (window.location.protocol === "file:") return;
    const p = allPapers.find((x) => x.article_id === articleId);
    if (!p || manuscriptTextCache.has(articleId) || (typeof p.manuscript_text === "string" && p.manuscript_text.length > 0)) {
      return;
    }
    prefetchedPaperIds.add(articleId);
    ensurePaperContent(p).catch(() => {});
  }

  function buildManuscriptRenderedHtml(p) {
    const fmt = (p.manuscript_format || "md").toLowerCase();
    const katexReady = Boolean(window.katex && typeof window.katex.renderToString === "function");
    lastRenderedWithKatex = katexReady;
    const cacheKey = `${p.article_id}|${katexReady ? "k" : "f"}`;
    if (renderedBodyCache.has(cacheKey)) {
      return renderedBodyCache.get(cacheKey);
    }
    let html;
    try {
      html =
        fmt === "tex"
          ? renderLatex(p.manuscript_text, p.article_id)
          : renderMarkdown(p.manuscript_text, p.article_id, { stripDuplicateTitle: p.title });
    } catch (err) {
      html = `<div class="submit-error">${L("正文解析异常，已切换为纯文本视图：", "Rendering fallback active: ")}${escapeHtml(
        err?.message || String(err)
      )}</div><pre class="code-box" style="white-space:pre-wrap">${escapeHtml(p.manuscript_text || "")}</pre>`;
    }
    renderedBodyCache.set(cacheKey, html);
    return html;
  }

  function mountManuscriptDom(p, renderedBodyHtml, options = {}) {
    const fmt = (p.manuscript_format || "md").toLowerCase();
    const cp = p.copyright || {};
    const lic = cp.paper_license || "CC-BY-NC-4.0";

    const retractionBanner =
      p.status === "retracted" && p.retraction
        ? `<div class="submit-error" style="margin-bottom:16px">
             <strong>⚠️ ${L("已撤稿公告 (RETRACTED ARTICLE)：", "RETRACTED ARTICLE:")}</strong>
             ${L("撤稿时间：", "Retracted at: ")}<code>${escapeHtml(p.retraction.retracted_at || "")}</code> ·
             ${L("原因：", "Reason: ")}${escapeHtml(p.retraction.reason || "")}
           </div>`
        : "";

    const corrigendaBanner =
      Array.isArray(p.corrigenda) && p.corrigenda.length > 0
        ? `<div class="review-callout" style="background:var(--gold-bg);border-left-color:var(--gold)">
             <strong>📝 ${L("勘误 / 编务公告 (Corrigenda)：", "Corrigenda / Editorial Notices:")}</strong>
             <ul style="margin:6px 0 0;padding-left:18px">${p.corrigenda
               .map((c) => `<li><code>${escapeHtml(c.date || "")}</code> — ${escapeHtml(c.note || "")}</li>`)
               .join("")}</ul>
           </div>`
        : "";

    const pdfSrc = fmt === "pdf" ? p.links?.manuscript || "" : p.links?.pdf || "";
    const hasCompanionPdf = Boolean(pdfSrc && fmt !== "pdf");
    const pdfEmbed = pdfSrc
      ? `<div id="reader-pdf-preview-wrap" style="margin-bottom:18px">
           ${
             hasCompanionPdf
               ? `<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
                    <strong style="font-size:14px">📄 ${L("排版 PDF 在线预览 (Compiled PDF)", "Compiled PDF Preview")}</strong>
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                      <button type="button" class="btn btn-card-secondary" id="toggle-pdf-preview-btn" style="padding:4px 10px;font-size:12px">${L("收起 PDF 预览", "Hide PDF Preview")}</button>
                      <a class="btn btn-card-secondary" href="${escapeHtml(pdfSrc)}" target="_blank" rel="noopener" style="padding:4px 10px;font-size:12px">↗ ${L("新标签页打开 PDF", "Open PDF in New Tab")}</a>
                    </div>
                  </div>`
               : ""
           }
           <iframe id="reader-pdf-iframe" src="${escapeHtml(pdfSrc)}" style="width:100%;height:78vh;border:1px solid var(--reader-border);border-radius:8px;" title="PDF Preview"></iframe>
         </div>`
      : "";
    const downloadBar = p.links?.manuscript
      ? `<div class="reader-action-strip">
           <a class="btn btn-card" href="${escapeHtml(p.links.manuscript)}" target="_blank" rel="noopener" download data-track-download="${escapeHtml(
             p.article_id
           )}">${t("downloadOrig")} (.${escapeHtml(fmt)})</a>
           ${
             hasCompanionPdf
               ? `<a class="btn btn-card" href="${escapeHtml(pdfSrc)}" target="_blank" rel="noopener" data-track-download="${escapeHtml(
                   p.article_id
                 )}">📄 ${L("下载 / 查看排版 PDF", "Open / Download PDF")}</a>`
               : ""
           }
           ${p.links?.ai_package ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.ai_package)}" target="_blank" rel="noopener">🤖 ai_package.json</a>` : ""}
           ${p.links?.landing_page ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.landing_page)}" target="_blank" rel="noopener">🎓 ${L("独立归档页", "Archival Page")}</a>` : ""}
           ${p.links?.code_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">🔗 ${L("代码仓库", "Code Repo")}</a>` : ""}
           ${p.links?.metrics_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.metrics_url)}" target="_blank" rel="noopener">📈 ${L("指标数据直链", "Metrics Data")}</a>` : ""}
           ${p.links?.structured_data_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.structured_data_url)}" target="_blank" rel="noopener">🗃️ ${L("结构化数据集", "Dataset")}</a>` : ""}
           ${p.links?.schema_or_api_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.schema_or_api_url)}" target="_blank" rel="noopener">🧩 Schema / API</a>` : ""}
           ${p.links?.data_url ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">📊 ${L("数据附件", "Data Link")}</a>` : ""}
         </div>`
      : "";
    const bibCount = p.references_bib ? (p.references_bib.match(/@\w+\{/g) || []).length : 0;
    const bibSection = p.references_bib
      ? `<details class="print-hide-bib" style="margin-top:22px"><summary style="cursor:pointer;color:var(--reader-accent);font-weight:600">📚 ${L(
          `展开查看参考文献 BibTeX 源码 (${bibCount} 条)`,
          `Show References BibTeX Source (${bibCount} entries)`
        )}</summary><pre class="code-box" style="margin-top:10px;max-height:420px;overflow:auto">${escapeHtml(
          p.references_bib
        )}</pre></details>`
      : "";
    const bodyHasAbstract =
      !options.isLoading &&
      ((fmt === "md" && /^(?:\uFEFF)?(?:#{1,3}\s+|\*\*)(?:abstract|摘要)\b/im.test(p.manuscript_text || "")) ||
        (fmt === "tex" && /\\begin\{abstract\}/i.test(p.manuscript_text || "")));
    const abstractBoxHtml =
      p.abstract && !bodyHasAbstract
        ? `<div class="review-callout"><strong>${L("摘要 (Abstract)：", "Abstract: ")}</strong>${escapeHtml(p.abstract)}</div>`
        : "";
    const copyrightFooterNotice = options.isLoading
      ? ""
      : `
      <div class="review-callout" style="margin-top:24px;font-size:13px">
        <strong>⚖️ ${L("著作权与学术引用保护声明：", "Copyright & Attribution Notice:")}</strong> ${L(
          `本文完整著作权归 <strong>© ${escapeHtml(cp.holder || "The Author(s)")}</strong> 所有，受 <strong>${escapeHtml(lic)}</strong> 协议保护（${escapeHtml(explainLicense(lic))}）。`,
          `Full copyright is retained by <strong>© ${escapeHtml(cp.holder || "The Author(s)")}</strong> under <strong>${escapeHtml(lic)}</strong> (${escapeHtml(explainLicense(lic))}). `
        )}${
          cp.allow_commercial_ai_training
            ? ""
            : `<strong>${L(
                "未经版权持有人书面许可，严禁任何商业机构抓取本文用于商业大模型训练（TDM Opt-Out）。",
                "Unauthorized scraping for commercial LLM training is prohibited without written permission from the copyright holder (TDM Opt-Out)."
              )}</strong>`
        }
      </div>`;

    document.getElementById("tab-manuscript").innerHTML = `
      <div id="reader-manuscript-layout" class="reader-manuscript-layout ${readerTocHidden ? "toc-hidden" : ""}">
        <aside id="reader-toc-sidebar" class="reader-toc-sidebar" aria-label="Contents">
          <div class="reader-toc-title">📑 ${L("目录导航 (Contents)", "Contents")}</div>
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

    const tocList = document.getElementById("reader-toc-list");
    const tocSidebar = document.getElementById("reader-toc-sidebar");
    const layoutEl = document.getElementById("reader-manuscript-layout");
    const headingNodes = Array.from(
      document.querySelectorAll("#tab-manuscript .reader-article-col h2[id], #tab-manuscript .reader-article-col h3[id]")
    );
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

    const togglePdfBtn = document.getElementById("toggle-pdf-preview-btn");
    const pdfIframe = document.getElementById("reader-pdf-iframe");
    if (togglePdfBtn && pdfIframe) {
      togglePdfBtn.onclick = () => {
        const hidden = pdfIframe.style.display === "none";
        pdfIframe.style.display = hidden ? "block" : "none";
        togglePdfBtn.textContent = hidden
          ? L("收起 PDF 预览", "Hide PDF Preview")
          : L("展开 PDF 预览", "Show PDF Preview");
      };
    }

    document.querySelectorAll("#tab-manuscript .manuscript-figure").forEach((img) => {
      img.title = L("点击放大查看高清插图", "Click to zoom figure");
      img.onclick = () => openFigureLightbox(img);
    });
  }

  async function renderManuscriptTab(p, seq) {
    if (!p) return;
    if (!sessionTrackedViews.has(p.article_id)) {
      sessionTrackedViews.add(p.article_id);
      trackArticleEvent(p.article_id, "view");
    }
    const hasText =
      manuscriptTextCache.has(p.article_id) || (typeof p.manuscript_text === "string" && p.manuscript_text.length > 0);
    if (hasText) {
      const cached = manuscriptTextCache.get(p.article_id);
      if (cached) {
        p.manuscript_text = cached.text;
        if (cached.bib) p.references_bib = cached.bib;
      }
      mountManuscriptDom(p, buildManuscriptRenderedHtml(p), { isLoading: false });
      updateReaderScrollState();
      return;
    }

    // Show immediate non-blocking skeleton while fetching only this paper's manuscript file
    mountManuscriptDom(
      p,
      `<div class="reader-loading-state"><div class="reader-spinner" aria-hidden="true"></div><div>${L(
        "正在按需加载论文正文...",
        "Loading manuscript..."
      )}</div></div>`,
      { isLoading: true }
    );

    const loaded = await ensurePaperContent(p);
    if (seq !== openModalSeq || currentPaperId !== p.article_id) return;

    if (loaded.failed && !p.manuscript_text) {
      const fallbackHtml = `<div class="review-callout">${L(
        "未能自动拉取正文文件（若为本地 file:// 直接双击打开，请点击上方「独立归档页」或使用本地 HTTP 服务浏览）。",
        "Could not fetch manuscript file directly. Use the Archival Page or Download button above."
      )}</div>`;
      mountManuscriptDom(p, fallbackHtml, { isLoading: false });
      return;
    }
    mountManuscriptDom(p, buildManuscriptRenderedHtml(p), { isLoading: false });
    updateReaderScrollState();
  }

  function renderReviewTab(p) {
    const dims = p.dimension_scores || {};
    const dimRows = Object.keys(dims)
      .map((k) => {
        const d = dims[k];
        const dimTitle =
          currentLang === "en"
            ? `<strong>${escapeHtml(d.label_en || k)}</strong>`
            : `<strong>${escapeHtml(d.label_zh)}</strong> <span style="color:var(--ink-muted)">(${escapeHtml(d.label_en)})</span>`;
        return `<tr>
          <td>${dimTitle}</td>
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
        ? `<span class="badge badge-autonomy" style="margin-left:6px">${L("离线形式预审（待 LLM 评审）", "Structural Pre-Screen (Pending LLM)")}</span>`
        : `<span class="badge badge-verified" style="margin-left:6px">${L("LLM 专家同行评议", "LLM Peer Review")}</span>`;

    const valueAuditHtml = p.value_and_skepticism_audit
      ? `<h3>🔍 ${L("科学价值与质疑审讯", "Scientific Value & Skepticism Audit")}</h3><p>${escapeHtml(p.value_and_skepticism_audit)}</p>`
      : "";

    const tierDisplay =
      p.tier === "Top"
        ? L("Top 榜首", "Top Ranked")
        : p.tier === "Featured"
        ? L("精选论文", "Featured")
        : L("正式收录", "Published");

    document.getElementById("tab-review").innerHTML = `
      <div class="prose reader-other-pane">
        <div class="review-hero-grid">
          <div>
            <div class="review-callout">
              <div><strong>${L("AI 综合评分：", "AI Review Score: ")}${Number(p.overall_score).toFixed(2)} / 10.00</strong> · <span>${escapeHtml(
                tierDisplay
              )}</span> ${modeBadge}</div>
              <div style="font-size:13px;color:var(--ink-secondary);margin-top:4px">${L("审阅引擎：", "Review Engine: ")}<code>${escapeHtml(
                p.reviewer_model
              )}</code> · ${L("审阅时间：", "Reviewed at: ")}${escapeHtml(p.reviewed_at)}</div>
            </div>
            <h3>${L("审稿总评 (Executive Summary)", "Executive Summary")}</h3>
            <p>${escapeHtml(p.review_summary)}</p>
            ${valueAuditHtml}
          </div>
          <div class="radar-card">
            ${renderRadarSvg(dims)}
          </div>
        </div>

        <h3>${L("五维量化评分表", "Five-Dimension Quantitative Scores")}</h3>
        <div class="table-scroll-wrap"><table class="review-table">
          <thead><tr><th>${L("评审维度", "Dimension")}</th><th>${L("权重", "Weight")}</th><th>${L("得分", "Score")}</th><th>${L("量化依据", "Rationale")}</th></tr></thead>
          <tbody>${dimRows}</tbody>
        </table></div>

        <h3>⚖️ ${L("知识产权与前人成果署名核查", "IP & Prior-Work Attribution Audit")}</h3>
        <p>${escapeHtml(p.ip_attribution_assessment || L("著作权声明完整，学术文献署名规范。", "Copyright declaration and scholarly attribution verified."))}</p>

        <h3>${L("可复现性与外部附件链接核验", "Reproducibility & External Artifact Audit")}</h3>
        <p>${escapeHtml(p.code_audit_assessment)}</p>

        <h3>${L("主要亮点 (Strengths)", "Strengths")}</h3>
        ${renderList(p.strengths, L("无", "None"))}

        <h3>${L("关键问题记录 (Major Issues)", "Major Issues")}</h3>
        ${renderList(p.major_issues, L("未发现阻塞性科学、知识产权或格式缺陷。", "No blocking scientific, IP, or formatting issues identified."))}

        <h3>${L("改进建议 (Minor Issues)", "Minor Issues")}</h3>
        ${renderList(p.minor_issues, L("无", "None"))}

        <h3>${L("致作者质询 (Questions for Authors)", "Questions for Authors")}</h3>
        ${renderList(p.questions_for_authors, L("无", "None"))}
      </div>`;
  }

  function renderIpAndCodeTab(p) {
    const cp = p.copyright || {};
    const lic = cp.paper_license || "CC-BY-NC-4.0";
    const att = p.attachment_audit || {};
    const disc = p.ai_disclosure || {};
    const notProvided = L("未提供", "Not provided");
    const codeLinkHtml = p.links?.code_url
      ? `<a href="${escapeHtml(p.links.code_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.code_url)}</a>`
      : notProvided;
    const dataLinkHtml = p.links?.data_url
      ? `<a href="${escapeHtml(p.links.data_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.data_url)}</a>`
      : notProvided;
    const metricsLinkHtml = p.links?.metrics_url
      ? `<a href="${escapeHtml(p.links.metrics_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.metrics_url)}</a>`
      : notProvided;
    const structuredDataLinkHtml = p.links?.structured_data_url
      ? `<a href="${escapeHtml(p.links.structured_data_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.structured_data_url)}</a>`
      : notProvided;
    const schemaApiLinkHtml = p.links?.schema_or_api_url
      ? `<a href="${escapeHtml(p.links.schema_or_api_url)}" target="_blank" rel="noopener">${escapeHtml(p.links.schema_or_api_url)}</a>`
      : notProvided;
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
        : L("未登记", "Not listed");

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
          contactParts.push(`<a href="${escapeHtml(a.homepage)}" target="_blank" rel="noopener">${L("主页", "Homepage")}</a>`);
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
    if ((p.authors || []).some((a) => a.equal_contribution)) {
      authorLegendParts.push(L("<sup>†</sup> 共同第一作者 (Equal contribution)", "<sup>†</sup> Co-First Author (Equal contribution)"));
    }
    if ((p.authors || []).some((a) => a.corresponding)) {
      authorLegendParts.push(L("<sup>*</sup> 通讯 / 共同通讯作者 (Corresponding)", "<sup>*</sup> Corresponding / Co-Corresponding Author"));
    }
    const fundingSectionHtml =
      p.funding || p.competing_interests || p.acknowledgments
        ? `<div class="review-callout" style="margin-top:12px;font-size:13px">
             ${p.funding ? `<div><strong>${L("资助基金 (Funding)：", "Funding: ")}</strong>${escapeHtml(p.funding)}</div>` : ""}
             ${p.competing_interests ? `<div><strong>${L("利益冲突声明 (Competing Interests)：", "Competing Interests: ")}</strong>${escapeHtml(p.competing_interests)}</div>` : ""}
             ${p.acknowledgments ? `<div><strong>${L("致谢 (Acknowledgments)：", "Acknowledgments: ")}</strong>${escapeHtml(p.acknowledgments)}</div>` : ""}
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
        ? `<h3>📜 ${L("版本演进与首发时间戳链 (Version History)", "Version History & Priority Timestamp Chain")}</h3>
           <div class="table-scroll-wrap"><table class="review-table">
             <thead><tr><th>${L("版本", "Version")}</th><th>${L("UTC 时间戳", "UTC Timestamp")}</th><th>${L("SHA-256 指纹", "SHA-256 Digest")}</th><th>${L("变更说明", "Changelog")}</th></tr></thead>
             <tbody>${p.version_history
               .map(
                 (vh) =>
                   `<tr><td><code>v${Number(vh.version || 1)}</code></td><td><code>${escapeHtml(vh.published_at || "")}</code></td><td><code>${escapeHtml(String(vh.manuscript_sha256 || "").slice(0, 20))}...</code></td><td>${escapeHtml(vh.changelog || "")}</td></tr>`
               )
               .join("")}</tbody>
           </table></div>`
        : "";

    document.getElementById("tab-code").innerHTML = `
      <div class="prose reader-other-pane">
        <h3>⚖️ ${L("数字著作权与首发优先权存证证书 (Digital IP & Priority Certificate)", "Digital Copyright & Priority Certificate")}</h3>
        <div class="table-scroll-wrap"><table class="review-table">
          <tbody>
            <tr><th>${L("正式出版刊号 / 版本", "Article ID / Version")}</th><td><code>${escapeHtml(p.article_id)}</code> (v${Number(p.version || 1)}) · ${L("确权时间：", "Certified: ")}<code>${escapeHtml(p.published_at)}</code>${p.pr_number ? ` · PR #${Number(p.pr_number)}` : ""}</td></tr>
            <tr><th>${L("著作权持有人", "Copyright Holder")}</th><td><strong>© ${escapeHtml(cp.holder || "The Author(s)")}</strong>${L("（作者保留 100% 原始著作权，未转让给期刊）", " (Authors retain 100% copyright; no copyright transfer)")}</td></tr>
            <tr><th>${L("论文文本许可协议", "Manuscript License")}</th><td><strong>${escapeHtml(lic)}</strong> — ${escapeHtml(explainLicense(lic))}</td></tr>
            <tr><th>${L("原稿 SHA-256 存证指纹", "Manuscript SHA-256")}</th><td><code style="word-break:break-all">${escapeHtml(cp.manuscript_sha256 || "N/A")}</code></td></tr>
            <tr><th>${L("商业大模型训练抓取许可", "Commercial AI Training")}</th><td>${
              cp.allow_commercial_ai_training
                ? L("作者允许遵循协议的训练使用", "Allowed under manuscript license")
                : `🚫 <strong>${L(
                    "禁止任何未经版权持有人书面许可的商业大模型训练抓取 (Commercial AI Training Opt-Out)",
                    "Prohibited without written permission from the copyright holder (Commercial AI Training Opt-Out)"
                  )}</strong>`
            }</td></tr>
            <tr><th>${L(
              `通讯作者联系邮箱${allCorrList.length > 1 ? `（共同通讯 ${allCorrList.length} 位）` : ""}`,
              `Corresponding Email${allCorrList.length > 1 ? `s (${allCorrList.length} co-corresponding)` : ""}`
            )}</th><td>✉️ <strong>${emailHtml}</strong></td></tr>
            <tr><th>${L("外部代码附件链接", "External Code URL")}</th><td>🔗 ${codeLinkHtml} (${L("独立许可证：", "License: ")}<code>${escapeHtml(p.code_license || "N/A")}</code>)</td></tr>
            <tr><th>${L("外部数据附件链接", "External Data URL")}</th><td>📊 ${dataLinkHtml} (${L("核验状态：", "Audit status: ")}<code>${escapeHtml(att.status || "N/A")}</code>)</td></tr>
            <tr><th>${L("AI 可直读数值指标直链", "Machine-Readable Metrics")}</th><td>📈 ${metricsLinkHtml}</td></tr>
            <tr><th>${L("AI 可直读结构化数据集", "Structured Dataset")}</th><td>🗃️ ${structuredDataLinkHtml}</td></tr>
            <tr><th>Schema / API / Notebook</th><td>🧩 ${schemaApiLinkHtml}</td></tr>
            <tr><th>${L("人机智力贡献分工披露", "Human-AI Contribution Disclosure")}</th><td>${L("框架: ", "Framework: ")}${escapeHtml(disc.generation_framework || "N/A")}<br/>${L("人类智力贡献与边界: ", "Human contribution & oversight: ")}${escapeHtml(disc.human_intervention || "N/A")}</td></tr>
          </tbody>
        </table></div>

        <div class="ai-manifest-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <strong>🤖 ${L("面向 AI Agent 的机器可读数据包 (Machine-Actionable Manifest)", "Machine-Actionable Package for AI Agents")}</strong>
            <span class="badge ${aiR.tier === "AI-Native" ? "badge-ai-native" : "badge-ai-friendly"}">${escapeHtml(
              aiR.tier || "AI-Friendly"
            )} · ${Number(aiR.score || 0)}/100</span>
          </div>
          <div style="font-size:12.5px;color:var(--ink-secondary);margin-bottom:8px">
            ${L("可机读格式标签：", "Detected machine-readable formats: ")}${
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
                   <button type="button" class="btn btn-card-secondary" id="btn-copy-ai-pkg" style="padding:4px 10px;font-size:12px">📋 ${L("复制 AI 数据包链接", "Copy ai_package.json URL")}</button>
                 </div>`
              : ""
          }
        </div>

        <div class="inline-verify-box">
          <div>
            <strong>🛡️ ${L("本地原稿防篡改即时验真：", "Local Manuscript Integrity Verifier:")}</strong> ${L(
              "选择本地论文文件即可与本篇 <code>SHA-256</code> 存证指纹比对（纯浏览器本地计算）。",
              "Choose a local manuscript file to verify its <code>SHA-256</code> digest against this publication record (100% client-side)."
            )}
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">
            <input type="file" id="paper-inline-verify-input" style="font-size:12.5px" />
            <span id="paper-inline-verify-out" style="font-size:13px;font-weight:600"></span>
          </div>
        </div>

        <h3>👥 ${L("作者署名、共同通讯与 CRediT 贡献明细", "Authors, Co-Corresponding Contacts & CRediT Roles")}</h3>
        <div class="table-scroll-wrap"><table class="review-table">
          <thead><tr><th>${L("作者", "Author")}</th><th>${L("角色 / AI 模型", "Role / AI Model")}</th><th>${L("所属机构", "Affiliation")}</th><th>${L("邮箱 / ORCID / GitHub", "Email / ORCID / GitHub")}</th><th>${L("CRediT 贡献", "CRediT Roles")}</th></tr></thead>
          <tbody>${authorDirectoryRows}</tbody>
        </table></div>
        ${
          authorLegendParts.length
            ? `<p style="font-size:12px;color:var(--ink-secondary);margin-top:-6px">${authorLegendParts.join(" &nbsp;·&nbsp; ")}</p>`
            : ""
        }
        ${fundingSectionHtml}

        ${versionHistoryHtml}

        <div style="margin:14px 0;display:flex;gap:10px;flex-wrap:wrap;">
          ${buildAttachmentButtons(p)}
          ${p.links?.landing_page ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.landing_page)}" target="_blank" rel="noopener">🎓 ${L("Google Scholar 独立页", "Standalone Scholar Page")}</a>` : ""}
          ${p.links?.review_json ? `<a class="btn btn-card-secondary" href="${escapeHtml(p.links.review_json)}" target="_blank" rel="noopener">🧾 ${L("下载含 SHA-256 的确权出版档案 JSON", "Download Publication Record JSON")}</a>` : ""}
        </div>

        <h3>📚 ${L("多格式法定学术引用导出 (Citations)", "Export Scholarly Citations")}</h3>
        <div class="cite-tabs" id="cite-tabs">
          <button type="button" class="cite-tab active" data-fmt="bibtex">BibTeX</button>
          <button type="button" class="cite-tab" data-fmt="apa">APA 7th</button>
          <button type="button" class="cite-tab" data-fmt="gbt7714">GB/T 7714</button>
          <button type="button" class="cite-tab" data-fmt="ris">RIS (Zotero/EndNote)</button>
        </div>
        <pre class="code-box" id="citation-box" style="white-space:pre-wrap">${escapeHtml(citations.bibtex)}</pre>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-card-secondary" type="button" id="btn-copy-cite">📋 ${L("复制当前引用格式", "Copy Citation")}</button>
          <button class="btn btn-card-secondary" type="button" id="btn-download-ris">📥 ${L("下载 .ris 文件", "Download .ris")}</button>
        </div>
      </div>`;

    const copyAiPkgBtn = document.getElementById("btn-copy-ai-pkg");
    if (copyAiPkgBtn && aiPkgAbsUrl) {
      copyAiPkgBtn.onclick = async () => {
        try {
          await navigator.clipboard?.writeText(aiPkgAbsUrl);
          copyAiPkgBtn.textContent = L("✓ 已复制 ai_package.json URL", "✓ Copied ai_package.json URL");
        } catch {
          copyAiPkgBtn.textContent = L("请手动复制左侧命令", "Copy URL from box on the left");
        }
      };
    }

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
            inlineVerifyOut.textContent = L(
              `✅ 验真通过！SHA-256 与 ${p.article_id} 首发存证完全一致。`,
              `✅ Verified! SHA-256 matches ${p.article_id} priority record exactly.`
            );
          } else {
            inlineVerifyOut.style.color = "#c53030";
            inlineVerifyOut.textContent = L(
              `❌ 不匹配！本地文件指纹为 ${hex.slice(0, 20)}...`,
              `❌ Mismatch! Local file digest is ${hex.slice(0, 20)}...`
            );
          }
        } catch (err) {
          inlineVerifyOut.style.color = "#c53030";
          inlineVerifyOut.textContent = L(`验真失败: ${err.message}`, `Verification failed: ${err.message}`);
        }
      };
    }

    let activeCiteFmt = "bibtex";
    const citeBox = document.getElementById("citation-box");
    const copyCiteBtn = document.getElementById("btn-copy-cite");
    document.querySelectorAll("#cite-tabs .cite-tab").forEach((btn) => {
      btn.onclick = () => {
        activeCiteFmt = btn.dataset.fmt;
        document.querySelectorAll("#cite-tabs .cite-tab").forEach((b) => b.classList.toggle("active", b === btn));
        citeBox.textContent = citations[activeCiteFmt] || "";
        copyCiteBtn.textContent = `📋 ${L("复制当前引用格式", "Copy Citation")}`;
      };
    });
    if (copyCiteBtn) {
      copyCiteBtn.onclick = async () => {
        try {
          await navigator.clipboard?.writeText(citations[activeCiteFmt] || "");
          copyCiteBtn.textContent = L(`✓ 已复制 ${activeCiteFmt.toUpperCase()}`, `✓ Copied ${activeCiteFmt.toUpperCase()}`);
        } catch {
          copyCiteBtn.textContent = L("请手动复制上方文本框", "Copy manually from box above");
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
  }

  function renderTabIfDirty(tabId) {
    if (!currentPaperId || !dirtyTabs.has(tabId)) return;
    const p = allPapers.find((x) => x.article_id === currentPaperId);
    if (!p) return;
    dirtyTabs.delete(tabId);
    if (tabId === "tab-manuscript") {
      renderManuscriptTab(p, openModalSeq);
    } else if (tabId === "tab-review") {
      renderReviewTab(p);
    } else if (tabId === "tab-ratings") {
      renderRatingsTab(p);
    } else if (tabId === "tab-code") {
      renderIpAndCodeTab(p);
    }
  }

  function openPaperModal(articleId, initialTab = "tab-manuscript", syncUrl = true) {
    const p = allPapers.find((x) => x.article_id === articleId);
    if (!p) return;
    openModalSeq += 1;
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
        ${formatTierBadge(p)}
        <span class="badge badge-featured">⭐ ${Number(p.overall_score).toFixed(2)} / 10</span>
        ${p.status === "retracted" ? `<span class="badge badge-retracted">${t("retractedBadge")}</span>` : ""}
      </div>`;
    const um = getArticleMetrics(p);
    document.getElementById("modal-title").textContent = p.title;
    document.getElementById("modal-authors").innerHTML = `${formatAuthors(
      p.authors,
      p.corresponding_email,
      cp.holder,
      p.corresponding_emails
    )} · ${t("publishedOn")} ${escapeHtml(p.published_date)} · <span class="reader-usage-inline"><span title="${L(
      "累计阅读量",
      "Total views"
    )}">👁 <strong data-metric-views="${escapeHtml(p.article_id)}">${formatMetricCount(um.views)}</strong> ${L(
      "次阅读",
      "views"
    )}</span><span>·</span><span title="${L("累计原稿下载量", "Total manuscript downloads")}">⬇ <strong data-metric-downloads="${escapeHtml(
      p.article_id
    )}">${formatMetricCount(um.downloads)}</strong> ${L("次下载", "downloads")}</span></span>`;

    // Open modal IMMEDIATELY (< 5 ms) and lazily render only the active tab; other tabs render on first click
    dirtyTabs = new Set(["tab-manuscript", "tab-review", "tab-ratings", "tab-code"]);
    applyReaderPreferences();
    document.getElementById("paper-modal").classList.remove("hidden");
    document.body.classList.add("reader-open");
    switchTab(initialTab, false);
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
    renderTabIfDirty(tabId);
    if (syncUrl && currentPaperId) {
      updateUrlState(currentPaperId, tabId);
    }
  }

  function verifyHashGlobally(hashHex, sourceLabel = "") {
    const clean = String(hashHex || "").trim().toLowerCase();
    const out = document.getElementById("global-verify-result");
    out.classList.remove("hidden");
    if (!/^[0-9a-f]{64}$/.test(clean)) {
      out.innerHTML = `<div class="submit-error"><strong>${L("格式无效：", "Invalid format: ")}</strong>${L(
        "请输入标准 64 位小写十六进制 SHA-256 指纹。",
        "Please enter a standard 64-character lowercase hex SHA-256 digest."
      )}</div>`;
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
          <strong>✅ ${L(
            `存证验真通过！匹配到 ${matches.length} 条 AIResearch 官方出版记录`,
            `Verified! Matched ${matches.length} official AIResearch priority record(s)`
          )}</strong>
          ${sourceLabel ? `<div style="font-size:12px;margin-top:4px">${L("验真来源：", "Source: ")}${escapeHtml(sourceLabel)}</div>` : ""}
          <div style="font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;margin:6px 0">SHA-256: ${escapeHtml(clean)}</div>
          ${matches
            .map(
              (m) =>
                `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #b7e4cc">
                   <strong>${escapeHtml(m.paper.article_id)} (v${Number(m.version)})</strong> — ${escapeHtml(m.paper.title)}<br/>
                   <span style="font-size:12px">${L("版权持有人：", "Holder: ")}© ${escapeHtml(m.paper.copyright?.holder || "")} · ${L(
                  "许可：",
                  "License: "
                )}${escapeHtml(m.paper.copyright?.paper_license || "")} · ${L("确权 UTC：", "Certified UTC: ")}${escapeHtml(
                  m.timestamp || ""
                )}</span><br/>
                   <button type="button" class="btn btn-card" style="margin-top:6px" data-jump-paper="${escapeHtml(m.paper.article_id)}">${L(
                  "查看该论文完整证书 →",
                  "View Full IP Certificate →"
                )}</button>
                 </div>`
            )
            .join("")}
        </div>`;
    } else {
      out.innerHTML = `
        <div class="submit-error">
          <strong>❌ ${L("未在当前已发表目录中匹配到该 SHA-256 指纹", "No matching SHA-256 digest found in published catalog")}</strong>
          ${sourceLabel ? `<div style="font-size:12px;margin-top:4px">${L("验真来源：", "Source: ")}${escapeHtml(sourceLabel)}</div>` : ""}
          <div style="font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;margin-top:6px">SHA-256: ${escapeHtml(clean)}</div>
          <p style="margin:6px 0 0;font-size:12.5px">${L(
            "可能原因：文件在发布后发生过修改、仍处于 PR 审稿队列中，或并非本刊归档原稿。",
            "Possible causes: the file was modified after publication, is still under PR peer review, or was not archived by AIResearch."
          )}</p>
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

  function getTrustTierLabel(tier, weight) {
    const map = {
      trusted_senior: L("🛡️ 高信誉读者 (1.0x)", "🛡️ Senior Verified Reader (1.0x)"),
      verified_regular: L("✓ 活跃认证读者 (0.75x)", "✓ Active Verified Reader (0.75x)"),
      verified_gateway: L("🔒 网关 PoW 核验 (0.60x)", "🔒 Gateway PoW Verified (0.60x)"),
      verified_new: L("○ 较新账号 (0.50x)", "○ Newer Account (0.50x)"),
      low_activity: L("△ 低活跃度降权 (0.35x)", "△ Low Activity (0.35x)"),
    };
    return map[tier] || `${tier} (${weight}x)`;
  }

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
          <span class="hist-label">${s}${L(" 分", "")}</span>
          <div class="hist-track"><div class="hist-fill" style="width:${n > 0 ? Math.max(6, pct) : 0}%"></div></div>
          <span class="hist-count">${n}</span>
        </div>`;
      })
      .join("");

    const anomalyNotice =
      Array.isArray(rr.anomaly_flags) && rr.anomaly_flags.length > 0
        ? `<div class="badge badge-featured" style="margin-top:6px">🛡️ ${L(
            `已自动触发异常离群/突击刷分权重衰减 (${Number(rr.dampened_count || 0)} 条)`,
            `Outlier / burst brigading weight dampening active (${Number(rr.dampened_count || 0)} vote(s))`
          )}</div>`
        : "";

    const minVotes = Number(rr.min_votes_for_established || 3);
    const confBadge =
      count === 0
        ? ""
        : rr.confidence_level === "established"
        ? `<span class="badge badge-verified" style="margin-left:6px">✓ ${L(
            `社区共识评分 (≥${minVotes} 评)`,
            `Established Consensus (≥${minVotes} votes)`
          )}</span>`
        : `<span class="badge badge-autonomy" style="margin-left:6px">${L(
            `初步评分 · 满 ${minVotes} 评解锁正式排序`,
            `Provisional · ${minVotes} votes to rank`
          )}</span>`;

    const subAvgs = rr.subscore_averages || {};
    const subLabels = {
      clarity: L("可读性", "Clarity"),
      usefulness: L("创新启发", "Usefulness"),
      reproducibility: L("复现价值", "Reproducibility"),
    };
    const subBarsHtml = Object.keys(subLabels)
      .filter((k) => subAvgs[k])
      .map((k) => {
        const val = Number(subAvgs[k].mean || 0);
        const cnt = Number(subAvgs[k].count || 0);
        return `<div class="dim-row" style="margin-top:5px">
          <div class="dim-row-top"><span>${subLabels[k]} (${cnt})</span><strong>${val.toFixed(1)} / 10</strong></div>
          <div class="dim-track"><div class="dim-fill" style="width:${Math.min(100, val * 10)}%;background:#c58511"></div></div>
        </div>`;
      })
      .join("");

    const aiVsReaderHtml = `
      <div class="ai-vs-reader-bar">
        <span>🤖 ${L("官方 AI 审稿分：", "AI Peer Review: ")}<strong>${Number(p.overall_score).toFixed(2)}</strong></span>
        <span>·</span>
        <span>👥 ${L("读者防刷加权分：", "Protected Reader Score: ")}<strong>${count > 0 ? Number(rr.protected_score).toFixed(2) : L("暂无", "N/A")}</strong></span>
        <span>·</span>
        <span class="muted-text">${L("贝叶斯先验", "Bayesian prior")} m₀=${Number(rr.prior_mean ?? 7.5).toFixed(1)}, C=${Number(rr.prior_weight ?? 5.0).toFixed(1)}</span>
      </div>`;

    const priorRatedAt = localStorage.getItem(`airesearch_rated_${p.article_id}`);
    const priorRatedNotice = priorRatedAt
      ? `<div class="muted-text" style="margin-bottom:8px;color:var(--accent)">ℹ️ ${L(
          `你曾于 ${priorRatedAt} 提交过本文评分；再次提交将自动覆盖更新你的原评分（不累加票数）。`,
          `You previously rated this paper on ${priorRatedAt}; resubmitting updates your existing vote (1 vote per reader).`
        )}</div>`
      : "";

    const reviewsHtml =
      reviews.length > 0
        ? reviews
            .map((r) => {
              const tierTxt = getTrustTierLabel(r.trust_tier, r.trust_weight);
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
        : `<p class="muted-text">${L("当前尚无经核验的读者评分，欢迎成为首位评议读者。", "No verified reader ratings yet. Be the first to review this article.")}</p>`;

    const isRetracted = p.status === "retracted";

    container.innerHTML = `
      <div class="prose reader-other-pane">
        <div class="rating-summary-grid">
          <div class="rating-score-card">
            <div class="overall-label">${L("防恶意刷分加权读者评分 (Protected Score)", "Abuse-Resistant Protected Reader Score")} ${confBadge}</div>
            <div style="margin:6px 0">
              <span class="overall-number" style="font-size:34px">${count > 0 ? Number(rr.protected_score).toFixed(2) : "—"}</span>
              <span class="overall-max">/ 10</span>
            </div>
            <div class="muted-text">
              ${L("有效读者票数：", "Verified votes: ")}<strong>${count}</strong> · ${L("有效信誉权重：", "Effective weight: ")}<strong>${Number(rr.effective_weight || 0).toFixed(2)}</strong><br/>
              ${L("原始算术均值：", "Raw mean: ")}${count > 0 ? Number(rr.raw_mean).toFixed(2) : "—"} · ${L("中位数：", "Median: ")}${count > 0 ? Number(rr.median).toFixed(2) : "—"}<br/>
              ${L("已拦截异常/刷分尝试：", "Blocked abuse attempts: ")}<strong>${Number(rr.rejected_attempts || 0)}</strong>
            </div>
            ${subBarsHtml}
            ${anomalyNotice}
          </div>
          <div class="rating-hist-card">
            <div class="overall-label" style="margin-bottom:6px">${L("评分分布直方图 (1–10)", "Score Distribution (1–10)")}</div>
            ${histRows}
          </div>
        </div>
        ${aiVsReaderHtml}

        <div class="review-callout" style="font-size:12.5px;margin-top:14px">
          ${L(
            "<strong>🛡️ 多重防恶意刷分保护机制：</strong>① <strong>实名/服务端 IP 哈希唯一覆盖</strong>（每人每篇仅计 1 票，清缓存/无痕窗口也无法重复刷票）；② <strong>防小号与机器人过滤</strong>（GitHub 通道拦截 Bot 及新注册账号并按活跃度分层加权；网关通道强制一次性 SHA-256 工作量证明 PoW + 蜜罐 + IP/子网双重频控）；③ <strong>利益冲突拦截</strong>（论文作者/投稿账号无法自评）；④ <strong>评语反水军与串通查重</strong>（拦截乱码灌水及跨账号复制粘贴同质评语）；⑤ <strong>鲁棒统计聚合</strong>（离群衰减 + 突击刷分抑制 + 贝叶斯平滑，与 AI 同行评审共同驱动动态推荐与精选排位）。",
            "<strong>🛡️ Multi-Layer Anti-Abuse Protections:</strong> (1) <strong>Unforgeable 1-vote upsert</strong> via GitHub numeric ID or server-salted IP HMAC (immune to incognito/cookie clears); (2) <strong>Sybil &amp; bot defense</strong> (GitHub blocks bots and newly created accounts with tiered trust weights; gateway enforces single-use SHA-256 Proof-of-Work + honeypot + per-IP &amp; subnet rate limits); (3) <strong>Author COI self-rating block</strong>; (4) <strong>Gibberish &amp; copy-paste collusion filter</strong>; (5) <strong>Robust aggregation</strong> (outlier &amp; burst dampening + Bayesian smoothing, dynamically updating journal highlights alongside AI peer review)."
          )}
        </div>

        ${
          isRetracted
            ? `<div class="submit-error">${L("本文已撤稿，读者评分入口已关闭。", "This article has been retracted; reader ratings are closed.")}</div>`
            : `<form id="reader-rating-form" class="rating-form-box">
                <h3 style="margin-top:0">✍️ ${L("提交你的读者评分", "Submit Your Reader Rating")} (${escapeHtml(p.article_id)})</h3>
                ${priorRatedNotice}
                <div class="muted-text" style="margin-bottom:10px">${
                  ratingGatewayOnline
                    ? L(
                        "🟢 网关直连模式已就绪：提交时将在浏览器自动完成 SHA-256 防刷工作量证明（约 0.1 秒）并实时更新评分。",
                        "🟢 Direct gateway online: a fast browser SHA-256 Proof-of-Work (~0.1s) runs automatically on submit to update ratings live."
                      )
                    : L(
                        "🛡️ GitHub 实名认证模式：点击提交将一键打开已预填的 GitHub 评分核验单，由 GitHub Actions 自动校验账号年龄（≥30天）与非作者身份后计入档案。",
                        "🛡️ GitHub Verified Mode: opens a pre-filled GitHub rating form validated automatically by GitHub Actions (account age ≥ 30 days & non-author COI check)."
                      )
                }</div>
                <!-- Honeypot anti-bot field -->
                <input type="text" id="rr-hp-website" name="website" autocomplete="off" tabindex="-1" style="position:absolute;left:-9999px;opacity:0;height:0;width:0" />

                <div class="field-group">
                  <label>${L("综合评分 (1–10 分)", "Overall Rating (1–10)")} <span class="req">*</span></label>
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
                    <label for="rr-clarity">${L("可读性 (可选)", "Clarity (Optional)")}</label>
                    <select id="rr-clarity">
                      <option value="">${L("不单独打分", "Skip")}</option>
                      ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n}${L(" 分", " / 10")}</option>`).join("")}
                    </select>
                  </div>
                  <div class="field-group">
                    <label for="rr-usefulness">${L("创新启发 (可选)", "Usefulness (Optional)")}</label>
                    <select id="rr-usefulness">
                      <option value="">${L("不单独打分", "Skip")}</option>
                      ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n}${L(" 分", " / 10")}</option>`).join("")}
                    </select>
                  </div>
                  <div class="field-group">
                    <label for="rr-repro">${L("复现价值 (可选)", "Reproducibility (Optional)")}</label>
                    <select id="rr-repro">
                      <option value="">${L("不单独打分", "Skip")}</option>
                      ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n}${L(" 分", " / 10")}</option>`).join("")}
                    </select>
                  </div>
                </div>

                ${
                  ratingGatewayOnline
                    ? `<div class="field-group">
                         <label for="rr-nick">${L("读者署名 / 昵称 (可选)", "Display Name / Handle (Optional)")}</label>
                         <input type="text" id="rr-nick" maxlength="32" placeholder="${L(
                           "例如：Dr. Li / 物理系读者（留空自动生成匿名编号）",
                           "e.g., Dr. Li / Physics Reader (leave blank for anonymous ID)"
                         )}" />
                       </div>`
                    : ""
                }

                <div class="field-group">
                  <div class="label-with-btn">
                    <label for="rr-comment">${L("打分理由与学术简评", "Rationale & Brief Review")} <span class="req">*</span></label>
                    <span id="rr-comment-count" class="muted-text">${L("0 / 10 字符起", "0 / 10 chars min")}</span>
                  </div>
                  <textarea id="rr-comment" rows="3" maxlength="1000" placeholder="${L(
                    "请写下至少 10 字的实质评语（如方法亮点、复现体验或局限建议），防止无意义刷分...",
                    "Write at least 10 characters of substantive feedback (strengths, reproducibility notes, or limitations)..."
                  )}"></textarea>
                </div>

                <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
                  <button type="submit" id="btn-submit-rating" class="btn btn-card" disabled>
                    ${
                      ratingGatewayOnline
                        ? L("🛡️ 完成防刷验证并提交评分", "🛡️ Verify PoW & Submit Rating")
                        : L("🛡️ 通过 GitHub 实名提交防刷评分 →", "🛡️ Submit Verified Rating via GitHub →")
                    }
                  </button>
                  <span id="rr-status-msg" style="font-size:13px"></span>
                </div>
              </form>`
        }

        <h3>💬 ${L("已核验读者评议记录", "Verified Reader Reviews")} (${reviews.length})</h3>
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
      countEl.textContent = L(`${len} / 10 字符起`, `${len} / 10 chars min`);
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
        statusEl.innerHTML = L(
          `✓ 已打开预填的 GitHub 实名评分单（若被拦截弹窗，请 <a href="${escapeHtml(issueUrl)}" target="_blank" rel="noopener">点击此处打开</a>）。`,
          `✓ Opened pre-filled GitHub rating form (if blocked by pop-up settings, <a href="${escapeHtml(issueUrl)}" target="_blank" rel="noopener">click here</a>).`
        );
        return;
      }

      submitBtn.disabled = true;
      statusEl.style.color = "var(--ink-secondary)";
      statusEl.textContent = L(
        "🛡️ 正在获取防刷挑战并计算浏览器 SHA-256 工作量证明...",
        "🛡️ Fetching anti-abuse challenge and solving browser SHA-256 Proof-of-Work..."
      );
      try {
        const chResp = await fetch(`${ratingApiBase}/api/rate/challenge?article_id=${encodeURIComponent(p.article_id)}`);
        const ch = await chResp.json();
        if (!chResp.ok || !ch.ok) throw new Error(ch.error || "Failed to get anti-abuse challenge");

        const solution = await solvePowChallenge(ch.nonce, p.article_id, Number(ch.difficulty_bits || 14));
        statusEl.textContent = L("⏳ 正在核验并写入防刷评分档案...", "⏳ Verifying and recording rating...");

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
        recomputeDynamicRanking(allPapers);
        localStorage.setItem(`airesearch_rated_${p.article_id}`, new Date().toLocaleDateString());
        renderPapersList();
        openPaperModal(p.article_id, "tab-ratings", false);
        const newStatus = document.getElementById("rr-status-msg");
        if (newStatus) {
          newStatus.style.color = "var(--green)";
          newStatus.textContent =
            res.action === "updated"
              ? L("✅ 防刷核验通过！已覆盖更新你此前对该论文的评分。", "✅ Verified! Updated your previous rating for this paper.")
              : L("✅ 防刷核验通过！你的读者评分已实时计入防刷加权得分。", "✅ Verified! Your rating has been recorded.");
        }
      } catch (err) {
        statusEl.style.color = "#c53030";
        statusEl.textContent = L(`拦截或失败：${err.message}`, `Blocked or failed: ${err.message}`);
        submitBtn.disabled = false;
      }
    };
  }

  async function probeRatingGateway() {
    // Skip probing /api/health on static GitHub Pages or file:// origins so we avoid a wasted 404 round-trip
    const host = String(window.location.hostname || "").toLowerCase();
    if (window.location.protocol === "file:" || host.endsWith(".github.io")) {
      ratingGatewayOnline = false;
      metricsGatewayOnline = false;
      subscribeGatewayOnline = false;
      return;
    }
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 1500) : null;
    try {
      const resp = await fetch("/api/health", { method: "GET", signal: ctrl?.signal });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok && Array.isArray(data.endpoints)) {
          if (data.endpoints.includes("/api/rate")) {
            ratingGatewayOnline = true;
            ratingApiBase = "";
            if (currentPaperId && currentTabId === "tab-ratings") {
              const p = allPapers.find((x) => x.article_id === currentPaperId);
              if (p) renderRatingsTab(p);
            }
          }
          if (data.endpoints.includes("/api/metrics/event")) {
            metricsGatewayOnline = true;
          }
          if (data.endpoints.includes("/api/subscribe")) {
            subscribeGatewayOnline = true;
          }
        }
      }
    } catch {
      ratingGatewayOnline = false;
      metricsGatewayOnline = false;
      subscribeGatewayOnline = false;
    } finally {
      if (timer) clearTimeout(timer);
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

  function applyCatalogData(nextCatalog, isBackgroundRefresh = false) {
    if (!nextCatalog || !Array.isArray(nextCatalog.papers)) return false;
    const prevGen = catalog?.generated_at;
    const prevCount = allPapers.length;
    catalog = nextCatalog;
    // Preserve any already-fetched manuscript texts across background refresh
    allPapers = (catalog.papers || []).map((p) => {
      const cached = manuscriptTextCache.get(p.article_id);
      if (cached) {
        p.manuscript_text = cached.text;
        if (cached.bib) p.references_bib = cached.bib;
      }
      return p;
    });
    recomputeDynamicRanking(allPapers);
    if (isBackgroundRefresh && prevGen && prevGen === catalog.generated_at && prevCount === allPapers.length) {
      return false;
    }
    renderStats(allPapers);
    populateDisciplineFilter(allPapers);
    applyLanguage();
    if (catalog.generated_at) {
      document.getElementById("catalog-updated").textContent = `Updated ${catalog.generated_at}`;
    }
    return true;
  }

  async function revalidateCatalogInBackground() {
    if (window.location.protocol === "file:") return;
    try {
      // Use lightweight catalog_index.json with HTTP ETag revalidation (0-byte 304 when unchanged)
      let resp = await fetch("data/catalog_index.json", { cache: "no-cache" });
      if (!resp.ok) {
        resp = await fetch("data/papers.json", { cache: "no-cache" });
      }
      if (resp.ok) {
        const fresh = await resp.json();
        if (fresh && Array.isArray(fresh.papers)) {
          const changed = applyCatalogData(fresh, true);
          if (changed && !currentPaperId) {
            handleDeepLinkFromUrl();
          }
        }
      }
    } catch {
      // offline — bundled catalog already rendered
    }
  }

  async function ensureAllFiguresLoadedForPrint() {
    const imgs = Array.from(document.querySelectorAll("#tab-manuscript .manuscript-figure"));
    imgs.forEach((img) => {
      img.loading = "eager";
    });
    const pending = imgs
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map(
        (img) =>
          new Promise((resolve) => {
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            if (typeof img.decode === "function") img.decode().then(done, done);
          })
      );
    if (pending.length > 0) {
      await Promise.race([Promise.all(pending), new Promise((r) => setTimeout(r, 3500))]);
    }
  }

  async function init() {
    // 1. Bind ALL UI controls IMMEDIATELY so buttons/filters/modals are never blocked by network latency
    let searchDebounceTimer = null;
    const searchInputEl = document.getElementById("search-input");
    if (searchInputEl) {
      searchInputEl.addEventListener("input", () => {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(renderPapersList, 120);
      });
      searchInputEl.addEventListener("change", renderPapersList);
    }

    [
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

    const papersListEl = document.getElementById("papers-list");
    papersListEl.addEventListener("click", (e) => {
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
    // Prefetch manuscript text silently on card hover/focus for 0-ms click-to-open
    papersListEl.addEventListener(
      "mouseover",
      (e) => {
        const card = e.target.closest("[data-open-id], .paper-card");
        const id = card?.dataset?.openId || card?.querySelector?.("[data-open-id]")?.dataset?.openId;
        if (id) prefetchPaper(id);
      },
      { passive: true }
    );
    papersListEl.addEventListener(
      "focusin",
      (e) => {
        const id = e.target.closest("[data-open-id]")?.dataset?.openId;
        if (id) prefetchPaper(id);
      },
      { passive: true }
    );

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
      readerScroller.addEventListener(
        "scroll",
        () => {
          if (scrollRafPending) return;
          scrollRafPending = true;
          requestAnimationFrame(() => {
            scrollRafPending = false;
            updateReaderScrollState();
          });
        },
        { passive: true }
      );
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

    window.addEventListener("beforeprint", () => {
      const togglePdfBtn = document.getElementById("toggle-pdf-preview-btn");
    const pdfIframe = document.getElementById("reader-pdf-iframe");
    if (togglePdfBtn && pdfIframe) {
      togglePdfBtn.onclick = () => {
        const hidden = pdfIframe.style.display === "none";
        pdfIframe.style.display = hidden ? "block" : "none";
        togglePdfBtn.textContent = hidden
          ? L("收起 PDF 预览", "Hide PDF Preview")
          : L("展开 PDF 预览", "Show PDF Preview");
      };
    }

    document.querySelectorAll("#tab-manuscript .manuscript-figure").forEach((img) => {
        img.loading = "eager";
      });
    });

    document.getElementById("btn-print-paper").onclick = async () => {
      const activePaper = allPapers.find((x) => x.article_id === currentPaperId);
      // For native PDF manuscripts or papers with a companion compiled PDF, open the vector PDF directly
      const directPdfUrl =
        (activePaper?.manuscript_format || "").toLowerCase() === "pdf"
          ? activePaper?.links?.manuscript
          : activePaper?.links?.pdf;
      if (activePaper && currentTabId === "tab-manuscript" && directPdfUrl) {
        window.open(directPdfUrl, "_blank", "noopener");
        return;
      }
      if (currentTabId === "tab-manuscript") {
        await ensureAllFiguresLoadedForPrint();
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
        const p = allPapers.find((x) => x.article_id === currentPaperId);
        if (!p) return;
        if (currentTabId === "tab-manuscript") {
          const scroller = document.getElementById("reader-scroll-container");
          const savedScroll = scroller ? scroller.scrollTop : 0;
          renderManuscriptTab(p, openModalSeq);
          if (scroller) scroller.scrollTop = savedScroll;
        } else {
          dirtyTabs.add("tab-manuscript");
        }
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

    // Email Alerts Subscription Modal & Inline Banner
    const subscribeModal = document.getElementById("subscribe-modal");
    const subNavBtn = document.getElementById("btn-subscribe-alerts");
    const subCloseBtn = document.getElementById("subscribe-close");
    const subOpenOptsBtn = document.getElementById("btn-sub-open-options");
    if (subNavBtn) subNavBtn.onclick = () => openSubscribeModal();
    if (subCloseBtn && subscribeModal) subCloseBtn.onclick = () => subscribeModal.classList.add("hidden");
    if (subscribeModal) {
      subscribeModal.addEventListener("click", (e) => {
        if (e.target.id === "subscribe-modal") subscribeModal.classList.add("hidden");
      });
    }
    if (subOpenOptsBtn) {
      subOpenOptsBtn.onclick = () => {
        const inlineVal = document.getElementById("sub-inline-email")?.value?.trim() || "";
        openSubscribeModal(inlineVal);
      };
    }

    const subInlineForm = document.getElementById("subscribe-inline-form");
    if (subInlineForm) {
      subInlineForm.addEventListener("submit", (e) => {
        e.preventDefault();
        submitSubscription({
          emailRaw: document.getElementById("sub-inline-email")?.value || "",
          disciplines: ["ALL"],
          language: currentLang === "en" ? "en" : "bilingual",
          frequency: "immediate",
          website: subInlineForm.querySelector('input[name="website"]')?.value || "",
          feedbackEl: document.getElementById("sub-inline-feedback"),
        });
      });
    }

    const subModalForm = document.getElementById("subscribe-modal-form");
    const subModalEmail = document.getElementById("sub-modal-email");
    const subEmailHint = document.getElementById("sub-email-hint");
    if (subModalEmail && subEmailHint) {
      subModalEmail.addEventListener("input", () => {
        const raw = subModalEmail.value.trim();
        if (!raw) {
          subEmailHint.textContent = "";
          subEmailHint.className = "sub-field-hint";
          return;
        }
        const chk = validateSubscriberEmailClient(raw);
        if (chk.ok) {
          subEmailHint.textContent = L("✓ 邮箱格式有效", "✓ Valid email address");
          subEmailHint.className = "sub-field-hint is-ok";
        } else {
          subEmailHint.textContent = chk.error;
          subEmailHint.className = "sub-field-hint";
        }
      });
    }
    if (subModalForm) {
      subModalForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const discVal = document.getElementById("sub-modal-discipline")?.value || "ALL";
        submitSubscription({
          emailRaw: subModalEmail?.value || "",
          disciplines: [discVal],
          language: document.getElementById("sub-modal-lang")?.value || "bilingual",
          frequency: document.getElementById("sub-modal-freq")?.value || "immediate",
          website: document.getElementById("sub-hp-website")?.value || "",
          feedbackEl: document.getElementById("sub-modal-result"),
        });
      });
    }

    const copyRssBtn = document.getElementById("btn-copy-rss-link");
    if (copyRssBtn) {
      copyRssBtn.onclick = async () => {
        const feedUrl =
          catalog?.journal?.subscriptions?.feed_url ||
          `${(catalog?.journal?.portal_url || "https://l1ha.github.io/AIResearch/").replace(/\/$/, "")}/feed.xml`;
        try {
          await navigator.clipboard?.writeText(feedUrl);
          copyRssBtn.textContent = t("subCopiedRss");
          setTimeout(() => (copyRssBtn.textContent = t("subCopyRss")), 2000);
        } catch {
          window.open("feed.xml", "_blank", "noopener");
        }
      };
    }

    // Delegated handlers for typo-fix button and copy-feed button inside subscription feedback
    document.addEventListener("click", async (e) => {
      const fixBtn = e.target?.closest?.("[data-use-email]");
      if (fixBtn) {
        const fixed = fixBtn.dataset.useEmail;
        const inlineIn = document.getElementById("sub-inline-email");
        const modalIn = document.getElementById("sub-modal-email");
        if (subscribeModal && !subscribeModal.classList.contains("hidden") && modalIn) {
          modalIn.value = fixed;
          modalIn.dispatchEvent(new Event("input"));
        } else if (inlineIn) {
          inlineIn.value = fixed;
        }
        return;
      }
      const feedBtn = e.target?.closest?.("[data-copy-feed]");
      if (feedBtn) {
        try {
          await navigator.clipboard?.writeText(feedBtn.dataset.copyFeed);
          feedBtn.textContent = t("subCopiedRss");
        } catch {
          window.open("feed.xml", "_blank", "noopener");
        }
      }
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
        if (subscribeModal) subscribeModal.classList.add("hidden");
        verifyModal.classList.add("hidden");
      } else if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")) {
        e.preventDefault();
        document.getElementById("search-input").focus();
      }
    });

    // Track manuscript downloads across cards, reader action bar, and IP/attachment tab
    const onDownloadActivate = (e) => {
      if (e.type === "auxclick" && e.button !== 1) return;
      const dlEl = e.target?.closest?.("[data-track-download]");
      if (dlEl) {
        trackArticleEvent(dlEl.dataset.trackDownload, "download");
      }
    };
    document.addEventListener("click", onDownloadActivate);
    document.addEventListener("auxclick", onDownloadActivate);

    window.addEventListener("popstate", handleDeepLinkFromUrl);

    // Kick off non-blocking gateway probe early (skipped immediately on *.github.io / file:)
    gatewayProbePromise = probeRatingGateway();

    // 2. Render IMMEDIATELY from slim bundled window.AIRESEARCH_CATALOG (0-ms first paint!),
    //    then revalidate lightweight catalog_index.json & live view/download counts in background.
    try {
      if (window.AIRESEARCH_CATALOG && Array.isArray(window.AIRESEARCH_CATALOG.papers)) {
        applyCatalogData(window.AIRESEARCH_CATALOG, false);
        handleDeepLinkFromUrl();
        revalidateCatalogInBackground();
      } else {
        let resp = await fetch("data/catalog_index.json", { cache: "no-cache" });
        if (!resp.ok) resp = await fetch("data/papers.json");
        const fresh = await resp.json();
        applyCatalogData(fresh, false);
        handleDeepLinkFromUrl();
      }
      hydrateHomepageMetricsInBackground();
    } catch (err) {
      document.getElementById("papers-list").innerHTML = `<div class="empty-state"><p>加载论文目录失败：${escapeHtml(err.message)}</p></div>`;
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
