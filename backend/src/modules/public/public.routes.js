// /api/v1/public: read-only information for the public home page. No sign-in, no personal data.
import { Router } from "express";
import { Clinic, Service } from "../../models/index.js";
import { asyncHandler } from "../../middleware/errors.js";

const router = Router();
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// "Mon-Fri 08:00-17:00, Sat 09:00-13:00": consecutive days with the same hours are grouped.
export function hoursSummary(openingHours = []) {
  const byDay = new Map(openingHours.map((h) => [h.weekday, `${h.open}-${h.close}`]));
  const order = [1, 2, 3, 4, 5, 6, 0];
  const parts = [];
  let i = 0;
  while (i < order.length) {
    const hours = byDay.get(order[i]);
    if (!hours) { i += 1; continue; }
    let j = i;
    while (j + 1 < order.length && byDay.get(order[j + 1]) === hours) j += 1;
    parts.push(`${DAY[order[i]]}${j > i ? `-${DAY[order[j]]}` : ""} ${hours}`);
    i = j + 1;
  }
  return parts.join(", ") || "Hours not set";
}

router.get("/clinics", asyncHandler(async (req, res) => {
  const [clinics, services] = await Promise.all([
    Clinic.find({ isActive: { $ne: false } }, "name address phone openingHours serviceIds").sort("name").lean(),
    Service.find({ isActive: { $ne: false } }, "name").lean(),
  ]);
  const names = new Map(services.map((s) => [String(s._id), s.name]));
  res.set("Cache-Control", "public, max-age=300");
  res.json({
    data: clinics.map((c) => ({
      name: c.name,
      address: (c.address || "").replace(/\s*\(fictional\)\s*$/i, ""),
      phone: c.phone || "",
      hours: hoursSummary(c.openingHours),
      services: (c.serviceIds?.length ? c.serviceIds.map((id) => names.get(String(id))) : [...names.values()]).filter(Boolean).sort(),
    })),
  });
}));

export default router;
