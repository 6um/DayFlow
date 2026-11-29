import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const exec = promisify(execFile);
const scheduledDate = new Date(Date.now() + 7 * 86400000)
  .toISOString()
  .slice(0, 10);
const followingDate = new Date(Date.now() + 8 * 86400000)
  .toISOString()
  .slice(0, 10);
test(
  "stdio MCP and CLI share records, atomic scheduling, recurrence, conflicts and undo",
  { timeout: 30000 },
  async () => {
    const db = new PGlite();
    const http = createServer(async (req, res) => {
      try {
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        const result =
          req.url === "/api/df_read"
            ? await db.query("select df_read() as value")
            : await db.query("select df_write($1::jsonb,$2::bigint) as value", [
                JSON.stringify(body.ops),
                body.undo_id ?? null,
              ]);
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(result.rows[0].value));
      } catch (error) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: error.message }));
      }
    });
    const client = new Client({ name: "dayflow-test", version: "1.0.0" });
    try {
      await db.exec(
        "create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;",
      );
      for (const file of ["001_workspace.sql", "002_history.sql"])
        await db.exec(
          await readFile(
            new URL(`../supabase/migrations/${file}`, import.meta.url),
            "utf8",
          ),
        );
      await new Promise((resolve, reject) => {
        http.once("error", reject);
        http.listen(0, "127.0.0.1", resolve);
      });
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !key.startsWith("DAYFLOW_"),
        ),
      );
      env.DAYFLOW_LOCAL_URL = `http://127.0.0.1:${http.address().port}`;
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [new URL("../bin/dayflow-mcp.mjs", import.meta.url).pathname],
        env,
        stderr: "pipe",
      });
      let stderr = "";
      transport.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      await client.connect(transport);
      const tools = (await client.listTools()).tools;
      assert.equal(tools.length, 10);
      assert.equal(
        tools.find((t) => t.name === "dayflow_list").annotations.readOnlyHint,
        true,
      );
      assert.ok(
        tools
          .find((t) => t.name === "dayflow_update")
          .inputSchema.required.includes("revision"),
      );
      const call = (name, args = {}) =>
        client.callTool({ name: `dayflow_${name}`, arguments: args });
      const ok = async (name, args) => {
        const response = await call(name, args);
        assert.notEqual(
          response.isError,
          true,
          JSON.stringify(response.content),
        );
        assert.deepEqual(
          JSON.parse(response.content[0].text),
          response.structuredContent,
        );
        return response.structuredContent.result;
      };
      assert.deepEqual(await ok("list"), []);
      const project = await ok("create", {
        data: { kind: "project", title: "MCP QA" },
      });
      const quick = await ok("quick", {
        text: `MCP schedule ${scheduledDate} 14:30 45分钟`,
      });
      let task = (await ok("list", { kind: "task" }))[0];
      assert.equal(task.id, quick.id);
      const blocks = await ok("agenda", { date: scheduledDate });
      assert.equal(blocks.length, 1);
      assert.equal(
        Date.parse(blocks[0].data.end) - Date.parse(blocks[0].data.start),
        45 * 60000,
      );
      assert.equal(blocks[0].data.task, task.id);
      const change = await ok("update", {
        id: task.id,
        revision: task.revision,
        patch: { project: project.id, title: "shared task" },
      });
      const conflict = await call("update", {
        id: task.id,
        revision: task.revision,
        patch: { title: "stale" },
      });
      assert.equal(conflict.isError, true);
      assert.match(conflict.content[0].text, /revision_conflict/);
      assert.equal((await call("complete", { id: task.id })).isError, true);
      assert.equal(
        (
          await call("create", {
            data: { kind: "task", title: "invalid", priority: "p1" },
          })
        ).isError,
        true,
      );
      const cli = async (...args) =>
        JSON.parse(
          (await exec(process.execPath, ["bin/dayflow.mjs", ...args], { env }))
            .stdout,
        );
      task = (await cli("list", "task"))[0];
      assert.equal(task.data.title, "shared task");
      assert.equal(task.revision, change);
      await ok("complete", { id: task.id, revision: task.revision });
      assert.equal((await cli("list", "task"))[0].data.status, "done");
      assert.equal(
        (await ok("progress", { projectId: project.id }))[0].done,
        1,
      );
      const history = await ok("history");
      await ok("undo", { changeId: history[0].id });
      task = (await ok("list", { kind: "task", text: "shared" }))[0];
      assert.notEqual(task.data.status, "done");
      await ok("update", {
        id: task.id,
        revision: task.revision,
        patch: { repeat: "daily" },
      });
      task = (await cli("list", "task"))[0];
      await ok("complete", { id: task.id, revision: task.revision });
      assert.equal((await cli("list", "task"))[0].data.planDate, followingDate);
      assert.equal((await ok("agenda", { date: followingDate })).length, 1);
      // References prevent partial writes when an archive cannot be applied.
      task = (await cli("list", "task"))[0];
      assert.equal(
        (await call("archive", { id: task.id, revision: task.revision }))
          .isError,
        true,
      );
      assert.equal((await cli("list", "task")).length, 1);
      const idea = await ok("create", {
        data: { kind: "idea", title: "archive me" },
      });
      const ideaRow = (await ok("list", { kind: "idea" }))[0];
      const archiveChange = await ok("archive", {
        id: idea.id,
        revision: ideaRow.revision,
      });
      assert.deepEqual(await ok("list", { kind: "idea" }), []);
      await ok("undo", { changeId: archiveChange });
      assert.equal((await ok("list", { kind: "idea" })).length, 1);
      // Failed quick input must not leave half a task/time-block transaction.
      const count = (await cli("list")).length;
      assert.equal(
        (await call("quick", { text: "bad time 2026-03-29 02:30" })).isError,
        true,
      );
      assert.equal((await cli("list")).length, count);
      assert.equal(stderr, "");
    } finally {
      await client.close();
      await new Promise((resolve) => http.close(resolve));
      await db.close();
    }
  },
);
