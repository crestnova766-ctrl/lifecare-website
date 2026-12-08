// Add / edit one weekly roster template (weekday, hours, breaks, effective dates, services subset).
import { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormGroup from "@mui/material/FormGroup";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { ErrorAlert } from "../../../components";
import { WEEKDAYS, validateRosterForm } from "./RosterUtils";
import { fieldErr, fieldErrPrefix, idOf, showTopError, ymdLocal } from "./OpsShared";

const shrink = { inputLabel: { shrink: true } };

function initialForm(initial) {
  if (initial) {
    return {
      weekday: Number(initial.weekday),
      start: initial.start || "09:00",
      end: initial.end || "17:00",
      breaks: (initial.breaks || []).map((b) => ({ start: b.start, end: b.end, label: b.label || "Break" })),
      serviceIds: (initial.serviceIds || []).map(idOf),
      effectiveFrom: ymdLocal(initial.effectiveFrom) || ymdLocal(new Date()),
      effectiveTo: initial.effectiveTo ? ymdLocal(initial.effectiveTo) : "",
    };
  }
  return {
    weekday: 1,
    start: "09:00",
    end: "17:00",
    breaks: [{ start: "12:30", end: "13:00", label: "Lunch" }],
    serviceIds: [],
    effectiveFrom: ymdLocal(new Date()),
    effectiveTo: "",
  };
}

export default function RosterTemplateDialog({ open, initial, services, saving, error, onClose, onSubmit }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const [form, setForm] = useState(() => initialForm(initial));
  const [local, setLocal] = useState({});

  useEffect(() => {
    if (open) {
      setForm(initialForm(initial));
      setLocal({});
    }
  }, [open, initial]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setBreak = (i, k, v) =>
    setForm((f) => ({ ...f, breaks: f.breaks.map((b, j) => (j === i ? { ...b, [k]: v } : b)) }));
  const addBreak = () =>
    setForm((f) => ({ ...f, breaks: [...f.breaks, { start: "", end: "", label: "Break" }] }));
  const removeBreak = (i) => setForm((f) => ({ ...f, breaks: f.breaks.filter((_, j) => j !== i) }));
  const toggleService = (id) =>
    setForm((f) => ({
      ...f,
      serviceIds: f.serviceIds.includes(id) ? f.serviceIds.filter((x) => x !== id) : [...f.serviceIds, id],
    }));

  const err = (name) => local[name] || fieldErr(error, name);

  const submit = (e) => {
    e.preventDefault();
    const errs = validateRosterForm(form);
    setLocal(errs);
    if (Object.keys(errs).length) return;
    onSubmit({
      weekday: Number(form.weekday),
      start: form.start,
      end: form.end,
      breaks: form.breaks.map((b) => ({ start: b.start, end: b.end, label: (b.label || "Break").trim() || "Break" })),
      serviceIds: form.serviceIds,
      effectiveFrom: form.effectiveFrom,
      effectiveTo: form.effectiveTo || null,
    });
  };

  const svcList = Array.isArray(services) ? services : [];
  const breaksServerErr = fieldErrPrefix(error, "breaks");

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={fullScreen}>
      <form onSubmit={submit} noValidate>
        <DialogTitle>{initial ? "Edit working hours" : "Add working hours"}</DialogTitle>
        <DialogContent dividers>
          <Stack gap={2}>
            {showTopError(error, ["weekday", "start", "end", "breaks", "effectiveFrom", "effectiveTo", "serviceIds"]) ? (
              <ErrorAlert error={error} />
            ) : null}
            <TextField
              select
              label="Weekday"
              value={form.weekday}
              onChange={(e) => set("weekday", Number(e.target.value))}
              error={!!err("weekday")}
              helperText={err("weekday") || " "}
              fullWidth
            >
              {WEEKDAYS.map((w) => (
                <MenuItem key={w.value} value={w.value}>
                  {w.label}
                </MenuItem>
              ))}
            </TextField>
            <Stack direction={{ xs: "column", sm: "row" }} gap={2}>
              <TextField
                type="time"
                label="Start"
                value={form.start}
                onChange={(e) => set("start", e.target.value)}
                slotProps={{ ...shrink, htmlInput: { step: 300 } }}
                error={!!err("start")}
                helperText={err("start") || "5-minute steps"}
                fullWidth
                required
              />
              <TextField
                type="time"
                label="End"
                value={form.end}
                onChange={(e) => set("end", e.target.value)}
                slotProps={{ ...shrink, htmlInput: { step: 300 } }}
                error={!!err("end")}
                helperText={err("end") || " "}
                fullWidth
                required
              />
            </Stack>

            <Box>
              <Stack direction="row" alignItems="center" justifyContent="space-between">
                <Typography variant="subtitle2">Breaks</Typography>
                <Button size="small" startIcon={<AddIcon />} onClick={addBreak}>
                  Add break
                </Button>
              </Stack>
              {!form.breaks.length ? (
                <Typography variant="body2" color="text.secondary">
                  No breaks. Every minute of the block is bookable.
                </Typography>
              ) : null}
              <Stack gap={1.5} sx={{ mt: 1 }}>
                {form.breaks.map((b, i) => {
                  const be = local[`breaks.${i}`] || fieldErrPrefix(error, `breaks.${i}`);
                  return (
                    <Box key={i}>
                      <Stack direction={{ xs: "column", sm: "row" }} gap={1} alignItems={{ sm: "center" }}>
                        <TextField
                          size="small"
                          type="time"
                          label={`Break ${i + 1} start`}
                          value={b.start}
                          onChange={(e) => setBreak(i, "start", e.target.value)}
                          slotProps={{ ...shrink, htmlInput: { step: 300 } }}
                          error={!!be}
                          sx={{ flex: 1 }}
                        />
                        <TextField
                          size="small"
                          type="time"
                          label={`Break ${i + 1} end`}
                          value={b.end}
                          onChange={(e) => setBreak(i, "end", e.target.value)}
                          slotProps={{ ...shrink, htmlInput: { step: 300 } }}
                          error={!!be}
                          sx={{ flex: 1 }}
                        />
                        <TextField
                          size="small"
                          label="Label"
                          value={b.label}
                          onChange={(e) => setBreak(i, "label", e.target.value)}
                          sx={{ flex: 1 }}
                        />
                        <IconButton aria-label={`Remove break ${i + 1}`} onClick={() => removeBreak(i)}>
                          <DeleteOutlineIcon />
                        </IconButton>
                      </Stack>
                      {be ? <FormHelperText error>{be}</FormHelperText> : null}
                    </Box>
                  );
                })}
              </Stack>
              {breaksServerErr && !form.breaks.some((_, i) => fieldErrPrefix(error, `breaks.${i}`)) ? (
                <FormHelperText error>{breaksServerErr}</FormHelperText>
              ) : null}
            </Box>

            <Stack direction={{ xs: "column", sm: "row" }} gap={2}>
              <TextField
                type="date"
                label="Starts on"
                value={form.effectiveFrom}
                onChange={(e) => set("effectiveFrom", e.target.value)}
                slotProps={shrink}
                error={!!err("effectiveFrom")}
                helperText={err("effectiveFrom") || "First day these hours apply"}
                fullWidth
                required
              />
              <TextField
                type="date"
                label="Ends on (optional)"
                value={form.effectiveTo}
                onChange={(e) => set("effectiveTo", e.target.value)}
                slotProps={shrink}
                error={!!err("effectiveTo")}
                helperText={err("effectiveTo") || "Leave empty if there is no end date"}
                fullWidth
              />
            </Stack>

            <Box>
              <Typography variant="subtitle2">Services offered in these hours</Typography>
              <Typography variant="body2" color="text.secondary">
                Leave all unticked to allow every service the provider offers.
              </Typography>
              {svcList.length ? (
                <FormGroup sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
                  {svcList.map((s) => {
                    const id = idOf(s);
                    return (
                      <FormControlLabel
                        key={id}
                        control={<Checkbox checked={form.serviceIds.includes(id)} onChange={() => toggleService(id)} />}
                        label={`${s.name}${s.durationMin ? ` (${s.durationMin} min)` : ""}`}
                      />
                    );
                  })}
                </FormGroup>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  No services loaded.
                </Typography>
              )}
              {err("serviceIds") ? <FormHelperText error>{err("serviceIds")}</FormHelperText> : null}
            </Box>

            <Alert severity="info" variant="outlined">
              Saving re-checks future bookings for this provider. Appointments that no longer fit are flagged for
              reassignment, never deleted.
            </Alert>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
