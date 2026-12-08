// Email job: every minute, deliver queued staff emails that are due (SMTP mode) and retry failures with backoff.
// In outbox mode nothing is queued, so the tick is a cheap no-op. Never throws into the server.
import cron from "node-cron";
import { drainEmailQueue } from "../services/email.js";

let running = false;

export async function runEmailTick() {
  if (running) return null;
  running = true;
  try {
    const r = await drainEmailQueue({ limit: 50 });
    if (r.processed) console.log(`[jobs] email: processed ${r.processed} (sent ${r.sent}, failed ${r.failed})`);
    return r;
  } catch (err) {
    console.error("[jobs] email tick failed:", err.message);
    return null;
  } finally {
    running = false;
  }
}

export function startEmailJob() {
  return cron.schedule("* * * * *", () => {
    runEmailTick().catch(() => {});
  }, { name: "lifecare-email" });
}
