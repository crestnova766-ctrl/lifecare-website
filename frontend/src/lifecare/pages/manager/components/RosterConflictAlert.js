// Feedback after a roster / exception change: how many future appointments were flagged for reassignment.
import { Link as RouterLink } from "react-router-dom";
import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";

const MAX_LINKS = 12;

export default function RosterConflictAlert({ result, clinicId, onClose }) {
  if (!result) return null;
  const { action, flagged, appointmentIds, cleared } = result;
  const ids = appointmentIds || [];
  const clearedText = cleared
    ? ` ${cleared} previously flagged appointment${cleared === 1 ? " fits" : "s fit"} again and ${
        cleared === 1 ? "was" : "were"
      } unflagged.`
    : "";
  if (!flagged) {
    return (
      <Alert severity="success" onClose={onClose} sx={{ mb: 2 }}>
        {action || "Saved"}. No future appointments are affected.{clearedText}
      </Alert>
    );
  }
  return (
    <Alert
      severity="warning"
      onClose={onClose}
      sx={{ mb: 2 }}
      action={
        <Button
          color="inherit"
          size="small"
          component={RouterLink}
          to={`/reception${clinicId ? `?clinicId=${clinicId}` : ""}`}
        >
          Follow-ups
        </Button>
      }
    >
      <AlertTitle>{action || "Saved"}</AlertTitle>
      {flagged} future appointment{flagged === 1 ? "" : "s"} no longer fit{flagged === 1 ? "s" : ""} and{" "}
      {flagged === 1 ? "was" : "were"} flagged for reassignment (not deleted). Reschedule{" "}
      {flagged === 1 ? "it" : "them"} from the reception follow-ups list or the appointment page.{clearedText}
      {ids.length ? (
        <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
          {ids.slice(0, MAX_LINKS).map((id, i) => (
            <li key={id}>
              <Link component={RouterLink} to={`/appointments/${id}`} color="inherit">
                Flagged appointment {i + 1}
              </Link>
            </li>
          ))}
          {ids.length > MAX_LINKS ? <li>and {ids.length - MAX_LINKS} more</li> : null}
        </Box>
      ) : null}
    </Alert>
  );
}
