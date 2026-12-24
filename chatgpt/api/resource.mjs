import { getPluginAuth } from "../runtime-auth.mjs";

export default {
  fetch() {
    const auth = getPluginAuth();
    if (!auth)
      return new Response("DayFlow plugin setup required", { status: 503 });
    return Response.json(auth.metadata, {
      headers: { "Cache-Control": "no-store" },
    });
  },
};
