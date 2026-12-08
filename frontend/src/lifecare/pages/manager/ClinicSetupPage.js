// Clinic setup for managers: opening hours, services offered (+ durations), clinic policy overrides.
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Typography from "@mui/material/Typography";
import api from "../../api/client";
import { ClinicSelect, EmptyState, ErrorAlert, LoadingBlock, PageHeader } from "../../components";
import useAsync from "../../hooks/useAsync";
import ClinicSetupOpeningHours from "./components/ClinicSetupOpeningHours";
import ClinicSetupPolicy from "./components/ClinicSetupPolicy";
import ClinicSetupServices from "./components/ClinicSetupServices";
import { useManagedClinicId } from "./components/OpsShared";

function Section({ title, subtitle, children }) {
  return (
    <Card variant="outlined" sx={{ mb: 2.5 }}>
      <CardContent sx={{ p: { xs: 2, sm: 2.75 }, "&:last-child": { pb: { xs: 2, sm: 2.75 } } }}>
        <Typography variant="h6" component="h2" sx={{ fontSize: "1.2rem", fontWeight: 500 }}>
          {title}
        </Typography>
        {subtitle ? (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {subtitle}
          </Typography>
        ) : null}
        {children}
      </CardContent>
    </Card>
  );
}

export default function ClinicSetupPage() {
  const [clinicId, setClinicId] = useManagedClinicId();

  const clinicQ = useAsync(
    () => (clinicId ? api.get(`/clinics/${clinicId}`) : Promise.resolve(null)),
    [clinicId]
  );
  const servicesQ = useAsync(() => api.get("/services"), []);
  const policiesQ = useAsync(() => api.get("/policies"), []);

  const clinic = clinicQ.data?.data || null;
  const services = servicesQ.data?.data || [];
  const policies = policiesQ.data?.data || null;

  const onClinicSaved = (updated) => {
    if (updated && updated._id && clinicQ.setData) clinicQ.setData({ data: updated });
    else clinicQ.reload();
  };

  return (
    <Box>
      <PageHeader
        title="Clinic setup"
        subtitle={
          clinic
            ? `${clinic.name}${clinic.code ? ` (${clinic.code})` : ""}: opening hours, services and clinic rules`
            : "Opening hours, services and rules for one clinic"
        }
        actions={
          <Box sx={{ minWidth: 220 }}>
            <ClinicSelect value={clinicId} onChange={setClinicId} label="Clinic" />
          </Box>
        }
      />

      {!clinicId ? (
        <EmptyState title="No clinic selected" message="Choose a clinic to configure." />
      ) : clinicQ.loading && !clinic ? (
        <LoadingBlock />
      ) : clinicQ.error ? (
        <ErrorAlert error={clinicQ.error} onRetry={clinicQ.reload} />
      ) : !clinic ? (
        <EmptyState title="Clinic not found" message="This clinic could not be loaded." />
      ) : (
        <>
          <Section title="Opening hours" subtitle="Weekly hours when the clinic can take appointments.">
            <ClinicSetupOpeningHours key={clinic._id} clinic={clinic} onSaved={onClinicSaved} />
          </Section>

          <Section title="Services offered" subtitle="Types of appointment patients can book here, and how long each takes.">
            {servicesQ.error ? (
              <ErrorAlert error={servicesQ.error} onRetry={servicesQ.reload} />
            ) : servicesQ.loading && !servicesQ.data ? (
              <LoadingBlock />
            ) : (
              <ClinicSetupServices
                key={clinic._id}
                clinic={clinic}
                services={services}
                onClinicSaved={onClinicSaved}
                onServicesChanged={servicesQ.reload}
              />
            )}
          </Section>

          <Section
            title="Clinic rules"
            subtitle="Rules for this clinic only: late cancellations, reminders, how far ahead patients can book, and when someone counts as not arrived."
          >
            {policiesQ.error ? (
              <ErrorAlert error={policiesQ.error} onRetry={policiesQ.reload} />
            ) : policiesQ.loading && !policies ? (
              <LoadingBlock />
            ) : (
              <ClinicSetupPolicy
                key={clinic._id}
                clinicId={clinic._id}
                clinicName={clinic.name}
                policies={policies}
                onSaved={policiesQ.reload}
              />
            )}
          </Section>
        </>
      )}
    </Box>
  );
}
