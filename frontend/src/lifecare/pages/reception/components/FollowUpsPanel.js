// Follow-ups for reception: appointments that need reassignment, likely no-shows, failed reminders.
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import { dateTimeLabel, hhmm } from "./f2utils";
import { reminderProblemLabel } from "../../../utils/format";
import { SoftCard } from "./frontdeskUi";

function Section({ title, items, tone, render, emptyText }) {
  return (
    <Box sx={{ py: 1.25 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, pb: 0.5 }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1, fontWeight: 600 }}>
          {title}
        </Typography>
        <Chip
          size="small"
          color={items.length ? tone : "default"}
          variant={items.length ? "filled" : "outlined"}
          label={items.length}
          sx={{ minWidth: 32, fontWeight: 600 }}
        />
      </Box>
      {items.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 0.5 }}>
          {emptyText}
        </Typography>
      ) : (
        <List dense disablePadding sx={{ mx: -1, "& .MuiListItemButton-root": { borderRadius: "12px", px: 1 } }}>
          {items.slice(0, 8).map((item) => render(item))}
        </List>
      )}
      {items.length > 8 && (
        <Typography variant="caption" color="text.secondary">
          and {items.length - 8} more
        </Typography>
      )}
    </Box>
  );
}

function apptLink(id) {
  return id ? { component: RouterLink, to: `/appointments/${id}` } : { disabled: true };
}

export default function FollowUpsPanel({ followUps }) {
  const needs = followUps?.needsReassignment || [];
  const noShows = followUps?.noShowSuggestions || [];
  const failed = followUps?.failedReminders || [];

  return (
    <SoftCard title="Follow-ups" subtitle="Appointments that need someone to act">
      <Section
        title="Need a new time"
        tone="warning"
        items={needs}
        emptyText="No appointments need rebooking."
        render={(a) => (
          <ListItemButton key={a._id} {...apptLink(a._id)}>
            <ListItemText
              primary={`${dateTimeLabel(a.startAt)} · ${a.patient?.refCode || ""} ${a.patient?.alias || ""}`}
              secondary={a.reassignmentReason || `${a.provider?.displayName || "Provider"} is no longer available`}
            />
          </ListItemButton>
        )}
      />
      <Divider />
      <Section
        title="Possible no-shows"
        tone="error"
        items={noShows}
        emptyText="Everyone due so far has arrived."
        render={(a) => (
          <ListItemButton key={a._id} {...apptLink(a._id)}>
            <ListItemText
              primary={`${hhmm(a.startAt)} · ${a.patient?.refCode || ""} ${a.patient?.alias || ""}`}
              secondary={`Not arrived yet · ${a.provider?.displayName || ""}`}
            />
          </ListItemButton>
        )}
      />
      <Divider />
      <Section
        title="Failed reminders"
        tone="error"
        items={failed}
        emptyText="No failed reminders."
        render={(r) => (
          <ListItemButton key={r._id} {...apptLink(r.appointment?._id || r.appointmentId)}>
            <ListItemText
              primary={`${r.patient?.refCode || ""} ${r.patient?.alias || ""} · ${r.appointment?.refCode || "appointment"}`}
              secondary={`${reminderProblemLabel(r.failureReason) || "Failed"} · was due ${dateTimeLabel(r.scheduledFor)}`}
            />
          </ListItemButton>
        )}
      />
    </SoftCard>
  );
}
