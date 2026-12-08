// Bell in the AppShell top bar: unread badge (polled every 60 s and on window focus) and a popover
// with the latest 8 notifications. Polling stops after a 401 (signed out); the shell handles re-login.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Badge from "@mui/material/Badge";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import Popover from "@mui/material/Popover";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import DoneAllRoundedIcon from "@mui/icons-material/DoneAllRounded";
import api from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import NotificationItem from "./NotificationItem";
import {
  tokens,
  darkPillSx,
  rowsOf,
  safeLink,
  isUnread,
  isNotAvailable,
  announceNotificationsChanged,
  NOTIFICATIONS_CHANGED_EVENT,
} from "./notificationUtils";

const POLL_MS = 60_000;
const POPOVER_LIMIT = 8;

export default function NotificationBell({ sx }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const [anchorEl, setAnchorEl] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const stopped = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fetchCount = useCallback(async () => {
    if (stopped.current || !user) return;
    try {
      const res = await api.get("/notifications/unread-count");
      if (mounted.current) setUnread(Number(res?.data?.unread) || 0);
    } catch (err) {
      if (err && err.status === 401) stopped.current = true; // signed out: stop polling
    }
  }, [user]);

  // Poll every 60 s, on window focus and when another screen marks notifications read.
  useEffect(() => {
    if (!user) return undefined;
    stopped.current = false;
    fetchCount();
    const timer = setInterval(() => {
      if (stopped.current) clearInterval(timer);
      else if (!document.hidden) fetchCount();
    }, POLL_MS);
    const onFocus = () => fetchCount();
    const onChanged = (e) => {
      if (e && e.detail && typeof e.detail.unread === "number") setUnread(e.detail.unread);
      else fetchCount();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    };
  }, [user, fetchCount]);

  const loadLatest = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/notifications", { limit: POPOVER_LIMIT });
      if (!mounted.current) return;
      setItems(rowsOf(res).slice(0, POPOVER_LIMIT));
      if (typeof res?.unread === "number") setUnread(res.unread);
    } catch (err) {
      if (mounted.current) setError(err);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  const open = (e) => {
    setAnchorEl(e.currentTarget);
    loadLatest();
  };
  const close = () => setAnchorEl(null);

  const onItemClick = async (n) => {
    const link = safeLink(n.link);
    if (isUnread(n)) {
      const readAt = new Date().toISOString();
      setItems((list) => list.map((x) => (x._id === n._id ? { ...x, readAt } : x)));
      const next = Math.max(0, unread - 1);
      setUnread(next);
      api
        .post(`/notifications/${n._id}/read`)
        .then(() => announceNotificationsChanged({ unread: next }))
        .catch(() => fetchCount());
    }
    if (link) {
      close();
      navigate(link);
    }
  };

  const markAllRead = async () => {
    setBusy(true);
    try {
      await api.post("/notifications/read-all");
      const readAt = new Date().toISOString();
      setItems((list) => list.map((x) => (x.readAt ? x : { ...x, readAt })));
      setUnread(0);
      announceNotificationsChanged({ unread: 0 });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const viewAll = () => {
    close();
    navigate("/notifications");
  };

  const label = unread ? `Notifications, ${unread} unread` : "Notifications";
  const openState = Boolean(anchorEl);

  return (
    <>
      <Tooltip title="Notifications">
        <IconButton
          onClick={open}
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={openState ? "true" : undefined}
          aria-controls={openState ? "lc-notifications-popover" : undefined}
          sx={{
            width: 44,
            height: 44,
            bgcolor: "background.paper",
            boxShadow: tokens.cardShadow,
            color: tokens.ink,
            "&:hover": { bgcolor: tokens.surfaceMuted },
            ...sx,
          }}
        >
          <Badge
            color="error"
            badgeContent={unread}
            max={99}
            overlap="circular"
            invisible={!unread}
            sx={{ "& .MuiBadge-badge": { fontWeight: 600, fontSize: "0.68rem", minWidth: 18, height: 18 } }}
          >
            <NotificationsNoneRoundedIcon />
          </Badge>
        </IconButton>
      </Tooltip>

      <Popover
        id="lc-notifications-popover"
        open={openState}
        anchorEl={anchorEl}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            role: "dialog",
            "aria-label": "Latest notifications",
            sx: {
              mt: 1.25,
              width: 380,
              maxWidth: "calc(100vw - 24px)",
              borderRadius: tokens.radius,
              boxShadow: "0 12px 40px rgba(41, 45, 50, 0.14)",
              overflow: "hidden",
            },
          },
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, px: 2.5, pt: 2, pb: 1.25 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, color: tokens.ink }}>
              Notifications
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {unread ? `${unread} unread` : "You are all caught up"}
            </Typography>
          </Box>
          <Button
            size="small"
            onClick={markAllRead}
            disabled={busy || !unread}
            startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <DoneAllRoundedIcon fontSize="small" />}
            sx={{ borderRadius: tokens.pill, whiteSpace: "nowrap" }}
          >
            Mark all as read
          </Button>
        </Box>
        <Divider />

        <Box sx={{ maxHeight: 420, overflowY: "auto" }} aria-live="polite" aria-busy={loading ? "true" : "false"}>
          {loading && !items.length ? (
            <Box sx={{ py: 5, display: "grid", placeItems: "center" }}>
              <CircularProgress size={24} aria-label="Loading notifications" />
            </Box>
          ) : error && !items.length ? (
            <Box sx={{ px: 2.5, py: 3 }}>
              <Typography variant="body2" color="text.secondary">
                {isNotAvailable(error)
                  ? "Notifications are not available yet. Try again in a moment."
                  : error.message || "Could not load notifications."}
              </Typography>
              <Button size="small" onClick={loadLatest} sx={{ mt: 1, borderRadius: tokens.pill }}>
                Try again
              </Button>
            </Box>
          ) : !items.length ? (
            <Box sx={{ px: 2.5, py: 5, textAlign: "center" }}>
              <Box
                sx={{
                  width: 48,
                  height: 48,
                  mx: "auto",
                  mb: 1.25,
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  bgcolor: tokens.accentSoft,
                  color: tokens.accent,
                }}
                aria-hidden="true"
              >
                <NotificationsNoneRoundedIcon />
              </Box>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                No notifications yet
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Bookings, roster changes and account updates appear here.
              </Typography>
            </Box>
          ) : (
            <List disablePadding aria-label="Latest notifications">
              {items.map((n) => (
                <ListItemButton
                  key={n._id}
                  onClick={() => onItemClick(n)}
                  alignItems="flex-start"
                  sx={{
                    px: 2.5,
                    py: 1.5,
                    borderBottom: `1px solid ${tokens.line}`,
                    bgcolor: isUnread(n) ? tokens.accentSoft : "transparent",
                    "&:hover": { bgcolor: isUnread(n) ? tokens.accentSoft : tokens.surfaceMuted, filter: "brightness(0.985)" },
                  }}
                >
                  <NotificationItem notification={n} dense />
                </ListItemButton>
              ))}
            </List>
          )}
        </Box>

        <Box sx={{ p: 1.5 }}>
          <Button fullWidth variant="contained" onClick={viewAll} sx={{ ...darkPillSx, py: 1 }}>
            View all notifications
          </Button>
        </Box>
      </Popover>
    </>
  );
}

export { NotificationBell };
