// Navigation config (owner: SUP-FE). Roles mirror the route table in App.js / CONTRACT.md.
import { matchPath } from "react-router-dom";
import TodayRoundedIcon from "@mui/icons-material/TodayRounded";
import CalendarMonthRoundedIcon from "@mui/icons-material/CalendarMonthRounded";
import EventAvailableRoundedIcon from "@mui/icons-material/EventAvailableRounded";
import PeopleAltRoundedIcon from "@mui/icons-material/PeopleAltRounded";
import NotificationsActiveRoundedIcon from "@mui/icons-material/NotificationsActiveRounded";
import EventNoteRoundedIcon from "@mui/icons-material/EventNoteRounded";
import EventBusyRoundedIcon from "@mui/icons-material/EventBusyRounded";
import SpaceDashboardRoundedIcon from "@mui/icons-material/SpaceDashboardRounded";
import InsightsRoundedIcon from "@mui/icons-material/InsightsRounded";
import CompareArrowsRoundedIcon from "@mui/icons-material/CompareArrowsRounded";
import ScienceRoundedIcon from "@mui/icons-material/ScienceRounded";
import ViewWeekRoundedIcon from "@mui/icons-material/ViewWeekRounded";
import StoreMallDirectoryRoundedIcon from "@mui/icons-material/StoreMallDirectoryRounded";
import ManageAccountsRoundedIcon from "@mui/icons-material/ManageAccountsRounded";
import CategoryRoundedIcon from "@mui/icons-material/CategoryRounded";
import PolicyRoundedIcon from "@mui/icons-material/PolicyRounded";
import ReceiptLongRoundedIcon from "@mui/icons-material/ReceiptLongRounded";
import MarkEmailUnreadRoundedIcon from "@mui/icons-material/MarkEmailUnreadRounded";
import { ROLE_GROUPS } from "../auth/AuthContext";

const { admin, audit, management, frontDesk, provider } = ROLE_GROUPS;

export const NAV_GROUPS = [
  {
    id: "admin",
    label: "Administration",
    items: [
      { path: "/admin/users", label: "Users", icon: ManageAccountsRoundedIcon, roles: admin },
      { path: "/admin/master-data", label: "Clinics and services", icon: CategoryRoundedIcon, roles: admin },
      { path: "/admin/policies", label: "Policies", icon: PolicyRoundedIcon, roles: admin },
      { path: "/admin/audit", label: "Audit log", icon: ReceiptLongRoundedIcon, roles: audit },
      { path: "/admin/notifications", label: "Notifications", icon: MarkEmailUnreadRoundedIcon, roles: admin },
    ],
  },
  {
    id: "management",
    label: "Management",
    items: [
      { path: "/manager", label: "Operations", icon: SpaceDashboardRoundedIcon, roles: management },
      { path: "/manager/analytics", label: "Analytics", icon: InsightsRoundedIcon, roles: management },
      { path: "/manager/compare", label: "Compare clinics", icon: CompareArrowsRoundedIcon, roles: management },
      { path: "/manager/scenarios", label: "Scenarios", icon: ScienceRoundedIcon, roles: management },
      { path: "/manager/rosters", label: "Rosters", icon: ViewWeekRoundedIcon, roles: management },
      { path: "/manager/clinic-setup", label: "Clinic setup", icon: StoreMallDirectoryRoundedIcon, roles: management },
    ],
  },
  {
    id: "frontDesk",
    label: "Front desk",
    items: [
      { path: "/reception", label: "Today", icon: TodayRoundedIcon, roles: frontDesk },
      { path: "/reception/schedule", label: "Schedule", icon: CalendarMonthRoundedIcon, roles: frontDesk },
      { path: "/reception/book", label: "Book appointment", icon: EventAvailableRoundedIcon, roles: frontDesk },
      { path: "/patients", label: "Patients", icon: PeopleAltRoundedIcon, roles: frontDesk },
      { path: "/manager/reminders", label: "Reminders", icon: NotificationsActiveRoundedIcon, roles: frontDesk },
    ],
  },
  {
    id: "provider",
    label: "My work",
    items: [
      { path: "/provider", label: "My sessions", icon: EventNoteRoundedIcon, roles: provider },
      { path: "/provider/availability", label: "My availability", icon: EventBusyRoundedIcon, roles: provider },
    ],
  },
];

// Group order per role (role home group first).
const GROUP_ORDER = {
  Admin: ["admin", "management", "frontDesk"],
  ClinicManager: ["management", "frontDesk", "admin"],
  Receptionist: ["frontDesk"],
  Provider: ["provider"],
};

export function navGroupsFor(role) {
  const order = GROUP_ORDER[role] || [];
  return order
    .map((id) => NAV_GROUPS.find((g) => g.id === id))
    .filter(Boolean)
    .map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) }))
    .filter((g) => g.items.length > 0);
}

export const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

// Most specific nav item whose path is a prefix of pathname (for "selected" state).
export function activeNavPath(pathname, items = ALL_NAV_ITEMS) {
  let best = null;
  items.forEach((i) => {
    if (pathname === i.path || pathname.startsWith(`${i.path}/`)) {
      if (!best || i.path.length > best.length) best = i.path;
    }
  });
  return best;
}

// Route access (mirrors App.js) - used to decide whether a "from" location is safe after login.
const ROUTE_ACCESS = [
  { pattern: "/profile", roles: ROLE_GROUPS.all },
  { pattern: "/notifications", roles: ROLE_GROUPS.all },
  { pattern: "/appointments/:id", roles: frontDesk },
  { pattern: "/patients/:id", roles: frontDesk },
  ...NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ pattern: i.path, roles: i.roles }))),
];

export function canAccessPath(role, pathname) {
  if (!role || !pathname) return false;
  const route = ROUTE_ACCESS.find((r) => matchPath(r.pattern, pathname));
  return !!route && route.roles.includes(role);
}

const EXTRA_TITLES = [
  { pattern: "/profile", title: "My profile" },
  { pattern: "/notifications", title: "Notifications" },
  { pattern: "/appointments/:id", title: "Appointment" },
  { pattern: "/patients/:id", title: "Patient record" },
];

export function titleForPath(pathname) {
  const exact = ALL_NAV_ITEMS.find((i) => i.path === pathname);
  if (exact) return exact.label;
  const extra = EXTRA_TITLES.find((e) => matchPath(e.pattern, pathname));
  if (extra) return extra.title;
  const prefix = activeNavPath(pathname);
  const item = prefix && ALL_NAV_ITEMS.find((i) => i.path === prefix);
  return item ? item.label : "LifeCare";
}

const navConfig = { NAV_GROUPS, navGroupsFor, titleForPath, activeNavPath };
export default navConfig;
