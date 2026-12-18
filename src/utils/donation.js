/**
 * Shared donation validation, sanitization and program metadata for the
 * frontend. The server mirror lives in `api/_lib/donation.js` — keep the
 * numeric limits and PROGRAMS map in sync between them.
 *
 * Security notes:
 * - Treat every value from the URL, form fields and `localStorage` as
 *   untrusted; always run it through one of these validators before sending
 *   to the API or constructing markup.
 * - The server is the source of truth for amounts. These helpers exist to
 *   give immediate UX feedback and reduce obviously bad payloads, NOT to
 *   replace server validation.
 */

import {
  DONATE_PAGE_PATH,
  DONATE2_PAGE_PATH,
  DONATION_CHECKOUT_PATH,
  DONATION_RECEIPT_PATH,
  DONATE_WIDGET_HASH,
} from "./paths";

export {
  DONATE_PAGE_PATH,
  DONATE2_PAGE_PATH,
  DONATION_CHECKOUT_PATH,
  DONATION_RECEIPT_PATH,
  DONATE_WIDGET_HASH,
};

export const MIN_AMOUNT_INR = 1;
export const MAX_AMOUNT_INR = 500000;
export const MIN_AMOUNT_PAISE = MIN_AMOUNT_INR * 100;
export const MAX_AMOUNT_PAISE = MAX_AMOUNT_INR * 100;

export const NAME_MAX = 80;
export const ADDRESS_MAX = 200;
export const EMAIL_MAX = 254;
export const NOTE_MAX = 240;
export const PHONE_LEN = 10;
export const PAN_LEN = 10;

/**
 * Programs whose price is enforced server-side. When the donate flow knows
 * the program (e.g. "Sponsor a Prabhuji for a month"), pass `purpose` to
 * the order API so the server picks the canonical amount instead of trusting
 * a URL/form value. Keep this in sync with api/_lib/donation.js.
 */
export const PROGRAMS = Object.freeze({
  "donate-501": {
    label: "Membership Support — ₹501",
    amountInr: 501,
  },
  "donate-1001": {
    label: "General Donation — ₹1,001",
    amountInr: 1001,
  },
  "meal-sponsorship": {
    label: "Meal Sponsorship — ₹1,500 (50 Prabhuji)",
    amountInr: 1500,
  },
  "sponsor-prabhuji-month": {
    label: "Sponsor a Prabhuji (1 month) — ₹3,001",
    amountInr: 3001,
  },
  "sponsor-prabhuji-year": {
    label: "Sponsor a Prabhuji (1 year) — ₹30,001",
    amountInr: 30001,
  },
  "food-10-prabhuji": {
    label: "Food for 10 Prabhuji — ₹300",
    amountInr: 300,
  },
});

/** Label used when checkout has a free/custom amount (no PROGRAMS purpose key). */
export function formatGeneralDonationLabel(amountInr) {
  const n = Number(amountInr);
  if (!Number.isFinite(n) || n <= 0) return "General Donation";
  // ASCII-only so Razorpay notes / DB never drop the value due to locale separators.
  const formatted = Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `General Donation - Rs ${formatted}`;
}

/** Make a Difference widget presets → server `purpose` keys (amount locked on API). */
export const DONATE_WIDGET_PRESET_PURPOSE = Object.freeze({
  501: "donate-501",
  1001: "donate-1001",
  1500: "meal-sponsorship",
  300: "food-10-prabhuji",
  3001: "sponsor-prabhuji-month",
});

/** Quick-give summary cards above the widget → checkout `purpose` keys. */
export const QUICK_GIVE_CARD_PURPOSE = Object.freeze({
  membership: "donate-501",
  mealSponsorship: "meal-sponsorship",
  monthlyCare: "sponsor-prabhuji-month",
});

/**
 * React Router navigation target for Donate2 → checkout (amount/purpose in state, not the URL).
 * @param {{ purpose?: string | null, amountInr?: number, useFreeAmount?: boolean }} opts
 * @returns {{ pathname: string, state: { purpose?: string, amountInr?: number } }}
 */
export function getDonationCheckoutNavigation({ purpose, amountInr, useFreeAmount }) {
  const state = {};
  if (!useFreeAmount && purpose && Object.prototype.hasOwnProperty.call(PROGRAMS, purpose)) {
    state.purpose = purpose;
  } else if (amountInr != null && amountInr > 0) {
    state.amountInr = amountInr;
  }
  return { pathname: DONATION_CHECKOUT_PATH, state };
}

/**
 * Checkout link with query params (for shareable deep links, e.g. sponsor cards).
 * @param {{ purpose?: string | null, amountInr?: number, useFreeAmount?: boolean }} opts
 */
export function buildDonationCheckoutHref({ purpose, amountInr, useFreeAmount }) {
  if (!useFreeAmount && purpose && Object.prototype.hasOwnProperty.call(PROGRAMS, purpose)) {
    return `${DONATION_CHECKOUT_PATH}?purpose=${encodeURIComponent(purpose)}`;
  }
  if (amountInr != null && amountInr > 0) {
    return `${DONATION_CHECKOUT_PATH}?amount=${encodeURIComponent(amountInr)}`;
  }
  return "#";
}

/**
 * Resolve checkout prefill from router state (Donate2) then URL query (legacy / external links).
 * @param {{ search?: string, state?: unknown }} location
 * @param {number} [defaultInr]
 */
/** True when checkout was opened with a valid amount or program (state or URL). */
export function hasCheckoutEntrySource(location) {
  const navState =
    location && location.state && typeof location.state === "object" ? location.state : {};

  if (navState.purpose && Object.prototype.hasOwnProperty.call(PROGRAMS, navState.purpose)) {
    return true;
  }
  if (navState.amountInr != null && navState.amountInr !== "") {
    if (validateAmountInr(navState.amountInr).ok) return true;
  }
  if (pickQueryPurpose(location?.search)) return true;

  try {
    const raw = new URLSearchParams(location?.search || "").get("amount");
    if (raw != null && raw !== "" && validateAmountInr(raw).ok) return true;
  } catch {
    /* ignore */
  }
  return false;
}

export function resolveCheckoutEntry(location, defaultInr = 1001) {
  const navState =
    location && location.state && typeof location.state === "object" ? location.state : {};

  const purposeFromState = navState.purpose;
  const purposeKey =
    purposeFromState && Object.prototype.hasOwnProperty.call(PROGRAMS, purposeFromState)
      ? purposeFromState
      : pickQueryPurpose(location?.search);

  const programFromEntry = purposeKey ? PROGRAMS[purposeKey] : null;

  if (programFromEntry) {
    return {
      purposeKey,
      programFromEntry,
      amountInr: programFromEntry.amountInr,
      amountClamped: false,
      fromRouterState: !!purposeFromState,
    };
  }

  if (navState.amountInr != null && navState.amountInr !== "") {
    const validated = validateAmountInr(navState.amountInr);
    if (validated.ok) {
      return {
        purposeKey: null,
        programFromEntry: null,
        amountInr: validated.valueInr,
        amountClamped: false,
        fromRouterState: true,
      };
    }
  }

  const picked = pickQueryAmount(location?.search, defaultInr);
  return {
    purposeKey: null,
    programFromEntry: null,
    amountInr: picked.valueInr,
    amountClamped: picked.clamped,
    fromRouterState: false,
  };
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g;
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;

export function sanitizeText(input, maxLen = 256) {
  if (input == null) return "";
  // Do not trim here — onChange uses this while typing; trimming would block spaces.
  const s = String(input).replace(CONTROL_CHARS, "").replace(ZERO_WIDTH, "");
  return s.slice(0, Math.max(0, maxLen));
}

/** Strip non-digits and leading zeros, including a lone 0, then cap length. */
export function sanitizeAmountInput(raw) {
  if (raw == null) return "";
  const digits = String(raw).replace(/\D/g, "").replace(/^0+/, "");
  return digits.slice(0, String(MAX_AMOUNT_INR).length);
}

/**
 * Validate an INR amount entered by the user.
 * @returns {{ ok: boolean, valueInr: number, error?: string }}
 */
export function validateAmountInr(input) {
  const cleaned = sanitizeAmountInput(input);
  if (!cleaned) return { ok: false, valueInr: 0, error: "Enter an amount." };

  const n = Number(cleaned);
  if (!Number.isInteger(n)) {
    return { ok: false, valueInr: 0, error: "Enter the amount in whole rupees, without paise." };
  }
  if (n < MIN_AMOUNT_INR) {
    return { ok: false, valueInr: n, error: `Minimum donation is ₹${MIN_AMOUNT_INR}.` };
  }
  if (n > MAX_AMOUNT_INR) {
    return {
      ok: false,
      valueInr: n,
      error: `Maximum online donation is ₹${MAX_AMOUNT_INR.toLocaleString(
        "en-IN"
      )}. For larger amounts please contact us.`,
    };
  }
  return { ok: true, valueInr: n };
}

export function toPaise(inrInteger) {
  const n = Number(inrInteger);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

const NAME_REGEX = /^[\p{L}\p{M}\s'.-]{2,}$/u;

function hasAtLeastTwoLetters(value) {
  const letters = String(value).match(/\p{L}/gu);
  return Boolean(letters && letters.length >= 2);
}

export function validateName(input) {
  const s = sanitizeText(input, NAME_MAX).trim();
  if (!s) return { ok: false, value: "", error: "Name is required." };
  if (s.length < 2 || !hasAtLeastTwoLetters(s)) {
    return { ok: false, value: s, error: "Enter the full name." };
  }
  if (!NAME_REGEX.test(s)) {
    return { ok: false, value: s, error: "Use only letters, spaces, and hyphens in the name." };
  }
  return { ok: true, value: s };
}

/** Father's or husband's name (required on donation / 80G forms). */
export function validateFatherOrHusbandName(input) {
  const s = sanitizeText(input, NAME_MAX).trim();
  if (!s) {
    return { ok: false, value: "", error: "Father's / husband's name is required." };
  }
  if (s.length < 2 || !hasAtLeastTwoLetters(s)) {
    return { ok: false, value: s, error: "Enter the full name." };
  }
  if (!NAME_REGEX.test(s)) {
    return { ok: false, value: s, error: "Use only letters, spaces, and hyphens in the name." };
  }
  return { ok: true, value: s };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isPlausibleEmail(value) {
  if (!EMAIL_REGEX.test(value) || value.includes("..")) return false;
  const at = value.indexOf("@");
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (!local || !domain || local.startsWith(".") || local.endsWith(".")) return false;
  if (domain.startsWith(".") || domain.endsWith(".") || domain.startsWith("-")) return false;
  return true;
}

export function validateEmail(input) {
  const s = sanitizeText(input, EMAIL_MAX).trim().toLowerCase();
  if (!s) return { ok: false, value: "", error: "Email is required." };
  if (!isPlausibleEmail(s)) {
    return { ok: false, value: s, error: "Enter a valid email address." };
  }
  return { ok: true, value: s };
}

const PHONE_REGEX_IN = /^[6-9]\d{9}$/;

/** Keep 10 digits. Drop a leading 0 or 91 when it is only a country prefix. */
export function normalizeIndianMobileDigits(input) {
  let digits = String(input ?? "").replace(/\D/g, "");
  if (digits.startsWith("0091") && digits.length > PHONE_LEN) digits = digits.slice(4);
  else if (digits.startsWith("091") && digits.length > PHONE_LEN) digits = digits.slice(3);
  else if (digits.startsWith("91") && digits.length > PHONE_LEN) digits = digits.slice(2);
  else if (digits.startsWith("0") && digits.length > PHONE_LEN) digits = digits.slice(1);
  return digits.slice(0, PHONE_LEN);
}

export function validateContactIN(input) {
  const digits = normalizeIndianMobileDigits(input);
  if (!digits) return { ok: false, value: "", error: "Mobile number is required." };
  if (!PHONE_REGEX_IN.test(digits)) {
    return { ok: false, value: digits, error: "Enter a valid 10-digit mobile number." };
  }
  return { ok: true, value: digits };
}

export function validateAddressLine(input) {
  const s = sanitizeText(input, ADDRESS_MAX).trim();
  if (!s) return { ok: false, value: "", error: "Address is required." };
  if (s.length < 5 || !/[\p{L}\p{N}]/u.test(s)) {
    return { ok: false, value: s, error: "Enter house no., street, locality, or landmark." };
  }
  return { ok: true, value: s };
}

export function validateRequiredSelection(input, fieldLabel) {
  const s = sanitizeText(input, 80).trim();
  if (!s) return { ok: false, value: "", error: `${fieldLabel} is required.` };
  return { ok: true, value: s };
}

const CITY_REGEX = /^[\p{L}\p{M}\d\s'.-]{2,}$/u;

export function validateCity(input) {
  const s = sanitizeText(input, 80).trim();
  if (!s) return { ok: false, value: "", error: "City is required." };
  if (!CITY_REGEX.test(s) || !hasAtLeastTwoLetters(s)) {
    return { ok: false, value: s, error: "Enter a valid city name." };
  }
  return { ok: true, value: s };
}

export function validatePinIn(input) {
  const d = String(input ?? "")
    .replace(/\D/g, "")
    .slice(0, 6);
  if (!d) return { ok: false, value: "", error: "PIN code is required." };
  if (d.length !== 6) return { ok: false, value: d, error: "Enter a 6-digit PIN code." };
  if (!/^[1-9]\d{5}$/.test(d)) {
    return { ok: false, value: d, error: "Enter a valid 6-digit PIN code." };
  }
  return { ok: true, value: d };
}

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
/** Indian income-tax PAN (10 chars). Optional — empty is allowed; partial/invalid values are rejected. */
export function validatePan(input) {
  const raw = String(input ?? "")
    .replace(/\s/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const s = raw.slice(0, PAN_LEN);
  if (!s) return { ok: true, value: "" };
  if (s.length !== PAN_LEN) {
    return { ok: false, value: s, error: "PAN must be 10 characters, for example ABCDE1234F." };
  }
  if (!PAN_REGEX.test(s)) {
    return { ok: false, value: s, error: "Enter a valid PAN (e.g. ABCDE1234F)." };
  }
  return { ok: true, value: s };
}

export function validateNote(input) {
  const s = sanitizeText(input, NOTE_MAX).trim();
  return { ok: true, value: s };
}

/**
 * Read & validate the `amount` query param (in INR).
 * - Missing / non-numeric → falls back to `defaultInr` (source: "default").
 * - Out of range → clamps to MIN/MAX (clamped: true).
 * Never throws.
 */
export function pickQueryAmount(search, defaultInr = MIN_AMOUNT_INR) {
  try {
    const params =
      typeof search === "string" || search == null ? new URLSearchParams(search || "") : search;
    const raw = params.get("amount");
    if (raw == null || raw === "") {
      return { valueInr: defaultInr, source: "default", clamped: false };
    }
    const cleaned = sanitizeAmountInput(raw);
    const n = Number(cleaned);
    if (!Number.isFinite(n) || n <= 0) {
      return { valueInr: defaultInr, source: "default", clamped: true };
    }
    if (n < MIN_AMOUNT_INR) return { valueInr: MIN_AMOUNT_INR, source: "query", clamped: true };
    if (n > MAX_AMOUNT_INR) return { valueInr: MAX_AMOUNT_INR, source: "query", clamped: true };
    return { valueInr: n, source: "query", clamped: false };
  } catch {
    return { valueInr: defaultInr, source: "default", clamped: false };
  }
}

/** Reads `purpose` from the query and returns the whitelisted key (or null). */
export function pickQueryPurpose(search) {
  try {
    const params =
      typeof search === "string" || search == null ? new URLSearchParams(search || "") : search;
    const raw = params.get("purpose");
    if (!raw) return null;
    return Object.prototype.hasOwnProperty.call(PROGRAMS, raw) ? raw : null;
  } catch {
    return null;
  }
}
