const crypto = require("crypto");
const { normalizeReceiptNo } = require("./donationRecord");
const { isCapturedStatus } = require("./receiptRecord");
const {
  normalizeEmail,
  normalizeContact,
  normalizePan,
  readDonorFactors,
} = require("./receiptContact");

const TOKEN_TTL_MS = 30 * 60 * 1000;
const MIN_TOKEN_SECRET_LENGTH = 32;
const PAYMENT_ID_RE = /^[A-Za-z0-9_-]{3,80}$/;

function tokenSecret() {
  const secret = String(process.env.RECEIPT_PDF_TOKEN_SECRET || "").trim();
  if (secret.length < MIN_TOKEN_SECRET_LENGTH) return "";
  return secret;
}

function receiptAccessConfigured() {
  return Boolean(tokenSecret());
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""), "utf8");
  const b = Buffer.from(String(right || ""), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function validPaymentId(value) {
  return typeof value === "string" && PAYMENT_ID_RE.test(value);
}

function issueReceiptAccessToken(row, ttlMs = TOKEN_TTL_MS) {
  const secret = tokenSecret();
  const paymentId = row && row.payment_id ? String(row.payment_id) : "";
  if (!secret || !validPaymentId(paymentId)) return "";

  const payload = {
    pid: paymentId,
    rno: normalizeReceiptNo(row.receipt_no || ""),
    exp: Date.now() + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyReceiptAccessToken(token, paymentId, receiptNo) {
  const secret = tokenSecret();
  const raw = String(token || "").trim();
  if (!secret || !raw || !validPaymentId(paymentId)) return false;

  const parts = raw.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;

  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest("base64url");
  if (!safeEqual(parts[1], expected)) return false;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    return false;
  }

  if (!payload || payload.pid !== paymentId) return false;
  if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return false;

  const requestedReceipt = normalizeReceiptNo(receiptNo || "");
  const tokenReceipt = normalizeReceiptNo(payload.rno || "");
  if (requestedReceipt && tokenReceipt && requestedReceipt !== tokenReceipt) return false;
  return true;
}

function withReceiptAccessToken(record, row) {
  if (!record || !row) return record;
  const token = issueReceiptAccessToken(row);
  if (!token) return record;
  return { ...record, receiptAccessToken: token };
}

function readVerifiedReceiptClaims(token) {
  const secret = tokenSecret();
  const raw = String(token || "").trim();
  if (!secret || !raw) return null;

  const parts = raw.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest("base64url");
  if (!safeEqual(parts[1], expected)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    return null;
  }

  const paymentId = payload && payload.pid ? String(payload.pid) : "";
  if (!validPaymentId(paymentId)) return null;
  if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;

  return {
    paymentId,
    receiptNo: normalizeReceiptNo(payload.rno || ""),
    exp: payload.exp,
  };
}

/**
 * Public receipt access needs two matching donor factors from email, mobile and PAN.
 * One field alone is not enough. Empty stored values cannot match.
 */
function donorVerificationMatches(row, body) {
  if (!row || !body || typeof body !== "object") return false;

  const factors = readDonorFactors(body);
  if (factors.provided < 2) return false;

  let matches = 0;
  if (factors.email && normalizeEmail(row.donor_email) === factors.email) matches += 1;
  if (factors.mobile && normalizeContact(row.donor_contact) === factors.mobile) matches += 1;
  const storedPan = normalizePan(row.donor_pan);
  if (factors.pan && storedPan.length === 10 && storedPan === factors.pan) matches += 1;
  return matches >= 2;
}

function receiptEligibility(row) {
  if (!row) return { ok: false, status: 404, error: "Receipt not found." };

  const status = String(row.status || "").toLowerCase();
  if (status === "refunded") {
    return {
      ok: false,
      status: 409,
      error: "This payment was refunded, so a donation receipt cannot be issued.",
    };
  }
  if (status === "failed") {
    return {
      ok: false,
      status: 409,
      error: "This payment did not succeed, so a donation receipt cannot be issued.",
    };
  }
  if (status === "disputed") {
    return {
      ok: false,
      status: 409,
      error: "This payment is under review, so a donation receipt cannot be issued yet.",
    };
  }
  if (!isCapturedStatus(status)) {
    return { ok: false, status: 404, error: "Receipt not found." };
  }
  if (!String(row.receipt_no || "").trim()) {
    return { ok: false, status: 404, error: "Receipt not found." };
  }
  return { ok: true };
}

function receiptNumberMatches(row, receiptNo) {
  const requested = normalizeReceiptNo(receiptNo || "");
  if (!requested) return true;
  return normalizeReceiptNo(row && row.receipt_no) === requested;
}

module.exports = {
  TOKEN_TTL_MS,
  MIN_TOKEN_SECRET_LENGTH,
  validPaymentId,
  receiptAccessConfigured,
  issueReceiptAccessToken,
  verifyReceiptAccessToken,
  readVerifiedReceiptClaims,
  withReceiptAccessToken,
  donorVerificationMatches,
  receiptEligibility,
  receiptNumberMatches,
};
