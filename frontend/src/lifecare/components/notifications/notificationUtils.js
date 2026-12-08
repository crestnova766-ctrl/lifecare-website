// Shared helpers for the notification UI (bell, notifications page, admin settings, profile preferences).
import { brand } from "../../theme";
import { fmtDate } from "../../utils/format";

const b = brand || {};
const px = (v, fallback) => (typeof v === "number" ? `${v}px` : v || fallback);

// Design tokens with fallbacks so the notification UI renders even before the theme refresh lands.
export const tokens = {
  ink: b.ink || "#292D32",
  inkSoft: b.inkSoft || "#5F6670",
  canvas: b.canvas || "#F4F5F7",
  surfaceMuted: b.surfaceMuted || "#F9FAFA",
  line: b.line || "#ECEEF1",
  accent: b.accent || "#17804F",
  accentSoft: b.accentSoft || "#E7F5EE",
  softGradient: b.softGradient || "linear-gradient(160deg, #E6F6EE 0%, #CDEEDD 100%)",
  cardShadow: b.cardShadow || "0 1px 2px rgba(41, 45, 50, 0.04), 0 8px 24px rgba(41, 45, 50, 0.05)",
  radius: px(b.radius, "22px"),
  radiusSm: "14px",
  pill: px(b.pill, "999px"),
};

// Dark pill call-to-action (reference style).
export const darkPillSx = {
  bgcolor: tokens.ink,
  color: "#FFFFFF",
  borderRadius: tokens.pill,
  px: 2.5,
  boxShadow: "none",
  "&:hover": { bgcolor: "#1B1E22", boxShadow: "none" },
  "&.Mui-disabled": { bgcolor: "action.disabledBackground", color: "action.disabled" },
};

// Soft white card used across the notification screens.
export const softCardSx = {
  borderRadius: tokens.radius,
  border: "none",
  boxShadow: tokens.cardShadow,
  bgcolor: "background.paper",
};

// Window event fired whenever notifications are read, so the bell and the page stay in step.
export const NOTIFICATIONS_CHANGED_EVENT = "lifecare:notifications-changed";

export function announceNotificationsChanged(detail) {
  try {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED_EVENT, { detail }));
  } catch (_) {
    /* ignore */
  }
}

// severity -> MUI palette key
export const SEVERITY_PALETTE = { info: "info", success: "success", warning: "warning", error: "error" };
export const severityKey = (s) => SEVERITY_PALETTE[s] || "info";
export const SEVERITY_LABELS = { info: "Information", success: "Done", warning: "Needs attention", error: "Problem" };

export const isUnread = (n) => Boolean(n) && !n.readAt;

// Only follow internal app links ("/appointments/123"), never external or protocol-relative URLs.
export function safeLink(link) {
  if (typeof link !== "string") return null;
  const l = link.trim();
  if (!l.startsWith("/") || l.startsWith("//")) return null;
  return l;
}

// "just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", then a date.
export function relativeTime(value, now = Date.now()) {
  if (!value) return "";
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return "";
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  return fmtDate(value);
}

// Rows from list responses ({ data: [...] }) or a bare array.
export const rowsOf = (body) => (Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : []);

// Friendly message when the notifications API is not deployed yet (404) instead of a raw error.
export function isNotAvailable(error) {
  return Boolean(error) && (error.status === 404 || error.code === "NOT_FOUND");
}
