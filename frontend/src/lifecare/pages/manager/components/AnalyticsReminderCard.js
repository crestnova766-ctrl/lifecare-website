import React from "react";
import Paper from "@mui/material/Paper";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import { CHART, fmtNumber, fmtRate, isNum, toPercent } from "./AnalyticsHelpers";

function pick(split, ...keys) {
  const k = keys.find((x) => split && split[x] != null);
  return k ? split[k] : null;
}

function rateObj(x) {
  if (!x || typeof x !== "object") return x;
  // Some shapes carry the rate as noShowRate next to the counts.
  if (x.value == null && x.noShowRate != null) return { ...x, value: x.noShowRate };
  return x;
}

function Side({ title, data, color }) {
  const r = rateObj(data);
  const n = r && typeof r === "object" ? r.numerator : null;
  const d = r && typeof r === "object" ? r.denominator ?? r.n : null;
  return (
    <Box sx={{ flex: 1, minWidth: 140 }}>
      <Typography variant="body2" color="text.secondary">
        {title}
      </Typography>
      <Typography variant="h5" component="p" sx={{ fontWeight: 700, color }}>
        {fmtRate(r)}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {isNum(n) && isNum(d) ? `${fmtNumber(n)} missed out of ${fmtNumber(d)}` : "No appointments to compare"}
      </Typography>
    </Box>
  );
}

/** No-show rate with vs without a (simulated) reminder sent. Hidden when the API omits reminderSplit. */
export default function AnalyticsReminderCard({ split }) {
  if (!split) return null;
  const withR = pick(split, "withReminder", "with", "reminded");
  const withoutR = pick(split, "withoutReminder", "without", "notReminded");
  if (!withR && !withoutR) return null;
  const a = toPercent(rateObj(withR));
  const b = toPercent(rateObj(withoutR));
  const diff = a != null && b != null ? a - b : null;
  return (
    <Paper elevation={1} sx={{ p: { xs: 2, sm: 2.75 }, height: "100%", borderRadius: "22px" }} component="section" aria-labelledby="reminder-effect-title">
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
        <NotificationsActiveOutlinedIcon color="primary" fontSize="small" />
        <Typography id="reminder-effect-title" variant="h6" component="h2" sx={{ fontWeight: 500, fontSize: "1.2rem" }}>
          Reminder effect
        </Typography>
      </Box>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
        <Side title="No-show rate with reminder" data={withR} color={CHART.green} />
        <Side title="No-show rate without reminder" data={withoutR} color={CHART.red} />
      </Box>
      {diff != null && (
        <Typography variant="body2" sx={{ mt: 1.5 }}>
          Difference: <strong>{`${diff > 0 ? "+" : ""}${diff.toFixed(1)} percentage points`}</strong> for appointments with a reminder.
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
        This shows what happened in the chosen period. It does not prove that reminders caused the difference (and in this demo reminders are not really sent).
      </Typography>
    </Paper>
  );
}
