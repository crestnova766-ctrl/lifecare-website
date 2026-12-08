// /api/v1/dashboard (owner: B5): operational day view for front desk and managers.
// Today's appointments, expected demand, unused capacity, cancellations and outstanding follow-ups.
// Empty days return zeros and empty lists, never errors.
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Appointment, Clinic, Reminder, UnmetRequest, ACTIVE_STATUSES } from "../../models/index.js";
import { authorize, allowedClinicIds, assertClinicAccess, ROLE_GROUPS } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError } from "../../middleware/errors.js";
import { addDays, addMinutes, dayStart, toYMD } from "../../utils/time.js";
import { getPolicy } from "../../services/policy.js";
import { APPOINTMENT_POPULATE, toAppointmentDTO } from "../../services/appointmentDto.js";
import { computeCapacityMinutes, trailingNoShowRate, SLOT_MINUTES, DEFAULT_PERIOD_DAYS } from "../../services/kpi.js";

const router = Router();

const OBJECT_ID_RE = /^[a-f\d]{24}$/i;
const blankToUndef = (v) => (v === "" || v === null || v === "all" ? undefined : v);
const querySchema = z.object({
  clinicId: z.preprocess(blankToUndef, z.string().regex(OBJECT_ID_RE, "Invalid clinic id").optional()),
  date: z.preprocess(blankToUndef, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional()),
}).passthrough();

const STATUS_KEYS = ["booked", "checked_in", "attended", "cancelled", "late_cancelled", "no_show", "rescheduled"];
const UNMET_DAYS = 30;
const FOLLOW_UP_DAYS = 14;
const UPCOMING_HOURS = 2;
const LIST_LIMIT = 100;
const round = (v, dp = 1) => Math.round(v * 10 ** dp) / 10 ** dp;
const minutesOf = (a) => (new Date(a.endAt) - new Date(a.startAt)) / 60000;
const dto = (d) => toAppointmentDTO(d);

// Split free [startMs,endMs) intervals into minutes per local hour.
function addIntervalsByHour(target, intervals) {
  for (const [s, e] of intervals) {
    let t = s;
    while (t < e) {
      const d = new Date(t);
      const next = new Date(d);
      next.setMinutes(60, 0, 0); // start of next local hour
      const stop = Math.min(e, next.getTime());
      target.set(d.getHours(), (target.get(d.getHours()) || 0) + (stop - t) / 60000);
      t = stop;
    }
  }
}

// GET /dashboard/operational?clinicId&date
router.get("/operational", authorize(...ROLE_GROUPS.frontDesk), validate(querySchema, "query"), asyncHandler(async (req, res) => {
  let { clinicId } = req.valid.query;
  const { date } = req.valid.query;
  const allowed = allowedClinicIds(req.user);
  // Non-admin without clinicId: default to the first assigned clinic (response.clinic tells the UI which).
  // Admin without clinicId: all clinics.
  if (!clinicId && allowed !== null) {
    if (allowed.length >= 1) [clinicId] = allowed;
    else throw badRequest("No clinic is assigned to your account", { clinicId: "No clinic assigned" });
  }
  if (clinicId) await assertClinicAccess(req, clinicId, { entityType: "Clinic", entityId: clinicId });
  const clinic = clinicId ? await Clinic.findById(clinicId, "code name").lean() : null;
  if (clinicId && !clinic) throw notFoundError("Clinic");

  const now = new Date();
  const day = date ? dayStart(date) : dayStart(now);
  if (Number.isNaN(day.getTime())) throw badRequest("Invalid date", { date: "Invalid date" });
  const dayEnd = addDays(day, 1);
  const isToday = toYMD(day) === toYMD(now);
  const clinicIds = clinicId ? [clinicId] : null;
  const scope = clinicId ? { clinicId: new mongoose.Types.ObjectId(clinicId) } : {};

  const [dayAppts, capacity, noShowBasis, unmetPast, unmetToday, flagged, upcomingDocs, failedDocs] = await Promise.all([
    Appointment.find({ ...scope, startAt: { $gte: day, $lt: dayEnd } }).sort({ startAt: 1 }).populate(APPOINTMENT_POPULATE).lean(),
    computeCapacityMinutes({ clinicIds, from: day, to: dayEnd, withIntervals: true }),
    trailingNoShowRate({ clinicIds, before: day, days: DEFAULT_PERIOD_DAYS }),
    UnmetRequest.countDocuments({ ...scope, requestedDate: { $gte: addDays(day, -UNMET_DAYS), $lt: day } }),
    UnmetRequest.countDocuments({ ...scope, requestedDate: { $gte: day, $lt: dayEnd } }),
    Appointment.find({
      ...scope,
      needsReassignment: true,
      status: { $in: ["booked", "checked_in"] },
      startAt: { $gte: now, $lt: addDays(now, FOLLOW_UP_DAYS) },
    }).sort({ startAt: 1 }).limit(LIST_LIMIT).populate(APPOINTMENT_POPULATE).lean(),
    isToday
      ? Appointment.find({
        ...scope,
        status: { $in: ["booked", "checked_in"] },
        startAt: { $gte: now, $lt: addMinutes(now, UPCOMING_HOURS * 60) },
      }).sort({ startAt: 1 }).populate(APPOINTMENT_POPULATE).lean()
      : [],
    Reminder.find({ ...scope, status: "failed", scheduledFor: { $gte: addDays(now, -60) } })
      .sort({ scheduledFor: 1 })
      .populate({ path: "appointmentId", select: "refCode startAt status clinicId" })
      .populate({ path: "patientId", select: "refCode alias" })
      .lean(),
  ]);

  // Counts by status (total excludes rescheduled: those moved to another slot).
  const counts = Object.fromEntries([["total", 0], ...STATUS_KEYS.map((s) => [s, 0])]);
  let bookedMinutes = 0;
  const bookedByHour = new Map();
  for (const a of dayAppts) {
    counts[a.status] = (counts[a.status] || 0) + 1;
    if (a.status !== "rescheduled") counts.total += 1;
    if (ACTIVE_STATUSES.includes(a.status)) {
      bookedMinutes += minutesOf(a);
      const h = new Date(a.startAt).getHours();
      bookedByHour.set(h, (bookedByHour.get(h) || 0) + 1);
    }
  }

  // Expected demand: trailing 90-day no-show rate applied to appointments still awaiting arrival (status booked).
  const active = counts.booked + counts.checked_in + counts.attended;
  const rate = noShowBasis.value;
  const expectedNoShows = rate === null ? 0 : round(counts.booked * rate);
  const expectedDemand = {
    booked: active,
    awaitingArrival: counts.booked,
    expectedNoShows,
    expectedAttendance: round(Math.max(0, active - expectedNoShows)),
    trailingNoShowRate: { ...noShowBasis, days: DEFAULT_PERIOD_DAYS },
    historicUnmetPerDay: round(unmetPast / UNMET_DAYS, 2),
    unmetToday,
  };

  // Capacity for the day. rosteredMinutes is NET (= availableMinutes = rostered - breaks - exceptions),
  // the same meaning as B2's capacityForDay; grossRosteredMinutes is before breaks and exceptions.
  const rosteredMinutes = round(capacity.availableMinutes, 2);
  bookedMinutes = round(bookedMinutes, 2);
  const unusedMinutes = Math.max(0, round(rosteredMinutes - bookedMinutes, 2));
  const capacityBlock = {
    rosteredMinutes,
    availableMinutes: rosteredMinutes,
    bookedMinutes,
    unusedMinutes,
    unusedSlots: Math.floor(unusedMinutes / SLOT_MINUTES),
    slotMinutes: SLOT_MINUTES,
    grossRosteredMinutes: round(capacity.rosteredMinutes, 2),
    breakMinutes: round(capacity.breakMinutes, 2),
    exceptionMinutes: round(capacity.exceptionMinutes, 2),
  };

  // By hour: active bookings starting in the hour vs 15-minute slot capacity in the hour.
  const capByHour = new Map();
  for (const seg of capacity.segments) addIntervalsByHour(capByHour, seg.intervals || []);
  const hours = [...new Set([...capByHour.keys(), ...bookedByHour.keys()])];
  const byHour = [];
  if (hours.length) {
    for (let h = Math.min(...hours); h <= Math.max(...hours); h += 1) {
      byHour.push({ hour: h, label: `${String(h).padStart(2, "0")}:00`, booked: bookedByHour.get(h) || 0, capacitySlots: Math.floor((capByHour.get(h) || 0) / SLOT_MINUTES) });
    }
  }

  // Follow-ups.
  const pendingPast = dayAppts.filter((a) => a.status === "booked" && new Date(a.startAt) < now);
  const graceByClinic = new Map();
  for (const cid of new Set(pendingPast.map((a) => String(a.clinicId?._id || a.clinicId)))) {
    graceByClinic.set(cid, (await getPolicy(cid)).noShowGraceMinutes);
  }
  const noShowSuggestions = pendingPast.filter((a) => {
    const grace = graceByClinic.get(String(a.clinicId?._id || a.clinicId)) ?? 15;
    return addMinutes(a.startAt, grace) < now;
  });
  const failedReminders = failedDocs
    .filter((r) => r.appointmentId && new Date(r.appointmentId.startAt) >= now && ["booked", "checked_in"].includes(r.appointmentId.status))
    .slice(0, LIST_LIMIT)
    .map((r) => ({
      _id: String(r._id),
      appointmentId: String(r.appointmentId._id),
      status: r.status,
      channel: r.channel,
      offsetHours: r.offsetHours,
      scheduledFor: r.scheduledFor ? new Date(r.scheduledFor).toISOString() : null,
      failureReason: r.failureReason || null,
      attempts: r.attempts || 0,
      appointment: {
        _id: String(r.appointmentId._id),
        refCode: r.appointmentId.refCode || null,
        startAt: new Date(r.appointmentId.startAt).toISOString(),
        status: r.appointmentId.status,
      },
      patient: r.patientId && r.patientId._id
        ? { _id: String(r.patientId._id), refCode: r.patientId.refCode, alias: r.patientId.alias }
        : null,
    }));
  const followUps = {
    needsReassignment: flagged.map(dto),
    noShowSuggestions: noShowSuggestions.map(dto),
    failedReminders,
    total: flagged.length + noShowSuggestions.length + failedReminders.length,
  };

  res.json({
    data: {
      date: toYMD(day),
      isToday,
      generatedAt: now.toISOString(),
      clinic: clinic ? { _id: String(clinic._id), code: clinic.code, name: clinic.name } : null,
      counts,
      expectedDemand,
      capacity: capacityBlock,
      cancellations: dayAppts.filter((a) => a.status === "cancelled" || a.status === "late_cancelled").map(dto),
      followUps,
      upcoming: upcomingDocs.map(dto),
      byHour,
    },
  });
}));

export default router;
