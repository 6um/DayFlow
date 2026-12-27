import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { createClient } from "@supabase/supabase-js";
import { decodeJwt } from "jose";
import { z } from "zod";

const config = z.object({
  VITE_DAYFLOW_ACCESS_REQUESTS: z.literal("true"),
  VITE_SUPABASE_URL: z.url({ protocol: /^https$/ }),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  DAYFLOW_OWNER_ID: z.uuid(),
  DAYFLOW_ACCESS_LIMIT: z.coerce.number().int().min(1).max(100).default(5),
});
const application = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  note: z.string().trim().max(300).default(""),
});
const decision = z.strictObject({
  id: z.uuid(),
  action: z.enum(["approve", "reject"]),
});

function reply(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
const fail = (error, status) => reply({ error }, status);

async function authenticate(client, header) {
  const token = /^Bearer ([^\s,]+)$/i.exec(header ?? "")?.[1];
  if (!token) return null;
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user || data.user.is_anonymous) return null;
  // Inspect only the token that Supabase just authenticated. Delegated OAuth
  // clients must never inherit the owner's account-management privileges.
  try {
    const claims = decodeJwt(token);
    if (
      claims.sub === data.user.id &&
      claims.role === "authenticated" &&
      claims.aud === "authenticated" &&
      !("client_id" in claims)
    )
      return data.user.id;
  } catch {}
  return null;
}

export async function handleAccess(request, env, client) {
  const parsed = config.safeParse(env);
  if (!parsed.success) return fail("unavailable", 503);
  const settings = parsed.data;
  const limit = settings.DAYFLOW_ACCESS_LIMIT;
  try {
    client ??= createClient(
      settings.VITE_SUPABASE_URL,
      settings.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
    async function rpc(name, args) {
      const { data, error } = await client.rpc(name, args);
      if (error) throw error;
      return data;
    }

    const auth = request.headers.get("authorization");
    if (request.method === "GET") {
      const user = await authenticate(client, auth);
      if (!user) return fail("forbidden", 401);
      if (user !== settings.DAYFLOW_OWNER_ID) return reply({ owner: false });
      const { requests, used } = await rpc("df_access_queue");
      return reply({
        owner: true,
        requests,
        remaining: Math.max(0, limit - used),
      });
    }
    if (request.method !== "POST") return fail("invalid", 405);
    if (
      !/^application\/json(?:;|$)/i.test(
        request.headers.get("content-type") ?? "",
      )
    )
      return fail("invalid", 415);
    const raw = await request.text();
    if (raw.length > 4096) return fail("invalid", 413);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return fail("invalid", 400);
    }

    if (auth === null) {
      const input = application.safeParse(body);
      if (!input.success) return fail("invalid", 400);
      const ip = request.headers.get("x-vercel-forwarded-for");
      if (!isIP(ip ?? "")) return fail("unavailable", 503);
      const result = await rpc("df_request_access", {
        p_email: input.data.email,
        p_note: input.data.note,
        p_source: createHmac("sha256", settings.SUPABASE_SERVICE_ROLE_KEY)
          .update(ip)
          .digest("hex"),
        p_limit: limit,
      });
      if (result === "rate") return fail("rate", 429);
      if (result === "limit") return fail("limit", 409);
      return result === "ok" ? reply({ ok: true }) : fail("unavailable", 503);
    }

    if ((await authenticate(client, auth)) !== settings.DAYFLOW_OWNER_ID)
      return fail("forbidden", 403);
    const input = decision.safeParse(body);
    if (!input.success) return fail("invalid", 400);
    const { id, action } = input.data;
    const review = (p_action) =>
      rpc("df_review_access", { p_id: id, p_action, p_limit: limit });
    const recipient = await review(action);
    if (recipient === "limit" || recipient === "missing")
      return fail(recipient, 409);
    if (action === "reject" && recipient === "ok") return reply({ ok: true });
    if (action !== "approve" || !z.email().safeParse(recipient).success)
      return fail("unavailable", 503);

    // Keep the reservation on ambiguous network/server errors to avoid
    // issuing another invitation against the same slot.
    const { data, error } = await client.auth.admin.generateLink({
      type: "invite",
      email: recipient,
    });
    const hash = data?.properties?.hashed_token;
    if (
      error ||
      data?.user?.email !== recipient ||
      data?.properties?.verification_type !== "invite" ||
      typeof hash !== "string" ||
      !hash.trim()
    ) {
      if (error?.status >= 400 && error.status < 500 && error.status !== 408)
        await review("failed");
      return fail("invite", 502);
    }
    if ((await review("sent")) !== "ok") return fail("unavailable", 503);
    // The owner receives the single-use credential only in this response.
    return reply({ ok: true, token_hash: hash });
  } catch {
    return fail("unavailable", 503);
  }
}

export default { fetch: (request) => handleAccess(request, process.env) };
