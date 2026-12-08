import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Box from "@mui/material/Box";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import api from "../../api/client";
import useAsync from "../../hooks/useAsync";
import { PageHeader } from "../../components";
import ClinicsTab from "./components/ClinicsTab";
import ServicesTab from "./components/ServicesTab";
import ProvidersTab from "./components/ProvidersTab";
import ReasonsTab from "./components/ReasonsTab";
import Toast from "./components/Toast";
import { listOf } from "./components/formUtils";
import { brand } from "../../theme";

const TABS = [
  { value: "clinics", label: "Clinics" },
  { value: "services", label: "Services" },
  { value: "providers", label: "Providers" },
  { value: "reasons", label: "Cancellation reasons" },
];

export default function MasterDataPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get("tab")) ? params.get("tab") : "clinics";
  const [toast, setToast] = useState(null);

  const clinicsReq = useAsync(() => api.get("/clinics"), []);
  const servicesReq = useAsync(() => api.get("/services"), []);
  const providersReq = useAsync(() => api.get("/providers"), []);
  const reasonsReq = useAsync(() => api.get("/cancellation-reasons"), []);

  const clinics = useMemo(() => listOf(clinicsReq.data), [clinicsReq.data]);
  const services = useMemo(() => listOf(servicesReq.data), [servicesReq.data]);
  const providers = useMemo(() => listOf(providersReq.data), [providersReq.data]);
  const reasons = useMemo(() => listOf(reasonsReq.data), [reasonsReq.data]);

  const onToast = (message) => setToast({ message });

  return (
    <Box>
      <PageHeader title="Clinics and services" subtitle="The clinics, services, providers and cancellation reasons that every other screen uses" />
      <Box sx={{ mb: 2.5, maxWidth: "100%", display: "inline-flex", bgcolor: "background.paper", borderRadius: "999px", p: 0.5, boxShadow: brand.cardShadow }}>
        <Tabs
          value={tab}
          onChange={(_, v) => setParams({ tab: v }, { replace: true })}
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          aria-label="Clinics and services sections"
          sx={{
            minHeight: 40,
            "& .MuiTabs-indicator": { display: "none" },
            "& .MuiTab-root": { minHeight: 40, borderRadius: "999px", px: 2.25, transition: "background-color 120ms ease" },
            "& .MuiTab-root.Mui-selected": { bgcolor: brand.ink, color: "#FFFFFF" },
          }}
        >
          {TABS.map((t) => (
            <Tab key={t.value} value={t.value} label={t.label} id={`md-tab-${t.value}`} aria-controls={`md-panel-${t.value}`} />
          ))}
        </Tabs>
      </Box>
      <Box role="tabpanel" id={`md-panel-${tab}`} aria-labelledby={`md-tab-${tab}`}>
        {tab === "clinics" && (
          <ClinicsTab clinics={clinics} services={services} loading={clinicsReq.loading} error={clinicsReq.error}
            reload={clinicsReq.reload} onToast={onToast} />
        )}
        {tab === "services" && (
          <ServicesTab services={services} loading={servicesReq.loading} error={servicesReq.error}
            reload={() => { servicesReq.reload(); clinicsReq.reload(); }} onToast={onToast} />
        )}
        {tab === "providers" && (
          <ProvidersTab providers={providers} clinics={clinics} services={services} loading={providersReq.loading}
            error={providersReq.error} reload={providersReq.reload} onToast={onToast} />
        )}
        {tab === "reasons" && (
          <ReasonsTab reasons={reasons} loading={reasonsReq.loading} error={reasonsReq.error}
            reload={reasonsReq.reload} onToast={onToast} />
        )}
      </Box>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </Box>
  );
}
