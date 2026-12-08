// /api/v1/cancellation-reasons: coded reasons used when cancelling appointments. Read: staff. Write: Admin.
import { Router } from "express";
import { z } from "zod";
import { CancellationReason } from "../../models/index.js";
import { validate } from "../../middleware/validate.js";
import { asyncHandler, badRequest, notFoundError, HttpError } from "../../middleware/errors.js";
import { authorize, ROLE_GROUPS } from "../../middleware/auth.js";
import { logAudit } from "../../utils/audit.js";

const router = Router();

const OBJECT_ID = /^[a-f\d]{24}$/i;
const blankToUndef = (v) => (v === "" ? undefined : v);
const opt = (schema) => z.preprocess(blankToUndef, schema.optional());

router.param("id", (req, res, next, id) => (OBJECT_ID.test(id) ? next() : next(notFoundError("Cancellation reason"))));

const codeRule = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_]{1,39}$/, "Use 2-40 letters, digits or _");
const labelRule = z.string().trim().min(2, "Label is too short").max(80);

const createSchema = z.object({ code: codeRule, label: labelRule, isActive: z.boolean().optional() });
// The code is referenced by existing appointments (cancelReasonCode), so it cannot change after creation.
const patchSchema = z.object({ code: opt(codeRule), label: opt(labelRule), isActive: z.boolean().optional() });

const reasonDTO = (r) => ({
  _id: String(r._id),
  code: r.code,
  label: r.label,
  isActive: r.isActive !== false,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

const listQuery = z.object({ active: opt(z.enum(["true", "false", "all"])) });

// Active reasons first, then alphabetical by label.
router.get("/", authorize(...ROLE_GROUPS.staff), validate(listQuery, "query"), asyncHandler(async (req, res) => {
  const filter = {};
  if (req.valid.query.active === "true") filter.isActive = true;
  if (req.valid.query.active === "false") filter.isActive = false;
  const rows = await CancellationReason.find(filter).sort({ isActive: -1, label: 1 }).lean();
  res.json({ data: rows.map(reasonDTO), total: rows.length });
}));

router.post("/", authorize("Admin"), validate(createSchema), asyncHandler(async (req, res) => {
  if (await CancellationReason.exists({ code: req.body.code })) {
    throw new HttpError(409, "DUPLICATE", "A reason with this code already exists", { code: "A reason with this code already exists" });
  }
  const reason = await CancellationReason.create(req.body);
  await logAudit(req, {
    action: "cancellation_reason.create",
    entityType: "CancellationReason",
    entityId: reason._id,
    details: { after: { code: reason.code, label: reason.label, isActive: reason.isActive } },
  });
  res.status(201).json({ data: reasonDTO(reason) });
}));

router.patch("/:id", authorize("Admin"), validate(patchSchema), asyncHandler(async (req, res) => {
  const reason = await CancellationReason.findById(req.params.id);
  if (!reason) throw notFoundError("Cancellation reason");
  const { code, label, isActive } = req.body;
  if (code && code !== reason.code) {
    throw badRequest("The code cannot be changed because appointments refer to it", { code: "The code cannot be changed" });
  }
  const before = { label: reason.label, isActive: reason.isActive };
  if (label !== undefined) reason.label = label;
  if (isActive !== undefined) reason.isActive = isActive;
  await reason.save();
  await logAudit(req, {
    action: "cancellation_reason.update",
    entityType: "CancellationReason",
    entityId: reason._id,
    details: { code: reason.code, before, after: { label: reason.label, isActive: reason.isActive } },
  });
  res.json({ data: reasonDTO(reason) });
}));

export default router;
