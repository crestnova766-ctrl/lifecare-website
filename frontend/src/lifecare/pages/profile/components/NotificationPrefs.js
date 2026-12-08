// Profile card (id="notifications"): per-event in-app / email switches for the signed-in user.
// GET/PUT /notifications/preferences. Mandatory security emails stay on and cannot be changed.
import React, { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import api from "../../../api/client";
import useAsync from "../../../hooks/useAsync";
import { ErrorAlert, LoadingBlock } from "../../../components";
import { tokens, darkPillSx, softCardSx, isNotAvailable } from "../../../components/notifications/notificationUtils";

function groupBy(events) {
  const groups = [];
  const map = new Map();
  events.forEach((ev) => {
    const name = ev.group || "Other";
    if (!map.has(name)) {
      const g = { name, events: [] };
      map.set(name, g);
      groups.push(g);
    }
    map.get(name).events.push(ev);
  });
  return groups;
}

const toState = (events) =>
  Object.fromEntries((events || []).map((ev) => [ev.event, { inApp: Boolean(ev.inApp), email: Boolean(ev.email || ev.emailMandatory) }]));

export default function NotificationPrefs({ sx }) {
  const req = useAsync(() => api.get("/notifications/preferences"), []);
  const events = useMemo(() => req.data?.data?.events || [], [req.data]);
  const original = useMemo(() => toState(events), [events]);
  const [prefs, setPrefs] = useState(original);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => setPrefs(original), [original]);

  const groups = useMemo(() => groupBy(events), [events]);
  const dirty = useMemo(
    () => events.some((ev) => {
      const a = prefs[ev.event];
      const b = original[ev.event];
      return a && b && (a.inApp !== b.inApp || a.email !== b.email);
    }),
    [events, prefs, original]
  );

  const set = (event, key) => (e) => {
    setSaved(false);
    const checked = e.target.checked;
    setPrefs((p) => ({ ...p, [event]: { ...p[event], [key]: checked } }));
  };

  const save = async () => {
    setError(null);
    setSaving(true);
    try {
      const body = { events: events.map((ev) => ({ event: ev.event, inApp: prefs[ev.event].inApp, email: prefs[ev.event].email })) };
      const res = await api.put("/notifications/preferences", body);
      if (res?.data) req.setData(res);
      else req.reload();
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const notReady = isNotAvailable(req.error);

  return (
    <Card id="notifications" sx={{ ...softCardSx, scrollMarginTop: 96, ...sx }}>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", mb: 0.5 }}>
          <Box
            aria-hidden="true"
            sx={{ width: 40, height: 40, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: tokens.accentSoft, color: tokens.accent }}
          >
            <NotificationsNoneRoundedIcon fontSize="small" />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 600, color: tokens.ink }}>
              Notification preferences
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Choose how you hear about events for your role. Security emails are always sent.
            </Typography>
          </Box>
        </Stack>

        <Box sx={{ mt: 2 }}>
          {req.loading && !req.data ? <LoadingBlock minHeight={120} label="Loading preferences..." /> : null}
          {notReady ? (
            <Alert severity="info" variant="outlined" sx={{ borderRadius: tokens.radiusSm }}>
              Notification preferences are not available yet. Try again in a moment.
            </Alert>
          ) : req.error ? (
            <ErrorAlert error={req.error} onRetry={req.reload} />
          ) : null}
          {error ? <ErrorAlert error={error} /> : null}

          {!req.loading && req.data && !events.length ? (
            <Typography variant="body2" color="text.secondary">
              No notifications are routed to your role at the moment.
            </Typography>
          ) : null}

          {groups.map((g, gi) => (
            <Box key={g.name} sx={{ mt: gi ? 2.5 : 0 }}>
              <Typography variant="overline" sx={{ color: tokens.inkSoft, letterSpacing: "0.08em" }}>
                {g.name}
              </Typography>
              <Box sx={{ borderRadius: tokens.radiusSm, bgcolor: tokens.surfaceMuted, px: { xs: 1.5, sm: 2 }, py: 0.5 }}>
                {g.events.map((ev, i) => {
                  const cur = prefs[ev.event] || { inApp: false, email: false };
                  const label = ev.label || ev.event;
                  return (
                    <Box key={ev.event}>
                      {i ? <Divider sx={{ borderColor: tokens.line }} /> : null}
                      <Box
                        sx={{
                          display: "flex",
                          flexDirection: { xs: "column", sm: "row" },
                          alignItems: { xs: "flex-start", sm: "center" },
                          gap: { xs: 0.5, sm: 2 },
                          py: 1.25,
                        }}
                      >
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography variant="body2" sx={{ fontWeight: 600, color: tokens.ink }}>{label}</Typography>
                          {ev.description ? (
                            <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                              {ev.description}
                            </Typography>
                          ) : null}
                        </Box>
                        <Stack direction="row" spacing={1} sx={{ flexShrink: 0, flexWrap: "wrap" }}>
                          <Tooltip
                            title={
                              ev.emailMandatory
                                ? "Account and security notices are always delivered"
                                : ev.inAppAvailable === false
                                  ? "Not available for your role"
                                  : ""
                            }
                          >
                            <FormControlLabel
                              control={
                                <Switch
                                  size="small"
                                  checked={Boolean(ev.emailMandatory || cur.inApp)}
                                  onChange={set(ev.event, "inApp")}
                                  disabled={Boolean(ev.emailMandatory) || ev.inAppAvailable === false || saving}
                                  slotProps={{ input: { "aria-label": `In-app notifications: ${label}` } }}
                                />
                              }
                              label={<Typography variant="body2">In-app</Typography>}
                              sx={{ mr: 1 }}
                            />
                          </Tooltip>
                          <Tooltip
                            title={
                              ev.emailMandatory
                                ? "Always sent: needed for account security"
                                : ev.emailAvailable === false
                                  ? "Email is turned off for your role by the administrator"
                                  : ""
                            }
                          >
                            <FormControlLabel
                              control={
                                <Switch
                                  size="small"
                                  checked={Boolean(ev.emailMandatory || cur.email)}
                                  onChange={set(ev.event, "email")}
                                  disabled={Boolean(ev.emailMandatory) || ev.emailAvailable === false || saving}
                                  slotProps={{ input: { "aria-label": `Email notifications: ${label}` } }}
                                />
                              }
                              label={
                                <Typography variant="body2">
                                  Email{ev.emailMandatory ? " (always sent)" : ""}
                                </Typography>
                              }
                              sx={{ mr: 0 }}
                            />
                          </Tooltip>
                        </Stack>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          ))}

          {events.length ? (
            <Stack direction="row" spacing={1} sx={{ mt: 2.5, alignItems: "center", flexWrap: "wrap", rowGap: 1 }}>
              <Button
                variant="contained"
                onClick={save}
                disabled={!dirty || saving}
                startIcon={saving ? <CircularProgress size={16} color="inherit" /> : null}
                sx={darkPillSx}
              >
                {saving ? "Saving..." : "Save preferences"}
              </Button>
              <Button onClick={() => { setPrefs(original); setSaved(false); }} disabled={!dirty || saving} sx={{ borderRadius: tokens.pill }}>
                Undo changes
              </Button>
              {saved && !dirty ? (
                <Typography variant="body2" color="success.main" role="status">
                  Preferences saved.
                </Typography>
              ) : null}
            </Stack>
          ) : null}
        </Box>
      </CardContent>
    </Card>
  );
}
