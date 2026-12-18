import React, { useRef, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import DownloadOutlinedIcon from "@mui/icons-material/DownloadOutlined";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import PhoneIphoneOutlinedIcon from "@mui/icons-material/PhoneIphoneOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import ReplayOutlinedIcon from "@mui/icons-material/ReplayOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import { validateEmail } from "utils/donation";

import DonationReceiptSheet from "components/DonationReceiptSheet";
import LanguageSelector from "components/language-selector";
import MKButton from "components/MKButton";
import aadarLogo from "assets/images/logos/logo-aadar.jpg";
import AdminReceiptDateFilter from "pages/AdminDonationReceipt/AdminReceiptDateFilter";
import EmailDeliveryNote from "pages/AdminDonationReceipt/EmailDeliveryNote";
import { formatApiErrorMessage } from "utils/api";
import { formatCalendarDate } from "utils/adminDateRange";
import { formatInr } from "utils/receiptFormat";

const panelGreen = "#edf7ee";

const fieldSx = {
  "& .MuiInputBase-input": { fontSize: { xs: "0.9375rem", sm: "0.975rem" } },
  "& .MuiInputLabel-root": { fontSize: { xs: "0.875rem", sm: "0.9375rem" }, fontWeight: 600 },
  "& .MuiOutlinedInput-root": { borderRadius: "12px", backgroundColor: "#f8fafc" },
};

const tabSx = {
  minHeight: 44,
  p: 0.5,
  borderRadius: "12px",
  bgcolor: "rgba(46, 125, 50, 0.06)",
  border: "1px solid rgba(46, 125, 50, 0.14)",
  "& .MuiTabs-flexContainer": { gap: 0.5 },
  "& .MuiTab-root": {
    minHeight: 38,
    flex: 1,
    minWidth: 0,
    textTransform: "none",
    fontWeight: 600,
    fontSize: { xs: "0.78rem", sm: "0.88rem" },
    borderRadius: "10px",
    px: { xs: 0.5, sm: 1 },
    "&.Mui-selected": {
      color: "#174f28",
      fontWeight: 700,
      bgcolor: "#fff",
      boxShadow: "0 2px 8px rgba(30, 107, 53, 0.1)",
    },
  },
  "& .MuiTabs-indicator": { display: "none" },
};

const emptyLookup = { method: "mobile", value: "" };

function normalizeContact(v) {
  const digits = String(v || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeReceiptNoInput(v) {
  return String(v || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

function formatPaidAt(iso, locale) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(locale === "hi" ? "hi-IN" : "en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
  } catch {
    return "—";
  }
}

function isLookupValid(method, value) {
  if (method === "mobile") return normalizeContact(value).length === 10;
  if (method === "email") return validateEmail(value).ok;
  return normalizeReceiptNoInput(value).length >= 8;
}

function lookupInvalidMessage(method, t) {
  if (method === "mobile") return t("adminPortal.enterMobile");
  if (method === "email") return t("adminPortal.enterEmail");
  return t("adminPortal.enterReceiptNo");
}

function fieldLabel(method, t) {
  if (method === "mobile") return t("receiptRetrieve.mobile");
  if (method === "email") return t("adminPortal.email");
  return t("adminPortal.receiptNo");
}

function fieldPlaceholder(method) {
  if (method === "mobile") return "9826441863";
  if (method === "email") return "donor@example.com";
  return "AADAR-2026-000001";
}

function withDateRange(body, range) {
  if (!range?.from || !range?.to) return body;
  return { ...body, date_from: range.from, date_to: range.to };
}

function lookupErrorMessage(err, t) {
  if (err?.code === "no_donations_in_range") return t("adminPortal.noDonationsInRange");
  if (err?.code === "invalid_date_range") return t("adminPortal.dateRangeInvalid");
  if (err?.code === "no_email_failures") return t("adminPortal.emailNoFailures");
  if (err?.code === "email_tracking_unavailable") return t("adminPortal.emailTrackingUnavailable");
  if (err?.code === "duplicate_request") return t("adminPortal.emailAlreadySending");
  return (err && err.message) || t("adminPortal.lookupFailed");
}

async function postAdminLookup(body, { secret, username }) {
  const res = await fetch("/api/admin-donation-receipt-lookup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Receipt-Secret": secret,
      "X-Admin-Receipt-Username": username || "",
    },
    body: JSON.stringify({ ...body, secret, username }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(formatApiErrorMessage(data, res.status));
    err.status = res.status;
    err.code = data.code || "";
    throw err;
  }
  return data;
}

export default function AdminReceiptRetrieve({ onBack, onLogout, adminSecret, adminUsername }) {
  const { t, i18n } = useTranslation();
  const receiptLocale = i18n.language === "hi" ? "hi" : "en";
  const [lookup, setLookup] = useState(emptyLookup);
  const [appliedRange, setAppliedRange] = useState(null);
  const [dateReset, setDateReset] = useState(0);
  const [dateTruncated, setDateTruncated] = useState(false);
  const [donationsList, setDonationsList] = useState(null);
  const [listKind, setListKind] = useState("search");
  const [notice, setNotice] = useState("");
  const [emailDelivery, setEmailDelivery] = useState(null);
  const [busy, setBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [error, setError] = useState("");
  const [downloadMsg, setDownloadMsg] = useState("");
  const [emailMsg, setEmailMsg] = useState("");
  const [emailTarget, setEmailTarget] = useState("");
  const [sendToEmail, setSendToEmail] = useState("");
  const [record, setRecord] = useState(null);
  const donationsHeadingRef = useRef(null);

  const donorEmail = String(record?.donor?.email || "").trim();
  const canEmailDonor = Boolean(donorEmail && record?.verified && record?.paymentId);
  const sendToCheck = validateEmail(sendToEmail);
  const canSendToAddress = Boolean(record?.verified && record?.paymentId && sendToCheck.ok);

  const resetResult = () => {
    setRecord(null);
    setError("");
    setDownloadMsg("");
    setEmailMsg("");
    setEmailTarget("");
    setSendToEmail("");
    setDonationsList(null);
    setListKind("search");
    setNotice("");
    setEmailDelivery(null);
    setDateTruncated(false);
  };

  const handleDownload = async () => {
    if (!record || !record.verified) return;
    setEmailMsg("");
    setDownloadMsg(t("adminPortal.preparingPdf"));
    const { downloadReceiptPdf } = await import("utils/donationReceipt");
    const result = await downloadReceiptPdf(record);
    setDownloadMsg(
      result === "pdf" ? t("donationResult.pdfDownloaded") : t("donationResult.downloadFailed")
    );
  };

  const handleEmailDonor = async () => {
    if (!canEmailDonor || emailBusy) return;
    setError("");
    setDownloadMsg("");
    setEmailMsg(t("adminPortal.sendingEmail"));
    setEmailTarget("donor");
    setEmailBusy(true);
    try {
      const result = await postAdminLookup(
        {
          mode: "resend_email",
          payment_id: record.paymentId,
          receipt_no: record.receiptNo || "",
          locale: record.locale === "hi" ? "hi" : receiptLocale,
        },
        { secret: adminSecret, username: adminUsername }
      );
      const sentTo = result?.email || donorEmail;
      const receiptNo = result?.receipt_no || record.receiptNo || "";
      setEmailMsg(t("adminPortal.emailSentTo", { receiptNo, email: sentTo }));
      if (result?.email_delivery) setEmailDelivery(result.email_delivery);
    } catch (err) {
      setEmailMsg("");
      setError(lookupErrorMessage(err, t));
    } finally {
      setEmailBusy(false);
      setEmailTarget("");
    }
  };

  const handleSendToAddress = async () => {
    if (!record?.verified || !record?.paymentId || emailBusy) return;
    if (!sendToCheck.ok) {
      setEmailMsg("");
      setError(t("adminPortal.enterSendEmail"));
      return;
    }
    setError("");
    setDownloadMsg("");
    setEmailMsg(t("adminPortal.sendingEmail"));
    setEmailTarget("address");
    setEmailBusy(true);
    try {
      const result = await postAdminLookup(
        {
          mode: "resend_email",
          payment_id: record.paymentId,
          receipt_no: record.receiptNo || "",
          to_email: sendToCheck.value,
          locale: record.locale === "hi" ? "hi" : receiptLocale,
        },
        { secret: adminSecret, username: adminUsername }
      );
      const sentTo = result?.email || sendToCheck.value;
      const receiptNo = result?.receipt_no || record.receiptNo || "";
      setEmailMsg(t("adminPortal.emailSentTo", { receiptNo, email: sentTo }));
      if (result?.email_delivery) setEmailDelivery(result.email_delivery);
    } catch (err) {
      setEmailMsg("");
      setError(lookupErrorMessage(err, t));
    } finally {
      setEmailBusy(false);
      setEmailTarget("");
    }
  };

  const handleFailedEmails = async () => {
    resetResult();
    setBusy(true);
    try {
      const result = await postAdminLookup(
        { mode: "email_failures", locale: receiptLocale },
        { secret: adminSecret, username: adminUsername }
      );
      const rows = result?.donations;
      if (!Array.isArray(rows) || rows.length === 0) {
        setListKind("email_failures");
        setNotice(t("adminPortal.emailNoFailures"));
        return;
      }
      setListKind("email_failures");
      setDonationsList(rows);
    } catch (err) {
      if (err?.code === "no_email_failures") {
        setListKind("email_failures");
        setNotice(t("adminPortal.emailNoFailures"));
        return;
      }
      setError(lookupErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const handleFindDonations = async (rangeOverride) => {
    const range = rangeOverride === undefined ? appliedRange : rangeOverride;
    const hasLookup = isLookupValid(lookup.method, lookup.value);
    const hasRange = Boolean(range?.from && range?.to);
    const valueEntered = String(lookup.value || "").trim().length > 0;
    if (valueEntered && !hasLookup) {
      setError(lookupInvalidMessage(lookup.method, t));
      return;
    }
    if (!hasLookup && !hasRange) {
      setError(t("adminPortal.enterDateOrLookup"));
      return;
    }

    resetResult();
    setBusy(true);
    try {
      if (!hasLookup) {
        const result = await postAdminLookup(
          {
            mode: "date_range",
            date_from: range.from,
            date_to: range.to,
            locale: receiptLocale,
          },
          { secret: adminSecret, username: adminUsername }
        );
        const rows = result?.donations;
        if (!Array.isArray(rows) || rows.length === 0) {
          throw new Error(t("adminPortal.noDonationsInRange"));
        }
        setDateTruncated(Boolean(result.truncated));
        setDonationsList(rows);
        window.requestAnimationFrame(() => {
          donationsHeadingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
        return;
      }

      if (lookup.method === "receipt_no") {
        const result = await postAdminLookup(
          withDateRange(
            {
              mode: "receipt_no",
              receipt_no: normalizeReceiptNoInput(lookup.value),
              locale: receiptLocale,
            },
            range
          ),
          { secret: adminSecret, username: adminUsername }
        );
        if (!result?.record) throw new Error(t("adminPortal.receiptNotFound"));
        setRecord(result.record);
        setEmailDelivery(result.email_delivery || null);
        return;
      }

      const contactPayload =
        lookup.method === "email"
          ? {
              mode: "email",
              contact_type: "email",
              donor_email: validateEmail(lookup.value).value,
              locale: receiptLocale,
            }
          : {
              mode: "mobile",
              contact_type: "mobile",
              donor_contact: normalizeContact(lookup.value),
              locale: receiptLocale,
            };

      const result = await postAdminLookup(withDateRange(contactPayload, range), {
        secret: adminSecret,
        username: adminUsername,
      });
      const rows = result?.donations;
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error(
          lookup.method === "email"
            ? t("adminPortal.noDonationsEmail")
            : t("adminPortal.noDonations")
        );
      }
      setDonationsList(rows);
      window.requestAnimationFrame(() => {
        donationsHeadingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (err) {
      setError(lookupErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const handleDateRangeChange = (next) => {
    setAppliedRange(next);
    resetResult();
  };

  const handleClearAll = () => {
    setAppliedRange(null);
    setDateReset((value) => value + 1);
    setLookup((prev) => ({ ...prev, value: "" }));
    resetResult();
  };

  const handleSelectDonation = async (paymentId) => {
    if (!paymentId) return;
    setError("");
    setDownloadMsg("");
    setEmailMsg("");
    setBusy(true);
    try {
      const result = await postAdminLookup(
        {
          mode: "payment_id",
          payment_id: paymentId,
          locale: receiptLocale,
        },
        { secret: adminSecret, username: adminUsername }
      );
      if (!result?.record) throw new Error(t("adminPortal.receiptNotFound"));
      setRecord(result.record);
      setEmailDelivery(result.email_delivery || null);
      setDonationsList(null);
    } catch (err) {
      setError((err && err.message) || t("adminPortal.receiptNotFound"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card sx={{ p: { xs: 2.5, sm: 3 }, borderRadius: "18px" }}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        justifyContent="space-between"
        alignItems={{ xs: "stretch", sm: "center" }}
        spacing={1.5}
        mb={2.5}
      >
        <Box>
          <Typography sx={{ fontWeight: 800, color: "#1f2a44", fontSize: "1.25rem" }}>
            {t("adminPortal.retrieveTitle")}
          </Typography>
          <Typography sx={{ color: "#64748b", fontSize: "0.9rem", mt: 0.5 }}>
            {t("adminPortal.retrieveSubtitle")}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
          <LanguageSelector />
          <MKButton
            variant="outlined"
            color="dark"
            onClick={onBack}
            sx={{ textTransform: "none", fontWeight: 700 }}
          >
            {t("adminPortal.back")}
          </MKButton>
          <MKButton
            variant="text"
            color="dark"
            onClick={onLogout}
            sx={{ textTransform: "none", fontWeight: 700 }}
          >
            {t("adminPortal.logout")}
          </MKButton>
        </Stack>
      </Stack>

      {record ? (
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" mb={2}>
            <CheckCircleIcon sx={{ color: "#2e7d32" }} />
            <Typography sx={{ fontWeight: 800, color: "#2e7d32", fontSize: "1.05rem" }}>
              {t("adminPortal.receiptLoaded")}
            </Typography>
          </Stack>

          <Box sx={{ mb: 2 }}>
            <DonationReceiptSheet record={record} logoSrc={aadarLogo} />
          </Box>

          <EmailDeliveryNote delivery={emailDelivery} locale={receiptLocale} />

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <MKButton
              fullWidth
              variant="contained"
              color="success"
              startIcon={<DownloadOutlinedIcon />}
              onClick={handleDownload}
              disabled={busy || emailBusy}
              sx={{ fontWeight: 800, textTransform: "none", borderRadius: "10px" }}
            >
              {t("adminPortal.downloadPdf")}
            </MKButton>
            <MKButton
              fullWidth
              variant="outlined"
              color="success"
              startIcon={
                emailBusy && emailTarget === "donor" ? (
                  <CircularProgress size={18} color="inherit" thickness={5} />
                ) : (
                  <EmailOutlinedIcon />
                )
              }
              onClick={handleEmailDonor}
              disabled={!canEmailDonor || busy || emailBusy}
              sx={{
                fontWeight: 800,
                textTransform: "none",
                borderRadius: "10px",
                borderColor: "#2e7d32",
                color: "#2e7d32",
                "&.Mui-disabled": { opacity: 0.55 },
              }}
            >
              {emailBusy && emailTarget === "donor"
                ? t("adminPortal.sendingEmail")
                : donorEmail
                ? t("adminPortal.emailToDonor")
                : t("adminPortal.noDonorEmail")}
            </MKButton>
            <MKButton
              fullWidth
              variant="outlined"
              color="dark"
              startIcon={<ReplayOutlinedIcon />}
              onClick={resetResult}
              disabled={busy || emailBusy}
              sx={{ fontWeight: 700, textTransform: "none", borderRadius: "10px" }}
            >
              {t("adminPortal.searchAgain")}
            </MKButton>
          </Stack>

          {donorEmail ? (
            <Typography
              variant="body2"
              sx={{
                mt: 1.25,
                textAlign: "center",
                color: "rgba(31,42,68,0.62)",
                fontSize: "0.84rem",
              }}
            >
              {t("adminPortal.willEmailTo", { email: donorEmail })}
            </Typography>
          ) : (
            <Typography
              variant="body2"
              sx={{ mt: 1.25, textAlign: "center", color: "#b45309", fontSize: "0.84rem" }}
            >
              {t("adminPortal.noDonorEmailHint")}
            </Typography>
          )}

          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.25}
            alignItems={{ xs: "stretch", sm: "flex-start" }}
            sx={{ mt: 1.5 }}
          >
            <TextField
              label={t("adminPortal.sendToEmailLabel")}
              placeholder={t("adminPortal.sendToEmailPlaceholder")}
              value={sendToEmail}
              onChange={(e) => setSendToEmail(e.target.value)}
              type="email"
              fullWidth
              disabled={busy || emailBusy}
              inputProps={{ autoCapitalize: "none", autoCorrect: "off", spellCheck: false }}
              sx={fieldSx}
            />
            <MKButton
              variant="contained"
              color="success"
              onClick={handleSendToAddress}
              disabled={!canSendToAddress || busy || emailBusy}
              startIcon={
                emailBusy && emailTarget === "address" ? (
                  <CircularProgress size={18} color="inherit" thickness={5} />
                ) : (
                  <EmailOutlinedIcon />
                )
              }
              sx={{
                fontWeight: 800,
                textTransform: "none",
                borderRadius: "10px",
                minWidth: { sm: 190 },
                height: 44,
                flexShrink: 0,
                mt: { sm: "8px" },
              }}
            >
              {emailBusy && emailTarget === "address"
                ? t("adminPortal.sendingEmail")
                : t("adminPortal.sendToThisEmail")}
            </MKButton>
          </Stack>

          {downloadMsg ? (
            <Typography
              variant="body2"
              sx={{ mt: 1, textAlign: "center", color: "rgba(31,42,68,0.72)" }}
            >
              {downloadMsg}
            </Typography>
          ) : null}

          {emailMsg ? (
            <Typography
              variant="body2"
              sx={{ mt: 1, textAlign: "center", color: "#2e7d32", fontWeight: 600 }}
            >
              {emailMsg}
            </Typography>
          ) : null}

          {error ? (
            <Alert severity="error" sx={{ mt: 1.5 }}>
              {error}
            </Alert>
          ) : null}
        </Box>
      ) : (
        <Stack spacing={2}>
          <AdminReceiptDateFilter
            appliedRange={appliedRange}
            disabled={busy}
            resetSignal={dateReset}
            onChange={handleDateRangeChange}
          />

          <Tabs
            value={lookup.method}
            onChange={(_, value) => {
              setLookup({ method: value, value: "" });
              setError("");
              setDonationsList(null);
              setDateTruncated(false);
            }}
            sx={tabSx}
          >
            <Tab
              value="mobile"
              icon={<PhoneIphoneOutlinedIcon sx={{ fontSize: { xs: 16, sm: 18 } }} />}
              iconPosition="start"
              label={t("adminPortal.mobile")}
            />
            <Tab
              value="email"
              icon={<EmailOutlinedIcon sx={{ fontSize: { xs: 16, sm: 18 } }} />}
              iconPosition="start"
              label={t("adminPortal.email")}
            />
            <Tab
              value="receipt_no"
              icon={<ReceiptLongOutlinedIcon sx={{ fontSize: { xs: 16, sm: 18 } }} />}
              iconPosition="start"
              label={t("adminPortal.receiptNo")}
            />
          </Tabs>

          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) handleFindDonations();
            }}
          >
            <TextField
              label={fieldLabel(lookup.method, t)}
              value={lookup.value}
              onChange={(e) => setLookup((prev) => ({ ...prev, value: e.target.value }))}
              placeholder={fieldPlaceholder(lookup.method)}
              type={
                lookup.method === "mobile" ? "tel" : lookup.method === "email" ? "email" : "text"
              }
              inputProps={
                lookup.method === "receipt_no"
                  ? { autoCapitalize: "characters", spellCheck: false }
                  : lookup.method === "email"
                  ? { autoCapitalize: "none", autoCorrect: "off", spellCheck: false }
                  : undefined
              }
              fullWidth
              sx={{ ...fieldSx, mb: 2 }}
              disabled={busy}
            />

            <Stack direction="row" spacing={1.25} alignItems="center">
              <MKButton
                type="button"
                variant="outlined"
                color="success"
                disabled={busy}
                onClick={handleClearAll}
                sx={{
                  textTransform: "none",
                  fontWeight: 700,
                  borderRadius: "12px",
                  borderColor: "#2e7d32",
                  color: "#174f28",
                  px: { xs: 1.5, sm: 2.25 },
                  py: 1.15,
                  flexShrink: 0,
                }}
              >
                {t("adminPortal.clearAll")}
              </MKButton>
              <MKButton
                type="submit"
                variant="contained"
                color="success"
                disabled={busy}
                fullWidth
                startIcon={
                  busy ? (
                    <CircularProgress size={18} color="inherit" thickness={5} />
                  ) : (
                    <SearchOutlinedIcon />
                  )
                }
                sx={{ fontWeight: 800, textTransform: "none", borderRadius: "12px", py: 1.15 }}
              >
                {busy ? t("adminPortal.searching") : t("adminPortal.findDonations")}
              </MKButton>
            </Stack>
          </Box>

          <MKButton
            type="button"
            variant="outlined"
            color="success"
            disabled={busy}
            onClick={handleFailedEmails}
            sx={{
              textTransform: "none",
              fontWeight: 700,
              borderRadius: "12px",
              borderColor: "#2e7d32",
              color: "#174f28",
            }}
          >
            {t("adminPortal.emailFailedOnly")}
          </MKButton>

          {error ? <Alert severity="error">{error}</Alert> : null}
          {notice ? <Alert severity="info">{notice}</Alert> : null}

          {donationsList?.length ? (
            <Box>
              <Typography
                ref={donationsHeadingRef}
                sx={{ fontWeight: 800, color: "#1f2a44", mb: 0.5, fontSize: "0.9375rem" }}
              >
                {listKind === "email_failures"
                  ? t("adminPortal.emailFailuresTitle")
                  : t("adminPortal.donationsFound")}
              </Typography>
              {appliedRange ? (
                <Typography sx={{ color: "#174f28", fontWeight: 600, mb: 1.25 }} variant="body2">
                  {t("adminPortal.showingRange", {
                    from: formatCalendarDate(appliedRange.from, receiptLocale),
                    to: formatCalendarDate(appliedRange.to, receiptLocale),
                  })}
                  {dateTruncated ? ` ${t("adminPortal.latestInRange", { count: 25 })}` : ""}
                </Typography>
              ) : (
                <Box sx={{ mb: 0.75 }} />
              )}
              <Stack spacing={1.25}>
                {donationsList.map((item) => (
                  <Box
                    key={item.paymentId || item.receiptNo}
                    sx={{
                      p: 1.5,
                      borderRadius: "12px",
                      border: "1px solid rgba(30,107,53,0.12)",
                      bgcolor: panelGreen,
                      display: "flex",
                      flexDirection: { xs: "column", sm: "row" },
                      alignItems: { xs: "stretch", sm: "center" },
                      justifyContent: "space-between",
                      gap: 1.25,
                    }}
                  >
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 800, color: "#2e7d32" }}>
                        {formatInr(item.amountInr)}
                      </Typography>
                      <Typography sx={{ fontSize: "0.875rem", color: "#64748b" }}>
                        {formatPaidAt(item.paidAt, receiptLocale)}
                        {item.programLabel ? ` · ${item.programLabel}` : ""}
                      </Typography>
                      {item.utr ? (
                        <Typography
                          sx={{
                            fontSize: "0.75rem",
                            color: "rgba(31,42,68,0.55)",
                            mt: 0.25,
                            wordBreak: "break-all",
                          }}
                        >
                          {t("adminPortal.upiRef")}: {item.utr}
                        </Typography>
                      ) : null}
                      {item.receiptNo ? (
                        <Typography
                          sx={{
                            fontSize: "0.75rem",
                            color: "rgba(31,42,68,0.55)",
                            mt: 0.25,
                            wordBreak: "break-all",
                          }}
                        >
                          {item.receiptNo}
                        </Typography>
                      ) : item.paymentId ? (
                        <Typography
                          sx={{
                            fontSize: "0.75rem",
                            color: "rgba(31,42,68,0.55)",
                            mt: 0.25,
                            wordBreak: "break-all",
                          }}
                        >
                          {item.paymentId}
                        </Typography>
                      ) : null}
                      <EmailDeliveryNote
                        delivery={item.emailDelivery}
                        locale={receiptLocale}
                        compact
                      />
                    </Box>
                    <MKButton
                      variant="outlined"
                      size="small"
                      disabled={busy}
                      startIcon={<ReceiptLongOutlinedIcon />}
                      onClick={() => handleSelectDonation(item.paymentId)}
                      sx={{
                        flexShrink: 0,
                        fontWeight: 700,
                        textTransform: "none",
                        borderRadius: "10px",
                        borderColor: "#2e7d32",
                        color: "#2e7d32",
                      }}
                    >
                      {t("adminPortal.viewReceipt")}
                    </MKButton>
                  </Box>
                ))}
              </Stack>
            </Box>
          ) : null}
        </Stack>
      )}
    </Card>
  );
}

AdminReceiptRetrieve.propTypes = {
  onBack: PropTypes.func.isRequired,
  onLogout: PropTypes.func.isRequired,
  adminSecret: PropTypes.string.isRequired,
  adminUsername: PropTypes.string,
};

AdminReceiptRetrieve.defaultProps = {
  adminUsername: "",
};
