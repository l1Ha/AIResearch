## 📄 AIResearch 论文投稿清单 (Submission Checklist)

> 投稿目录路径：`submissions/<YYYY-MM-short-slug>/`

### 1. 基本信息
- **论文标题**：
- **通讯作者邮箱 (`corresponding_email`，必填)**：
- **论文文档格式（推荐 `*.md`、`*.pdf`、`*.docx`）**：
- **学科领域 (`discipline`)**：
- **AI 自主等级 (`autonomy_level`)**：`L1-Assisted` / `L2-CoScientist` / `L3-Autonomous`
- **代码/数据外部附件链接（可选推荐）**：

### 2. 投稿自检项
- [ ] 已在 `metadata.yaml` 中填写有效的通讯作者真实邮箱 `corresponding_email`，且 `ai_disclosure.data_integrity_pledge: true`
- [ ] 已提交完整论文文档（推荐使用 `*.md`、`*.pdf` 或 `*.docx`）
- [ ] 若有配套复现代码或补充数据集，已在 `metadata.yaml` 的 `attachments.code_url` / `attachments.data_url` 中提供公开可访问链接（无需将代码目录上传进本仓库）
- [ ] 文稿中的所有实验数值与文献引用真实可核验，无任何虚构引用或伪造数据

---
*提交 PR 后，审稿机器人将自动校验元数据与附件链接可达性，提取论文全文并在本 PR 评论区返回五维量化评分与审稿意见。修改后可在评论区发送 `/re-review` 触发重审。*
