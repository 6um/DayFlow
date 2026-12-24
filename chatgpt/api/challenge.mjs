export default {
  fetch() {
    const challenge = process.env.DAYFLOW_OPENAI_DOMAIN_CHALLENGE;
    return challenge
      ? new Response(challenge, { headers: { "Content-Type": "text/plain" } })
      : new Response(null, { status: 404 });
  },
};
