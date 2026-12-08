// Add leave / blocked time for a provider (whole days or a time range on one day).
import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import { ErrorAlert } from "../../../components";
import { addDaysYmd, fieldErr, showTopError, ymdLocal } from "./OpsShared";
import { toMin } from "./RosterUtils";

const shrink = { inputLabel: { shrink: true } };

function blank() {
  const today = ymdLocal(new Date());
  return {
    type: "leave",
    allDay: true,
    fromDate: today,
    toDate: today,
    day: today,
    startTime: "09:00",
    endTime: "12:00",
    scope: "clinic",
    reason: "",
  };
}

function localIso(ymd, hhmm = "00:00") {
  const [y, m, d] = ymd.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, d, h, mi, 0, 0).toISOString();
}

export default function RosterExceptionDialog({ open, clinicName, saving, error, onClose, onSubmit }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const [form, setForm] = useState(blank);
  const [local, setLocal] = useState({});

  useEffect(() => {
    if (open) {
      setForm(blank());
      setLocal({});
    }
  }, [open]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const err = (name) => local[name] || fieldErr(error, name);

  const submit = (e) => {
    e.preventDefault();
    const errs = {};
    let startAt;
    let endAt;
    if (form.allDay) {
      if (!form.fromDate) errs.fromDate = "Required";
      if (!form.toDate) errs.toDate = "Required";
      if (form.fromDate && form.toDate && form.toDate < form.fromDate) errs.toDate = "Must be on or after the first day";
      if (!errs.fromDate && !errs.toDate) {
        startAt = localIso(form.fromDate);
        endAt = localIso(addDaysYmd(form.toDate, 1));
      }
    } else {
      if (!form.day) errs.day = "Required";
      const s = toMin(form.startTime);
      const en = toMin(form.endTime);
      if (Number.isNaN(s)) errs.startTime = "Use HH:MM";
      if (Number.isNaN(en)) errs.endTime = "Use HH:MM";
      if (!errs.startTime && !errs.endTime && en <= s) errs.endTime = "End must be after start";
      if (!Object.keys(errs).length) {
        startAt = localIso(form.day, form.startTime);
        endAt = localIso(form.day, form.endTime);
      }
    }
    if ((form.reason || "").length > 200) errs.reason = "Max 200 characters";
    setLocal(errs);
    if (Object.keys(errs).length) return;
    onSubmit({
      type: form.type,
      startAt,
      endAt,
      reason: form.reason.trim() || undefined,
      scope: form.scope,
    });
  };

  const rangeErr = fieldErr(error, "startAt") || fieldErr(error, "endAt");

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="xs" fullScreen={fullScreen}>
      <form onSubmit={submit} noValidate>
        <DialogTitle>Add leave or blocked time</DialogTitle>
        <DialogContent dividers>
          <Stack gap={2}>
            {showTopError(error, ["startAt", "endAt", "reason"]) ? <ErrorAlert error={error} /> : null}
            <TextField select label="Type" value={form.type} onChange={(e) => set("type", e.target.value)} fullWidth>
              <MenuItem value="leave">Leave (provider away)</MenuItem>
              <MenuItem value="blocked">Blocked time (e.g. meeting, training)</MenuItem>
            </TextField>
            <FormControlLabel
              control={<Switch checked={form.allDay} onChange={(e) => set("allDay", e.target.checked)} />}
              label="Whole days"
            />
            {form.allDay ? (
              <Stack direction={{ xs: "column", sm: "row" }} gap={2}>
                <TextField
                  type="date"
                  label="First day"
                  value={form.fromDate}
                  onChange={(e) => set("fromDate", e.target.value)}
                  slotProps={shrink}
                  error={!!err("fromDate")}
                  helperText={err("fromDate") || " "}
                  fullWidth
                />
                <TextField
                  type="date"
                  label="Last day"
                  value={form.toDate}
                  onChange={(e) => set("toDate", e.target.value)}
                  slotProps={shrink}
                  error={!!err("toDate")}
                  helperText={err("toDate") || " "}
                  fullWidth
                />
              </Stack>
            ) : (
              <>
                <TextField
                  type="date"
                  label="Day"
                  value={form.day}
                  onChange={(e) => set("day", e.target.value)}
                  slotProps={shrink}
                  error={!!err("day")}
                  helperText={err("day") || " "}
                  fullWidth
                />
                <Stack direction="row" gap={2}>
                  <TextField
                    type="time"
                    label="From"
                    value={form.startTime}
                    onChange={(e) => set("startTime", e.target.value)}
                    slotProps={{ ...shrink, htmlInput: { step: 300 } }}
                    error={!!err("startTime")}
                    helperText={err("startTime") || " "}
                    fullWidth
                  />
                  <TextField
                    type="time"
                    label="To"
                    value={form.endTime}
                    onChange={(e) => set("endTime", e.target.value)}
                    slotProps={{ ...shrink, htmlInput: { step: 300 } }}
                    error={!!err("endTime")}
                    helperText={err("endTime") || " "}
                    fullWidth
                  />
                </Stack>
              </>
            )}
            {rangeErr ? (
              <Typography variant="body2" color="error">
                {rangeErr}
              </Typography>
            ) : null}
            <TextField
              select
              label="Applies to"
              value={form.scope}
              onChange={(e) => set("scope", e.target.value)}
              fullWidth
              helperText="Leave usually applies to every clinic the provider works at."
            >
              <MenuItem value="clinic">{clinicName ? `${clinicName} only` : "This clinic only"}</MenuItem>
              <MenuItem value="all">All clinics</MenuItem>
            </TextField>
            <TextField
              label="Reason (optional, no medical details)"
              value={form.reason}
              onChange={(e) => set("reason", e.target.value)}
              error={!!err("reason")}
              helperText={err("reason") || `${form.reason.length}/200`}
              slotProps={{ htmlInput: { maxLength: 200 } }}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? "Saving..." : "Add"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
