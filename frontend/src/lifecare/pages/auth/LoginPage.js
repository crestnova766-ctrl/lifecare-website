import React, { useEffect, useState } from "react";
import customerApi from "../../customer/customerApi";
import { Link as RouterLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  Link,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import LoginRoundedIcon from "@mui/icons-material/LoginRounded";
import EventAvailableRoundedIcon from "@mui/icons-material/EventAvailableRounded";
import InsightsRoundedIcon from "@mui/icons-material/InsightsRounded";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import { useAuth, homePathFor } from "../../auth/AuthContext";
import { fieldErrors } from "../../components/ErrorAlert";
import BrandMark from "../../layout/BrandMark";
import { canAccessPath } from "../../layout/navConfig";
import { brand } from "../../theme";

export const DEMO_PASSWORD = "LifeCare@2026";

export const DEMO_ACCOUNTS = [
  { email: "admin@lifecare.test", role: "Administrator", note: "All clinics" },
  { email: "manager@lifecare.test", role: "Clinic manager", note: "Hillview + Northgate" },
  { email: "reception@lifecare.test", role: "Receptionist", note: "Hillview" },
  { email: "reception.ng@lifecare.test", role: "Receptionist", note: "Northgate" },
  { email: "provider@lifecare.test", role: "Provider", note: "Hillview" },
];

const HIGHLIGHTS = [
  { icon: EventAvailableRoundedIcon, text: "Book, reschedule and check in patients without double-booking" },
  { icon: InsightsRoundedIcon, text: "See missed visits, busy times and spare capacity at each clinic" },
  { icon: VerifiedUserOutlinedIcon, text: "Everyone sees only what their role needs, and every change is recorded" },
];

// Return to the page that required sign-in, but only if the new user's role may open it.
function safeFrom(state, role) {
  if (!state || state.signedOut) return null;
  const from = state.from;
  if (!from || !from.pathname || from.pathname === "/login" || from.pathname === "/") return null;
  if (!canAccessPath(role, from.pathname)) return null;
  return `${from.pathname}${from.search || ""}${from.hash || ""}`;
}

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [portalEnabled, setPortalEnabled] = useState(false);
  // /login?as=reception (from the home page) pre-fills the matching demo account.
  useEffect(() => {
    const as = new URLSearchParams(location.search).get("as");
    const acc = as && DEMO_ACCOUNTS.find((d) => d.email.startsWith(`${as}@`));
    if (acc) setEmail(acc.email);
  }, [location.search]);
  useEffect(() => {
    let alive = true;
    customerApi.config().then((c) => alive && setPortalEnabled(!!c.enabled)).catch(() => {});
    return () => { alive = false; };
  }, []);
  const [error, setError] = useState(null);

  if (!loading && user && !submitting) {
    return <Navigate to={homePathFor(user.role)} replace />;
  }

  const fields = fieldErrors(error);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError({ message: "Enter your email address and password.", fields: null });
      return;
    }
    setSubmitting(true);
    try {
      const signedIn = await login(email.trim(), password);
      const role = signedIn && signedIn.role;
      const target = safeFrom(location.state, role) || homePathFor(role);
      navigate(target, { replace: true });
    } catch (err) {
      setError(err);
      setSubmitting(false);
    }
  };

  const fillDemo = (account) => {
    setEmail(account.email);
    setPassword(DEMO_PASSWORD);
    setError(null);
  };

  const errorMessage =
    error &&
    (error.status === 401 || error.code === "UNAUTHENTICATED" || error.code === "INVALID_CREDENTIALS"
      ? error.message || "Email or password is incorrect."
      : error.message);

  return (
    <Box
      sx={{
        minHeight: "100vh",
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "minmax(380px, 5fr) 7fr" },
        gap: { md: 3 },
        p: { xs: 0, md: 3 },
        bgcolor: "background.default",
      }}
    >
      <Box
        component="aside"
        sx={{
          display: { xs: "none", md: "flex" },
          flexDirection: "column",
          justifyContent: "space-between",
          p: 5,
          borderRadius: "28px",
          color: brand.ink,
          backgroundImage: brand.softGradient,
          position: "relative",
          overflow: "hidden",
        }}
      >
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            width: 360,
            height: 360,
            borderRadius: "50%",
            right: -120,
            top: -110,
            background: `radial-gradient(circle at 30% 30%, ${brand.accentLight} 0%, ${brand.accent} 45%, transparent 70%)`,
            opacity: 0.18,
          }}
        />
        <BrandMark variant="dark" subtitle="Appointment and capacity management" size={52} />
        <Box sx={{ position: "relative" }}>
          <Typography component="p" sx={{ color: brand.ink, mb: 3, maxWidth: 460, fontSize: "2.1rem", fontWeight: 400, lineHeight: 1.25, letterSpacing: "-0.02em" }}>
            Every slot used well, every patient seen on time.
          </Typography>
          <Stack spacing={1.75} sx={{ maxWidth: 460 }}>
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <Box key={text} sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
                <Box
                  sx={{
                    width: 42,
                    height: 42,
                    borderRadius: "50%",
                    bgcolor: brand.surface,
                    color: brand.accent,
                    boxShadow: brand.cardShadow,
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                  }}
                >
                  <Icon fontSize="small" />
                </Box>
                <Typography sx={{ color: brand.ink }}>{text}</Typography>
              </Box>
            ))}
          </Stack>
        </Box>
        <Typography variant="caption" sx={{ color: brand.inkSoft }}>
          Staff-facing demo. Fictional patients only - no clinical data.
        </Typography>
      </Box>

      <Box
        component="main"
        sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: { xs: 2, sm: 4 } }}
      >
        <Box sx={{ width: "100%", maxWidth: 460 }}>
          <Box sx={{ display: { xs: "flex", md: "none" }, justifyContent: "center", mb: 3 }}>
            <BrandMark variant="dark" subtitle="Appointment and capacity management" />
          </Box>

          <Paper sx={{ p: { xs: 3, sm: 4 }, borderRadius: `${brand.radius + 4}px`, boxShadow: brand.cardShadow }}>
            <Typography component="h1" sx={{ fontSize: "1.75rem", fontWeight: 400, letterSpacing: "-0.02em" }}>
              Sign in
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
              Use your LifeCare staff account.
            </Typography>

            {location.state && location.state.signedOut ? (
              <Alert severity="success" sx={{ mb: 2 }}>
                You have been signed out.
              </Alert>
            ) : null}
            {errorMessage ? (
              <Alert severity="error" sx={{ mb: 2 }} role="alert">
                {errorMessage}
              </Alert>
            ) : null}

            <Box component="form" onSubmit={handleSubmit} noValidate>
              <TextField
                label="Email address"
                type="email"
                autoComplete="username"
                fullWidth
                required
                margin="normal"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={!!fields.email}
                helperText={fields.email}
                autoFocus
              />
              <TextField
                label="Password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                fullWidth
                required
                margin="normal"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                error={!!fields.password}
                helperText={fields.password}
                slotProps={{
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowPassword((v) => !v)}
                          edge="end"
                        >
                          {showPassword ? <VisibilityOff /> : <Visibility />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
              />
              <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 0.5, mb: 2.5 }}>
                <Link component={RouterLink} to="/forgot-password" variant="body2" underline="hover" sx={{ color: brand.accentDark }}>
                  Forgot password?
                </Link>
              </Box>
              <Button
                type="submit"
                variant="contained"
                size="large"
                fullWidth
                disabled={submitting}
                startIcon={submitting ? <CircularProgress size={18} color="inherit" /> : <LoginRoundedIcon />}
              >
                {submitting ? "Signing in..." : "Sign in"}
              </Button>
            </Box>
          </Paper>

          <Paper sx={{ mt: 2.5, p: { xs: 2, sm: 2.5 }, borderRadius: `${brand.radius}px`, boxShadow: brand.cardShadow }}>
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }}>
              <Typography variant="subtitle1" component="h2">
                Demo accounts
              </Typography>
              <Chip size="small" label={`Password: ${DEMO_PASSWORD}`} sx={{ bgcolor: brand.accentSoft, color: brand.accentDark }} />
            </Box>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
              Select an account to fill the form.
            </Typography>
            <List dense disablePadding sx={{ mt: 1 }}>
              {DEMO_ACCOUNTS.map((a) => (
                <ListItemButton
                  key={a.email}
                  onClick={() => fillDemo(a)}
                  selected={email === a.email}
                  sx={{ borderRadius: "14px", mb: 0.5, gap: 1.5, "&.Mui-selected": { bgcolor: brand.accentSoft } }}
                >
                  <Box
                    aria-hidden
                    sx={{
                      width: 36,
                      height: 36,
                      borderRadius: "50%",
                      flexShrink: 0,
                      display: "grid",
                      placeItems: "center",
                      bgcolor: brand.surfaceMuted,
                      color: brand.ink,
                      fontSize: "0.8rem",
                      fontWeight: 600,
                      boxShadow: `inset 0 0 0 1px ${brand.line}`,
                    }}
                  >
                    {a.role.charAt(0)}
                  </Box>
                  <ListItemText
                    primary={a.email}
                    secondary={`${a.role} - ${a.note}`}
                    slotProps={{ primary: { sx: { fontWeight: 500, fontSize: "0.88rem", wordBreak: "break-all" } } }}
                  />
                </ListItemButton>
              ))}
            </List>
          </Paper>
          <Typography variant="body2" component="p" sx={{ textAlign: "center", mt: 2.5 }}>
            <Link component={RouterLink} to="/" underline="hover" sx={{ color: brand.inkSoft }}>Back to the home page</Link>
          </Typography>
          {portalEnabled && (
            <Typography variant="body2" component="p" sx={{ textAlign: "center", mt: 2.5, color: brand.inkSoft }}>
              Patient?{" "}
              <Link component={RouterLink} to="/portal" underline="hover" sx={{ color: brand.accentDark, fontWeight: 500 }}>
                Go to the patient portal
              </Link>
            </Typography>
          )}
          <Typography variant="caption" color="text.secondary" component="p" sx={{ textAlign: "center", mt: 2 }}>
            Demo environment - fictional data only.
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
