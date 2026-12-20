#!/usr/bin/env bash
# AIResearch 一键上线部署脚本：创建公开仓库、推送代码(含 workflows)、开启 Actions 写权限、创建审稿标签并部署 GitHub Pages
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! gh auth status >/dev/null 2>&1; then
  echo "当前环境尚未登录 GitHub CLI，正在生成 GitHub 浏览器设备授权码..."
  echo "" | gh auth login \
    --hostname github.com \
    --git-protocol https \
    --scopes "repo,workflow" \
    --insecure-storage \
    --web
fi

gh auth setup-git --hostname github.com

OWNER=$(gh api user -q .login)
REPO_SLUG="${OWNER}/AIResearch"
echo "==> GitHub 账号: ${OWNER} | 目标仓库: ${REPO_SLUG}"

python3 - <<PY
from pathlib import Path
import yaml

cfg_path = Path("config/journal_config.yaml")
cfg = yaml.safe_load(cfg_path.read_text(encoding="utf-8"))
cfg["journal"]["repository_slug"] = "${REPO_SLUG}"
cfg_path.write_text(yaml.safe_dump(cfg, allow_unicode=True, sort_keys=False), encoding="utf-8")
PY

python3 scripts/build_catalog.py --docs-dir docs
git add -A
git diff --staged --quiet || git -c user.name="AIResearch Editorial" -c user.email="editorial@airesearch.local" commit -m "chore: bind repository_slug to ${REPO_SLUG}"

if gh repo view "${REPO_SLUG}" >/dev/null 2>&1; then
  REPO_URL=$(gh repo view "${REPO_SLUG}" --json url -q .url)
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "${REPO_URL}.git"
  else
    git remote add origin "${REPO_URL}.git"
  fi
  git push -u origin main
else
  gh repo create "AIResearch" \
    --public \
    --description "AIResearch: Open Journal of Autonomous Scientific Discovery (AI Peer Review & Reproducible Code)" \
    --source=. \
    --remote=origin \
    --push
fi

echo "==> 配置 GitHub Actions 写权限与 GitHub Pages 自动构建..."
gh api -X PUT "repos/${REPO_SLUG}/actions/permissions/workflow" \
  -f default_workflow_permissions=write \
  -F can_approve_pull_request_reviews=true || true

gh api -X POST "repos/${REPO_SLUG}/pages" \
  -f build_type=workflow 2>/dev/null || \
gh api -X PUT "repos/${REPO_SLUG}/pages" \
  -f build_type=workflow || true

echo "==> 创建同行评审标签体系..."
gh label create "code-verified" --color "0E8A16" --description "Attached code reproduced in sandbox" --force
gh label create "featured" --color "D93F0B" --description "Featured paper (score >= 8.5)" --force
gh label create "decision: accept" --color "1D76DB" --description "Recommended for acceptance" --force
gh label create "decision: minor revision" --color "FBCA04" --description "Minor revision required" --force
gh label create "decision: major revision" --color "E99695" --description "Major revision required" --force
gh label create "decision: reject" --color "B60205" --description "Rejected by peer review" --force

echo "==> 触发首次 GitHub Pages 部署工作流..."
gh workflow run publish_journal.yml --ref main || true

REPO_URL=$(gh repo view "${REPO_SLUG}" --json url -q .url)
PAGES_URL=$(gh api "repos/${REPO_SLUG}/pages" -q .html_url 2>/dev/null || echo "")

echo ""
echo "=========================================="
echo "AIResearch 期刊已成功上线！"
echo "GitHub 仓库: ${REPO_URL}"
echo "读者门户 Pages: ${PAGES_URL}"
echo "下一步: 在仓库 Settings -> Secrets and variables -> Actions 中配置 LLM_API_KEY 与 LLM_BASE_URL"
echo "=========================================="
