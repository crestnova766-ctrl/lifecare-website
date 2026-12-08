// /api/v1/provider/sessions (owner: B4). Read-only session view for a provider.
// Provider: own sessions only. Admin / ClinicManager: any provider in their clinic scope (providerId required).
// Patients are exposed as refCode + alias ONLY (never contact details, never notes).
import { Router } from "express";
import { z } from "zod";
import mongoose from "mongoose";
import { Appointment, Provider, RosterTemplate, RosterException, Clinic } from "../../models/index.js";
import { authorize, allowedClinicIds } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, forbidden, notFoundError } from "../../middleware/errors.js";
import { logAudit } from "../../utils/audit.js";
import { dayStart, addDays, toYMD } from "../../utils/time.js";
import { isRosterEffective } from "../../services/slots.js";

const router = Router();
const MAX_DAYS = 31;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

const querySchema = z.object({
  date: z.string().regex(YMD, "Use YYYY-MM-DD").optional(),
  from: z.string().regex(YMD, "Use YYYY-MM-DD").optional(),
  to: z.string().regex(YMD, "Use YYYY-MM-DD").optional(),
  providerId: z.string().refine((v) => mongoose.isValidObjectId(v), "Invalid provider").optional(),
}).passthrough();

const idStr = (v) => (v && v._id ? String(v._id) : v ? String(v) : null);

async function denied(req, reason, providerId) {
  await logAudit(req, {
    action: "access.denied",
    outcome: "denied",
    entityType: "Provider",
    entityId: providerId,
    details: { method: req.method, path: req.originalUrl, reason },
  });
  return forbidden(reason === "other provider" ? "You can only view your own sessions" : "This provider is outside your clinic assignment");
}

router.get("/sessions", authorize("Provider", "Admin", "ClinicManager"), validate(querySchema, "query"), asyncHandler(async (req, res) => {
  const q = req.valid.query;
  const user = req.user;

  // ----- which provider -----
  let providerId;
  if (user.role === "Provider") {
    if (!user.providerId) throw forbidden("Your account is not linked to a provider profile");
    if (q.providerId && q.providerId !== String(user.providerId)) throw await denied(req, "other provider", q.providerId);
    providerId = String(user.providerId);
  } else {
    if (!q.providerId) throw badRequest("Choose a provider", { providerId: "Required" });
    providerId = q.providerId;
  }
  const provider = await Provider.findById(providerId, "code displayName specialty clinicIds isActive").lean();
  if (!provider) throw notFoundError("Provider");

  // Clinic scope: Provider sees all own clinics; managers only the clinics they are assigned to.
  let clinicScope = null; // null = no restriction
  if (user.role !== "Provider") {
    const allowed = allowedClinicIds(user);
    if (allowed !== null) {
      const providerClinics = (provider.clinicIds || []).map(String);
      if (!providerClinics.some((c) => allowed.includes(c))) throw await denied(req, "outside clinic scope", providerId);
      clinicScope = allowed;
    }
  }

  // ----- which days -----
  let from;
  let to;
  if (q.date) {
    from = dayStart(q.date);
    to = from;
  } else if (q.from || q.to) {
    from = dayStart(q.from || q.to);
    to = dayStart(q.to || q.from);
  } else {
    from = dayStart(new Date());
    to = from;
  }
  if (to < from) throw badRequest("The end date must be on or after the start date", { to: "Must be on or after from" });
  const dayCount = Math.round((to - from) / 86400000) + 1;
  if (dayCount > MAX_DAYS) throw badRequest(`Choose a range of at most ${MAX_DAYS} days`, { to: `At most ${MAX_DAYS} days` });
  const rangeEnd = addDays(to, 1);

  const clinicFilter = clinicScope ? { clinicId: { $in: clinicScope } } : {};
  const [rosters, exceptions, appts] = await Promise.all([
    RosterTemplate.find({
      providerId,
      isActive: { $ne: false },
      effectiveFrom: { $lt: rangeEnd },
      $or: [{ effectiveTo: null }, { effectiveTo: { $gte: from } }],
      ...clinicFilter,
    }).lean(),
    RosterException.find({ providerId, startAt: { $lt: rangeEnd }, endAt: { $gt: from } }).sort({ startAt: 1 }).lean(),
    Appointment.find({ providerId, startAt: { $gte: from, $lt: rangeEnd }, status: { $ne: "rescheduled" }, ...clinicFilter })
      .sort({ startAt: 1 })
      .populate([
        { path: "serviceId", select: "name durationMin color" },
        { path: "patientId", select: "refCode alias" },
        { path: "clinicId", select: "code name" },
      ])
      .lean(),
  ]);

  const clinicIds = [...new Set(rosters.map((r) => String(r.clinicId)))];
  const clinics = clinicIds.length ? await Clinic.find({ _id: { $in: clinicIds } }, "code name").lean() : [];
  const clinicById = new Map(clinics.map((c) => [String(c._id), { _id: String(c._id), code: c.code, name: c.name }]));

  const days = [];
  for (let i = 0; i < dayCount; i += 1) {
    const d = addDays(from, i);
    const next = addDays(d, 1);
    const ymd = toYMD(d);
    const blocks = rosters
      .filter((r) => r.weekday === d.getDay() && isRosterEffective(r, d))
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((r) => ({
        _id: String(r._id),
        clinic: clinicById.get(String(r.clinicId)) || { _id: String(r.clinicId), code: null, name: null },
        start: r.start,
        end: r.end,
        breaks: (r.breaks || []).map((b) => ({ start: b.start, end: b.end, label: b.label || "Break" })),
      }));
    const dayExceptions = exceptions
      .filter((e) => new Date(e.startAt) < next && new Date(e.endAt) > d)
      .filter((e) => !clinicScope || !e.clinicId || clinicScope.includes(String(e.clinicId)))
      .map((e) => ({
        _id: String(e._id),
        type: e.type,
        startAt: new Date(e.startAt).toISOString(),
        endAt: new Date(e.endAt).toISOString(),
        clinicId: idStr(e.clinicId),
        reason: e.reason || null,
      }));
    const appointments = appts
      .filter((a) => a.startAt >= d && a.startAt < next)
      .map((a) => ({
        _id: String(a._id),
        refCode: a.refCode || null,
        startAt: new Date(a.startAt).toISOString(),
        endAt: new Date(a.endAt).toISOString(),
        status: a.status,
        arrivedAt: a.arrivedAt ? new Date(a.arrivedAt).toISOString() : null,
        seenAt: a.seenAt ? new Date(a.seenAt).toISOString() : null,
        needsReassignment: !!a.needsReassignment,
        service: a.serviceId ? { name: a.serviceId.name ?? null, durationMin: a.serviceId.durationMin ?? null, color: a.serviceId.color ?? null } : null,
        patient: a.patientId ? { refCode: a.patientId.refCode ?? null, alias: a.patientId.alias ?? null } : null,
        clinic: a.clinicId ? { _id: idStr(a.clinicId), code: a.clinicId.code ?? null, name: a.clinicId.name ?? null } : null,
      }));
    days.push({ date: ymd, weekday: d.getDay(), blocks, exceptions: dayExceptions, appointments });
  }

  res.json({
    data: {
      provider: { _id: String(provider._id), code: provider.code, displayName: provider.displayName, specialty: provider.specialty || null },
      from: toYMD(from),
      to: toYMD(to),
      days,
    },
  });
}));

export default router;
