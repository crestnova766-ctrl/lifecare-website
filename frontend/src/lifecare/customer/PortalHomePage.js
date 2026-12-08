import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Box, Button, Chip, Paper, Stack, Typography } from "@mui/material";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import EventAvailableRoundedIcon from "@mui/icons-material/EventAvailableRounded";
import PortalLayout, { StepGuard } from "./PortalLayout";
import { useCustomer } from "./CustomerContext";
import { brand } from "../theme";
import customerApi from "./customerApi";
import { AppointmentCard } from "./PortalAppointmentsPage";

function Row({ icon: Icon, label, value }) {
  return (
    <Stack direction="row" spacing={1.75} alignItems="center" sx={{ py: 1.25 }}>
      <Box sx={{ width: 38, height: 38, borderRadius: "50%", display: "grid", placeItems: "center", bgcolor: brand.accentSoft, color: brand.accentDark, flexShrink: 0 }}>
        <Icon fontSize="small" />
      </Box>
      <Box>
        <Typography variant="caption" sx={{ color: brand.inkSoft }}>{label}</Typography>
        <Typography sx={{ fontWeight: 500 }}>{value}</Typography>
      </Box>
    </Stack>
  );
}

function Home() {
  const { account } = useCustomer();
  const navigate = useNavigate();
  const p = account.patient || {};
  const first = (account.name || p.alias || "").split(" ")[0];
  const [next, setNext] = useState(null);
  useEffect(() => { customerApi.appointments().then((d) => setNext(d.upcoming[0] || null)).catch(() => {}); }, []);
  return (
    <Stack spacing={2.5}>
      <Paper sx={{ p: { xs: 3, sm: 4 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1 }}>
          <Typography variant="h4" sx={{ fontWeight: 400, letterSpacing: "-0.02em" }}>Hello{first ? `, ${first}` : ""}</Typography>
          <Chip label="Email verified" size="small" sx={{ bgcolor: brand.accentSoft, color: brand.accentDark, fontWeight: 500 }} />
        </Stack>
        <Typography sx={{ color: brand.inkSoft, mb: 2 }}>{account.email}</Typography>
        <Row icon={BadgeOutlinedIcon} label="Your LifeCare reference" value={p.refCode || "-"} />
        <Row icon={StorefrontOutlinedIcon} label="Home clinic" value={p.homeClinic?.name || "-"} />
        <Row icon={NotificationsActiveOutlinedIcon} label="Appointment reminders" value={p.reminderOptIn ? "On" : "Off"} />
        <Stack direction="row" justifyContent="flex-end" sx={{ mt: 2 }}>
          <Button variant="outlined" onClick={() => navigate("/portal/setup")} sx={{ borderRadius: brand.pill }}>Edit details</Button>
        </Stack>
      </Paper>
      <Paper sx={{ p: { xs: 3, sm: 3.5 }, borderRadius: `${brand.radius}px`, boxShadow: brand.cardShadow }}>
        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1.5} sx={{ mb: next ? 2 : 0 }}>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <EventAvailableRoundedIcon sx={{ color: brand.accentDark }} />
            <Typography sx={{ fontWeight: 600 }}>{next ? "Your next appointment" : "No upcoming appointments"}</Typography>
          </Stack>
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" onClick={() => navigate("/portal/appointments")} sx={{ borderRadius: brand.pill }}>My appointments</Button>
            <Button variant="contained" onClick={() => navigate("/portal/book")} sx={{ borderRadius: brand.pill }}>Book</Button>
          </Stack>
        </Stack>
        {next && <AppointmentCard a={next} />}
      </Paper>
    </Stack>
  );
}

export default function PortalHomePage() {
  return (
    <StepGuard allow={["done"]}>
      <PortalLayout><Home /></PortalLayout>
    </StepGuard>
  );
}
