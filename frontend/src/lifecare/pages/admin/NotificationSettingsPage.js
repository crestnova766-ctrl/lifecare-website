// /admin/notifications (Admin): routing by role, email delivery settings and the email log.
import React, { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import AltRouteRoundedIcon from "@mui/icons-material/AltRouteRounded";
import ForwardToInboxOutlinedIcon from "@mui/icons-material/ForwardToInboxOutlined";
import ReceiptLongRoundedIcon from "@mui/icons-material/ReceiptLongRounded";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import api from "../../api/client";
import useAsync from "../../hooks/useAsync";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import { tokens, softCardSx, isNotAvailable } from "../../components/notifications/notificationUtils";
import RoutingMatrix from "./components/notifications/RoutingMatrix";
import EmailDeliveryPanel from "./components/notifications/EmailDeliveryPanel";
import EmailLogPanel from "./components/notifications/EmailLogPanel";

const TABS = [
  { value: "routing", label: "Routing by role", icon: <AltRouteRoundedIcon fontSize="small" /> },
  { value: "delivery", label: "Email delivery", icon: <ForwardToInboxOutlinedIcon fontSize="small" /> },
  { value: "log", label: "Email log", icon: <ReceiptLongRoundedIcon fontSize="small" /> },
];

export default function NotificationSettingsPage() {
  const [tab, setTab] = useState("routing");
  const [logKey, setLogKey] = useState(0);
  const routing = useAsync(() => api.get("/notifications/admin/routing"), []);
  const data = routing.data?.data || null;
  const delivery = data?.delivery || null;
  const notReady = isNotAvailable(routing.error);

  const transportChip = delivery ? (
    <Chip
      label={delivery.transport === "smtp" ? "Real email on (SMTP)" : "Outbox mode: no email leaves the server"}
      color={delivery.transport === "smtp" ? "success" : "default"}
      sx={{ borderRadius: tokens.pill, fontWeight: 600, bgcolor: delivery.transport === "smtp" ? undefined : "background.paper", boxShadow: tokens.cardShadow }}
    />
  ) : null;

  return (
    <Box>
      <PageHeader
        title="Notifications"
        subtitle="Decide who is told about what, how email is delivered, and review every message sent"
        actions={transportChip}
      />

      <Card sx={{ ...softCardSx, mb: 2.5, px: { xs: 1, sm: 2 } }}>
        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v)}
          variant="scrollable"
          allowScrollButtonsMobile
          aria-label="Notification settings sections"
        >
          {TABS.map((t) => (
            <Tab key={t.value} value={t.value} label={t.label} icon={t.icon} iconPosition="start" sx={{ minHeight: 56 }} />
          ))}
        </Tabs>
      </Card>

      {tab !== "log" && routing.error && !notReady ? <ErrorAlert error={routing.error} onRetry={routing.reload} /> : null}

      {tab === "log" ? (
        <EmailLogPanel events={data?.events || []} refreshKey={logKey} />
      ) : routing.loading && !data ? (
        <LoadingBlock label="Loading notification settings..." />
      ) : notReady ? (
        <EmptyState
          icon={NotificationsNoneRoundedIcon}
          title="Notification settings are not available yet"
          message="The notification service is starting. Try again in a moment."
          action={<Button onClick={routing.reload}>Try again</Button>}
          sx={{ border: "none", ...softCardSx }}
        />
      ) : !data ? null : tab === "routing" ? (
        <RoutingMatrix routing={data} onUpdated={(next) => (next ? routing.setData({ data: next }) : routing.reload())} />
      ) : (
        <EmailDeliveryPanel delivery={delivery} onSent={() => setLogKey((k) => k + 1)} />
      )}

      {tab === "delivery" && data ? (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 2 }}>
          Patient messages (booking confirmations and reminders) are always simulated: they are stored in the Email log and never sent.
        </Typography>
      ) : null}
    </Box>
  );
}
