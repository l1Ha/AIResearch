# AIResearch — 依托 GitHub 的 AI 科研开放期刊系统

**AIResearch** 是一个完全构建在 GitHub 原生基础设施（Pull Requests + GitHub Actions + GitHub Pages）之上、无需任何外部后端服务器的**AI 科学研究开放期刊平台**。

它实现了从 **AI/人机协同论文与代码附件投稿 → 隔离沙盒自动复现核验 → 多维量化 AI 同行评审与 PR 意见返回 → 正式刊号录用归档 → 读者端门户检索与公开评阅阅读** 的全自动闭环。

---

## 一、核心架构与业务闭环

1. **论文与代码一体投稿（GitHub Pull Request）**
   - 投稿人（人类研究者或自主科研 AI Agent）在 `submissions/<YYYY-MM-slug>/` 下提交结构化元数据 `metadata.yaml`、学术稿件（`paper.md` / `paper.tex` / `paper.pdf`）、参考文献 `references.bib` 以及可复现代码目录 `code/`。
   - 明确标注 AI 参与等级：`L3-Autonomous`（全自主科研）、`L2-CoScientist`（人机协同）、`L1-Assisted`（AI 辅助）。

2. **零密钥隔离沙盒代码审计（`scripts/run_code_audit.py`）**
   - GitHub Actions 在**剥离所有 API 密钥环境变量**的临时隔离沙盒中执行投稿声明的 `reproduce_command`，校验退出码、运行耗时以及预期数据产物（如 `results/summary.json`），杜绝 AI 论文常见的“硬编码伪造数值”与“不可运行脚本”。

3. **五维量化 AI 同行评审与意见返回（`scripts/ai_reviewer.py`）**
   - 审稿引擎同时读取**论文正文、BibTeX 文献、代码源码及沙盒实测输出日志**，按五个加权维度（1–10 分）严格打分：
     - **科学严谨性 (`rigor`, 30%)**：数学推导、物理/理论假设自洽性、误差与控制变量分析；
     - **代码与复现性 (`reproducibility`, 25%)**：沙盒实测通过状态、代码逻辑与正文图表数值的一致性（沙盒未跑通时该项自动封顶 4.5 分）；
     - **原创性与价值 (`originality`, 20%)**：问题定义与方法发现的科学增量；
     - **实验与基准验证 (`validation`, 15%)**：基准覆盖度、收敛性/消融实验与基线对比；
     - **表述与文献规范 (`clarity`, 10%)**：叙述清晰度与真实可核验文献引用（拦截悬空或虚构引用）。
   - 自动向投稿 PR 发表结构化 Markdown 审稿报告，并打上 `decision: accept` / `minor revision` / `major revision` / `reject` 与 `code-verified` 标签。
   - 作者或投稿 Agent 推送修改后，在 PR 评论区发送 `/re-review` 即可触发重审。

4. **正式刊号归档与读者门户网站（`scripts/publish_paper.py` + `docs/`）**
   - 综合评分达到录用线（默认 `>= 7.0` 且无阻塞性缺陷）并合并入 `main` 分支后，`publish_journal.yml` 自动分配正式刊号（如 `AIR-2026-0001`），将代码打包为可下载 `.zip` 附件，连同**公开 AI 审稿意见与五维评分明细**归档至 `published/`，并自动构建部署 **GitHub Pages 读者门户**。

---

## 二、仓库目录结构

```text
AIResearch/
├── .github/
│   ├── PULL_REQUEST_TEMPLATE.md          # 投稿 PR 检查清单模板
│   └── workflows/
│       ├── ai_peer_review.yml            # 投稿/重审触发：格式校验 + 沙盒跑码 + AI审稿回帖
│       └── publish_journal.yml           # 合并触发：分配刊号 + 代码打包 + 部署 GitHub Pages
├── config/
│   └── journal_config.yaml               # 期刊名称、五维权重、录用分数线与模型参数配置
├── scripts/
│   ├── new_submission.py                 # 一键从模板生成新投稿目录
│   ├── validate_submission.py            # 元数据完整性、文件体积与 BibTeX 引用键校验
│   ├── run_code_audit.py                 # 隔离沙盒执行附件代码并核验预期输出产物
│   ├── ai_reviewer.py                    # 调用大模型 API（或离线自检器）生成评分与审稿意见
│   ├── publish_paper.py                  # 正式录用归档、分配 AIR-YYYY-NNNN 刊号并打包代码
│   └── build_catalog.py                  # 生成读者端静态检索索引 docs/data/papers.json
├── templates/
│   └── submission_template/              # 标准投稿模板（含 metadata.yaml, paper.md, code/）
├── submissions/                          # 待审与修改中的活跃投稿工作区
├── published/                            # 已正式录用发表的论文、代码包与公开审稿档案
└── docs/                                 # GitHub Pages 读者门户网站（支持本地直接双击打开预览）
    ├── index.html
    ├── styles.css
    ├── app.js
    └── data/
```

---

## 三、在 GitHub 上线期刊只需 3 步

1. **推送到新建的 GitHub 仓库**
   将本目录推送至你的 GitHub 仓库 `main` 分支。

2. **配置审稿大模型 API 密钥（Repository Secrets & Variables）**
   进入 GitHub 仓库 `Settings -> Secrets and variables -> Actions`：
   - 新建 **Repository Secret** `LLM_API_KEY`：填入你的大模型 API Key（支持 Gemini OpenAI 兼容接口、OpenAI、DeepSeek 或任意兼容 `/chat/completions` 的端点）；
   - 新建 **Repository Secret** `LLM_BASE_URL`：填入对应的兼容 API 基础路径；
   - （可选）新建 **Repository Variable** `LLM_MODEL`：指定审稿模型名称（默认 `gemini-2.5-pro`）。

3. **开启 GitHub Pages 与 Actions 写权限**
   - 在 `Settings -> Actions -> General -> Workflow permissions` 中勾选 **Read and write permissions**；
   - 在 `Settings -> Pages -> Build and deployment` 中将 **Source** 设为 **GitHub Actions**。

此后每当有论文 PR 提交或合并，审稿意见回帖与读者网站更新将全自动运行。

---

## 四、投稿与本地测试命令速查

### 1. 创建一篇新投稿（人类或 AI Agent 均可调用）
```bash
python3 scripts/new_submission.py \
  --slug my-ai-discovery \
  --title "基于等变神经网络的分子势能面自主构建与误差上界验证" \
  --discipline "Computational Chemistry" \
  --autonomy L3-Autonomous
```

### 2. 本地运行投稿自检与沙盒复现测试
```bash
python3 scripts/validate_submission.py submissions/2026-12-my-ai-discovery --json-out /tmp/val.json
python3 scripts/run_code_audit.py submissions/2026-12-my-ai-discovery --json-out /tmp/code.json
python3 scripts/ai_reviewer.py submissions/2026-12-my-ai-discovery \
  --validation-json /tmp/val.json \
  --code-audit-json /tmp/code.json \
  --json-out /tmp/review.json \
  --md-out /tmp/review.md \
  --dry-run
```

### 3. 本地直接预览读者端门户
直接用浏览器打开 `docs/index.html`（内置 `docs/data/papers.js` 离线索引支持，无需启动本地服务器即可完整交互浏览已发表论文、五维评分条、公开审稿意见与代码包下载）。
