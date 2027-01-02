import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import {
  Link,
  unstable_useBlocker as useBlocker,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";

import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Grid from "@mui/material/Grid";
import InputAdornment from "@mui/material/InputAdornment";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import MuiLink from "@mui/material/Link";

import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import EmailOutlinedIcon from "@mui/icons-material/EmailOutlined";
import FavoriteBorderIcon from "@mui/icons-material/FavoriteBorder";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import LocationCityOutlinedIcon from "@mui/icons-material/LocationCityOutlined";
import LocationOnOutlinedIcon from "@mui/icons-material/LocationOnOutlined";
import MapOutlinedIcon from "@mui/icons-material/MapOutlined";
import ContactEmergencyOutlinedIcon from "@mui/icons-material/ContactEmergencyOutlined";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import PhoneIphoneOutlinedIcon from "@mui/icons-material/PhoneIphoneOutlined";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import VolunteerActivismOutlinedIcon from "@mui/icons-material/VolunteerActivismOutlined";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import GppGoodOutlinedIcon from "@mui/icons-material/GppGoodOutlined";
import LanguageIcon from "@mui/icons-material/Language";

import MKBox from "components/MKBox";
import MKButton from "components/MKButton";
import ExpandableTermsCheckbox from "components/ExpandableTermsCheckbox";
import aadarLogo from "assets/images/logos/logo-aadar.jpg";
import kindnessHelpingHands from "assets/images/kindness-helping-hands.png";
import { ReactComponent as RazorpayLogoLight } from "assets/images/logos/razorpay-logo-light.svg";
import { PRIVACY_POLICY_PATH, TERMS_CONDITIONS_PATH } from "utils/paths";

import {
  EMAIL_MAX,
  ADDRESS_MAX,
  NAME_MAX,
  NOTE_MAX,
  PAN_LEN,
  PHONE_LEN,
  DONATE_PAGE_PATH,
  DONATE_WIDGET_HASH,
  DONATION_CHECKOUT_PATH,
  formatGeneralDonationLabel,
  hasCheckoutEntrySource,
  resolveCheckoutEntry,
  normalizeIndianMobileDigits,
  sanitizeAmountInput,
  sanitizeText,
  toPaise,
  validateAddressLine,
  validateAmountInr,
  validateCity,
  validateContactIN,
  validatePinIn,
  validateRequiredSelection,
  validateEmail,
  validateFatherOrHusbandName,
  validateName,
  validateNote,
  validatePan,
} from "utils/donation";
import { getApiUrl, postJson } from "utils/api";
import {
  buildRazorpayCheckoutOptions,
  buildRazorpaySubscriptionCheckoutOptions,
  formatRazorpayPaymentFailedError,
  getRazorpayKeyMode,
  isRazorpayTestKey,
} from "utils/razorpayCheckout";
import { resolveMembershipEntry, getMembershipAmountInr } from "utils/membership";
import { buildDonationReceiptRecord } from "utils/buildDonationReceiptRecord";
import { saveDonationReceipt } from "utils/donationReceiptStorage";
import { TITLE_FONT_FAMILY } from "utils/fonts";

const PRESET_AMOUNTS = Object.freeze([501, 1001, 3001, 5001, 15001]);
const MOST_CHOSEN_AMOUNT = 1001;

function localizeValidationError(error, errors, lang) {
  if (!error || lang !== "hi" || !errors) return error;

  const staticMap = {
    "Enter an amount.": errors.enterAmount,
    "Enter the amount in whole rupees, without paise.": errors.amountPositiveWhole,
    "Name is required.": errors.nameRequired,
    "Enter the full name.": errors.nameTooShort,
    "Use only letters, spaces, and hyphens in the name.": errors.nameInvalid,
    "Father's / husband's name is required.": errors.fatherRequired,
    "Email is required.": errors.emailRequired,
    "Enter a valid email address.": errors.emailInvalid,
    "Mobile number is required.": errors.phoneRequired,
    "Enter a valid 10-digit mobile number.": errors.phoneInvalid,
    "Address is required.": errors.addressRequired,
    "Enter house no., street, locality, or landmark.": errors.addressTooShort,
    "State is required.": errors.stateRequired,
    "City is required.": errors.cityRequired,
    "Select a state first.": errors.selectStateFirst,
    "PIN code is required.": errors.pinRequired,
    "Enter a 6-digit PIN code.": errors.pinInvalid,
    "Enter a valid 6-digit PIN code.": errors.pinInvalidFormat,
    "Enter a valid city name.": errors.cityInvalid,
    "PAN is required.": errors.panRequired,
    "PAN must be 10 characters, for example ABCDE1234F.": errors.panLength,
    "Enter a valid PAN (e.g. ABCDE1234F).": errors.panInvalid,
  };
  if (staticMap[error]) return staticMap[error];

  const minMatch = error.match(/^Minimum donation is ₹(\d+)\.$/);
  if (minMatch) return errors.minAmount.replace("{{min}}", minMatch[1]);

  const maxMatch = error.match(
    /^Maximum online donation is ₹([\d,]+)\. For larger amounts please contact us\.$/
  );
  if (maxMatch) return errors.maxAmount.replace("{{max}}", maxMatch[1]);

  return error;
}

/** Organization IDs shown for Section 80G eligibility (test / donation page). */
const AADAR_ORG_PAN = "AAIAA2457N";
const AADAR_80G_REG_NO = "AAIAA2457N24BP01";

const HEADING_FONT = TITLE_FONT_FAMILY;
const BODY_FONT = '"Lato", "Lato-fallback", "Helvetica", "Arial", sans-serif';

const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];

const CITIES_BY_STATE = {
  "Andhra Pradesh": ["Visakhapatnam", "Vijayawada", "Guntur", "Nellore", "Tirupati"],
  Assam: ["Guwahati", "Silchar", "Dibrugarh", "Jorhat"],
  Bihar: ["Patna", "Gaya", "Muzaffarpur", "Bhagalpur"],
  Chhattisgarh: ["Raipur", "Bhilai", "Bilaspur", "Durg"],
  Delhi: ["New Delhi", "South Delhi", "North Delhi", "East Delhi", "West Delhi"],
  Gujarat: ["Ahmedabad", "Surat", "Vadodara", "Rajkot", "Gandhinagar"],
  Haryana: ["Gurugram", "Faridabad", "Panipat", "Ambala"],
  "Himachal Pradesh": ["Shimla", "Dharamshala", "Mandi", "Solan"],
  Jharkhand: ["Ranchi", "Jamshedpur", "Dhanbad", "Bokaro"],
  Karnataka: ["Bengaluru", "Mysuru", "Mangaluru", "Hubballi", "Belagavi"],
  Kerala: ["Thiruvananthapuram", "Kochi", "Kozhikode", "Thrissur"],
  "Madhya Pradesh": ["Gwalior", "Indore", "Bhopal", "Jabalpur", "Ujjain", "Sagar"],
  Maharashtra: ["Mumbai", "Pune", "Nagpur", "Nashik", "Thane", "Aurangabad"],
  Odisha: ["Bhubaneswar", "Cuttack", "Rourkela", "Puri"],
  Punjab: ["Ludhiana", "Amritsar", "Jalandhar", "Patiala"],
  Rajasthan: ["Jaipur", "Jodhpur", "Udaipur", "Kota", "Ajmer"],
  "Tamil Nadu": ["Chennai", "Coimbatore", "Madurai", "Tiruchirappalli", "Salem"],
  Telangana: ["Hyderabad", "Warangal", "Nizamabad", "Karimnagar"],
  "Uttar Pradesh": ["Lucknow", "Kanpur", "Varanasi", "Agra", "Noida", "Ghaziabad"],
  Uttarakhand: ["Dehradun", "Haridwar", "Rishikesh", "Haldwani"],
  "West Bengal": ["Kolkata", "Howrah", "Durgapur", "Siliguri"],
};

function citiesForState(state) {
  if (!state) return [];
  return CITIES_BY_STATE[state] || [];
}

function waitAtLeast(ms, startedAt) {
  const remaining = ms - (Date.now() - startedAt);
  if (remaining <= 0) return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, remaining));
}

/** Readable secondary text on the payment form (labels, helpers, placeholders). */
const formTextMuted = "#4a5568";
const formTextPlaceholder = "#5c6b82";
const formTextPrimary = "#1f2a44";
const formIconColor = "#6b7a90";

/** Typed value size; labels read larger, placeholders stay quieter. */
const formInputFontSize = "0.9375rem";
const formLabelFontSize = "1rem";
const formPlaceholderFontSize = "0.8125rem";
const formInputMinHeight = 48;

const formFieldSx = {
  "& .MuiOutlinedInput-root": {
    borderRadius: "12px",
    backgroundColor: "#ffffff",
    fontSize: formInputFontSize,
    minHeight: formInputMinHeight,
    alignItems: "center",
    boxSizing: "border-box",
    transition: "border-color 0.15s ease, box-shadow 0.15s ease",
    "& fieldset": {
      borderColor: "rgba(31, 42, 68, 0.14)",
    },
    "&:hover fieldset": {
      borderColor: "rgba(46, 125, 50, 0.35)",
    },
    "&.Mui-focused": {
      boxShadow: "0 0 0 3px rgba(46, 125, 50, 0.1)",
    },
    "& .MuiOutlinedInput-input": {
      py: 1.15,
      fontSize: formInputFontSize,
      fontWeight: 500,
      lineHeight: 1.45,
    },
    "& .MuiAutocomplete-input": {
      py: 1.15,
      fontSize: formInputFontSize,
      fontWeight: 500,
    },
    "& input, & textarea": {
      color: formTextPrimary,
      fontSize: formInputFontSize,
      fontWeight: 500,
    },
    "& input::placeholder, & textarea::placeholder": {
      color: formTextPlaceholder,
      opacity: 1,
      fontSize: `${formPlaceholderFontSize} !important`,
      fontWeight: 400,
    },
    "& .MuiInputAdornment-positionStart": {
      marginRight: 0.5,
      alignSelf: "center",
    },
  },
  "& .MuiInputLabel-root": {
    color: formTextMuted,
    fontWeight: 600,
    fontSize: formLabelFontSize,
    lineHeight: 1.35,
    "&.MuiInputLabel-shrink": {
      fontSize: formLabelFontSize,
      fontWeight: 700,
      lineHeight: 1.35,
      /* MUI default scale(0.75) makes labels too small — keep them readable */
      transform: "translate(14px, -9px) scale(0.88)",
    },
    "&.Mui-focused": {
      color: "#2e7d32",
    },
    "&.Mui-error": {
      color: "#d32f2f",
    },
  },
  "& .MuiFormHelperText-root": {
    color: formTextMuted,
    fontWeight: 500,
    marginLeft: 0.25,
    marginTop: 0.35,
    minHeight: "0.85em",
    lineHeight: 1.35,
    fontSize: "0.75rem",
    "&.Mui-error": {
      color: "#d32f2f",
    },
  },
};

const formIconSx = { color: formIconColor, fontSize: 20 };
/** Vertical gap between donation field rows — room to breathe. */
const formGridSpacing = 1.75;
const autocompleteFieldSx = {
  display: "block",
  width: "100%",
  "& .MuiOutlinedInput-root": { minHeight: formInputMinHeight },
};

const formSectionTitleSx = {
  fontFamily: BODY_FONT,
  fontWeight: 700,
  fontSize: "0.95rem",
  letterSpacing: 0,
  textTransform: "none",
  color: "#1f2a44",
  mb: 1.75,
  lineHeight: 1.3,
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  textAlign: "left",
  width: "100%",
  gap: 1,
};

function FormStepTitle({ step, children, sx: sxProp }) {
  return (
    <Typography component="h2" sx={{ ...formSectionTitleSx, ...sxProp }}>
      <Box
        component="span"
        aria-hidden
        sx={{
          width: 26,
          height: 26,
          borderRadius: "50%",
          backgroundColor: "#2e7d32",
          color: "#fff",
          fontSize: "0.75rem",
          fontWeight: 800,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          lineHeight: 1,
        }}
      >
        {step}
      </Box>
      {children}
    </Typography>
  );
}

FormStepTitle.propTypes = {
  step: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
  children: PropTypes.node.isRequired,
  sx: PropTypes.object,
};

function DiyaIcon({ sx }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 24 24"
      aria-hidden
      sx={{ width: 22, height: 22, flexShrink: 0, ...sx }}
    >
      <path
        fill="#e67e22"
        d="M12 3c1.1 1.6 1.6 2.8 1.6 3.8 0 1.1-.7 2-1.6 2s-1.6-.9-1.6-2C10.4 5.8 10.9 4.6 12 3z"
      />
      <path
        fill="#f4a261"
        d="M5.5 14.5c0-2.2 2.9-4 6.5-4s6.5 1.8 6.5 4c0 .4-.2.8-.5 1H6c-.3-.2-.5-.6-.5-1z"
      />
      <path fill="#e67e22" d="M6 16.2h12c.4 1.4-1.6 2.8-6 2.8s-6.4-1.4-6-2.8z" />
    </Box>
  );
}

DiyaIcon.propTypes = {
  sx: PropTypes.object,
};

function KindnessIllustration({ sx }) {
  return (
    <Box
      component="img"
      src={kindnessHelpingHands}
      alt=""
      aria-hidden
      sx={{
        width: "100%",
        maxWidth: 280,
        height: "auto",
        display: "block",
        objectFit: "contain",
        ...sx,
      }}
    />
  );
}

KindnessIllustration.propTypes = {
  sx: PropTypes.object,
};

const policyLinkSx = { fontWeight: 600, color: "#1565c0", fontSize: "0.78rem" };

function verificationFailureMessage(verification, fallback) {
  if (!verification) return fallback;
  const { reason, payment_status: paymentStatus } = verification;
  switch (reason) {
    case "invalid_signature":
      return "Payment signature could not be verified. Please contact us with your payment ID.";
    case "not_captured":
      return `Payment was not captured (status: ${
        paymentStatus || "unknown"
      }). Please contact us with your payment ID.`;
    case "order_mismatch":
      return "Payment does not match this donation order. Please contact us with your payment ID.";
    case "payment_fetch_failed":
      return "We could not confirm this payment with Razorpay yet. If money was debited, contact us with your payment ID.";
    case "invalid_amount":
      return "Payment amount could not be verified. Please contact us with your payment ID.";
    default:
      return fallback;
  }
}

function loadRazorpayCheckoutScript() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(true);

    const existing = document.querySelector(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(true));
      existing.addEventListener("error", () =>
        reject(
          new Error(
            "Online payment is not available right now. Please try again later or contact us."
          )
        )
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () =>
      reject(
        new Error(
          "Online payment is not available right now. Please try again later or contact us."
        )
      );
    document.body.appendChild(script);
  });
}

export default function RazorpayTestPage() {
  const { t, i18n } = useTranslation();
  const form = t("donationForm");
  const sidebar = form.sidebar;

  const keyId = process.env.REACT_APP_RAZORPAY_KEY_ID || "";
  const keyMode = getRazorpayKeyMode(keyId);
  const location = useLocation();
  const navigate = useNavigate();

  const isHi = i18n.language === "hi";
  const toggleLanguage = () => i18n.changeLanguage(isHi ? "en" : "hi");

  const policyLinkComponents = useMemo(
    () => ({
      1: (
        <MuiLink
          component={Link}
          to={TERMS_CONDITIONS_PATH}
          target="_blank"
          rel="noopener noreferrer"
          underline="always"
          sx={policyLinkSx}
        />
      ),
      2: (
        <MuiLink
          component={Link}
          to={PRIVACY_POLICY_PATH}
          target="_blank"
          rel="noopener noreferrer"
          underline="always"
          sx={policyLinkSx}
        />
      ),
    }),
    []
  );

  const localizeError = useCallback(
    (error) => localizeValidationError(error, form.errors, i18n.language),
    [form.errors, i18n.language]
  );

  const fieldHelper = useCallback(
    (check) => (check.error ? localizeError(check.error) : " "),
    [localizeError]
  );

  const checkoutEntry = useMemo(
    () => resolveCheckoutEntry(location, MOST_CHOSEN_AMOUNT),
    [location]
  );
  const purposeKey = checkoutEntry.purposeKey;
  const programFromUrl = checkoutEntry.programFromEntry;

  // Recurring membership mode (Donate2 "Become a member" → checkout with router state).
  const membershipEntry = useMemo(() => resolveMembershipEntry(location), [location]);
  const isMembershipMode = !!membershipEntry;
  const membershipTierKey = membershipEntry?.tierKey || null;
  const membershipFrequency = membershipEntry?.frequency || null;
  const membershipAmountInr = isMembershipMode
    ? getMembershipAmountInr(membershipTierKey, membershipFrequency)
    : 0;
  const membershipTierLabels = t("donatePage.membership.tiers");
  const membershipTierLabel = membershipTierKey
    ? membershipTierLabels?.[membershipTierKey] ||
      membershipTierKey.charAt(0).toUpperCase() + membershipTierKey.slice(1)
    : "";

  const presetForInr = (inr) => (PRESET_AMOUNTS.includes(inr) ? inr : null);

  const initialAmount = String(checkoutEntry.amountInr);

  const [amountInr, setAmountInr] = useState(initialAmount);
  const [amountClamped, setAmountClamped] = useState(() => checkoutEntry.amountClamped);
  const [selectedPreset, setSelectedPreset] = useState(() => presetForInr(checkoutEntry.amountInr));

  const [name, setName] = useState("");
  const [fatherOrHusbandName, setFatherOrHusbandName] = useState("");
  const [email, setEmail] = useState("");
  const [contact, setContact] = useState("");
  const [pan, setPan] = useState("");
  const [address, setAddress] = useState("");
  const [stateSel, setStateSel] = useState("");
  const [citySel, setCitySel] = useState("");
  const [pin, setPin] = useState("");
  const [purposeText, setPurposeText] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  const [touched, setTouched] = useState({});

  useEffect(() => {
    const entry = resolveCheckoutEntry(location, MOST_CHOSEN_AMOUNT);
    setAmountInr(String(entry.amountInr));
    setAmountClamped(entry.amountClamped);
    setSelectedPreset(presetForInr(entry.amountInr));
    // Prefill purpose so custom amounts never show an empty program/purpose.
    if (!entry.programFromEntry && entry.amountInr) {
      setPurposeText((prev) => prev || formatGeneralDonationLabel(entry.amountInr));
    } else if (entry.programFromEntry) {
      setPurposeText((prev) => prev || entry.programFromEntry.label);
    }
  }, [location]);

  const [busyPhase, setBusyPhase] = useState(null);
  const [error, setError] = useState("");
  const [apiSetupWarning, setApiSetupWarning] = useState("");
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const leaveAllowedRef = useRef(false);

  const paymentBusy = Boolean(busyPhase);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leaveAllowedRef.current &&
      currentLocation.pathname === DONATION_CHECKOUT_PATH &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search)
  );

  const resetPaymentUi = useCallback(() => {
    setBusyPhase(null);
  }, []);

  const paymentProgressMessage = useMemo(() => {
    if (busyPhase === "opening" || busyPhase === "awaitingPayment") {
      return form.openingCheckout || "Opening checkout…";
    }
    if (busyPhase === "processing") return form.checkingDonation || "Checking donation…";
    if (busyPhase === "creatingReceipt") return form.creatingReceipt || "Creating receipt…";
    if (busyPhase === "redirecting") return form.redirecting || "Almost done…";
    return "";
  }, [busyPhase, form]);

  const showPaymentOverlay = Boolean(busyPhase && busyPhase !== "awaitingPayment");

  const donatePageTarget = `${DONATE_PAGE_PATH}#${DONATE_WIDGET_HASH}`;

  const isFormDirty = useMemo(
    () =>
      Boolean(
        name.trim() ||
          fatherOrHusbandName.trim() ||
          email.trim() ||
          contact.trim() ||
          pan.trim() ||
          address.trim() ||
          stateSel ||
          citySel ||
          pin.trim() ||
          purposeText.trim() ||
          privacyAccepted
      ),
    [
      name,
      fatherOrHusbandName,
      email,
      contact,
      pan,
      address,
      stateSel,
      citySel,
      pin,
      purposeText,
      privacyAccepted,
    ]
  );

  const shouldConfirmLeave = isFormDirty || paymentBusy;

  useEffect(() => {
    if (hasCheckoutEntrySource(location) || resolveMembershipEntry(location)) return;
    leaveAllowedRef.current = true;
    navigate(donatePageTarget, { replace: true });
  }, [location, navigate, donatePageTarget]);

  useEffect(() => {
    if (!shouldConfirmLeave) return undefined;

    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [shouldConfirmLeave]);

  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (paymentBusy) {
      setError(form.cannotLeaveDuringPayment);
      blocker.reset();
      return;
    }
    setLeaveDialogOpen(true);
  }, [blocker, paymentBusy, form.cannotLeaveDuringPayment]);

  const requestLeaveCheckout = useCallback(() => {
    if (paymentBusy) {
      setError(form.cannotLeaveDuringPayment);
      return;
    }
    setLeaveDialogOpen(true);
  }, [paymentBusy, form.cannotLeaveDuringPayment]);

  const confirmLeaveCheckout = useCallback(() => {
    leaveAllowedRef.current = true;
    setLeaveDialogOpen(false);
    if (blocker.state === "blocked") {
      blocker.proceed();
      return;
    }
    navigate(donatePageTarget, { replace: true });
  }, [blocker, navigate, donatePageTarget]);

  const stayOnCheckout = useCallback(() => {
    setLeaveDialogOpen(false);
    if (blocker.state === "blocked") blocker.reset();
  }, [blocker]);

  useEffect(() => {
    loadRazorpayCheckoutScript().catch(() => {});
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return undefined;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(getApiUrl("/api/health"));
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;

        if (!res.ok) {
          setApiSetupWarning(
            "Online payment is not available right now. Please try again later or contact us."
          );
          return;
        }

        const rz = data && data.razorpay;
        if (rz && (!rz.key_id || !rz.key_secret)) {
          setApiSetupWarning(
            "Online payment is not available right now. Please try again later or contact us."
          );
          return;
        }

        setApiSetupWarning("");
      } catch {
        if (!cancelled) {
          setApiSetupWarning(
            "Online payment is not available right now. Please try again later or contact us."
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const amountCheck = useMemo(() => {
    if (isMembershipMode) {
      return membershipAmountInr > 0
        ? { ok: true, valueInr: membershipAmountInr }
        : { ok: false, valueInr: 0, error: "This membership option is not available." };
    }
    return validateAmountInr(amountInr);
  }, [isMembershipMode, membershipAmountInr, amountInr]);

  useEffect(() => {
    if (isMembershipMode || programFromUrl) return;
    if (!amountCheck.ok) return;
    const nextLabel = formatGeneralDonationLabel(amountCheck.valueInr);
    setPurposeText((prev) => {
      const trimmed = (prev || "").trim();
      if (!trimmed || /^General Donation\b/i.test(trimmed)) return nextLabel;
      return prev;
    });
  }, [amountCheck.ok, amountCheck.valueInr, isMembershipMode, programFromUrl]);

  const paymentButtonLabel = paymentBusy
    ? paymentProgressMessage || form.openingCheckout
    : form.proceedPayment;

  const nameCheck = useMemo(() => validateName(name), [name]);
  const fatherOrHusbandNameCheck = useMemo(
    () => validateFatherOrHusbandName(fatherOrHusbandName),
    [fatherOrHusbandName]
  );
  const emailCheck = useMemo(() => validateEmail(email), [email]);
  const contactCheck = useMemo(() => validateContactIN(contact), [contact]);
  const panCheck = useMemo(() => validatePan(pan), [pan]);
  const purposeCheck = useMemo(() => validateNote(purposeText), [purposeText]);
  const addressCheck = useMemo(() => validateAddressLine(address), [address]);
  const stateCheck = useMemo(() => validateRequiredSelection(stateSel, "State"), [stateSel]);
  const cityCheck = useMemo(() => {
    if (!stateSel) {
      return { ok: false, value: citySel, error: "Select a state first." };
    }
    return validateCity(citySel);
  }, [stateSel, citySel]);
  const pinCheck = useMemo(() => validatePinIn(pin), [pin]);

  const amountPaise = amountCheck.ok ? toPaise(amountCheck.valueInr) : 0;

  const resolvedProgramLabel = useMemo(() => {
    if (programFromUrl && amountCheck.ok && amountCheck.valueInr === programFromUrl.amountInr) {
      return programFromUrl.label;
    }
    if (amountCheck.ok) {
      return formatGeneralDonationLabel(amountCheck.valueInr);
    }
    return formatGeneralDonationLabel(0);
  }, [programFromUrl, amountCheck.ok, amountCheck.valueInr]);

  const formValid =
    amountCheck.ok &&
    nameCheck.ok &&
    fatherOrHusbandNameCheck.ok &&
    emailCheck.ok &&
    contactCheck.ok &&
    panCheck.ok &&
    addressCheck.ok &&
    stateCheck.ok &&
    cityCheck.ok &&
    pinCheck.ok &&
    privacyAccepted;

  const buildOrderNote = useCallback(() => {
    if (purposeCheck.value) return sanitizeText(purposeCheck.value, NOTE_MAX);
    // Custom / free amount: never leave purpose blank on the order notes.
    if (!programFromUrl && amountCheck.ok) {
      return sanitizeText(formatGeneralDonationLabel(amountCheck.valueInr), NOTE_MAX);
    }
    if (programFromUrl && amountCheck.ok) {
      return sanitizeText(programFromUrl.label, NOTE_MAX);
    }
    return "";
  }, [purposeCheck.value, programFromUrl, amountCheck.ok, amountCheck.valueInr]);

  const goToDonationResult = useCallback(
    (record) => {
      saveDonationReceipt(record);
      leaveAllowedRef.current = true;
      navigate(record.status === "success" ? "/donation/success" : "/donation/failed");
    },
    [navigate]
  );

  const startPayment = useCallback(async () => {
    setError("");
    setTouched({
      amount: true,
      name: true,
      fatherOrHusbandName: true,
      email: true,
      contact: true,
      pan: true,
      address: true,
      state: true,
      city: true,
      pin: true,
    });

    if (!keyId) {
      setError("Online payment is not available right now. Please try again later or contact us.");
      return;
    }
    if (!isRazorpayTestKey(keyId) && process.env.NODE_ENV === "development") {
      setError("Online payment is not available right now. Please try again later or contact us.");
      return;
    }
    if (!formValid) {
      setError(form.fixFieldsError);
      return;
    }

    setBusyPhase("opening");
    try {
      await loadRazorpayCheckoutScript();

      if (isMembershipMode) {
        const donor = {
          name: nameCheck.value,
          fatherOrHusbandName: fatherOrHusbandNameCheck.value,
          email: emailCheck.value,
          contact: contactCheck.value,
          pan: panCheck.value,
          address: addressCheck.value,
          state: stateCheck.value,
          city: cityCheck.value,
          pin: pinCheck.value,
        };

        const subscription = await postJson("/api/membership-subscription-create", {
          tierKey: membershipTierKey,
          frequency: membershipFrequency,
          notes: {
            note: buildOrderNote(),
            donor_name: nameCheck.value,
            donor_father_or_husband: fatherOrHusbandNameCheck.value,
            donor_email: emailCheck.value,
            donor_contact: contactCheck.value,
            donor_pan: panCheck.value,
            donor_address: addressCheck.value,
            donor_state: stateCheck.value,
            donor_city: cityCheck.value,
            donor_pin: pinCheck.value,
            privacy_consent: "accepted",
            donor_locale: isHi ? "hi" : "en",
          },
        });

        const membershipProgramLabel = `${subscription.tier_label} Membership (${subscription.frequency_label})`;

        const options = buildRazorpaySubscriptionCheckoutOptions({
          keyId,
          subscriptionId: subscription.subscription_id,
          tierLabel: subscription.tier_label,
          frequencyLabel: subscription.frequency_label,
          name: nameCheck.value,
          email: emailCheck.value,
          contact: contactCheck.value,
          onDismiss: () => resetPaymentUi(),
          onSuccess: async (response) => {
            setBusyPhase("processing");
            const processingStartedAt = Date.now();
            try {
              const verification = await postJson("/api/membership-subscription-verify", {
                razorpay_subscription_id: response.razorpay_subscription_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              });

              await waitAtLeast(750, processingStartedAt);
              const paymentOk = !!(verification && verification.verified);
              const confirmedAmountInr =
                paymentOk && verification.amount_paise
                  ? Math.round(Number(verification.amount_paise) / 100)
                  : membershipAmountInr;
              setBusyPhase("creatingReceipt");
              const receiptStartedAt = Date.now();
              await waitAtLeast(650, receiptStartedAt);
              setBusyPhase("redirecting");
              goToDonationResult(
                buildDonationReceiptRecord({
                  status: paymentOk ? "success" : "unverified",
                  locale: isHi ? "hi" : "en",
                  amountInr: confirmedAmountInr,
                  donor,
                  paymentId: response.razorpay_payment_id,
                  orderId:
                    (verification && verification.order_id) || response.razorpay_subscription_id,
                  receiptNo: (verification && verification.receipt_no) || "",
                  purpose: purposeCheck.value,
                  programLabel: membershipProgramLabel,
                  paymentMethod: (verification && verification.payment_method) || "",
                  keyId,
                  verified: paymentOk,
                  receiptEmailSent: !!(verification && verification.receipt_email_sent),
                  receiptAccessToken: (verification && verification.receipt_access_token) || "",
                  subscriptionId: response.razorpay_subscription_id,
                  frequency: membershipFrequency,
                  errorDescription: paymentOk
                    ? ""
                    : verificationFailureMessage(
                        verification,
                        "Payment could not be verified. Please contact us with your payment ID."
                      ),
                })
              );
            } catch (e) {
              await waitAtLeast(750, processingStartedAt);
              setBusyPhase("creatingReceipt");
              const receiptStartedAt = Date.now();
              await waitAtLeast(650, receiptStartedAt);
              setBusyPhase("redirecting");
              goToDonationResult(
                buildDonationReceiptRecord({
                  status: "unverified",
                  locale: isHi ? "hi" : "en",
                  amountInr: membershipAmountInr,
                  donor,
                  paymentId: response.razorpay_payment_id,
                  orderId: response.razorpay_subscription_id,
                  receiptNo: "",
                  purpose: purposeCheck.value,
                  programLabel: membershipProgramLabel,
                  keyId,
                  verified: false,
                  subscriptionId: response.razorpay_subscription_id,
                  frequency: membershipFrequency,
                  errorDescription:
                    (e && e.message) ||
                    "We could not confirm this payment. Please try again, or contact us with your payment ID.",
                })
              );
            }
          },
        });

        const rzp = new window.Razorpay(options);
        rzp.on("payment.failed", (resp) => {
          setBusyPhase("redirecting");
          const err = (resp && resp.error) || {};
          goToDonationResult(
            buildDonationReceiptRecord({
              status: "failed",
              locale: isHi ? "hi" : "en",
              amountInr: membershipAmountInr,
              donor,
              orderId:
                (resp && resp.error && resp.error.metadata && resp.error.metadata.order_id) ||
                subscription.subscription_id,
              receiptNo: "",
              purpose: purposeCheck.value,
              programLabel: membershipProgramLabel,
              keyId,
              subscriptionId: subscription.subscription_id,
              frequency: membershipFrequency,
              errorCode: err.code || "",
              errorDescription: formatRazorpayPaymentFailedError(err),
            })
          );
        });

        rzp.open();
        setBusyPhase("awaitingPayment");
        return;
      }

      const razorpayReceiptRef = `rcpt_${Date.now()}`;
      const programLabelForOrder = resolvedProgramLabel;
      const orderRequest = {
        currency: "INR",
        receipt: razorpayReceiptRef,
        notes: {
          note: buildOrderNote() || programLabelForOrder,
          purpose: programLabelForOrder,
          donor_name: nameCheck.value,
          donor_father_or_husband: fatherOrHusbandNameCheck.value,
          donor_email: emailCheck.value,
          donor_contact: contactCheck.value,
          donor_pan: panCheck.value,
          donor_address: addressCheck.value,
          donor_state: stateCheck.value,
          donor_city: cityCheck.value,
          donor_pin: pinCheck.value,
          privacy_consent: "accepted",
          donor_locale: isHi ? "hi" : "en",
        },
      };

      const orderProgram =
        programFromUrl && amountCheck.valueInr === programFromUrl.amountInr ? programFromUrl : null;
      if (orderProgram && purposeKey) {
        orderRequest.purpose = purposeKey;
      } else {
        orderRequest.amount = amountPaise;
      }

      const order = await postJson("/api/razorpay-order", orderRequest);

      const clientKeyMode = getRazorpayKeyMode(keyId);
      if (
        order.key_mode &&
        order.key_mode !== "unknown" &&
        clientKeyMode !== "unknown" &&
        order.key_mode !== clientKeyMode
      ) {
        setError("Online payment is not set up correctly. Please try again later or contact us.");
        resetPaymentUi();
        return;
      }

      const options = buildRazorpayCheckoutOptions({
        keyId,
        order,
        program: orderProgram || { label: programLabelForOrder, amountInr: amountCheck.valueInr },
        name: nameCheck.value,
        email: emailCheck.value,
        contact: contactCheck.value,
        note: buildOrderNote() || programLabelForOrder,
        onDismiss: () => resetPaymentUi(),
        onSuccess: async (response) => {
          setBusyPhase("processing");
          const processingStartedAt = Date.now();
          const donor = {
            name: nameCheck.value,
            fatherOrHusbandName: fatherOrHusbandNameCheck.value,
            email: emailCheck.value,
            contact: contactCheck.value,
            pan: panCheck.value,
            address: addressCheck.value,
            state: stateCheck.value,
            city: cityCheck.value,
            pin: pinCheck.value,
          };
          try {
            const verification = await postJson("/api/razorpay-verify", {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            await waitAtLeast(750, processingStartedAt);

            const paymentOk = !!(verification && verification.verified);
            const confirmedAmountInr =
              paymentOk && verification.amount_paise
                ? Math.round(Number(verification.amount_paise) / 100)
                : amountCheck.valueInr;
            setBusyPhase("creatingReceipt");
            const receiptStartedAt = Date.now();
            await waitAtLeast(650, receiptStartedAt);
            setBusyPhase("redirecting");
            goToDonationResult(
              buildDonationReceiptRecord({
                status: paymentOk ? "success" : "unverified",
                locale: isHi ? "hi" : "en",
                amountInr: confirmedAmountInr,
                donor,
                paymentId: response.razorpay_payment_id,
                orderId: response.razorpay_order_id,
                receiptNo: (verification && verification.receipt_no) || "",
                purpose: purposeCheck.value || formatGeneralDonationLabel(confirmedAmountInr),
                programLabel: orderProgram?.label || formatGeneralDonationLabel(confirmedAmountInr),
                paymentMethod: (verification && verification.payment_method) || "",
                keyId,
                verified: paymentOk,
                receiptEmailSent: !!(verification && verification.receipt_email_sent),
                receiptAccessToken: (verification && verification.receipt_access_token) || "",
                errorDescription: paymentOk
                  ? ""
                  : verificationFailureMessage(
                      verification,
                      "Payment could not be verified. Please contact us with your payment ID."
                    ),
              })
            );
          } catch (e) {
            await waitAtLeast(750, processingStartedAt);
            setBusyPhase("creatingReceipt");
            const receiptStartedAt = Date.now();
            await waitAtLeast(650, receiptStartedAt);
            setBusyPhase("redirecting");
            goToDonationResult(
              buildDonationReceiptRecord({
                status: "unverified",
                locale: isHi ? "hi" : "en",
                amountInr: amountCheck.valueInr,
                donor,
                paymentId: response.razorpay_payment_id,
                orderId: response.razorpay_order_id,
                receiptNo: "",
                purpose: purposeCheck.value || formatGeneralDonationLabel(amountCheck.valueInr),
                programLabel:
                  orderProgram?.label || formatGeneralDonationLabel(amountCheck.valueInr),
                keyId,
                verified: false,
                errorDescription:
                  (e && e.message) ||
                  "We could not confirm this payment. Please try again, or contact us with your payment ID.",
              })
            );
          }
        },
      });

      const rzp = new window.Razorpay(options);
      rzp.on("payment.failed", (resp) => {
        setBusyPhase("redirecting");
        const err = (resp && resp.error) || {};
        goToDonationResult(
          buildDonationReceiptRecord({
            status: "failed",
            locale: isHi ? "hi" : "en",
            amountInr: amountCheck.valueInr,
            donor: {
              name: nameCheck.value,
              fatherOrHusbandName: fatherOrHusbandNameCheck.value,
              email: emailCheck.value,
              contact: contactCheck.value,
              pan: panCheck.value,
              address: addressCheck.value,
              state: stateCheck.value,
              city: cityCheck.value,
              pin: pinCheck.value,
            },
            orderId:
              (resp && resp.error && resp.error.metadata && resp.error.metadata.order_id) || "",
            receiptNo: "",
            purpose: purposeCheck.value || resolvedProgramLabel,
            programLabel: resolvedProgramLabel,
            keyId,
            errorCode: err.code || "",
            errorDescription: formatRazorpayPaymentFailedError(err),
          })
        );
      });

      rzp.open();
      setBusyPhase("awaitingPayment");
    } catch (e) {
      setError(
        (e && e.message) ||
          "Online payment is not available right now. Please try again later or contact us."
      );
      resetPaymentUi();
    }
  }, [
    keyId,
    isHi,
    formValid,
    amountPaise,
    nameCheck.value,
    fatherOrHusbandNameCheck.value,
    emailCheck.value,
    contactCheck.value,
    panCheck.value,
    addressCheck.value,
    stateCheck.value,
    cityCheck.value,
    pinCheck.value,
    buildOrderNote,
    programFromUrl,
    purposeKey,
    purposeCheck.value,
    amountCheck.valueInr,
    resolvedProgramLabel,
    goToDonationResult,
    form.fixFieldsError,
    resetPaymentUi,
    isMembershipMode,
    membershipTierKey,
    membershipFrequency,
    membershipAmountInr,
  ]);

  const markTouched = (field) => () => setTouched((t) => ({ ...t, [field]: true }));
  const showError = (field, check) => touched[field] && !check.ok;

  const onSelectPreset = (amt) => {
    setSelectedPreset(amt);
    setAmountInr(String(amt));
  };

  const onCustomAmountChange = (e) => {
    setAmountInr(sanitizeAmountInput(e.target.value));
    setSelectedPreset(null);
  };

  const cityOptions = citiesForState(stateSel);

  const brandGreen = "#2e7d32";
  const accentOrange = "#ECA533";
  const payOrange = "#e67e22";

  return (
    <MKBox
      minHeight="100vh"
      sx={{
        background: "linear-gradient(180deg, #f4f7f4 0%, #eef1f6 55%, #e8ecf3 100%)",
        py: { xs: 2.5, sm: 5 },
        px: { xs: 1.5, sm: 2.5 },
      }}
    >
      <Card
        elevation={0}
        sx={{
          maxWidth: 1180,
          mx: "auto",
          borderRadius: "22px",
          border: "1px solid rgba(31, 42, 68, 0.07)",
          boxShadow: "0 24px 56px rgba(31, 42, 68, 0.07)",
          overflow: "hidden",
        }}
      >
        <Grid container>
          {/* Left column — trust & branding */}
          <Grid
            item
            xs={12}
            md={3}
            sx={{
              background: "linear-gradient(165deg, #f8fcf8 0%, #f1f7f2 50%, #eaf3ec 100%)",
              borderRight: { md: "1px solid rgba(46, 125, 50, 0.1)" },
              borderBottom: { xs: "1px solid rgba(46, 125, 50, 0.1)", md: "none" },
            }}
          >
            <MKBox
              sx={{
                px: { xs: 2.5, sm: 3, md: 3.25 },
                pb: { xs: 3, sm: 3.5, md: 4.5 },
                pt: { xs: 2, sm: 2.5, md: 3 },
                height: "100%",
              }}
            >
              <Stack spacing={{ xs: 2.25, sm: 2.75 }} alignItems="center" textAlign="center">
                <Box
                  sx={{
                    width: { xs: "min(72%, 140px)", sm: "min(68%, 152px)" },
                    aspectRatio: "1",
                    borderRadius: "50%",
                    p: "2px",
                    background: `linear-gradient(145deg, ${brandGreen} 0%, #1b5e20 55%, ${brandGreen} 100%)`,
                    boxShadow: "0 8px 24px rgba(46, 125, 50, 0.18)",
                    mx: "auto",
                    overflow: "hidden",
                  }}
                >
                  <Box
                    component="img"
                    src={aadarLogo}
                    alt="Aadar Foundation"
                    sx={{
                      width: "100%",
                      height: "100%",
                      borderRadius: "50%",
                      objectFit: "cover",
                      objectPosition: "center",
                      transform: "scale(1.15)",
                      display: "block",
                    }}
                  />
                </Box>

                <Box sx={{ maxWidth: 340, px: 0.5 }}>
                  <Typography
                    variant="h5"
                    sx={{
                      fontFamily: HEADING_FONT,
                      fontWeight: 800,
                      color: brandGreen,
                      fontSize: { xs: "1.35rem", sm: "1.5rem" },
                      lineHeight: 1.25,
                    }}
                  >
                    {sidebar.orgName}
                  </Typography>
                  <Typography
                    variant="body1"
                    sx={{
                      fontFamily: BODY_FONT,
                      color: "#1f2a44",
                      fontWeight: 700,
                      mt: 0.6,
                      mb: 1.75,
                      fontSize: { xs: "0.92rem", sm: "0.98rem" },
                    }}
                  >
                    {sidebar.ashramName}
                  </Typography>
                  <Typography
                    variant="body2"
                    component="p"
                    sx={{
                      fontFamily: BODY_FONT,
                      color: brandGreen,
                      fontWeight: 800,
                      fontSize: { xs: "0.95rem", sm: "1.02rem" },
                      lineHeight: 1.35,
                      letterSpacing: "0.01em",
                      m: 0,
                      mt: 0.25,
                      textAlign: "center",
                    }}
                  >
                    {sidebar.tagline}
                  </Typography>
                  <Typography
                    variant="body2"
                    component="p"
                    sx={{
                      fontFamily: BODY_FONT,
                      color: "#7a8799",
                      fontWeight: 400,
                      lineHeight: 1.7,
                      mt: 1.25,
                      fontSize: "0.8125rem",
                      m: 0,
                      textAlign: "center",
                      maxWidth: 300,
                      mx: "auto",
                    }}
                  >
                    {sidebar.supportMessage}
                  </Typography>
                </Box>

                <Box sx={{ width: "100%", pt: 0.5, textAlign: "center" }}>
                  <Typography
                    variant="body2"
                    sx={{
                      fontFamily: BODY_FONT,
                      color: "#5a6b82",
                      fontWeight: 500,
                      fontStyle: "italic",
                      fontSize: "0.8rem",
                      lineHeight: 1.55,
                      px: 1,
                      mb: 1.25,
                    }}
                  >
                    {sidebar.kindnessQuote}
                  </Typography>
                  <KindnessIllustration sx={{ mx: "auto" }} />
                </Box>

                <Box
                  sx={{
                    width: "100%",
                    borderRadius: "16px",
                    p: { xs: 2, sm: 2.25 },
                    backgroundColor: "rgba(255, 255, 255, 0.65)",
                    border: "1px solid rgba(79, 169, 83, 0.16)",
                  }}
                >
                  <Stack direction="row" spacing={1.25} alignItems="flex-start">
                    <GppGoodOutlinedIcon
                      sx={{ fontSize: 26, color: brandGreen, flexShrink: 0, mt: 0.1 }}
                      aria-hidden
                    />
                    <Typography
                      variant="body2"
                      component="p"
                      sx={{
                        fontFamily: BODY_FONT,
                        fontWeight: 500,
                        color: "#1f2a44",
                        lineHeight: 1.6,
                        fontSize: "0.8125rem",
                        textAlign: "left",
                        m: 0,
                      }}
                    >
                      <Trans
                        i18nKey="donationForm.sidebar.taxBenefit"
                        components={{
                          1: <Box component="strong" sx={{ color: brandGreen, fontWeight: 700 }} />,
                        }}
                      />
                    </Typography>
                  </Stack>
                  <Divider sx={{ my: 1.5, borderColor: "rgba(46, 125, 50, 0.12)" }} />
                  <Stack spacing={0.5} alignItems="center">
                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 600, color: "#1f2a44", letterSpacing: "0.02em" }}
                    >
                      {sidebar.panLabel}{" "}
                      <Box component="span" sx={{ fontWeight: 700, color: brandGreen }}>
                        {AADAR_ORG_PAN}
                      </Box>
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 600, color: "#1f2a44", letterSpacing: "0.02em" }}
                    >
                      {sidebar.reg80gLabel}{" "}
                      <Box component="span" sx={{ fontWeight: 700, color: brandGreen }}>
                        {AADAR_80G_REG_NO}
                      </Box>
                    </Typography>
                  </Stack>
                </Box>

                <Stack
                  direction={{ xs: "column", sm: "row", md: "column" }}
                  spacing={1}
                  sx={{ width: "100%", pt: 0.5 }}
                >
                  {[
                    { icon: ShieldOutlinedIcon, label: sidebar.securePayments },
                    { icon: LockOutlinedIcon, label: sidebar.sslSecured },
                    { icon: VolunteerActivismOutlinedIcon, label: sidebar.donationImpact },
                  ].map(({ icon: Icon, label }) => (
                    <Box
                      key={label}
                      sx={{
                        flex: 1,
                        display: "flex",
                        alignItems: "center",
                        gap: 1,
                        px: 1.25,
                        py: 1.1,
                        borderRadius: "12px",
                        backgroundColor: "#fff",
                        border: "1px solid rgba(31, 42, 68, 0.08)",
                        boxShadow: "0 2px 8px rgba(31, 42, 68, 0.04)",
                      }}
                    >
                      <Icon sx={{ fontSize: 18, color: accentOrange, flexShrink: 0 }} />
                      <Typography
                        variant="caption"
                        sx={{
                          fontWeight: 700,
                          color: "#4a5568",
                          fontSize: "0.72rem",
                          lineHeight: 1.3,
                        }}
                      >
                        {label}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              </Stack>
            </MKBox>
          </Grid>

          {/* Right column — form */}
          <Grid item xs={12} md={9}>
            <MKBox sx={{ p: { xs: 3, sm: 3.75, md: 4.5 } }}>
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                spacing={1.5}
                sx={{ mb: 3 }}
              >
                <Stack direction="row" alignItems="center" spacing={1}>
                  <Typography
                    variant="h4"
                    sx={{
                      fontFamily: HEADING_FONT,
                      fontWeight: 800,
                      fontSize: { xs: "1.4rem", sm: "1.65rem" },
                      color: "#1f2a44",
                      lineHeight: 1.2,
                    }}
                  >
                    {form.title}
                  </Typography>
                  <FavoriteBorderIcon sx={{ color: "#ff6b6b", fontSize: 24, opacity: 0.9 }} />
                </Stack>
                <Button
                  onClick={toggleLanguage}
                  variant="outlined"
                  size="small"
                  startIcon={<LanguageIcon />}
                  sx={{
                    flexShrink: 0,
                    textTransform: "none",
                    fontWeight: 600,
                    fontSize: "0.78rem",
                    borderRadius: "999px",
                    borderColor: "rgba(31, 42, 68, 0.14)",
                    color: "#1f2a44",
                    px: 1.5,
                    py: 0.55,
                    "&:hover": {
                      borderColor: brandGreen,
                      backgroundColor: "rgba(79, 169, 83, 0.06)",
                    },
                  }}
                >
                  {isHi ? form.languageToggleEn : form.languageToggle}
                </Button>
              </Stack>

              <Stack spacing={2.75}>
                {!keyId && (
                  <Alert severity="warning" sx={{ borderRadius: "12px" }}>
                    {form.missingKey}
                  </Alert>
                )}

                {keyId && keyMode === "live" && process.env.NODE_ENV === "development" && (
                  <Alert severity="error" sx={{ borderRadius: "12px" }}>
                    <Trans
                      i18nKey="donationForm.liveKeyWarning"
                      components={{
                        1: <strong />,
                        2: <Box component="code" />,
                        3: <strong />,
                        4: <Box component="code" />,
                      }}
                    />
                  </Alert>
                )}

                {amountClamped && !programFromUrl && (
                  <Alert severity="info" sx={{ borderRadius: "12px" }}>
                    {form.amountAdjusted}
                  </Alert>
                )}

                {programFromUrl &&
                  amountCheck.ok &&
                  amountCheck.valueInr === programFromUrl.amountInr && (
                    <Alert severity="info" sx={{ borderRadius: "12px" }}>
                      <Trans
                        i18nKey="donationForm.amountPrefilled"
                        values={{
                          label: programFromUrl.label,
                          amount: programFromUrl.amountInr.toLocaleString("en-IN"),
                        }}
                        components={{ 1: <strong /> }}
                      />
                    </Alert>
                  )}

                {!programFromUrl && amountCheck.ok && hasCheckoutEntrySource(location) && (
                  <Alert severity="info" sx={{ borderRadius: "12px" }}>
                    <Trans
                      i18nKey="donationForm.amountPrefilled"
                      values={{
                        label: resolvedProgramLabel,
                        amount: amountCheck.valueInr.toLocaleString("en-IN"),
                      }}
                      components={{ 1: <strong /> }}
                    />
                  </Alert>
                )}

                {isMembershipMode && (
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 1.5,
                      p: { xs: 1.75, sm: 2 },
                      borderRadius: "14px",
                      backgroundColor: "rgba(79, 169, 83, 0.07)",
                      border: "1px solid rgba(79, 169, 83, 0.18)",
                    }}
                  >
                    <Box>
                      <Typography sx={{ fontWeight: 800, color: "#1f2a44", fontSize: "1rem" }}>
                        {t("donationForm.membership.titleSuffix", { tier: membershipTierLabel })}
                      </Typography>
                      <Typography
                        sx={{ color: formTextMuted, fontSize: "0.8rem", fontWeight: 600 }}
                      >
                        {membershipFrequency === "yearly"
                          ? t("donationForm.membership.billedYearly")
                          : t("donationForm.membership.billedMonthly")}
                      </Typography>
                    </Box>
                    <Typography
                      sx={{ fontWeight: 900, color: brandGreen, fontSize: "1.3rem", flexShrink: 0 }}
                    >
                      ₹{membershipAmountInr.toLocaleString("en-IN")}
                      <Typography component="span" sx={{ fontSize: "0.75rem", fontWeight: 700 }}>
                        /
                        {membershipFrequency === "yearly"
                          ? t("donationForm.membership.perYearShort")
                          : t("donationForm.membership.perMonthShort")}
                      </Typography>
                    </Typography>
                  </Box>
                )}

                {/* Amount */}
                {!isMembershipMode && (
                  <Box>
                    <FormStepTitle step={1}>
                      {form.sectionAmount || form.selectAmountTitle}
                    </FormStepTitle>

                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 1.25,
                        mb: 2,
                        p: { xs: 1.5, sm: 1.75 },
                        borderRadius: "12px",
                        backgroundColor: "#FFF8F0",
                        border: "1px solid #FBE7D1",
                      }}
                    >
                      <DiyaIcon sx={{ mt: 0.15 }} />
                      <Typography
                        variant="body2"
                        sx={{
                          color: "#7D4F2A",
                          lineHeight: 1.55,
                          fontWeight: 500,
                          fontSize: "0.8125rem",
                          m: 0,
                        }}
                      >
                        <Trans
                          i18nKey="donationForm.shubhDanMessage"
                          components={{
                            1: <Box component="span" sx={{ color: payOrange, fontWeight: 700 }} />,
                          }}
                        />
                      </Typography>
                    </Box>

                    <Box
                      sx={{
                        display: "flex",
                        flexDirection: { xs: "column", md: "row" },
                        alignItems: { xs: "stretch", md: "center" },
                        gap: { xs: 1.5, md: 1.75 },
                      }}
                    >
                      <Stack
                        direction="row"
                        flexWrap="wrap"
                        useFlexGap
                        sx={{ gap: 1.1, flex: "1 1 auto", minWidth: 0 }}
                      >
                        {PRESET_AMOUNTS.map((amt) => {
                          const active = selectedPreset === amt && amountInr === String(amt);
                          return (
                            <Box
                              key={amt}
                              sx={{ position: "relative", flex: "1 1 88px", minWidth: 76 }}
                            >
                              {amt === MOST_CHOSEN_AMOUNT && (
                                <Box
                                  sx={{
                                    position: "absolute",
                                    top: -10,
                                    left: "50%",
                                    transform: "translateX(-50%)",
                                    backgroundColor: brandGreen,
                                    color: "#fff",
                                    px: 1,
                                    py: 0.2,
                                    borderRadius: "999px",
                                    fontSize: "0.62rem",
                                    fontWeight: 800,
                                    whiteSpace: "nowrap",
                                    zIndex: 1,
                                    boxShadow: "0 4px 10px rgba(46, 125, 50, 0.25)",
                                  }}
                                >
                                  {form.mostPopular}
                                </Box>
                              )}
                              <MKButton
                                fullWidth
                                variant="outlined"
                                onClick={() => onSelectPreset(amt)}
                                sx={{
                                  py: 1.25,
                                  borderRadius: "12px",
                                  fontWeight: 700,
                                  fontSize: "0.9rem",
                                  borderWidth: active ? 2 : 1,
                                  borderColor: active ? brandGreen : "rgba(31,42,68,0.12)",
                                  color: active ? brandGreen : "#24324f",
                                  backgroundColor: active ? "rgba(79, 169, 83, 0.1)" : "#fff",
                                  boxShadow: active
                                    ? "0 8px 20px rgba(46, 125, 50, 0.14)"
                                    : "0 1px 2px rgba(31, 42, 68, 0.04)",
                                  transition:
                                    "border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease",
                                  "&:hover": {
                                    borderColor: brandGreen,
                                    backgroundColor: "rgba(79, 169, 83, 0.08)",
                                  },
                                }}
                              >
                                ₹{amt.toLocaleString("en-IN")}
                              </MKButton>
                            </Box>
                          );
                        })}
                      </Stack>

                      <Box
                        sx={{
                          display: "flex",
                          flexDirection: { xs: "row", md: "column" },
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 0.75,
                          flexShrink: 0,
                          alignSelf: { xs: "stretch", md: "center" },
                          py: { md: 0.5 },
                        }}
                      >
                        <Box
                          component="span"
                          aria-hidden
                          sx={{
                            flex: { xs: 1, md: "none" },
                            width: { md: "1px" },
                            height: { xs: "1px", md: 18 },
                            bgcolor: "rgba(31, 42, 68, 0.12)",
                          }}
                        />
                        <Typography
                          variant="body2"
                          component="span"
                          sx={{
                            flexShrink: 0,
                            fontWeight: 700,
                            letterSpacing: "0.08em",
                            color: "rgba(31, 42, 68, 0.45)",
                            fontSize: "0.7rem",
                            lineHeight: 1,
                          }}
                        >
                          {form.orDivider}
                        </Typography>
                        <Box
                          component="span"
                          aria-hidden
                          sx={{
                            flex: { xs: 1, md: "none" },
                            width: { md: "1px" },
                            height: { xs: "1px", md: 18 },
                            bgcolor: "rgba(31, 42, 68, 0.12)",
                          }}
                        />
                      </Box>

                      <TextField
                        size="small"
                        label={form.customAmountLabel}
                        placeholder={form.customAmountPlaceholder}
                        value={amountInr}
                        onChange={onCustomAmountChange}
                        onBlur={markTouched("amount")}
                        error={showError("amount", amountCheck)}
                        helperText={
                          showError("amount", amountCheck) ? fieldHelper(amountCheck) : " "
                        }
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <Typography
                                sx={{
                                  fontWeight: 700,
                                  color: formTextMuted,
                                  fontSize: formInputFontSize,
                                }}
                              >
                                ₹
                              </Typography>
                            </InputAdornment>
                          ),
                          inputProps: { inputMode: "numeric", maxLength: 7, pattern: "[0-9]*" },
                        }}
                        sx={{
                          ...formFieldSx,
                          flex: { xs: "1 1 auto", md: "0 0 180px" },
                          minWidth: { md: 160 },
                          maxWidth: { md: 200 },
                        }}
                      />
                    </Box>
                  </Box>
                )}

                {/* Donor details */}
                <Box>
                  <FormStepTitle step={isMembershipMode ? 1 : 2}>
                    {form.sectionYourDetails || "Your Details"}
                  </FormStepTitle>
                  <Grid container spacing={formGridSpacing} alignItems="flex-start">
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        size="small"
                        required
                        label={form.fullNameLabel}
                        placeholder={form.fullNamePlaceholder}
                        value={name}
                        onChange={(e) => setName(sanitizeText(e.target.value, NAME_MAX))}
                        onBlur={markTouched("name")}
                        error={showError("name", nameCheck)}
                        helperText={showError("name", nameCheck) ? fieldHelper(nameCheck) : " "}
                        sx={formFieldSx}
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <PersonOutlineIcon sx={formIconSx} />
                            </InputAdornment>
                          ),
                        }}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        size="small"
                        required
                        label={form.mobileLabel}
                        placeholder={form.mobilePlaceholder}
                        value={contact}
                        onChange={(e) => setContact(normalizeIndianMobileDigits(e.target.value))}
                        onBlur={markTouched("contact")}
                        error={showError("contact", contactCheck)}
                        helperText={
                          showError("contact", contactCheck) ? fieldHelper(contactCheck) : " "
                        }
                        sx={formFieldSx}
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <PhoneIphoneOutlinedIcon sx={formIconSx} />
                            </InputAdornment>
                          ),
                          inputProps: { inputMode: "tel", maxLength: PHONE_LEN },
                        }}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        size="small"
                        required
                        label={form.emailLabel}
                        placeholder={form.emailPlaceholder}
                        value={email}
                        onChange={(e) => setEmail(sanitizeText(e.target.value, EMAIL_MAX))}
                        onBlur={markTouched("email")}
                        error={showError("email", emailCheck)}
                        helperText={showError("email", emailCheck) ? fieldHelper(emailCheck) : " "}
                        sx={formFieldSx}
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <EmailOutlinedIcon sx={formIconSx} />
                            </InputAdornment>
                          ),
                        }}
                      />
                    </Grid>
                    <Grid item xs={12} sm={6}>
                      <TextField
                        fullWidth
                        size="small"
                        required
                        label={form.fatherHusbandLabel}
                        placeholder={form.fatherHusbandPlaceholder}
                        value={fatherOrHusbandName}
                        onChange={(e) =>
                          setFatherOrHusbandName(sanitizeText(e.target.value, NAME_MAX))
                        }
                        onBlur={markTouched("fatherOrHusbandName")}
                        error={showError("fatherOrHusbandName", fatherOrHusbandNameCheck)}
                        helperText={
                          showError("fatherOrHusbandName", fatherOrHusbandNameCheck)
                            ? fieldHelper(fatherOrHusbandNameCheck)
                            : " "
                        }
                        sx={formFieldSx}
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <ContactEmergencyOutlinedIcon sx={formIconSx} />
                            </InputAdornment>
                          ),
                        }}
                      />
                    </Grid>
                    <Grid item xs={12}>
                      <TextField
                        fullWidth
                        size="small"
                        label={form.panLabel}
                        placeholder={form.panPlaceholder}
                        value={pan}
                        onChange={(e) =>
                          setPan(
                            sanitizeText(e.target.value, PAN_LEN)
                              .toUpperCase()
                              .replace(/[^A-Z0-9]/g, "")
                          )
                        }
                        onBlur={markTouched("pan")}
                        error={showError("pan", panCheck)}
                        helperText={
                          showError("pan", panCheck)
                            ? fieldHelper(panCheck)
                            : pan.trim()
                            ? " "
                            : form.panExemptionNote
                        }
                        FormHelperTextProps={
                          showError("pan", panCheck) || pan.trim()
                            ? undefined
                            : {
                                component: "p",
                                sx: {
                                  color: "#d32f2f",
                                  mt: 0.5,
                                  mb: 0,
                                  mx: 0,
                                  width: "100%",
                                  maxWidth: "100%",
                                  display: "block",
                                  textAlign: "left",
                                  lineHeight: 1.45,
                                  fontSize: { xs: "0.72rem", sm: "0.75rem" },
                                  fontWeight: 500,
                                },
                              }
                        }
                        sx={{
                          ...formFieldSx,
                          "& .MuiFormHelperText-root": {
                            minHeight: "unset",
                            whiteSpace: "normal",
                            marginLeft: 0,
                            marginRight: 0,
                            width: "100%",
                            maxWidth: "100%",
                            boxSizing: "border-box",
                          },
                        }}
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <BadgeOutlinedIcon sx={formIconSx} />
                            </InputAdornment>
                          ),
                          inputProps: { maxLength: PAN_LEN },
                        }}
                      />
                    </Grid>
                  </Grid>
                </Box>

                {/* Address + Purpose */}
                <Box
                  sx={{
                    display: "flex",
                    flexDirection: { xs: "column", md: "row" },
                    alignItems: "flex-start",
                    gap: { xs: 2.5, md: 2.5 },
                    width: "100%",
                  }}
                >
                  <Box sx={{ flex: { md: "1 1 58%" }, minWidth: 0, width: "100%" }}>
                    <FormStepTitle step={isMembershipMode ? 2 : 3}>
                      {form.sectionAddress || "Address"}
                    </FormStepTitle>
                    <Grid container spacing={formGridSpacing} alignItems="flex-start">
                      <Grid item xs={12}>
                        <TextField
                          fullWidth
                          size="small"
                          required
                          label={form.addressLabel}
                          placeholder={form.addressPlaceholder}
                          value={address}
                          onChange={(e) => setAddress(sanitizeText(e.target.value, ADDRESS_MAX))}
                          onBlur={markTouched("address")}
                          error={showError("address", addressCheck)}
                          helperText={
                            showError("address", addressCheck) ? fieldHelper(addressCheck) : " "
                          }
                          sx={formFieldSx}
                          InputProps={{
                            startAdornment: (
                              <InputAdornment position="start">
                                <LocationOnOutlinedIcon sx={formIconSx} />
                              </InputAdornment>
                            ),
                          }}
                        />
                      </Grid>
                      <Grid item xs={12} sm={4} sx={{ display: "flex", flexDirection: "column" }}>
                        <Autocomplete
                          fullWidth
                          size="small"
                          sx={autocompleteFieldSx}
                          options={INDIAN_STATES}
                          value={stateSel || null}
                          onChange={(_, value) => {
                            setStateSel(value || "");
                            setCitySel("");
                          }}
                          onBlur={markTouched("state")}
                          isOptionEqualToValue={(opt, val) => opt === val}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              size="small"
                              required
                              label={form.stateLabel}
                              placeholder={form.statePlaceholder}
                              onBlur={(e) => {
                                params.inputProps.onBlur?.(e);
                                markTouched("state")();
                              }}
                              error={showError("state", stateCheck)}
                              helperText={
                                showError("state", stateCheck) ? fieldHelper(stateCheck) : " "
                              }
                              sx={formFieldSx}
                              InputProps={{
                                ...params.InputProps,
                                startAdornment: (
                                  <>
                                    <InputAdornment position="start">
                                      <MapOutlinedIcon sx={formIconSx} />
                                    </InputAdornment>
                                    {params.InputProps.startAdornment}
                                  </>
                                ),
                              }}
                            />
                          )}
                        />
                      </Grid>
                      <Grid item xs={12} sm={4} sx={{ display: "flex", flexDirection: "column" }}>
                        <Autocomplete
                          freeSolo
                          fullWidth
                          size="small"
                          sx={autocompleteFieldSx}
                          disabled={!stateSel}
                          options={cityOptions}
                          value={citySel}
                          inputValue={citySel}
                          onInputChange={(_, value) => setCitySel(value)}
                          onChange={(_, value) => setCitySel(value || "")}
                          onBlur={markTouched("city")}
                          filterOptions={(opts, { inputValue }) => {
                            const q = inputValue.trim().toLowerCase();
                            if (!q) return opts;
                            return opts.filter((c) => c.toLowerCase().includes(q));
                          }}
                          noOptionsText={stateSel ? form.cityNoOptions : form.citySelectStateFirst}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              size="small"
                              required
                              label={form.cityLabel}
                              placeholder={
                                stateSel ? form.cityPlaceholder : form.cityPlaceholderNoState
                              }
                              onBlur={(e) => {
                                params.inputProps.onBlur?.(e);
                                markTouched("city")();
                              }}
                              error={showError("city", cityCheck)}
                              helperText={
                                showError("city", cityCheck) ? fieldHelper(cityCheck) : " "
                              }
                              sx={formFieldSx}
                              InputProps={{
                                ...params.InputProps,
                                startAdornment: (
                                  <>
                                    <InputAdornment position="start">
                                      <LocationCityOutlinedIcon sx={formIconSx} />
                                    </InputAdornment>
                                    {params.InputProps.startAdornment}
                                  </>
                                ),
                              }}
                            />
                          )}
                        />
                      </Grid>
                      <Grid item xs={12} sm={4} sx={{ display: "flex", flexDirection: "column" }}>
                        <TextField
                          fullWidth
                          size="small"
                          required
                          label={form.pinLabel}
                          placeholder={form.pinPlaceholder}
                          value={pin}
                          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          onBlur={markTouched("pin")}
                          error={showError("pin", pinCheck)}
                          helperText={showError("pin", pinCheck) ? fieldHelper(pinCheck) : " "}
                          sx={formFieldSx}
                          InputProps={{
                            startAdornment: (
                              <InputAdornment position="start">
                                <LocationOnOutlinedIcon sx={formIconSx} />
                              </InputAdornment>
                            ),
                            inputProps: { inputMode: "numeric", maxLength: 6 },
                          }}
                        />
                      </Grid>
                    </Grid>
                  </Box>

                  <Box sx={{ flex: { md: "1 1 42%" }, minWidth: 0, width: "100%" }}>
                    <FormStepTitle step={isMembershipMode ? 3 : 4}>
                      {form.sectionPurpose || form.purposeLabel}
                    </FormStepTitle>
                    <Autocomplete
                      freeSolo
                      fullWidth
                      size="small"
                      sx={autocompleteFieldSx}
                      options={resolvedProgramLabel ? [resolvedProgramLabel] : []}
                      value={purposeText}
                      onChange={(_, value) => setPurposeText(sanitizeText(value || "", NOTE_MAX))}
                      onInputChange={(_, value) =>
                        setPurposeText(sanitizeText(value || "", NOTE_MAX))
                      }
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          size="small"
                          label={form.purposeLabel}
                          placeholder={form.purposePlaceholder}
                          sx={formFieldSx}
                          InputProps={{
                            ...params.InputProps,
                            startAdornment: (
                              <>
                                <InputAdornment position="start">
                                  <FavoriteBorderIcon sx={formIconSx} />
                                </InputAdornment>
                                {params.InputProps.startAdornment}
                              </>
                            ),
                          }}
                        />
                      )}
                    />
                  </Box>
                </Box>

                {/* Domestic donations notice — full width of form column */}
                <Box
                  sx={{
                    width: "100%",
                    boxSizing: "border-box",
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 1.25,
                    p: { xs: 1.5, sm: 1.75 },
                    borderRadius: "12px",
                    backgroundColor: "#FFF8F0",
                    border: "1px solid #FBE7D1",
                  }}
                >
                  <InfoOutlinedIcon
                    sx={{ fontSize: 22, color: "#1976d2", flexShrink: 0, mt: 0.15 }}
                    aria-hidden
                  />
                  <Box sx={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                    <Typography
                      sx={{
                        fontWeight: 700,
                        color: "#1f2a44",
                        fontSize: "0.875rem",
                        lineHeight: 1.4,
                        mb: 0.35,
                      }}
                    >
                      {form.domesticDonationsOnlyTitle || "Domestic donations only."}
                    </Typography>
                    <Typography
                      sx={{
                        color: "#5a6b82",
                        fontSize: "0.8rem",
                        fontWeight: 500,
                        lineHeight: 1.55,
                      }}
                    >
                      {form.domesticDonationsOnlyBody}
                    </Typography>
                  </Box>
                </Box>

                {/* Consent + pay */}
                <Box
                  sx={{
                    position: { xs: "sticky", md: "static" },
                    bottom: 0,
                    zIndex: 2,
                    width: "100%",
                    mx: { xs: -0.5, sm: 0 },
                    px: { xs: 0.5, sm: 0 },
                    pt: { xs: 1, md: 0 },
                    pb: { xs: 0.5, md: 0 },
                    background: {
                      xs: "linear-gradient(180deg, rgba(255,255,255,0) 0%, #fff 18%)",
                      md: "transparent",
                    },
                  }}
                >
                  <FormStepTitle step={isMembershipMode ? 4 : 5} sx={{ mb: 1.25 }}>
                    {form.sectionConsent || "Confirm & Proceed"}
                  </FormStepTitle>
                  <Box sx={{ width: "100%" }}>
                    <ExpandableTermsCheckbox
                      checked={privacyAccepted}
                      onChange={(e) => setPrivacyAccepted(e.target.checked)}
                      summary={form.privacyConsentSummary}
                      details={
                        <Trans
                          i18nKey="donationForm.privacyConsentDetails"
                          components={policyLinkComponents}
                        />
                      }
                    />
                  </Box>

                  {apiSetupWarning && (
                    <Alert severity="warning" sx={{ mt: 2, borderRadius: "12px", width: "100%" }}>
                      {apiSetupWarning}
                    </Alert>
                  )}

                  {error && (
                    <Alert severity="error" sx={{ mt: 2, borderRadius: "12px", width: "100%" }}>
                      {error}
                    </Alert>
                  )}

                  <MKButton
                    fullWidth
                    variant="contained"
                    onClick={startPayment}
                    disabled={paymentBusy || !keyId || !formValid}
                    sx={{
                      mt: 2.5,
                      py: 1.8,
                      borderRadius: "14px",
                      fontWeight: 800,
                      fontSize: { xs: "0.98rem", sm: "1.05rem" },
                      letterSpacing: "0.02em",
                      textTransform: "none",
                      background: `linear-gradient(90deg, ${payOrange} 0%, #d35400 100%)`,
                      boxShadow: "0 12px 30px rgba(230, 126, 34, 0.32)",
                      color: "#fff !important",
                      "&:hover": {
                        background: `linear-gradient(90deg, #f39c12 0%, ${payOrange} 100%)`,
                        boxShadow: "0 14px 34px rgba(230, 126, 34, 0.4)",
                      },
                      "&.Mui-disabled": { color: "rgba(255,255,255,0.7) !important" },
                    }}
                    startIcon={
                      paymentBusy ? (
                        <CircularProgress size={20} color="inherit" />
                      ) : (
                        <LockOutlinedIcon />
                      )
                    }
                  >
                    {paymentButtonLabel}
                  </MKButton>

                  <Box
                    component="footer"
                    aria-label="Secure payments powered by Razorpay"
                    sx={{
                      mt: 1.75,
                      pt: 0.25,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      width: "100%",
                    }}
                  >
                    <Stack
                      direction="row"
                      alignItems="center"
                      justifyContent="center"
                      flexWrap="wrap"
                      useFlexGap
                      sx={{ gap: 0.75, rowGap: 0.5 }}
                    >
                      <Typography
                        variant="body2"
                        component="span"
                        sx={{ color: formTextMuted, fontWeight: 500, fontSize: "0.8rem" }}
                      >
                        {form.securePaymentsPoweredBy}
                      </Typography>
                      <Box
                        component={RazorpayLogoLight}
                        aria-label="Razorpay"
                        sx={{
                          height: { xs: 20, sm: 22 },
                          width: "auto",
                          display: "block",
                          flexShrink: 0,
                          bgcolor: "transparent",
                          "& svg": {
                            display: "block",
                            height: "100%",
                            width: "auto",
                          },
                        }}
                      />
                    </Stack>
                  </Box>

                  <Box
                    sx={{
                      mt: 2.25,
                      pt: 1.75,
                      borderTop: "1px solid rgba(31, 42, 68, 0.06)",
                      textAlign: "center",
                    }}
                  >
                    <Button
                      type="button"
                      onClick={requestLeaveCheckout}
                      disabled={paymentBusy}
                      variant="text"
                      size="small"
                      startIcon={<ChevronLeftIcon sx={{ fontSize: 17, opacity: 0.7 }} />}
                      sx={{
                        textTransform: "none",
                        fontSize: "0.78rem",
                        fontWeight: 600,
                        color: "rgba(31, 42, 68, 0.5)",
                        px: 1,
                        py: 0.5,
                        borderRadius: "8px",
                        "&:hover": {
                          backgroundColor: "rgba(31, 42, 68, 0.04)",
                          color: "rgba(31, 42, 68, 0.72)",
                        },
                        "&.Mui-disabled": { color: "rgba(31, 42, 68, 0.28)" },
                      }}
                    >
                      {form.backToDonatePageLink}
                    </Button>
                  </Box>
                </Box>
              </Stack>
            </MKBox>
          </Grid>
        </Grid>
      </Card>

      {paymentBusy && busyPhase === "awaitingPayment" ? (
        <Box
          aria-hidden
          sx={{
            position: "fixed",
            inset: 0,
            zIndex: 1200,
            backgroundColor: "rgba(15, 23, 42, 0.12)",
            pointerEvents: "none",
          }}
        />
      ) : null}

      {showPaymentOverlay ? (
        <Box
          role="status"
          aria-live="polite"
          aria-busy="true"
          sx={{
            position: "fixed",
            inset: 0,
            zIndex: 1400,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            px: 2,
            py: 3,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            backdropFilter: "blur(6px)",
          }}
        >
          <Box
            sx={{
              width: "100%",
              maxWidth: 320,
              borderRadius: "14px",
              px: 3,
              py: 3,
              textAlign: "center",
              backgroundColor: "#fff",
              boxShadow: "0 18px 48px rgba(15, 23, 42, 0.22)",
            }}
          >
            <Stack spacing={2} alignItems="center">
              <CircularProgress size={44} thickness={4} sx={{ color: "#2e7d32" }} />
              <Typography
                variant="h6"
                component="p"
                sx={{
                  fontWeight: 600,
                  color: "#1f2a44",
                  fontSize: "1.1rem",
                  lineHeight: 1.4,
                }}
              >
                {paymentProgressMessage}
              </Typography>
              {busyPhase === "processing" || busyPhase === "creatingReceipt" ? (
                <Typography variant="body2" sx={{ color: "rgba(31, 42, 68, 0.55)" }}>
                  {form.pleaseWait || "Please wait"}
                </Typography>
              ) : null}
            </Stack>
          </Box>
        </Box>
      ) : null}

      <Dialog open={leaveDialogOpen} onClose={stayOnCheckout} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>{form.cancelDonationTitle}</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ color: "rgba(31,42,68,0.78)" }}>
            {paymentBusy ? form.cancelDonationBusyBody : form.cancelDonationBody}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={stayOnCheckout} sx={{ textTransform: "none", fontWeight: 700 }}>
            {form.cancelDonationStay}
          </Button>
          <Button
            onClick={confirmLeaveCheckout}
            variant="contained"
            color="warning"
            disabled={paymentBusy}
            sx={{ textTransform: "none", fontWeight: 800 }}
          >
            {form.cancelDonationConfirm}
          </Button>
        </DialogActions>
      </Dialog>
    </MKBox>
  );
}
