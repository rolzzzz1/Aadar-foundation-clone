/**
 * Local security checks for donation receipt PDF authorization.
 * Uses mocked Supabase responses. Does not read or write live donation records.
 *
 *   node scripts/test-receipt-pdf-security.js
 */

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.RECEIPT_PDF_TOKEN_SECRET = "test-receipt-token-secret-32chars";
process.env.ADMIN_RECEIPT_SECRET = "test-admin-secret";
process.env.ADMIN_RECEIPT_USERNAME = "receipt-admin";
process.env.RESEND_API_KEY = "re_test_key";
process.env.RECEIPT_FROM_EMAIL = "Aadar Foundation <receipts@example.com>";

const donations = [
  {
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
  },
  {
    payment_id: "bank_BANKREF123",
    order_id: "bank_BANKREF123",
    receipt_no: "AADAR-2026-000002",
    amount_paise: 50100,
    currency: "INR",
    status: "captured",
    donor_name: "Bank Donor",
    donor_father_or_husband: "",
    donor_email: "bank@example.com",
    donor_contact: "9876543211",
    donor_pan: "ABCDE1234G",
    donor_address: "12 Test Street",
    donor_state: "Madhya Pradesh",
    donor_city: "Gwalior",
    donor_pin: "474001",
    program_label: "General donation",
    purpose: "Bank transfer",
    payment_method: "bank_transfer",
    source: "admin_manual",
    created_at: "2026-12-02T10:00:00.000Z",
  },
  {
    payment_id: "upi_UPIREF123456",
    order_id: "upi_UPIREF123456",
    receipt_no: "AADAR-2026-000003",
    amount_paise: 25100,
    currency: "INR",
    status: "captured",
    donor_name: "UPI Donor",
    donor_father_or_husband: "",
    donor_email: "upi@example.com",
    donor_contact: "9876543212",
    donor_pan: "ABCDE1234H",
    donor_address: "12 Test Street",
    donor_state: "Madhya Pradesh",
    donor_city: "Gwalior",
    donor_pin: "474001",
    program_label: "General donation",
    purpose: "UPI donation",
    payment_method: "upi_qr",
    source: "upi_qr",
    utr: "UPIREF123456",
    created_at: "2026-12-03T10:00:00.000Z",
  },
  {
    payment_id: "pay_genuineQrPay01",
    order_id: "",
    receipt_no: "AADAR-2026-000004",
    amount_paise: 75100,
    currency: "INR",
    status: "captured",
    donor_name: "QR Donor",
    donor_father_or_husband: "",
    donor_email: "qr@example.com",
    donor_contact: "9876543213",
    donor_pan: "ABCDE1234J",
    donor_address: "12 Test Street",
    donor_state: "Madhya Pradesh",
    donor_city: "Gwalior",
    donor_pin: "474001",
    program_label: "General donation",
    purpose: "UTR QRREF123456",
    payment_method: "upi",
    source: "razorpay_qr",
    utr: "QRREF123456",
    created_at: "2026-12-04T10:00:00.000Z",
  },
  {
    payment_id: "pay_failedPayment1",
    order_id: "order_failed1",
    receipt_no: "AADAR-2026-000005",
    amount_paise: 100100,
    currency: "INR",
    status: "failed",
    donor_name: "Failed Donor",
    donor_father_or_husband: "",
    donor_email: "failed@example.com",
    donor_contact: "9876543214",
    donor_pan: "ABCDE1234K",
    donor_address: "12 Test Street",
    donor_state: "Madhya Pradesh",
    donor_city: "Gwalior",
    donor_pin: "474001",
    program_label: "General donation",
    purpose: "Failed payment",
    payment_method: "card",
    source: "verify",
    created_at: "2026-12-05T10:00:00.000Z",
  },
];

const pdfCalls = [];
const emailedTo = [];
const adminSessions = [];

function jsonResponse(rows) {
  return {
    ok: true,
    status: 200,
    json: async () => rows,
    text: async () => JSON.stringify(rows),
  };
}

function decodeQueryValue(href, key) {
  const match = new RegExp(`${key}=eq\\.([^&]+)`).exec(href);
  return match ? decodeURIComponent(match[1]) : "";
}

function decodeAdminHash(href) {
  const match = /token_hash=eq\.([^&]+)/.exec(href);
  return match ? decodeURIComponent(match[1]) : "";
}

global.fetch = async (url, options = {}) => {
  const href = String(url);
  if (href.includes("/admin_sessions")) {
    const method = String(options.method || "GET").toUpperCase();
    if (method === "POST") {
      const row = JSON.parse(options.body || "{}");
      adminSessions.push({
        id: adminSessions.length + 1,
        revoked_at: null,
        ...row,
      });
      return jsonResponse([row]);
    }
    const tokenHash = decodeAdminHash(href);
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
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: "email_test_1" }),
      text: async () => JSON.stringify({ id: "email_test_1" }),
    };
  }

  const paymentId = decodeQueryValue(href, "payment_id");
  const receiptNo = decodeQueryValue(href, "receipt_no");
  const donorEmail = decodeQueryValue(href, "donor_email");
  const donorContact = decodeQueryValue(href, "donor_contact");
  let rows = [];
  if (paymentId) {
    rows = donations.filter((row) => row.payment_id === paymentId);
  } else if (receiptNo) {
    rows = donations.filter((row) => row.receipt_no === receiptNo);
  } else if (donorEmail) {
    rows = donations.filter(
      (row) => row.donor_email === donorEmail && String(row.status).toLowerCase() === "captured"
    );
  } else if (donorContact) {
    rows = donations.filter(
      (row) => row.donor_contact === donorContact && String(row.status).toLowerCase() === "captured"
    );
  }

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
      const label = `${record.donor && record.donor.name}|${record.amountInr}|${record.paymentId}|${
        record.receiptNo
      }`;
      return {
        buffer: Buffer.from(`%PDF-1.4 ${label} ${"x".repeat(220)}`),
        filename: `aadar-donation-receipt-${record.paymentId || "donation"}.pdf`,
      };
    },
  },
};

const pdfHandler = require("../server/handlers/donation-receipt-pdf");
const listHandler = require("../server/handlers/donation-receipt-list");
const receiptHandler = require("../server/handlers/donation-receipt");
const upiHandler = require("../server/handlers/donation-receipt-upi");
const adminAuthHandler = require("../server/handlers/admin-receipt-auth");
const adminLookupHandler = require("../server/handlers/admin-donation-receipt-lookup");
const resendHandler = require("../server/handlers/donation-receipt-resend");
const { issueReceiptAccessToken } = require("../server/_lib/receiptAccess");
const { resetRateLimitBuckets, LIMITS } = require("../server/_lib/rateLimit");
const { sendDonationReceiptEmail } = require("../server/_lib/receiptEmail");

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

function cookieHeaderFromResponse(res) {
  const raw = res.headers["Set-Cookie"] || res.headers["set-cookie"] || [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .map((item) => String(item).split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function csrfFromResponse(res) {
  return String((res.body && res.body.csrfToken) || "").trim();
}

async function loginAdmin() {
  const res = await callHandler(adminAuthHandler, {
    username: "receipt-admin",
    password: "test-admin-secret",
  });
  if (res.statusCode !== 200) {
    throw new Error(`admin login failed with ${res.statusCode}`);
  }
  return {
    cookie: cookieHeaderFromResponse(res),
    csrf: csrfFromResponse(res),
  };
}

function adminHeaders(session) {
  return {
    cookie: session.cookie,
    "x-admin-csrf": session.csrf,
  };
}

async function callHandler(handler, body, headers = {}, { resetLimit = true, method = "POST" } = {}) {
  if (resetLimit) resetRateLimitBuckets();
  pdfCalls.length = 0;
  const req = {
    method,
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      ...headers,
    },
    body,
  };
  const res = createResponse();
  await handler(req, res);
  return res;
}

function callPdf(body, headers = {}, options) {
  return callHandler(pdfHandler, body, headers, options);
}

function responseText(res) {
  if (Buffer.isBuffer(res.body)) return res.body.toString("utf8");
  return JSON.stringify(res.body || {});
}

function assertNoPaymentIdentifiers(res, message) {
  const text = responseText(res);
  const leaked = donations.some(
    (row) => text.includes(row.payment_id) || text.includes(row.receipt_no)
  );
  if (leaked) throw new Error(message);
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
  const razorpay = donations[0];
  const token = issueReceiptAccessToken(razorpay);

  await run("Fake payment ID is rejected", async () => {
    const res = await callPdf({
      payment_id: "pay_doesNotExist",
      donor_pan: "ABCDE1234F",
      verified: true,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated for a fake payment ID");
  });

  await run("Fake verified:true without payment proof is rejected", async () => {
    const res = await callPdf({
      record: {
        verified: true,
        paymentId: "pay_genuineRazorpay1",
        receiptNo: "AADAR-2026-000001",
        amountInr: 1,
        donor: { name: "Attacker", pan: "ZZZZZ9999Z" },
      },
      verified: true,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from a client verified flag");
  });

  await run("Non-existent receipt number is rejected", async () => {
    const res = await callPdf({
      receipt_no: "AADAR-2026-009999",
      verified: true,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated for a missing receipt number");
  });

  await run("Receipt number belonging to another donation is rejected", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: "AADAR-2026-000002",
      access_token: token,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated for a mismatched receipt number");
  });

  await run("Failed payment is rejected", async () => {
    const failed = donations[4];
    const res = await callPdf({
      payment_id: failed.payment_id,
      receipt_no: failed.receipt_no,
      access_token: issueReceiptAccessToken(failed),
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated for a failed payment");
  });

  await run("Unauthenticated admin download is rejected", async () => {
    const res = await callPdf(
      { payment_id: razorpay.payment_id, receipt_no: razorpay.receipt_no },
      {
        "x-admin-receipt-secret": "wrong-secret",
        "x-admin-receipt-username": "receipt-admin",
      }
    );
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated for a bad admin login");
  });

  await run("Password headers cannot authorize an admin download", async () => {
    const res = await callPdf(
      { payment_id: razorpay.payment_id, receipt_no: razorpay.receipt_no },
      {
        "x-admin-receipt-secret": "test-admin-secret",
        "x-admin-receipt-username": "receipt-admin",
      }
    );
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from password headers");
  });

  await run("Incorrect admin login is rejected", async () => {
    const res = await callHandler(adminAuthHandler, {
      username: "receipt-admin",
      password: "wrong-secret",
    });
    assert(res.statusCode === 403, `expected 403, got ${res.statusCode}`);
  });

  await run("Donor receipt token cannot open admin lookup", async () => {
    const res = await callHandler(adminLookupHandler, {
      mode: "receipt_no",
      receipt_no: razorpay.receipt_no,
      access_token: token,
    });
    assert(res.statusCode === 401, `expected 401, got ${res.statusCode}`);
    assertNoPaymentIdentifiers(res, "admin lookup leaked identifiers after donor-token bypass");
  });

  await run("Unauthorized donor download is rejected", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: razorpay.receipt_no,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated without donor authorization");
  });

  await run("Guessing a receipt number alone is rejected", async () => {
    const res = await callPdf({ receipt_no: razorpay.receipt_no });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from a receipt number alone");
  });

  await run("Payment ID + email only is rejected", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      donor_email: razorpay.donor_email,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from payment ID and email");
  });

  await run("Payment ID + mobile only is rejected", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      donor_contact: razorpay.donor_contact,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from payment ID and mobile");
  });

  await run("Payment ID + PAN only is rejected", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      donor_pan: razorpay.donor_pan,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from payment ID and PAN");
  });

  await run("Valid donor verification token is accepted", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: razorpay.receipt_no,
      access_token: token,
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls.length === 1, "expected one PDF build");
  });

  await run("Expired token is rejected", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: razorpay.receipt_no,
      access_token: issueReceiptAccessToken(razorpay, -1000),
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from an expired token");
  });

  await run("Token for another donation is rejected", async () => {
    const bank = donations[1];
    const res = await callPdf({
      payment_id: bank.payment_id,
      receipt_no: bank.receipt_no,
      access_token: token,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from another donation token");
  });

  await run("Tampered token is rejected", async () => {
    const tampered = `${token.slice(0, -2)}aa`;
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: razorpay.receipt_no,
      access_token: tampered,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated from a tampered token");
  });

  await run("Short token secret does not fall back to the service-role key", async () => {
    const previous = process.env.RECEIPT_PDF_TOKEN_SECRET;
    process.env.RECEIPT_PDF_TOKEN_SECRET = "too-short";
    try {
      const res = await callPdf({
        payment_id: razorpay.payment_id,
        receipt_no: razorpay.receipt_no,
        access_token: token,
      });
      assert(res.statusCode === 503, `expected 503, got ${res.statusCode}`);
      assert(pdfCalls.length === 0, "PDF was generated with a short token secret");
    } finally {
      process.env.RECEIPT_PDF_TOKEN_SECRET = previous;
    }
  });

  await run("Missing token secret fails securely", async () => {
    const previous = process.env.RECEIPT_PDF_TOKEN_SECRET;
    delete process.env.RECEIPT_PDF_TOKEN_SECRET;
    try {
      const res = await callPdf({
        payment_id: razorpay.payment_id,
        receipt_no: razorpay.receipt_no,
        access_token: token,
      });
      assert(res.statusCode === 503, `expected 503, got ${res.statusCode}`);
      assert(pdfCalls.length === 0, "PDF was generated without a token secret");

      const session = await loginAdmin();
      const adminRes = await callPdf(
        { payment_id: razorpay.payment_id, receipt_no: razorpay.receipt_no },
        adminHeaders(session)
      );
      assert(adminRes.statusCode === 200, `admin download failed without token secret`);
    } finally {
      process.env.RECEIPT_PDF_TOKEN_SECRET = previous;
    }
  });

  await run("Tampered donor fields cannot change the generated receipt", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: razorpay.receipt_no,
      access_token: token,
      donor_name: "Changed Name",
      amountInr: 1,
      paymentId: "pay_attacker",
      receiptNo: "AADAR-2026-000099",
      record: {
        verified: true,
        amountInr: 1,
        donor: { name: "Changed Name" },
      },
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls.length === 1, "expected one PDF build");
    assert(pdfCalls[0].donor.name === "Genuine Donor", "donor name came from the request");
    assert(pdfCalls[0].amountInr === 1001, "amount came from the request");
    assert(pdfCalls[0].paymentId === razorpay.payment_id, "payment ID came from the request");
    assert(pdfCalls[0].receiptNo === razorpay.receipt_no, "receipt number came from the request");
  });

  await run("Donor cannot change the payment ID after receiving a token", async () => {
    const res = await callPdf({
      payment_id: donations[1].payment_id,
      receipt_no: donations[1].receipt_no,
      access_token: token,
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(pdfCalls.length === 0, "PDF was generated after the payment ID was changed");
  });

  await run("Genuine captured Razorpay donation generates a PDF", async () => {
    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: razorpay.receipt_no,
      access_token: token,
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(String(res.headers["Content-Type"]).includes("application/pdf"), "missing PDF content type");
    assert(pdfCalls[0].donor.name === "Genuine Donor", "Razorpay PDF did not use the database donor");
  });

  await run("Genuine bank donation generates a PDF through its access token", async () => {
    const bank = donations[1];
    const res = await callPdf({
      payment_id: bank.payment_id,
      receipt_no: bank.receipt_no,
      access_token: issueReceiptAccessToken(bank),
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls[0].paymentId === bank.payment_id, "bank PDF used the wrong payment");
    assert(pdfCalls[0].amountInr === 501, "bank PDF used the wrong amount");
  });

  await run("Genuine UPI donation generates a PDF through its access token", async () => {
    const upi = donations[2];
    const res = await callPdf({
      payment_id: upi.payment_id,
      receipt_no: upi.receipt_no,
      access_token: issueReceiptAccessToken(upi),
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls[0].donor.name === "UPI Donor", "UPI PDF did not use the database donor");
  });

  await run("Genuine Razorpay QR donation generates a PDF through its access token", async () => {
    const qr = donations[3];
    const res = await callPdf({
      payment_id: qr.payment_id,
      receipt_no: qr.receipt_no,
      access_token: issueReceiptAccessToken(qr),
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls[0].donor.name === "QR Donor", "QR PDF did not use the database donor");
  });

  await run("Authorized admin download generates a PDF", async () => {
    const session = await loginAdmin();
    const res = await callPdf(
      { payment_id: razorpay.payment_id, receipt_no: razorpay.receipt_no },
      adminHeaders(session)
    );
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls[0].receiptNo === razorpay.receipt_no, "admin PDF used the wrong receipt");
  });

  await run("Genuine donor receipt download works", async () => {
    const lookup = await callHandler(receiptHandler, {
      payment_id: razorpay.payment_id,
      donor_email: razorpay.donor_email,
      donor_contact: razorpay.donor_contact,
    });
    assert(lookup.statusCode === 200, `lookup failed with ${lookup.statusCode}`);
    const accessToken = lookup.body && lookup.body.record && lookup.body.record.receiptAccessToken;
    assert(accessToken, "lookup did not issue an access token");

    const res = await callPdf({
      payment_id: razorpay.payment_id,
      receipt_no: razorpay.receipt_no,
      access_token: accessToken,
    });
    assert(res.statusCode === 200, `expected PDF, got ${res.statusCode}`);
    assert(pdfCalls[0].donor.email === razorpay.donor_email, "donor PDF did not use database email");
  });

  await run("Public receipt-list request with email only exposes no payment IDs or receipt numbers", async () => {
    const res = await callHandler(listHandler, { donor_email: razorpay.donor_email });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assertNoPaymentIdentifiers(res, "email-only list response exposed a payment identifier");
  });

  await run("Public receipt-list request with mobile only exposes no payment IDs or receipt numbers", async () => {
    const res = await callHandler(listHandler, { donor_contact: razorpay.donor_contact });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assertNoPaymentIdentifiers(res, "mobile-only list response exposed a payment identifier");
  });

  await run("Verified receipt list returns tokens without payment identifiers", async () => {
    const res = await callHandler(listHandler, {
      donor_email: razorpay.donor_email,
      donor_pan: razorpay.donor_pan,
    });
    assert(res.statusCode === 200, `expected list, got ${res.statusCode}`);
    assert(Array.isArray(res.body.donations) && res.body.donations.length === 1, "expected one donation");
    assert(res.body.donations[0].accessToken, "verified list did not issue a token");
    assertNoPaymentIdentifiers(res, "verified list exposed a payment identifier");
  });

  await run("Receipt list accepts email and mobile when PAN is not stored", async () => {
    const res = await callHandler(listHandler, {
      donor_email: razorpay.donor_email,
      donor_contact: razorpay.donor_contact,
    });
    assert(res.statusCode === 200, `expected list, got ${res.statusCode}`);
    assert(res.body.donations[0].accessToken, "email+mobile list did not issue a token");
    assertNoPaymentIdentifiers(res, "email+mobile list exposed a payment identifier");
  });

  await run("Repeated donor lookup attempts are rate limited", async () => {
    resetRateLimitBuckets();
    let last = null;
    for (let i = 0; i < LIMITS.receiptList.max + 1; i += 1) {
      last = await callHandler(
        listHandler,
        { donor_email: "nobody@example.com", donor_pan: "ABCDE1234F" },
        {},
        { resetLimit: false }
      );
    }
    assert(last.statusCode === 429, `expected 429, got ${last.statusCode}`);
    assertNoPaymentIdentifiers(last, "rate-limited list response exposed a payment identifier");
  });

  await run("Unauthorized UPI receipt email request is rejected", async () => {
    emailedTo.length = 0;
    const upi = donations[2];
    const res = await callHandler(upiHandler, {
      utr: upi.utr,
      donor_pan: upi.donor_pan,
      amount_inr: 251,
      donor_email: "attacker@example.com",
    });
    assert(res.statusCode >= 400, `expected rejection, got ${res.statusCode}`);
    assert(emailedTo.length === 0, "UPI receipt email was sent for an unauthorized request");
  });

  await run("Authorized UPI receipt email request works", async () => {
    emailedTo.length = 0;
    const upi = donations[2];
    const res = await callHandler(upiHandler, {
      utr: upi.utr,
      donor_pan: upi.donor_pan,
      donor_email: upi.donor_email,
      amount_inr: 251,
    });
    assert(res.statusCode === 200, `expected success, got ${res.statusCode}`);
    assert(res.body && res.body.ok === true, "authorized UPI lookup did not succeed");
    assert(res.body.receipt_email_sent === true, "authorized UPI receipt email was not sent");
    assert(emailedTo.length === 1, "expected one mocked receipt email");
    assert(emailedTo[0] === upi.donor_email, "receipt email was not sent to the stored donor email");
  });

  await run("Receipt email retry skips a donation that was already emailed", async () => {
    emailedTo.length = 0;
    const previousSentAt = razorpay.receipt_email_sent_at;
    razorpay.receipt_email_sent_at = "2026-12-01T10:05:00.000Z";
    try {
      const res = await callHandler(resendHandler, {
        payment_id: razorpay.payment_id,
        receipt_no: razorpay.receipt_no,
        access_token: token,
        force: false,
      });
      assert(res.statusCode === 200, `expected 200, got ${res.statusCode}`);
      assert(res.body && res.body.ok === false, "already-sent receipt email was treated as a new send");
      assert(res.body.reason === "already_sent", `expected already_sent, got ${res.body && res.body.reason}`);
      assert(emailedTo.length === 0, "duplicate receipt email was sent");
    } finally {
      if (previousSentAt) razorpay.receipt_email_sent_at = previousSentAt;
      else delete razorpay.receipt_email_sent_at;
    }
  });

  await run("Email receipt attachment uses the database record", async () => {
    pdfCalls.length = 0;
    const tampered = {
      ...razorpay,
      donor_name: "Email Attacker",
      amount_paise: 100,
      receipt_no: "AADAR-2026-000099",
    };
    const result = await sendDonationReceiptEmail(tampered, { locale: "en" });
    assert(result.sent === true, `email was not sent: ${result.reason || "unknown"}`);
    assert(pdfCalls.length === 1, "email flow did not build a PDF");
    assert(pdfCalls[0].donor.name === "Genuine Donor", "email PDF used the caller-supplied name");
    assert(pdfCalls[0].amountInr === 1001, "email PDF used the caller-supplied amount");
    assert(pdfCalls[0].receiptNo === razorpay.receipt_no, "email PDF used the caller-supplied receipt");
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
