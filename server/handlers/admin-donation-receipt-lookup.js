const {
  applySecurityHeaders,
  getJsonBody,
  isProduction,
  originIsAllowed,
  validateEmail,
} = require("../_lib/donation");
const {
  isStoreConfigured,
  fetchDonationByPaymentId,
  fetchDonationByReceiptNo,
  fetchDonationsByContact,
  fetchDonationsByPaidAtRange,
  isReceiptInPaidAtRange,
  fetchDonationsByQrUtr,
  normalizeReceiptNo,
} = require("../_lib/donationRecord");
const { donationRowToReceiptRecord } = require("../_lib/receiptRecord");
const { applyRateLimit, LIMITS } = require("../_lib/rateLimit");
const { parseDateRange } = require("../_lib/donationDateRange");
const { parseContactLookup } = require("../_lib/receiptContact");
const { trySendReceiptEmail, isEmailConfigured } = require("../_lib/receiptEmail");
const {
  fetchEmailSummaries,
  emailDeliveryForPayment,
  fetchDonationsWithFailedEmail,
} = require("../_lib/receiptEmailAttempts");
const { validateUtr, upiPaymentId } = require("../_lib/upiReceipt");
const {
  validateBankRef,
  bankPaymentId,
  isAdminEditableReceipt,
  isRazorpayStaticQrRow,
  resolveStoredUtr,
} = require("../_lib/manualReceipt");

const MAX_BODY_BYTES = 2 * 1024;

function adminSecretFromRequest(req, body) {
  return String(
    (body && body.secret) ||
      (req.headers &&
        (req.headers["x-admin-receipt-secret"] || req.headers["X-Admin-Receipt-Secret"])) ||
      ""
  ).trim();
}

function adminUsernameFromRequest(req, body) {
  return String(
    (body && (body.username || body.admin_username)) ||
      (req.headers &&
        (req.headers["x-admin-receipt-username"] || req.headers["X-Admin-Receipt-Username"])) ||
      ""
  ).trim();
}

function verifyAdminSecret(req, body) {
  const configured = String(process.env.ADMIN_RECEIPT_SECRET || "").trim();
  const configuredUsername = String(process.env.ADMIN_RECEIPT_USERNAME || "").trim();
  if (!configured) {
    if (isProduction()) {
      return { ok: false, status: 503, error: "Receipt lookup is not available right now." };
    }
    return { ok: true };
  }

  if (configuredUsername) {
    const providedUser = adminUsernameFromRequest(req, body);
    if (providedUser !== configuredUsername) {
      return { ok: false, status: 403, error: "Invalid admin credentials." };
    }
  }

  const provided = adminSecretFromRequest(req, body);
  if (provided !== configured) {
    return { ok: false, status: 403, error: "Invalid admin credentials." };
  }
  return { ok: true };
}

async function summarizeRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const summaries = await fetchEmailSummaries(list);
  return list.map((row) => {
    const summary = summaries.get(Number(row && row.id));
    return summary ? { ...summarizeRow(row), emailDelivery: summary } : summarizeRow(row);
  });
}

function summarizeRow(row) {
  return {
    paymentId: row.payment_id || "",
    receiptNo: row.receipt_no || "",
    amountInr: Math.round((Number(row.amount_paise) || 0) / 100),
    currency: row.currency || "INR",
    paidAt: row.created_at || "",
    programLabel: row.program_label || "",
    purpose: row.purpose || "",
    utr: resolveStoredUtr(row),
    source: row.source || "",
  };
}

function normalizeMobile(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function rejectInvalidRange(res, parsed) {
  if (parsed.ok) return false;
  res.status(400).json({ error: parsed.error, code: parsed.code });
  return true;
}

function noDonationsInRange(res) {
  return res.status(404).json({
    error: "No donations found in this date range.",
    code: "no_donations_in_range",
  });
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!originIsAllowed(req)) {
    return res.status(403).json({ error: "Forbidden" });
  }

  if (!applyRateLimit(req, res, LIMITS.adminReceipt)) return;

  const contentLength = Number(
    (req.headers && (req.headers["content-length"] || req.headers["Content-Length"])) || 0
  );
  if (contentLength > MAX_BODY_BYTES) {
    return res.status(413).json({ error: "Payload too large" });
  }

  const body = getJsonBody(req);
  if (body == null || typeof body !== "object") {
    return res.status(400).json({ error: "Invalid request body." });
  }

  const auth = verifyAdminSecret(req, body);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  if (!isStoreConfigured()) {
    return res.status(503).json({
      error: "Receipt lookup is not available yet. Please contact us.",
    });
  }

  const locale = body.locale === "hi" ? "hi" : "en";
  let mode = String(body.mode || body.lookup_type || body.contact_type || "")
    .trim()
    .toLowerCase();

  // Infer mode from payload fields when clients omit / send an older mode string.
  if (!mode || mode === "contact") {
    if (body.donor_email || body.email) mode = "email";
    else if (body.donor_contact || body.mobile) mode = "mobile";
    else if (body.receipt_no || body.receiptNo) mode = "receipt_no";
    else if (body.payment_id || body.paymentId) mode = "payment_id";
  }

  try {
    if (mode === "date_range") {
      const dates = parseDateRange(body);
      if (rejectInvalidRange(res, dates)) return;
      if (!dates.range) {
        return res.status(400).json({
          error: "Choose a From date and a To date.",
          code: "invalid_date_range",
        });
      }

      const rows = await fetchDonationsByPaidAtRange(dates.range, 25);
      if (!rows.length) return noDonationsInRange(res);

      return res.status(200).json({
        ok: true,
        mode: "date_range",
        donations: await summarizeRows(rows),
        truncated: rows.length >= 25,
      });
    }

    if (mode === "mobile") {
      const contact = parseContactLookup({
        contact_type: "mobile",
        donor_contact: normalizeMobile(body.donor_contact || body.value || body.mobile),
      });
      if (!contact.ok) {
        return res.status(400).json({ error: "Please enter a valid 10-digit mobile number." });
      }

      const dates = parseDateRange(body);
      if (rejectInvalidRange(res, dates)) return;

      const rows = await fetchDonationsByContact(contact, 25, dates.range);
      if (!rows.length) {
        if (dates.range) return noDonationsInRange(res);
        return res.status(404).json({ error: "No donations found for this mobile number." });
      }

      return res.status(200).json({
        ok: true,
        mode: "mobile",
        donations: await summarizeRows(rows),
      });
    }

    if (mode === "email") {
      const contact = parseContactLookup({
        contact_type: "email",
        donor_email: body.donor_email || body.value || body.email,
      });
      if (!contact.ok) {
        return res.status(400).json({ error: "Please enter a valid email address." });
      }

      const dates = parseDateRange(body);
      if (rejectInvalidRange(res, dates)) return;

      const rows = await fetchDonationsByContact(contact, 25, dates.range);
      if (!rows.length) {
        if (dates.range) return noDonationsInRange(res);
        return res.status(404).json({ error: "No donations found for this email address." });
      }

      return res.status(200).json({
        ok: true,
        mode: "email",
        donations: await summarizeRows(rows),
      });
    }

    if (mode === "receipt_no" || mode === "receipt") {
      const receiptNo = normalizeReceiptNo(body.receipt_no || body.receiptNo || body.value);
      if (!receiptNo) {
        return res.status(400).json({ error: "Please enter a receipt number." });
      }

      const dates = parseDateRange(body);
      if (rejectInvalidRange(res, dates)) return;

      const row = await fetchDonationByReceiptNo(receiptNo);
      if (!row) {
        return res.status(404).json({ error: "Receipt not found." });
      }
      if (dates.range && !(await isReceiptInPaidAtRange(receiptNo, dates.range))) {
        return noDonationsInRange(res);
      }

      return res.status(200).json({
        ok: true,
        mode: "receipt_no",
        donations: await summarizeRows([row]),
        record: donationRowToReceiptRecord(row, { locale }),
        email_delivery: await emailDeliveryForPayment(row.payment_id),
      });
    }

    if (mode === "payment_id" || mode === "payment") {
      const paymentId = String(body.payment_id || body.paymentId || body.value || "").trim();
      if (!paymentId) {
        return res.status(400).json({ error: "Please enter a payment ID." });
      }

      const row = await fetchDonationByPaymentId(paymentId);
      if (!row) {
        return res.status(404).json({ error: "Receipt not found." });
      }

      return res.status(200).json({
        ok: true,
        mode: "payment_id",
        record: donationRowToReceiptRecord(row, { locale }),
        email_delivery: await emailDeliveryForPayment(row.payment_id),
      });
    }

    if (mode === "transaction_ref") {
      const method = String(body.payment_method || body.paymentMethod || "upi")
        .trim()
        .toLowerCase();
      const isBank = method === "bank" || method === "bank_transfer";
      const refCheck = isBank
        ? validateBankRef(body.transaction_ref || body.bank_ref || body.value)
        : validateUtr(body.transaction_ref || body.utr || body.value);
      if (!refCheck.ok) {
        return res.status(400).json({ error: refCheck.error });
      }

      const paymentId = isBank ? bankPaymentId(refCheck.value) : upiPaymentId(refCheck.value);
      let row = null;
      if (!isBank) {
        const found = await fetchDonationsByQrUtr(refCheck.value);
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
        row = found.rows[0] || null;
      }
      if (!row) row = await fetchDonationByPaymentId(paymentId);
      if (!row || (!isAdminEditableReceipt(row) && !isRazorpayStaticQrRow(row))) {
        return res.status(404).json({
          error: "No UPI or bank transfer receipt was found for this reference.",
        });
      }

      return res.status(200).json({
        ok: true,
        mode: "transaction_ref",
        payment_id: row.payment_id,
        receipt_no: row.receipt_no || null,
        record: donationRowToReceiptRecord(row, { locale }),
        email_delivery: await emailDeliveryForPayment(row.payment_id),
      });
    }

    if (mode === "email_failures") {
      const found = await fetchDonationsWithFailedEmail();
      if (!found.ok && found.reason === "not_ready") {
        return res.status(503).json({
          error: "Receipt email tracking is not available yet.",
          code: "email_tracking_unavailable",
        });
      }
      if (!found.ok) {
        return res.status(502).json({
          error: "Could not look up receipt emails right now. Please try again.",
        });
      }
      if (!found.rows.length) {
        return res.status(404).json({
          error: "No failed receipt emails.",
          code: "no_email_failures",
        });
      }
      return res.status(200).json({
        ok: true,
        mode: "email_failures",
        donations: await summarizeRows(found.rows),
      });
    }

    if (mode === "resend_email" || mode === "email_receipt") {
      if (!isEmailConfigured()) {
        return res.status(503).json({
          error: "Email is not set up yet, so the receipt could not be sent.",
        });
      }

      const paymentId = String(body.payment_id || body.paymentId || "").trim();
      const receiptNo = normalizeReceiptNo(body.receipt_no || body.receiptNo || "");
      let row = null;
      if (paymentId) {
        row = await fetchDonationByPaymentId(paymentId);
      } else if (receiptNo) {
        row = await fetchDonationByReceiptNo(receiptNo);
      } else {
        return res.status(400).json({ error: "Enter a payment ID or receipt number." });
      }

      if (!row) {
        return res.status(404).json({ error: "Receipt not found." });
      }

      const donorEmail = String(row.donor_email || "").trim();
      const rawTo = body.to_email || body.toEmail || "";
      let toEmail = "";
      if (String(rawTo).trim()) {
        const checked = validateEmail(rawTo);
        if (!checked.ok) {
          return res.status(400).json({ error: "Enter a valid email address." });
        }
        toEmail = checked.value;
      }
      if (!toEmail && !donorEmail) {
        return res.status(400).json({ error: "This receipt has no donor email address." });
      }

      const emailResult = await trySendReceiptEmail(row, {
        locale,
        forceResend: true,
        toEmail: toEmail || undefined,
      });

      if (!emailResult.sent) {
        const reason = emailResult.reason || "send_failed";
        const messages = {
          no_email: "This receipt has no donor email address.",
          not_captured: "Only a completed payment can be emailed.",
          missing_row: "Receipt not found.",
          send_failed: "Could not send the receipt email. Please try again.",
          duplicate_request: "A receipt email is already being sent for this donation.",
        };
        if (reason === "duplicate_request") {
          return res.status(409).json({
            error: messages.duplicate_request,
            reason,
            code: "duplicate_request",
          });
        }
        const base = messages[reason] || "Could not send the receipt email.";
        const detail = emailResult.detail ? String(emailResult.detail).slice(0, 240) : "";
        return res.status(502).json({
          error: detail ? `${base} ${detail}` : base,
          reason,
          detail: detail || undefined,
        });
      }

      return res.status(200).json({
        ok: true,
        mode: "resend_email",
        email: emailResult.email || toEmail || donorEmail,
        payment_id: row.payment_id,
        receipt_no: row.receipt_no || null,
        resend_id: emailResult.id || null,
        email_delivery: await emailDeliveryForPayment(row.payment_id),
      });
    }

    return res.status(400).json({
      error: "Choose email, mobile number, receipt number, or payment ID, then try again.",
    });
  } catch (err) {
    if (!isProduction()) {
      return res.status(502).json({
        error: "Could not look up donations right now. Please try again.",
        details: err.message,
      });
    }
    return res.status(502).json({
      error: "Could not look up donations right now. Please try again.",
    });
  }
};
