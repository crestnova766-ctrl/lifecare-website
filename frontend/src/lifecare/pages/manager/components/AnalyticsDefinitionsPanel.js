import React from "react";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import MenuBookOutlinedIcon from "@mui/icons-material/MenuBookOutlined";
import { DEFAULT_DEFINITIONS } from "./AnalyticsHelpers";

function Row({ term, children }) {
  if (!children) return null;
  return (
    <>
      <Typography component="dt" variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
        {term}
      </Typography>
      <Typography component="dd" variant="body2" sx={{ m: 0 }}>
        {children}
      </Typography>
    </>
  );
}

/** Expandable list of KPI definitions (numerator, denominator, exclusions). */
export default function AnalyticsDefinitionsPanel({ definitions, defaultExpanded = false, title = "KPI definitions" }) {
  const defs = definitions && definitions.length ? definitions : DEFAULT_DEFINITIONS;
  return (
    <Accordion defaultExpanded={defaultExpanded} elevation={1} disableGutters sx={{ mt: 2.5, borderRadius: "22px !important", "&::before": { display: "none" }, overflow: "hidden", px: { xs: 0.5, sm: 1 } }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls="kpi-definitions-content" id="kpi-definitions-header">
        <MenuBookOutlinedIcon fontSize="small" sx={{ mr: 1, color: "primary.main" }} />
        <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
      </AccordionSummary>
      <AccordionDetails id="kpi-definitions-content">
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Every figure uses these definitions. Appointments are included when their scheduled start falls inside the selected period.
        </Typography>
        <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" } }}>
          {defs.map((d) => (
            <Box
              key={d.key || d.name}
              component="section"
              aria-label={d.name}
              sx={{ bgcolor: "#F9FAFA", borderRadius: "16px", p: 1.75, minWidth: 0 }}
            >
              <Typography variant="subtitle2" component="h3">
                {d.name}
              </Typography>
              {d.description && (
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1, fontFamily: "monospace" }}>
                  {d.description}
                </Typography>
              )}
              <Box
                component="dl"
                sx={{ m: 0, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "110px 1fr" }, columnGap: 1.5, rowGap: 0.5 }}
              >
                <Row term="Numerator">{d.numerator}</Row>
                <Row term="Denominator">{d.denominator}</Row>
                <Row term="Exclusions">{d.exclusions}</Row>
              </Box>
            </Box>
          ))}
        </Box>
      </AccordionDetails>
    </Accordion>
  );
}
