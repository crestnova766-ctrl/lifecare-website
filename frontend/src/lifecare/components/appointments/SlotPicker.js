import React from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import Stack from "@mui/material/Stack";
import Alert from "@mui/material/Alert";
import CircularProgress from "@mui/material/CircularProgress";
import { groupSlotsByProvider, localHHMM } from "./apptUtils";

/**
 * Free-slot grid grouped by provider.
 * Props: slots [{providerId, providerName, startAt, endAt}], selected (slot|null), onSelect(slot),
 * loading, emptyMessage, emptyAction (node), maxHeight.
 */
export default function SlotPicker({ slots, selected, onSelect, loading, emptyMessage, emptyAction, maxHeight }) {
  if (loading) {
    return (
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 2 }} role="status">
        <CircularProgress size={20} />
        <Typography variant="body2" color="text.secondary">Loading free slots...</Typography>
      </Stack>
    );
  }
  const groups = groupSlotsByProvider(slots || []);
  if (!groups.length) {
    return (
      <Alert severity="info" action={emptyAction} sx={{ alignItems: "center", flexWrap: "wrap" }}>
        {emptyMessage || "No free slots for this selection."}
      </Alert>
    );
  }
  const isSelected = (s) =>
    selected && selected.startAt === s.startAt && String(selected.providerId) === String(s.providerId);

  return (
    <Stack spacing={2} sx={{ maxHeight: maxHeight || "none", overflowY: maxHeight ? "auto" : "visible", pr: maxHeight ? 1 : 0 }}>
      {groups.map((g) => (
        <Box key={g.providerId} role="group" aria-label={`Free slots for ${g.providerName}`}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            {g.providerName}{" "}
            <Typography component="span" variant="caption" color="text.secondary">
              ({g.slots.length} free)
            </Typography>
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
            {g.slots.map((s) => {
              const sel = isSelected(s);
              const label = localHHMM(s.startAt);
              return (
                <Chip
                  key={`${g.providerId}-${s.startAt}`}
                  label={label}
                  clickable
                  color={sel ? "primary" : "default"}
                  variant={sel ? "filled" : "outlined"}
                  onClick={() => onSelect && onSelect(s)}
                  aria-pressed={sel}
                  aria-label={`${g.providerName} at ${label}`}
                  sx={{ minWidth: 72, fontVariantNumeric: "tabular-nums" }}
                />
              );
            })}
          </Box>
        </Box>
      ))}
    </Stack>
  );
}
