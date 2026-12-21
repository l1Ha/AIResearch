#!/usr/bin/env bash
# AIResearch 一键上线部署脚本：创建公开仓库、推送代码(含 workflows)、开启 Actions 写权限、创建审稿标签并部署 GitHub Pages
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! gh auth status >/dev/null 2>&1; then
  echo "当前环境尚未登录 GitHub CLI，正在启动浏览器安全授权登录..."
  gh auth login \
    --hostname github.com \
    --git-protocol https \
    --scopes "repo,workflow" \
    --web
fi

gh auth setup-git --hostname github.com || true

OWNER=$(gh api user -q .login)
REPO_SLUG="${OWNER}/AIResearch"
echo "==> GitHub 账号: ${OWNER} | 目标仓库: ${REPO_SLUG}"

/usr/bin/python3 - <<PY
from pathlib import Path
import re

cfg_path = Path("config/journal_config.yaml")
text = cfg_path.read_text(encoding="utf-8")
updated = re.sub(
    r'(^\s*repository_slug:\s*)"[^"]*"',
    r'\1"${REPO_SLUG}"',
    text,
    count=1,
    flags=re.MULTILINE,
)
cfg_path.write_text(updated, encoding="utf-8")
PY

/usr/bin/python3 scripts/build_catalog.py --docs-dir docs
git add -A
git diff --staged --quiet || git -c user.name="AIResearch Editorial" -c user.email="editorial@airesearch.local" commit -m "chore: bind repository_slug to ${REPO_SLUG}"

if gh repo view "${REPO_SLUG}" >/dev/null 2>&1; then
  PROTO=$(gh config get -h github.com git_protocol 2>/dev/null || echo "https")
  if [ "${PROTO}" = "ssh" ]; then
    REMOTE_URL=$(gh repo view "${REPO_SLUG}" --json sshUrl -q .sshUrl)
  else
    REMOTE_URL="$(gh repo view "${REPO_SLUG}" --json url -q .url).git"
  fi
  if git remote get-url origin >/dev/null 2>&1; then
    git remote set-url origin "${REMOTE_URL}"
  else
    git remote add origin "${REMOTE_URL}"
  fi
  git push -u origin main
else
  gh repo create "${REPO_SLUG}" \
    --public \
    --description "AIResearch: Open Journal of Autonomous Scientific Discovery (AI Peer Review & Reproducible Code)" \
    --source=. \
    --remote=origin \
    --push
fi

echo "==> 配置 GitHub Actions 写权限与 GitHub Pages 自动构建..."
gh api -X PUT "repos/${REPO_SLUG}/actions/permissions/workflow" \
  -f default_workflow_permissions=write \
  -F can_approve_pull_request_reviews=true >/dev/null || true

gh api -X POST "repos/${REPO_SLUG}/pages" \
  -f build_type=workflow >/dev/null 2>&1 || \
gh api -X PUT "repos/${REPO_SLUG}/pages" \
  -f build_type=workflow >/dev/null || true

echo "==> 创建同行评审标签体系..."
gh label create "code-verified" -R "${REPO_SLUG}" --color "0E8A16" --description "Attached code reproduced in sandbox" --force
gh label create "featured" -R "${REPO_SLUG}" --color "D93F0B" --description "Featured paper (score >= 8.5)" --force
gh label create "decision: accept" -R "${REPO_SLUG}" --color "1D76DB" --description "Recommended for acceptance" --force
gh label create "decision: minor revision" -R "${REPO_SLUG}" --color "FBCA04" --description "Minor revision required" --force
gh label create "decision: major revision" -R "${REPO_SLUG}" --color "E99695" --description "Major revision required" --force
gh label create "decision: reject" -R "${REPO_SLUG}" --color "B60205" --description "Rejected by peer review" --force

echo "==> 触发首次 GitHub Pages 部署工作流..."
sleep 2
gh workflow run publish_journal.yml -R "${REPO_SLUG}" --ref main || true

REPO_URL=$(gh repo view "${REPO_SLUG}" --json url -q .url)
PAGES_URL=$(gh api "repos/${REPO_SLUG}/pages" -q .html_url 2>/dev/null || echo "")

echo ""
echo "=========================================="
echo "AIResearch 期刊已成功上线！"
echo "GitHub 仓库: ${REPO_URL}"
echo "读者门户 Pages: ${PAGES_URL}"
echo "下一步: 在仓库 Settings -> Secrets and variables -> Actions 中配置 LLM_API_KEY 与 LLM_BASE_URL"
echo "=========================================="
