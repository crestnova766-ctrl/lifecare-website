// Weekly roster editor per provider: templates (hours, breaks, services, effective dates) plus leave/blocked time.
import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import EventBusyIcon from "@mui/icons-material/EventBusy";
import api from "../../api/client";
import { ClinicSelect, ConfirmDialog, EmptyState, ErrorAlert, LoadingBlock, PageHeader } from "../../components";
import useAsync from "../../hooks/useAsync";
import { fmtDate, fmtDateTime, fmtMinutes } from "../../utils/format";
import RosterConflictAlert from "./components/RosterConflictAlert";
import RosterExceptionDialog from "./components/RosterExceptionDialog";
import RosterTemplateDialog from "./components/RosterTemplateDialog";
import RosterWeekStrip from "./components/RosterWeekStrip";
import { rosterMinutes, sortRosters, weekdayLabel } from "./components/RosterUtils";
import { addDaysYmd, idOf, pickConflicts, useManagedClinicId, ymdLocal, ymdToIso } from "./components/OpsShared";

const EXCEPTION_DAYS_AHEAD = 180;

function SectionCard({ title, subtitle, action, children }) {
  return (
    <Card variant="outlined" sx={{ mb: 2.5 }}>
      <CardContent sx={{ p: { xs: 2, sm: 2.75 }, "&:last-child": { pb: { xs: 2, sm: 2.75 } } }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          alignItems={{ xs: "flex-start", sm: "center" }}
          justifyContent="space-between"
          gap={1}
          sx={{ mb: 1.5 }}
        >
          <Box>
            <Typography variant="h6" component="h2" sx={{ fontSize: "1.2rem", fontWeight: 500 }}>
              {title}
            </Typography>
            {subtitle ? (
              <Typography variant="body2" color="text.secondary">
                {subtitle}
              </Typography>
            ) : null}
          </Box>
          {action}
        </Stack>
        {children}
      </CardContent>
    </Card>
  );
}

function sameDay(a, b) {
  return ymdLocal(a) === ymdLocal(b);
}

function exceptionRange(x) {
  const s = new Date(x.startAt);
  const e = new Date(x.endAt);
  const wholeDays = s.getHours() === 0 && s.getMinutes() === 0 && e.getHours() === 0 && e.getMinutes() === 0;
  if (wholeDays) {
    const lastDay = new Date(e.getTime() - 60000);
    return sameDay(s, lastDay) ? `${fmtDate(s)} (all day)` : `${fmtDate(s)} to ${fmtDate(lastDay)} (all days)`;
  }
  if (sameDay(s, e)) return `${fmtDateTime(s)} to ${String(e.getHours()).padStart(2, "0")}:${String(e.getMinutes()).padStart(2, "0")}`;
  return `${fmtDateTime(s)} to ${fmtDateTime(e)}`;
}

export default function RostersPage() {
  const [clinicId, setClinicId] = useManagedClinicId();
  const [providerId, setProviderId] = useState("");
  const [templateDialog, setTemplateDialog] = useState({ open: false, initial: null });
  const [exceptionOpen, setExceptionOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: "roster"|"exception", item }
  const [result, setResult] = useState(null);
  const [actionError, setActionError] = useState(null);

  const today = ymdLocal(new Date());

  const providersQ = useAsync(
    () => (clinicId ? api.get("/providers", { clinicId, active: true }) : Promise.resolve({ data: [] })),
    [clinicId]
  );
  const servicesQ = useAsync(() => api.get("/services", { active: true }), []);
  const clinicsQ = useAsync(() => api.get("/clinics"), []);

  const providers = useMemo(() => providersQ.data?.data || [], [providersQ.data]);
  const provider = providers.find((p) => idOf(p) === providerId) || null;
  const clinic = (clinicsQ.data?.data || []).find((c) => idOf(c) === clinicId) || null;

  useEffect(() => {
    if (providersQ.loading) return;
    if (!providers.length) {
      if (providerId) setProviderId("");
      return;
    }
    if (!providers.some((p) => idOf(p) === providerId)) setProviderId(idOf(providers[0]));
  }, [providers, providerId, providersQ.loading]);

  const rostersQ = useAsync(
    () =>
      providerId && clinicId ? api.get("/rosters", { providerId, clinicId }) : Promise.resolve({ data: [] }),
    [providerId, clinicId]
  );
  const exceptionsQ = useAsync(
    () =>
      providerId
        ? api.get("/rosters/exceptions", { providerId, from: today, to: addDaysYmd(today, EXCEPTION_DAYS_AHEAD) })
        : Promise.resolve({ data: [] }),
    [providerId, today]
  );

  const rosters = useMemo(() => sortRosters(rostersQ.data?.data || []).filter((r) => r.isActive !== false), [rostersQ.data]);
  const exceptions = useMemo(
    () => [...(exceptionsQ.data?.data || [])].sort((a, b) => String(a.startAt).localeCompare(String(b.startAt))),
    [exceptionsQ.data]
  );

  // Services the provider can be rostered for (fallback: all active services).
  const allServices = useMemo(() => servicesQ.data?.data || [], [servicesQ.data]);
  const providerServices = useMemo(() => {
    const ids = (provider?.serviceIds || []).map(idOf);
    if (!ids.length) return allServices;
    const subset = allServices.filter((s) => ids.includes(idOf(s)));
    return subset.length ? subset : allServices;
  }, [provider, allServices]);
  const serviceName = (id) => {
    const s = allServices.find((x) => idOf(x) === idOf(id));
    return s ? s.name : typeof id === "object" && id?.name ? id.name : "Service";
  };

  // Leave label per weekday for the coming 7 days (shown at the bottom of the strip).
  const exceptionsByWeekday = useMemo(() => {
    const map = {};
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    for (let i = 0; i < 7; i += 1) {
      const dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const dayEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i + 1);
      const hit = exceptions.find((x) => new Date(x.startAt) < dayEnd && new Date(x.endAt) > dayStart);
      if (hit) map[dayStart.getDay()] = hit.type === "blocked" ? "Blocked" : "Leave";
    }
    return map;
  }, [exceptions]);

  const weeklyMinutes = rosters
    .filter((r) => (!r.effectiveTo || ymdLocal(r.effectiveTo) >= today) && (!r.effectiveFrom || ymdLocal(r.effectiveFrom) <= today))
    .reduce((s, r) => s + rosterMinutes(r), 0);

  const reloadAll = () => {
    rostersQ.reload();
    exceptionsQ.reload();
  };

  const openAdd = () => {
    setSaveError(null);
    setTemplateDialog({ open: true, initial: null });
  };
  const openEdit = (r) => {
    setSaveError(null);
    setTemplateDialog({ open: true, initial: r });
  };

  const saveTemplate = async (form) => {
    setSaving(true);
    setSaveError(null);
    const body = {
      providerId,
      clinicId,
      weekday: form.weekday,
      start: form.start,
      end: form.end,
      breaks: form.breaks,
      serviceIds: form.serviceIds,
      effectiveFrom: ymdToIso(form.effectiveFrom),
      effectiveTo: form.effectiveTo ? ymdToIso(form.effectiveTo) : null,
    };
    try {
      const editing = templateDialog.initial;
      const res = editing ? await api.patch(`/rosters/${idOf(editing)}`, body) : await api.post("/rosters", body);
      const c = pickConflicts(res);
      setResult({
        ...c,
        action: `${editing ? "Working hours updated" : "Working hours added"} (${weekdayLabel(form.weekday)} ${form.start}-${form.end})`,
      });
      setTemplateDialog({ open: false, initial: null });
      reloadAll();
    } catch (e) {
      setSaveError(e);
    } finally {
      setSaving(false);
    }
  };

  const saveException = async (form) => {
    setSaving(true);
    setSaveError(null);
    const body = {
      providerId,
      type: form.type,
      startAt: form.startAt,
      endAt: form.endAt,
      ...(form.scope === "clinic" ? { clinicId } : {}),
      ...(form.reason ? { reason: form.reason } : {}),
    };
    try {
      const res = await api.post("/rosters/exceptions", body);
      const c = pickConflicts(res);
      setResult({ ...c, action: `${form.type === "blocked" ? "Blocked time" : "Leave"} added` });
      setExceptionOpen(false);
      reloadAll();
    } catch (e) {
      setSaveError(e);
    } finally {
      setSaving(false);
    }
  };

  const doDelete = async () => {
    if (!confirm) return;
    setSaving(true);
    setActionError(null);
    try {
      if (confirm.kind === "roster") {
        const res = await api.del(`/rosters/${idOf(confirm.item)}`);
        setResult({
          ...pickConflicts(res),
          action: `Working hours removed (${weekdayLabel(confirm.item.weekday)} ${confirm.item.start}-${confirm.item.end})`,
        });
      } else {
        const res = await api.del(`/rosters/exceptions/${idOf(confirm.item)}`);
        setResult({ ...pickConflicts(res), action: "Leave / blocked time removed" });
      }
      setConfirm(null);
      reloadAll();
    } catch (e) {
      setActionError(e);
      setConfirm(null);
    } finally {
      setSaving(false);
    }
  };

  const headerActions = (
    <Stack direction={{ xs: "column", sm: "row" }} gap={1} sx={{ width: { xs: "100%", sm: "auto" } }}>
      <Box sx={{ minWidth: 200 }}>
        <ClinicSelect value={clinicId} onChange={setClinicId} label="Clinic" />
      </Box>
      <TextField
        select
        size="small"
        label="Provider"
        value={provider ? providerId : ""}
        onChange={(e) => setProviderId(e.target.value)}
        disabled={!providers.length}
        sx={{ minWidth: 220 }}
      >
        {providers.map((p) => (
          <MenuItem key={idOf(p)} value={idOf(p)}>
            {p.displayName}
            {p.code ? ` (${p.code})` : ""}
          </MenuItem>
        ))}
      </TextField>
    </Stack>
  );

  let body;
  if (!clinicId) {
    body = <EmptyState title="No clinic selected" message="Choose a clinic to manage its clinicians' working hours." />;
  } else if (providersQ.loading && !providersQ.data) {
    body = <LoadingBlock />;
  } else if (providersQ.error) {
    body = <ErrorAlert error={providersQ.error} onRetry={providersQ.reload} />;
  } else if (!providers.length) {
    body = (
      <EmptyState
        title="No providers at this clinic"
        message="Add providers to this clinic (Admin: Clinics and services) before setting working hours."
      />
    );
  } else {
    body = (
      <>
        <SectionCard
          title={`Weekly pattern${provider ? `: ${provider.displayName}` : ""}`}
          subtitle={`Bookable time this week, after breaks: ${fmtMinutes(weeklyMinutes)}. Patients can only book when the clinician is working and the clinic is open.`}
        >
          {rostersQ.loading && !rostersQ.data ? <LoadingBlock /> : <RosterWeekStrip rosters={rosters} exceptionsByWeekday={exceptionsByWeekday} />}
        </SectionCard>

        <SectionCard
          title="Working hours"
          subtitle="One row per working period at this clinic. Any change checks future bookings for clashes."
          action={
            <Button variant="contained" startIcon={<AddIcon />} onClick={openAdd}>
              Add block
            </Button>
          }
        >
          {rostersQ.error ? <ErrorAlert error={rostersQ.error} onRetry={rostersQ.reload} /> : null}
          {rostersQ.loading && !rostersQ.data ? (
            <LoadingBlock />
          ) : !rosters.length ? (
            <EmptyState
              title="No working hours yet"
              message="This provider has no working hours at this clinic, so patients cannot book them. Add working hours to open slots."
              action={
                <Button startIcon={<AddIcon />} onClick={openAdd}>
                  Add first block
                </Button>
              }
            />
          ) : (
            <TableContainer sx={{ overflowX: "auto" }}>
              <Table size="small" aria-label="Roster blocks">
                <TableHead>
                  <TableRow>
                    <TableCell>Day</TableCell>
                    <TableCell>Hours</TableCell>
                    <TableCell>Breaks</TableCell>
                    <TableCell>Services</TableCell>
                    <TableCell>Effective</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rosters.map((r) => {
                    const ended = r.effectiveTo && ymdLocal(r.effectiveTo) < today;
                    const future = r.effectiveFrom && ymdLocal(r.effectiveFrom) > today;
                    return (
                      <TableRow key={idOf(r)} sx={ended ? { opacity: 0.6 } : undefined}>
                        <TableCell sx={{ whiteSpace: "nowrap", fontWeight: 600 }}>{weekdayLabel(r.weekday)}</TableCell>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>
                          {r.start}-{r.end}
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                            {fmtMinutes(rosterMinutes(r))} bookable
                          </Typography>
                        </TableCell>
                        <TableCell>
                          {(r.breaks || []).length
                            ? r.breaks.map((b, i) => (
                                <Typography key={i} variant="body2" sx={{ whiteSpace: "nowrap" }}>
                                  {b.start}-{b.end} {b.label ? `(${b.label})` : ""}
                                </Typography>
                              ))
                            : "None"}
                        </TableCell>
                        <TableCell>
                          {(r.serviceIds || []).length ? (
                            <Stack direction="row" gap={0.5} flexWrap="wrap">
                              {r.serviceIds.map((s) => (
                                <Chip key={idOf(s)} size="small" label={serviceName(s)} />
                              ))}
                            </Stack>
                          ) : (
                            <Typography variant="body2" color="text.secondary">
                              All provider services
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: "nowrap" }}>
                          {r.effectiveFrom ? fmtDate(r.effectiveFrom) : "-"} to{" "}
                          {r.effectiveTo ? fmtDate(r.effectiveTo) : "no end date"}
                          {ended ? <Chip size="small" label="Ended" sx={{ ml: 1 }} /> : null}
                          {future ? <Chip size="small" color="info" label="Upcoming" sx={{ ml: 1 }} /> : null}
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                          <Tooltip title="Edit working hours">
                            <IconButton
                              aria-label={`Edit ${weekdayLabel(r.weekday)} ${r.start}-${r.end}`}
                              onClick={() => openEdit(r)}
                            >
                              <EditOutlinedIcon />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Remove working hours">
                            <IconButton
                              aria-label={`Remove ${weekdayLabel(r.weekday)} ${r.start}-${r.end}`}
                              onClick={() => setConfirm({ kind: "roster", item: r })}
                            >
                              <DeleteOutlineIcon />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </SectionCard>

        <SectionCard
          title="Leave and blocked time"
          subtitle={`Coming up in the next ${EXCEPTION_DAYS_AHEAD} days. This time cannot be booked, and the weekly hours stay the same.`}
          action={
            <Button
              variant="outlined"
              startIcon={<EventBusyIcon />}
              onClick={() => {
                setSaveError(null);
                setExceptionOpen(true);
              }}
            >
              Add leave / block
            </Button>
          }
        >
          {exceptionsQ.error ? <ErrorAlert error={exceptionsQ.error} onRetry={exceptionsQ.reload} /> : null}
          {exceptionsQ.loading && !exceptionsQ.data ? (
            <LoadingBlock />
          ) : !exceptions.length ? (
            <Typography variant="body2" color="text.secondary">
              No upcoming leave or blocked time.
            </Typography>
          ) : (
            <TableContainer sx={{ overflowX: "auto" }}>
              <Table size="small" aria-label="Leave and blocked time">
                <TableHead>
                  <TableRow>
                    <TableCell>Type</TableCell>
                    <TableCell>When</TableCell>
                    <TableCell>Applies to</TableCell>
                    <TableCell>Reason</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {exceptions.map((x) => {
                    const xClinic = idOf(x.clinicId) || idOf(x.clinic);
                    return (
                      <TableRow key={idOf(x)}>
                        <TableCell>
                          <Chip
                            size="small"
                            label={x.type === "blocked" ? "Blocked" : "Leave"}
                            color={x.type === "blocked" ? "default" : "warning"}
                            variant="outlined"
                          />
                        </TableCell>
                        <TableCell sx={{ minWidth: 180 }}>{exceptionRange(x)}</TableCell>
                        <TableCell>
                          {!xClinic ? "All clinics" : xClinic === clinicId ? clinic?.name || "This clinic" : x.clinic?.name || "Other clinic"}
                        </TableCell>
                        <TableCell>{x.reason || "-"}</TableCell>
                        <TableCell align="right">
                          <Tooltip title="Remove">
                            <IconButton aria-label="Remove leave or blocked time" onClick={() => setConfirm({ kind: "exception", item: x })}>
                              <DeleteOutlineIcon />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </SectionCard>
      </>
    );
  }

  return (
    <Box>
      <PageHeader
        title="Rosters"
        subtitle="When each clinician works, their breaks and time off. Patients can only book during working hours."
        actions={headerActions}
      />
      <RosterConflictAlert result={result} clinicId={clinicId} onClose={() => setResult(null)} />
      {actionError ? (
        <Box sx={{ mb: 2 }}>
          <ErrorAlert error={actionError} />
        </Box>
      ) : null}
      {body}

      <RosterTemplateDialog
        open={templateDialog.open}
        initial={templateDialog.initial}
        services={providerServices}
        saving={saving}
        error={saveError}
        onClose={() => setTemplateDialog({ open: false, initial: null })}
        onSubmit={saveTemplate}
      />
      <RosterExceptionDialog
        open={exceptionOpen}
        clinicName={clinic?.name}
        saving={saving}
        error={saveError}
        onClose={() => setExceptionOpen(false)}
        onSubmit={saveException}
      />
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.kind === "roster" ? "Remove these working hours?" : "Remove leave / blocked time?"}
        message={
          confirm?.kind === "roster"
            ? `Remove the ${weekdayLabel(confirm?.item?.weekday)} ${confirm?.item?.start}-${confirm?.item?.end} working hours? Future appointments in this time will be marked as needing a new time (they are not deleted).`
            : "The provider becomes bookable again for this period."
        }
        confirmText="Remove"
        tone="error"
        busy={saving}
        onConfirm={doDelete}
        onClose={() => setConfirm(null)}
      />
    </Box>
  );
}
