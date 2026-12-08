// Shared Appointment DTO mapper (owner: B3). Every endpoint that returns appointments uses this shape.
// Usage:
//   const docs = await Appointment.find(filter).populate(APPOINTMENT_POPULATE).lean();
//   res.json({ data: docs.map((d) => toAppointmentDTO(d)) });
// Works with lean or hydrated docs, populated or not (unpopulated refs become { _id } only).

export const APPOINTMENT_POPULATE = Object.freeze([
  { path: "clinicId", select: "code name" },
  { path: "providerId", select: "code displayName" },
  { path: "serviceId", select: "code name durationMin color" },
  { path: "patientId", select: "refCode alias" },
]);

const idOf = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v === "object" && v._id !== undefined) return String(v._id);
  return String(v);
};

const iso = (d) => (d ? new Date(d).toISOString() : null);

// Populated ref -> plain object with the listed fields; unpopulated id -> { _id } with nulls.
function ref(v, fields) {
  if (v === null || v === undefined) return null;
  const out = { _id: idOf(v) };
  const populated = typeof v === "object" && v._id !== undefined;
  for (const f of fields) out[f] = populated && v[f] !== undefined ? v[f] : null;
  return out;
}

// minimalPatient is accepted for API symmetry: the patient object is always only { _id, refCode, alias }.
// eslint-disable-next-line no-unused-vars
export function toAppointmentDTO(doc, { minimalPatient = false } = {}) {
  if (!doc) return null;
  const a = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    _id: idOf(a._id),
    refCode: a.refCode || null,
    status: a.status,
    startAt: iso(a.startAt),
    endAt: iso(a.endAt),
    bookedAt: iso(a.bookedAt),
    arrivedAt: iso(a.arrivedAt),
    seenAt: iso(a.seenAt),
    cancelledAt: iso(a.cancelledAt),
    cancelReasonCode: a.cancelReasonCode || null,
    cancelNote: a.cancelNote || null,
    attendedOverrideReason: a.attendedOverrideReason || null,
    needsReassignment: !!a.needsReassignment,
    reassignmentReason: a.reassignmentReason || null,
    reminderCoverage: !!a.reminderCoverage,
    rescheduledFromId: idOf(a.rescheduledFromId),
    rescheduledToId: idOf(a.rescheduledToId),
    notes: a.notes || null,
    clinic: ref(a.clinicId, ["code", "name"]),
    provider: ref(a.providerId, ["code", "displayName"]),
    service: ref(a.serviceId, ["code", "name", "durationMin", "color"]),
    patient: ref(a.patientId, ["refCode", "alias"]),
  };
}

export default toAppointmentDTO;
