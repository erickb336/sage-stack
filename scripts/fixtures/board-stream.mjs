import { applyDelta } from "../../packages/sage-core/board-page.mjs";

export function pageStream() {
  let buffer = "", held = null, id = null;
  const frameOf = text => {
    const lines = text.split("\n"), field = name => lines.find(line => line.startsWith(`${name}: `))?.slice(name.length + 2);
    const frame = { event: field("event") ?? "message", id: field("id") ?? null, data: JSON.parse(field("data") ?? "null"), bytes: Buffer.byteLength(text) + 2, text };
    if (frame.event === "model") { held = frame.data; id = frame.id; }
    else if (frame.event === "delta") {
      const [epoch] = frame.id.split(".");
      if (!held || id !== `${epoch}.${frame.data.from}`) throw new Error(`the board sent a delta from ${frame.data.from} to a page that holds ${id}`);
      held = applyDelta(held, frame.data);
      if (!held) throw new Error(`the board sent a delta whose counts do not fit: ${text.slice(0, 200)}`);
      id = frame.id;
    } else if (frame.event === "read" && held) held = { ...held, at: frame.data.at };
    return { ...frame, model: ["model", "delta"].includes(frame.event) ? held : null };
  };
  return {
    push(chunk) {
      buffer += chunk;
      const frames = [];
      for (let end; (end = buffer.indexOf("\n\n")) !== -1;) { frames.push(frameOf(buffer.slice(0, end))); buffer = buffer.slice(end + 2); }
      return frames;
    },
    get model() { return held; },
    get id() { return id; },
  };
}
