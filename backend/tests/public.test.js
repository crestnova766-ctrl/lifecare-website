// Public home-page data: no sign-in needed, only non-personal clinic information.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, app } from "./helpers.js";
import { hoursSummary } from "../src/modules/public/public.routes.js";

before(() => setup("public"));
after(teardown);

test("public clinics list needs no sign-in and exposes only public fields", async () => {
  const res = await request(app).get("/api/v1/public/clinics").expect(200);
  assert.ok(res.body.data.length >= 2);
  const a = res.body.data.find((c) => c.name === "Clinic A");
  assert.deepEqual(Object.keys(a).sort(), ["address", "hours", "name", "phone", "services"]);
  assert.equal(a.hours, "Mon-Fri 08:00-17:00");
  assert.deepEqual(a.services, ["GP consultation", "Physiotherapy"]);
});

test("opening hours are summarised by grouping matching days", () => {
  const h = (weekday, open, close) => ({ weekday, open, close });
  assert.equal(hoursSummary([h(1, "09:00", "17:00"), h(2, "09:00", "17:00"), h(3, "09:00", "17:00"), h(6, "09:00", "13:00")]), "Mon-Wed 09:00-17:00, Sat 09:00-13:00");
  assert.equal(hoursSummary([]), "Hours not set");
});
