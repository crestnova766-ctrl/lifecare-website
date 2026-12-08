// Compact appointment list used on the operations dashboard (follow-ups, cancellations, upcoming).
// UI refresh: rounded time tile on the left, patient + service in the middle, status chip on the right.
import { useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { StatusChip } from "../../../components";
import { chartColors } from "../../../components/charts";
import { fmtDate, fmtTime } from "../../../utils/format";

function describe(a) {
  const who = [a?.patient?.refCode, a?.patient?.alias].filter(Boolean).join(" · ");
  const what = [a?.service?.name, a?.provider?.displayName].filter(Boolean).join(" with ");
  return { who: who || "Patient", what };
}

function TimeTile({ startAt, showDate, color }) {
  const c = color || chartColors.accent;
  return (
    <Box
      aria-hidden="true"
      sx={{
        minWidth: showDate ? 64 : 58,
        px: 1,
        py: 0.75,
        borderRadius: "14px",
        bgcolor: alpha(c, 0.1),
        color: chartColors.ink,
        textAlign: "center",
        flexShrink: 0,
      }}
    >
      {showDate ? (
        <Typography variant="caption" component="p" sx={{ color: "text.secondary", lineHeight: 1.2 }}>
          {fmtDate(startAt)}
        </Typography>
      ) : null}
      <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
        {fmtTime(startAt)}
      </Typography>
    </Box>
  );
}

export default function OpsAppointmentList({ items, emptyText, extra, showDate, dense = true, limit }) {
  const [expanded, setExpanded] = useState(false);
  const all = Array.isArray(items) ? items : [];
  const capped = !!limit && !expanded && all.length > limit;
  const rows = capped ? all.slice(0, limit) : all;
  if (!all.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
        {emptyText || "Nothing to show."}
      </Typography>
    );
  }
  return (
    <>
      <Stack component="ul" sx={{ listStyle: "none", m: 0, p: 0, gap: dense ? 0.25 : 0.75 }}>
        {rows.map((a) => {
          const { who, what } = describe(a);
          const extraText = extra ? extra(a) : "";
          const when = a?.startAt ? `${showDate ? `${fmtDate(a.startAt)} ` : ""}${fmtTime(a.startAt)}` : "";
          return (
            <Box component="li" key={a._id}>
              <ListItemButton
                component={RouterLink}
                to={`/appointments/${a._id}`}
                aria-label={[when, who, what, a?.status].filter(Boolean).join(", ")}
                sx={{ borderRadius: "16px", alignItems: "center", gap: 1.5, px: 1, py: dense ? 0.75 : 1 }}
              >
                {a?.startAt ? <TimeTile startAt={a.startAt} showDate={showDate} color={a?.service?.color} /> : null}
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: 500, color: chartColors.ink, wordBreak: "break-word" }}>
                    {who}
                  </Typography>
                  {what || extraText ? (
                    <Typography variant="caption" color="text.secondary" component="p" sx={{ wordBreak: "break-word" }}>
                      {[what, extraText].filter(Boolean).join(" · ")}
                    </Typography>
                  ) : null}
                </Box>
                {a?.status ? (
                  <Box sx={{ flexShrink: 0 }}>
                    <StatusChip status={a.status} />
                  </Box>
                ) : null}
              </ListItemButton>
            </Box>
          );
        })}
      </Stack>
      {limit && all.length > limit ? (
        <Button size="small" variant="text" onClick={() => setExpanded((v) => !v)} sx={{ mt: 0.5 }}>
          {expanded ? "Show fewer" : `Show all ${all.length}`}
        </Button>
      ) : null}
    </>
  );
}
