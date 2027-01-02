/**
 * Optional permanent donation log (Supabase). When env vars are unset, records stay
 * in Razorpay Dashboard + donor sessionStorage only (MVP).
 */

const { isProduction, formatGeneralDonationLabel } = require("./donation");
const { paidAtIstFilter } = require("./donationDateRange");
const { extractUtrFromPurpose } = require("./manualReceipt");
const { normalizeUtr } = require("./upiReceipt");
const {
  isOfficialReceiptNo,
  allocateOfficialReceiptNo,
  resolveReceiptNo,
  parseOfficialReceiptNo,
} = require("./receiptNumber");

const DONATION_SELECT_FIELDS =
  "id,payment_id,order_id,receipt_no,amount_paise,currency,status,donor_name,donor_father_or_husband,donor_email,donor_contact,donor_pan,donor_address,donor_state,donor_city,donor_pin,program_label,purpose,payment_method,source,created_at,receipt_email_sent_at";

/** False after PostgREST says the utr column is not in the schema yet. */
let utrColumnAvailable = true;

function columnUtr(value) {
  const normalized = normalizeUtr(value);
  if (!normalized || normalized.length < 10) return "";
  return normalized;
}

function donationSelectList() {
  return utrColumnAvailable ? `${DONATION_SELECT_FIELDS},utr` : DONATION_SELECT_FIELDS;
}

function isMissingUtrColumn(status, detail) {
  const text = String(detail || "");
  return (status === 400 || status === 404) && /utr/i.test(text) && /column|schema/i.test(text);
}

function payloadWithUtr(record) {
  const payload = { ...record };
  const utr = columnUtr(payload.utr);
  if (!utrColumnAvailable || !utr) delete payload.utr;
  else payload.utr = utr;
  return payload;
}

function rowMatchesUtr(row, normalized) {
  if (columnUtr(row && row.utr) === normalized) return true;
  const fromPurpose = extractUtrFromPurpose(row && row.purpose);
  return fromPurpose === normalized;
}

/** Extra columns from supabase/membership.sql — only written when present on the row. */
const DONATION_MEMBERSHIP_FIELDS = ["subscription_id", "is_recurring", "frequency"];

function isStoreConfigured() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function pickNote(notes, key) {
  if (!notes || typeof notes !== "object") return "";
  const v = notes[key];
  return v == null ? "" : String(v).slice(0, 500);
}

function hasText(value) {
  return value != null && String(value).trim() !== "";
}

/** Normalize Razorpay payment.method (with field fallbacks). */
function extractPaymentMethod(payment) {
  if (!payment || typeof payment !== "object") return "";
  const direct = String(payment.method || "")
    .trim()
    .toLowerCase();
  if (direct) return direct;
  if (payment.upi || payment.vpa) return "upi";
  if (payment.card) return "card";
  if (payment.wallet) return "wallet";
  if (payment.bank) return "netbanking";
  return "";
}

/** Drop membership columns so inserts work before membership.sql has been applied. */
function stripUnsetMembershipFields(record) {
  if (!record || typeof record !== "object") return record;
  const out = { ...record };
  const hasSubscription = hasText(out.subscription_id);
  if (!hasSubscription) {
    DONATION_MEMBERSHIP_FIELDS.forEach((field) => {
      delete out[field];
    });
  }
  return out;
}

/** Razorpay order notes / payment notes are objects; webhook payloads sometimes send []. */
function coerceNotes(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value;
}

/** UTR / RRN from UPI acquirer data (Static QR / UPI). */
function extractPaymentUtr(payment) {
  if (!payment || typeof payment !== "object") return "";
  const acquirer = payment.acquirer_data;
  if (acquirer && typeof acquirer === "object") {
    const rrn = acquirer.rrn || acquirer.upi_transaction_id || acquirer.transaction_id;
    if (rrn) return String(rrn).trim();
  }
  return "";
}

/** Razorpay payment time as ISO. Unix seconds, unix milliseconds, or an ISO string. */
function razorpayPaymentCreatedAt(payment) {
  const raw = payment && payment.created_at;
  if (raw == null || raw === "") return "";
  if (typeof raw === "string" && raw.includes("-")) {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return "";
  const ms = n < 1e12 ? n * 1000 : n;
  const iso = new Date(ms).toISOString();
  return iso === "Invalid Date" ? "" : iso;
}

/** Drop Razorpay placeholder emails that are not real donor contacts. */
function sanitizeRazorpayEmail(email) {
  const e = String(email || "")
    .trim()
    .toLowerCase();
  if (!e || !e.includes("@")) return "";
  if (e.includes("void@") || e.endsWith("@razorpay.com")) return "";
  return e.slice(0, 254);
}

function sanitizeRazorpayContact(contact) {
  const digits = String(contact || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "";
}

/**
 * Build a row from Razorpay payment + order notes.
 * `subscriptionId`/`frequency` are passed explicitly (not read from notes) for recurring
 * membership charges — see api/membership-subscription-verify.js and the webhook handler.
 */
function buildRecordFromRazorpay({ payment, order, source, subscriptionId, frequency }) {
  const notes = {
    ...coerceNotes(order && order.notes),
    ...coerceNotes(payment && payment.notes),
  };

  const paymentMethod = extractPaymentMethod(payment);

  const record = {
    payment_id: payment.id,
    order_id: payment.order_id,
    // Official AADAR-YYYY-###### is assigned at upsert time (not Razorpay order.receipt).
    receipt_no: "",
    amount_paise: Number(payment.amount),
    currency: payment.currency || "INR",
    status: payment.status,
    donor_name: pickNote(notes, "donor_name"),
    donor_father_or_husband: pickNote(notes, "donor_father_or_husband"),
    donor_email: pickNote(notes, "donor_email"),
    donor_contact: pickNote(notes, "donor_contact"),
    donor_pan: pickNote(notes, "donor_pan"),
    donor_address: pickNote(notes, "donor_address"),
    donor_state: pickNote(notes, "donor_state"),
    donor_city: pickNote(notes, "donor_city"),
    donor_pin: pickNote(notes, "donor_pin"),
    program_label:
      pickNote(notes, "purpose") ||
      formatGeneralDonationLabel(Math.round(Number(payment.amount) / 100)),
    purpose:
      pickNote(notes, "note") ||
      pickNote(notes, "purpose") ||
      formatGeneralDonationLabel(Math.round(Number(payment.amount) / 100)),
    payment_method: paymentMethod,
    source: source || "webhook",
    updated_at: new Date().toISOString(),
  };

  const paidAt = razorpayPaymentCreatedAt(payment);
  if (paidAt) record.created_at = paidAt;

  if (subscriptionId) {
    record.subscription_id = subscriptionId;
    record.is_recurring = true;
    record.frequency = frequency || null;
  }

  return record;
}

/**
 * Build a donations row for Razorpay Static QR (and other order-less) payments.
 * Donor KYC (PAN, address, etc.) is usually missing — receipt email should not be sent
 * until an admin/donor fills those fields.
 */
/** Static QR payments are often labeled QRv2, and may have no order or an auto-created one. */
function isStaticQrPayment(payment) {
  if (!payment || typeof payment !== "object") return false;
  if (payment.qr_code_id) return true;
  if (!payment.order_id) return true;
  return /qrv2|\bqr\b/i.test(String(payment.description || ""));
}

function buildRecordFromRazorpayQr({ payment, source }) {
  if (!payment || !payment.id) return null;

  const amountPaise = Number(payment.amount);
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) return null;

  const status = String(payment.status || "").toLowerCase();
  if (status !== "captured") return null;

  const rawUtr = String(extractPaymentUtr(payment) || "").trim();
  const utr = columnUtr(rawUtr);
  const vpa = String(payment.vpa || "").trim();
  const amountInr = Math.round(amountPaise / 100);
  const label = formatGeneralDonationLabel(amountInr);
  const purposeParts = ["Razorpay Static QR donation"];
  if (rawUtr) purposeParts.push(`UTR ${utr || rawUtr}`);
  if (vpa) purposeParts.push(`VPA ${vpa}`);

  const createdAt =
    payment.created_at != null && Number.isFinite(Number(payment.created_at))
      ? new Date(Number(payment.created_at) * 1000).toISOString()
      : new Date().toISOString();

  const method = extractPaymentMethod(payment);
  const paymentMethod = method === "upi" || !method ? "upi_qr" : method;

  return {
    payment_id: payment.id,
    order_id: payment.order_id || "razorpay_qr",
    receipt_no: "",
    amount_paise: amountPaise,
    currency: payment.currency || "INR",
    status: "captured",
    donor_name: "",
    donor_father_or_husband: "",
    donor_email: sanitizeRazorpayEmail(payment.email),
    donor_contact: sanitizeRazorpayContact(payment.contact),
    donor_pan: "",
    donor_address: "",
    donor_state: "",
    donor_city: "",
    donor_pin: "",
    program_label: label,
    purpose: purposeParts.join(" · ").slice(0, 240),
    ...(utr ? { utr } : {}),
    payment_method: paymentMethod,
    source: source || "razorpay_qr",
    created_at: createdAt,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Prefer incoming non-empty values; always accept captured status from Razorpay.
 */
function mergeDonationRows(existing, incoming) {
  const pick = (field) => (hasText(incoming[field]) ? incoming[field] : existing[field]);

  const existingStatus = String(existing.status || "").toLowerCase();
  const incomingStatus = String(incoming.status || "").toLowerCase();
  let status = existing.status || incoming.status;
  if (incomingStatus === "captured") status = "captured";
  else if (!existingStatus && incomingStatus) status = incoming.status;

  return {
    payment_id: incoming.payment_id,
    order_id: pick("order_id") || incoming.order_id,
    receipt_no: resolveReceiptNo(existing.receipt_no, incoming.receipt_no),
    amount_paise: Number(incoming.amount_paise) || Number(existing.amount_paise) || 0,
    currency: incoming.currency || existing.currency || "INR",
    status,
    donor_name: pick("donor_name"),
    donor_father_or_husband: pick("donor_father_or_husband"),
    donor_email: pick("donor_email"),
    donor_contact: pick("donor_contact"),
    donor_pan: pick("donor_pan"),
    donor_address: pick("donor_address"),
    donor_state: pick("donor_state"),
    donor_city: pick("donor_city"),
    donor_pin: pick("donor_pin"),
    program_label: pick("program_label"),
    purpose: pick("purpose"),
    utr: pick("utr"),
    payment_method: pick("payment_method"),
    // Keep the source that first stored the row. A later webhook must not replace verify.
    source: hasText(existing.source) ? existing.source : incoming.source || existing.source,
    updated_at: new Date().toISOString(),
    ...(hasText(incoming.subscription_id) || hasText(existing.subscription_id)
      ? {
          subscription_id: incoming.subscription_id || existing.subscription_id || null,
          is_recurring: incoming.is_recurring || existing.is_recurring || false,
          frequency: incoming.frequency || existing.frequency || null,
        }
      : {}),
  };
}

function logSaveFailure(message, details) {
  // eslint-disable-next-line no-console
  console.error("[donation]", message, details);
}

function storeHeaders(extraPrefer) {
  return {
    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
    Prefer: extraPrefer || "return=minimal",
  };
}

async function selectDonations(filterQuery) {
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const headers = {
    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
    Accept: "application/json",
  };
  const load = (select) =>
    fetch(`${base}/rest/v1/donations?${filterQuery}&select=${select}`, { headers });

  let res = await load(donationSelectList());
  if (!res.ok) {
    const text = await res.text();
    if (utrColumnAvailable && isMissingUtrColumn(res.status, text) && !/utr/i.test(filterQuery)) {
      utrColumnAvailable = false;
      res = await load(DONATION_SELECT_FIELDS);
    } else if (utrColumnAvailable && isMissingUtrColumn(res.status, text)) {
      utrColumnAvailable = false;
      return { ok: false, missingColumn: true, status: res.status, rows: [], text };
    } else {
      return { ok: false, status: res.status, rows: [], text };
    }
  }

  if (!res.ok) {
    const text = await res.text();
    return { ok: false, status: res.status, rows: [], text };
  }

  const rows = await res.json().catch(() => []);
  return { ok: true, status: res.status, rows: Array.isArray(rows) ? rows : [], text: "" };
}

async function patchDonationByPaymentId(paymentId, body) {
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const url = `${base}/rest/v1/donations?payment_id=eq.${encodeURIComponent(paymentId)}`;
  const send = (payload) =>
    fetch(url, {
      method: "PATCH",
      headers: storeHeaders("return=representation"),
      body: JSON.stringify(payload),
    });

  let payload = payloadWithUtr(body);
  let res = await send(payload);
  if (!res.ok && payload.utr) {
    const text = await res.text();
    if (isMissingUtrColumn(res.status, text)) {
      utrColumnAvailable = false;
      delete payload.utr;
      res = await send(payload);
    } else {
      return { ok: false, status: res.status, text, row: null };
    }
  }

  if (!res.ok) {
    const text = await res.text();
    return { ok: false, status: res.status, text, row: null };
  }

  const rows = await res.json().catch(() => []);
  return { ok: true, status: res.status, text: "", row: Array.isArray(rows) ? rows[0] : null };
}

/**
 * Fetch one donation row by payment_id.
 * @returns {Promise<object|null>}
 */
async function fetchDonationByPaymentId(paymentId) {
  if (!isStoreConfigured() || !paymentId) return null;

  try {
    const result = await selectDonations(`payment_id=eq.${encodeURIComponent(paymentId)}&limit=1`);
    if (!result.ok) {
      if (!isProduction()) {
        // eslint-disable-next-line no-console
        console.warn("[donation] Supabase fetch failed", {
          payment_id: paymentId,
          status: result.status,
          details: String(result.text || "").slice(0, 200),
        });
      }
      return null;
    }
    return result.rows[0] || null;
  } catch (err) {
    if (!isProduction()) {
      // eslint-disable-next-line no-console
      console.warn("[donation] Supabase fetch error", {
        payment_id: paymentId,
        message: err && err.message ? err.message : String(err),
      });
    }
    return null;
  }
}

/**
 * Normalize official receipt number for lookup (AADAR-YYYY-######).
 * @returns {string}
 */
function normalizeReceiptNo(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

/**
 * Fetch one donation row by official receipt_no.
 * @returns {Promise<object|null>}
 */
async function fetchDonationByReceiptNo(receiptNo) {
  const normalized = normalizeReceiptNo(receiptNo);
  if (!isStoreConfigured() || !normalized) return null;

  try {
    const result = await selectDonations(`receipt_no=eq.${encodeURIComponent(normalized)}&limit=1`);
    if (!result.ok) {
      if (!isProduction()) {
        // eslint-disable-next-line no-console
        console.warn("[donation] Supabase fetch by receipt_no failed", {
          receipt_no: normalized,
          status: result.status,
          details: String(result.text || "").slice(0, 200),
        });
      }
      return null;
    }
    return result.rows[0] || null;
  } catch (err) {
    if (!isProduction()) {
      // eslint-disable-next-line no-console
      console.warn("[donation] Supabase fetch by receipt_no error", {
        receipt_no: normalized,
        message: err && err.message ? err.message : String(err),
      });
    }
    return null;
  }
}

/**
 * Razorpay Static QR rows store the UPI reference as "UTR {value}" in purpose.
 * Returns ok:false when the lookup itself fails, so callers do not create a second row.
 * @returns {Promise<{ ok: boolean, rows: object[] }>}
 */
async function fetchDonationsByQrUtr(utr) {
  const normalized = columnUtr(utr);
  if (!isStoreConfigured() || !normalized) return { ok: true, rows: [] };

  const purposeFilter = `source=eq.razorpay_qr&purpose=ilike.*UTR%20${normalized}*&limit=5`;
  const columnFilter = `source=eq.razorpay_qr&or=(utr.eq.${normalized},purpose.ilike.*UTR%20${normalized}*)&limit=5`;

  try {
    let result = utrColumnAvailable
      ? await selectDonations(columnFilter)
      : await selectDonations(purposeFilter);
    if (result.missingColumn) result = await selectDonations(purposeFilter);
    if (!result.ok) {
      logSaveFailure("Supabase fetch by QR UTR failed", {
        status: result.status,
        detail: String(result.text || "").slice(0, 200),
      });
      return { ok: false, rows: [] };
    }
    return { ok: true, rows: result.rows.filter((row) => rowMatchesUtr(row, normalized)) };
  } catch (err) {
    logSaveFailure("Supabase fetch by QR UTR error", {
      message: err && err.message ? err.message : String(err),
    });
    return { ok: false, rows: [] };
  }
}

/**
 * Insert or merge donation row by payment_id.
 * New rows receive an official AADAR-YYYY-###### receipt_no when missing.
 * @returns {Promise<{ saved: boolean, reason?: string, row?: object, created?: boolean }>}
 */
async function upsertDonationRecord(record) {
  if (!isStoreConfigured()) {
    logSaveFailure("store not configured — skipping save", {
      payment_id: record && record.payment_id,
    });
    return { saved: false, reason: "not_configured" };
  }
  if (!record || !record.payment_id) {
    return { saved: false, reason: "missing_payment_id" };
  }

  const existing = await fetchDonationByPaymentId(record.payment_id);
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");

  if (!existing) {
    const maxAttempts = 6;
    let minSeq = 1;
    let lastStatus = 0;
    let lastDetail = "";

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const payload = payloadWithUtr(stripUnsetMembershipFields({ ...record }));
      if (!isOfficialReceiptNo(payload.receipt_no)) {
        payload.receipt_no = await allocateOfficialReceiptNo({
          paidAt: payload.created_at || payload.updated_at,
          minSeq,
        });
      }

      try {
        const url = `${base}/rest/v1/donations?on_conflict=payment_id`;
        const res = await fetch(url, {
          method: "POST",
          headers: storeHeaders("resolution=ignore-duplicates,return=representation"),
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          const rows = await res.json().catch(() => []);
          const row = Array.isArray(rows) ? rows[0] : null;
          // ignore-duplicates can return empty representation when payment_id already exists
          if (!row) {
            const raced = await fetchDonationByPaymentId(record.payment_id);
            if (raced) {
              return { saved: true, created: false, row: raced };
            }
          }
          return { saved: true, created: true, row: row || payload };
        }

        lastStatus = res.status;
        lastDetail = await res.text().catch(() => "");

        if (res.status === 409 && /donations_utr_key/i.test(lastDetail)) {
          return { saved: false, reason: "duplicate_utr" };
        }

        if (isMissingUtrColumn(res.status, lastDetail)) {
          utrColumnAvailable = false;
          continue;
        }

        if (res.status === 409) {
          const raced = await fetchDonationByPaymentId(record.payment_id);
          if (raced) {
            const merged = payloadWithUtr(
              stripUnsetMembershipFields(mergeDonationRows(raced, record))
            );
            const patched = await patchDonationByPaymentId(record.payment_id, merged);
            if (patched.ok) {
              return { saved: true, created: false, row: patched.row || merged };
            }
            if (patched.text && /donations_utr_key/i.test(patched.text)) {
              return { saved: false, reason: "duplicate_utr" };
            }
          }
          // Likely receipt_no unique collision — bump sequence and retry
          const parsed = parseOfficialReceiptNo(payload.receipt_no);
          minSeq = parsed ? parsed.seq + 1 : minSeq + 1;
          continue;
        }

        logSaveFailure("Supabase insert failed", {
          status: res.status,
          payment_id: record.payment_id,
          detail: lastDetail.slice(0, 200),
        });
        return { saved: false, reason: `store_error_${res.status}` };
      } catch (err) {
        logSaveFailure("Supabase insert error", {
          payment_id: record.payment_id,
          message: err && err.message ? err.message : String(err),
        });
        return { saved: false, reason: "store_error" };
      }
    }

    logSaveFailure("Supabase insert failed after receipt_no retries", {
      status: lastStatus,
      payment_id: record.payment_id,
      detail: lastDetail.slice(0, 200),
    });
    return { saved: false, reason: `store_error_${lastStatus || "retry"}` };
  }

  const merged = payloadWithUtr(stripUnsetMembershipFields(mergeDonationRows(existing, record)));

  try {
    const patched = await patchDonationByPaymentId(record.payment_id, merged);
    if (patched.ok) {
      return { saved: true, created: false, row: patched.row || merged };
    }
    if (patched.text && /donations_utr_key/i.test(patched.text)) {
      return { saved: false, reason: "duplicate_utr" };
    }

    logSaveFailure("Supabase merge patch failed", {
      status: patched.status,
      payment_id: record.payment_id,
      detail: String(patched.text || "").slice(0, 200),
    });
    return { saved: false, reason: `store_error_${patched.status}` };
  } catch (err) {
    logSaveFailure("Supabase merge patch error", {
      payment_id: record.payment_id,
      message: err && err.message ? err.message : String(err),
    });
    return { saved: false, reason: "store_error" };
  }
}

/**
 * Replace editable fields on an admin-issued UPI or bank receipt.
 * Keeps the receipt number and does not fill blanks from the previous row.
 */
async function updateManualDonationRecord(paymentId, record) {
  if (!isStoreConfigured() || !paymentId) {
    return { saved: false, reason: "not_configured" };
  }

  const patch = {
    amount_paise: Number(record.amount_paise) || 0,
    donor_name: record.donor_name || "",
    donor_father_or_husband: record.donor_father_or_husband || "",
    donor_email: record.donor_email || "",
    donor_contact: record.donor_contact || "",
    donor_pan: record.donor_pan || "",
    donor_address: record.donor_address || "",
    donor_state: record.donor_state || "",
    donor_city: record.donor_city || "",
    donor_pin: record.donor_pin || "",
    program_label: record.program_label || "",
    purpose: record.purpose || "",
    payment_method: record.payment_method || "",
    created_at: record.created_at,
    updated_at: new Date().toISOString(),
  };
  const storedUtr = columnUtr(record.utr);
  if (storedUtr) patch.utr = storedUtr;

  try {
    const patched = await patchDonationByPaymentId(paymentId, patch);
    if (patched.ok) return { saved: true, created: false, row: patched.row };
    if (patched.text && /donations_utr_key/i.test(patched.text)) {
      return { saved: false, reason: "duplicate_utr" };
    }

    logSaveFailure("Supabase manual update failed", {
      status: patched.status,
      payment_id: paymentId,
      detail: String(patched.text || "").slice(0, 200),
    });
    return { saved: false, reason: `store_error_${patched.status}` };
  } catch (err) {
    logSaveFailure("Supabase manual update error", {
      payment_id: paymentId,
      message: err && err.message ? err.message : String(err),
    });
    return { saved: false, reason: "store_error" };
  }
}

/**
 * Correct donor details on a captured Razorpay receipt.
 * Does not change amount, payment date, payment id, or receipt number.
 */
async function updateDonorDetails(paymentId, patch) {
  if (!isStoreConfigured() || !paymentId) {
    return { saved: false, reason: "not_configured" };
  }

  const body = {
    donor_name: patch.donor_name || "",
    donor_father_or_husband: patch.donor_father_or_husband || "",
    donor_email: patch.donor_email || "",
    donor_contact: patch.donor_contact || "",
    donor_pan: patch.donor_pan || "",
    donor_address: patch.donor_address || "",
    donor_state: patch.donor_state || "",
    donor_city: patch.donor_city || "",
    donor_pin: patch.donor_pin || "",
    program_label: patch.program_label || "",
    purpose: patch.purpose || "",
    updated_at: new Date().toISOString(),
  };
  const storedUtr = columnUtr(patch.utr);
  if (storedUtr) body.utr = storedUtr;

  try {
    const patched = await patchDonationByPaymentId(paymentId, body);
    if (patched.ok) return { saved: true, created: false, row: patched.row };

    logSaveFailure("Supabase donor update failed", {
      status: patched.status,
      payment_id: paymentId,
      detail: String(patched.text || "").slice(0, 200),
    });
    return { saved: false, reason: `store_error_${patched.status}` };
  } catch (err) {
    logSaveFailure("Supabase donor update error", {
      payment_id: paymentId,
      message: err && err.message ? err.message : String(err),
    });
    return { saved: false, reason: "store_error" };
  }
}

/** @deprecated Use upsertDonationRecord */
async function saveDonationRecord(record) {
  return upsertDonationRecord(record);
}

/**
 * Mark receipt email as sent (idempotent).
 * @returns {Promise<{ saved: boolean, reason?: string }>}
 */
async function markReceiptEmailSent(paymentId) {
  if (!isStoreConfigured()) {
    return { saved: false, reason: "not_configured" };
  }
  if (!paymentId) {
    return { saved: false, reason: "missing_payment_id" };
  }

  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const url = `${base}/rest/v1/donations?payment_id=eq.${encodeURIComponent(
    paymentId
  )}&receipt_email_sent_at=is.null`;

  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers: storeHeaders("return=representation"),
      body: JSON.stringify({
        receipt_email_sent_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    });

    if (res.ok) {
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows) && rows.length === 0) {
        return { saved: false, reason: "already_sent" };
      }
      return { saved: true };
    }

    const text = await res.text().catch(() => "");
    logSaveFailure("Supabase receipt_email_sent_at patch failed", {
      status: res.status,
      payment_id: paymentId,
      detail: text.slice(0, 200),
    });
    return { saved: false, reason: `store_error_${res.status}` };
  } catch (err) {
    logSaveFailure("Supabase receipt_email_sent_at patch error", {
      payment_id: paymentId,
      message: err && err.message ? err.message : String(err),
    });
    return { saved: false, reason: "store_error" };
  }
}

/**
 * Patch donation row by payment_id (refunds, failures, disputes).
 * @returns {Promise<{ saved: boolean, reason?: string }>}
 */
async function updateDonationRecordStatus(paymentId, patch) {
  if (!isStoreConfigured()) {
    return { saved: false, reason: "not_configured" };
  }
  if (!paymentId) {
    return { saved: false, reason: "missing_payment_id" };
  }

  const existing = await fetchDonationByPaymentId(paymentId);
  if (!existing) {
    return { saved: false, reason: "not_found" };
  }

  const current = String(existing.status || "").toLowerCase();
  const next = String((patch && patch.status) || "").toLowerCase();
  if (current === "captured" && (next === "failed" || next === "created")) {
    return { saved: false, reason: "captured_protected" };
  }
  if (current === "refunded" && next !== "refunded") {
    return { saved: false, reason: "refund_protected" };
  }

  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const url = `${base}/rest/v1/donations?payment_id=eq.${encodeURIComponent(paymentId)}`;

  const body = {
    ...patch,
    updated_at: new Date().toISOString(),
  };
  // Status changes must not rewrite the original payment source.
  delete body.source;
  delete body.created_at;

  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers: storeHeaders(),
      body: JSON.stringify(body),
    });

    if (res.ok) {
      return { saved: true };
    }

    const text = await res.text().catch(() => "");
    logSaveFailure("Supabase patch failed", {
      status: res.status,
      payment_id: paymentId,
      detail: text.slice(0, 200),
    });
    return { saved: false, reason: `store_error_${res.status}` };
  } catch (err) {
    logSaveFailure("Supabase patch error", {
      payment_id: paymentId,
      message: err && err.message ? err.message : String(err),
    });
    return { saved: false, reason: "store_error" };
  }
}

/** Donations by primary key. Ids are integers from this table, never caller text. */
async function fetchDonationsByIds(ids) {
  const unique = [
    ...new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
    ),
  ].slice(0, 40);
  if (!isStoreConfigured() || !unique.length) return [];
  const result = await selectDonations(`id=in.(${unique.join(",")})`);
  return result.ok ? result.rows : [];
}

/**
 * List captured donations for a donor email or mobile (newest first).
 * @returns {Promise<object[]>}
 */
async function fetchDonationsByContact(contact, limit = 25, range = null) {
  if (!isStoreConfigured() || !contact?.ok) return [];

  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 25);
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const filter =
    contact.type === "email"
      ? `donor_email=eq.${encodeURIComponent(contact.value)}`
      : `donor_contact=eq.${encodeURIComponent(contact.value)}`;
  const selectFields =
    "id,payment_id,receipt_no,amount_paise,currency,status,program_label,purpose,source,created_at,receipt_email_sent_at,donor_pan,donor_email,donor_contact";

  const url =
    `${base}/rest/v1/donations?${filter}&status=eq.captured` +
    `${paidAtIstFilter(range)}&select=${selectFields}` +
    `&order=created_at.desc&limit=${safeLimit}`;

  try {
    const res = await fetch(url, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      if (!isProduction()) {
        // eslint-disable-next-line no-console
        console.warn("[donation] Supabase list by contact failed", {
          status: res.status,
          details: text.slice(0, 200),
        });
      }
      throw new Error("store_error");
    }
    const rows = await res.json().catch(() => []);
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    if (!isProduction()) {
      // eslint-disable-next-line no-console
      console.warn("[donation] Supabase list by contact error", {
        message: err && err.message ? err.message : String(err),
      });
    }
    throw err;
  }
}

const DATE_LIST_FIELDS = [
  "id",
  "payment_id",
  "receipt_no",
  "amount_paise",
  "currency",
  "status",
  "program_label",
  "purpose",
  "source",
  "created_at",
  "receipt_email_sent_at",
  "paid_at_ist",
].join(",");

/**
 * Captured donations in an inclusive IST date range, newest first.
 * Not limited to one mobile, email, or receipt number.
 * @returns {Promise<object[]>}
 */
async function fetchDonationsByPaidAtRange(range, limit = 25) {
  if (!isStoreConfigured() || !range?.from || !range?.to) return [];

  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 25);
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const url =
    `${base}/rest/v1/donations?status=eq.captured` +
    `${paidAtIstFilter(range)}&select=${DATE_LIST_FIELDS}` +
    `&order=paid_at_ist.desc&limit=${safeLimit}`;

  const res = await fetch(url, {
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    throw new Error("store_error");
  }
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

/**
 * True when this receipt's paid_at_ist falls inside the inclusive IST date range.
 * A store failure throws so the caller does not treat it as "outside the range".
 */
async function isReceiptInPaidAtRange(receiptNo, range) {
  const normalized = normalizeReceiptNo(receiptNo);
  if (!range) return true;
  if (!isStoreConfigured() || !normalized) return false;

  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const url =
    `${base}/rest/v1/donations?receipt_no=eq.${encodeURIComponent(normalized)}` +
    `${paidAtIstFilter(range)}&select=payment_id&limit=1`;

  const res = await fetch(url, {
    headers: {
      apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) throw new Error("store_error");
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0;
}

module.exports = {
  isStoreConfigured,
  buildRecordFromRazorpay,
  buildRecordFromRazorpayQr,
  mergeDonationRows,
  isStaticQrPayment,
  extractPaymentMethod,
  extractPaymentUtr,
  fetchDonationByPaymentId,
  fetchDonationByReceiptNo,
  fetchDonationsByQrUtr,
  fetchDonationsByIds,
  fetchDonationsByContact,
  fetchDonationsByPaidAtRange,
  isReceiptInPaidAtRange,
  normalizeReceiptNo,
  upsertDonationRecord,
  updateManualDonationRecord,
  updateDonorDetails,
  saveDonationRecord,
  markReceiptEmailSent,
  updateDonationRecordStatus,
};
