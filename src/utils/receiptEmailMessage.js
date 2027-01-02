export function simpleReceiptEmailError(t, { reason, message } = {}) {
  const text = `${reason || ""} ${message || ""}`.toLowerCase();

  if (reason === "duplicate_request" || text.includes("already being sent")) {
    return t("adminPortal.emailAlreadySending");
  }
  if (
    reason === "no_email" ||
    text.includes("no email address") ||
    text.includes("no donor email")
  ) {
    return t("adminPortal.emailNoDonorAddress");
  }
  if (reason === "not_captured" || text.includes("payment is complete")) {
    return t("adminPortal.emailNotCaptured");
  }
  if (
    text.includes("cannot receive") ||
    text.includes("invalid `to`") ||
    text.includes("example.com") ||
    text.includes("testing email") ||
    text.includes("validation_error")
  ) {
    return t("adminPortal.emailInvalidRecipient");
  }
  if (text.includes("pdf")) {
    return t("adminPortal.emailPdfFailed");
  }
  if (
    reason === "not_configured" ||
    text.includes("not available right now") ||
    text.includes("not set up") ||
    text.includes("not configured")
  ) {
    return t("adminPortal.emailNotReady");
  }
  return t("adminPortal.emailSendFailed");
}

export function simpleReceiptEmailFailureReason(t, raw) {
  return simpleReceiptEmailError(t, { message: raw });
}

export function displayedAdminError(t, error) {
  if (error && typeof error === "object" && error.email) {
    return simpleReceiptEmailError(t, error);
  }
  return error || "";
}
