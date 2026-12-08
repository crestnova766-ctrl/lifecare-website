// LifeCare API entry point.
import { env } from "./src/config/env.js";
import { connectDB } from "./src/db/connect.js";
import { createApp } from "./src/app.js";
import { startJobs } from "./src/jobs/index.js";

async function main() {
  console.log(`[api] LifeCare API starting (${env.nodeEnv})`);
  await connectDB(env.mongoUri);
  const app = createApp({ clientUrl: env.clientUrl, trustProxy: env.trustProxy, webDir: env.webDir });
  app.listen(env.port, () => {
    console.log(`[api] listening on http://localhost:${env.port}/api/v1` + (env.webDir ? ` (also serving the web app from ${env.webDir})` : ""));
    if (env.enableJobs) startJobs();
  });
}

main().catch((err) => {
  console.error("[api] failed to start:", err.message);
  process.exit(1);
});
