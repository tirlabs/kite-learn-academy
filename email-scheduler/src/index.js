// KiteLearn dedicated learner email scheduler.
// Runs independently from the Cloudflare Pages website Worker.
export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runEngagementEmailJob(env));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/__test-email") {
      return new Response("Not found", { status: 404 });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    const suppliedSecret = request.headers.get("X-KiteLearn-Test-Secret") || "";
    if (!env.EMAIL_TEST_SECRET || suppliedSecret !== env.EMAIL_TEST_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (!env.DB || !env.RESEND_API_KEY || !env.APP_BASE_URL || !env.EMAIL_TEST_RECIPIENT) {
      return Response.json({ ok: false, error: "Test configuration is incomplete." }, { status: 503 });
    }

    try {
      const recipient = String(env.EMAIL_TEST_RECIPIENT).trim().toLowerCase();
      const user = await env.DB.prepare(`
        SELECT id, name, email
        FROM users
        WHERE lower(email) = ?
          AND status = 'active'
          AND role = 'student'
          AND email_verified = 1
          AND email_learning_opt_in = 1
        LIMIT 1
      `).bind(recipient).first();

      if (!user) {
        return Response.json({
          ok: false,
          error: "The configured test recipient is not an active, verified, opted-in student."
        }, { status: 404 });
      }

      const result = await sendEngagementEmail(
        env,
        user,
        "weekly-insight",
        getLearningInsight(new Date()),
        new Date(),
        "[TEST] "
      );

      return Response.json({
        ok: result.ok,
        status: result.status,
        message: result.ok ? "Test email accepted by Resend." : "Resend did not accept the test email."
      }, { status: result.ok ? 200 : 502 });
    } catch (error) {
      console.error("KiteLearn test email failed:", error);
      return Response.json({ ok: false, error: "Test email failed. Check Worker logs." }, { status: 500 });
    }
  }
};

const encoder = new TextEncoder();

function generateSecureToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>\"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;", "'": "&#39;"
  })[character]);
}

// ============================================================
// LEARNER EMAIL ENGAGEMENT
// ============================================================

const ENGAGEMENT_DAILY_LIMIT = 20; // Reserve the rest of Resend's 100/day allowance for auth and operational mail.
const ENGAGEMENT_MIN_GAP_DAYS = 7;
const ENGAGEMENT_FROM = "KiteLearn <accounts@mail.kitelearn.in>";

function getIsoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-${String(week).padStart(2, "0")}`;
}

function getLearningInsight(date) {
  const insights = [
    {
      subject: "KiteLearn concept: What owning a share really means",
      title: "A share is a small piece of ownership",
      body: "When you buy a share, you own a small part of that company. Your return is not guaranteed: the value can rise or fall as the business and market conditions change.",
      takeaway: "Before considering a share, understand the business behind it - not just its price.",
      lesson: "What is a Share?",
      lessonPath: "/?lesson=l10"
    },
    {
      subject: "KiteLearn concept: Market orders and limit orders",
      title: "The price you see is not always the price you get",
      body: "A market order prioritises execution at the best available prices. A limit order sets the maximum price you are willing to pay when buying, or the minimum you are willing to accept when selling. A limit order may not execute.",
      takeaway: "Know the difference between controlling execution and controlling price.",
      lesson: "Market Order and Limit Order",
      lessonPath: "/?lesson=l25"
    },
    {
      subject: "KiteLearn concept: Why diversification matters",
      title: "Avoid putting all your eggs in one basket",
      body: "Diversification means spreading investments across different assets or businesses. It can reduce the impact of one holding performing poorly, but it cannot eliminate market risk or guarantee a profit.",
      takeaway: "Diversification manages concentration risk; it does not remove risk.",
      lesson: "Diversification",
      lessonPath: "/?lesson=l82"
    },
    {
      subject: "KiteLearn concept: Understand volatility",
      title: "Volatility describes how much prices move",
      body: "A volatile share can experience larger or more frequent price changes. Volatility describes movement; it does not by itself tell you whether an investment is good or bad.",
      takeaway: "Understand the risk you are taking before deciding whether it suits your goals.",
      lesson: "Volatility",
      lessonPath: "/?lesson=l40"
    }
  ];
  const weekNumber = Math.floor(date.getTime() / (7 * 86400000));
  return insights[((weekNumber % insights.length) + insights.length) % insights.length];
}

function buildEngagementEmail(user, type, insight, unsubscribeUrl, appBaseUrl) {
  const firstName = String((user.name || "learner").split(/\s+/)[0]);
  const safe = value => escapeHtml(String(value ?? ""));
  const safeTitle = safe(insight.title);
  const safeBody = safe(insight.body);
  const safeTakeaway = safe(insight.takeaway);
  const safeLesson = safe(insight.lesson);
  const lessonUrl = new URL(insight.lessonPath, appBaseUrl).toString();
  let subject = insight.subject;
  let intro = `Hello ${firstName}, here is one useful idea from your KiteLearn learning path.`;
  if (type.startsWith("return-")) {
    const days = type === "return-7d" ? "about a week" : type === "return-14d" ? "a couple of weeks" : "some time";
    subject = type === "return-7d" ? "Your KiteLearn learning journey is ready when you are" : type === "return-14d" ? "A small step can restart your learning" : "Your KiteLearn learning path is still here";
    intro = `Hello ${firstName}, it has been ${days} since your last learning activity. There is no pressure to rush - your progress is saved, and you can continue whenever it suits you.`;
  }
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#F4F7FB;font-family:Arial,Helvetica,sans-serif;color:#14213D"><div style="max-width:600px;margin:0 auto;padding:28px 16px"><div style="background:#FFFFFF;border:1px solid #E5EAF2;border-radius:14px;overflow:hidden"><div style="padding:24px 28px;border-bottom:1px solid #E5EAF2"><div style="font-size:18px;font-weight:700;letter-spacing:1.5px;color:#2563EB">KITELEARN</div><div style="margin-top:5px;font-size:12px;color:#64748B">A Personal Tutor for the Stock Market</div></div><div style="padding:28px"><p style="margin:0 0 22px;color:#334155;font-size:15px;line-height:1.7">${safe(intro)}</p><div style="background:#F1F5FB;border-radius:12px;padding:22px;margin:20px 0"><div style="font-size:11px;font-weight:700;color:#52627A;text-transform:uppercase;letter-spacing:1px">A concept worth knowing</div><h1 style="margin:10px 0 12px;font-size:22px;line-height:1.35">${safeTitle}</h1><p style="margin:0;color:#334155;font-size:15px;line-height:1.7">${safeBody}</p><p style="margin:16px 0 0;color:#14213D;font-size:14px;line-height:1.6"><strong>Remember:</strong> ${safeTakeaway}</p></div><p style="margin:24px 0"><a href="${safe(lessonUrl)}" style="display:inline-block;background:#2563EB;color:#FFFFFF;text-decoration:none;font-weight:600;padding:13px 20px;border-radius:8px">Continue learning: ${safeLesson}</a></p><p style="margin:28px 0 0;color:#334155;font-size:15px;line-height:1.6">Learn at your own pace,<br><strong>Team KiteLearn</strong></p></div></div><div style="padding:18px 12px;text-align:center;color:#64748B;font-size:12px;line-height:1.7">KiteLearn - A Personal Tutor for the Stock Market.<br>Educational information only; not investment advice.<br>You are receiving this because you opted in to KiteLearn learning emails. <a href="${safe(unsubscribeUrl)}" style="color:#475569">Unsubscribe</a>.</div></div></body></html>`;
  const text = `KITELEARN\nA Personal Tutor for the Stock Market\n\n${intro}\n\n${insight.title}\n${insight.body}\n\nRemember: ${insight.takeaway}\n\nContinue learning: ${insight.lesson}\n${lessonUrl}\n\nLearn at your own pace,\nTeam KiteLearn\n\nEducational information only; not investment advice.\nYou are receiving this because you opted in to KiteLearn learning emails.\nUnsubscribe: ${unsubscribeUrl}`;
  return { subject, html, text };
}

async function sendEngagementEmail(env, user, type, insight, now, subjectPrefix = "") {
  const appBase = new URL(env.APP_BASE_URL);
  const unsubscribeToken = generateSecureToken();
  const unsubscribeHash = await hashToken(unsubscribeToken);
  // Keep a distinct hash for each sent email so unsubscribe links in older messages remain valid.
  await env.DB.prepare(`
    INSERT INTO email_unsubscribe_tokens (token_hash, user_id, updated_at)
    VALUES (?, ?, ?)
  `).bind(unsubscribeHash, user.id, now.toISOString()).run();

  const unsubscribeUrl = new URL("/email-preferences.html", appBase);
  unsubscribeUrl.searchParams.set("token", unsubscribeToken);
  const content = buildEngagementEmail(user, type, insight, unsubscribeUrl.toString(), appBase);

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: ENGAGEMENT_FROM,
        to: [user.email],
        subject: `${subjectPrefix}${content.subject}`,
        html: content.html,
        text: content.text
      })
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      await env.DB.prepare(
        "DELETE FROM email_unsubscribe_tokens WHERE token_hash = ?"
      ).bind(unsubscribeHash).run();
    }

    return { ok: response.ok, status: response.status, id: result.id || null };
  } catch (error) {
    console.error("Engagement email delivery failed:", error);
    try {
      await env.DB.prepare(
        "DELETE FROM email_unsubscribe_tokens WHERE token_hash = ?"
      ).bind(unsubscribeHash).run();
    } catch (cleanupError) {
      console.error("Failed to clean up unused unsubscribe token:", cleanupError);
    }
    return { ok: false, status: 0 };
  }
}

async function runEngagementEmailJob(env) {
  if (!env.DB || !env.RESEND_API_KEY || !env.APP_BASE_URL) {
    console.error("Engagement email job skipped: missing DB, RESEND_API_KEY or APP_BASE_URL.");
    return;
  }
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const dailySent = await env.DB.prepare(`
    SELECT COUNT(*) AS total FROM email_notification_log WHERE sent_at >= ?
  `).bind(todayStart).first();
  let remaining = Math.max(0, ENGAGEMENT_DAILY_LIMIT - Number(dailySent?.total || 0));
  if (!remaining) return;

  const users = await env.DB.prepare(`
    SELECT u.id, u.name, u.email, u.created_at,
      COALESCE((SELECT MAX(lp.last_accessed_at) FROM lesson_progress lp WHERE lp.user_id = u.id), '') AS last_lesson_at,
      COALESCE((SELECT MAX(qa.attempted_at) FROM quiz_attempts qa WHERE qa.user_id = u.id), '') AS last_quiz_at,
      (SELECT lp.lesson_id FROM lesson_progress lp WHERE lp.user_id = u.id ORDER BY lp.last_accessed_at DESC LIMIT 1) AS last_lesson_id,
      (SELECT COUNT(*) FROM lesson_progress lp WHERE lp.user_id = u.id AND lp.status = 'completed') AS lessons_completed
    FROM users u
    WHERE u.status = 'active' AND u.role = 'student'
      AND u.email_verified = 1 AND u.email_learning_opt_in = 1
    ORDER BY u.created_at ASC
    LIMIT 500
  `).all();
  const rows = users.results || [];
  const weekKey = getIsoWeekKey(now);
  const insight = getLearningInsight(now);

  for (const user of rows) {
    if (remaining <= 0) break;
    const activity = [user.last_lesson_at, user.last_quiz_at].filter(Boolean).sort().pop() || user.created_at;
    const inactiveDays = Math.floor((now.getTime() - new Date(activity).getTime()) / 86400000);
    const lastSent = await env.DB.prepare(`
      SELECT sent_at FROM email_notification_log WHERE user_id = ? ORDER BY sent_at DESC LIMIT 1
    `).bind(user.id).first();
    if (lastSent?.sent_at && now.getTime() - new Date(lastSent.sent_at).getTime() < ENGAGEMENT_MIN_GAP_DAYS * 86400000) continue;

    let notificationKey = "";
    let type = "";
    if (inactiveDays >= 30) { type = "return-30d"; notificationKey = `${type}`; }
    else if (inactiveDays >= 14) { type = "return-14d"; notificationKey = `${type}`; }
    else if (inactiveDays >= 8) { type = "return-7d"; notificationKey = `${type}`; }
    else if (inactiveDays <= 7 && (user.last_lesson_at || user.last_quiz_at)) {
      type = "weekly-insight";
      notificationKey = `weekly-insight-${weekKey}`;
    } else continue;

    const alreadySent = await env.DB.prepare(`
      SELECT 1 AS present FROM email_notification_log WHERE user_id = ? AND notification_key = ? LIMIT 1
    `).bind(user.id, notificationKey).first();
    if (alreadySent) continue;

    const sent = await sendEngagementEmail(env, user, type, insight, now);
    if (!sent.ok) {
      if (!sent.skipped) console.error("Engagement email not sent for user", user.id, sent.status);
      continue;
    }
    await env.DB.prepare(`
      INSERT OR IGNORE INTO email_notification_log (id, user_id, notification_key, notification_type, sent_at, resend_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), user.id, notificationKey, type, now.toISOString(), sent.id).run();
    remaining--;
  }
}
