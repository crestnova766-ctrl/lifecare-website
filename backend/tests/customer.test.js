// Customer portal: Google sign-in (verifier mocked), emailed 6-digit code, profile setup, isolation from staff.
// The portal flag must be set before the app (and env.js) load, so modules are imported dynamically.
process.env.CUSTOMER_PORTAL_ENABLED = "true";
process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
process.env.CUSTOMER_ALLOWED_EMAILS = "@example.org,invited@other.test";

const { test, before, after } = await import("node:test");
const assert = (await import("node:assert/strict")).default;
const request = (await import("supertest")).default;
const H = await import("./helpers.js");
const M = await import("../src/models/index.js");
const { setGoogleVerifier } = await import("../src/services/customerAccounts.js");

// Fake Google: the credential string encodes the claims, e.g. "gtoken|sub-1|ana@example.org|true|Ana Lima".
setGoogleVerifier(async (credential) => {
  const [, sub, email, verified, name] = credential.split("|");
  return { sub, email, emailVerified: verified === "true", name };
});
const cred = (sub, email, verified = true, name = "Ana Lima") => `gtoken-padding-padding|${sub}|${email}|${verified}|${name}`.replace("gtoken-padding-padding", "gtoken-padding-padding-xx");
const show = (res) => `${res.status} ${JSON.stringify(res.body)}`;

before(() => H.setup("customer"));
after(H.teardown);

test("config advertises the portal and the Google client id", async () => {
  const res = await request(H.app).get("/api/v1/customer/config").expect(200);
  assert.equal(res.body.data.enabled, true);
  assert.equal(res.body.data.googleClientId, process.env.GOOGLE_CLIENT_ID);
});

test("nonce is issued with an httpOnly cookie scoped to the customer API", async () => {
  const res = await request(H.app).get("/api/v1/customer/auth/nonce").expect(200);
  assert.match(res.body.data.nonce, /^[a-f0-9]{32}$/);
  const cookie = res.headers["set-cookie"].join(";");
  assert.match(cookie, /lc_cust_nonce=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Path=\/api\/v1\/customer/);
});

test("Google sign-in rejects unverified Google emails and uninvited addresses", async () => {
  let res = await request(H.app).post("/api/v1/customer/auth/google").send({ credential: cred("s-x", "bob@example.org", false) });
  assert.equal(res.status, 403, show(res));
  assert.equal(res.body.error.code, "GOOGLE_EMAIL_UNVERIFIED");
  res = await request(H.app).post("/api/v1/customer/auth/google").send({ credential: cred("s-y", "eve@gmail.test") });
  assert.equal(res.status, 403, show(res));
  assert.equal(res.body.error.code, "NOT_INVITED");
  assert.equal(await M.CustomerAccount.countDocuments({}), 0);
});

test("full flow: sign in, wrong codes, resend limit, verify, profile creates a linked patient", async () => {
  const agent = request.agent(H.app);
  let res = await agent.post("/api/v1/customer/auth/google").send({ credential: cred("sub-ana", "Ana@Example.org") });
  assert.equal(res.status, 200, show(res));
  const { account, devCode } = res.body.data;
  assert.equal(account.email, "ana@example.org");
  assert.equal(account.status, "pending_verification");
  assert.equal(account.nextStep, "verify_email");
  assert.match(devCode, /^\d{6}$/);

  // The code went to the email queue as a customer message (outbox mode: logged, not sent) and only its hash is stored.
  const mail = await M.EmailMessage.findOne({ event: "customer.verify_email" }).lean();
  assert.equal(mail.audience, "customer");
  assert.equal(mail.to, "ana@example.org");
  assert.equal(mail.status, "logged");
  assert.ok(mail.text.includes(devCode));
  const stored = await M.CustomerAccount.findOne({ email: "ana@example.org" }).lean();
  assert.ok(stored.verification.codeHash && !JSON.stringify(stored).includes(`"${devCode}"`));

  // Not usable before verification.
  res = await agent.post("/api/v1/customer/profile").send({ alias: "Ana L.", homeClinicId: String(H.fx.clinicA._id), consent: true });
  assert.equal(res.status, 403, show(res));

  // Resend straight away is refused (60 s cooldown).
  res = await agent.post("/api/v1/customer/auth/email/resend");
  assert.equal(res.status, 429, show(res));
  assert.equal(res.body.error.code, "RESEND_TOO_SOON");

  // A wrong code counts an attempt.
  const wrong = devCode === "000000" ? "111111" : "000000";
  res = await agent.post("/api/v1/customer/auth/email/verify").send({ code: wrong });
  assert.equal(res.status, 400, show(res));
  assert.equal(res.body.error.code, "CODE_INVALID");
  res = await agent.post("/api/v1/customer/auth/email/verify").send({ code: "12ab" });
  assert.equal(res.status, 400, show(res));

  // The right code verifies the address.
  res = await agent.post("/api/v1/customer/auth/email/verify").send({ code: devCode });
  assert.equal(res.status, 200, show(res));
  assert.equal(res.body.data.status, "pending_profile");
  assert.equal(res.body.data.emailVerified, true);

  // Profile needs consent the first time, then creates a Patient and activates the account.
  res = await agent.post("/api/v1/customer/profile").send({ alias: "Ana L.", homeClinicId: String(H.fx.clinicA._id) });
  assert.equal(res.status, 400, show(res));
  res = await agent.get("/api/v1/customer/clinics").expect(200);
  assert.ok(res.body.data.some((c) => c.code === "CL-A"));
  res = await agent.post("/api/v1/customer/profile").send({ alias: "Ana L.", homeClinicId: String(H.fx.clinicA._id), reminderOptIn: false, consent: true });
  assert.equal(res.status, 200, show(res));
  assert.equal(res.body.data.status, "active");
  assert.match(res.body.data.patient.refCode, /^PT-\d{4,6}$/);
  assert.equal(res.body.data.patient.homeClinic.code, "CL-A");
  const acc = await M.CustomerAccount.findOne({ email: "ana@example.org" }).lean();
  const patient = await M.Patient.findById(acc.patientId).lean();
  assert.equal(patient.alias, "Ana L.");
  assert.equal(patient.reminderOptIn, false);
  assert.equal(patient.simEmail, undefined); // the real email is not copied into the patient record

  // Signing in again goes straight to "done" and does not send a new code.
  const before = await M.EmailMessage.countDocuments({ event: "customer.verify_email" });
  res = await request.agent(H.app).post("/api/v1/customer/auth/google").send({ credential: cred("sub-ana", "ana@example.org") });
  assert.equal(res.body.data.account.nextStep, "done");
  assert.equal(await M.EmailMessage.countDocuments({ event: "customer.verify_email" }), before);

  // Audit trail written as the customer.
  for (const action of ["customer.signup", "customer.login", "customer.verify_email", "customer.profile.create"]) {
    assert.ok(await M.AuditEvent.exists({ action, actorRole: "Customer", actorEmail: "ana@example.org" }), action);
  }
});

test("five wrong codes lock the code; a new Google account cannot take a used email", async () => {
  const agent = request.agent(H.app);
  let res = await agent.post("/api/v1/customer/auth/google").send({ credential: cred("sub-ben", "ben@example.org", true, "Ben") });
  const code = res.body.data.devCode;
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i += 1) await agent.post("/api/v1/customer/auth/email/verify").send({ code: wrong });
  res = await agent.post("/api/v1/customer/auth/email/verify").send({ code });
  assert.equal(res.status, 429, show(res));
  assert.equal(res.body.error.code, "TOO_MANY_ATTEMPTS");

  res = await request(H.app).post("/api/v1/customer/auth/google").send({ credential: cred("sub-other", "ben@example.org") });
  assert.equal(res.status, 409, show(res));
  assert.equal(res.body.error.code, "EMAIL_IN_USE");
});

test("customer and staff sessions are isolated", async () => {
  const cust = request.agent(H.app);
  await cust.post("/api/v1/customer/auth/google").send({ credential: cred("sub-cara", "invited@other.test", true, "Cara") }).expect(200);
  // A customer session cannot reach staff routes.
  let res = await cust.get("/api/v1/patients");
  assert.equal(res.status, 401, show(res));
  res = await cust.get("/api/v1/auth/me");
  assert.equal(res.status, 401, show(res));
  // A staff session cannot reach customer routes.
  const staff = await H.loginAs("reception");
  res = await staff.get("/api/v1/customer/me");
  assert.equal(res.status, 401, show(res));
  // Logout clears the customer cookie.
  await cust.post("/api/v1/customer/auth/logout").expect(200);
  res = await cust.get("/api/v1/customer/me");
  assert.equal(res.status, 401, show(res));
});

// ---------- phase 2: online booking ----------
async function signedIn(sub, email, name = "Test") {
  const agent = request.agent(H.app);
  const res = await agent.post("/api/v1/customer/auth/google").send({ credential: cred(sub, email, true, name) });
  assert.equal(res.status, 200, show(res));
  return { agent, data: res.body.data };
}
async function activate(sub, email, name) {
  const { agent, data } = await signedIn(sub, email, name);
  if (data.account.nextStep === "verify_email") {
    await agent.post("/api/v1/customer/auth/email/verify").send({ code: data.devCode }).expect(200);
    await agent.post("/api/v1/customer/profile").send({ alias: name, homeClinicId: String(H.fx.clinicA._id), consent: true }).expect(200);
  }
  return agent;
}

test("online booking: choose service, provider and a free slot; same rules as the front desk", async () => {
  if (!(await M.CancellationReason.exists({ code: "PATIENT_REQUEST" }))) {
    await M.CancellationReason.create({ code: "PATIENT_REQUEST", label: "Patient request" });
  }
  const ana = await activate("sub-ana", "ana@example.org", "Ana L.");
  const clinicId = String(H.fx.clinicA._id);

  let res = await ana.get("/api/v1/customer/services").query({ clinicId }).expect(200);
  const gp = res.body.data.find((s) => s.name === "GP consultation");
  assert.ok(gp);
  res = await ana.get("/api/v1/customer/providers").query({ clinicId, serviceId: gp._id }).expect(200);
  assert.deepEqual(res.body.data.map((p) => p.displayName), ["Dr Test One"]);

  const day = H.futureAt(9, "09:00");
  const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  res = await ana.get("/api/v1/customer/slots").query({ clinicId, serviceId: gp._id, date: ymd }).expect(200);
  assert.ok(res.body.data.length > 0, show(res));
  const slot = res.body.data[0];

  // Book it.
  res = await ana.post("/api/v1/customer/appointments").send({ clinicId, serviceId: gp._id, providerId: slot.providerId, startAt: slot.startAt });
  assert.equal(res.status, 201, show(res));
  const booked = res.body.data;
  assert.equal(booked.status, "booked");
  assert.equal(booked.canCancel, true);
  const acc = await M.CustomerAccount.findOne({ email: "ana@example.org" }).lean();
  const appt = await M.Appointment.findById(booked._id).lean();
  assert.equal(String(appt.patientId), String(acc.patientId));
  assert.ok(await M.AppointmentEvent.exists({ appointmentId: appt._id, toStatus: "booked", actorRole: "Customer" }));
  assert.ok(await M.AuditEvent.exists({ action: "appointment.create", actorRole: "Customer", actorEmail: "ana@example.org" }));
  assert.ok(await M.SlotLock.exists({ appointmentId: appt._id }));

  // The same slot again: 409 from the unique slot lock / overlap check.
  const ben = await activate("sub-cara2", "cara2@example.org", "Cara B.");
  res = await ben.post("/api/v1/customer/appointments").send({ clinicId, serviceId: gp._id, providerId: slot.providerId, startAt: slot.startAt });
  assert.equal(res.status, 409, show(res));

  // A lunch-break slot: 422 with the reason.
  const lunch = H.futureAt(9, "12:00");
  res = await ana.post("/api/v1/customer/appointments").send({ clinicId, serviceId: gp._id, providerId: slot.providerId, startAt: lunch.toISOString() });
  assert.equal(res.status, 422, show(res));

  // Own list shows it; another customer cannot see or cancel it.
  res = await ana.get("/api/v1/customer/appointments").expect(200);
  assert.ok(res.body.data.upcoming.some((a) => a._id === booked._id));
  res = await ben.get("/api/v1/customer/appointments").expect(200);
  assert.ok(!res.body.data.upcoming.some((a) => a._id === booked._id));
  res = await ben.post(`/api/v1/customer/appointments/${booked._id}/cancel`).send({});
  assert.equal(res.status, 404, show(res));

  // Cancel own booking: status changes, slot lock released, reason PATIENT_REQUEST.
  res = await ana.post(`/api/v1/customer/appointments/${booked._id}/cancel`).send({});
  assert.equal(res.status, 200, show(res));
  assert.ok(["cancelled", "late_cancelled"].includes(res.body.data.status));
  assert.equal(await M.SlotLock.countDocuments({ appointmentId: appt._id }), 0);
  assert.equal((await M.Appointment.findById(appt._id).lean()).cancelReasonCode, "PATIENT_REQUEST");
  res = await ana.post(`/api/v1/customer/appointments/${booked._id}/cancel`).send({});
  assert.equal(res.status, 422, show(res));
});

test("online booking: upcoming limit and only active customers", async () => {
  const dee = await activate("sub-dee", "dee@example.org", "Dee K.");
  const clinicId = String(H.fx.clinicA._id);
  const gp = (await dee.get("/api/v1/customer/services").query({ clinicId })).body.data.find((s) => s.name === "GP consultation");
  const day = H.futureAt(10, "09:00");
  const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const slots = (await dee.get("/api/v1/customer/slots").query({ clinicId, serviceId: gp._id, date: ymd })).body.data;
  for (let i = 0; i < 3; i += 1) {
    const s = slots[i * 4];
    const r = await dee.post("/api/v1/customer/appointments").send({ clinicId, serviceId: gp._id, providerId: s.providerId, startAt: s.startAt });
    assert.equal(r.status, 201, show(r));
  }
  const s = slots[20];
  let res = await dee.post("/api/v1/customer/appointments").send({ clinicId, serviceId: gp._id, providerId: s.providerId, startAt: s.startAt });
  assert.equal(res.status, 422, show(res));
  assert.equal(res.body.error.code, "BOOKING_LIMIT");

  // A signed-in customer who has not verified the email cannot use booking.
  const { agent: pending } = await signedIn("sub-eli", "eli@example.org", "Eli");
  res = await pending.get("/api/v1/customer/services").query({ clinicId });
  assert.equal(res.status, 403, show(res));
});

test("portal patients get real booking, cancellation and reminder emails", async () => {
  const { notificationsIdle } = await import("../src/services/notifications.js");
  const { processDueReminders } = await import("../src/services/reminders.js");
  const fay = await activate("sub-fay", "fay@example.org", "Fay N.");
  const clinicId = String(H.fx.clinicA._id);
  const gp = (await fay.get("/api/v1/customer/services").query({ clinicId })).body.data.find((s) => s.name === "GP consultation");
  const day = H.futureAt(12, "09:00");
  const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const slot = (await fay.get("/api/v1/customer/slots").query({ clinicId, serviceId: gp._id, date: ymd })).body.data[3];
  let res = await fay.post("/api/v1/customer/appointments").send({ clinicId, serviceId: gp._id, providerId: slot.providerId, startAt: slot.startAt });
  assert.equal(res.status, 201, show(res));
  const apptId = res.body.data._id;
  await notificationsIdle();

  const booked = await M.EmailMessage.findOne({ event: "appointment.booked", to: "fay@example.org" }).lean();
  assert.ok(booked, "booking confirmation queued");
  assert.equal(booked.audience, "customer");
  assert.equal(booked.status, "logged"); // outbox mode in tests; "queued" -> sent with SMTP
  assert.match(booked.text, /Hello Fay/);
  assert.match(booked.text, /See my appointments/);

  // Reminder: run the reminder job at the first reminder's due time.
  const rem = await M.Reminder.findOne({ appointmentId: apptId, status: "queued" }).sort({ scheduledFor: 1 }).lean();
  assert.ok(rem, "reminder scheduled");
  await processDueReminders(new Date(rem.scheduledFor.getTime() + 1000), { clinicIds: [H.fx.clinicA._id] });
  const reminder = await M.EmailMessage.findOne({ event: "customer.reminder", to: "fay@example.org" }).lean();
  assert.ok(reminder, "reminder email queued");
  assert.equal(reminder.audience, "customer");
  assert.equal((await M.Reminder.findById(rem._id).lean()).status, "sent_simulated");

  res = await fay.post(`/api/v1/customer/appointments/${apptId}/cancel`).send({});
  assert.equal(res.status, 200, show(res));
  await notificationsIdle();
  const cancelled = await M.EmailMessage.findOne({ event: "appointment.cancelled", to: "fay@example.org" }).lean();
  assert.ok(cancelled, "cancellation email queued");
  assert.match(cancelled.text, /cancelled/);
});

test("staff choose whether the patient is emailed: reschedule, attended and the Email patient button", async () => {
  const { notificationsIdle } = await import("../src/services/notifications.js");
  const gina = await activate("sub-gina", "gina@example.org", "Gina P.");
  const clinicId = String(H.fx.clinicA._id);
  const gp = (await gina.get("/api/v1/customer/services").query({ clinicId })).body.data.find((s) => s.name === "GP consultation");
  const day = H.futureAt(13, "09:00");
  const ymd = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const slots = (await gina.get("/api/v1/customer/slots").query({ clinicId, serviceId: gp._id, date: ymd })).body.data;
  let res = await gina.post("/api/v1/customer/appointments").send({ clinicId, serviceId: gp._id, providerId: slots[1].providerId, startAt: slots[1].startAt });
  assert.equal(res.status, 201, show(res));
  const apptId = res.body.data._id;
  await notificationsIdle();
  const count = (event) => M.EmailMessage.countDocuments({ to: "gina@example.org", event });

  // Reception moves it and chooses NOT to email the patient.
  const reception = await H.loginAs("reception");
  res = await reception.post(`/api/v1/appointments/${apptId}/reschedule`).send({ startAt: slots[5].startAt, notifyPatient: false });
  assert.equal(res.status, 200, show(res));
  const movedId = res.body.data._id;
  await notificationsIdle();
  assert.equal(await count("appointment.rescheduled"), 0);

  // The Email patient button sends the right message for the current state ("moved" after a reschedule).
  res = await reception.post(`/api/v1/appointments/${movedId}/email-patient`).send({});
  assert.equal(res.status, 200, show(res));
  assert.equal(res.body.data.kind, "rescheduled");
  assert.equal(await count("appointment.rescheduled"), 1);

  // Marked attended with a thank-you email.
  res = await reception.post(`/api/v1/appointments/${movedId}/attend`).send({ overrideReason: "Seen early by agreement", notifyPatient: true });
  assert.equal(res.status, 200, show(res));
  assert.equal(await count("appointment.attended"), 1);
  const thanks = await M.EmailMessage.findOne({ to: "gina@example.org", event: "appointment.attended" }).lean();
  assert.match(thanks.text, /Thank you for coming/);
  assert.ok(await M.AuditEvent.exists({ action: "appointment.email_patient", entityId: String(movedId) }));

  // A patient without a portal account: nothing to send to.
  const plain = await M.Appointment.create({
    refCode: "AP-990001", clinicId: H.fx.clinicA._id, providerId: H.fx.prov1._id, serviceId: H.fx.svcGP._id, patientId: H.fx.pt1._id,
    startAt: H.futureAt(14, "10:00"), endAt: new Date(H.futureAt(14, "10:00").getTime() + 15 * 60000), status: "booked",
  });
  res = await reception.post(`/api/v1/appointments/${plain._id}/email-patient`).send({});
  assert.equal(res.status, 422, show(res));
  assert.equal(res.body.error.code, "NO_PORTAL_EMAIL");

  // A provider may email only about their own appointments.
  const provider = await H.loginAs("provider");
  const other = await M.Appointment.create({
    refCode: "AP-990002", clinicId: H.fx.clinicB._id, providerId: H.fx.prov2._id, serviceId: H.fx.svcGP._id, patientId: H.fx.pt1._id,
    startAt: H.futureAt(14, "11:00"), endAt: new Date(H.futureAt(14, "11:00").getTime() + 15 * 60000), status: "booked",
  });
  res = await provider.post(`/api/v1/appointments/${other._id}/email-patient`).send({});
  assert.equal(res.status, 403, show(res));
});
