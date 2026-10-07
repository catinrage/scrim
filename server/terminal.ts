/**
 * The server's own console, at its terminal (docs/plan M9; server/admin/): every line typed on its standard input is
 * a line of the console, run as its operator's (server/dedicated.ts `run`), its output in the log. Only a server whose
 * input is a terminal of its own reads it (`--console` asks for it anyway: a pipe, a test) — never a hosted child's,
 * whose input is its parent's link (server/parent.ts: it stops when that closes).
 */
import type { ParentInput } from "./parent";

/** The longest line kept (characters): a line of the console is short. */
const LINE_MOST = 4096;

/** Read `input` a line at a time, each handed to `run` (blank ones left out). Returns the way to stop. */
export function watchTerminal(input: ParentInput, run: (line: string) => void): () => void {
  let stopped = false;
  let rest = "";
  const decoder = new TextDecoder();
  input.on("data", (chunk) => {
    if (stopped) return;
    rest += typeof chunk === "string" ? chunk : chunk instanceof Uint8Array ? decoder.decode(chunk, { stream: true }) : "";
    const lines = rest.split(/\r?\n/);
    rest = (lines.pop() ?? "").slice(-LINE_MOST);
    for (const line of lines) {
      const text = line.slice(0, LINE_MOST).trim();
      if (text !== "" && !stopped) run(text);
    }
  });
  // (A terminal that closes ends the reading, not the server: Ctrl-C and SIGHUP do that.)
  const end = (): void => {
    const text = rest.trim();
    rest = "";
    if (text !== "" && !stopped) run(text);
    stopped = true;
  };
  input.on("end", end);
  input.on("close", end);
  input.on("error", () => void (stopped = true));
  input.resume?.();
  return () => void (stopped = true);
}
