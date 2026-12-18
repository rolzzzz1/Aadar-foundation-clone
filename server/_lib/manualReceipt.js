const { sanitizeText, NAME_MAX, EMAIL_MAX } = require("./donation");
const {
  validateUtr,
  normalizeUtr,
  upiPaymentId,
  validatePaidAt,
  normalizePan,
  normalizeContact,
} = require("./upiReceipt");

const BANK_REF_MIN = 6;
const BANK_REF_MAX = 30;
const BANK_REF_REGEX = /^[A-Z0-9]{6,30}$/;

function normalizeBankRef(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, BANK_REF_MAX);
}

function validateBankRef(value) {
  const normalized = normalizeBankRef(value);
  if (normalized.length < BANK_REF_MIN || !BANK_REF_REGEX.test(normalized)) {
    return {
      ok: false,
      value: normalized,
      error: "Enter the bank transfer reference from the bank SMS or receipt.",
    };
  }
  return { ok: true, value: normalized };
}

function bankPaymentId(ref) {
  return `bank_${normalizeBankRef(ref)}`;
}

/**
 * Build a captured donation row for admin-issued UPI/QR or bank transfer receipts.
 */
function buildManualDonationRecord(body) {
  const method = String(body.payment_method || body.paymentMethod || "upi")
    .trim()
    .toLowerCase();
  const isBank = method === "bank_transfer" || method === "bank";

  let refValue;
  let paymentId;
  let orderId;
  let source;

  if (isBank) {
    const refCheck = validateBankRef(body.transaction_ref || body.bank_ref || body.utr);
    if (!refCheck.ok) return { ok: false, error: refCheck.error };
    refValue = refCheck.value;
    paymentId = bankPaymentId(refValue);
    orderId = "bank_transfer";
    source = "bank_transfer";
  } else {
    const utrCheck = validateUtr(body.utr || body.transaction_ref || body.upi_ref);
    if (!utrCheck.ok) return { ok: false, error: utrCheck.error };
    refValue = utrCheck.value;
    paymentId = upiPaymentId(refValue);
    orderId = "upi_qr";
    source = "upi_qr";
  }

  const amountInr = Math.round(Number(body.amount_inr ?? body.amountInr ?? body.amount));
  if (!Number.isFinite(amountInr) || amountInr < 1 || amountInr > 500000) {
    return { ok: false, error: "Enter the donation amount in whole rupees." };
  }

  const paidAtCheck = validatePaidAt(body.paid_at || body.paidAt);
  if (!paidAtCheck.ok) return { ok: false, error: paidAtCheck.error };

  const pan = normalizePan(body.donor_pan || body.pan);
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
    return { ok: false, error: "Enter a valid PAN (e.g. ABCDE1234F)." };
  }

  const name = sanitizeText(body.donor_name || body.name || "", NAME_MAX);
  if (!name) return { ok: false, error: "Donor name is required." };

  const contact = normalizeContact(body.donor_contact || body.contact || body.mobile);
  if (contact.length !== 10) return { ok: false, error: "Enter a valid 10-digit mobile number." };

  const email = sanitizeText(body.donor_email || body.email || "", EMAIL_MAX).toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }

  const address = sanitizeText(body.donor_address || body.address || "", 200);
  const state = sanitizeText(body.donor_state || body.state || "", 80);
  const city = sanitizeText(body.donor_city || body.city || "", 80);
  const pin = sanitizeText(body.donor_pin || body.pin || "", 6);
  if (!address || !state || !city || pin.length !== 6) {
    return {
      ok: false,
      error: "Enter the full address, including state, city, and a 6-digit PIN code.",
    };
  }

  return {
    ok: true,
    record: {
      payment_id: paymentId,
      order_id: orderId,
      // Official AADAR-YYYY-###### assigned in upsertDonationRecord
      receipt_no: "",
      amount_paise: amountInr * 100,
      currency: "INR",
      status: "captured",
      donor_name: name,
      donor_father_or_husband: sanitizeText(
        body.donor_father_or_husband || body.fatherOrHusbandName || "",
        NAME_MAX
      ),
      donor_email: email,
      donor_contact: contact,
      donor_pan: pan,
      donor_address: address,
      donor_state: state,
      donor_city: city,
      donor_pin: pin,
      program_label: sanitizeText(body.program_label || body.programLabel || "", 120),
      purpose: sanitizeText(body.purpose || body.note || "", 240),
      payment_method: isBank ? "bank_transfer" : "upi_qr",
      ...(isBank ? {} : { utr: refValue }),
      source,
      created_at: paidAtCheck.value,
      updated_at: new Date().toISOString(),
    },
    paymentId,
    refValue,
  };
}

function buildDonorDetailUpdate(body) {
  const name = sanitizeText(body.donor_name || body.name || "", NAME_MAX);
  if (!name) return { ok: false, error: "Donor name is required." };

  const contact = normalizeContact(body.donor_contact || body.contact || body.mobile);
  if (contact.length !== 10) {
    return { ok: false, error: "Enter a valid 10-digit mobile number." };
  }

  const email = sanitizeText(body.donor_email || body.email || "", EMAIL_MAX).toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address." };
  }

  const pan = normalizePan(body.donor_pan || body.pan);
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
    return { ok: false, error: "Enter a valid PAN (e.g. ABCDE1234F)." };
  }

  const address = sanitizeText(body.donor_address || body.address || "", 200);
  const state = sanitizeText(body.donor_state || body.state || "", 80);
  const city = sanitizeText(body.donor_city || body.city || "", 80);
  const pin = sanitizeText(body.donor_pin || body.pin || "", 6).replace(/\D/g, "");
  if (!address || !state || !city || pin.length !== 6) {
    return {
      ok: false,
      error: "Enter the full address, including state, city, and a 6-digit PIN code.",
    };
  }

  return {
    ok: true,
    patch: {
      donor_name: name,
      donor_father_or_husband: sanitizeText(
        body.donor_father_or_husband || body.fatherOrHusbandName || "",
        NAME_MAX
      ),
      donor_email: email,
      donor_contact: contact,
      donor_pan: pan,
      donor_address: address,
      donor_state: state,
      donor_city: city,
      donor_pin: pin,
      program_label: sanitizeText(body.program_label || body.programLabel || "", 120),
      purpose: sanitizeText(body.purpose || body.note || "", 240),
    },
  };
}

function isRazorpayStaticQrRow(row) {
  if (!row) return false;
  const id = String(row.payment_id || "");
  if (!id.startsWith("pay_")) return false;
  return String(row.source || "").toLowerCase() === "razorpay_qr";
}

function extractUtrFromPurpose(purpose) {
  const match = String(purpose || "").match(/UTR\s+([A-Z0-9]{10,22})/i);
  return match ? match[1].toUpperCase() : "";
}

/** Column value when present, otherwise the "UTR {value}" marker still stored in purpose. */
function resolveStoredUtr(row) {
  const fromColumn = normalizeUtr(row && row.utr);
  if (fromColumn.length >= 10) return fromColumn;
  return extractUtrFromPurpose(row && row.purpose);
}

/**
 * Keep the stored "UTR …" marker when an admin note is added to a QR payment.
 */
function mergeQrPurpose(existingPurpose, adminPurpose, utr) {
  const marker = utr ? `UTR ${String(utr).toUpperCase()}` : "";
  const existing = String(existingPurpose || "").trim();
  const note = String(adminPurpose || "").trim();
  if (!note) return existing.slice(0, 240);
  if (!marker) return note.slice(0, 240);
  if (note.toUpperCase().includes(marker)) return note.slice(0, 240);
  if (!existing) return `Razorpay Static QR donation · ${marker} · ${note}`.slice(0, 240);
  if (existing.toUpperCase().includes(note.toUpperCase())) return existing.slice(0, 240);
  return `${existing} · ${note}`.slice(0, 240);
}

function isAdminEditableReceipt(row) {
  if (!row) return false;
  const source = String(row.source || "").toLowerCase();
  const method = String(row.payment_method || "").toLowerCase();
  const id = String(row.payment_id || "");
  return (
    source === "upi_qr" ||
    source === "bank_transfer" ||
    method === "upi_qr" ||
    method === "bank_transfer" ||
    id.startsWith("upi_") ||
    id.startsWith("bank_")
  );
}

module.exports = {
  normalizeBankRef,
  validateBankRef,
  bankPaymentId,
  buildManualDonationRecord,
  buildDonorDetailUpdate,
  isAdminEditableReceipt,
  isRazorpayStaticQrRow,
  extractUtrFromPurpose,
  resolveStoredUtr,
  mergeQrPurpose,
};
