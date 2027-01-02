const { applySecurityHeaders, getJsonBody } = require("../_lib/donation");
const { syncMissingCapturedPayments } = require("../_lib/donationPersist");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const { requireAdminSession } = require("../_lib/adminSession");

function header(req, name) {
  if (!req.headers) return "";
  return String(req.headers[name] || req.headers[name.toLowerCase()] || "").trim();
}

async function authorized(req) {
  const cronSecret = String(process.env.CRON_SECRET || "").trim();
  const authorization = header(req, "authorization");
  if (cronSecret && authorization === `Bearer ${cronSecret}`) return { ok: true };

  const session = await requireAdminSession(req, { csrf: req.method !== "GET" });
  return session;
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({
      error: "This request could not be completed. Please refresh the page and try again.",
    });
  }

  const auth = await authorized(req);
  if (!auth.ok) {
    return res.status(auth.status || 403).json({
      error: auth.error || "This request could not be completed. Please refresh the page and try again.",
    });
  }

  if (!applyRateLimit(req, res, LIMITS.qrSync)) return;

  const body = getJsonBody(req);
  const paymentId = body && typeof body.payment_id === "string" ? body.payment_id.trim() : "";

  try {
    const summary = await syncMissingCapturedPayments({
      count: 100,
      pages: 2,
      paymentIds: paymentId ? [paymentId] : [],
    });
    return res.status(200).json({ ok: true, ...summary });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[razorpay-qr-sync]", err && err.message ? err.message : err);
    return res.status(502).json({ error: "Could not check payments right now. Please try again." });
  }
};
