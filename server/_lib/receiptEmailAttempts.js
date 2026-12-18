const { isStoreConfigured, fetchDonationsByIds } = require("./donationRecord");

const ATTEMPT_SELECT = "donation_id,attempted_at,status,error_message,provider_message_id";
const FAILURE_SCAN_LIMIT = 80;

let attemptsTableAvailable = true;

function storeHeaders(extraPrefer) {
  return {
    apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
    Prefer: extraPrefer || "return=minimal",
    Accept: "application/json",
  };
}

function restBase() {
  return String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
}

function isMissingAttemptsTable(status, detail) {
  const text = String(detail || "");
  return (
    (status === 404 || status === 400) &&
    /receipt_email_attempts/i.test(text) &&
    /schema cache|relation|table|PGRST205/i.test(text)
  );
}

function noteMissingTable() {
  attemptsTableAvailable = false;
}

function idList(ids) {
  return [
    ...new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
    ),
  ];
}

function clip(value, max) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function emptyEmailDelivery(sentAt) {
  const sent = Boolean(sentAt);
  return {
    status: sent ? "sent" : "not_sent",
    latestStatus: sent ? "sent" : "not_sent",
    attemptCount: 0,
    latestAttemptAt: null,
    errorMessage: "",
    sentAt: sentAt || null,
  };
}

/**
 * Latest attempt wins. receipt_email_sent_at stays the first successful donor delivery.
 */
function summarizeEmailAttempts(attempts, receiptEmailSentAt) {
  const list = (Array.isArray(attempts) ? attempts : [])
    .slice()
    .sort((a, b) => String(b.attempted_at || "").localeCompare(String(a.attempted_at || "")));
  const latest = list[0] || null;
  const sentAt = receiptEmailSentAt || null;
  let status = "not_sent";
  if (sentAt) status = "sent";
  else if (latest && latest.status === "failed") status = "failed";
  else if (latest && latest.status === "sent") status = "sent";

  const latestFailed = Boolean(latest && latest.status === "failed");
  return {
    status: latestFailed ? "failed" : status,
    latestStatus: latest ? latest.status : status,
    attemptCount: list.length,
    latestAttemptAt: latest ? latest.attempted_at || null : null,
    errorMessage: latestFailed ? clip(latest.error_message, 300) : "",
    sentAt,
  };
}

async function readAttempts(filterQuery) {
  if (!isStoreConfigured() || !attemptsTableAvailable) {
    return { ok: false, missingTable: !attemptsTableAvailable, rows: [] };
  }
  const url = `${restBase()}/rest/v1/receipt_email_attempts?${filterQuery}&select=${ATTEMPT_SELECT}`;
  const res = await fetch(url, { headers: storeHeaders() });
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    if (isMissingAttemptsTable(res.status, text)) {
      noteMissingTable();
      return { ok: false, missingTable: true, rows: [] };
    }
    return { ok: false, missingTable: false, rows: [] };
  }
  const rows = text ? JSON.parse(text) : [];
  return { ok: true, missingTable: false, rows: Array.isArray(rows) ? rows : [] };
}

async function listAttemptsForDonations(ids) {
  const unique = idList(ids).slice(0, 40);
  if (!unique.length) return [];
  const found = await readAttempts(
    `donation_id=in.(${unique.join(",")})&order=attempted_at.desc&limit=1000`
  );
  return found.rows;
}

/**
 * Insert one send outcome. A missing table must not stop the receipt email.
 * @returns {Promise<{ saved: boolean, reason?: string }>}
 */
async function resolveDonationId(donationId, paymentId) {
  const direct = Number(donationId);
  if (Number.isInteger(direct) && direct > 0) return direct;
  const payment = String(paymentId || "").trim();
  if (!payment || !isStoreConfigured()) return null;
  try {
    const url =
      `${restBase()}/rest/v1/donations?payment_id=eq.${encodeURIComponent(payment)}` +
      "&select=id&limit=1";
    const res = await fetch(url, { headers: storeHeaders() });
    if (!res.ok) return null;
    const rows = await res.json().catch(() => []);
    const id = Number(Array.isArray(rows) && rows[0] ? rows[0].id : 0);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

async function recordReceiptEmailAttempt({
  donationId,
  paymentId,
  status,
  errorMessage,
  providerMessageId,
}) {
  const id = await resolveDonationId(donationId, paymentId);
  if (!isStoreConfigured() || !id) {
    return { saved: false, reason: "not_configured" };
  }
  if (status !== "sent" && status !== "failed") {
    return { saved: false, reason: "invalid_status" };
  }
  if (!attemptsTableAvailable) {
    return { saved: false, reason: "not_ready" };
  }

  const body = {
    donation_id: id,
    status,
    error_message: status === "failed" ? clip(errorMessage, 500) || "Email send failed." : null,
    provider_message_id:
      status === "sent" ? clip(providerMessageId, 80).replace(/[^A-Za-z0-9_-]/g, "") || null : null,
  };

  try {
    const res = await fetch(`${restBase()}/rest/v1/receipt_email_attempts`, {
      method: "POST",
      headers: storeHeaders("return=minimal"),
      body: JSON.stringify(body),
    });
    if (res.ok) return { saved: true };
    const text = await res.text().catch(() => "");
    if (isMissingAttemptsTable(res.status, text)) {
      noteMissingTable();
      return { saved: false, reason: "not_ready" };
    }
    // eslint-disable-next-line no-console
    console.warn("[receipt-email] attempt was not recorded", {
      donation_id: id,
      status: res.status,
      detail: text.slice(0, 180),
    });
    return { saved: false, reason: "store_error" };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("[receipt-email] attempt record error", {
      donation_id: id,
      message: err && err.message ? err.message : String(err),
    });
    return { saved: false, reason: "store_error" };
  }
}

async function fetchEmailSummaries(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const summaries = new Map();
  const attempts = await listAttemptsForDonations(list.map((row) => row && row.id));
  const byDonation = new Map();
  for (const attempt of attempts) {
    const id = Number(attempt.donation_id);
    if (!byDonation.has(id)) byDonation.set(id, []);
    byDonation.get(id).push(attempt);
  }
  for (const row of list) {
    const id = Number(row && row.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    summaries.set(
      id,
      summarizeEmailAttempts(byDonation.get(id) || [], row.receipt_email_sent_at || null)
    );
  }
  return summaries;
}

async function emailDeliveryForPayment(paymentId) {
  const id = String(paymentId || "").trim();
  if (!isStoreConfigured() || !id) return emptyEmailDelivery(null);
  const url =
    `${restBase()}/rest/v1/donations?payment_id=eq.${encodeURIComponent(id)}` +
    "&select=id,receipt_email_sent_at&limit=1";
  try {
    const res = await fetch(url, { headers: storeHeaders() });
    if (!res.ok) return emptyEmailDelivery(null);
    const rows = await res.json().catch(() => []);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return emptyEmailDelivery(null);
    const attempts = await listAttemptsForDonations([row.id]);
    return summarizeEmailAttempts(attempts, row.receipt_email_sent_at || null);
  } catch {
    return emptyEmailDelivery(null);
  }
}

async function fetchDonationsWithFailedEmail() {
  if (!isStoreConfigured()) return { ok: false, reason: "not_configured", rows: [] };
  if (!attemptsTableAvailable) return { ok: false, reason: "not_ready", rows: [] };

  const failed = await readAttempts(
    `status=eq.failed&order=attempted_at.desc&limit=${FAILURE_SCAN_LIMIT}`
  );
  if (failed.missingTable) return { ok: false, reason: "not_ready", rows: [] };
  if (!failed.ok) return { ok: false, reason: "store_error", rows: [] };

  const orderedIds = [];
  const seen = new Set();
  for (const attempt of failed.rows) {
    const id = Number(attempt.donation_id);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    orderedIds.push(id);
    if (orderedIds.length >= 40) break;
  }
  if (!orderedIds.length) return { ok: true, rows: [] };

  const donations = await fetchDonationsByIds(orderedIds);
  const attempts = await listAttemptsForDonations(orderedIds);
  const byDonation = new Map();
  for (const attempt of attempts) {
    const id = Number(attempt.donation_id);
    if (!byDonation.has(id)) byDonation.set(id, []);
    byDonation.get(id).push(attempt);
  }

  const rows = [];
  for (const id of orderedIds) {
    const row = donations.find((item) => Number(item.id) === id);
    if (!row) continue;
    const summary = summarizeEmailAttempts(byDonation.get(id) || [], row.receipt_email_sent_at);
    if (summary.latestStatus !== "failed") continue;
    rows.push(row);
    if (rows.length >= 25) break;
  }
  return { ok: true, rows };
}

module.exports = {
  summarizeEmailAttempts,
  recordReceiptEmailAttempt,
  fetchEmailSummaries,
  emailDeliveryForPayment,
  fetchDonationsWithFailedEmail,
  emptyEmailDelivery,
};
