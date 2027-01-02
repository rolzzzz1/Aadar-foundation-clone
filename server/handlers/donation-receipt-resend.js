const {
  applySecurityHeaders,
  getJsonBody,
  originIsAllowed,
  paymentsAreEnabled,
  paymentsDisabledResponse,
  validateRzpId,
} = require("../_lib/donation");
const { fetchDonationByPaymentId } = require("../_lib/donationRecord");
const {
  trySendReceiptEmail,
  isEmailConfigured,
  userFacingReceiptEmailError,
} = require("../_lib/receiptEmail");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const { verifyReceiptAccessToken } = require("../_lib/receiptAccess");

/**
 * Re-send donation receipt email.
 * POST { payment_id, access_token, force?: false }
 * Accepts a valid receipt access token, or RECEIPT_RESEND_SECRET when that secret is configured.
 */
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

  if (!applyRateLimit(req, res, LIMITS.confirm)) return;

  if (!paymentsAreEnabled()) {
    return res.status(503).json(paymentsDisabledResponse());
  }

  if (!isEmailConfigured()) {
    return res.status(503).json({
      error: "Receipt email is not available right now. Please try again later.",
    });
  }

  const resendSecret = process.env.RECEIPT_RESEND_SECRET || "";
  const body = getJsonBody(req) || {};
  const paymentId = String(body.payment_id || body.paymentId || "").trim();
  const providedSecret = String(body.secret || req.headers["x-receipt-resend-secret"] || "").trim();
  const accessToken = String(
    body.access_token || body.receipt_access_token || body.receiptAccessToken || ""
  ).trim();
  const secretOk = Boolean(resendSecret) && providedSecret === resendSecret;
  const tokenOk = verifyReceiptAccessToken(accessToken, paymentId, body.receipt_no || body.receiptNo);

  if (!secretOk && !tokenOk) {
    return res.status(403).json({
      error: "This request could not be completed. Please refresh the page and try again.",
    });
  }

  if (!validateRzpId(paymentId)) {
    return res.status(400).json({ error: "Please check the payment details and try again." });
  }

  const row = await fetchDonationByPaymentId(paymentId);
  if (!row) {
    return res.status(404).json({ error: "Receipt not found." });
  }

  const locale = body.locale === "hi" ? "hi" : "en";
  const result = await trySendReceiptEmail(row, {
    locale,
    forceResend: body.force === true,
  });

  if (!result.sent) {
    return res.status(200).json({
      ok: false,
      reason: result.reason || "send_failed",
      error: userFacingReceiptEmailError(result.reason, result.detail),
    });
  }

  return res.status(200).json({
    ok: true,
    email: row.donor_email,
    resend_id: result.id,
  });
};
