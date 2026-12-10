// Build and send one digest email to the owner via Resend. Never sends to anyone else.
export function buildDigestRequest({ slot, date, html, text, from, to, apiKey }) {
  if (!to || Array.isArray(to)) throw new Error("digest goes to exactly one owner address");
  return {
    url: "https://api.resend.com/emails",
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `digest:${slot}:${date}`, // a retried background run can't double-send
      },
      body: JSON.stringify({
        from, to: [to],
        subject: slot === "sunday-wrapup" ? `Sunday Wrap-up: push-aheads for the week (${date})` : `News Pitch Desk: ${slot} digest (${date})`,
        html, text,
        tags: [{ name: "slot", value: slot.replace(/[^a-zA-Z0-9_-]/g, "_") }],
      }),
    },
  };
}

export async function sendDigest(opts, fetchImpl = fetch) {
  const { url, init } = buildDigestRequest(opts);
  const res = await fetchImpl(url, init);
  if (!res.ok) throw new Error(`Resend ${res.status}`);
  return (await res.json()).id;
}
