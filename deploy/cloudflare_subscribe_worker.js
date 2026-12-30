/**
 * AIResearch Zero-Server Email Subscription & New-Paper Digest Worker (Cloudflare Workers + KV + Resend)
 *
 * Free tier capacity: 100,000 Worker req/day + 100,000 KV reads/day + 3,000 Resend emails/month ($0/mo).
 * Subscriber emails remain 100% private inside Cloudflare KV (never stored in public GitHub).
 *
 * Required Cloudflare Worker bindings / secrets:
 *   - KV Namespace binding : SUBSCRIBERS_KV
 *   - Secret               : RESEND_API_KEY       (from https://resend.com)
 *   - Secret               : SUBSCRIBE_SECRET     (random 32+ char HMAC signing secret)
 *   - Secret               : BROADCAST_SECRET     (Bearer token used by GitHub Actions send_paper_alerts.yml)
 *   - Env var (optional)   : FROM_EMAIL           (e.g. "AIResearch <alerts@yourdomain.com>")
 *   - Env var (optional)   : PORTAL_URL           (default: "https://l1ha.github.io/AIResearch/")
 *
 * After deploying, set `subscriptions.subscribe_api_url` in `config/journal_config.yaml` to this Worker's URL,
 * and add GitHub repository secrets `SUBSCRIBE_BROADCAST_URL` = "<worker-url>/api/broadcast" and
 * `SUBSCRIBE_BROADCAST_SECRET` = "<BROADCAST_SECRET>".
 */

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
const BLOCKED_DOMAINS = new Set([
  "example.com", "example.org", "example.net", "test.com", "localhost", "invalid",
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "yopmail.com",
]);

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function jsonResp(data, status = 200, origin = "*") {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) },
  });
}

function htmlResp(html, status = 200) {
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

async function makeToken(secret, email, action, ttlSec) {
  const payload = JSON.stringify({ e: email, a: action, exp: Math.floor(Date.now() / 1000) + ttlSec });
  const b64 = btoa(payload).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const sig = await hmacHex(secret, b64);
  return `${b64}.${sig}`;
}

async function verifyToken(secret, token, expectedAction) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 2) return { ok: false, error: "Malformed token." };
  const [b64, sig] = parts;
  const expected = await hmacHex(secret, b64);
  if (sig !== expected) return { ok: false, error: "Invalid token signature." };
  try {
    const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
    const data = JSON.parse(atob(norm + "=".repeat((4 - (norm.length % 4)) % 4)));
    if (data.a !== expectedAction) return { ok: false, error: "Token action mismatch." };
    if (expectedAction !== "unsubscribe" && Number(data.exp || 0) < Math.floor(Date.now() / 1000)) {
      return { ok: false, error: "Confirmation link expired." };
    }
    return { ok: true, email: String(data.e || "").toLowerCase() };
  } catch {
    return { ok: false, error: "Corrupted token." };
  }
}

async function sendResend(env, { to, subject, text, html, unsubscribeUrl }) {
  const from = env.FROM_EMAIL || "AIResearch <onboarding@resend.dev>";
  const headers = unsubscribeUrl
    ? { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    : undefined;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, text, html, ...(headers ? { headers } : {}) }),
  });
  return resp.ok;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "*";
    if (request.method === "OPTIONS") return jsonResp({ ok: true }, 200, origin);

    const portalUrl = (env.PORTAL_URL || "https://l1ha.github.io/AIResearch/").replace(/\/$/, "") + "/";
    const workerOrigin = `${url.protocol}//${url.host}`;

    if (url.pathname === "/api/health") {
      return jsonResp({ ok: true, service: "AIResearch Subscribe Worker", endpoints: ["/api/subscribe", "/api/unsubscribe"] }, 200, origin);
    }

    if (url.pathname === "/api/subscribe" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResp({ ok: false, error: "Malformed JSON." }, 400, origin);
      }
      if (String(body.website || "").trim()) {
        return jsonResp({ ok: false, error: "Bot submission rejected." }, 400, origin);
      }
      const email = String(body.email || "").trim().toLowerCase();
      if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
        return jsonResp({ ok: false, error: "Invalid email format." }, 400, origin);
      }
      const domain = email.split("@")[1];
      if (BLOCKED_DOMAINS.has(domain)) {
        return jsonResp({ ok: false, error: `Disposable or placeholder domain '${domain}' is not allowed.` }, 400, origin);
      }

      // Per-IP sliding hourly rate limit (6/hr)
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const rlKey = `rl:${ip}:${Math.floor(Date.now() / 3600000)}`;
      const rlCount = Number((await env.SUBSCRIBERS_KV.get(rlKey)) || 0);
      if (rlCount >= 6) {
        return jsonResp({ ok: false, error: "Rate limit exceeded (max 6 attempts/hour)." }, 429, origin);
      }
      await env.SUBSCRIBERS_KV.put(rlKey, String(rlCount + 1), { expirationTtl: 3700 });

      const disciplines = Array.isArray(body.disciplines) && body.disciplines.length ? body.disciplines.slice(0, 12) : ["ALL"];
      const language = ["zh", "en", "bilingual"].includes(body.language) ? body.language : "bilingual";
      const frequency = ["immediate", "weekly"].includes(body.frequency) ? body.frequency : "immediate";

      const key = `sub:${email}`;
      const existing = await env.SUBSCRIBERS_KV.get(key, { type: "json" });
      const now = new Date().toISOString();
      const alreadyConfirmed = existing && existing.status === "confirmed";
      const record = {
        email,
        status: alreadyConfirmed ? "confirmed" : "pending",
        disciplines,
        language,
        frequency,
        created_at: existing?.created_at || now,
        updated_at: now,
        notified_article_ids: existing?.notified_article_ids || [],
      };
      await env.SUBSCRIBERS_KV.put(key, JSON.stringify(record));

      let confirmationSent = false;
      if (!alreadyConfirmed && env.RESEND_API_KEY) {
        const confirmTok = await makeToken(env.SUBSCRIBE_SECRET, email, "confirm", 86400 * 3);
        const unsubTok = await makeToken(env.SUBSCRIBE_SECRET, email, "unsubscribe", 86400 * 3650);
        const confirmUrl = `${workerOrigin}/api/subscribe/confirm?token=${encodeURIComponent(confirmTok)}`;
        const unsubUrl = `${workerOrigin}/api/unsubscribe?token=${encodeURIComponent(unsubTok)}`;
        confirmationSent = await sendResend(env, {
          to: email,
          subject: "[AIResearch] 请确认订阅最新论文推送 / Confirm Paper Alert Subscription",
          text: `Confirm your AIResearch new-paper alerts: ${confirmUrl}\nUnsubscribe: ${unsubUrl}`,
          html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:24px auto;padding:24px;border:1px solid #e6e0d4;border-radius:10px"><h2>AIResearch — 确认订阅新论文推送</h2><p>点击下方按钮激活订阅，新论文发表时您将收到简洁摘要与链接。</p><p><a href="${esc(confirmUrl)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:600">✓ 确认订阅 / Confirm</a></p><p style="font-size:12px;color:#64748b">随时退订：<a href="${esc(unsubUrl)}">Unsubscribe</a></p></div>`,
          unsubscribeUrl: unsubUrl,
        });
      }
      return jsonResp({ ok: true, status: record.status, confirmation_sent: confirmationSent }, 200, origin);
    }

    if (url.pathname === "/api/subscribe/confirm" && request.method === "GET") {
      const check = await verifyToken(env.SUBSCRIBE_SECRET, url.searchParams.get("token"), "confirm");
      if (!check.ok) return htmlResp(`<h2>⚠️ ${esc(check.error)}</h2>`, 400);
      const key = `sub:${check.email}`;
      const rec = await env.SUBSCRIBERS_KV.get(key, { type: "json" });
      if (!rec) return htmlResp("<h2>⚠️ Subscriber not found.</h2>", 404);
      rec.status = "confirmed";
      rec.confirmed_at = rec.confirmed_at || new Date().toISOString();
      rec.updated_at = new Date().toISOString();
      await env.SUBSCRIBERS_KV.put(key, JSON.stringify(rec));
      return htmlResp(
        `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Confirmed — AIResearch</title></head><body style="font-family:system-ui,sans-serif;max-width:520px;margin:60px auto;padding:24px"><h2>✅ 订阅确认成功 / Subscription Confirmed</h2><p>后续有新论文发表时，您的邮箱将自动收到简要摘要推送。</p><p><a href="${esc(portalUrl)}">← 返回 AIResearch</a></p></body></html>`
      );
    }

    if (url.pathname === "/api/unsubscribe" && (request.method === "GET" || request.method === "POST")) {
      const check = await verifyToken(env.SUBSCRIBE_SECRET, url.searchParams.get("token"), "unsubscribe");
      if (!check.ok) return htmlResp(`<h2>⚠️ ${esc(check.error)}</h2>`, 400);
      const key = `sub:${check.email}`;
      const rec = await env.SUBSCRIBERS_KV.get(key, { type: "json" });
      if (rec) {
        rec.status = "unsubscribed";
        rec.updated_at = new Date().toISOString();
        await env.SUBSCRIBERS_KV.put(key, JSON.stringify(rec));
      }
      return request.method === "POST"
        ? jsonResp({ ok: true, status: "unsubscribed" }, 200, origin)
        : htmlResp(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Unsubscribed — AIResearch</title></head><body style="font-family:system-ui,sans-serif;max-width:520px;margin:60px auto;padding:24px"><h2>✓ 已退订 / Unsubscribed</h2><p>您已成功退订 AIResearch 新论文推送。</p><p><a href="${esc(portalUrl)}">← 返回 AIResearch</a></p></body></html>`);
    }

    if (url.pathname === "/api/broadcast" && request.method === "POST") {
      const auth = request.headers.get("Authorization") || "";
      if (!env.BROADCAST_SECRET || auth !== `Bearer ${env.BROADCAST_SECRET}`) {
        return jsonResp({ ok: false, error: "Unauthorized." }, 401, origin);
      }
      const { papers = [], dry_run = false } = await request.json();
      if (!Array.isArray(papers) || papers.length === 0) {
        return jsonResp({ ok: true, sent: 0, skipped: 0 }, 200, origin);
      }
      const list = await env.SUBSCRIBERS_KV.list({ prefix: "sub:" });
      let sent = 0;
      let skipped = 0;
      for (const k of list.keys) {
        const sub = await env.SUBSCRIBERS_KV.get(k.name, { type: "json" });
        if (!sub || sub.status !== "confirmed") {
          skipped++;
          continue;
        }
        const already = new Set(sub.notified_article_ids || []);
        const wanted = (sub.disciplines || ["ALL"]).map((d) => String(d).toLowerCase());
        const matched = papers.filter((p) => {
          if (!p.article_id || already.has(p.article_id) || p.status === "retracted") return false;
          return wanted.includes("all") || wanted.includes(String(p.discipline || "").toLowerCase());
        });
        if (!matched.length) {
          skipped++;
          continue;
        }
        if (!dry_run && env.RESEND_API_KEY) {
          const unsubTok = await makeToken(env.SUBSCRIBE_SECRET, sub.email, "unsubscribe", 86400 * 3650);
          const unsubUrl = `${workerOrigin}/api/unsubscribe?token=${encodeURIComponent(unsubTok)}`;
          const cards = matched
            .map((p) => {
              const rUrl = `${portalUrl}?paper=${encodeURIComponent(p.article_id)}`;
              return `<div style="border:1px solid #e6e0d4;border-radius:10px;padding:16px;margin-bottom:14px;background:#fff"><div style="font-size:12px;color:#5a6577"><strong>${esc(p.article_id)}</strong> · ${esc(p.discipline)} · ⭐ ${Number(p.overall_score || 0).toFixed(2)}/10</div><h3 style="margin:6px 0"><a href="${esc(rUrl)}" style="color:#111827;text-decoration:none">${esc(p.title)}</a></h3><p style="font-size:13.5px;color:#334155;line-height:1.6">${esc(String(p.abstract || "").slice(0, 320))}</p><a href="${esc(rUrl)}" style="color:#1d4ed8;font-weight:600;text-decoration:none">📖 在线阅读 / Read Online →</a></div>`;
            })
            .join("");
          const subj =
            matched.length === 1
              ? `[AIResearch] 新论文 / New Paper: ${String(matched[0].title || "").slice(0, 68)}`
              : `[AIResearch] 最新发表 ${matched.length} 篇论文 / ${matched.length} New Papers`;
          const ok = await sendResend(env, {
            to: sub.email,
            subject: subj,
            text: matched.map((p) => `[${p.article_id}] ${p.title}\n${portalUrl}?paper=${p.article_id}\n${p.abstract}`).join("\n\n---\n\n") + `\n\nUnsubscribe: ${unsubUrl}`,
            html: `<div style="font-family:system-ui,sans-serif;max-width:620px;margin:20px auto;background:#faf8f4;padding:20px;border-radius:12px"><h2 style="margin-top:0">AIResearch 最新发表论文速览</h2>${cards}<p style="font-size:12px;color:#64748b;text-align:center"><a href="${esc(portalUrl)}">AIResearch Portal</a> · <a href="${esc(unsubUrl)}">一键退订 / Unsubscribe</a></p></div>`,
            unsubscribeUrl: unsubUrl,
          });
          if (ok) {
            sub.notified_article_ids = [...already, ...matched.map((p) => p.article_id)].slice(-500);
            sub.last_notified_at = new Date().toISOString();
            await env.SUBSCRIBERS_KV.put(k.name, JSON.stringify(sub));
            sent++;
          }
        } else {
          sent++;
        }
      }
      return jsonResp({ ok: true, dry_run, sent, skipped }, 200, origin);
    }

    return jsonResp({ ok: false, error: "Not found." }, 404, origin);
  },
};
