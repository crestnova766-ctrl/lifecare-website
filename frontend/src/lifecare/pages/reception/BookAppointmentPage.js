import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link as RouterLink, useSearchParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Stepper from "@mui/material/Stepper";
import Step from "@mui/material/Step";
import StepLabel from "@mui/material/StepLabel";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import Divider from "@mui/material/Divider";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import api from "../../api/client";
import { PageHeader, ErrorAlert, LoadingBlock } from "../../components";
import { fmtDate } from "../../utils/format";
import SlotPicker from "../../components/appointments/SlotPicker";
import {
  addDaysYMD,
  apptErrorMessage,
  fieldErrors,
  idOf,
  listOf,
  localHHMM,
  localYMD,
  serviceIdsOfClinic,
  todayLocalYMD,
  tomorrowLocalYMD,
} from "../../components/appointments/apptUtils";
import BookingPatientStep from "./components/BookingPatientStep";
import { darkPillSx, lightPillSx, softPaperSx } from "./components/frontdeskUi";

const STEPS = ["Patient", "Clinic and service", "Date and time", "Confirm"];
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^\d{2}:\d{2}$/;

const ymdToDate = (ymd) => {
  if (!YMD_RE.test(ymd || "")) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
};

function SummaryRow({ label, value }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={{ xs: 0, sm: 2 }} sx={{ py: 0.75 }}>
      <Typography variant="body2" color="text.secondary" sx={{ minWidth: 140 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 500 }}>
        {value || "-"}
      </Typography>
    </Stack>
  );
}

export default function BookAppointmentPage() {
  const theme = useTheme();
  const isXs = useMediaQuery(theme.breakpoints.down("sm"));
  const [params] = useSearchParams();

  // Query-param prefill (from the schedule page and patient page).
  const qp = useMemo(
    () => ({
      clinicId: params.get("clinicId") || "",
      providerId: params.get("providerId") || "",
      serviceId: params.get("serviceId") || "",
      date: YMD_RE.test(params.get("date") || "") && params.get("date") >= todayLocalYMD() ? params.get("date") : "",
      time: HHMM_RE.test(params.get("time") || "") ? params.get("time") : "",
      patientId: params.get("patientId") || "",
    }),
    [params]
  );

  const [step, setStep] = useState(0);
  const [patient, setPatient] = useState(null);
  const [prefillLoading, setPrefillLoading] = useState(Boolean(qp.patientId));
  const [prefillError, setPrefillError] = useState(null);

  const [clinics, setClinics] = useState([]);
  const [allServices, setAllServices] = useState([]);
  const [refError, setRefError] = useState(null);
  const [clinicId, setClinicId] = useState(qp.clinicId);
  const [serviceId, setServiceId] = useState(qp.serviceId);

  const [date, setDate] = useState(qp.date || tomorrowLocalYMD());
  const [providerId, setProviderId] = useState(qp.providerId);
  const [providers, setProviders] = useState([]);
  const [policy, setPolicy] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotMeta, setSlotMeta] = useState("");
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState(null);
  const [slot, setSlot] = useState(null);
  const [slotNotice, setSlotNotice] = useState("");
  const preferredTime = useRef(qp.time);
  const slotReq = useRef(0); // ignore late responses from superseded slot queries

  const [unmetState, setUnmetState] = useState({ saving: false, done: false, error: null });
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [booked, setBooked] = useState(null);

  // Reference data.
  useEffect(() => {
    let alive = true;
    Promise.all([api.get("/clinics"), api.get("/services", { active: true })])
      .then(([c, s]) => {
        if (!alive) return;
        const clinicList = listOf(c).filter((x) => x.isActive !== false);
        setClinics(clinicList);
        setAllServices(listOf(s).filter((x) => x.isActive !== false));
        setClinicId((cur) => cur || (clinicList.length === 1 ? clinicList[0]._id : ""));
      })
      .catch((e) => alive && setRefError(e));
    return () => {
      alive = false;
    };
  }, []);

  // Prefill patient.
  useEffect(() => {
    if (!qp.patientId) return undefined;
    let alive = true;
    setPrefillLoading(true);
    api
      .get(`/patients/${qp.patientId}`)
      .then((body) => {
        if (!alive) return;
        const p = body?.data;
        if (p) {
          setPatient(p);
          setClinicId((cur) => cur || idOf(p.homeClinicId || p.homeClinic) || "");
          setStep(1);
        }
      })
      .catch((e) => alive && setPrefillError(e))
      .finally(() => alive && setPrefillLoading(false));
    return () => {
      alive = false;
    };
  }, [qp.patientId]);

  const clinic = useMemo(() => clinics.find((c) => c._id === clinicId) || null, [clinics, clinicId]);
  const services = useMemo(() => {
    const ids = serviceIdsOfClinic(clinic);
    return ids.length ? allServices.filter((s) => ids.includes(s._id)) : allServices;
  }, [clinic, allServices]);
  const service = useMemo(() => services.find((s) => s._id === serviceId) || null, [services, serviceId]);

  // A prefilled clinic the user cannot access (e.g. patient's home clinic elsewhere) falls back to none.
  useEffect(() => {
    if (!clinics.length || !clinicId) return;
    if (!clinics.some((c) => c._id === clinicId)) setClinicId(clinics.length === 1 ? clinics[0]._id : "");
  }, [clinics, clinicId]);

  // Drop a service that is not offered at the chosen clinic.
  useEffect(() => {
    if (serviceId && services.length && !services.some((s) => s._id === serviceId)) setServiceId("");
  }, [services, serviceId]);

  // Providers + policy for the clinic/service.
  useEffect(() => {
    if (!clinicId) return undefined;
    let alive = true;
    api
      .get("/providers", { clinicId, serviceId, active: true })
      .then((body) => {
        if (!alive) return;
        const list = listOf(body);
        setProviders(list);
        // A prefilled provider who does not offer this service falls back to "any provider".
        setProviderId((cur) => (cur && !list.some((p) => p._id === cur) ? "" : cur));
      })
      .catch(() => alive && setProviders([]));
    api
      .get("/policies/effective", { clinicId })
      .then((body) => alive && setPolicy(body?.data || null))
      .catch(() => alive && setPolicy(null));
    return () => {
      alive = false;
    };
  }, [clinicId, serviceId]);

  const loadSlots = useCallback(async () => {
    if (!clinicId || !serviceId || !date) return;
    const reqId = ++slotReq.current;
    setSlotsLoading(true);
    setSlotsError(null);
    setSlotMeta("");
    setUnmetState({ saving: false, done: false, error: null });
    try {
      const body = await api.get("/availability/slots", { clinicId, serviceId, date, providerId });
      if (reqId !== slotReq.current) return;
      const list = listOf(body);
      setSlots(list);
      setSlotMeta(body?.meta?.message || "");
      const same = (a, b) => a && b && a.startAt === b.startAt && idOf(a.providerId) === idOf(b.providerId);
      // Keep the current pick only if it is still free.
      setSlot((cur) => (cur && list.some((x) => same(x, cur)) ? cur : null));
      if (preferredTime.current) {
        const match = list.find(
          (x) => localHHMM(x.startAt) === preferredTime.current && (!providerId || idOf(x.providerId) === providerId)
        );
        if (match) setSlot(match);
        preferredTime.current = "";
      }
    } catch (e) {
      if (reqId !== slotReq.current) return;
      setSlots([]);
      setSlot(null);
      setSlotsError(e);
    } finally {
      if (reqId === slotReq.current) setSlotsLoading(false);
    }
  }, [clinicId, serviceId, date, providerId]);

  // Load free slots on entering step 3 and whenever clinic/service/date/provider change there.
  useEffect(() => {
    if (step === 2) loadSlots();
  }, [loadSlots, step]);

  const recordUnmet = async () => {
    setUnmetState({ saving: true, done: false, error: null });
    try {
      await api.post("/unmet-requests", {
        clinicId,
        serviceId,
        providerId: providerId || undefined,
        requestedDate: date,
        reason: "no_slot",
        ...(patient?.refCode ? { note: `Requested for ${patient.refCode}` } : {}),
      });
      setUnmetState({ saving: false, done: true, error: null });
    } catch (e) {
      setUnmetState({ saving: false, done: false, error: e });
    }
  };

  const provider = providers.find((p) => p._id === idOf(slot?.providerId));

  const submit = async () => {
    if (!patient || !slot) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const body = await api.post("/appointments", {
        clinicId,
        providerId: idOf(slot.providerId),
        serviceId,
        patientId: patient._id,
        startAt: slot.startAt,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setBooked(body?.data || body);
    } catch (e) {
      if (e?.code === "SLOT_TAKEN" || e?.status === 409) {
        // Going back to step 3 reloads the slots (effect above) and drops the taken one.
        setSlotNotice("That slot was just taken. The free slots have been refreshed - please pick another time.");
        setStep(2);
      } else if (e?.code === "INVALID_SLOT") {
        setSlotNotice(apptErrorMessage(e));
        setStep(2);
      } else {
        setSubmitError(e);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resetForAnother = (keepPatient) => {
    setBooked(null);
    setSlot(null);
    setNotes("");
    setSubmitError(null);
    setSlotNotice("");
    if (!keepPatient) setPatient(null);
    setStep(keepPatient ? 1 : 0);
  };

  const canNext = [Boolean(patient), Boolean(clinicId && serviceId), Boolean(slot) && !slotsLoading, false][step];
  const horizonDays = Number(policy?.bookingHorizonDays || 0);
  const maxDate = horizonDays ? ymdToDate(addDaysYMD(todayLocalYMD(), horizonDays)) : undefined;

  if (booked) {
    return (
      <Box>
        <PageHeader title="Book appointment" subtitle="Front desk booking for fictional patients" />
        <Paper elevation={0} sx={{ ...softPaperSx, p: { xs: 2, sm: 3 }, maxWidth: 640 }}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <CheckCircleIcon color="success" fontSize="large" />
              <Typography variant="h6">Appointment {booked.refCode || ""} booked</Typography>
            </Stack>
            <Box>
              <SummaryRow label="Patient" value={`${booked.patient?.refCode || patient?.refCode} - ${booked.patient?.alias || patient?.alias}`} />
              <SummaryRow label="When" value={`${fmtDate(booked.startAt)} ${localHHMM(booked.startAt)}-${localHHMM(booked.endAt)}`} />
              <SummaryRow label="Clinic" value={booked.clinic?.name} />
              <SummaryRow label="Provider" value={booked.provider?.displayName} />
              <SummaryRow label="Service" value={booked.service?.name} />
            </Box>
            <Alert severity="info" variant="outlined">
              Simulated reminders are queued according to the clinic's reminder policy. No real messages are sent.
            </Alert>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
              <Button sx={darkPillSx} component={RouterLink} to={`/appointments/${booked._id}`}>
                View appointment
              </Button>
              <Button sx={lightPillSx} onClick={() => resetForAnother(true)}>
                Book another for {patient?.refCode || "this patient"}
              </Button>
              <Button onClick={() => resetForAnother(false)}>Book another</Button>
            </Stack>
          </Stack>
        </Paper>
      </Box>
    );
  }

  return (
    <Box>
      <PageHeader title="Book appointment" subtitle="Find a fictional patient, pick a free slot, confirm." />
      {refError && <ErrorAlert error={refError} />}
      {prefillError && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Could not load the requested patient: {apptErrorMessage(prefillError)}
        </Alert>
      )}
      <Paper elevation={0} sx={{ ...softPaperSx, p: { xs: 2, sm: 3 } }}>
        {isXs ? (
          <Typography variant="overline" color="text.secondary" component="p" sx={{ mb: 2 }}>
            Step {step + 1} of {STEPS.length}: {STEPS[step]}
          </Typography>
        ) : (
          <Stepper
            activeStep={step}
            sx={{
              mb: 3,
              "& .MuiStepIcon-root": { width: 30, height: 30 },
              "& .MuiStepLabel-label": { fontWeight: 500 },
            }}
          >
            {STEPS.map((label) => (
              <Step key={label}>
                <StepLabel>{label}</StepLabel>
              </Step>
            ))}
          </Stepper>
        )}

        {step === 0 &&
          (prefillLoading ? (
            <LoadingBlock />
          ) : (
            <BookingPatientStep
              patient={patient}
              defaultClinicId={clinicId}
              onSelect={(p) => {
                setPatient(p);
                if (p) {
                  const home = idOf(p.homeClinicId || p.homeClinic);
                  setClinicId((cur) => cur || (clinics.some((c) => c._id === home) ? home : ""));
                  setStep(1);
                }
              }}
            />
          ))}

        {step === 1 && (
          <Stack spacing={2} sx={{ maxWidth: 560 }}>
            <TextField
              select
              required
              label="Clinic"
              value={clinics.some((c) => c._id === clinicId) ? clinicId : ""}
              onChange={(e) => {
                setClinicId(e.target.value);
                setProviderId("");
              }}
            >
              {clinics.map((c) => (
                <MenuItem key={c._id} value={c._id}>
                  {c.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              required
              label="Service"
              value={service ? serviceId : ""}
              onChange={(e) => setServiceId(e.target.value)}
              disabled={!clinicId}
              helperText={clinicId ? (services.length ? "Only services offered at this clinic are listed" : "This clinic offers no services yet") : "Choose a clinic first"}
            >
              {services.map((s) => (
                <MenuItem key={s._id} value={s._id}>
                  {s.name} ({s.durationMin} min)
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        )}

        {step === 2 && (
          <Stack spacing={2}>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
              <DatePicker
                label="Date"
                value={ymdToDate(date)}
                onChange={(d) => {
                  if (!d || Number.isNaN(d.getTime())) return;
                  const ymd = localYMD(d);
                  // Typed dates bypass the calendar: ignore past days and days beyond the booking horizon.
                  if (ymd < todayLocalYMD()) return;
                  if (horizonDays && ymd > addDaysYMD(todayLocalYMD(), horizonDays)) return;
                  setDate(ymd);
                }}
                disablePast
                maxDate={maxDate}
                format="EEE d MMM yyyy"
                slotProps={{ textField: { sx: { minWidth: 220 } } }}
              />
              <TextField
                select
                label="Provider"
                value={providerId && providers.some((p) => p._id === providerId) ? providerId : ""}
                onChange={(e) => setProviderId(e.target.value)}
                sx={{ minWidth: 240 }}
              >
                <MenuItem value="">Any provider</MenuItem>
                {providers.map((p) => (
                  <MenuItem key={p._id} value={p._id}>
                    {p.displayName}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
            {slotNotice && (
              <Alert severity="warning" onClose={() => setSlotNotice("")}>
                {slotNotice}
              </Alert>
            )}
            {slotsError ? (
              <ErrorAlert error={slotsError} onRetry={loadSlots} />
            ) : (
              <SlotPicker
                slots={slots}
                loading={slotsLoading}
                selected={slot}
                onSelect={setSlot}
                emptyMessage={slotMeta || "No free slots for this selection. Try another date or provider."}
                emptyAction={
                  <Button
                    color="inherit"
                    size="small"
                    onClick={recordUnmet}
                    disabled={unmetState.saving || unmetState.done}
                    sx={{ whiteSpace: "nowrap" }}
                  >
                    {unmetState.done ? "Unmet request recorded" : unmetState.saving ? "Recording..." : "Record unmet request"}
                  </Button>
                }
              />
            )}
            {slotMeta && slots.length > 0 && (
              <Typography variant="caption" color="text.secondary">
                {slotMeta}
              </Typography>
            )}
            {unmetState.done && (
              <Alert severity="success">Recorded as unmet demand for {fmtDate(date)}. It will show up in capacity analytics.</Alert>
            )}
            {unmetState.error && <Alert severity="error">{apptErrorMessage(unmetState.error)}</Alert>}
          </Stack>
        )}

        {step === 3 && slot && (
          <Stack spacing={2} sx={{ maxWidth: 640 }}>
            <Box>
              <SummaryRow label="Patient" value={`${patient?.refCode} - ${patient?.alias}`} />
              <SummaryRow label="Clinic" value={clinic?.name} />
              <SummaryRow label="Service" value={service ? `${service.name} (${service.durationMin} min)` : ""} />
              <SummaryRow label="Provider" value={slot.providerName || provider?.displayName} />
              <SummaryRow label="Date" value={fmtDate(slot.startAt)} />
              <SummaryRow label="Time" value={`${localHHMM(slot.startAt)}-${localHHMM(slot.endAt)}`} />
            </Box>
            <Divider />
            <TextField
              label="Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              multiline
              minRows={2}
              error={Boolean(fieldErrors(submitError).notes)}
              helperText={fieldErrors(submitError).notes || "Administrative notes only (e.g. needs step-free access). Never clinical information."}
              slotProps={{ htmlInput: { maxLength: 200 } }}
            />
            {submitError && <Alert severity="error">{apptErrorMessage(submitError, "Could not book the appointment.")}</Alert>}
          </Stack>
        )}

        <Divider sx={{ my: 3 }} />
        <Stack direction="row" spacing={1} justifyContent="space-between">
          <Button onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || submitting} sx={{ borderRadius: 999, px: 2.5 }}>
            Back
          </Button>
          {step < 3 ? (
            <Button sx={darkPillSx} disabled={!canNext} onClick={() => setStep((s) => s + 1)}>
              Next
            </Button>
          ) : (
            <Button sx={darkPillSx} onClick={submit} disabled={submitting || !slot || !patient}>
              {submitting ? "Booking..." : "Confirm booking"}
            </Button>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}
