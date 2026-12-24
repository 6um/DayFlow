import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";

export function createPluginAuth({ issuer, resource, clientId }, keys) {
  const keySet =
    keys ?? createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json"));
  const scheme = { type: "oauth2", scopes: ["openid", "email"] };
  const metadataUrl = new URL(
    "/.well-known/oauth-protected-resource/mcp",
    resource,
  );
  const metadata = {
    resource,
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: scheme.scopes,
  };
  return {
    scheme,
    metadata,
    challenge: `Bearer resource_metadata="${metadataUrl}", scope="openid email"`,
    async verify(header) {
      const match = /^Bearer ([^\s,]+)$/i.exec(header ?? "");
      if (!match || !clientId) return null;
      try {
        const { payload } = await jwtVerify(match[1], keySet, {
          issuer,
          audience: resource,
          algorithms: ["ES256", "RS256"],
          requiredClaims: ["sub", "exp", "session_id", "client_id", "role"],
        });
        if (
          payload.role !== "authenticated" ||
          payload.client_id !== clientId ||
          payload.is_anonymous === true ||
          !z.uuid().safeParse(payload.sub).success ||
          !z.uuid().safeParse(payload.session_id).success
        )
          return null;
        return {
          sub: payload.sub,
          session_id: payload.session_id,
          aud: resource,
          client_id: clientId,
        };
      } catch {
        return null;
      }
    },
  };
}
