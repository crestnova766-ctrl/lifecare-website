import React from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import { StatusChip } from "../../../components";
import { fmtDateTime } from "../../../utils/format";

const REASON_LABELS = {
  flagged_for_reassignment: "Flagged for reassignment",
  rescheduled: "Rebooked by a reschedule",
};
// Reasons that only repeat the status change itself.
const SILENT_REASONS = ["booked", "checked_in", "attended", "seen", "no_show", "created"];

function actorText(e) {
  const name = e.actor?.name || e.actorName || "System";
  const role = e.actor?.role || e.actorRole;
  return role ? `${name} (${role})` : name;
}

/** Status history rendered as a vertical timeline. Props: events [] (oldest first). */
export default function AppointmentTimeline({ events = [], reasonLabel }) {
  const labelFor = (r) => REASON_LABELS[r] || (reasonLabel ? reasonLabel(r) : r);
  if (!events.length) {
    return (
      <Typography variant="body2" color="text.secondary">
        No status changes recorded yet.
      </Typography>
    );
  }
  return (
    <Box component="ol" aria-label="Status history" sx={{ listStyle: "none", m: 0, p: 0 }}>
      {events.map((e, i) => {
        const last = i === events.length - 1;
        const sameStatus = e.fromStatus && e.fromStatus === e.toStatus;
        return (
          <Box component="li" key={e._id || i} sx={{ display: "flex", gap: 2 }}>
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", pt: 0.75 }} aria-hidden>
              <Box
                sx={{
                  width: 12,
                  height: 12,
                  borderRadius: "50%",
                  bgcolor: last ? "primary.main" : "background.paper",
                  border: 2,
                  borderColor: "primary.main",
                  flexShrink: 0,
                }}
              />
              {!last && <Box sx={{ width: 2, flex: 1, bgcolor: "divider", my: 0.5, minHeight: 24 }} />}
            </Box>
            <Box sx={{ pb: last ? 0 : 2.5, minWidth: 0, flex: 1 }}>
              <Typography variant="caption" color="text.secondary">
                {fmtDateTime(e.occurredAt)}
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: "wrap", rowGap: 0.5, my: 0.5 }}>
                {e.fromStatus && !sameStatus ? (
                  <>
                    <StatusChip status={e.fromStatus} size="small" />
                    <ArrowForwardIcon fontSize="small" color="action" aria-label="to" />
                    <StatusChip status={e.toStatus} size="small" />
                  </>
                ) : sameStatus ? (
                  <>
                    <StatusChip status={e.toStatus} size="small" />
                    <Typography variant="body2">{REASON_LABELS[e.reason] || "Updated"}</Typography>
                  </>
                ) : (
                  <>
                    <Typography variant="body2">Created as</Typography>
                    <StatusChip status={e.toStatus} size="small" />
                  </>
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary">
                By {actorText(e)}
              </Typography>
              {e.reason && !SILENT_REASONS.includes(e.reason) && !(sameStatus && REASON_LABELS[e.reason]) && (
                <Typography variant="body2" sx={{ mt: 0.25, overflowWrap: "anywhere" }}>
                  Reason: {labelFor(e.reason)}
                </Typography>
              )}
              {e.meta?.reassignmentReason && (
                <Typography variant="body2" sx={{ mt: 0.25, overflowWrap: "anywhere" }}>
                  {e.meta.reassignmentReason}
                </Typography>
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
