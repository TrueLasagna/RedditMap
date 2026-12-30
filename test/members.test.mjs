import test from "node:test";
import assert from "node:assert/strict";
process.env.REDDIT_CLIENT_ID = "id"; process.env.REDDIT_CLIENT_SECRET = "secret";
const { default: handler } = await import("../api/members.mjs");

const call = async (r, method = "GET") => {
  const out = { headers: {} };
  const res = { setHeader: (k, v) => { out.headers[k] = v; }, status: (s) => { out.status = s; return res; }, json: (b) => { out.body = b; } };
  await handler({ method, query: { r } }, res);
  return out;
};
const reply = (status, body) => new Response(JSON.stringify(body), { status });
const kids = (...list) => ({ data: { children: list.map(([display_name, subscribers]) => ({ data: { display_name, subscribers } })) } });

test("rejects bad input without calling Reddit", async () => {
  globalThis.fetch = () => assert.fail("called Reddit");
  for (const r of ["", undefined, "a&b=c", "../x", Array(21).fill().map((_, i) => `sub${i}`).join(",")]) assert.equal((await call(r)).status, 400);
  assert.equal((await call("geography", "POST")).status, 405);
});
test("reports a failed sign-in without caching or leaking it", async () => {
  globalThis.fetch = async () => reply(401, {});
  const out = await call("geography");
  assert.equal(out.status, 502); assert.equal(out.headers["Cache-Control"], "no-store");
  assert.ok(!JSON.stringify(out.body).includes("secret"));
});
test("returns counts, skips missing ones, renews a rejected token, reuses a good one", async () => {
  const calls = [];
  let rejected = false;
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url.includes("access_token")) return reply(200, { access_token: "t", expires_in: 3600 });
    if (!rejected) { rejected = true; return reply(401, {}); }
    return reply(200, kids(["Geography", 100], ["private", null]));
  };
  const out = await call("Geography,private");
  assert.deepEqual(out.body, { members: { geography: 100 } });
  assert.match(out.headers["Cache-Control"], /s-maxage/);
  assert.equal(calls.length, 4);
  await call("Geography");
  assert.equal(calls.length, 5);
});
test("says so when credentials are missing", async () => {
  delete process.env.REDDIT_CLIENT_SECRET;
  assert.equal((await call("geography")).status, 503);
});
