import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createPluginTools } from "./chatgpt-tools.mjs";

export function createPluginHttp({ auth, store }) {
  return async (request) => {
    const origin = request.headers.get("origin");
    if (
      origin &&
      origin !== "https://chatgpt.com" &&
      origin !== new URL(auth.metadata.resource).origin
    ) {
      return new Response(null, { status: 403 });
    }
    const identity = await auth.verify(request.headers.get("authorization"));
    if (!identity) {
      return new Response(null, {
        status: 401,
        headers: {
          "WWW-Authenticate": auth.challenge,
          "Cache-Control": "no-store",
        },
      });
    }
    if (!store)
      return new Response("DayFlow plugin setup required", { status: 503 });
    const server = createPluginTools({
      auth,
      run: (work) => store(identity, work),
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      // A server and an authenticated context belong to one HTTP request.
      enableJsonResponse: true,
      maxRequestBodySize: 64 * 1024,
    });
    try {
      await server.connect(transport);
      const response = await transport.handleRequest(request);
      response.headers.set("Cache-Control", "no-store");
      return response;
    } finally {
      await server.close();
    }
  };
}
