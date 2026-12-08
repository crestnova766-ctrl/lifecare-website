// Opening hours editor: 7 weekday rows (Mon..Sun), open toggle + open/close times -> PATCH /clinics/:id.
import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import api from "../../../api/client";
import { ErrorAlert } from "../../../components";
import { WEEKDAYS, toMin } from "./RosterUtils";
import { fieldErrPrefix, showTopError } from "./OpsShared";

const shrink = { inputLabel: { shrink: true } };

function rowsFromClinic(clinic) {
  const hours = clinic?.openingHours || [];
  return WEEKDAYS.map((w) => {
    const h = hours.find((x) => Number(x.weekday) === w.value);
    return { weekday: w.value, label: w.label, isOpen: !!h, open: h?.open || "08:00", close: h?.close || "17:00" };
  });
}

export default function ClinicSetupOpeningHours({ clinic, onSaved }) {
  // Keyed on content so saving another section (which replaces the clinic object) keeps unsaved edits here.
  const hoursKey = JSON.stringify(clinic?.openingHours || []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const initial = useMemo(() => rowsFromClinic(clinic), [hoursKey]);
  const [rows, setRows] = useState(initial);
  const [local, setLocal] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setRows(initial);
    setLocal({});
    setError(null);
  }, [initial]);

  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);
  const setRow = (i, k, v) => {
    setSaved(false);
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  };

  const save = async () => {
    const errs = {};
    rows.forEach((r) => {
      if (!r.isOpen) return;
      const o = toMin(r.open);
      const c = toMin(r.close);
      if (Number.isNaN(o) || Number.isNaN(c)) errs[r.weekday] = "Enter both times (HH:MM)";
      else if (c <= o) errs[r.weekday] = "Closing time must be after opening time";
    });
    setLocal(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError(null);
    try {
      const openingHours = rows
        .filter((r) => r.isOpen)
        .map((r) => ({ weekday: r.weekday, open: r.open, close: r.close }));
      const res = await api.patch(`/clinics/${clinic._id}`, { openingHours });
      setSaved(true);
      onSaved && onSaved(res?.data);
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  };

  const serverRowErr = fieldErrPrefix(error, "openingHours");
  const openDays = rows.filter((r) => r.isOpen).length;

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Patients can only book when the clinic is open and a clinician is working. Closing a day or shortening hours means
        fewer free slots for new bookings; existing appointments stay as they are.
      </Typography>
      {showTopError(error, ["openingHours"]) ? (
        <Box sx={{ mb: 2 }}>
          <ErrorAlert error={error} />
        </Box>
      ) : null}
      {serverRowErr ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {serverRowErr}
        </Alert>
      ) : null}
      {saved && !dirty ? (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSaved(false)}>
          Opening hours saved.
        </Alert>
      ) : null}
      <Stack gap={1}>
        {rows.map((r, i) => (
          <Box
            key={r.weekday}
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr 1fr", sm: "170px 150px 150px" },
              gap: 1.5,
              alignItems: "center",
              py: 0.5,
              borderBottom: "1px solid",
              borderColor: "divider",
            }}
          >
            <FormControlLabel
              sx={{ gridColumn: { xs: "1 / -1", sm: "auto" }, m: 0 }}
              control={
                <Switch
                  checked={r.isOpen}
                  onChange={(e) => setRow(i, "isOpen", e.target.checked)}
                  slotProps={{ input: { "aria-label": `${r.label} open` } }}
                />
              }
              label={
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {r.label}
                  {!r.isOpen ? (
                    <Typography component="span" variant="body2" color="text.secondary">
                      {" "}
                      (closed)
                    </Typography>
                  ) : null}
                </Typography>
              }
            />
            <TextField
              size="small"
              type="time"
              label={`${r.label} opens`}
              value={r.open}
              disabled={!r.isOpen}
              onChange={(e) => setRow(i, "open", e.target.value)}
              slotProps={{ ...shrink, htmlInput: { step: 300 } }}
              error={!!local[r.weekday]}
            />
            <TextField
              size="small"
              type="time"
              label={`${r.label} closes`}
              value={r.close}
              disabled={!r.isOpen}
              onChange={(e) => setRow(i, "close", e.target.value)}
              slotProps={{ ...shrink, htmlInput: { step: 300 } }}
              error={!!local[r.weekday]}
            />
            {local[r.weekday] ? (
              <Typography variant="caption" color="error" sx={{ gridColumn: "1 / -1" }}>
                {local[r.weekday]}
              </Typography>
            ) : null}
          </Box>
        ))}
      </Stack>
      <Stack direction="row" gap={1} alignItems="center" sx={{ mt: 2 }} flexWrap="wrap">
        <Button variant="contained" onClick={save} disabled={!dirty || saving}>
          {saving ? "Saving..." : "Save opening hours"}
        </Button>
        <Button onClick={() => setRows(initial)} disabled={!dirty || saving}>
          Reset
        </Button>
        <Typography variant="caption" color="text.secondary">
          Open {openDays} day{openDays === 1 ? "" : "s"} a week.
        </Typography>
      </Stack>
    </Box>
  );
}
