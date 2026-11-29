import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { completion, quickParse } from "../src/workflow.ts";
import { day, instant } from "../src/model.ts";

// Shared CLI/MCP entry point. All writes retain database revision checks.
export async function executeDayflow(cmd, args = [], env = process.env) {
  let client;
  if (env.DAYFLOW_URL) {
    client = createClient(env.DAYFLOW_URL, env.DAYFLOW_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(env.DAYFLOW_ACCESS_TOKEN
        ? { accessToken: async () => env.DAYFLOW_ACCESS_TOKEN }
        : {}),
    });
    if (!env.DAYFLOW_ACCESS_TOKEN) {
      const { error } = await client.auth.signInWithPassword({
        email: env.DAYFLOW_EMAIL,
        password: env.DAYFLOW_PASSWORD,
      });
      if (error) throw error;
    }
  }
  async function rpc(name, body = {}) {
    if (client) {
      const { data, error } = await client.rpc(name, body);
      if (error) throw error;
      return data;
    }
    const base = new URL(env.DAYFLOW_LOCAL_URL || "http://127.0.0.1:5173");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))
      throw Error("Local URL must be loopback");
    const res = await fetch(new URL("/api/" + name, base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.message);
    return data;
  }
  const { records, history } = await rpc("df_read"),
    active = records.filter((r) => r.data);
  const write = (ops) => rpc("df_write", { ops });
  const file = async (path) =>
    JSON.parse(
      path === "-"
        ? await new Response(process.stdin).text()
        : await readFile(path, "utf8"),
    );
  const zone =
    active.find((r) => r.data.kind === "pref")?.data.zone || "Europe/Berlin";
  let result;
  switch (cmd) {
    case "list":
      result = active.filter(
        (r) =>
          (!args[0] || r.data.kind === args[0]) &&
          [r.data.title, r.data.tags, r.data.place]
            .join(" ")
            .toLowerCase()
            .includes((args[1] || "").toLowerCase()),
      );
      break;
    case "quick": {
      const parsed = quickParse(
        args.join(" "),
        day(Date.now(), zone),
        active.filter((r) => r.data.kind === "project"),
      );
      const id = crypto.randomUUID(),
        data = {
          kind: "task",
          title: parsed.title,
          status: "todo",
          priority: "low",
          ...parsed.fields,
        };
      const ops = [{ id, expected: 0, data }];
      if (parsed.clock) {
        const start = instant(data.planDate + "T" + parsed.clock, zone);
        ops.push({
          id: crypto.randomUUID(),
          expected: 0,
          data: {
            kind: "block",
            title: "",
            task: id,
            start,
            end: new Date(
              Date.parse(start) + Number(data.duration || 30) * 60000,
            ).toISOString(),
          },
        });
      }
      result = { id, change: await write(ops) };
      break;
    }
    case "complete": {
      const row = active.find(
        (r) => r.id === args[0] && r.data.kind === "task",
      );
      if (!row || row.revision !== Number(args[1]))
        throw Error("revision_conflict");
      if (row.data.status === "done") {
        result = { alreadyCompleted: true };
        break;
      }
      result = await write(
        completion(
          row,
          active.filter((r) => r.data.kind === "block"),
          zone,
        ).map(({ row }) => ({
          id: row.id,
          expected: row.revision,
          data: row.data,
        })),
      );
      break;
    }
    case "history":
      result = history;
      break;
    case "progress":
      result = active
        .filter(
          (r) => r.data.kind === "project" && (!args[0] || args[0] === r.id),
        )
        .map((p) => {
          const tasks = active.filter(
              (r) => r.data.project === p.id && r.data.kind === "task",
            ),
            leaves = tasks.filter(
              (r) => !tasks.some((s) => s.data.parent === r.id),
            );
          return {
            id: p.id,
            title: p.data.title,
            done: leaves.filter((r) => r.data.status === "done").length,
            total: leaves.length,
            doing: tasks.filter((r) => r.data.status === "doing").length,
          };
        });
      break;
    case "agenda": {
      const fmt = new Intl.DateTimeFormat("sv-SE", {
        timeZone:
          active.find((r) => r.data.kind === "pref")?.data.zone ||
          "Europe/Berlin",
      });
      result = active
        .filter(
          (r) =>
            r.data.kind === "block" &&
            fmt.format(new Date(r.data.start)) <= args[0] &&
            fmt.format(Date.parse(r.data.end) - 1) >= args[0],
        )
        .sort((a, b) => a.data.start.localeCompare(b.data.start));
      break;
    }
    case "idea":
    case "create": {
      const data =
        cmd === "idea"
          ? { kind: "idea", title: args.join(" ") }
          : JSON.parse(args[0]);
      const id = crypto.randomUUID();
      result = { id, change: await write([{ id, expected: 0, data }]) };
      break;
    }
    case "archive":
    case "update": {
      const [id, rev, patch] = args;
      const row = active.find((r) => r.id === id);
      if (!row) throw Error("Record not found");
      result = await write([
        {
          id,
          expected: Number(rev),
          data:
            cmd === "archive" ? null : { ...row.data, ...JSON.parse(patch) },
        },
      ]);
      break;
    }
    case "undo":
      result = await rpc("df_write", { ops: [], undo_id: Number(args[0]) });
      break;
    case "apply":
      result = await write(await file(args[0]));
      break;
    case "backup":
      result = {
        version: 1,
        records: active.map(({ id, data }) => ({ id, data })),
      };
      break;
    case "restore": {
      if (records.length) throw Error("Restore requires a fresh workspace");
      const backup = await file(args[0]);
      if (backup.version !== 1 || !Array.isArray(backup.records))
        throw Error("Invalid backup");
      result = backup.records.length
        ? await write(backup.records.map((r) => ({ ...r, expected: 0 })))
        : 0;
      break;
    }
    default:
      throw Error("Unknown DayFlow command");
  }
  return result;
}
