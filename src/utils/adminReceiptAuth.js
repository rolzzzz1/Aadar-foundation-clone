import { formatApiErrorMessage, getApiUrl } from "utils/api";

const LEGACY_ADMIN_SECRET_KEY = "aadar_admin_receipt_secret";

let csrfTokenMemory = "";

function clearLegacyAdminStorage() {
  try {
    sessionStorage.removeItem(LEGACY_ADMIN_SECRET_KEY);
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(LEGACY_ADMIN_SECRET_KEY);
  } catch {
    /* ignore */
  }
}

function readCookie(name) {
  if (typeof document === "undefined") return "";
  const parts = String(document.cookie || "").split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return part.slice(idx + 1).trim();
    }
  }
  return "";
}

export function getAdminCsrfToken() {
  return csrfTokenMemory || readCookie("aadar_admin_csrf");
}

export function adminAuthHeaders(extra = {}) {
  const csrfToken = getAdminCsrfToken();
  return {
    Accept: "application/json",
    ...(csrfToken ? { "X-Admin-CSRF": csrfToken } : {}),
    ...extra,
  };
}

async function parseJson(res) {
  return res.json().catch(() => ({}));
}

export async function checkAdminSession() {
  clearLegacyAdminStorage();
  const url = getApiUrl("/api/admin-receipt-auth");
  let res;
  try {
    res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    });
  } catch {
    return { ok: false };
  }
  const data = await parseJson(res);
  if (!res.ok || !data?.ok) {
    csrfTokenMemory = "";
    return { ok: false };
  }
  csrfTokenMemory = String(data.csrfToken || "").trim();
  return { ok: true, username: String(data.username || "").trim() };
}

export async function verifyAdminLogin({ username, password, secret }) {
  clearLegacyAdminStorage();
  const url = getApiUrl("/api/admin-receipt-auth");
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify({
        username,
        password: password || secret || "",
      }),
    });
  } catch {
    throw new Error("We could not reach the server. Please check your connection and try again.");
  }
  const data = await parseJson(res);
  if (!res.ok) {
    throw new Error(formatApiErrorMessage(data, res.status));
  }
  csrfTokenMemory = String(data.csrfToken || "").trim();
  return { ok: true, username: String(data.username || username || "").trim() };
}

export async function logoutAdminSession() {
  const url = getApiUrl("/api/admin-receipt-auth");
  try {
    await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...adminAuthHeaders(),
      },
      credentials: "same-origin",
      body: JSON.stringify({ action: "logout" }),
    });
  } catch {
    /* Cookie clearing still happens below. */
  }
  csrfTokenMemory = "";
  clearLegacyAdminStorage();
}

export async function postAdminJson(path, body) {
  const url = getApiUrl(path);
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...adminAuthHeaders(),
      },
      credentials: "same-origin",
      body: JSON.stringify(body || {}),
    });
  } catch {
    throw new Error("We could not reach the server. Please check your connection and try again.");
  }
  const data = await parseJson(res);
  if (!res.ok) {
    const err = new Error(formatApiErrorMessage(data, res.status));
    err.status = res.status;
    err.code = data.code || "";
    err.reason = data.reason || "";
    throw err;
  }
  return data;
}
