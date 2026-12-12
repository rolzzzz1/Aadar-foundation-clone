import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useTranslation } from "react-i18next";

import Box from "@mui/material/Box";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import MKButton from "components/MKButton";
import { rangeForPreset } from "utils/adminDateRange";

const OPTIONS = [
  { id: "1m", label: "adminPortal.last1Month" },
  { id: "3m", label: "adminPortal.last3Months" },
  { id: "6m", label: "adminPortal.last6Months" },
  { id: "1y", label: "adminPortal.last1Year" },
  { id: "custom", label: "adminPortal.chooseDate" },
];

const fieldSx = {
  "& .MuiInputBase-input": { fontSize: "0.9375rem" },
  "& .MuiInputLabel-root": { fontWeight: 600 },
  "& .MuiOutlinedInput-root": { borderRadius: "12px", backgroundColor: "#f8fafc" },
};

const radioSx = {
  color: "#94a3b8",
  "&.Mui-checked": { color: "#2e7d32" },
};

export default function AdminReceiptDateFilter({ appliedRange, disabled, onChange, resetSignal }) {
  const { t } = useTranslation();
  const [preset, setPreset] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [draftError, setDraftError] = useState("");

  useEffect(() => {
    if (appliedRange) return;
    setPreset("");
    setFrom("");
    setTo("");
    setDraftError("");
  }, [appliedRange]);

  useEffect(() => {
    if (!resetSignal) return;
    setPreset("");
    setFrom("");
    setTo("");
    setDraftError("");
  }, [resetSignal]);

  const selectPreset = (nextPreset) => {
    setPreset(nextPreset);
    setDraftError("");
    if (nextPreset === "custom") return;
    const range = rangeForPreset(nextPreset);
    if (range) onChange(range);
  };

  const applyCustom = () => {
    if (!from || !to) {
      setDraftError(t("adminPortal.chooseBothDates"));
      return;
    }
    if (from > to) {
      setDraftError(t("adminPortal.dateRangeInvalid"));
      return;
    }
    setDraftError("");
    onChange({ from, to });
  };

  return (
    <Box>
      <Typography
        id="admin-date-filter-title"
        sx={{ fontWeight: 800, color: "#174f28", fontSize: "1.05rem", mb: 0.5 }}
      >
        {t("adminPortal.dateRange")}
      </Typography>

      <RadioGroup
        row
        value={preset}
        onChange={(event) => selectPreset(event.target.value)}
        sx={{
          alignItems: "center",
          flexWrap: "nowrap",
          columnGap: { xs: 1, sm: 2 },
          overflowX: "auto",
        }}
      >
        {OPTIONS.map((option) => (
          <FormControlLabel
            key={option.id}
            value={option.id}
            disabled={disabled}
            control={<Radio size="small" sx={radioSx} />}
            label={t(option.label)}
            sx={{
              mx: 0,
              flexShrink: 0,
              "& .MuiFormControlLabel-label": {
                fontWeight: 600,
                color: "#1f2a44",
                fontSize: { xs: "0.875rem", sm: "0.95rem" },
                whiteSpace: "nowrap",
              },
            }}
          />
        ))}
      </RadioGroup>

      {preset === "custom" ? (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 1, pl: { sm: 4 } }}>
          <TextField
            label={t("adminPortal.fromDate")}
            type="date"
            value={from}
            disabled={disabled}
            onChange={(event) => {
              setFrom(event.target.value);
              setDraftError("");
            }}
            InputLabelProps={{ shrink: true }}
            fullWidth
            sx={fieldSx}
          />
          <TextField
            label={t("adminPortal.toDate")}
            type="date"
            value={to}
            disabled={disabled}
            onChange={(event) => {
              setTo(event.target.value);
              setDraftError("");
            }}
            InputLabelProps={{ shrink: true }}
            fullWidth
            sx={fieldSx}
          />
        </Stack>
      ) : null}

      {draftError ? (
        <Typography sx={{ mt: 1.25, color: "#b91c1c", fontSize: "0.84rem", fontWeight: 600 }}>
          {draftError}
        </Typography>
      ) : null}

      {preset === "custom" ? (
        <Stack direction="row" justifyContent="flex-end" sx={{ mt: 1.5 }}>
          <MKButton
            type="button"
            variant="contained"
            color="success"
            disabled={disabled}
            onClick={applyCustom}
            sx={{ textTransform: "none", fontWeight: 800, borderRadius: "10px", px: 3 }}
          >
            {t("adminPortal.applyFilter")}
          </MKButton>
        </Stack>
      ) : null}
    </Box>
  );
}

AdminReceiptDateFilter.propTypes = {
  appliedRange: PropTypes.shape({
    from: PropTypes.string,
    to: PropTypes.string,
  }),
  disabled: PropTypes.bool,
  onChange: PropTypes.func.isRequired,
  resetSignal: PropTypes.number,
};

AdminReceiptDateFilter.defaultProps = {
  appliedRange: null,
  disabled: false,
  resetSignal: 0,
};
