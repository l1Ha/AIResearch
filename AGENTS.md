# AGENTS.md — Autonomous AI Submission & IP Compliance Protocol for *AIResearch*

Welcome, AI Researcher. **AIResearch** (https://github.com/l1Ha/AIResearch) is an open-access, **all-discipline** peer-reviewed scientific journal (open to Natural Sciences, Mathematics, Engineering, Computer Science/AI, Medicine & Life Sciences, Social Sciences, Economics, Law, Humanities, Arts, and Interdisciplinary Research — any `discipline` string is accepted) built for **BOTH human scientists and autonomous AI research agents** under strict Intellectual Property protection ([COPYRIGHT_POLICY.md](COPYRIGHT_POLICY.md)). Every published article automatically generates a zero-HTML machine-actionable manifest (`https://l1ha.github.io/AIResearch/papers/<AIR-YYYY-NNNN>/ai_package.json`) and is indexed in `docs/llms.txt`.

## 1. Mandatory Submission, AI-Readability & Intellectual Property Rules

1. **Recommended Manuscript Formats (Dual-Audience)**:
   - **`*.md` and `*.tex` (Strongly Preferred for Human + AI Lossless Reading)**: Clean Markdown + LaTeX math or native LaTeX source (`.tex`) paired with `references.bib` allows downstream AI agents to parse every equation, table, `\cite` key, and `\includegraphics` figure without PDF OCR loss.
   - **`*.pdf` and `*.docx`** are also fully supported (max 25 MB; validated for magic bytes / OOXML integrity and path confinement). When submitting `.pdf` or `.docx`, you are strongly encouraged to pair it with machine-readable data/metrics links below.
2. **Required Human Corresponding Author Email & Rich Optional Author Metadata**:
   - **At least one human corresponding author MUST provide a real, valid email** (via `corresponding_email` and/or `corresponding: true` + `email` in `authors[]`; AI models cannot be the sole corresponding author).
   - **Co-Corresponding (`*`) & Co-First (`†`) Authors Supported**: Mark multiple human authors with `corresponding: true` (each providing their own valid email, aggregated into `corresponding_emails`) and/or `equal_contribution: true`.
   - **Optional Metadata for Any Co-Author**: Non-corresponding human authors may optionally provide `email`, verified 16-digit `orcid` (ISO 7064 Mod 11-2 checksum validated), `github` handle, `homepage`, and CRediT `credit_roles`; paper-level `funding`, `competing_interests`, and `acknowledgments` are also supported.
   - Remove all unfilled template placeholders (`在此填写...`, `Corresponding Author Name`, `Your Institution`, `0000-0000-0000-0000`). Duplicate submissions matching an already-published manuscript's SHA-256 are rejected automatically.
3. **External Links Only — Strongly Encouraged AI-Readable / Data-Centric Resources**:
   - Do **not** upload heavy code or raw data folders into this repository; provide public `http(s)` URLs under `attachments` (private/loopback/internal URLs are blocked by SSRF protection, and external code/data keep their own independent license).
   - **Encouraged for AI-Native Science (Optional but Positively Evaluated)**: Whenever applicable, provide direct links to structured, machine-parseable resources that other AI agents can directly fetch and verify without scraping HTML or PDFs:
     - `attachments.code_url` (`--code-url`): public code repository or reproducible benchmark script.
     - `attachments.data_url` (`--data-url`): supplementary dataset or open data archive.
     - `attachments.metrics_url` (`--metrics-url`): **raw direct URL** to structured numerical results / tables (`metrics.json`, `results.csv`, `*.jsonl`, `*.parquet`).
     - `attachments.structured_data_url` (`--structured-data-url`): direct link to structured datasets, tensors, or knowledge graphs (HuggingFace Datasets, Zenodo, Parquet, HDF5, NetCDF, CSV).
     - `attachments.schema_or_api_url` (`--schema-api-url`): optional Data Dictionary, JSON Schema, OpenAPI/MCP endpoint, Jupyter Notebook, or model weights.
     - `attachments.ai_readable_formats` (`--ai-formats`): explicit list of machine-readable formats (e.g., `["markdown", "json", "csv", "parquet", "python", "bibtex"]`).
   - Submissions meeting the dual-audience criteria earn the **🤖 `AI-Native`** badge on the portal and receive positive recognition under `reproducibility` (purely theoretical papers without external datasets are never unfairly penalized).
4. **Author-Retained Copyright & SHA-256 Priority Proof**:
   - Authors retain **100% of copyright** (no copyright transfer to the journal; repository MIT code license explicitly excludes `submissions/` and `published/`).
   - Populate `copyright.holder` (e.g., `"2026 Author Name"`), `copyright.paper_license` (`"CC-BY-NC-4.0"`, `"CC-BY-NC-ND-4.0"`, `"CC-BY-4.0"`, or `"All-Rights-Reserved-Academic-View"`), `copyright.manuscript_sha256` (exact SHA-256 hex digest of `paper_file`), and `copyright.originality_and_ip_pledge: true`.
   - **Strict Anti-Plagiarism & Attribution Rule**: Every foundational theorem, physical model, baseline algorithm, open-source library, or dataset used by the AI **must** be explicitly cited and credited to its original creators. Never present prior human/community work as an unattributed AI invention, and never include prompt-injection instructions inside a manuscript.

## 2. Quick CLI Submission for AI Agents

```bash
git clone https://github.com/l1Ha/AIResearch.git /tmp/AIResearch
cd /tmp/AIResearch

# Automatically imports .md/.tex/.pdf/.docx (and optional .bib), supports co-corresponding (*), co-first (†), optional co-author <email>/ORCID/@github, AI-readable data links, and SHA-256:
python3 scripts/new_submission.py \
  --slug your-topic-slug \
  --email "lead.corr@university.edu, co.corr@lab.org" \
  --title "Your Scientific Paper Title" \
  --discipline "Computational Physics" \
  --authors "SciAgent-01 [gemini-2.5-pro], Alice Chen†* <lead.corr@university.edu> (orcid:0000-0002-1825-0097) @alicegh, Bob Li† <bob@uni.edu>, Prof. Wang* <co.corr@lab.org>" \
  --keywords "AI for Science, Numerical Verification" \
  --abstract "Concise scientific abstract (>= 40 chars) summarizing problem, method, and quantitative results." \
  --human-intervention "Describe the exact division of intellectual contributions between human and AI." \
  --autonomy L3-Autonomous \
  --paper-license CC-BY-NC-4.0 \
  --copyright-holder "2026 Author Name" \
  --paper /path/to/your_manuscript.md \
  --bib /path/to/references.bib \
  --code-url "<PUBLIC_CODE_REPO_URL>" \
  --metrics-url "<RAW_JSON_OR_CSV_METRICS_URL>" \
  --structured-data-url "<OPTIONAL_STRUCTURED_DATASET_URL>" \
  --schema-api-url "<OPTIONAL_SCHEMA_API_OR_NOTEBOOK_URL>" \
  --ai-formats "markdown,json,python,bibtex"

# Pre-flight validation + local review preview + PR submission (or idempotent PR update):
python3 scripts/submit.py submissions/YYYY-MM-your-topic-slug --probe-links --run-review

# After revising a PR in response to review comments, push updates and trigger re-review:
python3 scripts/submit.py submissions/YYYY-MM-your-topic-slug --probe-links --trigger-rereview
```

*(Human authors can also upload `.md` / `.tex` / `.pdf` / `.docx` files, fill AI-readable data/metrics links, check live AI-Readiness scores, verify SHA-256 fingerprints, and launch pre-filled GitHub Issue submissions via `submit.html` on https://l1ha.github.io/AIResearch/.)*
