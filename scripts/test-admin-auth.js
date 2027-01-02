/**
 * Local admin authentication checks.
 * Uses mocked Supabase responses. Does not read or write live donation records.
 *
 *   node scripts/test-admin-auth.js
 */

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.RECEIPT_PDF_TOKEN_SECRET = "test-receipt-token-secret-32chars";
process.env.ADMIN_RECEIPT_SECRET = "test-admin-secret";
process.env.ADMIN_RECEIPT_USERNAME = "receipt-admin";
process.env.RESEND_API_KEY = "re_test_key";
process.env.RECEIPT_FROM_EMAIL = "Aadar Foundation <receipts@example.com>";
process.env.PAYMENTS_ENABLED = "true";
process.env.ALLOWED_ORIGINS = "https://www.aadarfoundation.org,https://aadarfoundation.org";

const fs = require("fs");
const path = require("path");

const donation = {
  id: 1,
  payment_id: "pay_genuineRazorpay1",
  order_id: "order_genuine1",
  receipt_no: "AADAR-2026-000001",
  amount_paise: 100100,
  currency: "INR",
  status: "captured",
  donor_name: "Genuine Donor",
  donor_father_or_husband: "Parent Name",
  donor_email: "donor@example.com",
  donor_contact: "9876543210",
  donor_pan: "ABCDE1234F",
  donor_address: "12 Test Street",
  donor_state: "Madhya Pradesh",
  donor_city: "Gwalior",
  donor_pin: "474001",
  program_label: "General donation",
  purpose: "General donation",
  payment_method: "upi",
  source: "verify",
  created_at: "2026-12-01T10:00:00.000Z",
};

const adminSessions = [];
const emailedTo = [];
const pdfCalls = [];

function jsonResponse(rows, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => rows,
    text: async () => JSON.stringify(rows),
  };
}

function decodeQueryValue(href, key) {
  const match = new RegExp(`${key}=eq\\.([^&]+)`).exec(href);
  return match ? decodeURIComponent(match[1]) : "";
}

global.fetch = async (url, options = {}) => {
  const href = String(url);
  if (href.includes("/admin_sessions")) {
    const method = String(options.method || "GET").toUpperCase();
    if (method === "POST") {
      const row = JSON.parse(options.body || "{}");
      adminSessions.push({ id: adminSessions.length + 1, revoked_at: null, ...row });
      return jsonResponse([row]);
    }
    const tokenHash = decodeQueryValue(href, "token_hash");
    const matches = adminSessions.filter((row) => row.token_hash === tokenHash);
    if (method === "PATCH") {
      const patch = JSON.parse(options.body || "{}");
      matches.forEach((row) => Object.assign(row, patch));
      return jsonResponse(matches);
    }
    return jsonResponse(matches);
  }

  if (href.includes("api.resend.com")) {
    let payload = {};
    try {
      payload = JSON.parse(options.body || "{}");
    } catch {
      payload = {};
    }
    const to = Array.isArray(payload.to) ? payload.to[0] : payload.to;
    if (to) emailedTo.push(String(to));
    return jsonResponse({ id: "email_test_1" });
  }

  const paymentId = decodeQueryValue(href, "payment_id");
  const receiptNo = decodeQueryValue(href, "receipt_no");
  let rows = [];
  if (paymentId) rows = donation.payment_id === paymentId ? [donation] : [];
  else if (receiptNo) rows = donation.receipt_no === receiptNo ? [donation] : [];
  if (String(options.method || "GET").toUpperCase() === "PATCH") {
    return jsonResponse(rows);
  }
  return jsonResponse(rows);
};

const pdfModulePath = require.resolve("../server/_lib/receiptPdfServer");
require.cache[pdfModulePath] = {
  id: pdfModulePath,
  filename: pdfModulePath,
  loaded: true,
  exports: {
    buildOfficialReceiptPdf: async (record) => {
      pdfCalls.push(record);
      return {
        buffer: Buffer.from(`%PDF-1.4 admin ${"x".repeat(220)}`),
        filename: "aadar-donation-receipt.pdf",
      };
    },
  },
};

const authHandler = require("../server/handlers/admin-receipt-auth");
const lookupHandler = require("../server/handlers/admin-donation-receipt-lookup");
const pdfHandler = require("../server/handlers/donation-receipt-pdf");
const { issueReceiptAccessToken } = require("../server/_lib/receiptAccess");
const { resetRateLimitBuckets } = require("../server/_lib/rateLimit");
const { hashValue } = require("../server/_lib/adminSession");

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    getHeader(name) {
      return this.headers[name];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    },
  };
}

async function callHandler(handler, { method = "POST", body = {}, headers = {} } = {}) {
  resetRateLimitBuckets();
  const req = {
    method,
    headers: {
      "content-type": "application/json",
      origin: "https://www.aadarfoundation.org",
      ...headers,
    },
    body,
  };
  const res = createResponse();
  await handler(req, res);
  return res;
}

function cookieList(res) {
  const raw = res.headers["Set-Cookie"] || res.headers["set-cookie"] || [];
  return Array.isArray(raw) ? raw : [raw];
}

function cookieHeader(res) {
  return cookieList(res)
    .map((item) => String(item).split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function cookieNamed(res, name) {
  return cookieList(res).find((item) => String(item).startsWith(`${name}=`)) || "";
}

async function login(overrides = {}) {
  return callHandler(authHandler, {
    body: {
      username: "receipt-admin",
      password: "test-admin-secret",
      ...overrides,
    },
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const results = [];

async function run(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err && err.message ? err.message : String(err) });
    console.log(`FAIL  ${name}: ${err && err.message ? err.message : err}`);
  }
}

async function main() {
  await run("Correct admin credentials", async () => {
    const res = await login();
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(res.body && res.body.ok === true, "login did not succeed");
    assert(!res.body.password && !res.body.secret, "login response returned a password");
    assert(!res.body.sessionId && !res.body.session, "login response returned a session identifier");
    assert(res.body.csrfToken, "login did not return a CSRF token");
  });

  await run("Incorrect username", async () => {
    const res = await login({ username: "wrong-admin" });
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Incorrect password", async () => {
    const res = await login({ password: "wrong-secret" });
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Password stored in sessionStorage", async () => {
    const files = [
      "src/utils/adminReceiptAuth.js",
      "src/pages/AdminDonationReceipt/index.js",
      "src/components/AdminAccessGate.js",
    ];
    for (const rel of files) {
      const text = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
      assert(!/sessionStorage\.setItem/.test(text), `${rel} still writes sessionStorage`);
      assert(!/localStorage\.setItem/.test(text), `${rel} still writes localStorage`);
    }
  });

  await run("Password stored in localStorage", async () => {
    const text = fs.readFileSync(
      path.join(__dirname, "..", "src/utils/adminReceiptAuth.js"),
      "utf8"
    );
    assert(!/localStorage\.setItem/.test(text), "admin auth still writes localStorage");
    assert(/localStorage\.removeItem/.test(text), "legacy localStorage password is not cleared");
  });

  await run("Cookie has HttpOnly", async () => {
    const res = await login();
    const sessionCookie = cookieNamed(res, "aadar_admin_session");
    assert(/HttpOnly/i.test(sessionCookie), "session cookie is missing HttpOnly");
    assert(/Path=\//.test(sessionCookie), "session cookie is missing Path=/");
    assert(/Max-Age=\d+/.test(sessionCookie), "session cookie is missing Max-Age");
  });

  await run("Cookie has Secure in production", async () => {
    const previous = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    try {
      const res = await callHandler(authHandler, {
        body: { username: "receipt-admin", password: "test-admin-secret" },
        headers: { origin: "https://www.aadarfoundation.org" },
      });
      assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
      const sessionCookie = cookieNamed(res, "aadar_admin_session");
      assert(/Secure/i.test(sessionCookie), "production session cookie is missing Secure");
    } finally {
      if (previous) process.env.VERCEL_ENV = previous;
      else delete process.env.VERCEL_ENV;
    }
  });

  await run("Cookie has appropriate SameSite", async () => {
    const res = await login();
    const sessionCookie = cookieNamed(res, "aadar_admin_session");
    assert(/SameSite=Lax/i.test(sessionCookie), "session cookie is missing SameSite=Lax");
  });

  await run("Valid session", async () => {
    const loggedIn = await login();
    const res = await callHandler(lookupHandler, {
      body: { mode: "receipt_no", receipt_no: donation.receipt_no },
      headers: {
        cookie: cookieHeader(loggedIn),
        "x-admin-csrf": loggedIn.body.csrfToken,
      },
    });
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(res.body && res.body.record, "valid session did not load the receipt");
  });

  await run("Expired session", async () => {
    const loggedIn = await login();
    const cookie = cookieHeader(loggedIn);
    const sessionCookie = cookieNamed(loggedIn, "aadar_admin_session");
    const sessionId = decodeURIComponent(sessionCookie.split(";")[0].split("=")[1]);
    const row = adminSessions.find((item) => item.token_hash === hashValue(sessionId));
    assert(row, "session row was not stored");
    row.expires_at = new Date(Date.now() - 1000).toISOString();
    const res = await callHandler(lookupHandler, {
      body: { mode: "receipt_no", receipt_no: donation.receipt_no },
      headers: { cookie, "x-admin-csrf": loggedIn.body.csrfToken },
    });
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
  });

  await run("Logged-out session", async () => {
    const loggedIn = await login();
    const cookie = cookieHeader(loggedIn);
    const logout = await callHandler(authHandler, {
      body: { action: "logout" },
      headers: { cookie, "x-admin-csrf": loggedIn.body.csrfToken },
    });
    assert(logout.statusCode === 200, `logout failed with ${logout.statusCode}`);
    const res = await callHandler(lookupHandler, {
      body: { mode: "receipt_no", receipt_no: donation.receipt_no },
      headers: { cookie, "x-admin-csrf": loggedIn.body.csrfToken },
    });
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
  });

  await run("Reuse of old session", async () => {
    const first = await login();
    const oldCookie = cookieHeader(first);
    const second = await callHandler(authHandler, {
      body: { username: "receipt-admin", password: "test-admin-secret" },
      headers: { cookie: oldCookie },
    });
    assert(second.statusCode === 200, `second login failed with ${second.statusCode}`);
    const res = await callHandler(lookupHandler, {
      body: { mode: "receipt_no", receipt_no: donation.receipt_no },
      headers: { cookie: oldCookie, "x-admin-csrf": first.body.csrfToken },
    });
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
  });

  await run("Donor token used for admin access", async () => {
    const res = await callHandler(lookupHandler, {
      body: {
        mode: "receipt_no",
        receipt_no: donation.receipt_no,
        access_token: issueReceiptAccessToken(donation),
      },
    });
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
  });

  await run("Unauthenticated admin API request", async () => {
    const res = await callHandler(lookupHandler, {
      body: { mode: "receipt_no", receipt_no: donation.receipt_no },
    });
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
  });

  await run("CSRF request from untrusted origin", async () => {
    const loggedIn = await login();
    const res = await callHandler(lookupHandler, {
      body: { mode: "receipt_no", receipt_no: donation.receipt_no },
      headers: {
        origin: "https://evil.example",
        cookie: cookieHeader(loggedIn),
        "x-admin-csrf": loggedIn.body.csrfToken,
      },
    });
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Admin PDF download", async () => {
    const loggedIn = await login();
    pdfCalls.length = 0;
    const res = await callHandler(pdfHandler, {
      body: { payment_id: donation.payment_id, receipt_no: donation.receipt_no },
      headers: {
        cookie: cookieHeader(loggedIn),
        "x-admin-csrf": loggedIn.body.csrfToken,
      },
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls.length === 1, "admin PDF was not generated");
  });

  await run("Admin receipt email", async () => {
    const loggedIn = await login();
    emailedTo.length = 0;
    const res = await callHandler(lookupHandler, {
      body: {
        mode: "resend_email",
        payment_id: donation.payment_id,
        receipt_no: donation.receipt_no,
        locale: "en",
      },
      headers: {
        cookie: cookieHeader(loggedIn),
        "x-admin-csrf": loggedIn.body.csrfToken,
      },
    });
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(emailedTo[0] === donation.donor_email, "admin email was not sent to the stored donor");
  });

  await run("Session check works after login", async () => {
    const loggedIn = await login();
    const res = await callHandler(authHandler, {
      method: "GET",
      headers: { cookie: cookieHeader(loggedIn) },
    });
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(res.body && res.body.ok === true, "session check failed");
    assert(!res.body.sessionId, "session check returned a session identifier");
  });

  const failed = results.filter((item) => !item.ok);
  console.log("");
  console.log(`${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
