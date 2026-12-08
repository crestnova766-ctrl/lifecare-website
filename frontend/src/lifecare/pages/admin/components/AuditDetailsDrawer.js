import React from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import CloseIcon from "@mui/icons-material/Close";
import { fmtDateTime } from "../../../utils/format";
import { roleLabel } from "./formUtils";

export const OUTCOME_COLORS = { success: "success", denied: "error", failure: "warning" };

export function OutcomeChip({ outcome }) {
  const o = outcome || "success";
  return <Chip size="small" label={o.charAt(0).toUpperCase() + o.slice(1)} color={OUTCOME_COLORS[o] || "default"} variant={o === "success" ? "outlined" : "filled"} />;
}

export const actorName = (row) => row.actor?.name || row.actorName || row.actorEmail || row.actor?.email || (row.actorUserId ? "Unknown user" : "System / anonymous");

function Field({ label, children }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 1, py: 0.5 }}>
      <Typography component="dt" variant="body2" color="text.secondary">{label}</Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0, wordBreak: "break-word" }}>{children ?? "-"}</Typography>
    </Box>
  );
}

// Side panel with the full audit row and its JSON details.
export default function AuditDetailsDrawer({ row, clinicName, onClose }) {
  const json = row?.details !== undefined && row?.details !== null ? JSON.stringify(row.details, null, 2) : null;
  return (
    <Drawer anchor="right" open={Boolean(row)} onClose={onClose}
      // The theme styles Drawer paper as the green nav; reset it for this content panel.
      slotProps={{ paper: { sx: { width: { xs: "100%", sm: 480 }, maxWidth: "100%", bgcolor: "background.paper", backgroundImage: "none", color: "text.primary", borderTopLeftRadius: { sm: 24 }, borderBottomLeftRadius: { sm: 24 } } } }}>
      {row && (
        <Box sx={{ p: 2 }} role="region" aria-label="Audit event details">
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, mb: 1 }}>
            <Typography variant="h6" component="h2" sx={{ wordBreak: "break-all" }}>{row.action}</Typography>
            <IconButton aria-label="Close details" onClick={onClose}><CloseIcon /></IconButton>
          </Box>
          <OutcomeChip outcome={row.outcome} />
          <Divider sx={{ my: 2 }} />
          <Box component="dl" sx={{ m: 0 }}>
            <Field label="Time">{fmtDateTime(row.occurredAt || row.createdAt)}</Field>
            <Field label="Actor">{actorName(row)}</Field>
            {row.actorEmail && row.actorEmail !== actorName(row) && <Field label="Actor email">{row.actorEmail}</Field>}
            <Field label="Role">{row.actorRole ? roleLabel(row.actorRole) : "-"}</Field>
            <Field label="Entity">{[row.entityType, row.entityId].filter(Boolean).join(" ") || "-"}</Field>
            <Field label="Clinic">{clinicName || "-"}</Field>
            <Field label="IP address">{row.ip || "-"}</Field>
            <Field label="Event ID">{row._id}</Field>
          </Box>
          <Divider sx={{ my: 2 }} />
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Details</Typography>
          {json ? (
            <Box component="pre" tabIndex={0} aria-label="Details JSON"
              sx={{ m: 0, p: 1.75, bgcolor: "#F4F5F7", borderRadius: "14px", fontSize: 12, fontFamily: "monospace", overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {json}
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary">No additional details were recorded.</Typography>
          )}
        </Box>
      )}
    </Drawer>
  );
}
