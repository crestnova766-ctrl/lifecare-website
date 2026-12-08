// Effective policy = global policy doc (clinicId null) overlaid by a clinic-specific doc when present.
import { Policy } from "../models/index.js";

export const DEFAULT_POLICY = Object.freeze({
  lateCancelWindowHours: 24,
  reminderOffsetsHours: [48, 24],
  bookingHorizonDays: 56,
  noShowGraceMinutes: 15,
  slotGranularityMin: 5,
  defaultReminderChannel: "email_sim",
});

const FIELDS = Object.keys(DEFAULT_POLICY);

export async function getPolicy(clinicId = null) {
  const docs = await Policy.find({ clinicId: { $in: clinicId ? [null, clinicId] : [null] } }).lean();
  const global = docs.find((d) => !d.clinicId) || {};
  const local = clinicId ? docs.find((d) => d.clinicId && String(d.clinicId) === String(clinicId)) || {} : {};
  const out = { ...DEFAULT_POLICY };
  for (const f of FIELDS) {
    if (global[f] !== undefined && global[f] !== null) out[f] = global[f];
    if (local[f] !== undefined && local[f] !== null) out[f] = local[f];
  }
  return out;
}
