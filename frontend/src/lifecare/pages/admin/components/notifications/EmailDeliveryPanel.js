// "Email delivery": current transport, how to enable real email, and a test send. Admin only.
import React, { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import DnsOutlinedIcon from "@mui/icons-material/DnsOutlined";
import AlternateEmailRoundedIcon from "@mui/icons-material/AlternateEmailRounded";
import ForwardToInboxOutlinedIcon from "@mui/icons-material/ForwardToInboxOutlined";
import api from "../../../../api/client";
import { useAuth } from "../../../../auth/AuthContext";
import { ErrorAlert } from "../../../../components";
import { tokens, darkPillSx, softCardSx } from "../../../../components/notifications/notificationUtils";
import { ENV_EXAMPLE, TRANSPORT_LABELS, statusMeta } from "./notifAdminUtils";

function Fact({ icon, label, children }) {
  return (
    <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", minWidth: 0 }}>
      <Box
        aria-hidden="true"
        sx={{ width: 40, height: 40, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", bgcolor: tokens.surfaceMuted, color: tokens.ink }}
      >
        {icon}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" component="p">{label}</Typography>
        <Box sx={{ typography: "body2", fontWeight: 500, wordBreak: "break-word", color: tokens.ink }}>{children}</Box>
      </Box>
    </Box>
  );
}

const emailOk = (v) => !v || /^\S+@\S+\.\S+$/.test(v.trim());

export default function EmailDeliveryPanel({ delivery, onSent }) {
  const { user } = useAuth();
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [touched, setTouched] = useState(false);

  const transport = delivery?.transport || "outbox";
  const isSmtp = ["smtp", "brevo", "gmail"].includes(transport);

  const send = async (e) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    setResult(null);
    if (!emailOk(to)) return;
    setSending(true);
    try {
      const body = to.trim() ? { to: to.trim().toLowerCase() } : {};
      const res = await api.post("/notifications/admin/test-email", body);
      setResult(res?.data || null);
      if (onSent) onSent();
    } catch (err) {
      setError(err);
    } finally {
      setSending(false);
    }
  };

  const meta = result ? statusMeta(result.status) : null;
  const toErr = touched && !emailOk(to) ? "Enter a valid email address" : "";

  return (
    <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" }, alignItems: "start" }}>
      <Stack spacing={2.5} sx={{ minWidth: 0 }}>
        <Card sx={softCardSx}>
          <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1, mb: 2 }}>
              <Typography variant="h6" component="h2" sx={{ fontWeight: 600, color: tokens.ink, mr: 1 }}>
                Delivery status
              </Typography>
              <Chip
                size="small"
                color={isSmtp ? "success" : "default"}
                label={isSmtp ? "Real email is on" : "Practice mode"}
                sx={{ borderRadius: tokens.pill, fontWeight: 600 }}
              />
            </Stack>
            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
              <Fact icon={isSmtp ? <DnsOutlinedIcon fontSize="small" /> : <Inventory2OutlinedIcon fontSize="small" />} label="Sending method">
                {TRANSPORT_LABELS[transport] || transport}
              </Fact>
              <Fact icon={<DnsOutlinedIcon fontSize="small" />} label="Mail server">
                {delivery?.smtpHost || (isSmtp ? "Not set" : "None (practice mode)")}
              </Fact>
              <Fact icon={<AlternateEmailRoundedIcon fontSize="small" />} label="From address">
                {delivery?.from || "Not set"}
              </Fact>
              <Fact icon={<ForwardToInboxOutlinedIcon fontSize="small" />} label="Redirect to one inbox">
                {delivery?.redirectTo ? "On: every staff email goes to the redirect inbox" : "Off"}
              </Fact>
            </Box>
            <Alert severity={isSmtp ? "success" : "info"} variant="outlined" sx={{ mt: 2.5, borderRadius: tokens.radiusSm }}>
              {isSmtp
                ? "Staff emails, and emails to patients who use the patient portal, go out through the service above. Other patient messages are only saved."
                : "Emails are only saved in the Email log and nothing is sent. Messages to patients are never sent."}
            </Alert>
          </CardContent>
        </Card>

        <Card sx={softCardSx}>
          <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 600, color: tokens.ink }}>
              How to send real email
            </Typography>
            <Box component="ol" sx={{ pl: 2.5, mt: 1.5, mb: 2, "& li": { mb: 1 }, typography: "body2", color: "text.secondary" }}>
              <li>
                Get SMTP details from your email provider. For Gmail, turn on 2-step verification and create an
                <strong> app password</strong>; never use your normal password.
              </li>
              <li>
                Add these lines to <code>backend/.env</code> on the server, with your own values. Keep this file private:
                it holds the mail password.
              </li>
              <li>
                Test accounts use <code>@lifecare.test</code> addresses, which cannot receive mail. Set
                <code> EMAIL_REDIRECT_TO</code> to your own inbox to see every staff email there.
              </li>
              <li>
                Restart the API (<code>scripts/stop-lifecare.sh</code>, then <code>scripts/start-lifecare.sh</code>) and send a test email below.
              </li>
            </Box>
            <Box
              component="pre"
              tabIndex={0}
              aria-label="Example backend .env settings for real email"
              sx={{
                m: 0,
                p: 2,
                borderRadius: tokens.radiusSm,
                bgcolor: tokens.ink,
                color: "#E8ECEF",
                fontSize: "0.8rem",
                lineHeight: 1.7,
                overflowX: "auto",
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              }}
            >
              {ENV_EXAMPLE}
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
              Remove <code>EMAIL_TRANSPORT</code> (or set it to <code>outbox</code>) to go back to store-only mode.
            </Typography>
          </CardContent>
        </Card>
      </Stack>

      <Card sx={{ ...softCardSx, background: tokens.softGradient }}>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Typography variant="h6" component="h2" sx={{ fontWeight: 600, color: tokens.ink }}>
            Send a test email
          </Typography>
          <Typography variant="body2" sx={{ mt: 0.75, mb: 2, color: tokens.inkSoft }}>
            Checks the delivery settings. In outbox mode the message appears in the Email log instead of an inbox.
          </Typography>
          <Box component="form" noValidate onSubmit={send} sx={{ display: "grid", gap: 1.5 }}>
            {error ? <ErrorAlert error={error} sx={{ mb: 0 }} /> : null}
            <TextField
              label="Send to"
              type="email"
              value={to}
              onChange={(e) => { setTo(e.target.value); setResult(null); }}
              placeholder={user?.email || "name@example.com"}
              autoComplete="email"
              error={Boolean(toErr)}
              helperText={toErr || `Leave blank to use your own address${user?.email ? ` (${user.email})` : ""}`}
              sx={{ "& .MuiOutlinedInput-root": { bgcolor: "background.paper", borderRadius: tokens.radiusSm } }}
            />
            <Box>
              <Button
                type="submit"
                variant="contained"
                disabled={sending}
                startIcon={sending ? <CircularProgress size={16} color="inherit" /> : <SendRoundedIcon />}
                sx={darkPillSx}
              >
                {sending ? "Sending..." : "Send test email"}
              </Button>
            </Box>
            {result ? (
              <Alert
                severity={result.status === "failed" ? "error" : result.status === "skipped" ? "warning" : "success"}
                role="status"
                sx={{ borderRadius: tokens.radiusSm }}
              >
                <strong>{meta.label}</strong>
                {result.to ? ` to ${result.to}` : ""}. {meta.help}
                {result.lastError ? ` Error: ${result.lastError}` : ""}
              </Alert>
            ) : null}
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
}
