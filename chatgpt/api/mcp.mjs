import pg from "pg";
import { z } from "zod";
import { createPluginHttp } from "../../server/chatgpt-http.mjs";
import { createPluginStore } from "../../server/chatgpt-store.mjs";
import { getPluginAuth } from "../runtime-auth.mjs";

const configSchema = z.object({
  DAYFLOW_MCP_DATABASE_URL: z.string().refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === "postgresql:" &&
        url.search === "" &&
        /^dayflow_mcp(?:\.[a-z0-9]+)?$/.test(url.username) &&
        Boolean(url.password)
      );
    } catch {
      return false;
    }
  }),
  DAYFLOW_MCP_DATABASE_CA: z.string().min(1),
});
let handle;

function initialize() {
  const auth = getPluginAuth();
  if (!auth) return null;
  const config = configSchema.safeParse(process.env);
  if (!config.success) return createPluginHttp({ auth });
  const settings = config.data;
  const pool = new pg.Pool({
    connectionString: settings.DAYFLOW_MCP_DATABASE_URL,
    ssl: { ca: settings.DAYFLOW_MCP_DATABASE_CA, rejectUnauthorized: true },
    max: 3,
    connectionTimeoutMillis: 5000,
    statement_timeout: 8000,
  });
  pool.on("error", () =>
    console.error("DayFlow plugin idle database connection closed"),
  );
  return createPluginHttp({ auth, store: createPluginStore(pool) });
}

export default {
  async fetch(request) {
    handle ??= initialize();
    if (!handle)
      return new Response("DayFlow plugin setup required", { status: 503 });
    return handle(request);
  },
};
