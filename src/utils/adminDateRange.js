/** Calendar dates for the admin receipt filter, using Asia/Kolkata. */

const PRESET_MONTHS = { "1m": -1, "3m": -3, "6m": -6, "1y": -12 };

export function istTodayYmd(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addCalendarMonths(ymd, deltaMonths) {
  const [year, month, day] = String(ymd).split("-").map(Number);
  const anchor = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  const lastDay = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const result = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), Math.min(day, lastDay))
  );
  const y = result.getUTCFullYear();
  const m = String(result.getUTCMonth() + 1).padStart(2, "0");
  const d = String(result.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function rangeForPreset(preset, today = istTodayYmd()) {
  const months = PRESET_MONTHS[preset];
  if (months == null) return null;
  return { from: addCalendarMonths(today, months), to: today };
}

export function presetForRange(range, today = istTodayYmd()) {
  if (!range?.from || !range?.to) return "";
  for (const id of Object.keys(PRESET_MONTHS)) {
    const next = rangeForPreset(id, today);
    if (next && next.from === range.from && next.to === range.to) return id;
  }
  return "custom";
}

export function formatCalendarDate(ymd, locale) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ""))) return "";
  const [year, month, day] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return date.toLocaleDateString(locale === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
