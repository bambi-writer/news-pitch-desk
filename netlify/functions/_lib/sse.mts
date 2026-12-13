// SSE in both directions (doc 06 §3, knowledge/agent-console-engineer/docs/claude-streaming.md).
// 1. createStreamAccumulator: incremental parser for Claude's streaming Messages API. Network chunks can split
//    events anywhere; we buffer until the blank line. Tool input arrives as input_json_delta string fragments,
//    parsed at content_block_stop. A bad fragment marks an error instead of throwing.
// 2. encodeEvent: our own minimal outbound events to the browser ({type:"text"|"proposal"|"error"|"done"}),
//    never raw Anthropic events, so request ids and internals don't leak.

export type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown; [k: string]: unknown };
export type Usage = { input_tokens: number; output_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number };
export type StreamResult = {
  content: Block[];
  stopReason: string | null;
  usage: Usage;
  error: { type: string; message?: string } | null;
  done: boolean;
};

const MAX_BUFFER = 1_000_000; // a single SSE event larger than 1 MB is not something Claude sends: fail safe

export function createStreamAccumulator({ onText = (_t: string) => {}, onBlockStart = (_b: Block, _i: number) => {} } = {}) {
  let buf = "";
  const blocks: Block[] = [];
  const partialJson: Record<number, string> = {};
  const usage: Usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const state = { stopReason: null as string | null, error: null as StreamResult["error"], done: false };

  function handle(evt: any) {
    switch (evt?.type) {
      case "message_start": {
        const u = evt.message?.usage ?? {};
        for (const k of Object.keys(usage) as (keyof Usage)[]) if (Number.isFinite(u[k])) usage[k] = u[k];
        break;
      }
      case "content_block_start":
        blocks[evt.index] = { ...evt.content_block };
        if (evt.content_block?.type === "tool_use") partialJson[evt.index] = "";
        onBlockStart(blocks[evt.index], evt.index);
        break;
      case "content_block_delta": {
        const b = blocks[evt.index];
        if (!b) break;
        if (evt.delta?.type === "text_delta") { b.text = (b.text ?? "") + evt.delta.text; onText(evt.delta.text); }
        else if (evt.delta?.type === "input_json_delta") partialJson[evt.index] += evt.delta.partial_json ?? "";
        break;
      }
      case "content_block_stop":
        if (evt.index in partialJson) {
          const raw = partialJson[evt.index];
          try { blocks[evt.index].input = raw ? JSON.parse(raw) : {}; }
          catch { blocks[evt.index].input = null; state.error ??= { type: "bad_tool_input" }; }
        }
        break;
      case "message_delta":
        state.stopReason = evt.delta?.stop_reason ?? state.stopReason;
        if (Number.isFinite(evt.usage?.output_tokens)) usage.output_tokens = evt.usage.output_tokens;
        break;
      case "message_stop": state.done = true; break;
      case "error": state.error = { type: String(evt.error?.type ?? "error"), message: evt.error?.message }; break;
      // "ping" and unknown future events need nothing
    }
  }

  function drain() {
    buf = buf.replace(/\r\n/g, "\n");
    let i: number;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
      if (!data) continue;
      let evt: unknown;
      try { evt = JSON.parse(data); } catch { state.error ??= { type: "bad_event" }; continue; }
      handle(evt);
    }
    if (buf.length > MAX_BUFFER) { state.error ??= { type: "event_too_large" }; buf = ""; }
  }

  return {
    push(chunk: string) { buf += chunk; drain(); },
    /** Call at end of stream: a trailing event without the final blank line is still processed. */
    end() { if (buf.trim()) { buf += "\n\n"; drain(); } },
    result: (): StreamResult => ({ content: blocks.filter(Boolean), stopReason: state.stopReason, usage: { ...usage }, error: state.error, done: state.done }),
  };
}

/** Read a fetch Response body (SSE) to the end through the accumulator. */
export async function readClaudeStream(body: ReadableStream<Uint8Array>, acc: ReturnType<typeof createStreamAccumulator>, signal?: AbortSignal) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  try {
    for (;;) {
      if (signal?.aborted) throw new DOMException("aborted", "AbortError");
      const { done, value } = await reader.read();
      if (done) break;
      acc.push(dec.decode(value, { stream: true }));
    }
    acc.push(dec.decode());
    acc.end();
  } finally {
    reader.releaseLock();
  }
  return acc.result();
}

// ---- Outbound (our function -> browser) ----

export type ConsoleEvent =
  | { type: "text"; delta: string }
  | { type: "proposal"; proposal: Record<string, unknown> }
  | { type: "error"; code: string; message: string }
  | { type: "done"; stopReason?: string | null };

const enc = new TextEncoder();

/** One SSE frame. JSON.stringify escapes newlines, so a payload can never break the framing. */
export function encodeEvent(evt: ConsoleEvent): Uint8Array {
  return enc.encode(`data: ${JSON.stringify(evt)}\n\n`);
}

export const SSE_HEADERS: Readonly<Record<string, string>> = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
