import React, { useEffect } from "react";
import { useLocation } from "react-router-dom";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Avatar from "@mui/material/Avatar";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Stack from "@mui/material/Stack";
import MailOutlineIcon from "@mui/icons-material/MailOutline";
import PhoneOutlinedIcon from "@mui/icons-material/PhoneOutlined";
import LocalHospitalOutlinedIcon from "@mui/icons-material/LocalHospitalOutlined";
import MedicalServicesOutlinedIcon from "@mui/icons-material/MedicalServicesOutlined";
import AccessTimeIcon from "@mui/icons-material/AccessTime";
import { useAuth } from "../../auth/AuthContext";
import { PageHeader, LoadingBlock } from "../../components";
import { fmtDateTime } from "../../utils/format";
import { EditProfileForm, ChangePasswordForm } from "./components/ProfileForms";
import NotificationPrefs from "./components/NotificationPrefs";
import { initials, roleLabel, ROLE_COLORS } from "../admin/components/formUtils";
import { tokens, softCardSx } from "../../components/notifications/notificationUtils";

// One fact tile: round icon chip, small label, value (reference "stat card" look).
function InfoTile({ icon, label, children }) {
  return (
    <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5, minWidth: 0, p: 2, borderRadius: tokens.radiusSm, bgcolor: "background.paper" }}>
      <Box
        sx={{ width: 40, height: 40, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center", bgcolor: tokens.surfaceMuted, color: tokens.ink }}
        aria-hidden="true"
      >
        {icon}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary" component="p">{label}</Typography>
        <Box sx={{ typography: "body2", fontWeight: 500, color: tokens.ink, wordBreak: "break-word" }}>{children}</Box>
      </Box>
    </Box>
  );
}

export default function ProfilePage() {
  const { user, refresh } = useAuth();
  const location = useLocation();

  // /profile#notifications scrolls to the preferences card once it is on screen.
  useEffect(() => {
    if (!user || !location.hash) return undefined;
    const id = decodeURIComponent(location.hash.slice(1));
    const t = setTimeout(() => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 250);
    return () => clearTimeout(t);
  }, [user, location.hash]);

  if (!user) return <LoadingBlock />;

  const clinics = user.clinics || [];
  const lastLogin = user.lastLoginAt ? fmtDateTime(user.lastLoginAt) : "First sign-in";

  return (
    <Box>
      <PageHeader title="My profile" subtitle="Your account details, clinic access, password and notifications" />

      {user.mustChangePassword && (
        <Alert severity="warning" sx={{ mb: 2.5, borderRadius: tokens.radiusSm }}>
          <AlertTitle>Please change your password</AlertTitle>
          Your password was set by an administrator. Choose a new password below before continuing your work.
        </Alert>
      )}

      <Card sx={{ ...softCardSx, mb: 3, background: tokens.softGradient }}>
        <CardContent sx={{ p: { xs: 2.5, sm: 3.5 }, "&:last-child": { pb: { xs: 2.5, sm: 3.5 } } }}>
          <Box sx={{ display: "flex", flexDirection: { xs: "column", sm: "row" }, alignItems: { xs: "flex-start", sm: "center" }, gap: 2.5 }}>
            <Avatar
              sx={{ bgcolor: tokens.ink, color: "#FFFFFF", width: 72, height: 72, fontSize: 26, fontWeight: 600, boxShadow: tokens.cardShadow }}
              aria-hidden="true"
            >
              {initials(user.name)}
            </Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 1 }}>
                <Typography variant="h5" component="h2" sx={{ fontWeight: 600, color: tokens.ink, wordBreak: "break-word" }}>
                  {user.name}
                </Typography>
                <Chip size="small" label={roleLabel(user.role)} color={ROLE_COLORS[user.role] || "default"} sx={{ borderRadius: tokens.pill }} />
                {user.isActive === false && <Chip size="small" label="Inactive" color="error" variant="outlined" sx={{ borderRadius: tokens.pill }} />}
              </Stack>
              <Typography sx={{ color: tokens.inkSoft, mt: 0.25 }}>
                {user.jobTitle || roleLabel(user.role)}
              </Typography>
            </Box>
          </Box>

          <Box sx={{ mt: 3, display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "repeat(4, 1fr)" } }}>
            <InfoTile icon={<MailOutlineIcon fontSize="small" />} label="Email">{user.email}</InfoTile>
            <InfoTile icon={<PhoneOutlinedIcon fontSize="small" />} label="Phone">{user.phone || "Not set"}</InfoTile>
            <InfoTile icon={<AccessTimeIcon fontSize="small" />} label="Last sign-in">{lastLogin}</InfoTile>
            {user.provider ? (
              <InfoTile icon={<MedicalServicesOutlinedIcon fontSize="small" />} label="Linked provider">
                {user.provider.displayName}
                {user.provider.code ? ` (${user.provider.code})` : ""}
                {user.provider.specialty ? ` - ${user.provider.specialty}` : ""}
              </InfoTile>
            ) : (
              <InfoTile icon={<LocalHospitalOutlinedIcon fontSize="small" />} label="Clinics">
                {user.role === "Admin" ? "All clinics" : `${clinics.length} assigned`}
              </InfoTile>
            )}
          </Box>

          <Box sx={{ mt: 2.5 }}>
            <Typography variant="caption" sx={{ color: tokens.inkSoft, display: "block", mb: 0.75 }}>
              {user.role === "Admin" ? "Clinic access (all clinics)" : "Assigned clinics"}
            </Typography>
            {clinics.length ? (
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
                {clinics.map((c) => (
                  <Chip
                    key={c.id || c._id || c.code}
                    size="small"
                    icon={<LocalHospitalOutlinedIcon />}
                    label={c.code ? `${c.code} - ${c.name}` : c.name}
                    sx={{ borderRadius: tokens.pill, bgcolor: "background.paper", fontWeight: 500 }}
                  />
                ))}
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary">No clinics assigned. Contact your administrator.</Typography>
            )}
          </Box>
        </CardContent>
      </Card>

      <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
        <EditProfileForm user={user} onSaved={refresh} />
        <ChangePasswordForm onChanged={refresh} />
      </Box>

      <NotificationPrefs sx={{ mt: 3 }} />
    </Box>
  );
}
