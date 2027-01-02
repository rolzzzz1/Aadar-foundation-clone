const {
  applySecurityHeaders,
  getJsonBody,
  isProduction,
  originIsAllowed,
} = require("../_lib/donation");
const { isStoreConfigured, fetchDonationsByContact } = require("../_lib/donationRecord");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const { readDonorFactors } = require("../_lib/receiptContact");
const {
  issueReceiptAccessToken,
  receiptAccessConfigured,
  donorVerificationMatches,
} = require("../_lib/receiptAccess");

const MAX_BODY_BYTES = 1024;

const NOT_FOUND = {
  error: "No donations found. Please check your details.",
};

function summarizeVerifiedRow(row) {
  return {
    amountInr: Math.round((Number(row.amount_paise) || 0) / 100),
    currency: row.currency || "INR",
    paidAt: row.created_at || "",
    programLabel: row.program_label || "",
    accessToken: issueReceiptAccessToken(row),
  };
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

  if (!applyRateLimit(req, res, LIMITS.receiptList)) return;

  const contentLength = Number(
    (req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0
  );
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "This request is too large. Please try again." });
  }

  if (!isStoreConfigured() || !receiptAccessConfigured()) {
    return res.status(503).json({
      error: "Receipt lookup is not available yet. Please contact us.",
    });
  }

  const body = getJsonBody(req);
  const factors = readDonorFactors(body);
  if (factors.provided < 2 || (!factors.email && !factors.mobile)) {
    return res.status(400).json({ error: "Please check the details you entered and try again." });
  }

  const contact = factors.email
    ? { ok: true, type: "email", value: factors.email }
    : { ok: true, type: "mobile", value: factors.mobile };

  try {
    const rows = await fetchDonationsByContact(contact);
    const matched = rows.filter(
      (row) => String(row.receipt_no || "").trim() && donorVerificationMatches(row, body)
    );
    if (!matched.length) {
      return res.status(404).json(NOT_FOUND);
    }

    const donations = matched
      .map(summarizeVerifiedRow)
      .filter((item) => item.accessToken);
    if (!donations.length) {
      return res.status(503).json({
        error: "Receipt lookup is not available yet. Please contact us.",
      });
    }

    return res.status(200).json({
      ok: true,
      donations,
    });
  } catch (err) {
    if (!isProduction()) {
      return res.status(502).json({
        error: "We could not load your donations right now. Please try again.",
        details: err.message,
      });
    }
    return res.status(502).json({
      error: "We could not load your donations right now. Please try again.",
    });
  }
};
