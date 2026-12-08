// One notification row (used by the bell popover and the notifications page).
import React from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";
import { severityKey, isUnread, relativeTime, tokens, SEVERITY_LABELS } from "./notificationUtils";

export function SeverityDot({ severity, unread = true, size = 10 }) {
  const theme = useTheme();
  const color = theme.palette[severityKey(severity)].main;
  return (
    <Box
      component="span"
      aria-hidden="true"
      sx={{
        width: size,
        height: size,
        borderRadius: "50%",
        flexShrink: 0,
        bgcolor: unread ? color : "transparent",
        border: `2px solid ${color}`,
        display: "inline-block",
      }}
    />
  );
}

// Compact content block: dot, title, body, time. Wrap it in a button/list item at the call site.
export default function NotificationItem({ notification: n, dense = false, now }) {
  const unread = isUnread(n);
  return (
    <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start", minWidth: 0, width: "100%" }}>
      <Box sx={{ pt: dense ? 0.75 : 0.9 }}>
        <SeverityDot severity={n.severity} unread={unread} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          variant="body2"
          sx={{ fontWeight: unread ? 600 : 500, color: unread ? tokens.ink : "text.secondary", lineHeight: 1.4, wordBreak: "break-word" }}
        >
          <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
            {unread ? "Unread. " : ""}
            {SEVERITY_LABELS[n.severity] ? `${SEVERITY_LABELS[n.severity]}. ` : ""}
          </Box>
          {n.title}
        </Typography>
        {n.body ? (
          <Typography
            variant="caption"
            color="text.secondary"
            component="p"
            sx={{
              mt: 0.25,
              lineHeight: 1.45,
              wordBreak: "break-word",
              ...(dense ? { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" } : {}),
            }}
          >
            {n.body}
          </Typography>
        ) : null}
        <Typography variant="caption" sx={{ display: "block", mt: 0.5, color: "text.disabled" }} title={n.createdAt ? new Date(n.createdAt).toLocaleString() : undefined}>
          {relativeTime(n.createdAt, now)}
        </Typography>
      </Box>
    </Box>
  );
}
