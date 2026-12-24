import { z } from "zod";
import { createPluginAuth } from "../server/chatgpt-auth.mjs";

const httpsUrl = z.url({ protocol: /^https$/ });
const configSchema = z.object({
  DAYFLOW_MCP_URL: httpsUrl.refine(
    (value) => value === new URL(value).origin + "/mcp",
  ),
  DAYFLOW_MCP_AUTH_ISSUER: httpsUrl.refine(
    (value) => value === new URL(value).origin + "/auth/v1",
  ),
});

export function getPluginAuth() {
  const config = configSchema.safeParse(process.env);
  if (!config.success) return null;
  const { DAYFLOW_MCP_URL: resource, DAYFLOW_MCP_AUTH_ISSUER: issuer } =
    config.data;
  const client = z.uuid().safeParse(process.env.DAYFLOW_MCP_CLIENT_ID);
  return createPluginAuth({
    resource,
    issuer,
    clientId: client.success ? client.data : null,
  });
}
