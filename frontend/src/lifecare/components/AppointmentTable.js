import React from "react";
import { useNavigate } from "react-router-dom";
import {
  Box,
  Chip,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import StatusChip from "./StatusChip";
import LoadingBlock from "./LoadingBlock";
import { fmtDate, fmtTimeRange, EMPTY } from "../utils/format";
import { alpha } from "@mui/material/styles";
import { brand } from "../theme";
import { useAuth } from "../auth/AuthContext";

export const APPOINTMENT_COLUMNS = ["date", "time", "patient", "clinic", "provider", "service", "status", "flags"];

const HEAD = {
  date: "Date",
  time: "Time",
  patient: "Patient",
  clinic: "Clinic",
  provider: "Provider",
  service: "Service",
  status: "Status",
  flags: "Flags",
};

function cell(row, key) {
  switch (key) {
    case "date":
      return fmtDate(row.startAt);
    case "time":
      return <Box sx={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{fmtTimeRange(row.startAt, row.endAt)}</Box>;
    case "patient":
      return row.patient ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
          <Box
            aria-hidden
            sx={{
              width: 36,
              height: 36,
              flexShrink: 0,
              borderRadius: "12px",
              display: "grid",
              placeItems: "center",
              fontSize: "0.8rem",
              fontWeight: 600,
              color: (row.service && row.service.color) || brand.accentDark,
              bgcolor: alpha((row.service && row.service.color) || brand.accent, 0.12),
            }}
          >
            {String(row.patient.alias || "?").trim().charAt(0).toUpperCase()}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>
              {row.patient.alias || EMPTY}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {row.patient.refCode || ""}
            </Typography>
          </Box>
        </Box>
      ) : (
        EMPTY
      );
    case "clinic":
      return (row.clinic && (row.clinic.name || row.clinic.code)) || EMPTY;
    case "provider":
      return (row.provider && (row.provider.displayName || row.provider.code)) || EMPTY;
    case "service":
      return row.service ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Box
            aria-hidden
            sx={{ width: 10, height: 10, borderRadius: "50%", flexShrink: 0, bgcolor: row.service.color || "primary.main" }}
          />
          <span>
            {row.service.name}
            {row.service.durationMin ? (
              <Typography component="span" variant="caption" color="text.secondary">
                {` · ${row.service.durationMin} min`}
              </Typography>
            ) : null}
          </span>
        </Box>
      ) : (
        EMPTY
      );
    case "status":
      return <StatusChip status={row.status} />;
    case "flags":
      return (
        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap" }}>
          {row.needsReassignment ? (
            <Tooltip title={row.reassignmentReason || "Roster changed - needs reassignment"}>
              <Chip
                size="small"
                icon={<WarningAmberRoundedIcon />}
                label="Reassign"
                sx={{ bgcolor: "#FFF3D6", color: "#7A4A00", "& .MuiChip-icon": { color: "#7A4A00" } }}
              />
            </Tooltip>
          ) : null}
          {row.reminderCoverage ? (
            <Tooltip title="Reminder sent (demo, not really sent)">
              <NotificationsActiveOutlinedIcon fontSize="small" color="secondary" aria-label="Reminder sent" />
            </Tooltip>
          ) : null}
        </Box>
      );
    default:
      return null;
  }
}

// AppointmentTable({rows, onRowClick, hideColumns, dense, emptyMessage, loading})
export default function AppointmentTable({
  rows = [],
  onRowClick,
  hideColumns = [],
  dense = false,
  emptyMessage = "No appointments to show.",
  loading = false,
  sx,
}) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const columns = APPOINTMENT_COLUMNS.filter((c) => !hideColumns.includes(c));
  const canOpenDetail = user && user.role !== "Provider";
  const handleClick = onRowClick || (canOpenDetail ? (row) => navigate(`/appointments/${row._id}`) : null);
  const list = Array.isArray(rows) ? rows : [];

  return (
    <TableContainer component={Paper} sx={{ overflowX: "auto", borderRadius: `${brand.radius}px`, boxShadow: brand.cardShadow, ...sx }}>
      <Table size={dense ? "small" : "medium"} sx={{ minWidth: 560 }} aria-label="Appointments">
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c}>{HEAD[c]}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={columns.length}>
                <LoadingBlock minHeight={120} label="Loading appointments..." />
              </TableCell>
            </TableRow>
          ) : list.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns.length} sx={{ py: 4, textAlign: "center", color: "text.secondary" }}>
                {emptyMessage}
              </TableCell>
            </TableRow>
          ) : (
            list.map((row) => (
              <TableRow
                key={row._id}
                hover
                onClick={handleClick ? () => handleClick(row) : undefined}
                onKeyDown={
                  handleClick
                    ? (e) => {
                        if (e.key === "Enter") handleClick(row);
                      }
                    : undefined
                }
                tabIndex={handleClick ? 0 : undefined}
                sx={{ cursor: handleClick ? "pointer" : "default" }}
              >
                {columns.map((c) => (
                  <TableCell key={c}>{cell(row, c)}</TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export { AppointmentTable };
