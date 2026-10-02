/**
 * A server that ends with whoever started it (`--stop-with-parent`; the
 * desktop app's hosted game always: server/config.ts `hosted`). There is no
 * signal a child can count on for that — Windows has none to send, and a
 * parent that crashed sends nothing — so the server watches its standard
 * input, which its parent holds open for as long as it lives:
 *
 * - a line saying `stop` is the parent asking it to end (a clean stop: every
 *   client is told why before the process goes);
 * - the input closing is the parent gone, however it went — quit, crashed or
 *   killed: the system closes the pipe, and the server ends as it would have
 *   been asked to.
 *
 * Either is heard once. A server started by hand without the option never
 * reads its input at all: one whose input is nothing (a service's) would
 * otherwise stop as it starts.
 */

/** A standard input, as far as this reads it (node:process `stdin` is one; a test brings its own). */
export interface ParentInput {
  on(event: "data", listener: (chunk: unknown) => void): unknown;
  on(event: "end" | "close", listener: () => void): unknown;
  on(event: "error", listener: (err: unknown) => void): unknown;
  /** Start reading (a stream that waits to be asked). */
  resume?(): unknown;
}

/** Why the server is to stop: it was asked to, or whoever started it is gone. */
export type ParentWord = "asked" | "gone";

/** The most of a line kept while its end is waited for: what a parent says is one short word. */
const LINE_MAX = 256;

/** Watch `input` (see the header): `stop` is called once, with why. Returns the way to stop watching. */
export function watchParent(input: ParentInput, stop: (why: ParentWord) => void): () => void {
  let heard = false;
  let rest = "";
  const decoder = new TextDecoder();
  const say = (why: ParentWord): void => {
    if (heard) return;
    heard = true;
    stop(why);
  };
  input.on("data", (chunk) => {
    if (heard) return;
    rest += typeof chunk === "string" ? chunk : chunk instanceof Uint8Array ? decoder.decode(chunk, { stream: true }) : "";
    const lines = rest.split("\n");
    rest = (lines.pop() ?? "").slice(-LINE_MAX);
    if (lines.some((line) => line.trim().toLowerCase() === "stop")) say("asked");
  });
  input.on("end", () => say("gone"));
  input.on("close", () => say("gone"));
  // (An input that cannot be read is one nobody holds: the same as gone.)
  input.on("error", () => say("gone"));
  input.resume?.();
  return () => void (heard = true);
}
