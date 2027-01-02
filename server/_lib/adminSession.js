const crypto = require("crypto");
const { isProduction, originIsAllowed } = require("./donation");
const { isStoreConfigured } = require("./donationRecord");

const SESSION_COOKIE = "aadar_admin_session";
const CSRF_COOKIE = "aadar_admin_csrf";
const CSRF_HEADER = "x-admin-csrf";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const SESSION_MAX_AGE_SEC = Math.floor(SESSION_TTL_MS / 1000);

function hashValue(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex");
}

function safeEqual(left, right) {
  const a = Buffer.from(hashValue(left), "utf8");
  const b = Buffer.from(hashValue(right), "utf8");
  return crypto.timingSafeEqual(a, b);
}

function randomToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function adminCredentialsConfigured() {
  return Boolean(
    String(process.env.ADMIN_RECEIPT_USERNAME || "").trim() &&
      String(process.env.ADMIN_RECEIPT_SECRET || "").trim()
  );
}

function verifyAdminCredentials(username, password) {
  const configuredUsername = String(process.env.ADMIN_RECEIPT_USERNAME || "").trim();
  const configuredSecret = String(process.env.ADMIN_RECEIPT_SECRET || "").trim();
  if (!configuredUsername || !configuredSecret) {
    return { ok: false, status: 503, error: "Admin login is not available right now." };
  }
  const userOk = safeEqual(String(username || "").trim(), configuredUsername);
  const passOk = safeEqual(String(password || "").trim(), configuredSecret);
  if (!userOk || !passOk) {
    return { ok: false, status: 403, error: "Invalid username or password." };
  }
  return { ok: true, username: configuredUsername };
}

function parseCookies(req) {
  const header = String((req && req.headers && (req.headers.cookie || req.headers.Cookie)) || "");
  const out = {};
  header.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) return;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  });
  return out;
}

function readCookie(req, name) {
  return String(parseCookies(req)[name] || "").trim();
}

function serializeCookie(name, value, { httpOnly, maxAge } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "SameSite=Lax"];
  parts.push(`Max-Age=${Number.isFinite(maxAge) ? maxAge : SESSION_MAX_AGE_SEC}`);
  if (httpOnly) parts.push("HttpOnly");
  if (isProduction()) parts.push("Secure");
  return parts.join("; ");
}

function appendCookies(res, cookies) {
  const next = Array.isArray(cookies) ? cookies : [cookies];
  if (typeof res.getHeader === "function") {
    const prev = res.getHeader("Set-Cookie");
    res.setHeader("Set-Cookie", prev ? [].concat(prev, next) : next);
    return;
  }
  res.setHeader("Set-Cookie", next);
}

function setSessionCookies(res, sessionId, csrfToken) {
  appendCookies(res, [
    serializeCookie(SESSION_COOKIE, sessionId, { httpOnly: true }),
    serializeCookie(CSRF_COOKIE, csrfToken, { httpOnly: false }),
  ]);
}

function clearSessionCookies(res) {
  appendCookies(res, [
    serializeCookie(SESSION_COOKIE, "", { httpOnly: true, maxAge: 0 }),
    serializeCookie(CSRF_COOKIE, "", { httpOnly: false, maxAge: 0 }),
  ]);
}

function storeHeaders(extraPrefer) {
  return {
    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    Prefer: extraPrefer || "return=representation",
  };
}

function restBase() {
  return String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
}

function isMissingSessionsTable(status, detail) {
  const text = String(detail || "");
  return (
    (status === 404 || status === 400) &&
    /admin_sessions/i.test(text) &&
    /schema cache|relation|table|PGRST205/i.test(text)
  );
}

async function readJson(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function insertSession(row) {
  const res = await fetch(`${restBase()}/rest/v1/admin_sessions`, {
    method: "POST",
    headers: storeHeaders("return=representation"),
    body: JSON.stringify(row),
  });
  const data = await readJson(res);
  if (!res.ok) {
    const detail = typeof data === "string" ? data : JSON.stringify(data || {});
    if (isMissingSessionsTable(res.status, detail)) {
      return { ok: false, missingTable: true };
    }
    return { ok: false };
  }
  return { ok: true };
}

async function fetchSessionByHash(tokenHash) {
  const res = await fetch(
    `${restBase()}/rest/v1/admin_sessions?token_hash=eq.${encodeURIComponent(
      tokenHash
    )}&select=id,token_hash,csrf_hash,username,expires_at,revoked_at&limit=1`,
    { headers: storeHeaders() }
  );
  const data = await readJson(res);
  if (!res.ok) {
    const detail = typeof data === "string" ? data : JSON.stringify(data || {});
    if (isMissingSessionsTable(res.status, detail)) {
      return { ok: false, missingTable: true };
    }
    return { ok: false };
  }
  const row = Array.isArray(data) ? data[0] : null;
  return { ok: true, row: row || null };
}

async function revokeSessionByHash(tokenHash) {
  if (!tokenHash) return;
  await fetch(
    `${restBase()}/rest/v1/admin_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`,
    {
      method: "PATCH",
      headers: storeHeaders("return=minimal"),
      body: JSON.stringify({ revoked_at: new Date().toISOString() }),
    }
  );
}

function sessionIsActive(row) {
  if (!row || row.revoked_at) return false;
  const expires = Date.parse(row.expires_at);
  return Number.isFinite(expires) && expires > Date.now();
}

async function createAdminSession(username, previousSessionId) {
  if (!isStoreConfigured()) {
    return { ok: false, status: 503, error: "Admin login is not available right now." };
  }
  if (previousSessionId) {
    await revokeSessionByHash(hashValue(previousSessionId));
  }

  const sessionId = randomToken();
  const csrfToken = randomToken();
  const inserted = await insertSession({
    token_hash: hashValue(sessionId),
    csrf_hash: hashValue(csrfToken),
    username: String(username || "").trim(),
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  });
  if (!inserted.ok) {
    return { ok: false, status: 503, error: "Admin login is not available right now." };
  }
  return { ok: true, sessionId, csrfToken, username: String(username || "").trim() };
}

async function loadAdminSession(req) {
  const sessionId = readCookie(req, SESSION_COOKIE);
  if (!sessionId) return { ok: false, status: 401, error: "Please log in again." };
  if (!isStoreConfigured()) {
    return { ok: false, status: 503, error: "Admin login is not available right now." };
  }

  const found = await fetchSessionByHash(hashValue(sessionId));
  if (!found.ok) {
    return { ok: false, status: 503, error: "Admin login is not available right now." };
  }
  if (!sessionIsActive(found.row)) {
    if (found.row && !found.row.revoked_at) {
      await revokeSessionByHash(hashValue(sessionId));
    }
    return { ok: false, status: 401, error: "Please log in again." };
  }
  return { ok: true, sessionId, row: found.row };
}

function csrfFromRequest(req) {
  return String(
    (req.headers && (req.headers[CSRF_HEADER] || req.headers["X-Admin-CSRF"])) || ""
  ).trim();
}

async function requireAdminSession(req, { csrf = true } = {}) {
  if (!adminCredentialsConfigured()) {
    return { ok: false, status: 503, error: "Admin login is not available right now." };
  }

  const loaded = await loadAdminSession(req);
  if (!loaded.ok) return loaded;

  if (csrf) {
    if (!originIsAllowed(req)) {
      return { ok: false, status: 403, error: "This request could not be completed." };
    }
    const headerToken = csrfFromRequest(req);
    const cookieToken = readCookie(req, CSRF_COOKIE);
    if (!headerToken || !cookieToken || !safeEqual(headerToken, cookieToken)) {
      return { ok: false, status: 403, error: "This request could not be completed." };
    }
    if (!safeEqual(hashValue(headerToken), loaded.row.csrf_hash)) {
      return { ok: false, status: 403, error: "This request could not be completed." };
    }
  }

  return { ok: true, username: loaded.row.username, sessionId: loaded.sessionId };
}

async function rotateAdminCsrf(req, res) {
  const loaded = await loadAdminSession(req);
  if (!loaded.ok) return loaded;
  const csrfToken = randomToken();
  const patch = await fetch(
    `${restBase()}/rest/v1/admin_sessions?token_hash=eq.${encodeURIComponent(
      hashValue(loaded.sessionId)
    )}`,
    {
      method: "PATCH",
      headers: storeHeaders("return=minimal"),
      body: JSON.stringify({ csrf_hash: hashValue(csrfToken) }),
    }
  );
  if (!patch.ok) {
    return { ok: false, status: 503, error: "Admin login is not available right now." };
  }
  appendCookies(res, [serializeCookie(CSRF_COOKIE, csrfToken, { httpOnly: false })]);
  return { ok: true, username: loaded.row.username, csrfToken };
}

async function logoutAdminSession(req, res) {
  const sessionId = readCookie(req, SESSION_COOKIE);
  if (sessionId && isStoreConfigured()) {
    await revokeSessionByHash(hashValue(sessionId));
  }
  clearSessionCookies(res);
  return { ok: true };
}

function adminSessionCookiePresent(req) {
  return Boolean(readCookie(req, SESSION_COOKIE));
}

module.exports = {
  SESSION_COOKIE,
  CSRF_COOKIE,
  CSRF_HEADER,
  SESSION_TTL_MS,
  SESSION_MAX_AGE_SEC,
  hashValue,
  adminCredentialsConfigured,
  verifyAdminCredentials,
  parseCookies,
  readCookie,
  setSessionCookies,
  clearSessionCookies,
  createAdminSession,
  requireAdminSession,
  rotateAdminCsrf,
  logoutAdminSession,
  adminSessionCookiePresent,
  serializeCookie,
};
