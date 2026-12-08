// Background jobs (node-cron). Started by server.js unless LIFECARE_ENABLE_JOBS=false or NODE_ENV=test.
import { startReminderJob } from "./reminderJob.js";
import { startNoShowJob } from "./noShowJob.js";
import { startEmailJob } from "./emailJob.js";

export function startJobs() {
  const started = [];
  for (const [name, fn] of [["reminders", startReminderJob], ["no-show suggestions", startNoShowJob], ["email delivery", startEmailJob]]) {
    try {
      if (fn()) started.push(name);
    } catch (err) {
      console.error(`[jobs] failed to start ${name}:`, err.message);
    }
  }
  if (started.length) console.log(`[jobs] started: ${started.join(", ")}`);
}
