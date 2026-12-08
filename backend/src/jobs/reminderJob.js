// Reminder job (owner: B4). Every minute: schedule reminders for future booked appointments that lack them,
// then process due reminders. SIMULATED delivery only. Never throws into the server.
import cron from "node-cron";
import { processDueReminders, scheduleMissingReminders } from "../services/reminders.js";

let running = false;

export async function runReminderTick(now = new Date()) {
  if (running) return null; // previous tick still busy: skip, never overlap
  running = true;
  try {
    const scheduled = await scheduleMissingReminders(now);
    const result = await processDueReminders(now);
    if (scheduled || result.processed) {
      console.log(`[jobs] reminders: scheduled ${scheduled}, processed ${result.processed} (sent ${result.sent}, failed ${result.failed}, cancelled ${result.cancelled}) - simulated, nothing delivered`);
    }
    return { scheduled, ...result };
  } catch (err) {
    console.error("[jobs] reminder tick failed:", err.message);
    return null;
  } finally {
    running = false;
  }
}

export function startReminderJob() {
  return cron.schedule("* * * * *", () => {
    runReminderTick().catch(() => {});
  }, { name: "lifecare-reminders" });
}
