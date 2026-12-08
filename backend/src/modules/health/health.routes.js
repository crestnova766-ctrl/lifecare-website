import { Router } from "express";
import { createRequire } from "module";
import { dbState } from "../../db/connect.js";

const require = createRequire(import.meta.url);
const pkg = require("../../../package.json");
const router = Router();

router.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "lifecare-api",
    version: pkg.version,
    database: dbState(),
    uptimeSeconds: Math.round(process.uptime()),
    time: new Date().toISOString(),
  });
});

export default router;
