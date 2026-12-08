// Drawer with one email from the log: details, sandboxed HTML preview, plain text, retry when failed.
import React, { useEffect, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";
import api from "../../../../api/client";
import { ErrorAlert, LoadingBlock } from "../../../../components";
import { tokens, darkPillSx } from "../../../../components/notifications/notificationUtils";
import { statusMeta, AUDIENCE_LABELS, fmtWhen } from "./notifAdminUtils";

function Row({ label, children }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 1, py: 0.5 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2" sx={{ wordBreak: "break-word" }}>{children}</Typography>
    </Box>
  );
}

export default function EmailMessageDrawer({ id, eventLabels = {}, onClose, onRetried }) {
  const [msg, setMsg] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [view, setView] = useState("preview");
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState(null);

  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    setMsg(null);
    setError(null);
    setRetryError(null);
    setView("preview");
    setLoading(true);
    api
      .get(`/notifications/admin/emails/${id}`)
      .then((res) => { if (live) setMsg(res?.data || null); })
      .catch((err) => { if (live) setError(err); })
      .finally(() => { if (live) setLoading(false); });
    return () => {
      live = false;
    };
  }, [id]);

  const retry = async () => {
    setRetryError(null);
    setRetrying(true);
    try {
      const res = await api.post(`/notifications/admin/emails/${id}/retry`);
      setMsg((m) => ({ ...(m || {}), ...(res?.data || {}) }));
      if (onRetried) onRetried(res?.data);
    } catch (err) {
      setRetryError(err);
    } finally {
      setRetrying(false);
    }
  };

  const meta = msg ? statusMeta(msg.status) : null;

  return (
    <Drawer
      anchor="right"
      open={Boolean(id)}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: { xs: "100%", sm: 560 }, maxWidth: "100%" } } }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 2.5, py: 2 }}>
        <Typography variant="h6" component="h2" sx={{ flex: 1, fontWeight: 600, color: tokens.ink }}>
          Email details
        </Typography>
        <IconButton onClick={onClose} aria-label="Close email details">
          <CloseRoundedIcon />
        </IconButton>
      </Box>
      <Divider />
      <Box sx={{ p: 2.5, overflowY: "auto", flex: 1 }}>
        {loading ? <LoadingBlock label="Loading email..." /> : null}
        {error ? <ErrorAlert error={error} /> : null}
        {msg ? (
          <>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, color: tokens.ink, wordBreak: "break-word" }}>
              {msg.subject || "(no subject)"}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 1, mb: 2, flexWrap: "wrap", rowGap: 1 }}>
              <Chip size="small" color={meta.color} label={meta.label} sx={{ borderRadius: tokens.pill }} />
              <Chip size="small" variant="outlined" label={AUDIENCE_LABELS[msg.audience] || msg.audience || "Staff"} sx={{ borderRadius: tokens.pill }} />
              {msg.audience === "patient" ? (
                <Chip size="small" color="secondary" variant="outlined" label="Demo only, never sent" sx={{ borderRadius: tokens.pill }} />
              ) : null}
            </Stack>

            <Box sx={{ p: 1.5, borderRadius: tokens.radiusSm, bgcolor: tokens.surfaceMuted, mb: 2 }}>
              <Row label="To">{msg.to || "No address"}</Row>
              {msg.deliveredTo && msg.deliveredTo !== msg.to ? <Row label="Actually sent to">{msg.deliveredTo} (all demo emails go here)</Row> : null}
              <Row label="Event">{eventLabels[msg.event] || msg.event || "-"}</Row>
              <Row label="Sending method">{msg.transport || "-"}</Row>
              <Row label="Created">{fmtWhen(msg.createdAt) || "-"}</Row>
              <Row label="Sent">{fmtWhen(msg.sentAt) || "-"}</Row>
              <Row label="Attempts">{msg.attempts ?? 0}</Row>
              {msg.statusReason ? <Row label="Reason">{msg.statusReason}</Row> : null}
              {msg.lastError ? <Row label="Last error">{msg.lastError}</Row> : null}
            </Box>
            {msg.redacted ? (
              <Alert severity="info" variant="outlined" sx={{ mb: 2, borderRadius: tokens.radiusSm }}>
                Sign-in and password links were removed from this copy after delivery, so the log cannot be used to take over an account.
              </Alert>
            ) : null}

            {msg.status === "failed" ? (
              <Box sx={{ mb: 2 }}>
                {retryError ? <ErrorAlert error={retryError} /> : null}
                <Button
                  variant="contained"
                  onClick={retry}
                  disabled={retrying}
                  startIcon={retrying ? <CircularProgress size={16} color="inherit" /> : <ReplayRoundedIcon />}
                  sx={darkPillSx}
                >
                  {retrying ? "Retrying..." : "Retry delivery"}
                </Button>
              </Box>
            ) : null}

            <Tabs value={view} onChange={(_, v) => setView(v)} aria-label="Email body view" sx={{ mb: 1.5 }}>
              <Tab value="preview" label="Preview" />
              <Tab value="text" label="Plain text" />
            </Tabs>
            {view === "preview" ? (
              msg.html ? (
                <Box
                  component="iframe"
                  title="Email preview"
                  sandbox=""
                  srcDoc={msg.html}
                  sx={{ width: "100%", height: 460, border: `1px solid ${tokens.line}`, borderRadius: tokens.radiusSm, bgcolor: "#FFFFFF" }}
                />
              ) : (
                <Alert severity="info" variant="outlined">This email has no HTML version.</Alert>
              )
            ) : (
              <Box
                component="pre"
                tabIndex={0}
                aria-label="Email plain text"
                sx={{
                  m: 0,
                  p: 2,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  borderRadius: tokens.radiusSm,
                  bgcolor: tokens.surfaceMuted,
                  fontSize: "0.82rem",
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                }}
              >
                {msg.text || "(empty)"}
              </Box>
            )}
          </>
        ) : null}
      </Box>
    </Drawer>
  );
}
