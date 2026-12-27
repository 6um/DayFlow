import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { handleAccess } from "../api/access.mjs";

const owner = crypto.randomUUID();
const member = crypto.randomUUID();
const env = {
  VITE_DAYFLOW_ACCESS_REQUESTS: "true",
  DAYFLOW_OWNER_ID: owner,
  VITE_SUPABASE_URL: "https://example.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "test-only",
  DAYFLOW_ACCESS_LIMIT: "1",
};

function token(sub, claims = {}) {
  const payload = {
    sub,
    role: "authenticated",
    aud: "authenticated",
    ...claims,
  };
  return (
    "eyJhbGciOiJIUzI1NiJ9." +
    Buffer.from(JSON.stringify(payload)).toString("base64url") +
    ".test"
  );
}

test("access requests stay private and only the owner can generate a limited invitation link", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
  `);
  await db.exec(await readFile("supabase/migrations/003_access.sql", "utf8"));
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    for (const sql of [
      "select * from public.df_access_requests",
      "select * from public.df_access_attempts",
      "select public.df_access_queue()",
      "select public.df_request_access('x@example.org','note','source',1)",
      "select public.df_review_access(gen_random_uuid(),'approve',1)",
    ])
      await assert.rejects(db.query(sql), /permission denied/);
  }
  await db.exec("set role service_role");

  const primary = token(owner);
  const ordinary = token(member);
  const delegate = token(owner, { client_id: crypto.randomUUID() });
  const sessions = new Map([
    [primary, owner],
    [ordinary, member],
    [delegate, owner],
  ]);
  const invitations = [];
  const hash = crypto.randomUUID();
  let inviteStatus = 200;
  const client = {
    auth: {
      async getUser(jwt) {
        const id = sessions.get(jwt);
        return id
          ? { data: { user: { id } }, error: null }
          : { data: { user: null }, error: new Error("invalid") };
      },
      admin: {
        async generateLink({ type, email }) {
          if (inviteStatus !== 200) return { error: { status: inviteStatus } };
          invitations.push({ type, email });
          return {
            data: {
              user: { id: crypto.randomUUID(), email },
              properties: {
                hashed_token: hash,
                verification_type: type,
                email_otp: "123456",
                action_link: "https://example.invalid/verify",
              },
            },
            error: null,
          };
        },
      },
    },
    async rpc(name, args = {}) {
      const params = Object.keys(args).map((key, i) => key + " => $" + (i + 1));
      const sql =
        "select public." + name + "(" + params.join(",") + ") as data";
      const { rows } = await db.query(sql, Object.values(args));
      return { data: rows[0].data, error: null };
    },
  };
  async function call(jwt, body, config = env) {
    const req = new Request("https://example.invalid/api/access", {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "x-vercel-forwarded-for": "192.0.2.1",
        ...(jwt ? { Authorization: "Bearer " + jwt } : {}),
      },
      body: JSON.stringify(body),
    });
    const res = await handleAccess(req, config, client);
    assert.equal(res.headers.get("cache-control"), "no-store");
    return { status: res.status, body: await res.json() };
  }

  const a = { email: "first@example.org", note: "private note" };
  const b = { email: "second@example.org", note: "another note" };
  assert.equal((await call(null, { ...b, note: "n".repeat(301) })).status, 400);
  assert.ok(
    (await call(null, a, { ...env, DAYFLOW_OWNER_ID: "" })).status >= 400,
  );
  const first = await call(null, a);
  assert.deepEqual(first.body, { ok: true });
  assert.ok(first.status >= 200 && first.status < 300);
  assert.deepEqual(
    await call(null, { ...a, email: "FIRST@example.org", note: "changed" }),
    first,
  );
  assert.deepEqual(await call(null, b), first);
  assert.doesNotMatch(JSON.stringify(first), /first@example|private note/);
  assert.ok((await call(null)).status >= 400);
  assert.equal((await call(delegate)).status, 401);
  assert.deepEqual((await call(ordinary)).body, { owner: false });
  const queue = (await call(primary)).body;
  assert.equal(queue.owner, true);
  assert.equal(queue.remaining, 1);
  assert.equal(queue.requests.length, 2);
  const [approve, other] = [a, b].map(({ email, note }) => {
    const row = queue.requests.find((r) => r.email === email);
    assert.equal(row.note, note);
    return { id: row.id, action: "approve" };
  });
  assert.equal((await call(null, approve)).status, 400);
  for (const jwt of [ordinary, delegate, token(owner, { bogus: true })]) {
    assert.equal((await call(jwt, approve)).status, 403);
  }
  assert.equal(
    (await call(primary, { ...approve, action: "sent" })).status,
    400,
  );
  assert.deepEqual(invitations, []);
  inviteStatus = 429;
  assert.equal((await call(primary, approve)).status, 502);
  assert.equal((await call(primary)).body.remaining, 1);
  inviteStatus = 200;
  const results = await Promise.all(
    [approve, approve, other].map((body) => call(primary, body)),
  );
  assert.equal(
    results.filter((r) => r.status >= 200 && r.status < 300).length,
    1,
  );
  assert.equal(invitations.length, 1);
  assert.ok(results.some((r) => r.body.error === "limit"));
  assert.equal(invitations[0].type, "invite");
  assert.ok([a.email, b.email].includes(invitations[0].email));
  assert.deepEqual(results.find((r) => r.status === 200).body, {
    ok: true,
    token_hash: hash,
  });
  for (const result of results.filter((r) => r.status !== 200))
    assert.ok(!JSON.stringify(result).includes(hash));
  const after = (await call(primary)).body;
  assert.ok(!JSON.stringify(after).includes(hash));
  assert.equal(after.remaining, 0);
  assert.equal(after.requests.length, 1);
  assert.notEqual(after.requests[0].email, invitations[0].email);
  const reject = { id: after.requests[0].id, action: "reject" };
  assert.ok((await call(ordinary, reject)).status >= 400);
  assert.deepEqual((await call(primary, reject)).body, { ok: true });
  assert.deepEqual((await call(primary)).body.requests, []);
  assert.equal(invitations.length, 1);

  // An ambiguous provider failure must not free a potentially used slot.
  const raised = { ...env, DAYFLOW_ACCESS_LIMIT: "2" };
  const third = { email: "third@example.org", note: "" };
  assert.deepEqual(await call(null, third, raised), first);
  assert.deepEqual(await call(null, third, raised), first);
  assert.equal((await call(null, third, raised)).status, 429);
  const [pending] = (await call(primary, undefined, raised)).body.requests;
  inviteStatus = 503;
  assert.ok(
    (await call(primary, { id: pending.id, action: "approve" }, raised))
      .status >= 400,
  );
  assert.equal((await call(primary, undefined, raised)).body.remaining, 0);
});
