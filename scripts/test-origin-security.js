/**
 * Origin, webhook, and cron authentication checks.
 * Uses mocked handlers and dummy secrets. Does not read or write live donation records.
 *
 *   node scripts/test-origin-security.js
 */

process.env.NODE_ENV = "test";
process.env.PAYMENTS_ENABLED = "true";
process.env.ALLOWED_ORIGINS = "https://www.aadarfoundation.org,https://aadarfoundation.org";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
process.env.CRON_SECRET = "test-cron-secret";
process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.ADMIN_RECEIPT_SECRET = "test-admin-secret";
process.env.ADMIN_RECEIPT_USERNAME = "receipt-admin";

const crypto = require("crypto");
const { originIsAllowed, getAllowedOrigins } = require("../server/_lib/donation");
const { resetRateLimitBuckets } = require("../server/_lib/rateLimit");

const persistPath = require.resolve("../server/_lib/donationPersist");
require.cache[persistPath] = {
  id: persistPath,
  filename: persistPath,
  loaded: true,
  exports: {
    BEFORE_RECORD_CUTOFF: "2020-01-01T00:00:00.000Z",
    persistCapturedDonation: async () => ({ ok: true }),
    persistRazorpayQrDonation: async () => ({ ok: true }),
    syncMissingCapturedPayments: async () => ({ checked: 0, saved: 0 }),
  },
};

const orderHandler = require("../server/handlers/razorpay-order");
const webhookHandler = require("../api/razorpay-webhook");
const qrSyncHandler = require("../server/handlers/razorpay-qr-sync");

const ALLOWED_ORIGIN = "https://www.aadarfoundation.org";
const ALLOWED_REFERER = "https://www.aadarfoundation.org/donate";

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

function reqWith(headers = {}, extra = {}) {
  return { method: "POST", headers, ...extra };
}

async function callOrder(headers = {}) {
  resetRateLimitBuckets();
  const req = {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: {},
  };
  const res = createResponse();
  await orderHandler(req, res);
  return res;
}

function signWebhook(rawBody, secret = process.env.RAZORPAY_WEBHOOK_SECRET) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

async function callWebhook({ rawBody, signature, headers = {} }) {
  const req = {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(rawBody)),
      ...(signature ? { "x-razorpay-signature": signature } : {}),
      ...headers,
    },
    rawBody,
    body: rawBody,
  };
  const res = createResponse();
  await webhookHandler(req, res);
  return res;
}

async function callCron(headers = {}) {
  resetRateLimitBuckets();
  const req = {
    method: "GET",
    headers,
    body: {},
  };
  const res = createResponse();
  await qrSyncHandler(req, res);
  return res;
}

async function main() {
  await run("Valid allowed Origin is accepted", async () => {
    assert(originIsAllowed(reqWith({ origin: ALLOWED_ORIGIN })), "allowed Origin was rejected");
    const res = await callOrder({ origin: ALLOWED_ORIGIN });
    assert(res.statusCode !== 403, `allowed Origin was blocked with ${res.statusCode}`);
  });

  await run("Valid allowed Referer with no Origin is accepted", async () => {
    assert(
      originIsAllowed(reqWith({ referer: ALLOWED_REFERER })),
      "allowed Referer was rejected"
    );
    const res = await callOrder({ referer: ALLOWED_REFERER });
    assert(res.statusCode !== 403, `allowed Referer was blocked with ${res.statusCode}`);
  });

  await run("Missing Origin and Referer is rejected", async () => {
    assert(!originIsAllowed(reqWith({})), "missing Origin and Referer was accepted");
    const res = await callOrder({});
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Invalid Origin is rejected", async () => {
    assert(!originIsAllowed(reqWith({ origin: "not-a-valid-origin" })), "malformed Origin accepted");
    const res = await callOrder({ origin: "not-a-valid-origin" });
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Invalid Referer is rejected", async () => {
    assert(!originIsAllowed(reqWith({ referer: "::::" })), "malformed Referer accepted");
    const res = await callOrder({ referer: "::::" });
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Manipulated Host with missing Origin/Referer is rejected", async () => {
    const headers = {
      host: "www.aadarfoundation.org",
      "x-forwarded-host": "www.aadarfoundation.org",
      "x-forwarded-proto": "https",
    };
    assert(!originIsAllowed(reqWith(headers)), "Host header was treated as a trusted origin");
    const res = await callOrder(headers);
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Untrusted external Origin is rejected", async () => {
    assert(
      !originIsAllowed(reqWith({ origin: "https://evil.example" })),
      "untrusted Origin was accepted"
    );
    const res = await callOrder({ origin: "https://evil.example" });
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Suffix and partial Origin matches are rejected", async () => {
    const attacks = [
      "https://www.aadarfoundation.org.evil.com",
      "https://evil-aadarfoundation.org",
      "https://aadarfoundation.org.attacker.test",
      "http://www.aadarfoundation.org",
    ];
    for (const origin of attacks) {
      assert(!originIsAllowed(reqWith({ origin })), `${origin} was accepted`);
    }
  });

  await run("Malformed Origin values are rejected", async () => {
    const malformed = [
      "null",
      "NULL",
      "https://www.aadarfoundation.org/donate",
      "https://www.aadarfoundation.org/",
      "https://user:pass@www.aadarfoundation.org",
      "javascript:alert(1)",
      "https://",
      " www.aadarfoundation.org",
    ];
    for (const origin of malformed) {
      assert(!originIsAllowed(reqWith({ origin })), `malformed Origin ${origin} was accepted`);
    }
  });

  await run("Present invalid Origin does not fall back to a trusted Referer", async () => {
    assert(
      !originIsAllowed(
        reqWith({
          origin: "https://evil.example",
          referer: ALLOWED_REFERER,
        })
      ),
      "untrusted Origin was ignored in favor of Referer"
    );
  });

  await run("Trusted Origin wins only when it is on the allowlist", async () => {
    assert(
      originIsAllowed(reqWith({ origin: "https://aadarfoundation.org" })),
      "apex production Origin was rejected"
    );
  });

  await run("Development localhost Origin is allowed outside production", async () => {
    const previousNode = process.env.NODE_ENV;
    const previousVercel = process.env.VERCEL_ENV;
    process.env.NODE_ENV = "test";
    delete process.env.VERCEL_ENV;
    try {
      assert(
        originIsAllowed(reqWith({ origin: "http://localhost:3000" })),
        "explicit localhost development Origin was rejected"
      );
      assert(
        originIsAllowed(reqWith({ origin: "http://127.0.0.1:3000" })),
        "explicit 127.0.0.1 development Origin was rejected"
      );
      assert(
        !originIsAllowed(reqWith({ origin: "http://localhost:3001" })),
        "unlisted localhost port was accepted"
      );
    } finally {
      process.env.NODE_ENV = previousNode;
      if (previousVercel) process.env.VERCEL_ENV = previousVercel;
    }
  });

  await run("Localhost Origin is rejected in production", async () => {
    const previous = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    try {
      assert(
        !originIsAllowed(reqWith({ origin: "http://localhost:3000" })),
        "localhost Origin was accepted in production"
      );
      assert(
        originIsAllowed(reqWith({ origin: ALLOWED_ORIGIN })),
        "production Origin was rejected in production"
      );
      assert(
        !getAllowedOrigins().includes("http://localhost:3000"),
        "production allowlist included localhost"
      );
    } finally {
      if (previous) process.env.VERCEL_ENV = previous;
      else delete process.env.VERCEL_ENV;
    }
  });

  await run("Valid Razorpay webhook signature without Origin is accepted", async () => {
    const rawBody = JSON.stringify({ event: "ping", payload: {} });
    const res = await callWebhook({
      rawBody,
      signature: signWebhook(rawBody),
    });
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(res.body && res.body.ok === true, "valid webhook was not accepted");
  });

  await run("Invalid Razorpay webhook signature is rejected", async () => {
    const rawBody = JSON.stringify({ event: "ping", payload: {} });
    const res = await callWebhook({
      rawBody,
      signature: "0".repeat(64),
    });
    assert(res.statusCode === 400, `expected 400, got ${res.statusCode}`);
  });

  await run("Valid cron authentication is accepted", async () => {
    const res = await callCron({
      authorization: `Bearer ${process.env.CRON_SECRET}`,
    });
    assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
    assert(res.body && res.body.ok === true, "valid cron request was not accepted");
  });

  await run("Invalid cron authentication is rejected", async () => {
    const missing = await callCron({});
    assert(missing.statusCode === 401 || missing.statusCode === 403, `expected auth failure, got ${missing.statusCode}`);
    const wrong = await callCron({ authorization: "Bearer wrong-cron-secret" });
    assert(wrong.statusCode === 401 || wrong.statusCode === 403, `expected auth failure, got ${wrong.statusCode}`);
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
