// Slot engine (owner B2): validates bookable times, lists free slots and computes per-provider capacity.
// All times are server-local. A slot is valid when it is in the future, inside the booking horizon, on the
// 5-minute grid, matches the service duration, the service/provider/clinic combination is offered, the clinic
// is open, the time sits inside one active roster block, does not touch a break and does not touch a
// roster exception (leave / blocked time). Overlap with other appointments is NOT checked by validateSlot:
// booking (B3) does that with slot locks; hasOverlap() is a cheap pre-check.
import {
  ACTIVE_STATUSES, Appointment, Clinic, Provider, RosterException, RosterTemplate, Service,
} from "../models/index.js";
import { HttpError } from "../middleware/errors.js";
import { getPolicy } from "./policy.js";
import { addDays, addMinutes, dayStart, MS_MIN, overlaps, parseHHMM, TICK_MIN, toHHMM, toYMD } from "../utils/time.js";

export const WEEKDAY_NAMES = Object.freeze(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
// capacityForDay reports freeSlots as 15-minute equivalents (whole free 15-minute blocks).
export const CAPACITY_SLOT_MIN = 15;

const idStr = (v) => (v == null ? null : v._id ? String(v._id) : String(v));
const sameId = (a, b) => a != null && b != null && idStr(a) === idStr(b);
const listHas = (list, id) => (list || []).some((x) => sameId(x, id));

// 422 INVALID_SLOT with a human message. err.reason is a short machine code (past, horizon, grid, duration,
// service, clinic, provider, closed, not_rostered, outside_roster, service_not_rostered, in_break, exception).
export function invalidSlot(message, reason) {
  const err = new HttpError(422, "INVALID_SLOT", message);
  err.reason = reason;
  return err;
}

// ---------- pure helpers (minutes from local midnight) ----------

function minutesFrom(day, date) {
  return Math.round((new Date(date).getTime() - day.getTime()) / MS_MIN);
}

// Remove every cut interval from a list of [start, end) intervals.
export function subtractIntervals(intervals, cuts) {
  let out = intervals.map((iv) => ({ ...iv }));
  for (const c of cuts) {
    const next = [];
    for (const iv of out) {
      if (c.end <= iv.start || c.start >= iv.end) { next.push(iv); continue; }
      if (c.start > iv.start) next.push({ ...iv, start: iv.start, end: c.start });
      if (c.end < iv.end) next.push({ ...iv, start: c.end, end: iv.end });
    }
    out = next;
  }
  return out;
}

function intersectIntervals(intervals, windows) {
  const out = [];
  for (const iv of intervals) {
    for (const w of windows) {
      const start = Math.max(iv.start, w.start);
      const end = Math.min(iv.end, w.end);
      if (start < end) out.push({ ...iv, start, end });
    }
  }
  return out;
}

const sumMinutes = (intervals) => intervals.reduce((n, iv) => n + (iv.end - iv.start), 0);

// Clinic opening windows for a weekday: null = no opening hours configured (no restriction), [] = closed.
export function clinicHoursFor(clinic, weekday) {
  const hours = clinic?.openingHours || [];
  if (!hours.length) return null;
  return hours.filter((h) => h.weekday === weekday)
    .map((h) => ({ start: parseHHMM(h.open), end: parseHHMM(h.close) }))
    .filter((w) => w.start < w.end);
}

// Roster template active on a given local day (effectiveFrom/effectiveTo inclusive, compared by date).
export function isRosterEffective(roster, day) {
  if (!roster || roster.isActive === false) return false;
  const ymd = toYMD(day);
  if (roster.effectiveFrom && toYMD(roster.effectiveFrom) > ymd) return false;
  if (roster.effectiveTo && toYMD(roster.effectiveTo) < ymd) return false;
  return true;
}

export function rosterOffersService(roster, serviceId) {
  return !serviceId || !roster.serviceIds?.length || listHas(roster.serviceIds, serviceId);
}

// Blocks of `rosters` that apply to providerId (optional) at clinicId on that day.
export function blocksForDay(rosters, { providerId, clinicId, day }) {
  const d = dayStart(day);
  return rosters.filter((r) => (!providerId || sameId(r.providerId, providerId))
    && (!clinicId || sameId(r.clinicId, clinicId))
    && r.weekday === d.getDay()
    && isRosterEffective(r, d));
}

// Working intervals of one block: block minus breaks, clipped to clinic hours (null = unrestricted).
function blockWorkingIntervals(block, hours) {
  let ivs = [{ start: parseHHMM(block.start), end: parseHHMM(block.end), block }];
  ivs = subtractIntervals(ivs, (block.breaks || []).map((b) => ({ start: parseHHMM(b.start), end: parseHHMM(b.end) })));
  if (hours) ivs = intersectIntervals(ivs, hours);
  return ivs;
}

function exceptionApplies(ex, clinicId) {
  return !ex.clinicId || sameId(ex.clinicId, clinicId);
}

function exceptionIntervals(exceptions, { day, clinicId }) {
  return exceptions.filter((ex) => exceptionApplies(ex, clinicId))
    .map((ex) => ({ start: Math.max(0, minutesFrom(day, ex.startAt)), end: Math.min(24 * 60, minutesFrom(day, ex.endAt)) }))
    .filter((iv) => iv.start < iv.end);
}

function fmtRange(startAt, endAt) {
  const s = new Date(startAt);
  const e = new Date(endAt);
  const hm = (d) => toHHMM(d.getHours() * 60 + d.getMinutes());
  if (toYMD(s) === toYMD(e)) return `${toYMD(s)} ${hm(s)}-${hm(e)}`;
  return `${toYMD(s)} ${hm(s)} - ${toYMD(e)} ${hm(e)}`;
}

function exceptionMessage(ex, providerName, startAt) {
  const s = new Date(ex.startAt);
  const e = new Date(ex.endAt);
  const wholeDays = s.getHours() === 0 && s.getMinutes() === 0 && e.getHours() === 0 && e.getMinutes() === 0;
  const note = ex.reason ? ` (${ex.reason})` : "";
  if (ex.type === "leave") {
    const when = wholeDays ? toYMD(startAt) : fmtRange(ex.startAt, ex.endAt);
    return `${providerName} on leave ${when}${note}`;
  }
  return `${providerName} has blocked time ${fmtRange(ex.startAt, ex.endAt)}${note}`;
}

// Roster / break / exception rules for one time window. Pure (no DB). Returns null when the window fits,
// otherwise { reason, message }. `rosters` = the provider's roster templates (any clinic, any weekday);
// `exceptions` = the provider's exceptions overlapping the window (any clinic). Used by validateSlot and
// services/conflicts.js.
export function rosterProblem({ startAt, endAt, clinicId, serviceId, rosters, exceptions = [], providerName = "Provider" }) {
  const day = dayStart(startAt);
  const ymd = toYMD(day);
  const s = minutesFrom(day, startAt);
  const e = minutesFrom(day, endAt);
  const window = `${toHHMM(s)}-${toHHMM(Math.min(e, 24 * 60))}`;
  const dayBlocks = blocksForDay(rosters, { clinicId, day });
  if (!dayBlocks.length) {
    return { reason: "not_rostered", message: `${providerName} is not rostered at this clinic on ${WEEKDAY_NAMES[day.getDay()]} ${ymd}` };
  }
  const containing = dayBlocks.filter((b) => parseHHMM(b.start) <= s && e <= parseHHMM(b.end));
  if (!containing.length) {
    const hours = dayBlocks.map((b) => `${b.start}-${b.end}`).join(", ");
    return { reason: "outside_roster", message: `${window} on ${ymd} is outside ${providerName}'s rostered hours (${hours})` };
  }
  const block = containing.find((b) => rosterOffersService(b, serviceId));
  if (!block) {
    return { reason: "service_not_rostered", message: `This service is not offered in ${providerName}'s roster block on ${ymd} at ${window}` };
  }
  const br = (block.breaks || []).find((b) => parseHHMM(b.start) < e && s < parseHHMM(b.end));
  if (br) {
    return { reason: "in_break", message: `${window} on ${ymd} overlaps ${providerName}'s ${br.label || "break"} ${br.start}-${br.end}` };
  }
  const ex = exceptions.find((x) => exceptionApplies(x, clinicId) && overlaps(x.startAt, x.endAt, startAt, endAt));
  if (ex) return { reason: "exception", message: exceptionMessage(ex, providerName, startAt) };
  return null;
}

// ---------- DB-backed API ----------

// endAt = startAt + service.durationMin. Accepts a service id or a service document.
export async function computeEndAt(serviceOrId, startAt) {
  const service = serviceOrId && serviceOrId.durationMin
    ? serviceOrId
    : await Service.findById(serviceOrId, "durationMin").lean();
  if (!service) throw invalidSlot("Service not found", "service");
  return addMinutes(startAt, service.durationMin);
}

// True when the provider already has an active appointment overlapping [startAt, endAt).
export async function hasOverlap({ providerId, startAt, endAt, excludeAppointmentId, session } = {}) {
  const q = {
    providerId,
    status: { $in: ACTIVE_STATUSES },
    startAt: { $lt: new Date(endAt) },
    endAt: { $gt: new Date(startAt) },
  };
  if (excludeAppointmentId) q._id = { $ne: excludeAppointmentId };
  let query = Appointment.findOne(q, "_id");
  if (session) query = query.session(session);
  return !!(await query.lean());
}

function horizonEndFor(now, horizonDays) {
  // Bookable up to and including the day `horizonDays` after today.
  return addDays(dayStart(now), horizonDays + 1);
}

// Throws 422 INVALID_SLOT (human message, err.reason) when the slot cannot be booked.
// Returns { startAt, endAt, service, clinic, provider, policy } on success.
// excludeAppointmentId is accepted for symmetry with hasOverlap (overlaps are not checked here).
export async function validateSlot({ clinicId, providerId, serviceId, startAt, endAt } = {}, { now = new Date() } = {}) {
  if (!clinicId || !providerId || !serviceId) throw invalidSlot("Choose a clinic, provider and service", "missing");
  const start = new Date(startAt);
  if (!startAt || Number.isNaN(start.getTime())) throw invalidSlot("Choose a valid start time", "missing");

  const [service, clinic, provider] = await Promise.all([
    Service.findById(serviceId).lean(),
    Clinic.findById(clinicId).lean(),
    Provider.findById(providerId).lean(),
  ]);
  if (!service || service.isActive === false) throw invalidSlot("This service is not available for booking", "service");

  const end = addMinutes(start, service.durationMin);
  if (endAt && new Date(endAt).getTime() !== end.getTime()) {
    throw invalidSlot(`${service.name} lasts ${service.durationMin} minutes, so it must end at ${toHHMM(end.getHours() * 60 + end.getMinutes())}`, "duration");
  }
  if (start < now) throw invalidSlot("That time is in the past. Choose a future time.", "past");

  const policy = await getPolicy(clinicId);
  if (start >= horizonEndFor(now, policy.bookingHorizonDays)) {
    throw invalidSlot(`Bookings are only open ${policy.bookingHorizonDays} days ahead (until ${toYMD(addDays(now, policy.bookingHorizonDays))})`, "horizon");
  }
  if (start.getSeconds() || start.getMilliseconds() || start.getMinutes() % (policy.slotGranularityMin || TICK_MIN)) {
    throw invalidSlot(`Start times must be on the ${policy.slotGranularityMin || TICK_MIN}-minute grid (e.g. 10:00, 10:05)`, "grid");
  }

  if (!clinic || clinic.isActive === false) throw invalidSlot("Clinic not found or inactive", "clinic");
  if (clinic.serviceIds?.length && !listHas(clinic.serviceIds, serviceId)) {
    throw invalidSlot(`${service.name} is not offered at ${clinic.name}`, "service");
  }
  if (!provider || provider.isActive === false) throw invalidSlot("Provider not found or inactive", "provider");
  const who = provider.displayName;
  if (!listHas(provider.clinicIds, clinicId)) throw invalidSlot(`${who} does not work at ${clinic.name}`, "provider");
  if (provider.serviceIds?.length && !listHas(provider.serviceIds, serviceId)) {
    throw invalidSlot(`${who} does not offer ${service.name}`, "service");
  }

  const day = dayStart(start);
  if (toYMD(end) !== toYMD(day) && minutesFrom(day, end) !== 24 * 60) {
    throw invalidSlot("An appointment must start and end on the same day", "closed");
  }
  const hours = clinicHoursFor(clinic, day.getDay());
  const s = minutesFrom(day, start);
  const e = minutesFrom(day, end);
  if (hours && !hours.length) throw invalidSlot(`${clinic.name} is closed on ${WEEKDAY_NAMES[day.getDay()]}s`, "closed");
  if (hours && !hours.some((w) => w.start <= s && e <= w.end)) {
    const open = hours.map((w) => `${toHHMM(w.start)}-${toHHMM(w.end)}`).join(", ");
    throw invalidSlot(`${clinic.name} is open ${open} on ${WEEKDAY_NAMES[day.getDay()]}s; ${toHHMM(s)}-${toHHMM(e)} is outside opening hours`, "closed");
  }

  const [rosters, exceptions] = await Promise.all([
    RosterTemplate.find({ providerId, clinicId, weekday: day.getDay(), isActive: true }).lean(),
    RosterException.find({ providerId, startAt: { $lt: end }, endAt: { $gt: start } }).lean(),
  ]);
  const problem = rosterProblem({ startAt: start, endAt: end, clinicId, serviceId, rosters, exceptions, providerName: who });
  if (problem) throw invalidSlot(problem.message, problem.reason);

  return { startAt: start, endAt: end, service, clinic, provider, policy };
}

const NO_SLOTS_MESSAGE = "No free slots on this date - try another date or record an unmet request";

// Free slots with an explanation when empty: { slots: [{providerId, providerName, startAt, endAt}], message? }.
// Each provider's working time (roster block minus breaks, clipped to clinic hours) is walked in steps of the
// service duration, aligned to the start of each working interval (block start, or a break's end). Slots that
// are past, beyond the horizon, inside an exception or overlapping an active appointment are skipped.
export async function findFreeSlots({ clinicId, serviceId, date, providerId } = {}, { now = new Date() } = {}) {
  const day = dayStart(date);
  const [service, clinic, policy] = await Promise.all([
    Service.findById(serviceId).lean(),
    Clinic.findById(clinicId).lean(),
    getPolicy(clinicId),
  ]);
  if (!service || service.isActive === false) return { slots: [], message: "This service is not available for booking" };
  if (!clinic || clinic.isActive === false) return { slots: [], message: "Clinic not found or inactive" };
  if (clinic.serviceIds?.length && !listHas(clinic.serviceIds, serviceId)) {
    return { slots: [], message: `${service.name} is not offered at ${clinic.name}` };
  }
  if (day < dayStart(now)) return { slots: [], message: "That date is in the past - choose today or a later date" };
  const horizonEnd = horizonEndFor(now, policy.bookingHorizonDays);
  if (day >= horizonEnd) {
    return { slots: [], message: `Bookings are only open ${policy.bookingHorizonDays} days ahead - choose an earlier date or record an unmet request` };
  }
  const hours = clinicHoursFor(clinic, day.getDay());
  if (hours && !hours.length) {
    return { slots: [], message: `${clinic.name} is closed on ${WEEKDAY_NAMES[day.getDay()]}s - try another date` };
  }

  const pq = { clinicIds: clinic._id, isActive: true, $or: [{ serviceIds: service._id }, { serviceIds: { $size: 0 } }] };
  if (providerId) pq._id = providerId;
  const providers = await Provider.find(pq, "displayName").lean();
  if (!providers.length) {
    return { slots: [], message: providerId ? "This provider does not offer this service at this clinic" : "No active provider offers this service at this clinic" };
  }
  const pids = providers.map((p) => p._id);
  const dayEnd = addDays(day, 1);
  const [rosters, exceptions, appts] = await Promise.all([
    RosterTemplate.find({ providerId: { $in: pids }, clinicId: clinic._id, weekday: day.getDay(), isActive: true }).lean(),
    RosterException.find({ providerId: { $in: pids }, startAt: { $lt: dayEnd }, endAt: { $gt: day } }).lean(),
    Appointment.find({ providerId: { $in: pids }, status: { $in: ACTIVE_STATUSES }, startAt: { $lt: dayEnd }, endAt: { $gt: day } }, "providerId startAt endAt").lean(),
  ]);

  const dur = service.durationMin;
  const step = TICK_MIN;
  const slots = [];
  for (const p of providers) {
    const blocks = blocksForDay(rosters, { providerId: p._id, clinicId: clinic._id, day }).filter((b) => rosterOffersService(b, service._id));
    const exIvs = exceptionIntervals(exceptions.filter((x) => sameId(x.providerId, p._id)), { day, clinicId: clinic._id });
    const busy = appts.filter((a) => sameId(a.providerId, p._id))
      .map((a) => ({ start: minutesFrom(day, a.startAt), end: minutesFrom(day, a.endAt) }));
    const seen = new Set();
    for (const block of blocks) {
      for (const iv of blockWorkingIntervals(block, hours)) {
        for (let t = Math.ceil(iv.start / step) * step; t + dur <= iv.end; t += dur) {
          const sAt = addMinutes(day, t);
          if (sAt < now || sAt >= horizonEnd || seen.has(t)) continue;
          const te = t + dur;
          if (exIvs.some((x) => x.start < te && t < x.end)) continue;
          if (busy.some((b) => b.start < te && t < b.end)) continue;
          seen.add(t);
          slots.push({ providerId: String(p._id), providerName: p.displayName, startAt: sAt, endAt: addMinutes(day, te) });
        }
      }
    }
  }
  slots.sort((a, b) => a.startAt - b.startAt || a.providerName.localeCompare(b.providerName));
  return slots.length ? { slots } : { slots, message: NO_SLOTS_MESSAGE };
}

// [{providerId, providerName, startAt: Date, endAt: Date}] sorted by start time then provider name.
export async function getFreeSlots(args, opts) {
  return (await findFreeSlots(args, opts)).slots;
}

// Capacity of every provider rostered (or booked) at the clinic on that day, for the WHOLE day (past time included):
// rosteredMinutes = roster block minutes - breaks - exceptions (clipped to clinic hours);
// bookedMinutes = minutes of active appointments (booked/checked_in/attended) at this clinic;
// freeMinutes = rostered time not covered by any active appointment of the provider;
// freeSlots = number of whole free 15-minute blocks (CAPACITY_SLOT_MIN) inside the free time.
export async function capacityForDay({ clinicId, date, providerId } = {}) {
  const day = dayStart(date);
  const dayEnd = addDays(day, 1);
  const clinic = await Clinic.findById(clinicId).lean();
  if (!clinic) return [];
  const pq = { clinicIds: clinic._id };
  if (providerId) pq._id = providerId;
  const providers = await Provider.find(pq, "displayName isActive").lean();
  if (!providers.length) return [];
  const pids = providers.map((p) => p._id);
  const [rosters, exceptions, appts] = await Promise.all([
    RosterTemplate.find({ providerId: { $in: pids }, clinicId: clinic._id, weekday: day.getDay(), isActive: true }).lean(),
    RosterException.find({ providerId: { $in: pids }, startAt: { $lt: dayEnd }, endAt: { $gt: day } }).lean(),
    Appointment.find({ providerId: { $in: pids }, status: { $in: ACTIVE_STATUSES }, startAt: { $lt: dayEnd }, endAt: { $gt: day } }, "providerId clinicId startAt endAt").lean(),
  ]);
  const hours = clinicHoursFor(clinic, day.getDay());
  const rows = [];
  for (const p of providers) {
    const blocks = blocksForDay(rosters, { providerId: p._id, clinicId: clinic._id, day });
    let avail = blocks.flatMap((b) => blockWorkingIntervals(b, hours));
    avail = subtractIntervals(avail, exceptionIntervals(exceptions.filter((x) => sameId(x.providerId, p._id)), { day, clinicId: clinic._id }));
    const mine = appts.filter((a) => sameId(a.providerId, p._id));
    const bookedMinutes = mine.filter((a) => sameId(a.clinicId, clinic._id))
      .reduce((n, a) => n + Math.round((new Date(a.endAt) - new Date(a.startAt)) / MS_MIN), 0);
    const rosteredMinutes = sumMinutes(avail);
    if (!rosteredMinutes && !bookedMinutes) continue;
    const free = subtractIntervals(avail, mine.map((a) => ({ start: minutesFrom(day, a.startAt), end: minutesFrom(day, a.endAt) })));
    rows.push({
      providerId: String(p._id),
      providerName: p.displayName,
      rosteredMinutes,
      bookedMinutes,
      freeMinutes: sumMinutes(free),
      freeSlots: free.reduce((n, iv) => n + Math.floor((iv.end - iv.start) / CAPACITY_SLOT_MIN), 0),
      slotMinutes: CAPACITY_SLOT_MIN,
    });
  }
  rows.sort((a, b) => a.providerName.localeCompare(b.providerName));
  return rows;
}
