import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SignJWT, generateKeyPair } from "jose";
import { day, shift } from "../src/model.ts";
import { createPluginAuth } from "../server/chatgpt-auth.mjs";
import { createPluginHttp } from "../server/chatgpt-http.mjs";
import { createPluginStore } from "../server/chatgpt-store.mjs";

const issuer = "https://test.dayflow.invalid/auth/v1";
const resource = "https://test.dayflow.invalid/mcp";
const clientId = crypto.randomUUID();

async function createDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role supabase_auth_admin;
    create schema auth;
    create table auth.users (id uuid primary key, email_confirmed_at timestamptz, banned_until timestamptz);
    create table auth.sessions (id uuid primary key, user_id uuid references auth.users, not_after timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
    $$;
  `);
  for (const file of [
    "migrations/001_workspace.sql",
    "migrations/002_history.sql",
    "chatgpt/003_plugin.sql",
  ]) {
    await db.exec(
      await readFile(new URL(`../supabase/${file}`, import.meta.url), "utf8"),
    );
  }
  await db.query("insert into dayflow_plugin.oauth_clients values ($1,$2)", [
    clientId,
    resource,
  ]);
  return db;
}

async function account(db) {
  const sub = crypto.randomUUID();
  const session_id = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  await db.query("insert into auth.users values ($1,now(),null)", [sub]);
  await db.query("insert into auth.sessions values ($1,$2,null)", [
    session_id,
    sub,
  ]);
  await db.query("insert into df_records values ($1,$2,$3,1)", [
    sub,
    projectId,
    { kind: "project", title: "Shared project title" },
  ]);
  return { sub, session_id, projectId };
}

function oneConnection(db) {
  let available = Promise.resolve();
  return {
    async connect() {
      const current = available;
      let release;
      available = new Promise((resolve) => {
        release = resolve;
      });
      await current;
      return { query: db.query.bind(db), release };
    },
  };
}

test("remote ChatGPT MCP verifies credentials and isolates two accounts on one pooled connection", async (t) => {
  const db = await createDatabase();
  t.after(() => db.close());
  const a = await account(db);
  const b = await account(db);
  await db.exec("set role supabase_auth_admin");
  const hooks = await db.query(
    `select
    public.df_plugin_access_token_hook($1::jsonb)->'claims'->>'aud' as plug,
    public.df_plugin_access_token_hook($2::jsonb)->'claims'->>'aud' as web`,
    [
      { claims: { client_id: clientId, aud: "authenticated" } },
      { claims: { aud: "authenticated" } },
    ],
  );
  assert.deepEqual(hooks.rows[0], { plug: resource, web: "authenticated" });
  await db.exec("set role dayflow_mcp");
  await assert.rejects(
    () => db.query("select * from public.df_records"),
    /permission denied/,
  );
  await assert.rejects(
    () => db.query("select * from public.df_changes"),
    /permission denied/,
  );
  await assert.rejects(
    () => db.query("select public.df_read()"),
    /permission denied/,
  );
  await assert.rejects(
    () => db.query("select * from dayflow_plugin.oauth_clients"),
    /permission denied/,
  );
  await assert.rejects(
    () => db.query("select dayflow_plugin.read_records()"),
    /auth_required/,
  );

  const keys = await generateKeyPair("ES256");
  const otherKeys = await generateKeyPair("ES256");
  function token(
    user,
    {
      iss = issuer,
      aud = resource,
      expires = "5m",
      signingKey = keys.privateKey,
      oauthClient = clientId,
      role = "authenticated",
      session = user.session_id,
    } = {},
  ) {
    return new SignJWT({ session_id: session, client_id: oauthClient, role })
      .setProtectedHeader({ alg: "ES256" })
      .setSubject(user.sub)
      .setIssuer(iss)
      .setAudience(aud)
      .setExpirationTime(expires)
      .sign(signingKey);
  }
  const auth = createPluginAuth({ issuer, resource, clientId }, keys.publicKey);
  const store = createPluginStore(oneConnection(db));
  let storeCalls = 0;
  const handle = createPluginHttp({
    auth,
    store: (...args) => {
      storeCalls++;
      return store(...args);
    },
  });
  const aToken = await token(a);
  const bToken = await token(b);
  const unconfigured = createPluginHttp({ auth });
  assert.equal((await unconfigured(new Request(resource))).status, 401);
  assert.equal(
    (
      await unconfigured(
        new Request(resource, {
          headers: { Authorization: "Bearer " + aToken },
        }),
      )
    ).status,
    503,
  );

  for (const invalid of [
    null,
    await token(a, { aud: issuer }),
    await token(a, { iss: resource }),
    await token(a, { expires: 10 }),
    await token(a, { oauthClient: crypto.randomUUID() }),
    await token(a, { role: "service_role" }),
    await token(a, { signingKey: otherKeys.privateKey }),
  ]) {
    const response = await handle(
      new Request(resource, {
        method: "POST",
        headers: invalid ? { Authorization: "Bearer " + invalid } : {},
      }),
    );
    assert.equal(response.status, 401);
    assert.match(
      response.headers.get("www-authenticate"),
      /oauth-protected-resource\/mcp/,
    );
  }
  assert.equal(
    (
      await handle(
        new Request(resource, {
          method: "POST",
          headers: {
            Origin: "https://elsewhere.invalid",
            Authorization: "Bearer " + aToken,
          },
        }),
      )
    ).status,
    403,
  );
  assert.equal(storeCalls, 0);

  async function connect(token) {
    const client = new Client({
      name: "dayflow-plugin-test",
      version: "1.0.0",
    });
    const transport = new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
      fetch: (url, init) => handle(new Request(url, init)),
    });
    await client.connect(transport);
    t.after(() => client.close());
    return client;
  }
  const first = await connect(aToken);
  const second = await connect(bToken);
  const call = (client, suffix, args = {}) =>
    client.callTool({ name: "dayflow_" + suffix, arguments: args });
  const ok = async (...args) => {
    const result = await call(...args);
    assert.notEqual(result.isError, true, JSON.stringify(result.content));
    assert.deepEqual(
      JSON.parse(result.content[0].text),
      result.structuredContent,
    );
    return result.structuredContent;
  };
  const error = async (client, name, args, expected) => {
    const result = await call(client, name, args);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, expected);
  };
  const { tools } = await first.listTools();
  assert.equal(tools.length, 6);
  assert.equal(tools.filter((tool) => tool.annotations.readOnlyHint).length, 2);
  assert.ok(
    tools.every((tool) => tool._meta.securitySchemes[0].type === "oauth2"),
  );
  const [aProjects, bProjects] = await Promise.all([
    ok(first, "find_tasks", { projectTitle: "Shared project title" }),
    ok(second, "find_tasks", { projectTitle: "Shared project title" }),
  ]);
  assert.deepEqual(
    aProjects.projectMatches.map(({ id }) => id),
    [a.projectId],
  );
  assert.deepEqual(
    bProjects.projectMatches.map(({ id }) => id),
    [b.projectId],
  );
  assert.deepEqual(
    (await ok(second, "find_tasks", { projectId: a.projectId })).tasks,
    [],
  );

  const timezone = "Europe/Berlin";
  const tomorrow = shift(day(Date.now(), timezone), 1);
  const after = shift(tomorrow, 1);
  const [aCreated, bCreated] = await Promise.all([
    ok(first, "quick", {
      text: "Alpha sample " + tomorrow + " 13:15 45min p2 every day",
      projectId: a.projectId,
    }),
    ok(second, "quick", {
      text: "Bravo sample " + tomorrow + " 14:15 30min p2",
      projectId: b.projectId,
    }),
  ]);
  const aTask = aCreated.task;
  const bTask = bCreated.task;
  const aBlock = aCreated.timeBlock;
  assert.equal(
    (
      await ok(first, "find_tasks", {
        from: tomorrow,
        to: tomorrow,
        priority: "p2",
        status: "todo",
        text: "sample",
      })
    ).tasks[0].id,
    aTask.id,
  );
  assert.deepEqual(
    (await ok(second, "find_tasks", { id: aTask.id })).tasks,
    [],
  );
  assert.deepEqual((await ok(first, "find_tasks", { id: bTask.id })).tasks, []);
  assert.deepEqual(
    (await ok(second, "agenda", { date: tomorrow })).timeBlocks.map(
      ({ taskId }) => taskId,
    ),
    [bTask.id],
  );
  assert.deepEqual(
    (await ok(first, "agenda", { date: tomorrow })).timeBlocks.map(
      ({ taskId }) => taskId,
    ),
    [aTask.id],
  );
  await error(
    second,
    "update",
    {
      id: aTask.id,
      revision: aTask.revision,
      patch: { title: "foreign update" },
    },
    /record_not_found/,
  );
  await error(
    first,
    "complete",
    { id: bTask.id, revision: bTask.revision },
    /record_not_found/,
  );
  await error(
    second,
    "update",
    {
      id: bTask.id,
      revision: bTask.revision,
      patch: { projectId: a.projectId },
    },
    /record_not_found/,
  );
  await error(
    first,
    "quick",
    { text: "foreign project", projectId: b.projectId },
    /record_not_found/,
  );
  await error(
    second,
    "reschedule",
    {
      id: bTask.id,
      revision: bTask.revision,
      date: after,
      block: { id: aBlock.id, revision: aBlock.revision, time: "15:00" },
    },
    /record_not_found/,
  );
  assert.equal(
    (await ok(second, "find_tasks", { id: bTask.id })).tasks[0].planDate,
    tomorrow,
  );
  await error(
    second,
    "find_tasks",
    { accountId: a.sub },
    /Invalid arguments|Unrecognized key/i,
  );

  const updated = (
    await ok(first, "update", {
      id: aTask.id,
      revision: aTask.revision,
      patch: { title: "Alpha edited", description: "example" },
    })
  ).task;
  await error(
    first,
    "reschedule",
    {
      id: aTask.id,
      revision: aTask.revision,
      date: after,
      block: { id: aBlock.id, revision: aBlock.revision, time: "15:00" },
    },
    /revision_conflict/,
  );
  const moved = await ok(first, "reschedule", {
    id: aTask.id,
    revision: updated.revision,
    date: after,
    block: { id: aBlock.id, revision: aBlock.revision, time: "15:00" },
  });
  assert.equal(moved.task.planDate, after);
  assert.equal(moved.task.revision, moved.timeBlock.revision);
  assert.equal(
    Date.parse(moved.timeBlock.end) - Date.parse(moved.timeBlock.start),
    45 * 60000,
  );
  assert.deepEqual(
    (await ok(first, "agenda", { date: tomorrow })).timeBlocks,
    [],
  );
  const advanced = await ok(first, "complete", {
    id: aTask.id,
    revision: moved.task.revision,
  });
  assert.equal(advanced.task.planDate, shift(after, 1));
  assert.equal(advanced.advanced, true);
  assert.deepEqual(
    (await ok(second, "find_tasks")).tasks.map(({ id }) => id),
    [bTask.id],
  );
  assert.equal(
    (await ok(first, "find_tasks", { id: aTask.id })).tasks[0].description,
    "example",
  );
  await assert.rejects(
    () => db.query("select dayflow_plugin.read_records()"),
    /auth_required/,
  );

  await db.exec("reset role");
  await db.query("delete from auth.sessions where id = $1", [a.session_id]);
  await db.exec("set role dayflow_mcp");
  await error(first, "find_tasks", {}, /auth_required/);
  await first.close();
  const reconnected = await connect(bToken);
  assert.deepEqual(
    (await ok(reconnected, "find_tasks")).tasks.map(({ id }) => id),
    [bTask.id],
  );
});
