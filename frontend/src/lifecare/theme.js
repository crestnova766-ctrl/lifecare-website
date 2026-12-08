// LifeCare theme (MUI 7). Clean soft dashboard style: Poppins, ink #292D32, light canvas, rounded white cards,
// dark pill primary buttons, LifeCare green accent. Status colours stay semantic (red errors, amber warnings).
// All design tokens live in `brand`: change `accent*` here to re-colour the whole app.
import { createTheme, alpha } from "@mui/material/styles";

const ACCENT = "#17804F"; // vivid green, 4.9:1 on white (WCAG AA for text)
const ACCENT_DARK = "#0F5E39";
const ACCENT_LIGHT = "#3FAE7A";
const INK = "#292D32";

export const brand = {
  // Legacy keys (still used by pages): keep.
  green900: "#103D14",
  green800: "#1B5E20",
  green700: "#2E7D32",
  green500: "#4CAF50",
  green100: "#DCEFE0",
  green50: "#EEF6F0",
  teal: "#00796B",
  bg: "#F4F5F7",
  slate: INK,
  slateSoft: "#5F6670",
  gradient: `linear-gradient(160deg, ${ACCENT_DARK} 0%, ${ACCENT} 60%, ${ACCENT_LIGHT} 100%)`,
  // Design tokens (UI refresh 2026-11-20).
  ink: INK,
  inkSoft: "#5F6670",
  canvas: "#F4F5F7",
  surface: "#FFFFFF",
  surfaceMuted: "#F9FAFA",
  line: "#ECEEF1",
  accent: ACCENT,
  accentDark: ACCENT_DARK,
  accentLight: ACCENT_LIGHT,
  accentSoft: "#E7F5EE",
  softGradient: "linear-gradient(160deg, #E6F6EE 0%, #CDEEDD 100%)",
  cardShadow: "0 1px 2px rgba(41, 45, 50, 0.04), 0 8px 24px rgba(41, 45, 50, 0.05)",
  radius: 22,
  pill: 999,
  chartStroke: ACCENT,
  chartFill: alpha(ACCENT, 0.18),
  logoGradient: `linear-gradient(145deg, ${ACCENT_LIGHT} 0%, ${ACCENT} 55%, ${ACCENT_DARK} 100%)`,
};

const FONT = '"Poppins", "Inter", "Roboto", "Helvetica Neue", Arial, sans-serif';

const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: ACCENT, light: ACCENT_LIGHT, dark: ACCENT_DARK, contrastText: "#FFFFFF" },
    secondary: { main: "#0E7C6B", light: "#4FA89A", dark: "#08564A", contrastText: "#FFFFFF" },
    success: { main: "#2E8B57", light: "#5DB17F", dark: "#1D6B40", contrastText: "#FFFFFF" },
    info: { main: "#2F6FB0", light: "#6E9DD0", dark: "#1F4E80", contrastText: "#FFFFFF" },
    warning: { main: "#D98200", light: "#F2B04C", dark: "#8A5300", contrastText: "#1F1300" },
    error: { main: "#D32F2F", light: "#EF6B6B", dark: "#9A1C1C", contrastText: "#FFFFFF" },
    background: { default: brand.canvas, paper: brand.surface },
    text: { primary: INK, secondary: brand.inkSoft, disabled: "#A3A9B1" },
    divider: brand.line,
    action: { hover: alpha(INK, 0.04), selected: alpha(ACCENT, 0.1) },
    ink: { main: INK, light: "#4A4F56", dark: "#1B1E22", contrastText: "#FFFFFF" },
  },
  shape: { borderRadius: 14 },
  typography: {
    fontFamily: FONT,
    h1: { fontWeight: 500, fontSize: "2.25rem", letterSpacing: "-0.02em" },
    h2: { fontWeight: 500, fontSize: "1.9rem", letterSpacing: "-0.02em" },
    h3: { fontWeight: 500, fontSize: "1.6rem", letterSpacing: "-0.015em" },
    h4: { fontWeight: 500, fontSize: "1.5rem", letterSpacing: "-0.01em" },
    h5: { fontWeight: 500, fontSize: "1.3rem", letterSpacing: "-0.01em" },
    h6: { fontWeight: 500, fontSize: "1.08rem" },
    subtitle1: { fontWeight: 500 },
    subtitle2: { fontWeight: 600 },
    body1: { fontSize: "0.95rem" },
    body2: { fontSize: "0.875rem" },
    overline: { fontWeight: 500, letterSpacing: "0.06em" },
    button: { fontWeight: 500, textTransform: "none", letterSpacing: 0 },
    caption: { letterSpacing: 0 },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: brand.canvas, WebkitFontSmoothing: "antialiased", MozOsxFontSmoothing: "grayscale" },
        "#root": { minHeight: "100vh" },
      },
    },
    MuiAppBar: {
      defaultProps: { elevation: 0, color: "inherit" },
      styleOverrides: {
        root: {
          backgroundColor: alpha(brand.canvas, 0.86),
          backdropFilter: "blur(10px)",
          color: INK,
          borderBottom: "none",
        },
      },
    },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { backgroundImage: "none" },
        rounded: { borderRadius: 18 },
        outlined: { borderColor: brand.line },
        elevation1: { boxShadow: brand.cardShadow },
      },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: { border: "none", boxShadow: brand.cardShadow, borderRadius: brand.radius, backgroundColor: brand.surface },
      },
      variants: [
        // Pages use variant="outlined": keep it borderless and soft to match the refresh.
        { props: { variant: "outlined" }, style: { border: "none", boxShadow: brand.cardShadow } },
      ],
    },
    MuiCardHeader: {
      styleOverrides: {
        root: { padding: "20px 24px 8px" },
        title: { fontWeight: 500, fontSize: "1.1rem" },
        subheader: { fontSize: "0.82rem" },
      },
    },
    MuiCardContent: {
      styleOverrides: { root: { padding: 24, "&:last-child": { paddingBottom: 24 } } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: brand.pill, paddingInline: 20, minHeight: 40, fontWeight: 500 },
        sizeSmall: { paddingInline: 14, minHeight: 32 },
        sizeLarge: { paddingInline: 28, minHeight: 50, fontSize: "1rem" },
        // Primary actions: dark ink pill (reference style). Other colours keep their semantics.
        containedPrimary: {
          backgroundColor: INK,
          color: "#FFFFFF",
          "&:hover": { backgroundColor: "#1B1E22" },
          "&.Mui-disabled": { backgroundColor: alpha(INK, 0.18), color: alpha("#FFFFFF", 0.9) },
        },
        outlined: { borderColor: brand.line, backgroundColor: brand.surface },
        outlinedPrimary: {
          color: INK,
          borderColor: alpha(INK, 0.16),
          "&:hover": { borderColor: alpha(INK, 0.4), backgroundColor: alpha(INK, 0.03) },
        },
        textPrimary: { color: ACCENT_DARK },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 12 } } },
    MuiFab: { styleOverrides: { root: { boxShadow: brand.cardShadow } } },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 500, borderRadius: brand.pill },
        sizeSmall: { height: 24, fontSize: "0.74rem" },
        outlined: { borderColor: brand.line, backgroundColor: brand.surface },
      },
    },
    MuiTextField: { defaultProps: { variant: "outlined" } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          backgroundColor: brand.surfaceMuted,
          borderRadius: 14,
          "& .MuiOutlinedInput-notchedOutline": { borderColor: brand.line },
          "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: alpha(INK, 0.28) },
          "&.Mui-focused": { backgroundColor: brand.surface },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: ACCENT, borderWidth: 2 },
        },
      },
    },
    MuiInputLabel: { styleOverrides: { root: { fontWeight: 400 } } },
    MuiSelect: { styleOverrides: { select: { borderRadius: 14 } } },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: { backgroundColor: brand.surface, borderRadius: brand.pill, padding: 3, gap: 2, boxShadow: `inset 0 0 0 1px ${brand.line}` },
        grouped: { border: "none !important", borderRadius: `${brand.pill}px !important`, margin: 0 },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: "none",
          fontWeight: 500,
          color: brand.inkSoft,
          paddingInline: 14,
          "&.Mui-selected": { backgroundColor: INK, color: "#FFFFFF", "&:hover": { backgroundColor: "#1B1E22" } },
        },
      },
    },
    MuiTableContainer: { styleOverrides: { root: { borderRadius: 18 } } },
    MuiTableHead: {
      styleOverrides: {
        root: {
          "& .MuiTableCell-head": {
            backgroundColor: brand.surfaceMuted,
            color: brand.inkSoft,
            fontWeight: 500,
            fontSize: "0.78rem",
            letterSpacing: "0.01em",
            borderBottom: `1px solid ${brand.line}`,
          },
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: brand.line, paddingTop: 14, paddingBottom: 14 },
        sizeSmall: { paddingTop: 10, paddingBottom: 10 },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          "&:last-of-type > .MuiTableCell-body": { borderBottom: "none" },
          "&.MuiTableRow-hover:hover": { backgroundColor: alpha(ACCENT, 0.04) },
        },
      },
    },
    MuiTablePagination: { styleOverrides: { root: { borderTop: `1px solid ${brand.line}` } } },
    MuiListItemButton: { styleOverrides: { root: { borderRadius: 14 } } },
    MuiMenu: {
      styleOverrides: { paper: { borderRadius: 18, boxShadow: "0 12px 40px rgba(41,45,50,0.12)", border: `1px solid ${brand.line}` } },
    },
    MuiMenuItem: { styleOverrides: { root: { borderRadius: 10, marginInline: 6 } } },
    MuiPopover: { styleOverrides: { paper: { borderRadius: 18 } } },
    MuiTooltip: {
      defaultProps: { arrow: false },
      styleOverrides: {
        tooltip: { backgroundColor: INK, fontSize: "0.78rem", borderRadius: 10, padding: "8px 12px", fontWeight: 400 },
        arrow: { color: INK },
      },
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 24, boxShadow: "0 24px 64px rgba(41,45,50,0.18)" } } },
    MuiDialogTitle: { styleOverrides: { root: { fontWeight: 500, fontSize: "1.2rem", padding: "22px 24px 10px" } } },
    MuiDialogContent: { styleOverrides: { root: { padding: "12px 24px" } } },
    MuiDialogActions: { styleOverrides: { root: { padding: "12px 24px 20px", gap: 6 } } },
    MuiDrawer: { styleOverrides: { paper: { borderRight: "none" } } },
    MuiAlert: {
      styleOverrides: {
        root: { borderRadius: 16, alignItems: "center" },
        standardSuccess: { backgroundColor: brand.accentSoft },
      },
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 44 },
        indicator: { height: 3, borderRadius: 3, backgroundColor: INK },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: "none",
          fontWeight: 500,
          minHeight: 44,
          color: brand.inkSoft,
          "&.Mui-selected": { color: INK },
        },
      },
    },
    MuiLinearProgress: { styleOverrides: { root: { borderRadius: 4, backgroundColor: brand.line } } },
    MuiSwitch: {
      styleOverrides: {
        switchBase: { "&.Mui-checked + .MuiSwitch-track": { opacity: 1, backgroundColor: ACCENT } },
        track: { borderRadius: 12 },
      },
    },
    MuiAccordion: {
      defaultProps: { disableGutters: true, elevation: 0 },
      styleOverrides: { root: { borderRadius: 18, "&:before": { display: "none" } } },
    },
    MuiAvatar: { styleOverrides: { root: { fontWeight: 500 } } },
    MuiBadge: { styleOverrides: { badge: { fontWeight: 600 } } },
    MuiSkeleton: { styleOverrides: { root: { borderRadius: 10 } } },
  },
});

export default theme;
export { theme };
