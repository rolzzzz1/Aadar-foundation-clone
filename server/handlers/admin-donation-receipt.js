const {
  applySecurityHeaders,
  getJsonBody,
  isProduction,
  originIsAllowed,
} = require("../_lib/donation");
const {
  isStoreConfigured,
  fetchDonationByPaymentId,
  fetchDonationByReceiptNo,
  fetchDonationsByQrUtr,
  normalizeReceiptNo,
  upsertDonationRecord,
  updateManualDonationRecord,
  updateDonorDetails,
} = require("../_lib/donationRecord");
const { donationRowToReceiptRecord } = require("../_lib/receiptRecord");
const { withReceiptAccessToken } = require("../_lib/receiptAccess");
const { requireAdminSession } = require("../_lib/adminSession");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const {
  buildManualDonationRecord,
  buildDonorDetailUpdate,
  isAdminEditableReceipt,
  isRazorpayStaticQrRow,
  extractUtrFromPurpose,
  mergeQrPurpose,
} = require("../_lib/manualReceipt");

const MAX_BODY_BYTES = 8 * 1024;

function qrDonorPatch(existing, donorUpdate) {
  const utr = String(existing.utr || "").trim() || extractUtrFromPurpose(existing.purpose);
  const patch = { ...donorUpdate.patch };
  patch.purpose = mergeQrPurpose(existing.purpose, patch.purpose, utr);
  if (utr) patch.utr = utr;
  if (!String(patch.program_label || "").trim()) {
    patch.program_label = existing.program_label || "";
  }
  return patch;
}

async function saveQrDonorDetails(res, body, existing) {
  const status = String(existing.status || "").toLowerCase();
  if (status !== "captured") {
    return res.status(400).json({ error: "Only a completed payment can be updated." });
  }

  const donorUpdate = buildDonorDetailUpdate(body);
  if (!donorUpdate.ok) {
    return res.status(400).json({ error: donorUpdate.error });
  }

  const saved = await updateDonorDetails(existing.payment_id, qrDonorPatch(existing, donorUpdate));
  if (!saved.saved || !saved.row) {
    return res.status(502).json({ error: "The receipt could not be updated. Please try again." });
  }

  const updated = saved.row;
  return res.status(200).json({
    ok: true,
    created: false,
    updated: true,
    linked_qr: true,
    receipt_email_sent: false,
    payment_id: updated.payment_id,
    receipt_no: updated.receipt_no,
    donor_email: updated.donor_email,
    record: withReceiptAccessToken(
      donationRowToReceiptRecord(updated, { locale: body.locale === "hi" ? "hi" : "en" }),
      updated
    ),
  });
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res
      .status(405)
      .json({
        error: "This request could not be completed. Please refresh the page and try again.",
      });
  }

  if (!originIsAllowed(req)) {
    return res
      .status(403)
      .json({
        error: "This request could not be completed. Please refresh the page and try again.",
      });
  }

  if (!applyRateLimit(req, res, LIMITS.adminReceipt)) return;

  const contentLength = Number(
    (req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0
  );
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "This request is too large. Please try again." });
  }

  const body = getJsonBody(req);
  if (body == null || typeof body !== "object") {
    return res
      .status(400)
      .json({ error: "We could not read your details. Please refresh the page and try again." });
  }

  const auth = await requireAdminSession(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  if (!isStoreConfigured()) {
    return res.status(503).json({
      error: "Receipts cannot be saved right now. Please try again later.",
    });
  }

  if (body.update === true && body.donor_only === true) {
    const paymentId = String(body.payment_id || body.paymentId || "").trim();
    const receiptNo = normalizeReceiptNo(body.receipt_no || body.receiptNo || "");
    let existing = null;
    if (paymentId) existing = await fetchDonationByPaymentId(paymentId);
    else if (receiptNo) existing = await fetchDonationByReceiptNo(receiptNo);
    else {
      return res.status(400).json({ error: "Enter a payment ID or receipt number." });
    }

    if (!existing) {
      return res.status(404).json({ error: "Receipt not found." });
    }
    if (isAdminEditableReceipt(existing) && !isRazorpayStaticQrRow(existing)) {
      return res.status(400).json({
        error:
          "This receipt is for a UPI or bank transfer. Choose UPI or Bank transfer, then update it.",
      });
    }
    if (String(existing.status || "").toLowerCase() !== "captured") {
      return res.status(400).json({ error: "Only a completed payment can be updated." });
    }

    const donorUpdate = buildDonorDetailUpdate(body);
    if (!donorUpdate.ok) {
      return res.status(400).json({ error: donorUpdate.error });
    }

    const donorPatch = isRazorpayStaticQrRow(existing)
      ? qrDonorPatch(existing, donorUpdate)
      : donorUpdate.patch;
    const savedDonor = await updateDonorDetails(existing.payment_id, donorPatch);
    if (!savedDonor.saved || !savedDonor.row) {
      return res.status(502).json({ error: "The receipt could not be updated. Please try again." });
    }

    const updatedDonor = savedDonor.row;
    return res.status(200).json({
      ok: true,
      created: false,
      updated: true,
      donor_only: true,
      receipt_email_sent: false,
      payment_id: updatedDonor.payment_id,
      receipt_no: updatedDonor.receipt_no,
      donor_email: updatedDonor.donor_email,
      record: withReceiptAccessToken(
        donationRowToReceiptRecord(updatedDonor, {
          locale: body.locale === "hi" ? "hi" : "en",
        }),
        updatedDonor
      ),
    });
  }

  const built = buildManualDonationRecord(body);
  if (!built.ok) {
    return res.status(400).json({ error: built.error });
  }

  const updating = body.update === true;
  const isBank = built.record.payment_method === "bank_transfer";
  let qrMatch = null;
  if (!isBank) {
    const found = await fetchDonationsByQrUtr(built.refValue);
    if (!found.ok) {
      return res.status(502).json({
        error: "We could not check the existing QR payment. Please try again.",
      });
    }
    if (found.rows.length > 1) {
      return res.status(409).json({
        error:
          "More than one QR payment uses this UTR. Find that receipt with its Razorpay payment ID instead.",
      });
    }
    qrMatch = found.rows[0] || null;
  }

  if (qrMatch) {
    const submittedInr = Math.round(Number(built.record.amount_paise) / 100);
    const storedInr = Math.round((Number(qrMatch.amount_paise) || 0) / 100);
    if (!updating && submittedInr !== storedInr) {
      return res.status(409).json({
        error: `This UTR belongs to Razorpay QR payment ${qrMatch.payment_id} for ₹${storedInr}. Enter that amount so the existing record is updated.`,
        payment_id: qrMatch.payment_id,
        receipt_no: qrMatch.receipt_no || null,
      });
    }
    if (!updating && String(qrMatch.donor_name || "").trim()) {
      return res.status(409).json({
        error:
          "This QR payment already has donor details. Update that receipt instead of creating a new one.",
        payment_id: qrMatch.payment_id,
        receipt_no: qrMatch.receipt_no || null,
      });
    }
    return saveQrDonorDetails(res, body, qrMatch);
  }

  const existing = await fetchDonationByPaymentId(built.paymentId);

  if (updating) {
    if (!existing || !isAdminEditableReceipt(existing)) {
      return res.status(404).json({
        error: "No UPI or bank transfer receipt was found for this reference.",
      });
    }

    const savedUpdate = await updateManualDonationRecord(built.paymentId, built.record);
    if (!savedUpdate.saved || !savedUpdate.row) {
      return res.status(502).json({ error: "The receipt could not be updated. Please try again." });
    }

    const updated = savedUpdate.row;
    return res.status(200).json({
      ok: true,
      created: false,
      updated: true,
      receipt_email_sent: false,
      payment_id: updated.payment_id,
      receipt_no: updated.receipt_no,
      donor_email: updated.donor_email,
      record: withReceiptAccessToken(
        donationRowToReceiptRecord(updated, { locale: body.locale === "hi" ? "hi" : "en" }),
        updated
      ),
    });
  }

  if (existing && String(existing.status || "").toLowerCase() === "captured") {
    return res.status(409).json({
      error: "A receipt was already issued for this transaction reference.",
      payment_id: built.paymentId,
      receipt_no: existing.receipt_no || null,
      receipt_email_sent: !!existing.receipt_email_sent_at,
    });
  }

  const saved = await upsertDonationRecord(built.record);
  if (saved.reason === "duplicate_utr") {
    return res.status(409).json({
      error: "A receipt was already issued for this transaction reference.",
    });
  }
  if (!saved.saved) {
    if (!isProduction()) {
      return res.status(502).json({
        error: "The receipt could not be saved. Please try again.",
        reason: saved.reason,
      });
    }
    return res.status(502).json({ error: "The receipt could not be saved. Please try again." });
  }

  const row = saved.row || (await fetchDonationByPaymentId(built.paymentId));
  if (!row) {
    return res.status(502).json({ error: "The receipt could not be saved. Please try again." });
  }

  const locale = body.locale === "hi" ? "hi" : "en";

  return res.status(200).json({
    ok: true,
    created: !!saved.created,
    receipt_email_sent: false,
    payment_id: row.payment_id,
    receipt_no: row.receipt_no,
    donor_email: row.donor_email,
    record: withReceiptAccessToken(donationRowToReceiptRecord(row, { locale }), row),
  });
};
