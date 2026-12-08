// Patient portal API (/api/v1/customer). Separate session cookie (lc_cust) from staff.
import api from "../api/client";

const customerApi = {
  config: () => api.get("/customer/config").then((r) => r.data),
  nonce: () => api.get("/customer/auth/nonce").then((r) => r.data.nonce),
  signInWithGoogle: (credential) => api.post("/customer/auth/google", { credential }).then((r) => r.data),
  me: () => api.get("/customer/me").then((r) => r.data),
  resendCode: () => api.post("/customer/auth/email/resend").then((r) => r.data),
  verifyCode: (code) => api.post("/customer/auth/email/verify", { code }).then((r) => r.data),
  clinics: () => api.get("/customer/clinics").then((r) => r.data),
  saveProfile: (body) => api.post("/customer/profile", body).then((r) => r.data),
  signOut: () => api.post("/customer/auth/logout").then((r) => r.data),
  services: (clinicId) => api.get("/customer/services", { clinicId }).then((r) => r.data),
  providers: (clinicId, serviceId) => api.get("/customer/providers", { clinicId, serviceId }).then((r) => r.data),
  slots: (params) => api.get("/customer/slots", params).then((r) => r),
  book: (body) => api.post("/customer/appointments", body).then((r) => r.data),
  appointments: () => api.get("/customer/appointments").then((r) => r.data),
  cancel: (id) => api.post(`/customer/appointments/${id}/cancel`, {}).then((r) => r.data),
};

export default customerApi;
