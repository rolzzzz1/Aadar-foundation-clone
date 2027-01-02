const { applySecurityHeaders, getJsonBody, originIsAllowed } = require("../_lib/donation");
const { isStoreConfigured, fetchDonationByPaymentId } = require("../_lib/donationRecord");
const { donationRowToReceiptRecord } = require("../_lib/receiptRecord");
const {
  withReceiptAccessToken,
  receiptAccessConfigured,
  donorVerificationMatches,
} = require("../_lib/receiptAccess");
const { trySendReceiptEmail } = require("../_lib/receiptEmail");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const { validateUtr, upiPaymentId } = require("../_lib/upiReceipt");
const { readDonorFactors } = require("../_lib/receiptContact");

const MAX_BODY_BYTES = 4 * 1024;

const NOT_FOUND = {
  error:
    "Receipt not found. Please check your details or contact us with your transaction reference.",
};

function amountsMatch(row, amountInr) {
  if (!Number.isFinite(amountInr) || amountInr <= 0) return true;
  const stored = Math.round((Number(row.amount_paise) || 0) / 100);
  return stored === Math.round(amountInr);
}

function requestAmountInr(body) {
  return Number(body && (body.amount_inr ?? body.amountInr ?? body.amount));
}

async function respondWithRow(res, row, options = {}) {
  const captured = String(row.status || "").toLowerCase() === "captured";
  if (!captured || !String(row.receipt_no || "").trim()) {
    return res.status(404).json(NOT_FOUND);
  }

  let receiptEmail = null;
  if (options.sendEmail && row.donor_email) {
    // Recipient is always the verified donor email stored in the database.
    receiptEmail = await trySendReceiptEmail(row, { locale: options.locale || "en" });
    if (receiptEmail.sent) {
      row = (await fetchDonationByPaymentId(row.payment_id)) || row;
    }
  }

  return res.status(200).json({
    ok: true,
    created: false,
    receipt_email_sent: !!(receiptEmail && receiptEmail.sent),
    record: withReceiptAccessToken(
      donationRowToReceiptRecord(row, { locale: options.locale || "en" }),
      row
    ),
  });
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      error: "This request could not be completed. Please refresh the page and try again.",
    });
  }

  if (!originIsAllowed(req)) {
    return res.status(403).json({
      error: "This request could not be completed. Please refresh the page and try again.",
    });
  }

  if (!applyRateLimit(req, res, LIMITS.receiptUpi)) return;

  const contentLength = Number(
    (req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0
  );
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "This request is too large. Please try again." });
  }

  if (!isStoreConfigured() || !receiptAccessConfigured()) {
    return res.status(503).json({
      error:
        "Receipt lookup is not available yet. Please contact us with your transaction reference.",
    });
  }

  const body = getJsonBody(req);
  if (body == null || typeof body !== "object") {
    return res
      .status(400)
      .json({ error: "We could not read your details. Please refresh the page and try again." });
  }

  const locale = body.locale === "hi" ? "hi" : "en";
  const lookupOnly = body.lookup_only === true || body.mode === "lookup";

  const utrCheck = validateUtr(body.utr || body.transaction_ref || body.upi_ref);
  if (!utrCheck.ok) {
    return res.status(400).json({ error: "Please check the details you entered and try again." });
  }

  const factors = readDonorFactors(body);
  if (factors.provided < 2) {
    return res.status(400).json({ error: "Please check the details you entered and try again." });
  }

  const paymentId = upiPaymentId(utrCheck.value);
  const existing = await fetchDonationByPaymentId(paymentId);
  if (!existing || !donorVerificationMatches(existing, body)) {
    return res.status(404).json(NOT_FOUND);
  }

  const amountInr = requestAmountInr(body);
  if (!amountsMatch(existing, amountInr)) {
    return res.status(404).json(NOT_FOUND);
  }

  if (lookupOnly) {
    return respondWithRow(res, existing, { locale });
  }

  if (!Number.isFinite(amountInr) || amountInr <= 0) {
    return res.status(400).json({ error: "Please check the details you entered and try again." });
  }

  return respondWithRow(res, existing, {
    locale,
    sendEmail: !existing.receipt_email_sent_at,
  });
};
