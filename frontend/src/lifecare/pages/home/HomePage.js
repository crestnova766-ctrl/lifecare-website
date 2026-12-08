// Public home page: visitors choose what they want to do (or who they are) before signing in.
import React, { useEffect, useState } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import {
  Avatar, Box, Button, Chip, Container, Divider, Grid, Link, Paper, Stack, Typography,
} from "@mui/material";
import EventAvailableRoundedIcon from "@mui/icons-material/EventAvailableRounded";
import ManageHistoryRoundedIcon from "@mui/icons-material/ManageHistoryRounded";
import BadgeOutlinedIcon from "@mui/icons-material/BadgeOutlined";
import PersonOutlineRoundedIcon from "@mui/icons-material/PersonOutlineRounded";
import SupportAgentRoundedIcon from "@mui/icons-material/SupportAgentRounded";
import MedicalServicesOutlinedIcon from "@mui/icons-material/MedicalServicesOutlined";
import InsightsRoundedIcon from "@mui/icons-material/InsightsRounded";
import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import NotificationsActiveOutlinedIcon from "@mui/icons-material/NotificationsActiveOutlined";
import EventBusyOutlinedIcon from "@mui/icons-material/EventBusyOutlined";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import PhoneOutlinedIcon from "@mui/icons-material/PhoneOutlined";
import BrandMark from "../../layout/BrandMark";
import api from "../../api/client";
import customerApi from "../../customer/customerApi";
import { brand } from "../../theme";

const ROLES = [
  {
    key: "patient", icon: PersonOutlineRoundedIcon, title: "Patient", to: "/portal", cta: "Book or manage visits", highlight: true,
    text: "Book a visit at your clinic, see your upcoming appointments and cancel if plans change.",
    points: ["Sign in with your Google account", "Choose a free time that suits you", "Get reminders before your visit"],
  },
  {
    key: "reception", icon: SupportAgentRoundedIcon, title: "Receptionist", to: "/login?as=reception", cta: "Front desk sign in",
    text: "Run the front desk: today's list of patients, bookings, arrivals and follow-ups.",
    points: ["Book, move or cancel appointments", "Check patients in as they arrive", "See who still needs a call back"],
  },
  {
    key: "provider", icon: MedicalServicesOutlinedIcon, title: "Clinician", to: "/login?as=provider", cta: "Clinician sign in",
    text: "See who you are seeing today and tell the clinic when you are away.",
    points: ["Your sessions for the day or week", "Who has arrived and is waiting", "Add leave or blocked time"],
  },
  {
    key: "manager", icon: InsightsRoundedIcon, title: "Clinic manager", to: "/login?as=manager", cta: "Manager sign in",
    text: "Keep each clinic running smoothly and plan staff time with real figures.",
    points: ["Today's bookings against free time", "Missed and cancelled visits over time", "Staff rotas, opening hours and services"],
  },
  {
    key: "admin", icon: AdminPanelSettingsOutlinedIcon, title: "Administrator", to: "/login?as=admin", cta: "Admin sign in",
    text: "Look after staff accounts, clinic details and the rules every clinic follows.",
    points: ["Add staff and choose what they can see", "Set cancellation and reminder rules", "Review the record of every change"],
  },
];

const STEPS = [
  ["Sign in with Google", "Use your Google account. We email you a 6-digit code to confirm it is you."],
  ["Pick a time", "Choose your clinic and service, then a free time that suits you."],
  ["Get reminded", "We remind you before your visit. You can cancel online if your plans change."],
];

const TRUST = [
  [LockOutlinedIcon, "Private by design", "No medical records are stored. Each person sees only what their role needs."],
  [EventBusyOutlinedIcon, "No double bookings", "A time can only be booked once, even when two people try at the same moment."],
  [NotificationsActiveOutlinedIcon, "Fewer missed visits", "Reminders go out before each appointment, so fewer slots are wasted."],
];

function Section({ id, eyebrow, title, subtitle, children, bg }) {
  return (
    <Box id={id} component="section" sx={{ py: { xs: 7, md: 10 }, bgcolor: bg || "transparent", scrollMarginTop: 72 }}>
      <Container maxWidth="lg">
        <Box sx={{ textAlign: "center", maxWidth: 680, mx: "auto", mb: { xs: 4, md: 6 } }}>
          {eyebrow && <Typography variant="overline" sx={{ color: brand.accentDark, letterSpacing: "0.12em", fontWeight: 600 }}>{eyebrow}</Typography>}
          <Typography component="h2" sx={{ fontSize: { xs: "1.8rem", md: "2.4rem" }, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1.2, mt: 0.5 }}>{title}</Typography>
          {subtitle && <Typography sx={{ color: brand.inkSoft, mt: 1.5, fontSize: "1.02rem" }}>{subtitle}</Typography>}
        </Box>
        {children}
      </Container>
    </Box>
  );
}

const IMG = `${process.env.PUBLIC_URL || ""}/images/home`;

// Hero: a clinician photo in a soft green shape with floating LifeCare cards (stock photo, see CREDITS.md).
function HeroPreview() {
  const card = { borderRadius: "18px", boxShadow: "0 18px 40px rgba(23, 128, 79, 0.18)", bgcolor: brand.surface };
  return (
    <Box sx={{ position: "relative", height: { xs: 420, md: 520 }, maxWidth: 540, mx: "auto" }}>
      <Box aria-hidden sx={{ position: "absolute", right: { xs: "4%", md: "2%" }, top: "4%", width: "78%", height: "90%", borderRadius: "48% 52% 46% 54% / 55% 48% 52% 45%", background: `linear-gradient(160deg, ${brand.accentLight} 0%, ${brand.accent} 70%)`, opacity: 0.95 }} />
      <Box component="img" src={`${IMG}/hero-doctor.jpg`} alt="A smiling clinician at her desk"
        sx={{ position: "absolute", right: { xs: "8%", md: "6%" }, top: "8%", width: "68%", height: "82%", objectFit: "cover", borderRadius: "200px 200px 28px 28px", boxShadow: "0 24px 50px rgba(0,0,0,0.12)" }} />
      <Paper aria-hidden sx={{ ...card, position: "absolute", top: "14%", left: 0, p: 1.75, width: 250 }}>
        <Stack direction="row" spacing={1.25} alignItems="center">
          <Avatar sx={{ bgcolor: brand.accentSoft, color: brand.accentDark, width: 36, height: 36 }}><CheckCircleRoundedIcon fontSize="small" /></Avatar>
          <Box>
            <Typography sx={{ fontWeight: 600, fontSize: "0.9rem" }}>Appointment booked</Typography>
            <Typography sx={{ color: brand.inkSoft, fontSize: "0.78rem" }}>Wed 9 Dec · 10:15 · GP visit</Typography>
          </Box>
        </Stack>
      </Paper>
      <Paper aria-hidden sx={{ ...card, position: "absolute", bottom: "10%", left: { xs: 0, md: "-4%" }, p: 1.75, width: 200, display: { xs: "none", sm: "block" } }}>
        <Typography sx={{ color: brand.inkSoft, fontSize: "0.76rem" }}>Next free time</Typography>
        <Typography sx={{ fontSize: "1.55rem", fontWeight: 500, letterSpacing: "-0.02em" }}>10:15</Typography>
        <Typography sx={{ color: brand.inkSoft, fontSize: "0.76rem" }}>GP visit · 15 min</Typography>
      </Paper>
      <Paper aria-hidden sx={{ ...card, position: "absolute", bottom: { xs: "4%", md: "16%" }, right: 0, p: 1.5, width: 190 }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Avatar sx={{ bgcolor: brand.accentSoft, color: brand.accentDark, width: 30, height: 30 }}><NotificationsActiveOutlinedIcon sx={{ fontSize: 17 }} /></Avatar>
          <Typography sx={{ fontSize: "0.8rem", fontWeight: 500 }}>Reminder sent 24 h before your visit</Typography>
        </Stack>
      </Paper>
    </Box>
  );
}

const CARE = [
  ["care-gp.jpg", "GP consultations", "Everyday health questions, check-ups and referrals with a GP."],
  ["care-chronic.jpg", "Chronic care reviews", "Regular reviews for long-term conditions, with time to talk."],
  ["care-nursing.jpg", "Vaccinations", "Quick vaccination appointments with our nursing team."],
  ["care-checkup.jpg", "Mental health check-ins", "A calm, private space to talk about how you are feeling."],
];
const CLINIC_IMG = { "Hillview Clinic": "clinic-hillview.jpg", "Northgate Clinic": "clinic-northgate.jpg", "Riverside Clinic": "clinic-riverside.jpg" };
const TEAM_POINTS = [
  "Today's list of patients, with arrivals and outcomes in one place",
  "Bookings that can never clash, even at busy times",
  "A clear list of who needs a follow-up call",
  "Rotas, opening hours and clinic figures for managers",
];

export default function HomePage() {
  const navigate = useNavigate();
  const [clinics, setClinics] = useState([]);
  const [portalOpen, setPortalOpen] = useState(true);

  useEffect(() => {
    let alive = true;
    api.get("/public/clinics").then((r) => alive && setClinics(r.data || [])).catch(() => {});
    customerApi.config().then((c) => alive && setPortalOpen(!!c.enabled)).catch(() => alive && setPortalOpen(false));
    document.title = "LifeCare - clinic appointments made simple";
    return () => { alive = false; };
  }, []);

  const INTENTS = [
    { icon: EventAvailableRoundedIcon, label: "Book a visit", hint: portalOpen ? "Patients" : "Opening soon", to: "/portal" },
    { icon: ManageHistoryRoundedIcon, label: "Manage my appointments", hint: "Patients", to: "/portal" },
    { icon: BadgeOutlinedIcon, label: "I work at a clinic", hint: "Staff sign in", to: "#roles" },
  ];
  const go = (to) => (to.startsWith("#") ? document.querySelector(to)?.scrollIntoView({ behavior: "smooth" }) : navigate(to));

  return (
    <Box sx={{ bgcolor: brand.surface, color: brand.ink, minHeight: "100vh" }}>
      {/* Top bar */}
      <Box component="header" sx={{ position: "sticky", top: 0, zIndex: 10, bgcolor: "rgba(255,255,255,0.9)", backdropFilter: "blur(8px)", borderBottom: `1px solid ${brand.line}` }}>
        <Container maxWidth="lg" sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", py: 1.5 }}>
          <BrandMark variant="dark" subtitle="Appointments made simple" size={40} />
          <Stack direction="row" spacing={3} sx={{ display: { xs: "none", md: "flex" } }}>
            {[["Care", "#care"], ["Booking", "#how"], ["Who it's for", "#roles"], ["Our clinics", "#clinics"]].map(([label, href]) => (
              <Link key={href} href={href} underline="none" sx={{ color: brand.ink, fontSize: "0.95rem", "&:hover": { color: brand.accentDark } }}>{label}</Link>
            ))}
          </Stack>
          <Stack direction="row" spacing={1.25}>
            <Button component={RouterLink} to="/login" variant="outlined" color="inherit" sx={{ borderRadius: brand.pill, borderColor: brand.line, display: { xs: "none", sm: "inline-flex" } }}>Staff sign in</Button>
            <Button component={RouterLink} to="/portal" variant="contained" sx={{ borderRadius: brand.pill, bgcolor: brand.accent, "&:hover": { bgcolor: brand.accentDark } }}>Book a visit</Button>
          </Stack>
        </Container>
      </Box>

      {/* Hero */}
      <Box sx={{ backgroundImage: brand.softGradient }}>
        <Container maxWidth="lg" sx={{ pt: { xs: 6, md: 9 }, pb: { xs: 10, md: 12 } }}>
          <Grid container spacing={{ xs: 4, md: 6 }} alignItems="center">
            <Grid size={{ xs: 12, md: 6 }}>
              <Chip label="For patients and clinic teams" sx={{ bgcolor: brand.surface, color: brand.accentDark, fontWeight: 500, mb: 2.5 }} />
              <Typography component="h1" sx={{ fontSize: { xs: "2.3rem", md: "3.3rem" }, lineHeight: 1.1, fontWeight: 500, letterSpacing: "-0.03em" }}>
                Clinic appointments, made simple.
              </Typography>
              <Typography sx={{ color: brand.inkSoft, fontSize: "1.1rem", mt: 2.5, maxWidth: 520 }}>
                Patients book and manage visits online. Clinic teams run the day, follow up missed visits and plan staff time, all in one place.
              </Typography>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ mt: 4 }}>
                <Button size="large" variant="contained" endIcon={<ArrowForwardRoundedIcon />} onClick={() => navigate("/portal")}
                  sx={{ borderRadius: brand.pill, px: 3.5, bgcolor: brand.accent, "&:hover": { bgcolor: brand.accentDark } }}>
                  Book an appointment
                </Button>
                <Button size="large" variant="outlined" color="inherit" onClick={() => go("#roles")} sx={{ borderRadius: brand.pill, px: 3.5, bgcolor: brand.surface, borderColor: brand.line }}>
                  I work at a clinic
                </Button>
              </Stack>
              {!portalOpen && (
                <Typography variant="body2" sx={{ color: brand.inkSoft, mt: 1.5 }}>Online booking is opening soon. Until then, please call your clinic.</Typography>
              )}
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}><HeroPreview /></Grid>
          </Grid>
        </Container>
      </Box>

      {/* Intent chooser */}
      <Container maxWidth="lg" sx={{ mt: { xs: -6, md: -7 }, position: "relative", zIndex: 2 }}>
        <Paper sx={{ borderRadius: "24px", boxShadow: brand.cardShadow, p: { xs: 2, md: 2.5 } }}>
          <Typography sx={{ fontWeight: 600, px: 1, mb: 1.5 }}>What would you like to do?</Typography>
          <Grid container spacing={1.5}>
            {INTENTS.map(({ icon: Icon, label, hint, to }) => (
              <Grid key={label} size={{ xs: 12, sm: 4 }}>
                <Button fullWidth onClick={() => go(to)} sx={{ justifyContent: "flex-start", textAlign: "left", p: 1.75, borderRadius: "16px", bgcolor: brand.surfaceMuted, color: brand.ink, border: `1px solid ${brand.line}`, "&:hover": { bgcolor: brand.accentSoft, borderColor: brand.accent } }}>
                  <Avatar sx={{ bgcolor: brand.accentSoft, color: brand.accentDark, mr: 1.5 }}><Icon /></Avatar>
                  <Box sx={{ flex: 1 }}>
                    <Typography sx={{ fontWeight: 600, fontSize: "0.98rem", lineHeight: 1.3 }}>{label}</Typography>
                    <Typography sx={{ color: brand.inkSoft, fontSize: "0.8rem" }}>{hint}</Typography>
                  </Box>
                  <ArrowForwardRoundedIcon sx={{ color: brand.accentDark }} />
                </Button>
              </Grid>
            ))}
          </Grid>
        </Paper>
      </Container>

      {/* Care we offer */}
      <Section id="care" eyebrow="Care we offer" title="The right appointment for what you need"
        subtitle="Book any of these online. Physiotherapy is also available at selected clinics.">
        <Grid container spacing={2.5}>
          {CARE.map(([img, title, text], i) => (
            <Grid key={title} size={{ xs: 12, sm: 6, md: 3 }}>
              <Paper sx={{ height: "100%", borderRadius: "22px", overflow: "hidden", boxShadow: brand.cardShadow, border: i === 1 ? `2px solid ${brand.accent}` : `1px solid ${brand.line}` }}>
                <Box component="img" src={`${IMG}/${img}`} alt={title} loading="lazy" sx={{ width: "100%", height: 170, objectFit: "cover", display: "block" }} />
                <Box sx={{ p: 2.5 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: "1.08rem", mb: 0.75 }}>{title}</Typography>
                  <Typography sx={{ color: brand.inkSoft, fontSize: "0.92rem" }}>{text}</Typography>
                </Box>
              </Paper>
            </Grid>
          ))}
        </Grid>
      </Section>

      {/* Roles */}
      <Section id="roles" eyebrow="Who it's for" title="Choose how you use LifeCare"
        subtitle="Each person sees the screens they need for their job, and nothing else. Pick yours to sign in.">
        <Grid container spacing={2.5}>
          {ROLES.map((r) => {
            const Icon = r.icon;
            const hi = r.highlight;
            return (
              <Grid key={r.key} size={{ xs: 12, sm: 6, md: hi ? 12 : 3 }} sx={hi ? { order: -1 } : undefined}>
                <Paper sx={{
                  height: "100%", p: { xs: 3, md: hi ? 4 : 3 }, borderRadius: "22px", display: "flex", flexDirection: hi ? { xs: "column", md: "row" } : "column", gap: 2.5,
                  bgcolor: hi ? brand.accent : brand.surface, color: hi ? "#fff" : brand.ink, boxShadow: hi ? "0 18px 40px rgba(23,128,79,0.25)" : brand.cardShadow,
                  border: hi ? "none" : `1px solid ${brand.line}`,
                }}>
                  <Box sx={{ flex: 1 }}>
                    <Avatar sx={{ bgcolor: hi ? "rgba(255,255,255,0.18)" : brand.accentSoft, color: hi ? "#fff" : brand.accentDark, width: 48, height: 48, mb: 2 }}><Icon /></Avatar>
                    <Typography sx={{ fontSize: hi ? "1.6rem" : "1.2rem", fontWeight: 600, mb: 1 }}>{r.title}</Typography>
                    <Typography sx={{ color: hi ? "rgba(255,255,255,0.88)" : brand.inkSoft, fontSize: "0.95rem" }}>{r.text}</Typography>
                  </Box>
                  <Box sx={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 2 }}>
                    <Stack spacing={1}>
                      {r.points.map((p) => (
                        <Stack key={p} direction="row" spacing={1} alignItems="flex-start">
                          <CheckCircleRoundedIcon sx={{ fontSize: 18, mt: "2px", color: hi ? "#fff" : brand.accent }} />
                          <Typography sx={{ fontSize: "0.9rem", color: hi ? "#fff" : brand.ink }}>{p}</Typography>
                        </Stack>
                      ))}
                    </Stack>
                    <Button component={RouterLink} to={r.to} variant={hi ? "contained" : "outlined"} endIcon={<ArrowForwardRoundedIcon />}
                      sx={{ alignSelf: "flex-start", borderRadius: brand.pill, mt: 1, ...(hi ? { bgcolor: "#fff", color: brand.accentDark, "&:hover": { bgcolor: brand.accentSoft } } : { borderColor: brand.line, color: brand.ink }) }}>
                      {r.cta}
                    </Button>
                  </Box>
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      </Section>

      {/* How booking works */}
      <Section id="how" eyebrow="For patients" title="Booking takes about a minute" bg={brand.surfaceMuted}>
        <Grid container spacing={{ xs: 3, md: 5 }} alignItems="center">
          <Grid size={{ xs: 12, md: 5 }}>
            <Box component="img" src={`${IMG}/doctor-smiling.jpg`} alt="A clinician ready for your appointment" loading="lazy"
              sx={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: "28px", boxShadow: brand.cardShadow, display: "block" }} />
          </Grid>
          <Grid size={{ xs: 12, md: 7 }}>
            <Stack spacing={2}>
              {STEPS.map(([title, text], i) => (
                <Paper key={title} sx={{ p: 2.75, borderRadius: "20px", boxShadow: brand.cardShadow, border: i === 1 ? `2px solid ${brand.accent}` : "none", display: "flex", gap: 2, alignItems: "flex-start" }}>
                  <Avatar sx={{ bgcolor: i === 1 ? brand.accent : brand.accentSoft, color: i === 1 ? "#fff" : brand.accentDark, fontWeight: 600 }}>{i + 1}</Avatar>
                  <Box>
                    <Typography sx={{ fontWeight: 600, fontSize: "1.1rem", mb: 0.5 }}>{title}</Typography>
                    <Typography sx={{ color: brand.inkSoft }}>{text}</Typography>
                  </Box>
                </Paper>
              ))}
            </Stack>
          </Grid>
        </Grid>
        <Box sx={{ textAlign: "center", mt: 4 }}>
          <Button size="large" variant="contained" component={RouterLink} to="/portal" endIcon={<ArrowForwardRoundedIcon />}
            sx={{ borderRadius: brand.pill, px: 4, bgcolor: brand.accent, "&:hover": { bgcolor: brand.accentDark } }}>
            Start booking
          </Button>
        </Box>
      </Section>

      {/* For clinic teams */}
      <Box component="section" sx={{ py: { xs: 7, md: 10 } }}>
        <Container maxWidth="lg">
          <Grid container spacing={{ xs: 4, md: 7 }} alignItems="center">
            <Grid size={{ xs: 12, md: 6 }} sx={{ order: { xs: 2, md: 1 } }}>
              <Typography variant="overline" sx={{ color: brand.accentDark, letterSpacing: "0.12em", fontWeight: 600 }}>For clinic teams</Typography>
              <Typography component="h2" sx={{ fontSize: { xs: "1.8rem", md: "2.4rem" }, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1.2, mt: 0.5, mb: 2 }}>
                Run the whole clinic day from one screen
              </Typography>
              <Stack spacing={1.25} sx={{ mb: 3 }}>
                {TEAM_POINTS.map((p) => (
                  <Stack key={p} direction="row" spacing={1.25} alignItems="flex-start">
                    <CheckCircleRoundedIcon sx={{ color: brand.accent, mt: "2px" }} />
                    <Typography>{p}</Typography>
                  </Stack>
                ))}
              </Stack>
              <Stack direction="row" spacing={1.5}>
                <Button component={RouterLink} to="/login" variant="contained" endIcon={<ArrowForwardRoundedIcon />} sx={{ borderRadius: brand.pill, px: 3, bgcolor: brand.accent, "&:hover": { bgcolor: brand.accentDark } }}>Staff sign in</Button>
                <Button onClick={() => go("#roles")} variant="outlined" color="inherit" sx={{ borderRadius: brand.pill, px: 3, borderColor: brand.line }}>Find your role</Button>
              </Stack>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }} sx={{ order: { xs: 1, md: 2 } }}>
              <Box sx={{ position: "relative" }}>
                <Box aria-hidden sx={{ position: "absolute", inset: "8% -4% -6% 10%", borderRadius: "32px", bgcolor: brand.accentSoft }} />
                <Box component="img" src={`${IMG}/team-tablet.jpg`} alt="A nurse checking the day's list on a tablet" loading="lazy"
                  sx={{ position: "relative", width: "100%", aspectRatio: "11 / 9", objectFit: "cover", borderRadius: "28px", boxShadow: brand.cardShadow, display: "block" }} />
              </Box>
            </Grid>
          </Grid>
        </Container>
      </Box>

      {/* Clinics */}
      <Section id="clinics" eyebrow="Our clinics" title="Find a clinic near you" subtitle="Opening hours and the services each clinic offers.">
        <Grid container spacing={2.5}>
          {clinics.map((c) => (
            <Grid key={c.name} size={{ xs: 12, md: 4 }}>
              <Paper sx={{ borderRadius: "22px", height: "100%", overflow: "hidden", boxShadow: brand.cardShadow, border: `1px solid ${brand.line}` }}>
                {CLINIC_IMG[c.name] && <Box component="img" src={`${IMG}/${CLINIC_IMG[c.name]}`} alt={`Inside ${c.name}`} loading="lazy" sx={{ width: "100%", height: 170, objectFit: "cover", display: "block" }} />}
                <Box sx={{ p: 3 }}>
                <Typography sx={{ fontWeight: 600, fontSize: "1.15rem", mb: 1.5 }}>{c.name}</Typography>
                <Stack spacing={1} sx={{ mb: 2 }}>
                  {c.address && <Stack direction="row" spacing={1}><PlaceOutlinedIcon fontSize="small" sx={{ color: brand.accentDark }} /><Typography variant="body2">{c.address}</Typography></Stack>}
                  <Stack direction="row" spacing={1}><ScheduleRoundedIcon fontSize="small" sx={{ color: brand.accentDark }} /><Typography variant="body2">{c.hours}</Typography></Stack>
                  {c.phone && <Stack direction="row" spacing={1}><PhoneOutlinedIcon fontSize="small" sx={{ color: brand.accentDark }} /><Typography variant="body2">{c.phone}</Typography></Stack>}
                </Stack>
                <Stack direction="row" flexWrap="wrap" gap={0.75}>
                  {c.services.map((s) => <Chip key={s} size="small" label={s} sx={{ bgcolor: brand.accentSoft, color: brand.accentDark }} />)}
                </Stack>
                </Box>
              </Paper>
            </Grid>
          ))}
          {!clinics.length && (
            <Grid size={12}><Typography sx={{ textAlign: "center", color: brand.inkSoft }}>Clinic details are loading.</Typography></Grid>
          )}
        </Grid>
      </Section>

      {/* Trust */}
      <Box sx={{ backgroundImage: brand.softGradient, py: { xs: 6, md: 8 } }}>
        <Container maxWidth="lg">
          <Grid container spacing={3}>
            {TRUST.map(([Icon, title, text]) => (
              <Grid key={title} size={{ xs: 12, md: 4 }}>
                <Stack direction="row" spacing={2}>
                  <Avatar sx={{ bgcolor: brand.surface, color: brand.accentDark, width: 48, height: 48, boxShadow: brand.cardShadow }}><Icon /></Avatar>
                  <Box>
                    <Typography sx={{ fontWeight: 600, mb: 0.5 }}>{title}</Typography>
                    <Typography sx={{ color: brand.inkSoft, fontSize: "0.95rem" }}>{text}</Typography>
                  </Box>
                </Stack>
              </Grid>
            ))}
          </Grid>
        </Container>
      </Box>

      {/* Footer */}
      <Box component="footer" sx={{ py: 4 }}>
        <Container maxWidth="lg">
          <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" alignItems={{ md: "center" }} spacing={2}>
            <BrandMark variant="dark" subtitle="Appointments made simple" size={36} />
            <Stack direction="row" spacing={3}>
              <Link component={RouterLink} to="/portal" underline="hover" sx={{ color: brand.ink }}>Patient portal</Link>
              <Link component={RouterLink} to="/login" underline="hover" sx={{ color: brand.ink }}>Staff sign in</Link>
            </Stack>
          </Stack>
          <Divider sx={{ my: 2.5 }} />
          <Typography variant="caption" sx={{ color: brand.inkSoft }}>
            LifeCare demo. All patient and staff details are made up, and no medical information is stored. Not for real clinical use.
            Photos are licensed stock images of models.
          </Typography>
        </Container>
      </Box>
    </Box>
  );
}
