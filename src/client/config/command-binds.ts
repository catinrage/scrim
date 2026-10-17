/**
 * Keys that run a console line (CS's `bind f "say hi; spectate"`): what the
 * player's profile keeps of them, as one setting's value (`BINDS_ID`, type
 * `binds`: client/config/registry.ts) — so the store keeps it as it keeps
 * every other, the console prints and sets it, and the Controls tab lists it.
 *
 * The value is plain text: a JSON list of `[token, line]` pairs, in the order
 * they were bound (a key bound again keeps its place). A key is a token of
 * core/bindings.ts — the keyboard's, the mouse's or the wheel's (a gamepad's
 * button runs no line) —, never a reserved one; a line is what is typed in
 * the console, without what no line holds. What storage hands back is never
 * trusted: `cleanBinds` keeps of it only what this allows, or nothing.
 *
 * Pure.
 */
import { RESERVED, tokenKind } from "../../core/bindings";

/** The setting that holds them. */
export const BINDS_ID = "controls.binds";
/** The most characters a bound line holds. */
export const BIND_LINE_MAX = 240;
/** The most keys bound to lines. */
export const BINDS_MOST = 64;

/** A key and the console line it runs. */
export interface CommandBind {
  readonly token: string;
  readonly line: string;
}

/** May `token` run a console line? A key, a mouse button or a notch of the wheel a player may bind: not a gamepad's button. */
export const bindsLine = (token: string): boolean => {
  const kind = tokenKind(token);
  return kind !== null && kind !== "pad" && !RESERVED.has(token);
};

/** A line as it is kept: one line, without control characters, trimmed, no longer than it may be. */
export const cleanLine = (line: string): string =>
  line
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, BIND_LINE_MAX)
    .trim();

/** The binds `text` holds (what is no bind left out); [] for "" or what is not one. */
export function readBinds(text: string): CommandBind[] {
  if (text.trim() === "") return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: CommandBind[] = [];
  for (const pair of raw) {
    if (!Array.isArray(pair) || typeof pair[0] !== "string" || typeof pair[1] !== "string") continue;
    const token = pair[0];
    const line = cleanLine(pair[1]);
    if (!bindsLine(token) || line === "" || out.some((b) => b.token === token)) continue;
    if (out.length >= BINDS_MOST) break;
    out.push({ token, line });
  }
  return out;
}

/** `binds` as they are kept ("" for none). */
export const writeBinds = (binds: readonly CommandBind[]): string => (binds.length === 0 ? "" : JSON.stringify(binds.map((b) => [b.token, b.line])));

/** `raw` as the setting may hold it: its binds, cleaned — or undefined when it is not text, or text that is no list of binds. */
export function cleanBinds(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  if (raw.trim() === "") return "";
  try {
    if (!Array.isArray(JSON.parse(raw))) return undefined;
  } catch {
    return undefined;
  }
  return writeBinds(readBinds(raw));
}

/** The line `token` runs in `text`, or undefined. */
export const lineOf = (text: string, token: string): string | undefined => readBinds(text).find((b) => b.token === token)?.line;

/** `text` with `token` running `line` (in its place when it ran one already; at the end else). Unchanged when either may not be. */
export function withBind(text: string, token: string, line: string): string {
  const binds = readBinds(text);
  const clean = cleanLine(line);
  if (!bindsLine(token) || clean === "") return writeBinds(binds);
  const at = binds.findIndex((b) => b.token === token);
  if (at >= 0) return writeBinds(binds.map((b, i) => (i === at ? { token, line: clean } : b)));
  return binds.length >= BINDS_MOST ? writeBinds(binds) : writeBinds([...binds, { token, line: clean }]);
}

/** `text` without `token`'s line. */
export const withoutBind = (text: string, token: string): string => writeBinds(readBinds(text).filter((b) => b.token !== token));
