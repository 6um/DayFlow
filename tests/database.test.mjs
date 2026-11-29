import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
test("atomic edits, conflict, user isolation and restore", async () => {
  const db = new PGlite();
  await db.exec(
    "create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select current_setting('app.actor')::uuid $$;",
  );
  await db.exec(
    await readFile("supabase/migrations/001_workspace.sql", "utf8"),
  );
  const user = () => db.exec("set app.actor='" + crypto.randomUUID() + "'");
  const write = async (ops, undo = null) =>
    (
      await db.query("select df_write($1::jsonb,$2) as id", [
        JSON.stringify(ops),
        undo,
      ])
    ).rows[0].id;
  const read = async () =>
    (await db.query("select df_read() as data")).rows[0].data;
  await user();
  const op = {
    id: crypto.randomUUID(),
    expected: 0,
    data: { kind: "task", title: "draft" },
  };
  const first = await write([op]);
  await assert.rejects(
    () => write([{ ...op, id: crypto.randomUUID() }, op]),
    /revision_conflict/,
  );
  assert.equal((await read()).records.length, 1);
  const second = await write([
    { ...op, expected: first, data: { ...op.data, title: "ready" } },
  ]);
  await assert.rejects(() => write([], first), /revision_conflict/);
  await write([], second);
  assert.equal((await read()).records[0].data.title, "draft");
  await db.exec(await readFile("supabase/migrations/002_history.sql", "utf8"));
  const history = (await read()).history;
  assert.equal(history[1].undone, true);
  assert.equal(history[1].items[0].title, "ready");
  assert.deepEqual(history[1].items[0].fields, ["title"]);
  assert.equal(history[2].items[0].action, "created");
  await user();
  assert.equal((await read()).records.length, 0);
  await db.close();
});
