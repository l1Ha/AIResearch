#!/usr/bin/env bash
# Turnkey 1-command deployment for AIResearch Zero-Server Email Alerts (Cloudflare Workers + KV + Brevo / Resend)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEPLOY_DIR="$REPO_ROOT/deploy"
WRANGLER_TOML="$DEPLOY_DIR/wrangler.toml"
CONFIG_YAML="$REPO_ROOT/config/journal_config.yaml"

echo "============================================================"
echo " AIResearch — 方案 A：Cloudflare Workers 零服务器邮件订阅部署"
echo "============================================================"

command -v npx >/dev/null 2>&1 || { echo "❌ 未检测到 npx (Node.js)，请先安装 Node.js >= 18。"; exit 1; }
command -v openssl >/dev/null 2>&1 || { echo "❌ 未检测到 openssl。"; exit 1; }

# 1. Authenticate with Cloudflare via OAuth browser flow if not already logged in
if ! npx --yes wrangler whoami >/dev/null 2>&1; then
  echo "→ 正在打开浏览器登录 Cloudflare（免费账号即可）..."
  npx --yes wrangler login
fi

# 2. Ensure SUBSCRIBERS_KV namespace exists and write its ID into deploy/wrangler.toml
if grep -q 'REPLACE_WITH_KV_NAMESPACE_ID' "$WRANGLER_TOML"; then
  echo "→ 正在创建私有 Cloudflare KV 命名空间 SUBSCRIBERS_KV..."
  KV_OUT=$(cd "$DEPLOY_DIR" && npx --yes wrangler kv namespace create SUBSCRIBERS_KV 2>&1 || true)
  echo "$KV_OUT"
  KV_ID=$(printf '%s\n' "$KV_OUT" | sed -n 's/.*id *= *"\([a-f0-9]\{32\}\)".*/\1/p' | head -n 1)
  if [ -z "$KV_ID" ]; then
    KV_LIST=$(cd "$DEPLOY_DIR" && npx --yes wrangler kv namespace list 2>/dev/null || true)
    KV_ID=$(python3 -c '
import json, sys
try:
    arr = json.loads(sys.argv[1])
    for item in arr:
        if "SUBSCRIBERS_KV" in str(item.get("title", "")):
            print(item.get("id", ""))
            break
except Exception:
    pass
' "$KV_LIST")
  fi
  if [ -z "$KV_ID" ]; then
    echo "❌ 未能自动提取 KV Namespace ID，请手动将 ID 填入 deploy/wrangler.toml 后重试。"
    exit 1
  fi
  python3 -c '
import pathlib, sys
p = pathlib.Path(sys.argv[1])
p.write_text(p.read_text(encoding="utf-8").replace("REPLACE_WITH_KV_NAMESPACE_ID", sys.argv[2]), encoding="utf-8")
' "$WRANGLER_TOML" "$KV_ID"
  echo "✓ 已写入 SUBSCRIBERS_KV id=$KV_ID"
fi

# 3. Choose email delivery provider (Brevo requires NO custom domain; Resend requires verified domain)
echo ""
echo "请选择免费发信服务（推荐 Brevo：无需购买域名，每日 300 封免费）："
echo "  1) Brevo  (免费 300 封/天，支持验证个人/学校邮箱直接发信 — https://app.brevo.com)"
echo "  2) Resend (免费 3000 封/月，需自有域名 DNS 验证 — https://resend.com)"
read -r -p "输入选项 [1/2，默认 1]: " PROVIDER_CHOICE
PROVIDER_CHOICE="${PROVIDER_CHOICE:-1}"

if [ "$PROVIDER_CHOICE" = "2" ]; then
  read -r -s -p "请输入 Resend API Key (re_...): " MAIL_API_KEY
  echo ""
  MAIL_SECRET_NAME="RESEND_API_KEY"
  read -r -p "请输入已验证发件人 (例如 AIResearch <alerts@yourdomain.com>): " FROM_EMAIL
else
  read -r -s -p "请输入 Brevo API Key (xkeysib-...): " MAIL_API_KEY
  echo ""
  MAIL_SECRET_NAME="BREVO_API_KEY"
  read -r -p "请输入在 Brevo 验证过的发件人邮箱 (默认 AIResearch <lih_ao@outlook.com>): " FROM_EMAIL
  FROM_EMAIL="${FROM_EMAIL:-AIResearch <lih_ao@outlook.com>}"
fi

if [ -z "$MAIL_API_KEY" ]; then
  echo "❌ API Key 不能为空。"
  exit 1
fi

python3 -c '
import pathlib, re, sys
p = pathlib.Path(sys.argv[1])
txt = p.read_text(encoding="utf-8")
txt = re.sub(r"^FROM_EMAIL\s*=.*$", f"FROM_EMAIL = \"{sys.argv[2]}\"", txt, flags=re.M)
p.write_text(txt, encoding="utf-8")
' "$WRANGLER_TOML" "$FROM_EMAIL"

# 4. Generate cryptographic signing & broadcast secrets
SUBSCRIBE_SECRET="$(openssl rand -hex 32)"
BROADCAST_SECRET="$(openssl rand -hex 32)"

echo "→ 正在部署 Cloudflare Worker 并上传加密密钥..."
(
  cd "$DEPLOY_DIR"
  DEPLOY_OUT=$(npx --yes wrangler deploy 2>&1)
  echo "$DEPLOY_OUT"
  printf '%s' "$MAIL_API_KEY"     | npx --yes wrangler secret put "$MAIL_SECRET_NAME" >/dev/null
  printf '%s' "$SUBSCRIBE_SECRET" | npx --yes wrangler secret put SUBSCRIBE_SECRET >/dev/null
  printf '%s' "$BROADCAST_SECRET" | npx --yes wrangler secret put BROADCAST_SECRET >/dev/null
  WORKER_URL=$(printf '%s\n' "$DEPLOY_OUT" | grep -Eo 'https://[a-zA-Z0-9._-]+\.workers\.dev' | head -n 1 || true)
  printf '%s' "$WORKER_URL" > /tmp/airesearch_worker_url.txt
)

WORKER_URL="$(cat /tmp/airesearch_worker_url.txt || true)"
rm -f /tmp/airesearch_worker_url.txt
if [ -z "$WORKER_URL" ]; then
  read -r -p "请输入上方输出的 Worker URL (https://airesearch-subscribe.<子域>.workers.dev): " WORKER_URL
fi
WORKER_URL="${WORKER_URL%/}"

# 5. Wire Worker URL into config/journal_config.yaml and rebuild portal catalog
echo "→ 正在将 $WORKER_URL 写入 config/journal_config.yaml 并重建目录..."
python3 -c '
import pathlib, re, sys
p = pathlib.Path(sys.argv[1])
txt = p.read_text(encoding="utf-8")
txt = re.sub(r"^(\s*subscribe_api_url:\s*).*$", f"\\1\"{sys.argv[2]}\"", txt, flags=re.M)
p.write_text(txt, encoding="utf-8")
' "$CONFIG_YAML" "$WORKER_URL"

(cd "$REPO_ROOT" && python3 scripts/build_catalog.py --docs-dir docs)

# 6. Configure GitHub Actions Secrets so new papers automatically trigger email broadcasts
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  echo "→ 正在向 GitHub 仓库 l1Ha/AIResearch 写入自动推送 Secrets..."
  printf '%s' "${WORKER_URL}/api/broadcast" | gh secret set SUBSCRIBE_BROADCAST_URL -R l1Ha/AIResearch
  printf '%s' "$BROADCAST_SECRET"           | gh secret set SUBSCRIBE_BROADCAST_SECRET -R l1Ha/AIResearch
  echo "✓ 已写入 SUBSCRIBE_BROADCAST_URL 与 SUBSCRIBE_BROADCAST_SECRET"
else
  echo "⚠️ 未检测到已登录的 gh CLI，请手动在 GitHub Secrets 配置："
  echo "   SUBSCRIBE_BROADCAST_URL    = ${WORKER_URL}/api/broadcast"
  echo "   SUBSCRIBE_BROADCAST_SECRET = ${BROADCAST_SECRET}"
fi

# 7. Health check
echo "→ 正在验证 Worker 健康状态: ${WORKER_URL}/api/health"
curl -sS "${WORKER_URL}/api/health" && echo ""
echo ""
echo "✅ 部署完成！最后执行以下命令推送配置到 GitHub Pages 即可全面生效："
echo "   git add config/journal_config.yaml deploy/wrangler.toml docs/"
echo "   git commit -m 'chore: enable live Cloudflare Worker email subscriptions'"
echo "   git push origin main"
