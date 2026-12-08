import React from "react";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import IconButton from "@mui/material/IconButton";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { KPI_META, findDefinition, kpiCaption, kpiDisplay } from "./AnalyticsHelpers";
import { chartColors } from "../../../components/charts";

export function DefinitionTooltipContent({ def }) {
  if (!def) return null;
  return (
    <Box sx={{ p: 0.5, maxWidth: 320 }}>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
        {def.name}
      </Typography>
      {def.description && (
        <Typography variant="body2" sx={{ mb: 0.5 }}>
          {def.description}
        </Typography>
      )}
      {def.numerator && (
        <Typography variant="body2">
          <strong>Numerator:</strong> {def.numerator}
        </Typography>
      )}
      {def.denominator && (
        <Typography variant="body2">
          <strong>Denominator:</strong> {def.denominator}
        </Typography>
      )}
      {def.exclusions && (
        <Typography variant="body2">
          <strong>Excludes:</strong> {def.exclusions}
        </Typography>
      )}
    </Box>
  );
}

function AnalyticsKpiCard({ meta, kpis, definition, onClick, selected }) {
  const value = kpiDisplay(kpis, meta);
  const caption = kpiCaption(kpis, meta);
  const negative = meta.key === "noShowRate";
  return (
    <Card
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        position: "relative",
        outline: selected ? `2px solid ${chartColors.accent}` : "none",
        outlineOffset: -2,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 1, px: 2.5, pt: 2.25 }}>
        <Typography variant="body1" sx={{ fontWeight: 400, color: chartColors.ink, pt: 0.5 }}>
          {meta.label}
        </Typography>
        <Tooltip title={<DefinitionTooltipContent def={definition} />} arrow enterTouchDelay={0} leaveTouchDelay={6000}>
          <IconButton
            size="small"
            aria-label={`Definition of ${meta.label}`}
            sx={{
              bgcolor: "#FFFFFF",
              border: "1px solid",
              borderColor: "divider",
              borderRadius: "50%",
              width: 36,
              height: 36,
              boxShadow: "0 2px 6px rgba(41,45,50,0.06)",
              mr: -0.5,
            }}
          >
            <InfoOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      <CardActionArea
        onClick={onClick}
        aria-label={`${meta.label}: ${value}. Show matching appointments`}
        sx={{
          flexGrow: 1,
          px: 2.5,
          pb: 2.25,
          pt: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "flex-end",
          borderRadius: 0,
        }}
      >
        <Typography
          component="p"
          sx={{ fontSize: { xs: "2rem", sm: "2.4rem" }, fontWeight: 400, lineHeight: 1.15, letterSpacing: "-0.02em", color: chartColors.ink }}
        >
          {value}
        </Typography>
        <Typography variant="body2" sx={{ minHeight: 22, mt: 0.5, color: negative ? chartColors.red : chartColors.accent, fontWeight: 500 }}>
          {caption || " "}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ mt: 0.25 }}>
          View records
        </Typography>
      </CardActionArea>
    </Card>
  );
}

export default function AnalyticsKpiCards({ kpis, definitions, onSelect, selectedKey }) {
  return (
    <Box
      sx={{
        display: "grid",
        gap: { xs: 2, md: 2.5 },
        gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" },
        mb: 2.5,
      }}
    >
      {KPI_META.map((meta) => (
        <AnalyticsKpiCard
          key={meta.key}
          meta={meta}
          kpis={kpis}
          definition={findDefinition(definitions, meta)}
          onClick={() => onSelect(meta)}
          selected={selectedKey === meta.key}
        />
      ))}
    </Box>
  );
}
