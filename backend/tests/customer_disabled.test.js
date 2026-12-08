// Customer portal switched off (the default): config says disabled, every other customer route is 404.
// The flag is forced off before the app loads (dotenv never overrides an existing variable).
process.env.CUSTOMER_PORTAL_ENABLED = "false";

const { test, before, after } = await import("node:test");
const assert = (await import("node:assert/strict")).default;
const request = (await import("supertest")).default;
const H = await import("./helpers.js");

before(() => H.setup("customer_off"));
after(H.teardown);

test("portal is off by default", async () => {
  const res = await request(H.app).get("/api/v1/customer/config").expect(200);
  assert.deepEqual(res.body.data, { enabled: false });
  for (const [method, path] of [["get", "/api/v1/customer/auth/nonce"], ["post", "/api/v1/customer/auth/google"], ["get", "/api/v1/customer/me"], ["get", "/api/v1/customer/appointments"]]) {
    const r = await request(H.app)[method](path).send({});
    assert.equal(r.status, 404, `${method} ${path} -> ${r.status}`);
  }
});
