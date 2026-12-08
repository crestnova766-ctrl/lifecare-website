import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Alert from "@mui/material/Alert";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import api from "../../api/client";
import SlotPicker from "./SlotPicker";
import PatientPicker from "./PatientPicker";
import {
  apptErrorMessage,
  fieldErrors,
  idOf,
  listOf,
  localHHMM,
  serviceIdsOfClinic,
  tomorrowLocalYMD,
} from "./apptUtils";

/**
 * Compact booking for a preselected clinic / provider / date / time (e.g. from the schedule grid).
 * Props: open, onClose(), onBooked(dto), clinicId (required), providerId?, date? (YYYY-MM-DD), time? (HH:MM),
 *        serviceId?, patient? (patient object)
 */
export default function BookingDialog({ open, onClose, onBooked, clinicId, providerId, date, time, serviceId: serviceIdProp, patient: patientProp }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const day = date || tomorrowLocalYMD();
  const [patient, setPatient] = useState(patientProp || null);
  const [services, setServices] = useState([]);
  const [serviceId, setServiceId] = useState(serviceIdProp || "");
  const [providerName, setProviderName] = useState("");
  const [slots, setSlots] = useState([]);
  const [slotMessage, setSlotMessage] = useState("");
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const slotReq = useRef(0); // ignore late responses from superseded slot queries

  useEffect(() => {
    if (!open) return;
    setPatient(patientProp || null);
    setServiceId(serviceIdProp || "");
    setSelected(null);
    setNotes("");
    setError(null);
  }, [open, patientProp, serviceIdProp]);

  // Services offered at the clinic (and by the provider when one is preselected).
  useEffect(() => {
    if (!open || !clinicId) return undefined;
    let alive = true;
    Promise.all([
      api.get("/services", { active: true }),
      api.get(`/clinics/${clinicId}`).catch(() => null),
      providerId ? api.get(`/providers/${providerId}`).catch(() => null) : Promise.resolve(null),
    ])
      .then(([svcBody, clinicBody, providerBody]) => {
        if (!alive) return;
        let list = listOf(svcBody).filter((s) => s.isActive !== false);
        const clinicServiceIds = serviceIdsOfClinic(clinicBody?.data);
        if (clinicServiceIds.length) list = list.filter((s) => clinicServiceIds.includes(s._id));
        const prov = providerBody?.data;
        const provServiceIds = (prov?.serviceIds || []).map(idOf);
        if (provServiceIds.length) list = list.filter((s) => provServiceIds.includes(s._id));
        setProviderName(prov?.displayName || "");
        setServices(list);
        setServiceId((cur) => cur || (list.length === 1 ? list[0]._id : ""));
      })
      .catch((e) => alive && setError(e));
    return () => {
      alive = false;
    };
  }, [open, clinicId, providerId]);

  const loadSlots = useCallback(async () => {
    if (!clinicId || !serviceId) {
      setSlots([]);
      return;
    }
    const reqId = ++slotReq.current;
    setSlotsLoading(true);
    setSlotMessage("");
    try {
      const body = await api.get("/availability/slots", {
        clinicId,
        serviceId,
        date: day,
        ...(providerId ? { providerId } : {}),
      });
      if (reqId !== slotReq.current) return;
      const list = listOf(body);
      setSlots(list);
      setSlotMessage(body?.meta?.message || "");
      if (time) {
        const match = list.find((s) => localHHMM(s.startAt) === time && (!providerId || idOf(s.providerId) === providerId));
        setSelected((cur) => cur || match || null);
      }
    } catch (e) {
      if (reqId !== slotReq.current) return;
      setSlots([]);
      setSlotMessage(apptErrorMessage(e, "Could not load free slots."));
    } finally {
      if (reqId === slotReq.current) setSlotsLoading(false);
    }
  }, [clinicId, serviceId, day, providerId, time]);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    loadSlots();
  }, [open, loadSlots]);

  const service = useMemo(() => services.find((s) => s._id === serviceId), [services, serviceId]);
  const errs = fieldErrors(error);
  const timeMissing = Boolean(time && serviceId && !slotsLoading && slots.length && !slots.some((s) => localHHMM(s.startAt) === time));

  const fullBookingHref = useMemo(() => {
    const p = new URLSearchParams();
    if (clinicId) p.set("clinicId", clinicId);
    if (providerId) p.set("providerId", providerId);
    p.set("date", day);
    if (time) p.set("time", time);
    if (patient?._id) p.set("patientId", patient._id);
    return `/reception/book?${p.toString()}`;
  }, [clinicId, providerId, day, time, patient]);

  const submit = async () => {
    if (!patient || !selected || !serviceId) return;
    setSubmitting(true);
    setError(null);
    try {
      const body = await api.post("/appointments", {
        clinicId,
        providerId: idOf(selected.providerId),
        serviceId,
        patientId: patient._id,
        startAt: selected.startAt,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      onBooked && onBooked(body?.data || body);
    } catch (e) {
      setError(e);
      if (e?.code === "SLOT_TAKEN" || e?.status === 409) {
        setSelected(null);
        loadSlots();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog slotProps={{ paper: { sx: { borderRadius: fullScreen ? 0 : "24px" } } }} open={open} onClose={submitting ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={fullScreen}
      aria-labelledby="booking-dialog-title">
      <DialogTitle id="booking-dialog-title">
        Book appointment
        <Typography variant="body2" color="text.secondary">
          {day}
          {time ? ` at ${time}` : ""}
          {providerName ? ` with ${providerName}` : ""}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <PatientPicker value={patient} onChange={setPatient} autoFocus={!patientProp}
            error={Boolean(errs.patientId)} helperText={errs.patientId || "Fictional patient references only."} />
          <TextField
            select
            required
            label="Service"
            value={serviceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              setSelected(null);
            }}
            error={Boolean(errs.serviceId)}
            helperText={errs.serviceId || (service ? `${service.durationMin} min` : " ")}
          >
            {services.length === 0 && (
              <MenuItem value="" disabled>
                No services available
              </MenuItem>
            )}
            {services.map((s) => (
              <MenuItem key={s._id} value={s._id}>
                {s.name} ({s.durationMin} min)
              </MenuItem>
            ))}
          </TextField>
          {serviceId ? (
            <>
              {timeMissing && (
                <Alert severity="warning">
                  {time} is not free for this service. Pick one of the free times below.
                </Alert>
              )}
              <SlotPicker
                slots={slots}
                loading={slotsLoading}
                selected={selected}
                onSelect={setSelected}
                emptyMessage={slotMessage || "No free slots for this service on this day."}
                maxHeight={fullScreen ? undefined : 240}
              />
            </>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Choose a service to see free times.
            </Typography>
          )}
          <TextField
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            multiline
            minRows={2}
            helperText={errs.notes || "Administrative notes only - never clinical information."}
            error={Boolean(errs.notes)}
            slotProps={{ htmlInput: { maxLength: 200 } }}
          />
          {error && <Alert severity="error">{apptErrorMessage(error)}</Alert>}
          <Link component={RouterLink} to={fullBookingHref} variant="body2">
            Open the full booking page (register a new patient, other dates)
          </Link>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          Close
        </Button>
        <Button variant="contained" onClick={submit} disabled={!patient || !selected || !serviceId || submitting}>
          {submitting ? "Booking..." : selected ? `Book ${localHHMM(selected.startAt)}` : "Book"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
