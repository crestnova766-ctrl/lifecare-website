import React, { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import MenuItem from "@mui/material/MenuItem";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TablePagination from "@mui/material/TablePagination";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import api from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import useAsync from "../../hooks/useAsync";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import { fmtDateTime } from "../../utils/format";
import AuditDetailsDrawer, { OutcomeChip, actorName } from "./components/AuditDetailsDrawer";
import { idOf, listOf, roleLabel } from "./components/formUtils";

const OUTCOMES = [
  { value: "success", label: "Success" },
  { value: "denied", label: "Denied" },
  { value: "failure", label: "Failure" },
];

// Local day boundaries as ISO instants so the whole "to" day is included.
const dayStartIso = (ymd) => (ymd ? new Date(`${ymd}T00:00:00`).toISOString() : undefined);
const dayEndIso = (ymd) => (ymd ? new Date(`${ymd}T23:59:59.999`).toISOString() : undefined);

export default function AuditPage() {
  const { user } = useAuth();
  const [action, setAction] = useState("");
  const [outcome, setOutcome] = useState("");
  const [clinicId, setClinicId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(25);
  const [selected, setSelected] = useState(null);

  const actionsReq = useAsync(() => api.get("/audit/actions"), []);
  const clinicsReq = useAsync(() => api.get("/clinics"), []);
  const rangeInvalid = Boolean(from && to && from > to);

  const auditReq = useAsync(() => {
    if (rangeInvalid) return Promise.resolve({ data: [], total: 0 });
    return api.get("/audit", {
      action, outcome, clinicId,
      from: dayStartIso(from),
      to: dayEndIso(to),
      page: page + 1,
      limit,
    });
  }, [action, outcome, clinicId, from, to, page, limit, rangeInvalid]);

  const actions = useMemo(() => listOf(actionsReq.data).map((a) => (typeof a === "string" ? a : a.action || a._id)).filter(Boolean), [actionsReq.data]);
  const clinics = useMemo(() => listOf(clinicsReq.data), [clinicsReq.data]);
  const clinicById = useMemo(() => new Map(clinics.map((c) => [idOf(c), c])), [clinics]);
  const rows = listOf(auditReq.data);
  const total = auditReq.data?.total ?? rows.length;
  const filtersOn = Boolean(action || outcome || clinicId || from || to);

  const clinicLabel = (row) => {
    const c = row.clinic && typeof row.clinic === "object" ? row.clinic : clinicById.get(idOf(row.clinicId));
    if (c) return c.code ? `${c.code}${c.name ? ` - ${c.name}` : ""}` : c.name;
    return row.clinicId ? idOf(row.clinicId) : "";
  };

  // Any filter change goes back to the first page.
  const withReset = (setter) => (e) => { setter(e.target.value); setPage(0); };
  const clearFilters = () => { setAction(""); setOutcome(""); setClinicId(""); setFrom(""); setTo(""); setPage(0); };

  return (
    <Box>
      <PageHeader
        title="Audit log"
        subtitle={user?.role === "Admin"
          ? "Sign-ins, configuration changes, appointment actions and denied access across all clinics"
          : "Activity recorded for your clinics"}
      />

      <Card variant="outlined" sx={{ p: { xs: 2, md: 2.5 }, mb: 2.5 }}>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "repeat(3, 1fr)", lg: "2fr 1fr 1.5fr 1fr 1fr auto" }, alignItems: "start" }}>
          <TextField select size="small" label="Action" value={action} onChange={withReset(setAction)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">All actions</MenuItem>
            {actions.map((a) => <MenuItem key={a} value={a}>{a}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Outcome" value={outcome} onChange={withReset(setOutcome)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">All outcomes</MenuItem>
            {OUTCOMES.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Clinic" value={clinicId} onChange={withReset(setClinicId)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">{user?.role === "Admin" ? "All clinics" : "All my clinics"}</MenuItem>
            {clinics.map((c) => <MenuItem key={idOf(c)} value={idOf(c)}>{c.name}</MenuItem>)}
          </TextField>
          <TextField size="small" type="date" label="From" value={from} onChange={withReset(setFrom)}
            slotProps={{ inputLabel: { shrink: true } }} />
          <TextField size="small" type="date" label="To" value={to} onChange={withReset(setTo)}
            error={rangeInvalid} helperText={rangeInvalid ? "'To' must be on or after 'From'" : ""}
            slotProps={{ inputLabel: { shrink: true } }} />
          <Button onClick={clearFilters} disabled={!filtersOn} sx={{ height: 40 }}>Clear</Button>
        </Box>
      </Card>

      {actionsReq.error && <ErrorAlert error={actionsReq.error} />}
      {auditReq.error && <ErrorAlert error={auditReq.error} onRetry={auditReq.reload} />}

      {auditReq.loading && !auditReq.data ? (
        <LoadingBlock />
      ) : rows.length === 0 && !auditReq.error ? (
        <EmptyState
          title={filtersOn ? "No audit events match these filters" : "No audit events yet"}
          message={filtersOn ? "Widen the date range or clear the filters." : "Events appear here as staff sign in and make changes."}
          action={filtersOn ? <Button onClick={clearFilters}>Clear filters</Button> : null}
        />
      ) : rows.length > 0 ? (
        <Card variant="outlined">
          <TableContainer sx={{ maxWidth: "100%", overflowX: "auto" }}>
            <Table size="small" aria-label="Audit events" sx={{ "& td, & th": { px: { xs: 1, sm: 2 } } }}>
              <TableHead>
                <TableRow>
                  <TableCell>Time</TableCell>
                  <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>Actor</TableCell>
                  <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>Role</TableCell>
                  <TableCell>Action</TableCell>
                  <TableCell sx={{ display: { xs: "none", lg: "table-cell" } }}>Entity</TableCell>
                  <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>Clinic</TableCell>
                  <TableCell>Outcome</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => (
                  <TableRow
                    key={idOf(r)}
                    hover
                    tabIndex={0}
                    role="button"
                    aria-label={`View details for ${r.action} at ${fmtDateTime(r.occurredAt || r.createdAt)}`}
                    onClick={() => setSelected(r)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(r); } }}
                    sx={{
                      cursor: "pointer",
                      ...(r.outcome === "denied" ? { bgcolor: (t) => alpha(t.palette.error.main, 0.07) } : {}),
                    }}
                  >
                    <TableCell sx={{ whiteSpace: { xs: "normal", sm: "nowrap" } }}>{fmtDateTime(r.occurredAt || r.createdAt)}</TableCell>
                    <TableCell sx={{ display: { xs: "none", sm: "table-cell" }, maxWidth: 220, wordBreak: "break-word" }}>{actorName(r)}</TableCell>
                    <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>{r.actorRole ? roleLabel(r.actorRole) : "-"}</TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontFamily: "monospace", fontSize: 13, overflowWrap: "anywhere", whiteSpace: { md: "nowrap" } }}>{r.action}</Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "block", sm: "none" } }}>{actorName(r)}</Typography>
                    </TableCell>
                    <TableCell sx={{ display: { xs: "none", lg: "table-cell" } }}>
                      {r.entityType || "-"}
                      {r.entityId && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", fontFamily: "monospace" }}>
                          {String(r.entityId).slice(-8)}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>{clinicLabel(r) || "-"}</TableCell>
                    <TableCell><OutcomeChip outcome={r.outcome} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={total}
            page={Math.min(page, Math.max(0, Math.ceil(total / limit) - 1))}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={limit}
            onRowsPerPageChange={(e) => { setLimit(parseInt(e.target.value, 10)); setPage(0); }}
            rowsPerPageOptions={[25, 50, 100]}
            labelRowsPerPage="Rows"
          />
        </Card>
      ) : null}

      <AuditDetailsDrawer row={selected} clinicName={selected ? clinicLabel(selected) : ""} onClose={() => setSelected(null)} />
    </Box>
  );
}
