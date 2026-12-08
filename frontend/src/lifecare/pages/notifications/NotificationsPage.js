// /notifications (every role): the signed-in user's in-app notifications, newest first.
import React, { useEffect, useState } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Pagination from "@mui/material/Pagination";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import DoneAllRoundedIcon from "@mui/icons-material/DoneAllRounded";
import DoneRoundedIcon from "@mui/icons-material/DoneRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import api from "../../api/client";
import useAsync from "../../hooks/useAsync";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock } from "../../components";
import NotificationItem from "../../components/notifications/NotificationItem";
import {
  tokens,
  darkPillSx,
  softCardSx,
  rowsOf,
  safeLink,
  isUnread,
  isNotAvailable,
  announceNotificationsChanged,
  NOTIFICATIONS_CHANGED_EVENT,
} from "../../components/notifications/notificationUtils";

const PAGE_SIZE = 20;

export default function NotificationsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState(null);
  const [busyAll, setBusyAll] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const list = useAsync(
    () => api.get("/notifications", { unread: tab === "unread" ? "true" : undefined, page, limit: PAGE_SIZE }),
    [tab, page]
  );

  // Refresh when the bell marks something read elsewhere.
  const { reload } = list;
  useEffect(() => {
    const onChanged = (e) => {
      if (!e?.detail?.fromPage) reload();
    };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
  }, [reload]);

  const rows = rowsOf(list.data);
  const total = Number(list.data?.total ?? rows.length) || 0;
  const unread = Number(list.data?.unread ?? 0) || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const changeTab = (_, value) => {
    setTab(value);
    setPage(1);
  };

  const markRead = async (n) => {
    setActionError(null);
    setBusyId(n._id);
    try {
      await api.post(`/notifications/${n._id}/read`);
      const readAt = new Date().toISOString();
      const nextUnread = Math.max(0, unread - 1);
      list.setData((d) => (d ? {
        ...d,
        unread: nextUnread,
        data: rowsOf(d).map((x) => (x._id === n._id ? { ...x, readAt } : x)),
      } : d));
      announceNotificationsChanged({ unread: nextUnread, fromPage: true });
      if (tab === "unread") list.reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusyId(null);
    }
  };

  const open = async (n) => {
    const link = safeLink(n.link);
    if (isUnread(n)) {
      api
        .post(`/notifications/${n._id}/read`)
        .then(() => announceNotificationsChanged({ unread: Math.max(0, unread - 1), fromPage: true }))
        .catch(() => {});
    }
    if (link) navigate(link);
  };

  const markAll = async () => {
    setActionError(null);
    setBusyAll(true);
    try {
      await api.post("/notifications/read-all");
      announceNotificationsChanged({ unread: 0, fromPage: true });
      list.reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusyAll(false);
    }
  };

  const notReady = isNotAvailable(list.error);

  return (
    <Box>
      <PageHeader
        title="Notifications"
        subtitle="Updates about bookings, rosters and your account. Choose what you receive in your profile."
        actions={
          <>
            <Button
              component={RouterLink}
              to="/profile#notifications"
              startIcon={<TuneRoundedIcon />}
              sx={{ borderRadius: tokens.pill, bgcolor: "background.paper", boxShadow: tokens.cardShadow, px: 2 }}
            >
              Preferences
            </Button>
            <Button
              variant="contained"
              onClick={markAll}
              disabled={busyAll || !unread}
              startIcon={busyAll ? <CircularProgress size={16} color="inherit" /> : <DoneAllRoundedIcon />}
              sx={darkPillSx}
            >
              Mark all as read
            </Button>
          </>
        }
      />

      <Card sx={{ ...softCardSx, overflow: "hidden" }}>
        <Box sx={{ px: { xs: 1.5, sm: 2.5 }, pt: 1, borderBottom: `1px solid ${tokens.line}` }}>
          <Tabs value={tab} onChange={changeTab} aria-label="Filter notifications">
            <Tab value="all" label="All" />
            <Tab
              value="unread"
              label={
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <span>Unread</span>
                  {unread ? <Chip size="small" color="error" label={unread} sx={{ height: 20, fontWeight: 600 }} /> : null}
                </Stack>
              }
            />
          </Tabs>
        </Box>

        <Box sx={{ p: { xs: 1.5, sm: 2.5 } }}>
          {actionError ? <ErrorAlert error={actionError} /> : null}
          {list.error && !notReady ? <ErrorAlert error={list.error} onRetry={list.reload} /> : null}

          {list.loading && !list.data ? (
            <LoadingBlock label="Loading notifications..." />
          ) : notReady ? (
            <EmptyState
              compact
              icon={NotificationsNoneRoundedIcon}
              title="Notifications are not available yet"
              message="The notification service is starting. Try again in a moment."
              action={<Button onClick={list.reload}>Try again</Button>}
              sx={{ border: "none" }}
            />
          ) : rows.length === 0 && !list.error ? (
            <EmptyState
              icon={NotificationsNoneRoundedIcon}
              title={tab === "unread" ? "No unread notifications" : "No notifications yet"}
              message={
                tab === "unread"
                  ? "You are all caught up."
                  : "Bookings, roster changes and account updates for your role will appear here."
              }
              sx={{ border: "none" }}
            />
          ) : (
            <Stack component="ul" spacing={1.25} sx={{ listStyle: "none", m: 0, p: 0 }} aria-label="Notifications">
              {rows.map((n) => {
                const unreadRow = isUnread(n);
                const link = safeLink(n.link);
                return (
                  <Box
                    component="li"
                    key={n._id}
                    sx={{
                      display: "flex",
                      flexDirection: { xs: "column", sm: "row" },
                      alignItems: { xs: "stretch", sm: "center" },
                      gap: 1.5,
                      p: { xs: 1.5, sm: 2 },
                      borderRadius: tokens.radiusSm,
                      bgcolor: unreadRow ? tokens.accentSoft : tokens.surfaceMuted,
                    }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <NotificationItem notification={n} />
                    </Box>
                    <Stack direction="row" spacing={1} sx={{ flexShrink: 0, justifyContent: { xs: "flex-end", sm: "flex-start" } }}>
                      {link ? (
                        <Button
                          size="small"
                          onClick={() => open(n)}
                          endIcon={<OpenInNewRoundedIcon fontSize="small" />}
                          sx={{ borderRadius: tokens.pill, bgcolor: "background.paper", px: 1.75 }}
                          aria-label={`Open: ${n.title}`}
                        >
                          Open
                        </Button>
                      ) : null}
                      {unreadRow ? (
                        <Tooltip title="Mark as read">
                          <span>
                            <Button
                              size="small"
                              onClick={() => markRead(n)}
                              disabled={busyId === n._id}
                              startIcon={busyId === n._id ? <CircularProgress size={14} color="inherit" /> : <DoneRoundedIcon fontSize="small" />}
                              sx={{ borderRadius: tokens.pill, bgcolor: "background.paper", px: 1.75 }}
                              aria-label={`Mark as read: ${n.title}`}
                            >
                              Read
                            </Button>
                          </span>
                        </Tooltip>
                      ) : null}
                    </Stack>
                  </Box>
                );
              })}
            </Stack>
          )}

          {total > PAGE_SIZE ? (
            <Box sx={{ display: "flex", justifyContent: "center", mt: 2.5 }}>
              <Pagination
                count={pages}
                page={Math.min(page, pages)}
                onChange={(_, p) => setPage(p)}
                shape="rounded"
                color="primary"
                aria-label="Notification pages"
              />
            </Box>
          ) : null}
          {rows.length ? (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5, textAlign: "center" }}>
              {total} notification{total === 1 ? "" : "s"}
              {tab === "all" && unread ? `, ${unread} unread` : ""}
            </Typography>
          ) : null}
        </Box>
      </Card>
    </Box>
  );
}
