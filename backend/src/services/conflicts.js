// Conflict flagging (owner B2). After a roster or exception change, future booked / checked_in appointments
// of the provider are re-checked against roster blocks, breaks and exceptions (same rules as validateSlot,
// ignoring "past", horizon and the appointment's own slot locks). Appointments that no longer fit are FLAGGED
// (needsReassignment = true + reason + AppointmentEvent + audit). They are never cancelled or deleted.
// Appointments flagged earlier that fit again (e.g. leave removed) have the flag cleared, with event + audit.
import { Appointment, Provider, RosterException, RosterTemplate } from "../models/index.js";
import { logAudit, recordAppointmentEvent } from "../utils/audit.js";
import { rosterProblem } from "./slots.js";
import { notifyNeedsReassignment } from "./notificationEvents.js";

export const FLAGGABLE_STATUSES = Object.freeze(["booked", "checked_in"]);

// flagConflicts({ providerId, from?, to?, req? }) -> { flagged, appointmentIds, cleared, clearedIds }
// Window: future appointments (startAt >= now) overlapping [from, to]. Without `to`, every future appointment is checked
// (covers appointments beyond a horizon that was later shortened).
export async function flagConflicts({ providerId, from, to, req } = {}) {
  const empty = { flagged: 0, appointmentIds: [], cleared: 0, clearedIds: [] };
  if (!providerId) return empty;
  const now = new Date();
  // Future appointments OVERLAPPING [from, to] (an appointment straddling the window start is included).
  const q = { providerId, status: { $in: FLAGGABLE_STATUSES }, startAt: { $gte: now } };
  if (from) q.endAt = { $gt: new Date(from) };
  if (to) q.startAt.$lte = new Date(to);
  const appts = await Appointment.find(q, "clinicId serviceId startAt endAt status needsReassignment reassignmentReason").sort("startAt").lean();
  if (!appts.length) return empty;

  const minStart = appts[0].startAt;
  const maxEnd = appts.reduce((m, a) => (a.endAt > m ? a.endAt : m), appts[0].endAt);
  const [provider, rosters, exceptions] = await Promise.all([
    Provider.findById(providerId, "displayName").lean(),
    RosterTemplate.find({ providerId, isActive: true }).lean(),
    RosterException.find({ providerId, startAt: { $lt: maxEnd }, endAt: { $gt: minStart } }).lean(),
  ]);
  const providerName = provider?.displayName || "Provider";

  const appointmentIds = [];
  const clearedIds = [];
  const newlyFlagged = [];
  for (const appt of appts) {
    const problem = rosterProblem({
      startAt: appt.startAt, endAt: appt.endAt, clinicId: appt.clinicId, serviceId: appt.serviceId, rosters, exceptions, providerName,
    });
    if (problem) {
      const reason = problem.message.slice(0, 200);
      if (appt.needsReassignment) {
        // Already flagged: keep one event per flag, only refresh the reason text.
        if (appt.reassignmentReason !== reason) {
          await Appointment.updateOne({ _id: appt._id, needsReassignment: true }, { $set: { reassignmentReason: reason } });
        }
        continue;
      }
      const res = await Appointment.updateOne(
        { _id: appt._id, status: appt.status },
        { $set: { needsReassignment: true, reassignmentReason: reason } },
      );
      if (!res.modifiedCount) continue;
      appointmentIds.push(String(appt._id));
      newlyFlagged.push(appt);
      await recordAppointmentEvent({
        appointmentId: appt._id, fromStatus: appt.status, toStatus: appt.status, req,
        reason: "flagged_for_reassignment", meta: { reassignmentReason: reason, rule: problem.reason },
      });
      await logAudit(req, {
        action: "appointment.flag_reassignment", entityType: "Appointment", entityId: appt._id, clinicId: appt.clinicId,
        details: { providerId: String(providerId), reason, rule: problem.reason, startAt: appt.startAt },
      });
    } else if (appt.needsReassignment) {
      const res = await Appointment.updateOne(
        { _id: appt._id, status: appt.status, needsReassignment: true },
        { $set: { needsReassignment: false }, $unset: { reassignmentReason: 1 } },
      );
      if (!res.modifiedCount) continue;
      clearedIds.push(String(appt._id));
      await recordAppointmentEvent({
        appointmentId: appt._id, fromStatus: appt.status, toStatus: appt.status, req,
        reason: "reassignment_flag_cleared", meta: { previousReason: appt.reassignmentReason },
      });
      await logAudit(req, {
        action: "appointment.clear_reassignment", entityType: "Appointment", entityId: appt._id, clinicId: appt.clinicId,
        details: { providerId: String(providerId), previousReason: appt.reassignmentReason },
      });
    }
  }
  // One notification per clinic for the whole batch (never one per appointment).
  if (newlyFlagged.length) notifyNeedsReassignment({ providerId, appointments: newlyFlagged, req });
  return { flagged: appointmentIds.length, appointmentIds, cleared: clearedIds.length, clearedIds };
}

export default flagConflicts;
