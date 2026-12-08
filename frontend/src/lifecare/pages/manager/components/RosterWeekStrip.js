// Visual Mon..Sun strip of the provider's roster blocks with breaks shaded.
import Box from "@mui/material/Box";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import { WEEKDAYS, fromMin, toMin } from "./RosterUtils";
import { CHART_COLORS, ymdLocal } from "./OpsShared";

const HEIGHT = 260;

export default function RosterWeekStrip({ rosters, exceptionsByWeekday }) {
  const today = ymdLocal(new Date());
  const relevant = (Array.isArray(rosters) ? rosters : []).filter((r) => {
    if (r.isActive === false) return false;
    const to = r.effectiveTo ? ymdLocal(r.effectiveTo) : "";
    return !to || to >= today;
  });

  let minH = 8;
  let maxH = 18;
  relevant.forEach((r) => {
    const s = toMin(r.start);
    const e = toMin(r.end);
    if (!Number.isNaN(s)) minH = Math.min(minH, Math.floor(s / 60));
    if (!Number.isNaN(e)) maxH = Math.max(maxH, Math.ceil(e / 60));
  });
  const startMin = minH * 60;
  const span = Math.max(60, (maxH - minH) * 60);
  const pct = (m) => `${((m - startMin) / span) * 100}%`;
  const hPct = (a, b) => `${((b - a) / span) * 100}%`;
  const hours = [];
  for (let h = minH; h <= maxH; h += 1) hours.push(h);

  const summary = WEEKDAYS.map((w) => {
    const blocks = relevant.filter((r) => Number(r.weekday) === w.value);
    return blocks.length ? `${w.label} ${blocks.map((b) => `${b.start}-${b.end}`).join(", ")}` : `${w.label} off`;
  }).join("; ");

  return (
    <Box sx={{ overflowX: "auto" }}>
      <Box
        role="img"
        aria-label={`Weekly roster: ${summary}.`}
        sx={{ display: "grid", gridTemplateColumns: "40px repeat(7, minmax(56px, 1fr))", minWidth: 460, gap: 0.5 }}
      >
        <Box />
        {WEEKDAYS.map((w) => (
          <Typography key={w.value} variant="caption" sx={{ textAlign: "center", fontWeight: 600 }}>
            {w.short}
          </Typography>
        ))}

        <Box sx={{ position: "relative", height: HEIGHT }}>
          {hours.map((h) => (
            <Typography
              key={h}
              variant="caption"
              color="text.secondary"
              sx={{ position: "absolute", top: pct(h * 60), right: 4, transform: "translateY(-50%)", fontSize: 10 }}
            >
              {String(h).padStart(2, "0")}:00
            </Typography>
          ))}
        </Box>

        {WEEKDAYS.map((w) => {
          const blocks = relevant.filter((r) => Number(r.weekday) === w.value);
          const lanes = Math.max(1, blocks.length);
          const exceptionNote = exceptionsByWeekday?.[w.value];
          return (
            <Box
              key={w.value}
              sx={(theme) => ({
                position: "relative",
                height: HEIGHT,
                borderRadius: "14px",
                bgcolor: alpha(theme.palette.text.primary, 0.025),
                border: `1px solid ${theme.palette.divider}`,
                overflow: "hidden",
              })}
            >
              {hours.map((h) => (
                <Box
                  key={h}
                  sx={{ position: "absolute", left: 0, right: 0, top: pct(h * 60), borderTop: "1px dashed", borderColor: "divider" }}
                />
              ))}
              {!blocks.length ? (
                <Typography
                  variant="caption"
                  color="text.disabled"
                  sx={{ position: "absolute", top: "45%", width: "100%", textAlign: "center" }}
                >
                  Off
                </Typography>
              ) : null}
              {blocks.map((r, i) => {
                const s = toMin(r.start);
                const e = toMin(r.end);
                if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return null;
                const future = r.effectiveFrom && ymdLocal(r.effectiveFrom) > today;
                const tip = `${r.start}-${r.end}${
                  (r.breaks || []).length ? ` · breaks ${(r.breaks || []).map((b) => `${b.start}-${b.end}`).join(", ")}` : ""
                }${future ? ` · from ${ymdLocal(r.effectiveFrom)}` : ""}${r.effectiveTo ? ` · until ${ymdLocal(r.effectiveTo)}` : ""}`;
                return (
                  <Tooltip key={r._id || i} title={tip}>
                    <Box
                      sx={{
                        position: "absolute",
                        top: pct(s),
                        height: hPct(s, e),
                        left: `calc(${(i / lanes) * 100}% + 2px)`,
                        width: `calc(${100 / lanes}% - 4px)`,
                        bgcolor: alpha(CHART_COLORS.lightGreen, future ? 0.25 : 0.55),
                        border: `1px ${future ? "dashed" : "solid"} ${CHART_COLORS.green}`,
                        borderRadius: "10px",
                        overflow: "hidden",
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{ display: "block", px: 0.5, fontSize: 10, lineHeight: 1.3, fontWeight: 600, color: "#1B5E20" }}
                      >
                        {r.start}
                        <br />
                        {r.end}
                      </Typography>
                      {(r.breaks || []).map((b, bi) => {
                        const bs = toMin(b.start);
                        const be = toMin(b.end);
                        if (Number.isNaN(bs) || Number.isNaN(be) || be <= bs) return null;
                        return (
                          <Box
                            key={bi}
                            title={`${b.label || "Break"} ${fromMin(bs)}-${fromMin(be)}`}
                            sx={{
                              position: "absolute",
                              left: 0,
                              right: 0,
                              top: `${((bs - s) / (e - s)) * 100}%`,
                              height: `${((be - bs) / (e - s)) * 100}%`,
                              backgroundImage: `repeating-linear-gradient(45deg, ${alpha("#FFFFFF", 0.85)} 0 4px, ${alpha(
                                CHART_COLORS.green,
                                0.25
                              )} 4px 8px)`,
                            }}
                          />
                        );
                      })}
                    </Box>
                  </Tooltip>
                );
              })}
              {exceptionNote ? (
                <Box
                  sx={{
                    position: "absolute",
                    bottom: 0,
                    left: 0,
                    right: 0,
                    bgcolor: alpha(CHART_COLORS.amber, 0.9),
                    color: "#000",
                    fontSize: 10,
                    textAlign: "center",
                    py: 0.25,
                  }}
                >
                  {exceptionNote}
                </Box>
              ) : null}
            </Box>
          );
        })}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
        Solid blocks: current roster. Dashed blocks: starts later. Striped areas: breaks (no bookable slots).
      </Typography>
    </Box>
  );
}
