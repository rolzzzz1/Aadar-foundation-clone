import React from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";

import Alert from "@mui/material/Alert";
import Typography from "@mui/material/Typography";

import { simpleReceiptEmailFailureReason } from "utils/receiptEmailMessage";

function formatWhen(iso, locale) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(locale === "hi" ? "hi-IN" : "en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
  } catch {
    return "";
  }
}

function EmailDeliveryNote({ delivery, locale, compact }) {
  const { t } = useTranslation();
  if (!delivery) return null;

  const failed = delivery.latestStatus === "failed";
  const sent = delivery.status === "sent" || delivery.latestStatus === "sent";
  const label = failed
    ? t("adminPortal.emailStatusFailed")
    : sent
    ? t("adminPortal.emailStatusSent")
    : t("adminPortal.emailStatusNotSent");
  const when = formatWhen(delivery.latestAttemptAt, locale);

  const text = (
    <>
      <Typography sx={{ fontWeight: 700, fontSize: compact ? "0.75rem" : "0.875rem" }}>
        {t("adminPortal.emailDelivery")}: {label}
        {delivery.attemptCount
          ? ` · ${t("adminPortal.emailAttemptCount", { count: delivery.attemptCount })}`
          : ""}
        {when ? ` · ${t("adminPortal.emailLatestAttempt", { date: when })}` : ""}
      </Typography>
      {failed && delivery.errorMessage ? (
        <Typography sx={{ fontSize: compact ? "0.75rem" : "0.8125rem", mt: 0.25 }}>
          {t("adminPortal.emailFailureReason", {
            reason: simpleReceiptEmailFailureReason(t, delivery.errorMessage),
          })}
        </Typography>
      ) : null}
      {delivery.sentAt && failed ? (
        <Typography sx={{ fontSize: compact ? "0.75rem" : "0.8125rem", mt: 0.25 }}>
          {t("adminPortal.emailPreviouslySent", {
            date: formatWhen(delivery.sentAt, locale),
          })}
        </Typography>
      ) : null}
    </>
  );

  if (compact) {
    return (
      <Typography component="div" sx={{ mt: 0.35, color: failed ? "#b91c1c" : "#64748b" }}>
        {text}
      </Typography>
    );
  }

  return (
    <Alert severity={failed ? "error" : sent ? "success" : "info"} sx={{ mb: 1.5 }}>
      {text}
    </Alert>
  );
}

EmailDeliveryNote.propTypes = {
  delivery: PropTypes.object,
  locale: PropTypes.string,
  compact: PropTypes.bool,
};

EmailDeliveryNote.defaultProps = {
  delivery: null,
  locale: "en",
  compact: false,
};

export default EmailDeliveryNote;
