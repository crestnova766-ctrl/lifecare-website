// "Email log": every staff email and simulated patient message, with status summary, filters and paging.
import React, { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TablePagination from "@mui/material/TablePagination";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import SearchIcon from "@mui/icons-material/Search";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import MailOutlineRoundedIcon from "@mui/icons-material/MailOutlineRounded";
import api from "../../../../api/client";
import useAsync from "../../../../hooks/useAsync";
import { EmptyState, ErrorAlert, LoadingBlock } from "../../../../components";
import { tokens, softCardSx, rowsOf } from "../../../../components/notifications/notificationUtils";
import { EMAIL_STATUS, EMAIL_STATUS_KEYS, statusMeta, AUDIENCE_LABELS, fmtWhen } from "./notifAdminUtils";
import EmailMessageDrawer from "./EmailMessageDrawer";

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const filterSx = { "& .MuiOutlinedInput-root": { borderRadius: tokens.pill, bgcolor: "background.paper" } };

export default function EmailLogPanel({ events = [], refreshKey = 0 }) {
  const [status, setStatus] = useState("");
  const [audience, setAudience] = useState("");
  const [event, setEvent] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [openId, setOpenId] = useState(null);
  const dq = useDebounced(q.trim());

  const eventLabels = useMemo(() => Object.fromEntries((events || []).map((e) => [e.event, e.label || e.event])), [events]);

  useEffect(() => {
    setPage(0);
  }, [status, audience, event, dq]);

  const log = useAsync(
    () =>
      api.get("/notifications/admin/emails", {
        status: status || undefined,
        audience: audience || undefined,
        event: event || undefined,
        q: dq || undefined,
        page: page + 1,
        limit: rowsPerPage,
      }),
    [status, audience, event, dq, page, rowsPerPage, refreshKey]
  );

  const rows = rowsOf(log.data);
  const total = Number(log.data?.total ?? rows.length) || 0;
  const summary = log.data?.summary || {};
  const filtersOn = Boolean(status || audience || event || dq);

  const clear = () => {
    setStatus("");
    setAudience("");
    setEvent("");
    setQ("");
  };

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1, mb: 2, alignItems: "center" }} role="group" aria-label="Filter by status">
        <Chip
          label="All"
          clickable
          onClick={() => setStatus("")}
          variant={status ? "outlined" : "filled"}
          aria-pressed={status ? "false" : "true"}
          sx={{ borderRadius: tokens.pill, fontWeight: 600, ...(status ? { bgcolor: "background.paper" } : { bgcolor: tokens.ink, color: "#FFFFFF", "&:hover": { bgcolor: "#1B1E22" } }) }}
        />
        {EMAIL_STATUS_KEYS.map((s) => {
          const meta = EMAIL_STATUS[s];
          const count = Number(summary[s] || 0);
          const active = status === s;
          return (
            <Tooltip key={s} title={meta.help}>
              <Chip
                label={`${meta.label} ${count}`}
                clickable
                color={meta.color}
                variant={active ? "filled" : "outlined"}
                onClick={() => setStatus(active ? "" : s)}
                aria-pressed={active ? "true" : "false"}
                sx={{ borderRadius: tokens.pill, fontWeight: 500, ...(active ? {} : { bgcolor: "background.paper" }) }}
              />
            </Tooltip>
          );
        })}
        <Box sx={{ flex: 1 }} />
        <Button startIcon={<RefreshRoundedIcon />} onClick={log.reload} sx={{ borderRadius: tokens.pill }}>
          Refresh
        </Button>
      </Stack>

      <Box sx={{ display: "grid", gap: 1.5, mb: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "2fr 1fr 1fr 1.4fr" } }}>
        <TextField
          size="small"
          label="Search"
          placeholder="Recipient or subject"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          sx={filterSx}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={filterSx}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">All statuses</MenuItem>
          {EMAIL_STATUS_KEYS.map((s) => <MenuItem key={s} value={s}>{EMAIL_STATUS[s].label}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Audience" value={audience} onChange={(e) => setAudience(e.target.value)} sx={filterSx}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">Staff and patients</MenuItem>
          <MenuItem value="staff">Staff</MenuItem>
          <MenuItem value="patient">Patients (simulated)</MenuItem>
        </TextField>
        <TextField select size="small" label="Event" value={event} onChange={(e) => setEvent(e.target.value)} sx={filterSx}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">All events</MenuItem>
          {(events || []).map((ev) => <MenuItem key={ev.event} value={ev.event}>{ev.label || ev.event}</MenuItem>)}
        </TextField>
      </Box>

      {log.error ? <ErrorAlert error={log.error} onRetry={log.reload} /> : null}

      {log.loading && !log.data ? (
        <LoadingBlock label="Loading email log..." />
      ) : rows.length === 0 && !log.error ? (
        <EmptyState
          icon={MailOutlineRoundedIcon}
          title={filtersOn ? "No emails match these filters" : "No emails yet"}
          message={filtersOn ? "Try different filters." : "Welcome emails, booking notices and test emails will be listed here."}
          action={filtersOn ? <Button onClick={clear}>Clear filters</Button> : null}
          sx={{ border: "none", ...softCardSx }}
        />
      ) : rows.length ? (
        <Card sx={{ ...softCardSx, overflow: "hidden" }}>
          <TableContainer sx={{ maxWidth: "100%", overflowX: "auto" }}>
            <Table size="small" aria-label="Email log" sx={{ "& td, & th": { px: { xs: 1, sm: 2 } } }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>Created</TableCell>
                  <TableCell>Recipient</TableCell>
                  <TableCell>Subject</TableCell>
                  <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>Audience</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right" sx={{ display: { xs: "none", sm: "table-cell" } }}>Attempts</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => {
                  const meta = statusMeta(r.status);
                  return (
                    <TableRow
                      key={r._id}
                      hover
                      tabIndex={0}
                      onClick={() => setOpenId(r._id)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenId(r._id); } }}
                      aria-label={`Open email: ${r.subject || "no subject"} to ${r.to || "no address"}`}
                      sx={{ cursor: "pointer" }}
                    >
                      <TableCell sx={{ whiteSpace: "nowrap", color: "text.secondary" }}>{fmtWhen(r.createdAt)}</TableCell>
                      <TableCell sx={{ maxWidth: 220, overflowWrap: "anywhere" }}>{r.to || "No address"}</TableCell>
                      <TableCell sx={{ minWidth: 180 }}>
                        <Typography variant="body2" sx={{ fontWeight: 500, color: tokens.ink }}>{r.subject || "(no subject)"}</Typography>
                        <Typography variant="caption" color="text.secondary">{eventLabels[r.event] || r.event}</Typography>
                      </TableCell>
                      <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>
                        {AUDIENCE_LABELS[r.audience] || r.audience || "Staff"}
                      </TableCell>
                      <TableCell>
                        <Stack spacing={0.5} sx={{ alignItems: "flex-start" }}>
                          <Tooltip title={r.lastError || r.statusReason || meta.help}>
                            <Chip size="small" color={meta.color} label={meta.label} sx={{ borderRadius: tokens.pill }} />
                          </Tooltip>
                          {r.audience === "patient" ? (
                            <Chip size="small" variant="outlined" color="secondary" label="Simulated - never sent" sx={{ borderRadius: tokens.pill }} />
                          ) : null}
                        </Stack>
                      </TableCell>
                      <TableCell align="right" sx={{ display: { xs: "none", sm: "table-cell" } }}>{r.attempts ?? 0}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={total}
            page={Math.min(page, Math.max(0, Math.ceil(total / rowsPerPage) - 1))}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
            rowsPerPageOptions={[10, 25, 50, 100]}
            sx={{ borderTop: `1px solid ${tokens.line}` }}
          />
        </Card>
      ) : null}

      <EmailMessageDrawer
        id={openId}
        eventLabels={eventLabels}
        onClose={() => setOpenId(null)}
        onRetried={() => log.reload()}
      />
    </Box>
  );
}
