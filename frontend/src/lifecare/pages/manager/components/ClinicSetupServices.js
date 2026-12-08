// Services offered by the clinic (checkbox list -> PATCH /clinics/:id serviceIds), inline duration edits
// (PATCH /services/:id) and "add service" (POST /services).
import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import AddIcon from "@mui/icons-material/Add";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import api from "../../../api/client";
import { EmptyState, ErrorAlert } from "../../../components";
import { fieldErr, idOf, showTopError } from "./OpsShared";

function durationProblem(v) {
  const n = Number(v);
  if (v === "" || !Number.isInteger(n)) return "Whole minutes";
  if (n < 5 || n > 240) return "5-240 min";
  if (n % 5) return "Multiple of 5";
  return "";
}

function AddServiceDialog({ open, onClose, onCreated }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const [form, setForm] = useState({ code: "", name: "", durationMin: "20", color: "#2E7D32" });
  const [local, setLocal] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ code: "", name: "", durationMin: "20", color: "#2E7D32" });
      setLocal({});
      setError(null);
    }
  }, [open]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const err = (k) => local[k] || fieldErr(error, k);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.code.trim()) errs.code = "Required";
    else if (!/^[A-Za-z0-9_-]{2,20}$/.test(form.code.trim())) errs.code = "2-20 letters, digits, - or _";
    if (!form.name.trim()) errs.name = "Required";
    const dp = durationProblem(form.durationMin);
    if (dp) errs.durationMin = dp;
    if (!/^#[0-9A-Fa-f]{6}$/.test(form.color)) errs.color = "Use #RRGGBB";
    setLocal(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.post("/services", {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        durationMin: Number(form.durationMin),
        color: form.color,
      });
      onCreated(res?.data);
    } catch (ex) {
      setError(ex);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="xs" fullScreen={fullScreen}>
      <form onSubmit={submit} noValidate>
        <DialogTitle>Add a service</DialogTitle>
        <DialogContent dividers>
          <Stack gap={2}>
            {showTopError(error, ["code", "name", "durationMin", "color"]) ? <ErrorAlert error={error} /> : null}
            <TextField
              label="Code"
              value={form.code}
              onChange={(e) => set("code", e.target.value)}
              error={!!err("code")}
              helperText={err("code") || "Short unique code, e.g. FOLLOWUP"}
              required
              fullWidth
            />
            <TextField
              label="Name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              error={!!err("name")}
              helperText={err("name") || "Appointment type shown to staff (no clinical detail)"}
              required
              fullWidth
            />
            <TextField
              type="number"
              label="Duration"
              value={form.durationMin}
              onChange={(e) => set("durationMin", e.target.value)}
              error={!!err("durationMin")}
              helperText={err("durationMin") || "Slot length in minutes (5-240, multiple of 5)"}
              slotProps={{
                htmlInput: { min: 5, max: 240, step: 5 },
                input: { endAdornment: <InputAdornment position="end">min</InputAdornment> },
              }}
              required
              fullWidth
            />
            <TextField
              type="color"
              label="Calendar colour"
              value={form.color}
              onChange={(e) => set("color", e.target.value.toUpperCase())}
              error={!!err("color")}
              helperText={err("color") || "Used to colour appointments in the schedule"}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? "Adding..." : "Add service"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export default function ClinicSetupServices({ clinic, services, onClinicSaved, onServicesChanged }) {
  // Keyed on content so saving opening hours (which replaces the clinic object) keeps unsaved ticks here.
  const offeredKey = (clinic?.serviceIds || []).map(idOf).join(",");
  const offeredInitial = useMemo(() => (offeredKey ? offeredKey.split(",") : []), [offeredKey]);
  const [offered, setOffered] = useState(offeredInitial);
  const [durations, setDurations] = useState({});
  const [rowBusy, setRowBusy] = useState("");
  const [rowErr, setRowErr] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    setOffered(offeredInitial);
  }, [offeredInitial]);

  useEffect(() => {
    const map = {};
    (services || []).forEach((s) => {
      map[idOf(s)] = String(s.durationMin ?? "");
    });
    setDurations(map);
    setRowErr({});
  }, [services]);

  const list = useMemo(
    () =>
      [...(services || [])]
        .filter((s) => s.isActive !== false || offered.includes(idOf(s)))
        .sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [services, offered]
  );

  const dirty =
    offered.length !== offeredInitial.length || offered.some((id) => !offeredInitial.includes(id));

  const toggle = (id) => {
    setMessage("");
    setOffered((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  };

  const saveOffered = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.patch(`/clinics/${clinic._id}`, { serviceIds: offered });
      setMessage("Services offered saved.");
      onClinicSaved && onClinicSaved(res?.data);
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  };

  const saveDuration = async (s) => {
    const id = idOf(s);
    const v = durations[id];
    const p = durationProblem(v);
    if (p) {
      setRowErr((r) => ({ ...r, [id]: p }));
      return;
    }
    setRowBusy(id);
    setRowErr((r) => ({ ...r, [id]: "" }));
    try {
      await api.patch(`/services/${id}`, { durationMin: Number(v) });
      setMessage(`${s.name}: duration set to ${Number(v)} min.`);
      onServicesChanged && onServicesChanged();
    } catch (e) {
      setRowErr((r) => ({ ...r, [id]: fieldErr(e, "durationMin") || e?.message || "Could not save" }));
    } finally {
      setRowBusy("");
    }
  };

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Only ticked services can be booked at this clinic. Duration is the slot length used for every booking of that
        service: a longer duration means fewer appointments per rostered hour. Durations are shared by all clinics and
        apply to new bookings; existing appointments keep their times.
      </Typography>
      {error ? (
        <Box sx={{ mb: 2 }}>
          <ErrorAlert error={error} />
        </Box>
      ) : null}
      {message ? (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setMessage("")}>
          {message}
        </Alert>
      ) : null}
      {!list.length ? (
        <EmptyState
          title="No services yet"
          message="Add the appointment types this clinic offers."
          action={
            <Button startIcon={<AddIcon />} onClick={() => setAddOpen(true)}>
              Add service
            </Button>
          }
        />
      ) : (
        <Stack gap={0.5}>
          {list.map((s) => {
            const id = idOf(s);
            const changed = String(s.durationMin ?? "") !== String(durations[id] ?? "");
            return (
              <Box
                key={id}
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "auto 1fr", sm: "auto 1fr 190px" },
                  gap: 1,
                  alignItems: "center",
                  py: 0.5,
                  borderBottom: "1px solid",
                  borderColor: "divider",
                }}
              >
                <Checkbox
                  checked={offered.includes(id)}
                  onChange={() => toggle(id)}
                  slotProps={{ input: { "aria-label": `Offer ${s.name} at this clinic` } }}
                />
                <Stack direction="row" gap={1} alignItems="center" sx={{ minWidth: 0 }}>
                  <Box
                    aria-hidden
                    sx={{ width: 12, height: 12, borderRadius: "50%", bgcolor: s.color || "primary.main", flexShrink: 0 }}
                  />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                      {s.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {s.code}
                      {s.isActive === false ? " · inactive" : ""}
                    </Typography>
                  </Box>
                </Stack>
                <Stack
                  direction="row"
                  gap={0.5}
                  alignItems="flex-start"
                  sx={{ gridColumn: { xs: "2 / -1", sm: "auto" } }}
                >
                  <TextField
                    size="small"
                    type="number"
                    label="Duration"
                    value={durations[id] ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      setDurations((d) => ({ ...d, [id]: v }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (changed) saveDuration(s);
                      }
                    }}
                    error={!!rowErr[id]}
                    helperText={rowErr[id] || " "}
                    slotProps={{
                      htmlInput: { min: 5, max: 240, step: 5, "aria-label": `${s.name} duration in minutes` },
                      input: { endAdornment: <InputAdornment position="end">min</InputAdornment> },
                    }}
                    sx={{ width: 130 }}
                  />
                  <Tooltip title={changed ? "Save duration" : "No change"}>
                    <span>
                      <IconButton
                        aria-label={`Save ${s.name} duration`}
                        onClick={() => saveDuration(s)}
                        disabled={!changed || rowBusy === id}
                        color="primary"
                      >
                        <SaveOutlinedIcon />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Stack>
              </Box>
            );
          })}
        </Stack>
      )}
      <Stack direction="row" gap={1} sx={{ mt: 2 }} flexWrap="wrap" alignItems="center">
        <Button variant="contained" onClick={saveOffered} disabled={!dirty || saving}>
          {saving ? "Saving..." : "Save services offered"}
        </Button>
        <Button onClick={() => setOffered(offeredInitial)} disabled={!dirty || saving}>
          Reset
        </Button>
        <Button startIcon={<AddIcon />} onClick={() => setAddOpen(true)} sx={{ ml: { sm: "auto" } }}>
          Add service
        </Button>
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
        {offered.length} of {list.length} services offered.
        {dirty ? " Unsaved changes." : ""}
      </Typography>
      <AddServiceDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={(svc) => {
          setAddOpen(false);
          if (svc && idOf(svc)) setOffered((o) => (o.includes(idOf(svc)) ? o : [...o, idOf(svc)]));
          setMessage(
            `${svc?.name || "Service"} added and ticked. Click "Save services offered" to offer it at this clinic.`
          );
          onServicesChanged && onServicesChanged();
        }}
      />
    </Box>
  );
}
