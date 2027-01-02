const {
  applySecurityHeaders,
  getJsonBody,
  originIsAllowed,
  requestHasBrowserOriginSignal,
} = require("../_lib/donation");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const {
  verifyAdminCredentials,
  createAdminSession,
  requireAdminSession,
  rotateAdminCsrf,
  logoutAdminSession,
  setSessionCookies,
  readCookie,
  SESSION_COOKIE,
} = require("../_lib/adminSession");

const MAX_BODY_BYTES = 2 * 1024;

function loginPassword(body) {
  return String((body && (body.password || body.secret)) || "").trim();
}

function loginUsername(body) {
  return String((body && (body.username || body.admin_username)) || "").trim();
}

function wantsLogout(req, body) {
  const action = String((body && (body.action || body.mode)) || "")
    .trim()
    .toLowerCase();
  return action === "logout" || req.method === "DELETE";
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "POST" && req.method !== "GET" && req.method !== "DELETE") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({
      error: "This request could not be completed. Please refresh the page and try again.",
    });
  }

  // Same-origin GET often omits Origin. If a browser origin signal is present,
  // it must still match the allowlist. POST/DELETE always require a trusted origin.
  if (req.method === "GET") {
    if (requestHasBrowserOriginSignal(req) && !originIsAllowed(req)) {
      return res.status(403).json({
        error: "This request could not be completed. Please refresh the page and try again.",
      });
    }
  } else if (!originIsAllowed(req)) {
    return res.status(403).json({
      error: "This request could not be completed. Please refresh the page and try again.",
    });
  }

  if (!applyRateLimit(req, res, LIMITS.adminReceipt)) return;

  if (req.method === "GET") {
    const session = await requireAdminSession(req, { csrf: false });
    if (!session.ok) {
      return res.status(session.status).json({ error: session.error, ok: false });
    }
    const rotated = await rotateAdminCsrf(req, res);
    if (!rotated.ok) {
      return res.status(rotated.status).json({ error: rotated.error, ok: false });
    }
    return res.status(200).json({
      ok: true,
      username: rotated.username,
      csrfToken: rotated.csrfToken,
    });
  }

  const contentLength = Number(
    (req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0
  );
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "This request is too large. Please try again." });
  }

  const body = getJsonBody(req) || {};
  if (body == null || typeof body !== "object") {
    return res
      .status(400)
      .json({ error: "We could not read your details. Please refresh the page and try again." });
  }

  if (wantsLogout(req, body)) {
    const session = await requireAdminSession(req, { csrf: true });
    if (!session.ok && session.status !== 401) {
      return res.status(session.status).json({ error: session.error });
    }
    await logoutAdminSession(req, res);
    return res.status(200).json({ ok: true });
  }

  const username = loginUsername(body);
  const password = loginPassword(body);
  if (!username || !password) {
    return res.status(400).json({ error: "Invalid username or password." });
  }

  const auth = verifyAdminCredentials(username, password);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const created = await createAdminSession(auth.username, readCookie(req, SESSION_COOKIE));
  if (!created.ok) {
    return res.status(created.status).json({ error: created.error });
  }

  setSessionCookies(res, created.sessionId, created.csrfToken);
  return res.status(200).json({
    ok: true,
    username: created.username,
    csrfToken: created.csrfToken,
  });
};
