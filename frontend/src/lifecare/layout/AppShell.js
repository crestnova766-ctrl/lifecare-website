import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link as RouterLink, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Alert,
  AppBar,
  Autocomplete,
  Avatar,
  Box,
  Button,
  ButtonBase,
  Chip,
  Divider,
  Drawer,
  IconButton,
  InputAdornment,
  ListItemIcon,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import PersonOutlineRoundedIcon from "@mui/icons-material/PersonOutlineRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import KeyboardDoubleArrowLeftRoundedIcon from "@mui/icons-material/KeyboardDoubleArrowLeftRounded";
import KeyboardDoubleArrowRightRoundedIcon from "@mui/icons-material/KeyboardDoubleArrowRightRounded";
import PeopleAltRoundedIcon from "@mui/icons-material/PeopleAltRounded";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import LocalHospitalOutlinedIcon from "@mui/icons-material/LocalHospitalOutlined";
import { useAuth, ROLE_GROUPS } from "../auth/AuthContext";
import { roleLabel } from "../utils/format";
import { navGroupsFor, activeNavPath, titleForPath } from "./navConfig";
import BrandMark, { LogoTile } from "./BrandMark";
import PageErrorBoundary from "./PageErrorBoundary";
import NotificationBell from "../components/notifications/NotificationBell";
import { brand } from "../theme";

export const RAIL_WIDTH = 88;
export const RAIL_WIDTH_EXPANDED = 248;
export const DRAWER_WIDTH = RAIL_WIDTH_EXPANDED; // kept for backwards compatibility
const RAIL_PREF_KEY = "lifecare.rail.expanded";

function readRailPref() {
  try {
    return window.localStorage.getItem(RAIL_PREF_KEY) === "1";
  } catch (e) {
    return false;
  }
}

function writeRailPref(expanded) {
  try {
    window.localStorage.setItem(RAIL_PREF_KEY, expanded ? "1" : "0");
  } catch (e) {
    // storage unavailable (private window): preference is not remembered
  }
}

function initials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  return (parts[0] ? parts[0][0] : "?") + (parts[1] ? parts[1][0] : "");
}

// One rail entry: rounded icon tile (collapsed) or icon + label row (expanded / mobile).
function RailItem({ to, label, icon: Icon, selected, expanded, onClick, end = true, component = NavLink }) {
  const content = (
    <ButtonBase
      component={component}
      to={to}
      end={component === NavLink ? end : undefined}
      onClick={onClick}
      aria-label={label}
      aria-current={selected ? "page" : undefined}
      sx={{
        width: expanded ? "100%" : 52,
        height: 52,
        mx: expanded ? 0 : "auto",
        px: expanded ? 1.5 : 0,
        gap: 1.5,
        display: "flex",
        alignItems: "center",
        justifyContent: expanded ? "flex-start" : "center",
        borderRadius: "16px",
        color: selected ? brand.accent : brand.inkSoft,
        bgcolor: selected ? brand.surface : "transparent",
        boxShadow: selected ? brand.cardShadow : "none",
        transition: "background-color 120ms ease, color 120ms ease",
        "&:hover": { bgcolor: selected ? brand.surface : alpha(brand.ink, 0.05), color: selected ? brand.accent : brand.ink },
        "&.Mui-focusVisible": { outline: `2px solid ${brand.accent}`, outlineOffset: 2 },
      }}
    >
      <Icon sx={{ fontSize: 24, flexShrink: 0 }} />
      {expanded ? (
        <Typography
          component="span"
          noWrap
          sx={{ fontSize: "0.9rem", fontWeight: selected ? 600 : 500, color: selected ? brand.ink : "inherit" }}
        >
          {label}
        </Typography>
      ) : null}
    </ButtonBase>
  );
  return expanded ? (
    content
  ) : (
    <Tooltip title={label} placement="right">
      {content}
    </Tooltip>
  );
}

function NavRail({ user, expanded, onToggle, onNavigate, onSignOut, mobile = false }) {
  const location = useLocation();
  const groups = useMemo(() => navGroupsFor(user && user.role), [user]);
  const items = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const active = activeNavPath(location.pathname, items);
  const showLabels = expanded || mobile;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", py: 2.5, px: showLabels ? 2 : 0 }}>
      <Box
        component={RouterLink}
        to="/"
        aria-label="LifeCare home"
        sx={{ display: "flex", justifyContent: showLabels ? "flex-start" : "center", px: showLabels ? 0.5 : 0, mb: 3, textDecoration: "none" }}
      >
        {showLabels ? <BrandMark variant="dark" subtitle="Clinic operations" size={48} /> : <LogoTile size={48} />}
      </Box>

      <Box
        component="nav"
        aria-label="Main navigation"
        sx={{ flex: 1, overflowY: "auto", overflowX: "hidden", display: "flex", flexDirection: "column", gap: 0.75, px: showLabels ? 0 : 1 }}
      >
        {groups.map((group, gi) => (
          <Box key={group.id} role="group" aria-label={group.label} sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
            {gi > 0 ? (
              showLabels ? null : <Divider aria-hidden sx={{ width: 28, mx: "auto", my: 1, borderColor: alpha(brand.ink, 0.12) }} />
            ) : null}
            {showLabels ? (
              <Typography
                variant="caption"
                sx={{ px: 1.5, pt: gi > 0 ? 1.5 : 0, pb: 0.25, color: brand.inkSoft, fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", fontSize: "0.68rem" }}
              >
                {group.label}
              </Typography>
            ) : null}
            {group.items.map((item) => (
              <RailItem
                key={item.path}
                to={item.path}
                label={item.label}
                icon={item.icon}
                selected={active === item.path}
                expanded={showLabels}
                onClick={onNavigate}
              />
            ))}
          </Box>
        ))}
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75, pt: 2, px: showLabels ? 0 : 1 }}>
        <RailItem
          to="/profile"
          label="My profile"
          icon={PersonOutlineRoundedIcon}
          selected={location.pathname === "/profile"}
          expanded={showLabels}
          onClick={onNavigate}
        />
        <RailItem
          component="button"
          label="Sign out"
          icon={LogoutRoundedIcon}
          selected={false}
          expanded={showLabels}
          onClick={onSignOut}
        />
        {!mobile ? (
          <Tooltip title={expanded ? "Collapse menu" : "Expand menu"} placement="right">
            <IconButton
              onClick={onToggle}
              aria-label={expanded ? "Collapse navigation" : "Expand navigation"}
              aria-expanded={expanded}
              sx={{ alignSelf: expanded ? "flex-end" : "center", mt: 0.5, color: brand.inkSoft }}
            >
              {expanded ? <KeyboardDoubleArrowLeftRoundedIcon /> : <KeyboardDoubleArrowRightRoundedIcon />}
            </IconButton>
          </Tooltip>
        ) : null}
      </Box>
    </Box>
  );
}

const FRONT_DESK = ROLE_GROUPS.frontDesk;

// Rounded search pill: jump to any page the user can open; front-desk roles can also search patients.
function SearchPill({ user }) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [input, setInput] = useState("");
  const isFrontDesk = !!user && FRONT_DESK.includes(user.role);

  const pages = useMemo(() => {
    const list = navGroupsFor(user && user.role).flatMap((g) =>
      g.items.map((i) => ({ kind: "page", path: i.path, label: i.label, group: g.label, icon: i.icon }))
    );
    list.push({ kind: "page", path: "/notifications", label: "Notifications", group: "Account", icon: NotificationsNoneRoundedIcon });
    list.push({ kind: "page", path: "/profile", label: "My profile", group: "Account", icon: PersonOutlineRoundedIcon });
    return list;
  }, [user]);

  const options = useMemo(() => {
    const q = input.trim();
    const extra = isFrontDesk && q ? [{ kind: "patients", path: `/patients?q=${encodeURIComponent(q)}`, label: `Search patients for "${q}"`, group: "Patients", icon: PeopleAltRoundedIcon }] : [];
    return [...extra, ...pages];
  }, [input, isFrontDesk, pages]);

  // "/" or Ctrl/Cmd+K focuses the search (ignored while typing in a field).
  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target && e.target.tagName) || "";
      const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        if (inputRef.current) inputRef.current.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (opt) => {
    if (!opt) return;
    if (typeof opt === "string") {
      const q = opt.trim();
      if (!q) return;
      const match = pages.find((p) => p.label.toLowerCase().includes(q.toLowerCase()));
      if (isFrontDesk && !match) navigate(`/patients?q=${encodeURIComponent(q)}`);
      else if (match) navigate(match.path);
      else return;
    } else {
      navigate(opt.path);
    }
    setInput("");
    if (inputRef.current) inputRef.current.blur();
  };

  return (
    <Autocomplete
      freeSolo
      selectOnFocus
      clearOnBlur
      handleHomeEndKeys
      options={options}
      groupBy={(o) => o.group}
      getOptionLabel={(o) => (typeof o === "string" ? o : o.label)}
      filterOptions={(opts, state) => {
        const q = state.inputValue.trim().toLowerCase();
        if (!q) return opts;
        return opts.filter((o) => o.kind === "patients" || o.label.toLowerCase().includes(q) || o.group.toLowerCase().includes(q));
      }}
      inputValue={input}
      onInputChange={(e, v, reason) => {
        if (reason !== "reset") setInput(v);
      }}
      value={null}
      onChange={(e, v) => go(v)}
      isOptionEqualToValue={(a, b) => a.path === b.path}
      renderOption={(props, option) => {
        const { key, ...rest } = props;
        const Icon = option.icon;
        return (
          <li key={key || option.path} {...rest}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
              {Icon ? <Icon fontSize="small" sx={{ color: brand.inkSoft }} /> : null}
              <span>{option.label}</span>
            </Box>
          </li>
        );
      }}
      slotProps={{ paper: { sx: { mt: 1, borderRadius: "18px", boxShadow: "0 12px 40px rgba(41,45,50,0.12)" } } }}
      sx={{ flex: "1 1 auto", maxWidth: 440, minWidth: 0 }}
      renderInput={(params) => (
        <TextField
          {...params}
          inputRef={inputRef}
          placeholder={isFrontDesk ? "Search pages or patients" : "Search pages"}
          size="small"
          slotProps={{
            ...params.slotProps,
            htmlInput: { ...params.inputProps, "aria-label": isFrontDesk ? "Search pages or patients" : "Search pages" },
            input: {
              ...params.InputProps,
              startAdornment: (
                <InputAdornment position="start" sx={{ ml: 0.5 }}>
                  <SearchRoundedIcon sx={{ color: brand.ink }} />
                </InputAdornment>
              ),
            },
          }}
          sx={{
            "& .MuiOutlinedInput-root": {
              borderRadius: `${brand.pill}px`,
              backgroundColor: brand.surface,
              height: 48,
              pl: 1,
              "& .MuiOutlinedInput-notchedOutline": { borderColor: "transparent" },
              "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: brand.line },
            },
          }}
        />
      )}
    />
  );
}

export default function AppShell() {
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up("md"), { noSsr: true });
  const { user, logout } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [expanded, setExpanded] = useState(readRailPref);

  const title = titleForPath(location.pathname);
  const clinics = (user && user.clinics) || [];
  const railWidth = expanded ? RAIL_WIDTH_EXPANDED : RAIL_WIDTH;

  useEffect(() => {
    document.title = title && title !== "LifeCare" ? `${title} - LifeCare` : "LifeCare";
  }, [title]);

  const toggleRail = useCallback(() => {
    setExpanded((v) => {
      writeRailPref(!v);
      return !v;
    });
  }, []);

  const handleSignOut = async () => {
    setMenuAnchor(null);
    setMobileOpen(false);
    // RequireAuth sends the signed-out user to /login (without a "from" location)
    await logout();
  };

  const clinicSummary =
    user && user.role === "Admin"
      ? "All clinics"
      : clinics.length
        ? `${clinics[0].name || clinics[0].code}${clinics.length > 1 ? ` +${clinics.length - 1}` : ""}`
        : null;

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar
        position="fixed"
        sx={{
          width: { md: `calc(100% - ${railWidth}px)` },
          ml: { md: `${railWidth}px` },
          transition: "width 160ms ease, margin 160ms ease",
        }}
      >
        <Toolbar sx={{ gap: { xs: 1, sm: 1.5 }, minHeight: { xs: 68, md: 84 }, px: { xs: 1.5, sm: 2.5, md: 3.5 } }}>
          {!isDesktop ? (
            <IconButton edge="start" aria-label="Open navigation" onClick={() => setMobileOpen(true)} sx={{ bgcolor: brand.surface }}>
              <MenuRoundedIcon />
            </IconButton>
          ) : null}

          <SearchPill user={user} />
          <Box sx={{ flex: 1, display: { xs: "none", md: "block" } }} />

          {clinicSummary ? (
            <Chip
              size="small"
              variant="outlined"
              icon={<LocalHospitalOutlinedIcon />}
              label={clinicSummary}
              title={clinics.map((c) => c.name || c.code).join(", ")}
              sx={{ display: { xs: "none", lg: "inline-flex" }, "& .MuiChip-icon": { color: brand.accent } }}
            />
          ) : null}

          <ButtonBase
            onClick={(e) => setMenuAnchor(e.currentTarget)}
            aria-label="Open account menu"
            aria-haspopup="true"
            aria-controls={menuAnchor ? "lc-user-menu" : undefined}
            sx={{ borderRadius: `${brand.pill}px`, pl: { xs: 0, md: 1.5 }, pr: 0.5, py: 0.5, gap: 1.25, "&.Mui-focusVisible": { outline: `2px solid ${brand.accent}` } }}
          >
            <Box sx={{ textAlign: "right", display: { xs: "none", md: "block" }, minWidth: 0 }}>
              <Typography sx={{ fontSize: "0.92rem", fontWeight: 500, lineHeight: 1.25, color: brand.ink }} noWrap>
                {user && user.name}
              </Typography>
              <Typography sx={{ fontSize: "0.78rem", color: brand.inkSoft, lineHeight: 1.3 }} noWrap>
                {roleLabel(user && user.role)}
              </Typography>
            </Box>
            <Avatar sx={{ width: 44, height: 44, bgcolor: brand.accentSoft, color: brand.accentDark, fontSize: "0.95rem", fontWeight: 600 }}>
              {initials(user && user.name).toUpperCase()}
            </Avatar>
          </ButtonBase>

          <Box
            sx={{
              width: 48,
              height: 48,
              flexShrink: 0,
              display: "grid",
              placeItems: "center",
              bgcolor: brand.surface,
              borderRadius: "50%",
              boxShadow: brand.cardShadow,
              "& .MuiIconButton-root": { borderRadius: "50%", color: brand.ink },
            }}
          >
            <NotificationBell />
          </Box>

          <Menu
            id="lc-user-menu"
            anchorEl={menuAnchor}
            open={Boolean(menuAnchor)}
            onClose={() => setMenuAnchor(null)}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
            slotProps={{ paper: { sx: { minWidth: 260, mt: 1 } } }}
          >
            <Box sx={{ px: 2, py: 1.25 }}>
              <Typography variant="subtitle2">{user && user.name}</Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                {user && user.email}
              </Typography>
              <Box sx={{ mt: 1, display: "flex", gap: 0.5, flexWrap: "wrap" }}>
                <Chip size="small" label={roleLabel(user && user.role)} sx={{ bgcolor: brand.ink, color: "#FFFFFF" }} />
                {clinics.map((c) => (
                  <Chip key={c.id || c._id} size="small" variant="outlined" label={c.code || c.name} />
                ))}
              </Box>
            </Box>
            <Divider sx={{ my: 0.5 }} />
            <MenuItem component={RouterLink} to="/profile" onClick={() => setMenuAnchor(null)}>
              <ListItemIcon>
                <PersonOutlineRoundedIcon fontSize="small" />
              </ListItemIcon>
              My profile
            </MenuItem>
            <MenuItem component={RouterLink} to="/notifications" onClick={() => setMenuAnchor(null)}>
              <ListItemIcon>
                <NotificationsNoneRoundedIcon fontSize="small" />
              </ListItemIcon>
              Notifications
            </MenuItem>
            <MenuItem onClick={handleSignOut}>
              <ListItemIcon>
                <LogoutRoundedIcon fontSize="small" />
              </ListItemIcon>
              Sign out
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Box
        component="nav"
        sx={{ width: { md: railWidth }, flexShrink: { md: 0 }, transition: "width 160ms ease" }}
        aria-label="Sections"
      >
        {isDesktop ? (
          <Drawer
            variant="permanent"
            open
            sx={{
              "& .MuiDrawer-paper": {
                width: railWidth,
                boxSizing: "border-box",
                bgcolor: "background.default",
                borderRight: "none",
                overflowX: "hidden",
                transition: "width 160ms ease",
              },
            }}
          >
            <NavRail user={user} expanded={expanded} onToggle={toggleRail} onSignOut={handleSignOut} />
          </Drawer>
        ) : (
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            ModalProps={{ keepMounted: true }}
            sx={{
              "& .MuiDrawer-paper": {
                width: RAIL_WIDTH_EXPANDED + 16,
                maxWidth: "86vw",
                boxSizing: "border-box",
                bgcolor: "background.default",
                borderTopRightRadius: 24,
                borderBottomRightRadius: 24,
              },
            }}
          >
            <NavRail
              user={user}
              expanded
              mobile
              onToggle={toggleRail}
              onNavigate={() => setMobileOpen(false)}
              onSignOut={handleSignOut}
            />
          </Drawer>
        )}
      </Box>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          minWidth: 0,
          width: { md: `calc(100% - ${railWidth}px)` },
          display: "flex",
          flexDirection: "column",
          transition: "width 160ms ease",
        }}
      >
        <Toolbar sx={{ minHeight: { xs: 68, md: 84 } }} />
        <Box sx={{ flex: 1, px: { xs: 2, sm: 2.5, md: 3.5 }, pt: { xs: 1, md: 1.5 }, pb: { xs: 3, md: 4 }, maxWidth: 1520, width: "100%", mx: "auto" }}>
          {user && user.mustChangePassword && location.pathname !== "/profile" ? (
            <Alert
              severity="warning"
              sx={{ mb: 2 }}
              action={
                <Button color="inherit" size="small" component={RouterLink} to="/profile">
                  Change password
                </Button>
              }
            >
              Your password was reset by an administrator. Please choose a new password.
            </Alert>
          ) : null}
          <PageErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </PageErrorBoundary>
        </Box>
        <Box component="footer" sx={{ px: { xs: 2, md: 3.5 }, py: 2.5 }}>
          <Stack direction="row" sx={{ maxWidth: 1520, mx: "auto", justifyContent: "space-between", flexWrap: "wrap", gap: 1 }}>
            <Typography variant="caption" color="text.secondary">
              LifeCare - Demo environment - fictional data only. Not for clinical use.
            </Typography>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}

export { AppShell };
