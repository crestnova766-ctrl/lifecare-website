import { AuditEvent, AppointmentEvent } from "../models/index.js";

// Append an audit event. Never throws (audit failure must not break the request), but logs.
export async function logAudit(req, { action, entityType, entityId, clinicId = null, outcome = "success", details } = {}) {
  try {
    const u = req?.user;
    await AuditEvent.create({
      actorUserId: u?._id || null,
      actorEmail: u?.email || details?.email,
      actorRole: u?.role,
      action,
      entityType,
      entityId: entityId ? String(entityId) : undefined,
      clinicId: clinicId || null,
      outcome,
      details,
      ip: req?.ip,
    });
  } catch (err) {
    console.error("[audit] failed to write", action, err.message);
  }
}

// Append a status-history row for an appointment. Pass { session } when inside a transaction.
export async function recordAppointmentEvent({ appointmentId, fromStatus = null, toStatus, req, reason, meta, occurredAt }, { session } = {}) {
  const doc = {
    appointmentId,
    fromStatus,
    toStatus,
    actorUserId: req?.user?._id,
    actorRole: req?.user?.role,
    reason,
    meta,
    occurredAt: occurredAt || new Date(),
  };
  const [created] = await AppointmentEvent.create([doc], session ? { session } : {});
  return created;
}
