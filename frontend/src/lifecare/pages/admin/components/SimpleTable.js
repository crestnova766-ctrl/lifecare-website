import React from "react";
import Card from "@mui/material/Card";
import IconButton from "@mui/material/IconButton";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import { idOf } from "./formUtils";

// Columns: [{ key, label, render(row), hideBelow: "sm"|"md"|"lg", align, sx }]. Optional edit action per row.
export default function SimpleTable({ columns, rows, onEdit, editLabel = (r) => `Edit ${r.name || r.code || ""}`, ariaLabel }) {
  const cellSx = (c) => ({
    ...(c.hideBelow ? { display: { xs: "none", [c.hideBelow]: "table-cell" } } : {}),
    ...(c.sx || {}),
  });
  return (
    <Card variant="outlined">
      <TableContainer sx={{ maxWidth: "100%", overflowX: "auto" }}>
        <Table size="small" aria-label={ariaLabel} sx={{ "& td, & th": { px: { xs: 1, sm: 2 } } }}>
          <TableHead>
            <TableRow>
              {columns.map((c) => (
                <TableCell key={c.key} align={c.align} sx={cellSx(c)}>{c.label}</TableCell>
              ))}
              {onEdit && <TableCell align="right">Actions</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={idOf(r)} hover>
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.align} sx={cellSx(c)}>
                    {c.render ? c.render(r) : r[c.key] ?? "-"}
                  </TableCell>
                ))}
                {onEdit && (
                  <TableCell align="right">
                    <Tooltip title="Edit">
                      <IconButton size="small" aria-label={editLabel(r)} onClick={() => onEdit(r)}>
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  );
}
