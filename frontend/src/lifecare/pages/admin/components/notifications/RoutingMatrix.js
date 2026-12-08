// "Routing by role": which roles get each event, in-app and/or by email. Admin only.
import React, { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import MailOutlineRoundedIcon from "@mui/icons-material/MailOutlineRounded";
import PersonOutlineRoundedIcon from "@mui/icons-material/PersonOutlineRounded";
import RestartAltRoundedIcon from "@mui/icons-material/RestartAltRounded";
import api from "../../../../api/client";
import { ConfirmDialog, ErrorAlert } from "../../../../components";
import { roleLabel } from "../formUtils";
import { tokens, darkPillSx, softCardSx } from "../../../../components/notifications/notificationUtils";
import { ROLES, groupEvents } from "./notifAdminUtils";

const clone = (rules) => JSON.parse(JSON.stringify(rules || {}));

function rulesFromEvents(events) {
  const out = {};
  (events || []).forEach((ev) => {
    out[ev.event] = {};
    ROLES.forEach((r) => {
      const rule = ev.rules ? ev.rules[r] : null;
      out[ev.event][r] = rule ? { inApp: Boolean(rule.inApp), email: Boolean(rule.email) } : null;
    });
  });
  return out;
}

function ChannelToggle({ on, kind, onToggle, eventLabel, role, isDefault }) {
  const Icon = kind === "email" ? MailOutlineRoundedIcon : NotificationsNoneRoundedIcon;
  const text = kind === "email" ? "Email" : "In-app";
  return (
    <Tooltip title={`${text} for ${roleLabel(role)}: ${on ? "on" : "off"}${isDefault ? "" : " (changed from default)"}`}>
      <Chip
        size="small"
        icon={<Icon fontSize="small" />}
        label={text}
        clickable
        onClick={onToggle}
        aria-pressed={on ? "true" : "false"}
        aria-label={`${text} notification for ${roleLabel(role)}: ${eventLabel}`}
        variant={on ? "filled" : "outlined"}
        sx={{
          borderRadius: tokens.pill,
          fontWeight: 500,
          justifyContent: "flex-start",
          minWidth: 82,
          ...(on
            ? { bgcolor: kind === "email" ? tokens.ink : tokens.accent, color: "#FFFFFF", "& .MuiChip-icon": { color: "#FFFFFF" },
                "&:hover": { bgcolor: kind === "email" ? "#1B1E22" : tokens.accent, filter: "brightness(0.95)" } }
            : { color: "text.secondary", borderColor: tokens.line, bgcolor: "background.paper" }),
          ...(isDefault ? {} : { outline: `2px dashed ${tokens.accent}`, outlineOffset: 1 }),
        }}
      />
    </Tooltip>
  );
}

export default function RoutingMatrix({ routing, onUpdated }) {
  const events = useMemo(() => routing?.events || [], [routing]);
  const original = useMemo(() => rulesFromEvents(events), [events]);
  const [rules, setRules] = useState(() => clone(original));
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setRules(clone(original));
  }, [original]);

  const groups = useMemo(() => groupEvents(events), [events]);

  const changed = useMemo(() => {
    let n = 0;
    Object.keys(rules).forEach((ev) =>
      ROLES.forEach((r) => {
        const a = rules[ev]?.[r];
        const b = original[ev]?.[r];
        if (a && b && (a.inApp !== b.inApp || a.email !== b.email)) n += 1;
      })
    );
    return n;
  }, [rules, original]);

  const toggle = (ev, role, kind) => {
    setSaved(false);
    setRules((prev) => {
      const next = clone(prev);
      if (!next[ev] || !next[ev][role]) return prev;
      next[ev][role][kind] = !next[ev][role][kind];
      return next;
    });
  };

  const isDefault = (ev, role, kind) => {
    const def = ev.defaults ? ev.defaults[role] : null;
    const cur = rules[ev.event]?.[role];
    if (!def || !cur) return true;
    return Boolean(def[kind]) === Boolean(cur[kind]);
  };

  const save = async () => {
    setError(null);
    setSaving(true);
    try {
      // Send only the events that changed, and only roles that can receive them (non-null defaults).
      const body = {};
      events.forEach((ev) => {
        const row = {};
        let differs = false;
        ROLES.forEach((r) => {
          const cur = rules[ev.event]?.[r];
          const orig = original[ev.event]?.[r];
          if (!cur || (ev.defaults && !ev.defaults[r])) return;
          row[r] = { inApp: cur.inApp, email: cur.email };
          if (!orig || orig.inApp !== cur.inApp || orig.email !== cur.email) differs = true;
        });
        if (differs) body[ev.event] = row;
      });
      const res = await api.put("/notifications/admin/routing", { rules: body });
      setSaved(true);
      onUpdated(res?.data);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setError(null);
    setResetting(true);
    try {
      const res = await api.post("/notifications/admin/routing/reset");
      setResetOpen(false);
      setSaved(true);
      onUpdated(res?.data);
    } catch (err) {
      setError(err);
      setResetOpen(false);
    } finally {
      setResetting(false);
    }
  };

  return (
    <Box>
      <Alert severity="info" variant="outlined" sx={{ mb: 2, borderRadius: tokens.radiusSm }}>
        Choose which roles receive each event in the app and by email. People are only notified about clinics they can
        access, and nobody is notified about their own action. Each user can still turn off optional emails in their profile.
        Dashed outlines mark settings that differ from the defaults.
      </Alert>
      {error ? <ErrorAlert error={error} /> : null}
      {saved && !changed ? (
        <Alert severity="success" sx={{ mb: 2, borderRadius: tokens.radiusSm }} role="status">
          Routing saved.
        </Alert>
      ) : null}

      <Card sx={{ ...softCardSx, overflow: "hidden" }}>
        <TableContainer sx={{ maxWidth: "100%", overflowX: "auto" }}>
          <Table size="small" aria-label="Notification routing by role" sx={{ minWidth: 820 }}>
            <TableHead>
              <TableRow>
                <TableCell
                  sx={{ position: "sticky", left: 0, zIndex: 2, bgcolor: "background.paper", minWidth: 220, fontWeight: 600 }}
                >
                  Event
                </TableCell>
                {ROLES.map((r) => (
                  <TableCell key={r} sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                    {roleLabel(r)}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {groups.map((g) => (
                <React.Fragment key={g.name}>
                  <TableRow>
                    <TableCell
                      colSpan={ROLES.length + 1}
                      sx={{ bgcolor: tokens.surfaceMuted, py: 1, borderBottom: `1px solid ${tokens.line}` }}
                    >
                      <Typography variant="overline" sx={{ color: tokens.inkSoft, letterSpacing: "0.08em" }}>
                        {g.name}
                      </Typography>
                    </TableCell>
                  </TableRow>
                  {g.events.map((ev) => (
                    <TableRow key={ev.event} hover>
                      <TableCell
                        component="th"
                        scope="row"
                        sx={{ position: "sticky", left: 0, zIndex: 1, bgcolor: "background.paper", verticalAlign: "top", py: 1.5 }}
                      >
                        <Typography variant="body2" sx={{ fontWeight: 600, color: tokens.ink }}>
                          {ev.label || ev.event}
                        </Typography>
                        {ev.description ? (
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block", maxWidth: 280 }}>
                            {ev.description}
                          </Typography>
                        ) : null}
                        {ev.direct ? (
                          <Chip
                            size="small"
                            icon={<PersonOutlineRoundedIcon fontSize="small" />}
                            label="Sent to the account owner"
                            variant="outlined"
                            sx={{ mt: 0.75, borderRadius: tokens.pill, borderColor: tokens.line }}
                          />
                        ) : null}
                      </TableCell>
                      {ROLES.map((r) => {
                        const cell = rules[ev.event]?.[r];
                        if (!cell) {
                          return (
                            <TableCell key={r} sx={{ color: "text.disabled", verticalAlign: "top", py: 1.5 }}>
                              <span aria-label={`Not applicable to ${roleLabel(r)}`}>—</span>
                            </TableCell>
                          );
                        }
                        return (
                          <TableCell key={r} sx={{ verticalAlign: "top", py: 1.5 }}>
                            <Stack spacing={0.75} sx={{ alignItems: "flex-start" }}>
                              <ChannelToggle
                                kind="inApp"
                                role={r}
                                on={cell.inApp}
                                eventLabel={ev.label || ev.event}
                                isDefault={isDefault(ev, r, "inApp")}
                                onToggle={() => toggle(ev.event, r, "inApp")}
                              />
                              <ChannelToggle
                                kind="email"
                                role={r}
                                on={cell.email}
                                eventLabel={ev.label || ev.event}
                                isDefault={isDefault(ev, r, "email")}
                                onToggle={() => toggle(ev.event, r, "email")}
                              />
                            </Stack>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </React.Fragment>
              ))}
            </TableBody>
          </Table>
        </TableContainer>

        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            gap: 1,
            alignItems: "center",
            justifyContent: "space-between",
            px: 2.5,
            py: 2,
            borderTop: `1px solid ${tokens.line}`,
          }}
        >
          <Typography variant="body2" color="text.secondary" role="status">
            {changed ? `${changed} unsaved change${changed === 1 ? "" : "s"}` : "No unsaved changes"}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
            <Button
              onClick={() => setResetOpen(true)}
              startIcon={<RestartAltRoundedIcon />}
              disabled={saving || resetting}
              sx={{ borderRadius: tokens.pill }}
            >
              Reset to defaults
            </Button>
            <Button
              onClick={() => { setRules(clone(original)); setSaved(false); }}
              disabled={!changed || saving}
              sx={{ borderRadius: tokens.pill }}
            >
              Discard changes
            </Button>
            <Button
              variant="contained"
              onClick={save}
              disabled={!changed || saving}
              startIcon={saving ? <CircularProgress size={16} color="inherit" /> : null}
              sx={darkPillSx}
            >
              {saving ? "Saving..." : "Save routing"}
            </Button>
          </Stack>
        </Box>
      </Card>

      <ConfirmDialog
        open={resetOpen}
        title="Reset routing to defaults?"
        message="Every role and channel goes back to the LifeCare defaults. Personal email preferences of users are kept."
        confirmText="Reset to defaults"
        onConfirm={reset}
        onClose={() => { if (!resetting) setResetOpen(false); }}
        busy={resetting}
      />
    </Box>
  );
}
