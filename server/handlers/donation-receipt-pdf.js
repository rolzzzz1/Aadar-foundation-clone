const { applySecurityHeaders, getJsonBody, originIsAllowed } = require("../_lib/donation");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const { buildOfficialReceiptPdf } = require("../_lib/receiptPdfServer");
const {
  isStoreConfigured,
  fetchDonationByPaymentId,
  fetchDonationByReceiptNo,
} = require("../_lib/donationRecord");
const { donationRowToReceiptRecord } = require("../_lib/receiptRecord");
const {
  validPaymentId,
  receiptAccessConfigured,
  readVerifiedReceiptClaims,
  receiptEligibility,
  receiptNumberMatches,
} = require("../_lib/receiptAccess");
const { adminSessionCookiePresent, requireAdminSession } = require("../_lib/adminSession");

const MAX_BODY_BYTES = 8 * 1024;
const NOT_FOUND = {
  error: "Receipt not found. Please check your details or contact us with your payment ID.",
};

function safeFilename(filename) {
  const cleaned = String(filename || "aadar-donation-receipt.pdf").replace(/[^\w.\-]+/g, "_");
  return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
}

function requestPaymentId(body) {
  return String((body && (body.payment_id || body.paymentId)) || "").trim();
}

function requestReceiptNo(body) {
  return String((body && (body.receipt_no || body.receiptNo)) || "").trim();
}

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

  if (!applyRateLimit(req, res, LIMITS.receiptPdf)) return;

  const contentLength = Number(
    (req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0
  );
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "This request is too large. Please try again." });
  }

  if (!isStoreConfigured()) {
    return res.status(503).json({
      error: "Receipt download is not available yet. Please contact us with your payment ID.",
    });
  }

  const body = getJsonBody(req);
  if (body == null || typeof body !== "object") {
    return res.status(400).json({
      error: "We could not read your details. Please refresh the page and try again.",
    });
  }

  // Client donation details and verification flags are never used to build the PDF.
  const paymentId = requestPaymentId(body);
  const receiptNo = requestReceiptNo(body);
  const accessToken = requestAccessToken(body);
  const locale = body.locale === "hi" ? "hi" : "en";
  const adminRequest = adminSessionCookiePresent(req);

  if (adminRequest) {
    const admin = await requireAdminSession(req);
    if (!admin.ok) {
      return res.status(admin.status).json({ error: admin.error });
    }
  } else if (!receiptAccessConfigured()) {
    return res.status(503).json({
      error: "Receipt download is not available right now. Please try again later.",
    });
  }

  const tokenClaims = adminRequest ? null : readVerifiedReceiptClaims(accessToken);
  if (!adminRequest && !tokenClaims) {
    return res.status(404).json(NOT_FOUND);
  }

  if (!adminRequest && paymentId && paymentId !== tokenClaims.paymentId) {
    return res.status(404).json(NOT_FOUND);
  }

  const lookupPaymentId = adminRequest ? paymentId : tokenClaims.paymentId;

  if (!lookupPaymentId && !(adminRequest && receiptNo)) {
    return res.status(400).json({
      error: "Your receipt can be downloaded after the payment is confirmed.",
    });
  }

  if (lookupPaymentId && !validPaymentId(lookupPaymentId)) {
    return res.status(400).json({ error: "Please check the details you entered and try again." });
  }

  try {
    let row = null;
    if (lookupPaymentId) {
      row = await fetchDonationByPaymentId(lookupPaymentId);
    } else if (adminRequest && receiptNo) {
      row = await fetchDonationByReceiptNo(receiptNo);
    }

    if (!row) {
      return res.status(404).json(NOT_FOUND);
    }

    if (!receiptNumberMatches(row, receiptNo)) {
      return res.status(404).json(NOT_FOUND);
    }

    if (!adminRequest) {
      if (tokenClaims.receiptNo && !receiptNumberMatches(row, tokenClaims.receiptNo)) {
        return res.status(404).json(NOT_FOUND);
      }
    }

    const eligible = receiptEligibility(row);
    if (!eligible.ok) {
      if (!adminRequest) {
        return res.status(404).json(NOT_FOUND);
      }
      return res.status(eligible.status).json({ error: eligible.error });
    }

    const record = donationRowToReceiptRecord(row, { locale });
    const { buffer, filename } = await buildOfficialReceiptPdf(record);
    const name = safeFilename(filename);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Cache-Control", "no-store");
    res.status(200);
    return res.send(buffer);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("[receipt-pdf] download failed", err && err.message ? err.message : err);
    return res.status(500).json({
      error: "We could not prepare your receipt. Please wait a moment and try again.",
    });
  }
};
