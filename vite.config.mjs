import { defineConfig, loadEnv } from "vite";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { openLocalDatabase } from "./server/local-database.mjs";

export default defineConfig(({ mode }) => {
  let workspace;
  let stopOnInterrupt;
  return {
    build: {
      rollupOptions: {
        input: [
          fileURLToPath(new URL("./index.html", import.meta.url)),
          fileURLToPath(new URL("./chatgpt/web/index.html", import.meta.url)),
        ],
      },
    },
    server: { strictPort: true },
    plugins: [
      {
        name: "local-personal-workspace",
        async configureServer(server) {
          if (loadEnv(mode, process.cwd()).VITE_SUPABASE_URL) return;
          const directory = process.env.DAYFLOW_DB_DIR || ".local/postgres";
          workspace = await openLocalDatabase(directory);
          const { db } = workspace;
          stopOnInterrupt = () => {
            server.close().then(
              () => process.exit(0),
              (error) => {
                console.error(error);
                process.exit(1);
              },
            );
          };
          process.once("SIGINT", stopOnInterrupt);
          if (
            !(await db.query("select to_regclass('public.df_records') as tbl"))
              .rows[0].tbl
          ) {
            const migration = await readFile(
              "supabase/migrations/001_workspace.sql",
              "utf8",
            );
            await db.exec(
              "begin; create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;" +
                migration +
                "commit;",
            );
          }
          await db.exec(
            await readFile("supabase/migrations/002_history.sql", "utf8"),
          );
          server.middlewares.use("/api", async (req, res) => {
            res.setHeader("Content-Type", "application/json");
            try {
              if (
                !["127.0.0.1", "localhost", "[::1]"].includes(
                  new URL("http://" + req.headers.host).hostname,
                ) ||
                (req.headers.origin &&
                  req.headers.origin !== "http://" + req.headers.host)
              )
                throw Error("forbidden");
              if (
                req.method !== "POST" ||
                !req.headers["content-type"]?.startsWith("application/json")
              )
                throw Error("invalid_request");
              let raw = "";
              for await (const part of req) {
                raw += part;
                if (raw.length > 4000000) throw Error("too_large");
              }
              const body = JSON.parse(raw);
              const query =
                req.url === "/df_read"
                  ? await db.query("select df_read() as value")
                  : req.url === "/df_write"
                    ? await db.query(
                        "select df_write($1::jsonb,$2::bigint) as value",
                        [JSON.stringify(body.ops), body.undo_id ?? null],
                      )
                    : null;
              if (!query) throw Error("unknown_method");
              res.end(JSON.stringify(query.rows[0].value));
            } catch (error) {
              res.statusCode = 400;
              res.end(JSON.stringify({ message: error.message }));
            }
          });
        },
        async closeBundle() {
          if (stopOnInterrupt) process.off("SIGINT", stopOnInterrupt);
          await workspace?.close();
        },
      },
    ],
  };
});
