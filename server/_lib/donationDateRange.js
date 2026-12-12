/**
 * Inclusive Asia/Kolkata calendar dates for admin receipt lookup.
 * paid_at_ist is a timestamp without time zone already stored in IST,
 * so bounds are compared as wall-clock dates, not converted again.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isRealIsoDate(value) {
  const match = ISO_DATE.exec(String(value || "").trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function nextIsoDate(ymd) {
  const [year, month, day] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + 1));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * @returns {{ ok: true, range: { from: string, to: string } | null } | { ok: false, error: string, code: string }}
 */
function parseDateRange(body) {
  const fromRaw = body && (body.date_from || body.dateFrom) ? body.date_from || body.dateFrom : "";
  const toRaw = body && (body.date_to || body.dateTo) ? body.date_to || body.dateTo : "";
  const fromText = String(fromRaw || "").trim();
  const toText = String(toRaw || "").trim();

  if (!fromText && !toText) {
    return { ok: true, range: null };
  }
  if (!isRealIsoDate(fromText) || !isRealIsoDate(toText)) {
    return {
      ok: false,
      code: "invalid_date_range",
      error: "Enter a valid From and To date.",
    };
  }
  if (fromText > toText) {
    return {
      ok: false,
      code: "invalid_date_range",
      error: "From date cannot be later than the To date.",
    };
  }
  return { ok: true, range: { from: fromText, to: toText } };
}

/** PostgREST fragment. Inclusive of both calendar dates in IST wall-clock time. */
function paidAtIstFilter(range) {
  if (!range || !range.from || !range.to) return "";
  const start = encodeURIComponent(`${range.from}T00:00:00`);
  const end = encodeURIComponent(`${nextIsoDate(range.to)}T00:00:00`);
  return `&paid_at_ist=gte.${start}&paid_at_ist=lt.${end}`;
}

module.exports = {
  isRealIsoDate,
  nextIsoDate,
  parseDateRange,
  paidAtIstFilter,
};
