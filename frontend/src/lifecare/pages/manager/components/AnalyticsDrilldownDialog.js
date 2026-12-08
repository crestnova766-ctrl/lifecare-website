import React, { useEffect, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Button from "@mui/material/Button";
import Table from "@mui/material/Table";
import TableHead from "@mui/material/TableHead";
import TableBody from "@mui/material/TableBody";
import TableRow from "@mui/material/TableRow";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TablePagination from "@mui/material/TablePagination";
import Typography from "@mui/material/Typography";
import Link from "@mui/material/Link";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import api from "../../../api/client";
import { StatusChip, ErrorAlert, LoadingBlock, EmptyState } from "../../../components";
import { fmtDateTime } from "../../../utils/format";
import { listOf } from "./AnalyticsHelpers";

const DRILL_TEXT = {
  no_show: "No-show appointments (no-show rate numerator)",
  cancelled: "Cancelled and late-cancelled appointments (cancellation rate numerator)",
  late_cancelled: "Late-cancelled appointments",
  attended: "Attended appointments",
  all: "All appointments in the filtered period (including rescheduled ones, which KPIs exclude)",
};

/** Paged drill-down list for a KPI. `query` = the active analytics filters. */
export default function AnalyticsDrilldownDialog({ open, meta, query, onClose }) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(10);
  const [state, setState] = useState({ rows: [], total: 0, loading: false, error: null });
  const kpi = meta?.drill || "all";
  const queryKey = JSON.stringify(query || {});

  useEffect(() => {
    setPage(0);
  }, [kpi, queryKey]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .get("/analytics/drilldown", { ...(query || {}), kpi, page: page + 1, limit })
      .then((res) => {
        if (!alive) return;
        const rows = listOf(res);
        setState({ rows, total: typeof res?.total === "number" ? res.total : rows.length, loading: false, error: null });
      })
      .catch((error) => alive && setState({ rows: [], total: 0, loading: false, error }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kpi, queryKey, page, limit]);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="lg" fullScreen={fullScreen} aria-labelledby="drilldown-title">
      <DialogTitle id="drilldown-title">{meta ? `${meta.label}: drill-down` : "Drill-down"}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {DRILL_TEXT[kpi] || DRILL_TEXT.all}. Select a reference to open the appointment.
        </Typography>
        {state.error && <ErrorAlert error={state.error} />}
        {state.loading && !state.rows.length ? (
          <LoadingBlock />
        ) : !state.error && !state.rows.length ? (
          <EmptyState title="No matching appointments" message="No appointments match this KPI and the current filters." />
        ) : (
          <TableContainer sx={{ maxWidth: "100%", overflowX: "auto", position: "relative" }}>
            <Table size="small" sx={{ minWidth: 760 }} aria-label={`${meta?.label || "KPI"} appointments`}>
              <TableHead>
                <TableRow>
                  <TableCell>Reference</TableCell>
                  <TableCell>Start</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Clinic</TableCell>
                  <TableCell>Service</TableCell>
                  <TableCell>Provider</TableCell>
                  <TableCell>Patient</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {state.rows.map((a) => (
                  <TableRow key={a._id} hover>
                    <TableCell>
                      <Link component={RouterLink} to={`/appointments/${a._id}`} underline="hover">
                        {a.refCode || "Open"}
                      </Link>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: "nowrap" }}>{a.startAt ? fmtDateTime(a.startAt) : ""}</TableCell>
                    <TableCell>
                      <StatusChip status={a.status} />
                    </TableCell>
                    <TableCell>{a.clinic?.name || a.clinic?.code || ""}</TableCell>
                    <TableCell>{a.service?.name || ""}</TableCell>
                    <TableCell>{a.provider?.displayName || ""}</TableCell>
                    <TableCell>{[a.patient?.refCode, a.patient?.alias].filter(Boolean).join(" - ")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        <TablePagination
          component="div"
          count={state.total}
          page={Math.min(page, Math.max(0, Math.ceil(state.total / limit) - 1))}
          onPageChange={(_, p) => setPage(p)}
          rowsPerPage={limit}
          onRowsPerPageChange={(e) => {
            setLimit(parseInt(e.target.value, 10));
            setPage(0);
          }}
          rowsPerPageOptions={[10, 25, 50]}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
