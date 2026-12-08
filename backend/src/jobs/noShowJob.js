// No-show suggestion job (owner: B4). Every 5 minutes: count booked appointments whose start + grace has passed.
// Suggestions only: appointments are NEVER marked no-show automatically (front desk decides).
import cron from "node-cron";
import { Appointment } from "../models/index.js";
import { getPolicy } from "../services/policy.js";

export async function countNoShowSuggestions(now = new Date()) {
  const clinicIds = await Appointment.distinct("clinicId", { status: "booked", startAt: { $lt: now } });
  let total = 0;
  for (const clinicId of clinicIds) {
    const { noShowGraceMinutes = 15 } = await getPolicy(clinicId);
    const cutoff = new Date(now.getTime() - noShowGraceMinutes * 60 * 1000);
    total += await Appointment.countDocuments({ clinicId, status: "booked", startAt: { $lt: cutoff } });
  }
  return total;
}

let running = false;
let lastCount = null;

export async function runNoShowTick(now = new Date()) {
  if (running) return null;
  running = true;
  try {
    const count = await countNoShowSuggestions(now);
    if (count > 0 || (lastCount !== null && lastCount !== count)) {
      console.log(`[jobs] no-show suggestions: ${count} booked appointment(s) past start + grace (not auto-marked)`);
    }
    lastCount = count;
    return count;
  } catch (err) {
    console.error("[jobs] no-show tick failed:", err.message);
    return null;
  } finally {
    running = false;
  }
}

export function startNoShowJob() {
  return cron.schedule("*/5 * * * *", () => {
    runNoShowTick().catch(() => {});
  }, { name: "lifecare-no-show-suggestions" });
}
