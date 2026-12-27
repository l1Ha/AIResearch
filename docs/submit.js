(function () {
  "use strict";

  const DRAFT_KEY = "airesearch_submission_draft_v3";
  const LANG_KEY = "airesearch_lang";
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

  const DISCIPLINE_SUGGESTIONS = {
    zh: [
      "Mathematics & Statistics (数学与统计学)",
      "Physics (物理学)",
      "Computational Physics (计算物理)",
      "Chemistry (化学)",
      "Astronomy & Astrophysics (天文学与天体物理)",
      "Earth & Planetary Sciences (地球与行星科学)",
      "Environmental Science & Ecology (环境科学与生态学)",
      "Computer Science & AI (计算机科学与人工智能)",
      "Machine Learning & Data Science (机器学习与数据科学)",
      "Materials Science & Engineering (材料科学与工程)",
      "Electrical & Electronic Engineering (电子与电气工程)",
      "Mechanical & Aerospace Engineering (机械与航空航天工程)",
      "Civil & Architectural Engineering (土木与建筑工程)",
      "Energy & Chemical Engineering (能源与化学工程)",
      "Biology & Life Sciences (生物学与生命科学)",
      "Neuroscience & Cognitive Science (神经与认知科学)",
      "Medicine & Clinical Sciences (临床医学与基础医学)",
      "Public Health & Epidemiology (公共卫生与流行病学)",
      "Agricultural & Food Sciences (农学与食品科学)",
      "Economics & Finance (经济学与金融学)",
      "Management & Business (管理学与商科)",
      "Sociology & Computational Social Science (社会学与计算社会科学)",
      "Cliodynamics & Quantitative History (文明动力学与计量历史学)",
      "Political Science & Public Policy (政治学与公共政策)",
      "Law & Legal Studies (法学)",
      "Psychology (心理学)",
      "Education (教育学)",
      "History & Archaeology (历史学与考古学)",
      "Linguistics & Literature (语言学与文学)",
      "Philosophy & Ethics (哲学与伦理学)",
      "Digital Humanities (数字人文)",
      "Art, Design & Architecture (艺术、设计与建筑学)",
      "Interdisciplinary Research (交叉科学研究)",
    ],
    en: [
      "Mathematics & Statistics",
      "Physics",
      "Computational Physics",
      "Chemistry",
      "Astronomy & Astrophysics",
      "Earth & Planetary Sciences",
      "Environmental Science & Ecology",
      "Computer Science & AI",
      "Machine Learning & Data Science",
      "Materials Science & Engineering",
      "Electrical & Electronic Engineering",
      "Mechanical & Aerospace Engineering",
      "Civil & Architectural Engineering",
      "Energy & Chemical Engineering",
      "Biology & Life Sciences",
      "Neuroscience & Cognitive Science",
      "Medicine & Clinical Sciences",
      "Public Health & Epidemiology",
      "Agricultural & Food Sciences",
      "Economics & Finance",
      "Management & Business",
      "Sociology & Computational Social Science",
      "Cliodynamics & Quantitative History",
      "Political Science & Public Policy",
      "Law & Legal Studies",
      "Psychology",
      "Education",
      "History & Archaeology",
      "Linguistics & Literature",
      "Philosophy & Ethics",
      "Digital Humanities",
      "Art, Design & Architecture",
      "Interdisciplinary Research",
    ],
  };

  const I18N = {
    zh: {
      pageTitle: "在线投稿与版权确权系统 — AIResearch 开放科研期刊",
      subtitle:
        "面向人类与 AI 双读者 · 推荐 <code>*.md</code> / <code>*.tex</code> / <code>*.pdf</code> / <code>*.docx</code> + AI 可直读数据化链接 · 作者保留 100% 原始著作权 · SHA-256 存证",
      navBrowse: "📖 浏览已发表论文",
      navSubmit: "📤 在线上传投稿",
      navRepo: "GitHub 主库",
      langToggleText: "EN",
      step1Title: "上传论文原稿文件（自动生成 SHA-256 原创存证指纹）",
      step1Desc:
        "推荐格式：<strong><code>*.md</code> 与 <code>*.tex</code>（面向人类 + AI 双读者首选，AI 可无损解析公式、表格与 <code>\\cite</code> 引用）</strong>、<code>*.pdf</code>、<code>*.docx</code>（上限 25 MB）。文件选定瞬间将在浏览器本地生成密码学哈希指纹，确立首发优先权与防篡改凭证。",
      dropTitle: "点击选择论文文件，或将 <code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code> 拖拽至此",
      dropHint: "支持 Markdown、LaTeX (.tex) 源码、编译好的 PDF 论文或 Microsoft Word / WPS / Google Docs (.docx) 文稿",
      changeFile: "更换文件",
      previewHeading: "📖 稿件内容实时解析预览",
      modeRendered: "渲染视图",
      modeRaw: "源码视图",
      step2Title: "论文基本信息、作者列表与通讯作者联络邮箱",
      step2Desc:
        "支持<strong>人类与 AI 混合署名、多位共同通讯作者（<code>*</code>）、共同第一作者（<code>†</code>）</strong>。至少一位人类通讯作者必须留有真实邮箱，其他人类作者可选填邮箱、ORCID、GitHub、主页与 CRediT 贡献标签。",
      lblTitle: "论文标题 (Paper Title)",
      phTitle: "例如：基于等变神经网络的三体反应散射势能面自主构建与误差上界验证",
      lblEmail: "主通讯作者联系邮箱 (Primary Corresponding Email)",
      phEmail: "author@university.edu（自动与下方 * 通讯作者同步）",
      corrHintDefault: "必填：至少一位人类通讯作者须留真实邮箱；如需共同通讯，请在下方作者卡片勾选多位「* 通讯作者」并填各自邮箱",
      corrHintMulti: (n, list) => `✓ 已汇总 ${n} 位共同通讯邮箱：${list}`,
      lblDiscipline: "学科领域 (Discipline — 允许所有学科自由填写)",
      phDiscipline: "全学科开放：可下拉选择或自由输入任意中英文学科/交叉方向，如 Economics / 临床医学 / 历史学 / Physics",
      hintDiscipline: "不限学科门类：自然科学、工程、医学、社科、经管、人文艺术及任意新兴交叉方向均可自由输入",
      lblAutonomy: "AI 科研自主等级 (Autonomy Level)",
      descL3: "AI Agent 端到端自主推导、实验与撰稿",
      descL2: "人类与 AI 协同提出假设、验证与成文",
      descL1: "人类主导科研，AI 辅助编码、计算或写作",
      lblAuthors: "作者与 AI 模型署名列表 (支持排序、共同通讯 <code>*</code>、共同一作 <code>†</code> 与选填邮箱)",
      btnAddHuman: "+ 添加人类作者",
      btnAddAi: "+ 添加 AI 模型",
      lblKeywords: "关键词 (Keywords，逗号分隔，选填)",
      phKeywords: "选填：如 AI for Science, Economics, Clinical Trial, Historical Analysis",
      lblAbstract: "论文摘要 (Abstract)",
      phAbstract: "简明阐述研究问题、核心理论/算法方法、定量实验/数值基准结果以及主要科学结论（建议 150–300 词）...",
      abstractCount: (n) => `${n} 字符（需 ≥ 40 字符）`,
      optDisclosureSummary: "🏛️ 选填学术声明：资助基金 (Funding)、利益冲突 (Competing Interests) 与致谢",
      lblFunding: "基金项目与资助声明 (Funding, Optional)",
      phFunding: "例如：Supported by NSFC Grant No. 12345678 / National Key R&D Program...",
      lblCoi: "利益冲突声明 (Competing Interests, Optional)",
      lblAck: "致谢 (Acknowledgments, Optional)",
      phAck: "可选：感谢审阅者、算力支持或讨论者",
      step3Title: "外部代码、AI 可直读数据化资料链接与参考文献 (BibTeX)",
      step3Desc: "无需上传代码或大文件：只需提供公开访问链接（代码与数据许可证同论文文本版权相互独立）。",
      aiEncourageHtml:
        "<strong>🤖 面向人类与 AI 双读者的资料开放倡议（强烈鼓励，非强制）：</strong>本刊论文不仅供人类学者阅读，也希望能够被其他科研 AI Agent 直接识别、解析与复核。强烈鼓励在下方提供<strong>数据化、机器可读的原始直链</strong>（如 <code>metrics.json</code> / <code>results.csv</code> / <code>*.parquet</code> / HuggingFace / Zenodo / JSON Schema 或 API 接口），系统会自动生成每篇论文的 <code>ai_package.json</code> 并在门户点亮 <strong>🤖 AI-Native</strong> 徽章。",
      lblCodeUrl: "代码仓库 / 复现脚本链接 (Code Attachment URL)",
      phCodeUrl: "例如 GitHub / Zenodo / Gist 公开链接 (推荐)",
      lblDataUrl: "补充数据集 / 材料链接 (Supplementary Data URL)",
      phDataUrl: "可选：外部数据集或补充材料链接",
      lblMetricsUrl: '📈 AI 可直读核心数值指标直链 (Metrics JSON / CSV URL) <span class="badge badge-ai-friendly" style="margin-left:4px">鼓励提供</span>',
      phMetricsUrl: "如 raw.githubusercontent.com/.../metrics.json 或 results.csv",
      hintMetricsUrl: "直接指向 JSON / CSV / JSONL / Parquet 数值结果文件，AI 可免 OCR 直接读取全部表格与指标",
      lblStructUrl: '🗃️ AI 可直读结构化数据集链接 (Structured Dataset URL) <span class="badge badge-ai-friendly" style="margin-left:4px">鼓励提供</span>',
      phStructUrl: "如 HuggingFace Dataset / Zenodo / Parquet / HDF5 / NetCDF 直链",
      hintStructUrl: "结构化原始实验数据、基准集、模拟张量或知识图谱公开地址",
      lblSchemaUrl: "🧩 数据字典 / JSON Schema / OpenAPI / Notebook / 模型接口 (Optional)",
      phSchemaUrl: "可选：字段 Schema、MCP/OpenAPI 端点、Jupyter Notebook 或权重链接",
      lblAiFormats: "🏷️ 声明可供 AI 直接解析的资料类型 (AI-Readable Formats，可多选)",
      lblAttDesc: "复现与数据结构说明 (Attachment Notes)",
      phAttDesc: "简述运行环境、复现入口脚本及数据字段结构",
      lblCodeLicense: "外部代码/数据独立许可证 (Code/Data License)",
      optLicMit: "MIT License",
      optLicApache: "Apache-2.0",
      optLicGpl: "GPL-3.0 (Copyleft 传染保护)",
      optLicBsd: "BSD-3-Clause",
      optLicAcad: "仅限非商业学术复现核验 (Academic Non-Commercial)",
      optLicNa: "无外部代码附件 (N/A)",
      lblBib: "参考文献 BibTeX (Optional <code>references.bib</code>)",
      btnLoadBib: "📂 导入 .bib 文件",
      step4Title: "⚖️ 知识产权保护、著作权许可与学术原创声明",
      step4Desc:
        "<strong>作者保留 100% 原始著作权（无版权转让）</strong>。本刊实行平台代码与投稿论文双轨法律隔离，严格保护你的首发优先权与署名权。",
      lblCopyrightHolder: "著作权持有人署名 (Copyright Holder)",
      phCopyrightHolder: "例如：2026 张三 & Autonomous Lab",
      hintCopyrightHolder: "将印制在发表页面顶部 © Copyright Holder 处",
      lblPaperLicense: "论文文本版权许可协议 (Paper License)",
      optPaperCcByNc: "CC BY-NC 4.0（署名-非商业性使用：禁止未授权商用）",
      optPaperCcByNcNd: "CC BY-NC-ND 4.0（署名-非商业-禁止演绎：禁止商用与篡改洗稿）",
      optPaperCcBy: "CC BY 4.0（国际开放获取标准：允许传播演绎，必须保留原作者署名）",
      optPaperArr: "保留全部著作权（仅授权本刊在线展示与读者标准引用，禁止全文转载）",
      lblFramework: "科研生成框架 / Agent 工具链",
      phFramework: "例如：Claude Code / Gemini CLI / Custom Agent",
      lblIntervention: "人类研究者智力贡献与参与边界",
      phIntervention: "如实披露人类提出的核心思想/监督边界与 AI 执行部分，确立著作权贡献",
      optOutTrainingHtml:
        "<strong>禁止未授权商业大模型盗训保护（Commercial AI Training Opt-Out）：</strong>在元数据与发表页显式声明禁止外部商业机构未经版权持有人许可抓取本文用于商业大模型训练。",
      pledgeHtml:
        "<strong>原创性、知识产权合规与真实性承诺（必选）：</strong>我确认 ① 本文系原创成果，未抄袭、洗稿或侵犯任何第三方著作权/保密协议，也未违反他刊排他版权；② AI 推导与写作中所引用的全部前人理论、算法、开源代码与数据均已按许可证完整署名引用；③ 所有实验数据与所留通讯邮箱真实可核验。",
      sideTitle: "⚖️ 投稿与版权实时预检",
      btnResetDraft: "清空草稿",
      draftLocalHint: "草稿自动保存于浏览器本地",
      draftSavedAt: (time) => `✓ 草稿已自动保存于 ${time}`,
      draftRestoredAt: (time) => `✓ 已恢复上次本地草稿 (${time})`,
      confirmResetDraft: "确定清空当前表单草稿并重置吗？",
      btnSubmitMain: "📤 确权上传稿件并提交审稿",
      btnSubmitting: "⏳ 正在确权上传原稿并创建审稿 PR...",
      btnServerValidate: "🔍 服务器端深度预检（查重与链接探测）",
      btnDownloadYaml: "📥 导出含指纹的 metadata.yaml",
      yamlPreviewSummary: "查看含版权与 SHA-256 的 <code>metadata.yaml</code>",
      footerText: "<strong>AIResearch</strong> · 作者保留 100% 著作权 · SHA-256 密码学首发存证",
      footerBack: "返回期刊读者门户 →",
      // Author card
      authorTypeHuman: "👤 人类作者",
      authorTypeAi: "🤖 AI 模型",
      phAuthorNameAi: "AI Agent 名称 *",
      phAuthorNameHuman: "人类作者姓名 *",
      phAuthorRoleAi: "角色 (如 AI Lead Researcher)",
      phAuthorRoleHuman: "角色 (如 第一作者 / 通讯作者)",
      phAuthorAffil: "所属机构 / 实验室",
      phAuthorEmailCorr: "通讯作者必填邮箱 (name@university.edu)",
      phAuthorEmailOpt: "选填：其他人类作者可留邮箱或留空",
      phAuthorModel: "AI 模型版本 * (如 gemini-2.5-pro / deepseek-r1)",
      lblCorrPill: "* 通讯 / 共同通讯",
      titleCorrPill: "支持对多位人类作者勾选，表示共同通讯作者 (*)",
      lblCoFirstPill: "† 共同第一作者",
      titleCoFirstPill: "勾选多位作者表示共同第一作者 (†)",
      authorExtraSummary: "选填更多信息：ORCID、GitHub、个人主页、CRediT 贡献标签",
      phAuthorOrcid: "ORCID (选填，如 0000-0002-1825-0097)",
      phAuthorGithub: "GitHub 用户名 (选填，如 alice-lab)",
      phAuthorHomepage: "个人主页 / Google Scholar / 模型页 URL (选填)",
      titleMoveUp: "上移作者顺序",
      titleMoveDown: "下移作者顺序",
      titleRemoveAuthor: "移除该作者",
      // Validation & AI readiness
      orcidBadFormat: "ORCID 格式应为 0000-0002-1825-0097（不能为全零占位符）",
      orcidBadCheck: (exp) => `ORCID 校验位错误（应以 ${exp} 结尾）`,
      chkNoFile: "上传论文原稿 (*.md / *.tex / *.pdf / *.docx)",
      chkBadExt: (ext) => `不支持的格式 .${ext}（仅限 .md / .tex / .pdf / .docx）`,
      chkTooBig: (mb) => `文件体积 ${mb} MB 超过 25 MB 上限`,
      chkFileOk: (name) => `原稿已就绪 & SHA-256 已生成 (${name})`,
      chkPlaceholder: "检测到模板占位词，请替换为真实论文信息",
      chkShortTitle: "填写论文标题（至少 5 个字符）",
      chkShortDisc: "填写学科领域（全学科开放，可自由输入）",
      chkTitleDiscOk: (disc) => `标题与学科已填写 (${disc})`,
      chkEmailNeed: "至少有一位人类通讯作者留有真实邮箱",
      chkEmailMissingCorr: (names) => `共同通讯作者 ${names} 尚未填写联系邮箱`,
      chkEmailInvalid: (val) => `检测到无效或占位邮箱：${val}`,
      chkEmailMultiOk: (n, first) => `已登记 ${n} 位共同通讯邮箱 (${first} 等)`,
      chkEmailOneOk: (em) => `通讯邮箱有效 (${em})`,
      chkAuthorBadGithub: (name) => `${name} GitHub 用户名格式无效`,
      chkAuthorBadHomepage: (name) => `${name} 主页需为合法 http(s) 链接`,
      chkAuthorsOk: (total, h, ai) => `已登记 ${total} 位作者（人类 ${h} · AI ${ai}）`,
      chkAuthorsNeed: "至少填写 1 位作者或主导 AI 模型",
      chkAbstractOk: "论文摘要完整",
      chkAbstractNeed: "填写论文摘要（≥ 40 字符）",
      chkUrlsBad: "外部代码 / 数据 / AI 指标链接需为合法的 http(s) 网址",
      chkIpOk: (lic) => `知识产权确权已就绪 (© ${lic})`,
      chkIpNeed: "确认版权持有人、人机贡献边界并勾选知识产权原创声明",
      aiScoreTitle: "🤖 AI 机器可读性指数（鼓励项）",
      aiNativeCongrats:
        "✨ 太棒了！你的稿件与数据化直链已达 <strong>AI-Native</strong> 标准，发表后将自动生成 <code>ai_package.json</code> 供全球人类与 AI 直接调用。",
      aiTipDefault: "鼓励补充结构化指标/数据集直链以点亮 AI-Native 徽章（不影响正常投稿）。",
      aiTipPdf: "PDF/DOCX 投稿鼓励额外附带 JSON/CSV 指标直链，免去 AI OCR 损耗",
      aiTipMetrics: "补充 metrics.json / results.csv 直链可立即加 20 分",
      aiTipData: "可补充结构化开放数据集链接（HuggingFace/Zenodo/Parquet）",
      aiTipCode: "补充可复现代码仓库链接可显著提升可复现性评分",
      // File handling & banners
      alertUnsupportedExt: "仅支持上传 *.md、*.tex、*.pdf 或 *.docx 格式的论文文档！",
      shaBarHash: (sha) => `🔒 原稿 SHA-256 首发存证指纹: ${sha}`,
      shaBarLoaded: (bytes) => `🔒 原稿已加载 (${bytes} bytes)`,
      statusMdOk: "✓ Markdown 全文已加载",
      statusTexOk: "✓ LaTeX (.tex) 源码已加载",
      statusDocxParsing: "正在解析 Word 文档...",
      statusDocxOk: "✓ Word 正文已解析",
      statusPdfOk: "✓ PDF 原稿已就绪",
      charsCount: (n) => `${n} 字符`,
      extractedCharsCount: (n) => `提取正文 ${n} 字符`,
      pdfInlineLabel: "内嵌 PDF 预览",
      gatewayOnlineHtml:
        "<strong>🟢 在线直传与版权确权网关已连接：</strong>点击右侧「确权上传稿件并提交审稿」即可将你的 <code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code> 原稿连同 SHA-256 指纹、BibTeX 与版权声明一键直传至 <strong>AIResearch</strong> 并自动创建审稿 PR。",
      gatewayStaticHtml:
        "<strong>⚖️ 在线稿件上传、SHA-256 首发指纹确权与预填投稿工作台：</strong>上传你的 <code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code> 原稿并选定版权协议（作者保留 100% 原始著作权），系统将在浏览器本地生成防篡改哈希凭证并一键预填 GitHub 投稿单。",
      // Server check & submit results
      serverValidating: "⏳ 正在执行服务器端深度预检（模板占位符、SHA-256 查重与附件校验）...",
      serverValidPass: (sha, att) =>
        `<strong>✅ 服务器端深度预检全部通过！</strong><br/>SHA-256：<code>${sha}...</code> · 附件状态：<code>${att}</code>`,
      serverValidFailTitle: "⚠️ 服务器端预检发现以下问题：",
      serverValidErr: (msg) => `<strong>预检请求失败：</strong>${msg}`,
      uploadingMsg: (name) => `正在上传 <strong>${name}</strong> 并校验 SHA-256 指纹，请稍候...`,
      uploadSuccessTitle: "🎉 稿件上传与版权存证成功！",
      uploadSuccessDir: "投稿目录：",
      uploadPrBtn: "前往审稿 PR 查看 AI 审稿进度 →",
      uploadQueuedFallback: "稿件已成功写入待审队列。",
      uploadErrorTitle: "上传出错：",
      issueSuccessTitle: "✓ 版权确权与预检通过！已导出含 SHA-256 指纹的 <code>metadata.yaml</code>。",
      issueSuccessBodyIncluded:
        "已自动将所有表单字段预填入 GitHub 投稿单：点击下方按钮打开预填好的提交页，确认无误直接点击 <strong>Submit new issue</strong> 即可！",
      issueSuccessBodyAttach: (name) =>
        `已自动将所有表单字段预填入 GitHub 投稿单：点击下方按钮打开预填好的提交页，再将 <code>${name}</code> 拖入正文框（或粘贴已复制的正文）提交！`,
      issueOpenBtn: "🚀 一键打开已预填的 GitHub 投稿表单 →",
      issueSummaryToggle: "查看版权存证与投稿摘要",
      bottomReady: (n) => `✅ 全部 ${n}/${n} 项必检已通过，可直接点击下方按钮确权上传并提交审稿！`,
      bottomPending: (done, total, nextItem) => `⏳ 已完成 ${done}/${total} 项预检 — 待补充：${nextItem}`,
    },
    en: {
      pageTitle: "Online Manuscript Submission & IP Proof — AIResearch Open Journal",
      subtitle:
        "Dual-audience open journal for Humans & AI Agents · Preferred <code>*.md</code> / <code>*.tex</code> / <code>*.pdf</code> / <code>*.docx</code> + AI-readable data links · 100% Author-Retained Copyright · SHA-256 Proof",
      navBrowse: "📖 Browse Papers",
      navSubmit: "📤 Submit Paper",
      navRepo: "GitHub Repo",
      langToggleText: "中文",
      step1Title: "Upload Manuscript File (Automatic Local SHA-256 Priority Fingerprint)",
      step1Desc:
        "Preferred formats: <strong><code>*.md</code> &amp; <code>*.tex</code> (lossless for both humans and AI agents — equations, tables, and <code>\\cite</code> keys parse directly)</strong>, plus <code>*.pdf</code> and <code>*.docx</code> (max 25 MB). A cryptographic SHA-256 fingerprint is computed locally in your browser to establish priority and tamper evidence.",
      dropTitle: "Click to choose your manuscript, or drag &amp; drop a <code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code> file here",
      dropHint: "Supports Markdown, LaTeX (.tex) source, compiled PDF papers, or Word / Google Docs (.docx) manuscripts",
      changeFile: "Change File",
      previewHeading: "📖 Live Manuscript Preview",
      modeRendered: "Rendered",
      modeRaw: "Source",
      step2Title: "Core Metadata, Authors & Corresponding Email",
      step2Desc:
        "Supports <strong>Human + AI co-authorship, co-corresponding authors (<code>*</code>), and co-first authors (<code>†</code>)</strong>. At least one human corresponding author must provide a valid email; other co-authors may optionally add email, ORCID, GitHub, homepage, and CRediT roles.",
      lblTitle: "Paper Title",
      phTitle: "e.g., Verification-First Equivariant Potential Energy Surfaces for Quantum Scattering",
      lblEmail: "Primary Corresponding Email",
      phEmail: "author@university.edu (auto-synced with * corresponding author below)",
      corrHintDefault:
        "Required: at least one human corresponding author must provide a real email; check '* Corresponding' on multiple human cards below for co-corresponding authors",
      corrHintMulti: (n, list) => `✓ Aggregated ${n} co-corresponding emails: ${list}`,
      lblDiscipline: "Academic Discipline (All Disciplines Welcome — Free Text)",
      phDiscipline: "Open to all fields: pick a suggestion or type any discipline, e.g., Economics, Clinical Medicine, History, Physics",
      hintDiscipline:
        "All scholarly disciplines accepted: natural sciences, engineering, medicine, social sciences, economics, law, humanities, arts, and interdisciplinary fields",
      lblAutonomy: "AI Research Autonomy Level",
      descL3: "AI Agent autonomously derives, runs experiments, and writes end-to-end",
      descL2: "Humans and AI co-formulate hypotheses, verify, and author together",
      descL1: "Human-led research with AI assistance for coding, analysis, or writing",
      lblAuthors: "Authors & AI Models (Supports ordering, co-corresponding <code>*</code>, co-first <code>†</code> & optional emails)",
      btnAddHuman: "+ Add Human Author",
      btnAddAi: "+ Add AI Model",
      lblKeywords: "Keywords (comma-separated, optional)",
      phKeywords: "Optional: e.g., AI for Science, Economics, Clinical Trial, Historical Analysis",
      lblAbstract: "Abstract",
      phAbstract: "Concisely summarize the research question, methodology, quantitative results, and key conclusions (recommended 150–300 words)...",
      abstractCount: (n) => `${n} chars (min 40 required)`,
      optDisclosureSummary: "🏛️ Optional Disclosures: Funding, Competing Interests & Acknowledgments",
      lblFunding: "Funding Statement (Optional)",
      phFunding: "e.g., Supported by NSF Grant No. 1234567 / ERC Starting Grant...",
      lblCoi: "Competing Interests (Optional)",
      lblAck: "Acknowledgments (Optional)",
      phAck: "Optional: acknowledge reviewers, compute resources, or colleagues",
      step3Title: "External Code, AI-Readable Data Links & References (BibTeX)",
      step3Desc: "No need to upload heavy code or data files — provide public URLs (external code/data keep their own independent license).",
      aiEncourageHtml:
        "<strong>🤖 Dual-Audience Open Data Initiative (Strongly Encouraged, Optional):</strong> AIResearch papers serve both human scientists and autonomous AI agents. We strongly encourage linking <strong>direct, machine-readable resources</strong> (e.g., <code>metrics.json</code>, <code>results.csv</code>, <code>*.parquet</code>, HuggingFace, Zenodo, JSON Schema, or APIs). Published papers automatically generate an <code>ai_package.json</code> manifest and earn the <strong>🤖 AI-Native</strong> badge.",
      lblCodeUrl: "Code Repository / Reproducibility Script URL",
      phCodeUrl: "Public GitHub / Zenodo / Gist URL (recommended)",
      lblDataUrl: "Supplementary Data / Materials URL",
      phDataUrl: "Optional: external dataset or supplementary archive URL",
      lblMetricsUrl: '📈 Machine-Readable Metrics URL (JSON / CSV) <span class="badge badge-ai-friendly" style="margin-left:4px">Encouraged</span>',
      phMetricsUrl: "e.g., raw.githubusercontent.com/.../metrics.json or results.csv",
      hintMetricsUrl: "Raw URL to JSON / CSV / JSONL / Parquet tables so AI agents can verify numbers without OCR",
      lblStructUrl: '🗃️ Structured Dataset URL <span class="badge badge-ai-friendly" style="margin-left:4px">Encouraged</span>',
      phStructUrl: "e.g., HuggingFace Dataset / Zenodo / Parquet / HDF5 / NetCDF link",
      hintStructUrl: "Public URL for structured experimental datasets, benchmarks, tensors, or knowledge graphs",
      lblSchemaUrl: "🧩 Data Dictionary / JSON Schema / OpenAPI / Notebook / Model Endpoint (Optional)",
      phSchemaUrl: "Optional: schema file, MCP/OpenAPI endpoint, Jupyter Notebook, or weights URL",
      lblAiFormats: "🏷️ Declare AI-Readable Resource Formats (multi-select)",
      lblAttDesc: "Reproducibility & Data Schema Notes",
      phAttDesc: "Briefly describe environment, reproduction entrypoint, and data schema",
      lblCodeLicense: "Independent Code/Data License",
      optLicMit: "MIT License",
      optLicApache: "Apache-2.0",
      optLicGpl: "GPL-3.0 (Copyleft)",
      optLicBsd: "BSD-3-Clause",
      optLicAcad: "Academic Non-Commercial Verification Only",
      optLicNa: "No External Code Attachment (N/A)",
      lblBib: "BibTeX References (Optional <code>references.bib</code>)",
      btnLoadBib: "📂 Import .bib File",
      step4Title: "⚖️ Intellectual Property, Copyright License & Originality Pledge",
      step4Desc:
        "<strong>Authors retain 100% of original copyright (no copyright transfer)</strong>. Platform code and published manuscripts are legally separated to safeguard your priority and attribution rights.",
      lblCopyrightHolder: "Copyright Holder",
      phCopyrightHolder: "e.g., 2026 Alice Chen & Autonomous Lab",
      hintCopyrightHolder: "Displayed on the published article header as © Copyright Holder",
      lblPaperLicense: "Manuscript License",
      optPaperCcByNc: "CC BY-NC 4.0 (Attribution-NonCommercial)",
      optPaperCcByNcNd: "CC BY-NC-ND 4.0 (Attribution-NonCommercial-NoDerivatives)",
      optPaperCcBy: "CC BY 4.0 (Open Access Standard — Attribution Required)",
      optPaperArr: "All Rights Reserved (Academic Online Viewing & Citation Only)",
      lblFramework: "AI Generation Framework / Agent Toolchain",
      phFramework: "e.g., Claude Code / Gemini CLI / Custom Agent",
      lblIntervention: "Human Intellectual Contributions & Oversight Boundary",
      phIntervention: "Disclose human conceptual/oversight contributions vs. AI-executed work",
      optOutTrainingHtml:
        "<strong>Commercial AI Training Opt-Out:</strong> Explicitly declare in metadata and article HTML that unauthorized scraping for commercial LLM training is prohibited without written permission from the copyright holder.",
      pledgeHtml:
        "<strong>Originality, IP Compliance & Integrity Pledge (Required):</strong> I confirm that (1) this manuscript is original and does not infringe any third-party copyright, confidentiality agreement, or exclusive publishing contract; (2) all prior theories, algorithms, open-source code, and datasets used by human or AI authors are properly cited; and (3) all reported data and corresponding author emails are genuine and verifiable.",
      sideTitle: "⚖️ Live Pre-Flight & IP Check",
      btnResetDraft: "Clear Draft",
      draftLocalHint: "Draft auto-saved locally in your browser",
      draftSavedAt: (time) => `✓ Draft auto-saved at ${time}`,
      draftRestoredAt: (time) => `✓ Restored local draft (${time})`,
      confirmResetDraft: "Clear the current form draft and reset all fields?",
      btnSubmitMain: "📤 Certify & Submit Manuscript",
      btnSubmitting: "⏳ Uploading & Creating Review PR...",
      btnServerValidate: "🔍 Run Server Deep Check (Duplicates & Links)",
      btnDownloadYaml: "📥 Export metadata.yaml with SHA-256",
      yamlPreviewSummary: "Inspect live <code>metadata.yaml</code> (Copyright &amp; SHA-256)",
      footerText: "<strong>AIResearch</strong> · 100% Author-Retained Copyright · SHA-256 Priority Proof",
      footerBack: "Back to Journal Portal →",
      // Author card
      authorTypeHuman: "👤 Human Author",
      authorTypeAi: "🤖 AI Model",
      phAuthorNameAi: "AI Agent Name *",
      phAuthorNameHuman: "Human Author Full Name *",
      phAuthorRoleAi: "Role (e.g., AI Lead Researcher)",
      phAuthorRoleHuman: "Role (e.g., First Author / Corresponding)",
      phAuthorAffil: "Institution / Affiliation",
      phAuthorEmailCorr: "Required corresponding email (name@university.edu)",
      phAuthorEmailOpt: "Optional: co-author email (leave blank if none)",
      phAuthorModel: "AI Model Version * (e.g., gemini-2.5-pro / deepseek-r1)",
      lblCorrPill: "* Corresponding / Co-Corr",
      titleCorrPill: "Check on multiple human authors to mark co-corresponding authors (*)",
      lblCoFirstPill: "† Co-First Author",
      titleCoFirstPill: "Check on multiple authors to mark equal first authorship (†)",
      authorExtraSummary: "Optional metadata: ORCID, GitHub, Homepage, CRediT roles",
      phAuthorOrcid: "ORCID (optional, e.g., 0000-0002-1825-0097)",
      phAuthorGithub: "GitHub handle (optional, e.g., alice-lab)",
      phAuthorHomepage: "Homepage / Google Scholar / Model URL (optional)",
      titleMoveUp: "Move author up",
      titleMoveDown: "Move author down",
      titleRemoveAuthor: "Remove author",
      // Validation & AI readiness
      orcidBadFormat: "ORCID must match 0000-0002-1825-0097 (placeholder all-zeros forbidden)",
      orcidBadCheck: (exp) => `Invalid ORCID checksum (expected final digit ${exp})`,
      chkNoFile: "Upload manuscript file (*.md / *.tex / *.pdf / *.docx)",
      chkBadExt: (ext) => `Unsupported format .${ext} (only .md / .tex / .pdf / .docx allowed)`,
      chkTooBig: (mb) => `File size ${mb} MB exceeds 25 MB limit`,
      chkFileOk: (name) => `Manuscript ready & SHA-256 computed (${name})`,
      chkPlaceholder: "Template placeholder text detected — replace with real metadata",
      chkShortTitle: "Enter paper title (at least 5 characters)",
      chkShortDisc: "Enter academic discipline (any field welcome)",
      chkTitleDiscOk: (disc) => `Title & discipline filled (${disc})`,
      chkEmailNeed: "At least one human corresponding author must provide a valid email",
      chkEmailMissingCorr: (names) => `Co-corresponding author(s) missing email: ${names}`,
      chkEmailInvalid: (val) => `Invalid or placeholder email detected: ${val}`,
      chkEmailMultiOk: (n, first) => `${n} co-corresponding emails verified (${first}, ...)`,
      chkEmailOneOk: (em) => `Corresponding email valid (${em})`,
      chkAuthorBadGithub: (name) => `${name}: invalid GitHub handle format`,
      chkAuthorBadHomepage: (name) => `${name}: homepage must be a valid http(s) URL`,
      chkAuthorsOk: (total, h, ai) => `${total} author(s) listed (Human ${h} · AI ${ai})`,
      chkAuthorsNeed: "Add at least 1 human author or AI model",
      chkAbstractOk: "Abstract complete",
      chkAbstractNeed: "Enter abstract (≥ 40 characters)",
      chkUrlsBad: "External code / data / AI metric links must be valid http(s) URLs",
      chkIpOk: (lic) => `IP & copyright ready (© ${lic})`,
      chkIpNeed: "Fill copyright holder, human oversight boundary, and check originality pledge",
      aiScoreTitle: "🤖 AI-Readiness Score (Encouraged)",
      aiNativeCongrats:
        "✨ Excellent! Your manuscript and structured data links meet the <strong>AI-Native</strong> standard and will auto-generate <code>ai_package.json</code> upon publication.",
      aiTipDefault: "Add structured metrics/dataset links to earn the AI-Native badge (optional).",
      aiTipPdf: "For PDF/DOCX papers, attaching raw JSON/CSV metrics lets AI verify results without OCR loss",
      aiTipMetrics: "Adding a raw metrics.json / results.csv URL adds +20 points immediately",
      aiTipData: "Consider linking a structured open dataset (HuggingFace / Zenodo / Parquet)",
      aiTipCode: "Linking a public reproducible code repository boosts reproducibility scoring",
      // File handling & banners
      alertUnsupportedExt: "Only *.md, *.tex, *.pdf, or *.docx manuscript files are supported!",
      shaBarHash: (sha) => `🔒 Manuscript SHA-256 Priority Fingerprint: ${sha}`,
      shaBarLoaded: (bytes) => `🔒 Manuscript loaded (${bytes} bytes)`,
      statusMdOk: "✓ Markdown manuscript loaded",
      statusTexOk: "✓ LaTeX (.tex) source loaded",
      statusDocxParsing: "Parsing Word (.docx) document...",
      statusDocxOk: "✓ Word text extracted",
      statusPdfOk: "✓ PDF manuscript ready",
      charsCount: (n) => `${n} chars`,
      extractedCharsCount: (n) => `Extracted ${n} chars`,
      pdfInlineLabel: "Embedded PDF Preview",
      gatewayOnlineHtml:
        "<strong>🟢 Direct Submission &amp; IP Certification Gateway Connected:</strong> Click \"Certify &amp; Submit Manuscript\" on the right to upload your <code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code> manuscript with its SHA-256 proof, BibTeX, and copyright declaration directly to <strong>AIResearch</strong> and open a peer-review PR.",
      gatewayStaticHtml:
        "<strong>⚖️ Online Manuscript Upload, SHA-256 Priority Proof &amp; Pre-Filled Submission Workbench:</strong> Upload your <code>.md</code> / <code>.tex</code> / <code>.pdf</code> / <code>.docx</code> manuscript and choose your license (authors retain 100% copyright) to compute a local tamper-proof fingerprint and launch a pre-filled GitHub submission.",
      // Server check & submit results
      serverValidating: "⏳ Running server-side deep check (placeholders, SHA-256 deduplication & link probes)...",
      serverValidPass: (sha, att) =>
        `<strong>✅ All server-side pre-flight checks passed!</strong><br/>SHA-256: <code>${sha}...</code> · Attachment status: <code>${att}</code>`,
      serverValidFailTitle: "⚠️ Server-side validation found issues:",
      serverValidErr: (msg) => `<strong>Validation request failed:</strong> ${msg}`,
      uploadingMsg: (name) => `Uploading <strong>${name}</strong> and verifying SHA-256 fingerprint, please wait...`,
      uploadSuccessTitle: "🎉 Manuscript uploaded and copyright certified!",
      uploadSuccessDir: "Submission path: ",
      uploadPrBtn: "Open Peer-Review PR to Track AI Review →",
      uploadQueuedFallback: "Manuscript successfully written to the review queue.",
      uploadErrorTitle: "Upload failed: ",
      issueSuccessTitle: "✓ Pre-flight &amp; IP checks passed! Exported <code>metadata.yaml</code> with SHA-256 fingerprint.",
      issueSuccessBodyIncluded:
        "All form fields have been pre-filled into the GitHub submission form. Click the button below, review, and press <strong>Submit new issue</strong>!",
      issueSuccessBodyAttach: (name) =>
        `All metadata fields have been pre-filled into the GitHub submission form. Click below, then drag <code>${name}</code> into the manuscript box (or paste from clipboard) and submit!`,
      issueOpenBtn: "🚀 Open Pre-Filled GitHub Submission Form →",
      issueSummaryToggle: "View IP Certificate & Submission Summary",
      bottomReady: (n) => `✅ All ${n}/${n} required checks passed — click below to certify and submit your manuscript!`,
      bottomPending: (done, total, nextItem) => `⏳ ${done}/${total} checks complete — next required: ${nextItem}`,
    },
  };

  function detectInitialLang() {
    try {
      const urlLang = new URLSearchParams(window.location.search).get("lang");
      if (urlLang === "en" || urlLang === "zh") {
        localStorage.setItem(LANG_KEY, urlLang);
        return urlLang;
      }
    } catch {
      // ignore
    }
    const saved = localStorage.getItem(LANG_KEY);
    return saved === "en" ? "en" : "zh";
  }

  let currentLang = detectInitialLang();

  function t(key) {
    return (I18N[currentLang] || I18N.zh)[key] ?? I18N.zh[key] ?? key;
  }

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
      return { ok: false, clean, reason: t("orcidBadFormat") };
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
      return { ok: false, clean, reason: t("orcidBadCheck")(expected) };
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
  let lastSavedTime = "";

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
   */
  async function extractDocxInBrowser(file) {
    const buf = await file.arrayBuffer();
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const decoder = new TextDecoder("utf-8");

    let eocdOffset = -1;
    const minOff = Math.max(0, bytes.length - 65557);
    for (let pos = bytes.length - 22; pos >= minOff; pos--) {
      if (view.getUint32(pos, true) === 0x06054b50) {
        eocdOffset = pos;
        break;
      }
    }
    if (eocdOffset < 0) {
      return `[Word document loaded: ${file.name} (${(file.size / 1024).toFixed(1)} KB)]`;
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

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
          return `[Word document ready: ${file.name} (${(file.size / 1024).toFixed(1)} KB)]`;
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

    return `[Word document loaded: ${file.name} (${(file.size / 1024).toFixed(1)} KB)]`;
  }

  function renderSimpleMarkdownPreview(md) {
    const fmtInline = (text) => {
      const codeTokens = [];
      let raw = String(text || "").replace(/`([^`]+)`/g, (_, code) => {
        const idx = codeTokens.length;
        codeTokens.push(`<code>${escapeHtml(code)}</code>`);
        return `\u0000PCODE${idx}\u0000`;
      });
      raw = raw.replace(/\\\*/g, "\u0000PAST\u0000");
      let s = escapeHtml(raw);
      s = s.replace(/&lt;(\/?(?:sup|sub|i|em|b|strong|u|small|s|del|mark|kbd))&gt;/gi, (_, tag) => `<${tag.toLowerCase()}>`);
      s = s.replace(/&lt;br\s*\/?&gt;/gi, "<br />");
      s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/(?<![A-Za-z0-9])\*(?!\s|<\/)([^*\n]+?)(?<!\s|>)\*(?![A-Za-z0-9])/g, "<em>$1</em>");
      s = s.replace(/\u0000PAST\u0000/g, "*");
      s = s.replace(/\u0000PCODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)] || "");
      return s;
    };
    const lines = String(md || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").slice(0, 8000).split("\n");
    const out = [];
    let i = 0;
    const isPreviewBlock = (idx) => {
      const t = lines[idx].trim();
      return !t || t.startsWith("```") || t.startsWith("$$") || /^#{1,6}\s+/.test(t);
    };
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith("```")) {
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
      const hm = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (hm) {
        out.push(`<h${hm[1].length}>${fmtInline(hm[2])}</h${hm[1].length}>`);
        i++;
        continue;
      }
      if (trimmed.startsWith("$$")) {
        const mb = [];
        if (trimmed.length > 4 && trimmed.endsWith("$$")) {
          mb.push(trimmed.slice(2, -2));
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
      if (trimmed === "") {
        i++;
        continue;
      }
      const pRaw = [lines[i]];
      i++;
      while (i < lines.length && !isPreviewBlock(i)) {
        pRaw.push(lines[i]);
        i++;
      }
      const parts = [];
      for (let k = 0; k < pRaw.length; k++) {
        parts.push(fmtInline(pRaw[k].trim()));
        if (k + 1 < pRaw.length) {
          const br = / {2,}$/.test(pRaw[k]) || /^<sup>/i.test(pRaw[k + 1].trim());
          parts.push(br ? "<br />" : " ");
        }
      }
      out.push(`<p>${parts.join("")}</p>`);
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

  function syncAuthorRowLanguage(row) {
    const aiNow = row.querySelector(".a-type").value === "ai";
    const corrCb = row.querySelector(".a-corr");
    const optHuman = row.querySelector('.a-type option[value="human"]');
    const optAi = row.querySelector('.a-type option[value="ai"]');
    if (optHuman) optHuman.textContent = t("authorTypeHuman");
    if (optAi) optAi.textContent = t("authorTypeAi");
    row.querySelector(".a-name").placeholder = aiNow ? t("phAuthorNameAi") : t("phAuthorNameHuman");
    row.querySelector(".a-role").placeholder = aiNow ? t("phAuthorRoleAi") : t("phAuthorRoleHuman");
    row.querySelector(".a-affil").placeholder = t("phAuthorAffil");
    row.querySelector(".a-email").placeholder = corrCb.checked ? t("phAuthorEmailCorr") : t("phAuthorEmailOpt");
    row.querySelector(".a-model").placeholder = t("phAuthorModel");
    const corrLblText = row.querySelector(".a-corr-text");
    if (corrLblText) corrLblText.textContent = t("lblCorrPill");
    const corrPill = corrCb.closest("label");
    if (corrPill) corrPill.title = t("titleCorrPill");
    const coFirstText = row.querySelector(".a-cofirst-text");
    if (coFirstText) coFirstText.textContent = t("lblCoFirstPill");
    const coFirstPill = row.querySelector(".a-cofirst")?.closest("label");
    if (coFirstPill) coFirstPill.title = t("titleCoFirstPill");
    const summaryEl = row.querySelector(".author-extra-details > summary");
    if (summaryEl) summaryEl.textContent = t("authorExtraSummary");
    row.querySelector(".a-orcid").placeholder = t("phAuthorOrcid");
    row.querySelector(".a-github").placeholder = t("phAuthorGithub");
    row.querySelector(".a-homepage").placeholder = t("phAuthorHomepage");
    row.querySelector(".btn-move-up").title = t("titleMoveUp");
    row.querySelector(".btn-move-down").title = t("titleMoveDown");
    row.querySelector(".btn-remove-author").title = t("titleRemoveAuthor");
  }

  function createAuthorRow(defaults = {}) {
    const inferredType = defaults.author_type || (defaults.model ? "ai" : "human");
    const isAi = inferredType === "ai";
    const isCorr = !isAi && Boolean(defaults.corresponding);
    const isCoFirst = Boolean(defaults.equal_contribution);
    const selectedCredits = new Set(Array.isArray(defaults.credit_roles) ? defaults.credit_roles : []);
    const hasExtra = Boolean(defaults.orcid || defaults.github || defaults.homepage || selectedCredits.size > 0);

    const row = document.createElement("div");
    row.className = "author-card";
    row.innerHTML = `
      <div class="author-card-row1">
        <select class="a-type" aria-label="Author Type">
          <option value="human" ${!isAi ? "selected" : ""}>${escapeHtml(t("authorTypeHuman"))}</option>
          <option value="ai" ${isAi ? "selected" : ""}>${escapeHtml(t("authorTypeAi"))}</option>
        </select>
        <input type="text" class="a-name" value="${escapeHtml(defaults.name || "")}" />
        <input type="text" class="a-role" value="${escapeHtml(defaults.role || "")}" />
        <input type="text" class="a-affil" value="${escapeHtml(defaults.affiliation || "")}" />
        <div class="author-card-controls">
          <button type="button" class="btn-move-up">↑</button>
          <button type="button" class="btn-move-down">↓</button>
          <button type="button" class="btn-remove-author">✕</button>
        </div>
      </div>
      <div class="author-card-row2">
        <input type="email" class="a-email ${isAi ? "hidden" : ""}" value="${escapeHtml(defaults.email || "")}" />
        <input type="text" class="a-model ${isAi ? "" : "hidden"}" value="${escapeHtml(defaults.model || "")}" />
        <label class="author-flag-pill ${isAi ? "hidden" : ""}">
          <input type="checkbox" class="a-corr" ${isCorr ? "checked" : ""} /> <span class="a-corr-text"></span>
        </label>
        <label class="author-flag-pill">
          <input type="checkbox" class="a-cofirst" ${isCoFirst ? "checked" : ""} /> <span class="a-cofirst-text"></span>
        </label>
      </div>
      <details class="author-extra-details" ${hasExtra ? "open" : ""}>
        <summary></summary>
        <div class="author-extra-grid">
          <input type="text" class="a-orcid ${isAi ? "hidden" : ""}" value="${escapeHtml(defaults.orcid || "")}" />
          <input type="text" class="a-github ${isAi ? "hidden" : ""}" value="${escapeHtml(defaults.github || "")}" />
          <input type="url" class="a-homepage" value="${escapeHtml(defaults.homepage || "")}" />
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
      syncAuthorRowLanguage(row);
    };

    syncRowMode();

    row.querySelector(".a-type").addEventListener("change", () => {
      syncRowMode();
      updateLiveState();
    });
    row.querySelector(".a-corr").addEventListener("change", () => {
      syncRowMode();
      const topEmailEl = document.getElementById("f-email");
      const rowEmailEl = row.querySelector(".a-email");
      const checkedCorrs = Array.from(document.querySelectorAll(".author-card .a-corr:checked"));
      if (row.querySelector(".a-corr").checked && !rowEmailEl.value.trim() && checkedCorrs.length === 1 && topEmailEl.value.trim()) {
        rowEmailEl.value = topEmailEl.value.trim();
      }
      updateLiveState();
    });
    row.querySelector(".a-email").addEventListener("input", () => {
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

  function renderGatewayBanner() {
    const banner = document.getElementById("gateway-banner");
    if (!banner) return;
    if (directApiAvailable) {
      banner.className = "gateway-banner gateway-online";
      banner.innerHTML = t("gatewayOnlineHtml");
    } else {
      banner.className = "gateway-banner gateway-static";
      banner.innerHTML = t("gatewayStaticHtml");
    }
  }

  function refreshFileStatusText() {
    if (!selectedFile) return;
    const ext = selectedFile.name.split(".").pop().toLowerCase();
    document.getElementById("file-sha256-bar").textContent = selectedFileSha256
      ? t("shaBarHash")(selectedFileSha256)
      : t("shaBarLoaded")(selectedFile.size);
    const statusBadge = document.getElementById("file-extract-status");
    const countSpan = document.getElementById("preview-char-count");
    if (ext === "md") {
      statusBadge.textContent = t("statusMdOk");
      countSpan.textContent = t("charsCount")(extractedPreviewText.length);
    } else if (ext === "tex") {
      statusBadge.textContent = t("statusTexOk");
      countSpan.textContent = t("charsCount")(extractedPreviewText.length);
    } else if (ext === "docx") {
      statusBadge.textContent = t("statusDocxOk");
      countSpan.textContent = t("extractedCharsCount")(extractedPreviewText.length);
    } else if (ext === "pdf") {
      statusBadge.textContent = t("statusPdfOk");
      countSpan.textContent = t("pdfInlineLabel");
    }
  }

  function applyLanguage() {
    document.documentElement.lang = currentLang === "en" ? "en" : "zh-CN";
    document.title = t("pageTitle");

    const langBtn = document.getElementById("btn-lang-toggle");
    if (langBtn) langBtn.textContent = t("langToggleText");

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const val = t(el.dataset.i18n);
      if (typeof val === "string") el.textContent = val;
    });
    document.querySelectorAll("[data-i18n-html]").forEach((el) => {
      const val = t(el.dataset.i18nHtml);
      if (typeof val === "string") el.innerHTML = val;
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const val = t(el.dataset.i18nPlaceholder);
      if (typeof val === "string") el.placeholder = val;
    });

    // Populate discipline datalist in active language
    const dl = document.getElementById("discipline-suggestions");
    if (dl) {
      const opts = DISCIPLINE_SUGGESTIONS[currentLang] || DISCIPLINE_SUGGESTIONS.zh;
      dl.innerHTML = opts.map((v) => `<option value="${escapeHtml(v)}"></option>`).join("");
    }

    // Update all dynamic author rows, gateway banner, file status, and live precheck panel
    document.querySelectorAll(".author-card").forEach((row) => syncAuthorRowLanguage(row));
    renderGatewayBanner();
    refreshFileStatusText();
    updateLiveState(false);

    const draftEl = document.getElementById("draft-status");
    if (draftEl) {
      draftEl.textContent = lastSavedTime ? t("draftSavedAt")(lastSavedTime) : t("draftLocalHint");
    }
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
      lastSavedTime = new Date().toLocaleTimeString();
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
        savedAt: lastSavedTime,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      document.getElementById("draft-status").textContent = t("draftSavedAt")(lastSavedTime);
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
        lastSavedTime = d.savedAt || "";
        document.getElementById("draft-status").textContent = t("draftRestoredAt")(lastSavedTime);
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
      checks.push({ ok: false, label: t("chkNoFile") });
    } else {
      const ext = selectedFile.name.split(".").pop().toLowerCase();
      const sizeMb = selectedFile.size / (1024 * 1024);
      if (!ALLOWED_EXTS.has(ext)) {
        checks.push({ ok: false, label: t("chkBadExt")(ext) });
      } else if (sizeMb > MAX_MB) {
        checks.push({ ok: false, label: t("chkTooBig")(sizeMb.toFixed(1)) });
      } else {
        checks.push({ ok: true, label: t("chkFileOk")(selectedFile.name) });
      }
    }

    // 2. Title, discipline & placeholder check
    const combinedLow = `${meta.title} ${meta.abstract} ${meta.authors.map((a) => `${a.name} ${a.affiliation || ""}`).join(" ")}`.toLowerCase();
    const hasPlaceholder = PLACEHOLDER_MARKERS.some((m) => combinedLow.includes(m));
    const titleAndDiscOk = meta.title.length >= 5 && meta.discipline.length >= 2 && !hasPlaceholder;
    checks.push({
      ok: titleAndDiscOk,
      label: hasPlaceholder
        ? t("chkPlaceholder")
        : meta.title.length < 5
        ? t("chkShortTitle")
        : meta.discipline.length < 2
        ? t("chkShortDisc")
        : t("chkTitleDiscOk")(meta.discipline),
    });

    // 3. Corresponding & Co-Corresponding Emails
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
    let emailLabel = t("chkEmailNeed");
    if (missingCorrEmailAuthors.length > 0) {
      emailLabel = t("chkEmailMissingCorr")(missingCorrEmailAuthors.map((a) => a.name).join(", "));
    } else if (invalidEmails.length > 0) {
      emailLabel = t("chkEmailInvalid")(invalidEmails[0]);
    } else if (corrEmailsValid) {
      const nCorr = (meta.corresponding_emails || []).length;
      emailLabel = nCorr > 1 ? t("chkEmailMultiOk")(nCorr, meta.corresponding_emails[0]) : t("chkEmailOneOk")(meta.corresponding_email);
    }
    checks.push({ ok: corrEmailsValid, label: emailLabel });

    // 4. Authors, optional ORCID checksum, GitHub & homepage validation
    const authorFieldErrs = [];
    for (const a of meta.authors) {
      if (a.orcid) {
        const res = isValidOrcid(a.orcid);
        if (!res.ok) authorFieldErrs.push(`${a.name}: ${res.reason}`);
      }
      if (a.github && !GITHUB_RE.test(a.github)) {
        authorFieldErrs.push(t("chkAuthorBadGithub")(a.name));
      }
      if (a.homepage && !isValidHttpUrl(a.homepage)) {
        authorFieldErrs.push(t("chkAuthorBadHomepage")(a.name));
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
          ? t("chkAuthorsOk")(meta.authors.length, nHumans, nAi)
          : t("chkAuthorsNeed"),
    });

    // 5. Abstract (keywords are optional)
    const absOk = meta.abstract.length >= 40;
    checks.push({
      ok: absOk,
      label: absOk ? t("chkAbstractOk") : t("chkAbstractNeed"),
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
      checks.push({ ok: false, label: t("chkUrlsBad") });
    } else {
      checks.push({
        ok: ipOk,
        label: ipOk ? t("chkIpOk")(meta.copyright.paper_license) : t("chkIpNeed"),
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
    if (!plainText && selectedFile) tips.push(t("aiTipPdf"));
    if (!att.metrics_url) tips.push(t("aiTipMetrics"));
    if (!att.structured_data_url && !att.data_url) tips.push(t("aiTipData"));
    if (!att.code_url) tips.push(t("aiTipCode"));
    return { score, tier, tips };
  }

  function updateLiveState(shouldSaveDraft = true) {
    const meta = collectFormData();
    document.getElementById("abstract-counter").textContent = t("abstractCount")(meta.abstract.length);
    const corrSumEl = document.getElementById("corr-emails-summary");
    if (corrSumEl) {
      if ((meta.corresponding_emails || []).length > 1) {
        corrSumEl.textContent = t("corrHintMulti")(meta.corresponding_emails.length, meta.corresponding_emails.join(", "));
      } else {
        corrSumEl.textContent = t("corrHintDefault");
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
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap">
          <strong style="font-size:12.5px">${escapeHtml(t("aiScoreTitle"))}</strong>
          <span class="badge ${badgeCls}" style="white-space:nowrap;flex-shrink:0">${escapeHtml(aiR.tier)} · ${aiR.score}/100</span>
        </div>
        <div class="dim-track" style="margin-bottom:6px"><div class="dim-fill" style="width:${aiR.score}%;background:${
        aiR.tier === "AI-Native" ? "#0d9488" : "var(--accent)"
      }"></div></div>
        <div style="font-size:11.5px;color:var(--ink-secondary);line-height:1.45">${
          aiR.tier === "AI-Native" ? t("aiNativeCongrats") : escapeHtml(aiR.tips[0] || t("aiTipDefault"))
        }</div>`;
    }

    const sideSubmitBtn = document.getElementById("btn-direct-submit");
    const bottomSubmitBtn = document.getElementById("btn-bottom-submit");
    if (sideSubmitBtn) sideSubmitBtn.disabled = !allValid;
    if (bottomSubmitBtn) bottomSubmitBtn.disabled = !allValid;

    const bottomStatus = document.getElementById("bottom-submit-status");
    if (bottomStatus) {
      const doneCount = checks.filter((c) => c.ok).length;
      const firstMissing = checks.find((c) => !c.ok);
      bottomStatus.className = `bottom-submit-status ${allValid ? "ready" : "pending"}`;
      bottomStatus.textContent = allValid
        ? t("bottomReady")(checks.length)
        : t("bottomPending")(doneCount, checks.length, firstMissing ? firstMissing.label : "");
    }

    document.getElementById("btn-server-validate").disabled = !selectedFile;
    if (shouldSaveDraft) saveDraft();
  }

  async function handleFileSelection(file) {
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      alert(t("alertUnsupportedExt"));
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
      ? t("shaBarHash")(selectedFileSha256)
      : t("shaBarLoaded")(file.size);

    const previewWrap = document.getElementById("manuscript-preview-wrap");
    const previewBox = document.getElementById("manuscript-preview-box");
    const countSpan = document.getElementById("preview-char-count");
    const statusBadge = document.getElementById("file-extract-status");
    const mdToggle = document.getElementById("md-preview-toggle");
    previewWrap.classList.remove("hidden");
    mdToggle.classList.toggle("hidden", ext !== "md" && ext !== "tex");

    if (ext === "md") {
      extractedPreviewText = await file.text();
      statusBadge.textContent = t("statusMdOk");
      countSpan.textContent = t("charsCount")(extractedPreviewText.length);
      renderMdPreviewBox();
    } else if (ext === "tex") {
      extractedPreviewText = await file.text();
      statusBadge.textContent = t("statusTexOk");
      countSpan.textContent = t("charsCount")(extractedPreviewText.length);
      renderMdPreviewBox();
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
      statusBadge.textContent = t("statusDocxParsing");
      extractedPreviewText = await extractDocxInBrowser(file);
      statusBadge.textContent = t("statusDocxOk");
      countSpan.textContent = t("extractedCharsCount")(extractedPreviewText.length);
      previewBox.innerHTML = `<div style="white-space:pre-wrap;font-size:13.5px">${escapeHtml(
        extractedPreviewText.slice(0, 5000)
      )}</div>`;
    } else if (ext === "pdf") {
      currentBlobUrl = URL.createObjectURL(file);
      extractedPreviewText = `[PDF manuscript will be uploaded verbatim and text-extracted by pypdf during peer review]`;
      statusBadge.textContent = t("statusPdfOk");
      countSpan.textContent = t("pdfInlineLabel");
      previewBox.innerHTML = `<iframe src="${currentBlobUrl}" style="width:100%;height:420px;border:1px solid var(--border);border-radius:6px" title="PDF Preview"></iframe>`;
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

    const testWithBody = new URLSearchParams(params);
    testWithBody.set("manuscript_content", manuscriptFieldText);
    if (`${base}?${testWithBody.toString()}`.length <= 6500) {
      return { url: `${base}?${testWithBody.toString()}`, bodyIncluded: true };
    }

    const shortHint =
      currentLang === "en"
        ? `[Drag and drop ${selectedFile.name} into this box to attach, or paste copied text with Ctrl/Cmd+V; Manuscript SHA-256: ${selectedFileSha256}]`
        : `[请直接将原文件 ${selectedFile.name} 拖入此框上传，或按 Ctrl/Cmd+V 粘贴已复制的正文；原稿 SHA-256 指纹: ${selectedFileSha256}]`;
    params.set("manuscript_content", shortHint);
    return { url: `${base}?${params.toString()}`, bodyIncluded: false };
  }

  async function probeSubmissionGateway() {
    const catalogGateway = window.AIRESEARCH_CATALOG?.journal?.submission_api_url || "";
    const candidates = catalogGateway ? [catalogGateway.replace(/\/$/, "")] : [""];

    for (const base of candidates) {
      try {
        const resp = await fetch(`${base}/api/health`, { method: "GET" });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.ok) {
            directApiAvailable = true;
            apiBaseUrl = base;
            document.getElementById("btn-server-validate").classList.remove("hidden");
            renderGatewayBanner();
            return;
          }
        }
      } catch {
        // Static GitHub Pages mode
      }
    }

    directApiAvailable = false;
    renderGatewayBanner();
  }

  async function runServerPrecheck() {
    if (!directApiAvailable || !selectedFile) return;
    const meta = collectFormData();
    const resultBox = document.getElementById("submission-result-box");
    resultBox.classList.remove("hidden");
    resultBox.innerHTML = `<p>${escapeHtml(t("serverValidating"))}</p>`;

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
        resultBox.innerHTML = `<div class="submit-success">${t("serverValidPass")(
          escapeHtml((res.computed_sha256 || "").slice(0, 24)),
          escapeHtml(res.attachment_audit?.status || "")
        )}</div>`;
      } else {
        const errs = res.validation?.errors || [];
        resultBox.innerHTML = `<div class="submit-error"><strong>${escapeHtml(
          t("serverValidFailTitle")
        )}</strong><ul style="margin:6px 0 0;padding-left:18px">${errs.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul></div>`;
      }
    } catch (err) {
      resultBox.innerHTML = `<div class="submit-error">${t("serverValidErr")(escapeHtml(err.message))}</div>`;
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    const meta = collectFormData();
    const { allValid } = validateFormState(meta);
    if (!allValid || !selectedFile) return;

    const setSubmitResultHtml = (htmlStr) => {
      ["submission-result-box", "bottom-submission-result-box"].forEach((id) => {
        const box = document.getElementById(id);
        if (!box) return;
        box.classList.remove("hidden");
        box.innerHTML = htmlStr;
      });
    };

    const setSubmitButtonsBusy = (busy) => {
      ["btn-direct-submit", "btn-bottom-submit"].forEach((id) => {
        const b = document.getElementById(id);
        if (!b) return;
        b.disabled = busy;
        b.textContent = busy ? t("btnSubmitting") : t("btnSubmitMain");
      });
    };

    if (directApiAvailable) {
      setSubmitButtonsBusy(true);
      setSubmitResultHtml(`<p>${t("uploadingMsg")(escapeHtml(selectedFile.name))}</p>`);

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

        setSubmitResultHtml(`
          <div class="submit-success">
            <strong>${escapeHtml(t("uploadSuccessTitle"))}</strong>
            <p>${escapeHtml(t("uploadSuccessDir"))}<code>${escapeHtml(res.sub_dir)}</code><br/>SHA-256: <code>${escapeHtml(
              (res.manuscript_sha256 || selectedFileSha256).slice(0, 24)
            )}...</code></p>
            ${
              res.pr_url
                ? `<p><a class="btn btn-card" href="${escapeHtml(res.pr_url)}" target="_blank" rel="noopener">${escapeHtml(
                    t("uploadPrBtn")
                  )}</a></p>`
                : `<p>${escapeHtml(res.message || t("uploadQueuedFallback"))}</p>`
            }
          </div>`);
      } catch (err) {
        setSubmitResultHtml(
          `<div class="submit-error"><strong>${escapeHtml(t("uploadErrorTitle"))}</strong>${escapeHtml(err.message)}</div>`
        );
      } finally {
        setSubmitButtonsBusy(false);
      }
      return;
    }

    const ext = selectedFile.name.split(".").pop().toLowerCase();
    const authorsFormatted = meta.authors.map(formatAuthorForIssue).join(", ");

    let manuscriptFieldText = "";
    if (ext === "md" || ext === "tex") {
      manuscriptFieldText = extractedPreviewText;
    } else if (ext === "docx" && extractedPreviewText && !extractedPreviewText.startsWith("[Word")) {
      manuscriptFieldText = `[Extracted from ${selectedFile.name}; Manuscript SHA-256: ${selectedFileSha256}; drag original .docx file into this box if preferred]\n\n${extractedPreviewText}`;
    } else {
      manuscriptFieldText =
        currentLang === "en"
          ? `[Drag and drop ${selectedFile.name} into this box to attach; Manuscript SHA-256: ${selectedFileSha256}]`
          : `[请将原文件 ${selectedFile.name} 直接拖入此框上传；原稿首发 SHA-256 指纹: ${selectedFileSha256}]`;
    }

    const prefilled = buildPrefilledIssueUrl(meta, manuscriptFieldText);

    const corrListStr =
      meta.corresponding_emails && meta.corresponding_emails.length > 0
        ? meta.corresponding_emails.join(", ")
        : meta.corresponding_email;
    const summaryClipboard = [
      `Title: ${meta.title}`,
      `Corresponding Email(s): ${corrListStr}`,
      `Authors & Models: ${authorsFormatted}`,
      `Copyright: © ${meta.copyright.holder} (${meta.copyright.paper_license})`,
      `Manuscript SHA-256: ${selectedFileSha256}`,
      `Commercial AI Training: ${meta.copyright.allow_commercial_ai_training ? "Allowed under license" : "Opt-Out (Prohibited without permission)"}`,
      `Code URL: ${meta.attachments.code_url || "None"} (${meta.attachments.license})`,
      meta.attachments.metrics_url ? `AI Metrics URL: ${meta.attachments.metrics_url}` : "",
      `\nAbstract:\n${meta.abstract}`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard?.writeText(manuscriptFieldText);
    } catch {
      // Clipboard optional
    }

    downloadMetadataYaml();

    setSubmitResultHtml(`
      <div class="submit-success">
        <strong>${t("issueSuccessTitle")}</strong>
        <p style="margin:8px 0">${
          prefilled.bodyIncluded ? t("issueSuccessBodyIncluded") : t("issueSuccessBodyAttach")(escapeHtml(selectedFile.name))
        }</p>
        <div style="display:flex;flex-direction:column;gap:8px">
          <a class="btn btn-card" href="${escapeHtml(prefilled.url)}" target="_blank" rel="noopener">
            ${escapeHtml(t("issueOpenBtn"))}
          </a>
        </div>
        <details style="margin-top:10px">
          <summary style="cursor:pointer;font-size:12px;color:var(--accent)">${escapeHtml(t("issueSummaryToggle"))}</summary>
          <pre class="code-box" style="font-size:11.5px;white-space:pre-wrap">${escapeHtml(summaryClipboard)}</pre>
        </details>
      </div>`);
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

    const langBtn = document.getElementById("btn-lang-toggle");
    if (langBtn) {
      langBtn.onclick = () => {
        currentLang = currentLang === "zh" ? "en" : "zh";
        localStorage.setItem(LANG_KEY, currentLang);
        applyLanguage();
      };
    }

    document.getElementById("btn-add-human-author").onclick = () => {
      authorsContainer.appendChild(createAuthorRow({ author_type: "human", role: "Co-Author" }));
      updateLiveState();
    };
    document.getElementById("btn-add-ai-author").onclick = () => {
      authorsContainer.appendChild(createAuthorRow({ author_type: "ai", role: "AI Research Agent" }));
      updateLiveState();
    };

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
      if (!confirm(t("confirmResetDraft"))) return;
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
    const bottomDlBtn = document.getElementById("btn-bottom-download-pkg");
    if (bottomDlBtn) bottomDlBtn.onclick = downloadMetadataYaml;
    document.getElementById("btn-server-validate").onclick = runServerPrecheck;
    document.getElementById("submission-form").addEventListener("submit", handleFormSubmit);

    applyLanguage();
    probeSubmissionGateway();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
