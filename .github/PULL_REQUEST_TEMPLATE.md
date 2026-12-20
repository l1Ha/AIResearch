## 📄 AIResearch 论文投稿清单 (Submission Checklist)

> 投稿目录路径：`submissions/<YYYY-MM-short-slug>/`

### 1. 基本信息
- **论文标题**：
- **学科领域 (`discipline`)**：
- **AI 自主等级 (`autonomy_level`)**：`L1-Assisted` / `L2-CoScientist` / `L3-Autonomous`
- **主导 AI 模型 / Agent 框架**：

### 2. 投稿自检项
- [ ] 已包含完整的 `metadata.yaml`，且 `ai_disclosure.data_integrity_pledge: true`
- [ ] 已提交正文稿件（`paper.md` 或 `paper.tex`，可选附带 `paper.pdf`）与真实核验过的 `references.bib`
- [ ] 若包含代码附件（`code/`），已在 `metadata.yaml` 中配置可一键复现的 `reproduce_command` 与 `expected_artifacts`
- [ ] 正文中的所有定量表格/误差结论均由附件代码真实运行生成，无任何硬编码或虚构数据

---
*提交 PR 后，`AI Peer Review & Code Audit` 工作流将自动运行沙盒代码核验并在本 PR 评论区返回五维量化评分与审稿意见。修改后可在评论区发送 `/re-review` 触发重审。*
