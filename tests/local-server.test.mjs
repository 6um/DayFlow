import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalDatabase } from "../server/local-database.mjs";

test(
  "local server rejects a second database owner and preserves writes after signals",
  { timeout: 30000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "dayflow-lifecycle-"));
    const directory = join(root, "postgres");
    let child;
    const start = async () => {
      child = spawn(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `
      import { createServer } from 'vite';
      const server = await createServer({server:{port:0,host:'127.0.0.1',strictPort:false},logLevel:'error'});
      await server.listen();
      console.log('READY ' + server.resolvedUrls.local[0]);
    `,
        ],
        {
          env: { ...process.env, DAYFLOW_DB_DIR: directory, CI: "true" },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let output = "";
      return await new Promise((resolve, reject) => {
        child.stdout.on("data", (chunk) => {
          output += chunk;
          const match = output.match(/READY (http:\/\/[^\s]+)/);
          if (match) resolve(match[1]);
        });
        child.stderr.on("data", (chunk) => {
          output += chunk;
        });
        child.once("error", reject);
        child.once("exit", (code) =>
          reject(Error(`Server exited (${code}): ${output}`)),
        );
      });
    };
    const rpc = async (url, name, body = {}) => {
      const res = await fetch(new URL("api/" + name, url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 200);
      return await res.json();
    };
    const stop = async (signal) => {
      const exited = once(child, "exit");
      child.kill(signal);
      const [code] = await exited;
      assert.equal(code, 0);
      child = null;
    };
    try {
      let url = await start();
      await assert.rejects(
        () => openLocalDatabase(directory),
        /already in use/,
      );
      await rpc(url, "df_write", {
        ops: [
          {
            id: crypto.randomUUID(),
            expected: 0,
            data: { kind: "task", title: "durable task" },
          },
        ],
      });
      const snapshot = await rpc(url, "df_read");
      await stop("SIGINT");
      url = await start();
      assert.deepEqual(await rpc(url, "df_read"), snapshot);
      await stop("SIGTERM");
      const workspace = await openLocalDatabase(directory);
      try {
        assert.deepEqual(
          (await workspace.db.query("select df_read() as value")).rows[0].value,
          snapshot,
        );
      } finally {
        await workspace.close();
      }
    } finally {
      if (child && child.exitCode === null) {
        const exited = once(child, "exit");
        child.kill("SIGTERM");
        await exited;
      }
      await rm(root, { recursive: true, force: true });
    }
  },
);
