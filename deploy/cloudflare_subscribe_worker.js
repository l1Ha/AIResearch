/**
 * AIResearch Zero-Server Email Subscription & New-Paper Digest Worker (Cloudflare Workers + KV + Brevo / Resend)
 *
 * Free tier capacity:
 *   - Cloudflare Workers + KV : 100,000 req/day ($0/mo); subscriber emails stay 100% private in KV.
 *   - Email provider (choose EITHER):
 *       1) Brevo (BREVO_API_KEY)  — 300 emails/day FREE, works with a verified personal/academic email (no custom domain required!)
 *       2) Resend (RESEND_API_KEY) — 3,000 emails/month FREE (requires a verified custom domain for external recipients)
 *
 * Required Cloudflare Worker bindings / secrets (auto-configured by `bash deploy/setup_cloudflare_worker.sh`):
 *   - KV Namespace binding : SUBSCRIBERS_KV
 *   - Secret               : BREVO_API_KEY or RESEND_API_KEY
 *   - Secret               : SUBSCRIBE_SECRET     (random 32+ char HMAC signing secret)
 *   - Secret               : BROADCAST_SECRET     (Bearer token used by GitHub Actions send_paper_alerts.yml)
 *   - Env var              : FROM_EMAIL           (e.g. "AIResearch <alerts@yourdomain.com>" or verified Brevo sender)
 *   - Env var (optional)   : PORTAL_URL           (default: "https://l1ha.github.io/AIResearch/")
 */

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
const BLOCKED_DOMAINS = new Set([
  "example.com", "example.org", "example.net", "test.com", "localhost", "invalid",
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
  "throwawaymail.com", "yopmail.com", "sharklasers.com", "trashmail.com",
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

function parseFromHeader(rawFrom) {
  const s = String(rawFrom || "").trim();
  const m = s.match(/^(.+?)\s*<([^<>@\s]+@[^<>@\s]+)>$/);
  if (m) return { name: m[1].replace(/^["']|["']$/g, "").trim() || "AIResearch", email: m[2].trim() };
  if (EMAIL_RE.test(s)) return { name: "AIResearch", email: s };
  return { name: "AIResearch", email: "onboarding@resend.dev" };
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

async function sendTransactionalEmail(env, { to, subject, text, html, unsubscribeUrl }) {
  const headers = unsubscribeUrl
    ? { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    : undefined;

  // Provider 1: Brevo (works FREE without buying a custom domain — 300 emails/day)
  if (env.BREVO_API_KEY) {
    const sender = parseFromHeader(env.FROM_EMAIL);
    const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender,
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
        ...(headers ? { headers } : {}),
      }),
    });
    if (resp.ok) return { ok: true, provider: "brevo" };
    const errTxt = await resp.text().catch(() => "");
    return { ok: false, provider: "brevo", error: `HTTP ${resp.status}: ${errTxt.slice(0, 180)}` };
  }

  // Provider 2: Resend (3,000 emails/month free; requires verified custom domain for external recipients)
  if (env.RESEND_API_KEY) {
    const from = env.FROM_EMAIL || "AIResearch <onboarding@resend.dev>";
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text, html, ...(headers ? { headers } : {}) }),
    });
    if (resp.ok) return { ok: true, provider: "resend" };
    const errTxt = await resp.text().catch(() => "");
    return { ok: false, provider: "resend", error: `HTTP ${resp.status}: ${errTxt.slice(0, 180)}` };
  }

  return { ok: false, provider: "none", error: "No email provider secret configured (set BREVO_API_KEY or RESEND_API_KEY)." };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "*";
    if (request.method === "OPTIONS") return jsonResp({ ok: true }, 200, origin);

    const portalUrl = (env.PORTAL_URL || "https://l1ha.github.io/AIResearch/").replace(/\/$/, "") + "/";
    const workerOrigin = `${url.protocol}//${url.host}`;

    if (url.pathname === "/api/health") {
      const provider = env.BREVO_API_KEY ? "brevo" : env.RESEND_API_KEY ? "resend" : "unconfigured";
      return jsonResp(
        {
          ok: true,
          service: "AIResearch Subscribe Worker",
          mailer_provider: provider,
          endpoints: ["/api/subscribe", "/api/subscribe/confirm", "/api/unsubscribe"],
        },
        200,
        origin
      );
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
      const hasMailer = Boolean(env.BREVO_API_KEY || env.RESEND_API_KEY);
      const record = {
        email,
        status: alreadyConfirmed || !hasMailer ? "confirmed" : "pending",
        disciplines,
        language,
        frequency,
        created_at: existing?.created_at || now,
        updated_at: now,
        notified_article_ids: existing?.notified_article_ids || [],
      };
      await env.SUBSCRIBERS_KV.put(key, JSON.stringify(record));

      let confirmationSent = false;
      let mailError = "";
      if (!alreadyConfirmed && hasMailer) {
        const confirmTok = await makeToken(env.SUBSCRIBE_SECRET, email, "confirm", 86400 * 3);
        const unsubTok = await makeToken(env.SUBSCRIBE_SECRET, email, "unsubscribe", 86400 * 3650);
        const confirmUrl = `${workerOrigin}/api/subscribe/confirm?token=${encodeURIComponent(confirmTok)}`;
        const unsubUrl = `${workerOrigin}/api/unsubscribe?token=${encodeURIComponent(unsubTok)}`;
        const mailRes = await sendTransactionalEmail(env, {
          to: email,
          subject: "[AIResearch] 请确认订阅最新论文推送 / Confirm Paper Alert Subscription",
          text: `感谢订阅 AIResearch！请点击确认：${confirmUrl}\nThank you for subscribing to AIResearch! Confirm: ${confirmUrl}\nUnsubscribe: ${unsubUrl}`,
          html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:580px;margin:24px auto;background:#fff;border:1px solid #e6e0d4;border-radius:12px;overflow:hidden"><div style="background:#0f2342;color:#fff;padding:20px 24px"><div style="font-size:11px;letter-spacing:0.12em;opacity:0.8">OPEN SCIENTIFIC JOURNAL · PAPER ALERTS</div><h2 style="margin:6px 0 0;font-family:Georgia,serif">AIResearch</h2></div><div style="padding:24px"><p style="margin:0 0 12px;font-size:15px;line-height:1.6">感谢订阅 <strong>AIResearch</strong> 最新论文简要推送！点击下方按钮确认邮箱即可生效：</p><p style="margin:0 0 20px;font-size:14px;color:#4a5568">Click below to confirm your email and receive concise digests of newly published papers:</p><p style="margin:0 0 22px"><a href="${esc(confirmUrl)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">✓ 确认订阅 / Confirm Subscription</a></p><p style="font-size:12px;color:#64748b">随时一键退订 / Unsubscribe anytime: <a href="${esc(unsubUrl)}" style="color:#64748b">${esc(unsubUrl)}</a></p></div></div>`,
          unsubscribeUrl: unsubUrl,
        });
        confirmationSent = mailRes.ok;
        if (!mailRes.ok) mailError = mailRes.error || "Failed to send confirmation email.";
      }
      if (!alreadyConfirmed && hasMailer && !confirmationSent) {
        return jsonResp({ ok: false, error: `Email delivery error (${mailError}). Please verify sender settings.` }, 502, origin);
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
        `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Confirmed — AIResearch</title></head><body style="font-family:system-ui,sans-serif;max-width:540px;margin:60px auto;padding:24px;background:#faf8f4;color:#18202c"><div style="background:#fff;border:1px solid #e6e0d4;border-radius:12px;padding:28px"><h2 style="margin-top:0;color:#15803d">✅ 订阅确认成功 / Subscription Confirmed</h2><p>您的邮箱已激活 AIResearch 最新论文推送，后续有新论文正式发表时将收到简洁摘要与阅读直链。</p><p style="color:#4a5568">Your email is now active for AIResearch new-paper briefings.</p><p><a href="${esc(portalUrl)}" style="color:#1d4ed8;font-weight:600">← 返回 AIResearch / Back to Journal</a></p></div></body></html>`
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
        : htmlResp(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Unsubscribed — AIResearch</title></head><body style="font-family:system-ui,sans-serif;max-width:540px;margin:60px auto;padding:24px;background:#faf8f4;color:#18202c"><div style="background:#fff;border:1px solid #e6e0d4;border-radius:12px;padding:28px"><h2 style="margin-top:0">✓ 已退订 / Unsubscribed</h2><p>您已成功退订 AIResearch 论文邮件推送。</p><p><a href="${esc(portalUrl)}" style="color:#1d4ed8;font-weight:600">← 返回 AIResearch</a></p></div></body></html>`);
    }

    if (url.pathname === "/api/broadcast" && request.method === "POST") {
      const auth = request.headers.get("Authorization") || "";
      if (!env.BROADCAST_SECRET || auth !== `Bearer ${env.BROADCAST_SECRET}`) {
        return jsonResp({ ok: false, error: "Unauthorized." }, 401, origin);
      }
      const { papers = [], dry_run = false } = await request.json();
      if (!Array.isArray(papers) || papers.length === 0) {
        return jsonResp({ ok: true, sent: 0, skipped: 0, failed: 0 }, 200, origin);
      }
      const list = await env.SUBSCRIBERS_KV.list({ prefix: "sub:" });
      let sent = 0;
      let skipped = 0;
      let failed = 0;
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
        if (!dry_run && (env.BREVO_API_KEY || env.RESEND_API_KEY)) {
          const unsubTok = await makeToken(env.SUBSCRIBE_SECRET, sub.email, "unsubscribe", 86400 * 3650);
          const unsubUrl = `${workerOrigin}/api/unsubscribe?token=${encodeURIComponent(unsubTok)}`;
          const cards = matched
            .map((p) => {
              const rUrl = `${portalUrl}?paper=${encodeURIComponent(p.article_id)}`;
              const aUrl = `${portalUrl}papers/${encodeURIComponent(p.article_id)}/index.html`;
              const authors = (p.authors || []).map((a) => a.name).filter(Boolean).join(", ");
              const abs = String(p.abstract || "");
              const shortAbs = abs.length > 320 ? `${abs.slice(0, 319).trim()}…` : abs;
              return `<div style="border:1px solid #e6e0d4;border-radius:10px;padding:18px;margin-bottom:14px;background:#fff"><div style="font-size:12px;color:#5a6577"><strong>${esc(p.article_id)}</strong> · <span style="color:#1d4ed8;font-weight:600">${esc(p.discipline)}</span> · ${esc(p.published_date || "")} · ⭐ ${Number(p.overall_score || 0).toFixed(2)}/10</div><h3 style="margin:6px 0 4px;font-family:Georgia,serif"><a href="${esc(rUrl)}" style="color:#111827;text-decoration:none">${esc(p.title)}</a></h3><div style="font-size:12.5px;color:#4a5568;margin-bottom:8px">${esc(authors)}</div><p style="font-size:13.5px;color:#334155;line-height:1.6;margin:0 0 12px">${esc(shortAbs)}</p><a href="${esc(rUrl)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:7px 14px;border-radius:6px;text-decoration:none;font-size:13px;font-weight:600;margin-right:8px">📖 在线阅读 / Read</a><a href="${esc(aUrl)}" style="display:inline-block;border:1px solid #d4cfc3;color:#18202c;padding:6px 12px;border-radius:6px;text-decoration:none;font-size:12.5px">🎓 Archive</a></div>`;
            })
            .join("");
          const subj =
            matched.length === 1
              ? `[AIResearch] 新论文 / New Paper: ${String(matched[0].title || "").slice(0, 68)}`
              : `[AIResearch] 最新发表 ${matched.length} 篇论文 / ${matched.length} New Papers`;
          const res = await sendTransactionalEmail(env, {
            to: sub.email,
            subject: subj,
            text:
              matched.map((p) => `[${p.article_id}] ${p.title}\n${portalUrl}?paper=${p.article_id}\n${p.abstract}`).join("\n\n---\n\n") +
              `\n\nUnsubscribe: ${unsubUrl}`,
            html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:640px;margin:20px auto;background:#f5f1e8;border:1px solid #e6e0d4;border-radius:12px;overflow:hidden"><div style="background:#0f2342;color:#fff;padding:20px 24px"><div style="font-size:11px;letter-spacing:0.12em;opacity:0.8">OPEN SCIENTIFIC JOURNAL · NEW PAPER BRIEFING</div><h2 style="margin:6px 0 0;font-family:Georgia,serif">AIResearch 最新发表论文速览</h2></div><div style="padding:20px">${cards}<p style="font-size:12px;color:#64748b;text-align:center;margin:8px 0 0"><a href="${esc(portalUrl)}" style="color:#1d4ed8">AIResearch Portal</a> · <a href="${esc(portalUrl)}feed.xml" style="color:#64748b">Atom RSS</a> · <a href="${esc(unsubUrl)}" style="color:#64748b">一键退订 / Unsubscribe</a></p></div></div>`,
            unsubscribeUrl: unsubUrl,
          });
          if (res.ok) {
            sub.notified_article_ids = [...already, ...matched.map((p) => p.article_id)].slice(-500);
            sub.last_notified_at = new Date().toISOString();
            await env.SUBSCRIBERS_KV.put(k.name, JSON.stringify(sub));
            sent++;
          } else {
            failed++;
          }
        } else {
          sent++;
        }
      }
      return jsonResp({ ok: failed === 0, dry_run, sent, skipped, failed }, 200, origin);
    }

    return jsonResp({ ok: false, error: "Not found." }, 404, origin);
  },
};
