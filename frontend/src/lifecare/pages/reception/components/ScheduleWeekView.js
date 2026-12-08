// Week calendar: providers (rows) x days (columns) with compact appointment blocks.
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { addDays, dayLabel, hhmm, isActiveStatus, ymd } from "./f2utils";
import { blockSx, rostersFor } from "./scheduleUtils";

const MAX_BLOCKS = 6;
const NAME_COL = 140;
const DAY_COL = 132;

function Cell({ provider, day, appts, rosters, rostersKnown, onOpenDay }) {
  const theme = useTheme();
  const windows = rostersFor(rosters, provider._id, day);
  const sorted = [...appts].sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
  const active = sorted.filter((a) => isActiveStatus(a.status) || a.status === "no_show");
  return (
    <Box
      sx={{
        p: 0.75,
        borderLeft: 1,
        borderTop: 1,
        borderColor: "divider",
        bgcolor: rostersKnown && windows.length === 0 ? "action.hover" : "background.paper",
        minHeight: 96,
        minWidth: 0,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "baseline", gap: 0.5, mb: 0.5, minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ flexGrow: 1 }}>
          {windows.length ? windows.map((r) => `${r.start}-${r.end}`).join(", ") : rostersKnown ? "Off" : ""}
        </Typography>
        <Link
          component="button"
          type="button"
          variant="caption"
          onClick={() => onOpenDay(day, provider._id)}
          aria-label={`Open ${dayLabel(day)} for ${provider.displayName}`}
          sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
        >
          {active.length} booked
        </Link>
      </Box>
      {sorted.slice(0, MAX_BLOCKS).map((a) => (
        <ButtonBase
          key={a._id}
          component={RouterLink}
          to={`/appointments/${a._id}`}
          aria-label={`${hhmm(a.startAt)} ${a.patient?.refCode || ""} ${a.service?.name || ""} ${a.status}`}
          sx={{
            display: "block",
            width: "100%",
            textAlign: "left",
            borderRadius: "8px",
            px: 0.5,
            mb: 0.25,
            fontSize: 11,
            lineHeight: 1.4,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            ...blockSx(a, theme),
          }}
        >
          {hhmm(a.startAt)} {a.patient?.refCode || ""}
        </ButtonBase>
      ))}
      {sorted.length > MAX_BLOCKS && (
        <Link component="button" type="button" variant="caption" onClick={() => onOpenDay(day, provider._id)}>
          +{sorted.length - MAX_BLOCKS} more
        </Link>
      )}
    </Box>
  );
}

export default function ScheduleWeekView({ weekStart, providers, appointments, rosters, rostersKnown, onOpenDay }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const today = ymd();
  const byKey = new Map();
  appointments.forEach((a) => {
    const k = `${a.provider?._id}|${ymd(a.startAt)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(a);
  });

  return (
    <Box sx={{ overflowX: "auto", border: "1px solid", borderColor: "rgba(41, 45, 50, 0.08)", borderRadius: "16px", bgcolor: "background.paper" }}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `${NAME_COL}px repeat(7, minmax(${DAY_COL}px, 1fr))`,
          minWidth: NAME_COL + 7 * DAY_COL,
        }}
      >
        <Box sx={{ p: 1, position: "sticky", left: 0, zIndex: 2, bgcolor: "background.paper" }}>
          <Typography variant="caption" color="text.secondary">
            Provider
          </Typography>
        </Box>
        {days.map((d) => (
          <Box key={d} sx={{ p: 1, borderLeft: 1, borderColor: "divider", bgcolor: d === today ? "action.selected" : "transparent" }}>
            <Link component="button" type="button" variant="subtitle2" onClick={() => onOpenDay(d)} aria-label={`Open day view for ${dayLabel(d)}`}>
              {dayLabel(d)}
            </Link>
          </Box>
        ))}
        {providers.map((p) => (
          <Box key={p._id} sx={{ display: "contents" }}>
            <Box
              sx={{
                p: 1,
                borderTop: 1,
                borderColor: "divider",
                position: "sticky",
                left: 0,
                zIndex: 2,
                bgcolor: "background.paper",
                minWidth: 0,
              }}
            >
              <Typography variant="subtitle2" sx={{ wordBreak: "break-word" }}>
                {p.displayName || p.code}
              </Typography>
            </Box>
            {days.map((d) => (
              <Cell
                key={d}
                provider={p}
                day={d}
                appts={byKey.get(`${p._id}|${d}`) || []}
                rosters={rosters}
                rostersKnown={rostersKnown}
                onOpenDay={onOpenDay}
              />
            ))}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
