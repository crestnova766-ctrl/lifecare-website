import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";

// Same rules as the API: at least 8 characters, one letter and one number.
export const PASSWORD_RULES = [
  { key: "length", label: "At least 8 characters", test: (p) => p.length >= 8 },
  { key: "letter", label: "At least one letter", test: (p) => /[A-Za-z]/.test(p) },
  { key: "number", label: "At least one number", test: (p) => /\d/.test(p) },
];

export const passwordMeetsRules = (p) => PASSWORD_RULES.every((r) => r.test(p || ""));

// Live checklist shown under a new-password field. Pass `confirm` to also show the match rule.
export default function PasswordRules({ password = "", confirm }) {
  const rules = PASSWORD_RULES.map((r) => ({ key: r.key, label: r.label, ok: r.test(password) }));
  if (confirm !== undefined) {
    rules.push({ key: "match", label: "Both passwords match", ok: password.length > 0 && password === confirm });
  }
  return (
    <Box component="ul" aria-label="Password requirements" sx={{ listStyle: "none", p: 0, m: 0, display: "grid", gap: 0.5 }}>
      {rules.map((r) => (
        <Box component="li" key={r.key} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          {r.ok
            ? <CheckCircleIcon fontSize="small" color="success" aria-hidden="true" />
            : <RadioButtonUncheckedIcon fontSize="small" color="disabled" aria-hidden="true" />}
          <Typography variant="body2" color={r.ok ? "success.main" : "text.secondary"}>
            {r.label}
            <Box component="span" sx={{ position: "absolute", left: -10000 }}>{r.ok ? " (met)" : " (not met)"}</Box>
          </Typography>
        </Box>
      ))}
    </Box>
  );
}
