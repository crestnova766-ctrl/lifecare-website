import React from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import { visuallyHidden } from "@mui/utils";
import Typography from "@mui/material/Typography";
import Table from "@mui/material/Table";
import TableHead from "@mui/material/TableHead";
import TableBody from "@mui/material/TableBody";
import TableRow from "@mui/material/TableRow";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import Button from "@mui/material/Button";
import { EmptyState, ErrorAlert, LoadingBlock } from "../../../components";
import { fmtDateTime } from "../../../utils/format";
import { clinicLabel, fmtYmd, idOf } from "./AnalyticsHelpers";
import { summariseAssumptions } from "./ScenarioResults";

/** Saved scenarios with their assumptions and baseline period (traceable comparisons). */
export default function ScenarioSavedList({ rows, loading, error, onRetry, onView, services, clinics, selectedId }) {
  const clinicName = (s) => {
    if (s.clinic) return clinicLabel(s.clinic);
    if (!s.clinicId) return "All clinics in scope";
    return clinicLabel(clinics.find((c) => idOf(c) === idOf(s.clinicId))) || "Clinic";
  };
  return (
    <Paper elevation={1} sx={{ mt: 2.5, borderRadius: "22px", overflow: "hidden" }} component="section" aria-labelledby="saved-scenarios-title">
      <Typography id="saved-scenarios-title" variant="h6" component="h2" sx={{ px: { xs: 2, sm: 2.75 }, pt: 2.5, pb: 1, fontWeight: 500, fontSize: "1.2rem" }}>
        Saved scenarios
      </Typography>
      {error && <ErrorAlert error={error} onRetry={onRetry} />}
      {loading && !rows.length ? (
        <LoadingBlock />
      ) : !rows.length ? (
        <EmptyState compact sx={{ m: 2, mt: 0 }} title="No saved scenarios yet" message="Preview a scenario, give it a name and save it to keep a traceable comparison." />
      ) : (
        <TableContainer sx={{ overflowX: "auto", position: "relative" }}>
          <Table size="small" aria-label="Saved scenarios" sx={{ minWidth: 760 }}>
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>Clinic</TableCell>
                <TableCell>Baseline period</TableCell>
                <TableCell>Assumptions</TableCell>
                <TableCell>Created</TableCell>
                <TableCell align="right">
                  <Box component="span" sx={visuallyHidden}>
                    Actions
                  </Box>
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s._id} hover selected={selectedId === s._id}>
                  <TableCell sx={{ fontWeight: 600 }}>{s.name}</TableCell>
                  <TableCell>{clinicName(s)}</TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>
                    {fmtYmd(s.baselineFrom)} to {fmtYmd(s.baselineTo)}
                  </TableCell>
                  <TableCell sx={{ minWidth: 220 }}>
                    <Typography variant="body2">{summariseAssumptions(s.assumptions, services, s.baseline?.assumptions)}</Typography>
                  </TableCell>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>
                    <Typography variant="body2">{s.createdBy?.name || "Unknown user"}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {s.createdAt ? fmtDateTime(s.createdAt) : ""}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Button size="small" onClick={() => onView(s)} aria-label={`View results of ${s.name}`}>
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Paper>
  );
}
