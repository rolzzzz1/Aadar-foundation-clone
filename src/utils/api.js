/**
 * Resolve API URLs for fetch calls.
 * Uses same-origin `/api/...` so CRA setupProxy (dev) or Vercel (prod) can route requests.
 * Set REACT_APP_API_BASE_URL only if the API is on another host (e.g. http://localhost:3001).
 */
export function getApiUrl(path) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const envBase = (process.env.REACT_APP_API_BASE_URL || "").replace(/\/$/, "");
  if (envBase) return `${envBase}${normalized}`;
  return normalized;
}

const PLAIN_API_ERRORS = {
  Forbidden: "This request could not be completed. Please refresh the page and try again.",
  "Method not allowed":
    "This request could not be completed. Please refresh the page and try again.",
  "Payload too large": "This request is too large. Please try again.",
  "Invalid request body.": "We could not read your details. Please refresh the page and try again.",
  "Invalid payment payload.": "We could not read this payment. Please try again.",
  "Invalid payment_id.": "Please check the payment details and try again.",
  "Missing RAZORPAY_KEY_SECRET":
    "Online payment is not available right now. Please try again later or contact us.",
  "Missing Razorpay server environment variables":
    "Online payment is not available right now. Please try again later or contact us.",
  "Payments are not configured.":
    "Online payment is not available right now. Please try again later or contact us.",
  "Receipt email is not configured.":
    "Receipt email is not available right now. Please try again later.",
  "Donation not found.": "Receipt not found.",
  "Could not save donation record.": "The receipt could not be saved. Please try again.",
  "Could not update donation record.": "The receipt could not be updated. Please try again.",
  "Could not check the existing QR payment.":
    "We could not check the existing QR payment. Please try again.",
  "Lookup failed": "Could not look up donations right now. Please try again.",
  "Invalid admin credentials.": "Invalid username or password.",
  "Payment API is not running. Stop other servers, then run: npm start":
    "We could not reach the payment service. Please check your connection and try again.",
  "Failed to create subscription": "We could not start the membership payment. Please try again.",
  "Failed to create subscription.": "We could not start the membership payment. Please try again.",
  "Membership amount is not configured for this frequency.":
    "This membership option is not available right now. Please try again later.",
  "Receipt request email is not configured right now. Please email aadarfoundation2018@gmail.com directly.":
    "We could not send your request right now. Please email aadarfoundation2018@gmail.com.",
  "Instagram token or account ID missing from server environment":
    "Updates could not be loaded right now. Please try again later.",
  "Failed to fetch posts": "Updates could not be loaded right now. Please try again later.",
  "Error fetching posts": "Updates could not be loaded right now. Please try again later.",
};

function looksTechnical(message) {
  const text = String(message || "");
  return (
    /resend api failed/i.test(text) ||
    /statuscode/i.test(text) ||
    /validation_error/i.test(text) ||
    /\{[\s\S]*"message"/.test(text) ||
    /razorpay_key/i.test(text) ||
    /npm start/i.test(text) ||
    /environment variable/i.test(text) ||
    /insecure_tls/i.test(text) ||
    /\.env/i.test(text) ||
    /http \d{3}/i.test(text) ||
    /ssl certificate/i.test(text)
  );
}

/** Turn a failed API JSON body into a simple user-visible message. */
export function formatApiErrorMessage(data) {
  const raw = (data && data.error) || "Something went wrong. Please try again.";
  const base = PLAIN_API_ERRORS[raw] || raw;
  if (looksTechnical(base) || looksTechnical(data && data.detail)) {
    if (
      /invalid `to`|example\.com|testing email|validation_error/i.test(
        `${base} ${data && data.detail}`
      )
    ) {
      return "This email address cannot receive the receipt. Please check the address and try again.";
    }
    if (/receipt email|resend/i.test(`${base} ${data && data.detail}`)) {
      return "The receipt email could not be sent. Please try again.";
    }
    return "Something went wrong. Please try again.";
  }
  return base;
}

export async function postJson(path, body) {
  const url = getApiUrl(path);

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(
      "We could not reach the payment service. Please check your connection and try again."
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatApiErrorMessage(data, res.status));
  }
  return data;
}
