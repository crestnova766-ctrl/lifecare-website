// /api/v1/availability (owner B2): free slots and per-provider capacity for a clinic day (staff, clinic scoped).
import { Router } from "express";
import { z } from "zod";
import { validate } from "../../middleware/validate.js";
import { asyncHandler } from "../../middleware/errors.js";
import { assertClinicAccess, authorize, ROLE_GROUPS } from "../../middleware/auth.js";
import { capacityForDay, CAPACITY_SLOT_MIN, findFreeSlots } from "../../services/slots.js";
import { toYMD } from "../../utils/time.js";

const router = Router();
const objectId = z.string().trim().regex(/^[a-f\d]{24}$/i, "Invalid id");
const ymd = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const slotsQuery = z.object({
  clinicId: objectId,
  serviceId: objectId,
  date: ymd.optional(),
  providerId: objectId.optional(),
});

router.get("/slots", authorize(...ROLE_GROUPS.staff), validate(slotsQuery, "query"), asyncHandler(async (req, res) => {
  const { clinicId, serviceId, providerId } = req.valid.query;
  const date = req.valid.query.date || toYMD(new Date());
  await assertClinicAccess(req, clinicId, { entityType: "Clinic", entityId: clinicId });
  const { slots, message } = await findFreeSlots({ clinicId, serviceId, date, providerId });
  res.json({
    data: slots.map((s) => ({ ...s, startAt: s.startAt.toISOString(), endAt: s.endAt.toISOString() })),
    total: slots.length,
    meta: { date, ...(message ? { message } : {}) },
  });
}));

const capacityQuery = z.object({ clinicId: objectId, date: ymd.optional(), providerId: objectId.optional() });

router.get("/capacity", authorize(...ROLE_GROUPS.staff), validate(capacityQuery, "query"), asyncHandler(async (req, res) => {
  const { clinicId, providerId } = req.valid.query;
  const date = req.valid.query.date || toYMD(new Date());
  await assertClinicAccess(req, clinicId, { entityType: "Clinic", entityId: clinicId });
  const rows = await capacityForDay({ clinicId, date, providerId });
  const totals = rows.reduce((t, r) => ({
    rosteredMinutes: t.rosteredMinutes + r.rosteredMinutes,
    bookedMinutes: t.bookedMinutes + r.bookedMinutes,
    freeMinutes: t.freeMinutes + r.freeMinutes,
    freeSlots: t.freeSlots + r.freeSlots,
  }), { rosteredMinutes: 0, bookedMinutes: 0, freeMinutes: 0, freeSlots: 0 });
  res.json({ data: rows, total: rows.length, meta: { date, slotMinutes: CAPACITY_SLOT_MIN, totals } });
}));

export default router;
