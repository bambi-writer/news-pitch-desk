// Incremental parser for Claude's streaming Messages API (SSE). Chunks may split events anywhere.
export function createStreamAccumulator({ onText = () => {} } = {}) {
  let buf = "";
  const blocks = [];
  const partialJson = {};
  const state = { stopReason: null, outputTokens: 0, error: null, done: false };

  function handle(evt) {
    switch (evt.type) {
      case "content_block_start":
        blocks[evt.index] = { ...evt.content_block };
        if (evt.content_block.type === "tool_use") partialJson[evt.index] = "";
        break;
      case "content_block_delta":
        if (evt.delta.type === "text_delta") { blocks[evt.index].text += evt.delta.text; onText(evt.delta.text); }
        else if (evt.delta.type === "input_json_delta") partialJson[evt.index] += evt.delta.partial_json;
        break;
      case "content_block_stop":
        if (evt.index in partialJson) blocks[evt.index].input = partialJson[evt.index] ? JSON.parse(partialJson[evt.index]) : {};
        break;
      case "message_delta":
        state.stopReason = evt.delta.stop_reason ?? state.stopReason;
        state.outputTokens = evt.usage?.output_tokens ?? state.outputTokens;
        break;
      case "message_stop": state.done = true; break;
      case "error": state.error = evt.error; break;
      // "ping" and "message_start" need nothing
    }
  }

  return {
    push(chunk) {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n\n")) !== -1) {
        const raw = buf.slice(0, i); buf = buf.slice(i + 2);
        const data = raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
        if (data) handle(JSON.parse(data));
      }
    },
    result: () => ({ content: blocks, ...state }),
  };
}
