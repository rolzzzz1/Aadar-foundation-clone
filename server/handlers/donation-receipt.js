const {
  applySecurityHeaders,
  getJsonBody,
  isProduction,
  originIsAllowed,
} = require("../_lib/donation");
const { isStoreConfigured, fetchDonationByPaymentId } = require("../_lib/donationRecord");
const { donationRowToReceiptRecord } = require("../_lib/receiptRecord");
const {
  validPaymentId,
  withReceiptAccessToken,
  receiptAccessConfigured,
  readVerifiedReceiptClaims,
  donorVerificationMatches,
  receiptNumberMatches,
} = require("../_lib/receiptAccess");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const { readDonorFactors } = require("../_lib/receiptContact");

const MAX_BODY_BYTES = 2 * 1024;

const NOT_FOUND = {
  error: "Receipt not found. Please check your details or contact us with your payment ID.",
};

function requestAccessToken(body) {
  return String(
    (body && (body.access_token || body.receipt_access_token || body.receiptAccessToken)) || ""
  ).trim();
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

  if (!applyRateLimit(req, res, LIMITS.receipt)) return;

  const contentLength = Number(
    (req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0
  );
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "This request is too large. Please try again." });
  }

  if (!isStoreConfigured() || !receiptAccessConfigured()) {
    return res.status(503).json({
      error: "Receipt lookup is not available yet. Please contact us with your payment ID.",
    });
  }

  const body = getJsonBody(req);
  if (body == null || typeof body !== "object") {
    return res
      .status(400)
      .json({ error: "We could not read your details. Please refresh the page and try again." });
  }

  const accessToken = requestAccessToken(body);
  const tokenClaims = accessToken ? readVerifiedReceiptClaims(accessToken) : null;
  const paymentId = String(body.payment_id || body.paymentId || "").trim();

  if (accessToken && !tokenClaims) {
    return res.status(404).json(NOT_FOUND);
  }

  if (!tokenClaims) {
    const factors = readDonorFactors(body);
    if (!validPaymentId(paymentId) || factors.provided < 2) {
      return res.status(400).json({ error: "Please check the details you entered and try again." });
    }
  }

  if (tokenClaims && paymentId && paymentId !== tokenClaims.paymentId) {
    return res.status(404).json(NOT_FOUND);
  }

  const lookupPaymentId = tokenClaims ? tokenClaims.paymentId : paymentId;

  try {
    const row = await fetchDonationByPaymentId(lookupPaymentId);
    if (!row) {
      return res.status(404).json(NOT_FOUND);
    }

    if (tokenClaims) {
      if (tokenClaims.receiptNo && !receiptNumberMatches(row, tokenClaims.receiptNo)) {
        return res.status(404).json(NOT_FOUND);
      }
    } else if (!donorVerificationMatches(row, body)) {
      return res.status(404).json(NOT_FOUND);
    }

    const status = String(row.status || "").toLowerCase();
    if (status !== "captured" || !String(row.receipt_no || "").trim()) {
      return res.status(404).json(NOT_FOUND);
    }

    const locale = body.locale === "hi" ? "hi" : "en";
    const record = withReceiptAccessToken(donationRowToReceiptRecord(row, { locale }), row);

    return res.status(200).json({
      ok: true,
      record,
    });
  } catch (err) {
    if (!isProduction()) {
      return res.status(502).json({
        error: "We could not find your receipt right now. Please try again.",
        details: err.message,
      });
    }
    return res.status(502).json({
      error: "We could not find your receipt right now. Please try again.",
    });
  }
};
