/**
 * The server's console (docs/plan M9; CS2 the yardstick): a line — read as
 * every console of the game reads one (src/server/admin/words.ts) — run by
 * the registry (src/server/admin/defs.ts). Its first word names a command or
 * a variable (an id, a CS2 spelling); then:
 *
 * - **who may**: a line whoever runs it may not run is refused in words —
 *   "only the server's operator may do that" — and nothing else happens: the
 *   server judges it here, whatever the client's own console thought;
 * - **a command**: its arguments read by their kinds (a number within its
 *   bounds, a map, a mode: one that is none of its kind is said so, and
 *   nothing runs), and its behaviour run (server/admin/runs-*.ts);
 * - **a variable**: alone it is printed, with a value it is set
 *   (server/admin/variables.ts).
 *
 * What it prints goes to whoever ran it (`Printer`): the terminal's log, a
 * client's console. What it changes it changes as the server does
 * everything — the match by actions on the server's sim (tick-stamped,
 * logged: a replay plays them), the server by its host (`AdminHost`) — and
 * says in the server's log, with who did it. A behaviour that throws is an
 * error line, never the server's problem.
 */
import { MAPS } from "../../src/maps";
import { adminUsage, lookup, type AdminArg, type AdminCommandDef } from "../../src/server/admin/defs";
import { numberOf, parseLine, type Word } from "../../src/server/admin/words";
import { modes } from "../../src/sim/teams/modes";
import { line, type AdminHost, type Caller, type Printer } from "./host";
import { nearestName } from "./names";
import { printVariable, setVariable } from "./variables";
import { scriptNamed } from "./runs-scripts";

/** An argument as its kind read it: a number, or a word (an id, a name, text). */
export type AdminValue = number | string;

/** What a behaviour is handed: the server, who runs the line, and the way to answer. */
export interface AdminContext {
  readonly host: AdminHost;
  readonly caller: Caller;
  /** How deep in files of commands the line is (`exec`: 0, the line typed). */
  readonly depth: number;
  /** The lines files of commands may still run for the line typed, all of them together (`exec`: EXEC_LINES_MOST). */
  readonly budget: { lines: number };
  say(text: string): void;
  row(name: string, text: string): void;
  head(text: string): void;
  warn(text: string): void;
  fail(text: string): void;
  /** Something changed: a line of the server's log, with who changed it. */
  changed(text: string): void;
  /** Run another line as the same caller (`exec`), one file deeper. */
  run(text: string): void;
}

/** What a command does, given its arguments in order (one left out: undefined). */
export type AdminRun = (c: AdminContext, args: readonly (AdminValue | undefined)[]) => void;

/** The behaviours, by command id (each file of runs adds its own: server/admin/index.ts). */
export const ADMIN_RUNS: Record<string, AdminRun> = {};

/** How deep files of commands may run one another (`exec` in a file: a loop stops here). */
export const EXEC_DEPTH = 4;
/** The most lines files of commands run for one line typed, all of them together. */
export const EXEC_LINES_MOST = 512;

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** What the guest is told of a line that is the operator's. */
export const OPERATOR_ONLY = "only the server's operator may do that";

/** Read `text` as an argument of kind `arg.type` (a map, a mode: its id; a number within its bounds) — or why it is none. */
function readArg(arg: AdminArg, text: string): { readonly value: AdminValue } | { readonly error: string } {
  switch (arg.type) {
    case "number": {
      const n = numberOf(text);
      if (n === null) return { error: `${arg.name} is a number: "${text}" is none.` };
      if ((arg.min !== undefined && n < arg.min) || (arg.max !== undefined && n > arg.max)) return { error: `${arg.name} is ${arg.min ?? "anything"} to ${arg.max ?? "anything"}: ${text} is out of it.` };
      return { value: n };
    }
    case "map": {
      const t = text.toLowerCase();
      const map = MAPS.find((m) => m.id === t) ?? MAPS.find((m) => m.name.toLowerCase() === t);
      return map ? { value: map.id } : { error: `"${text}" is no map (${MAPS.filter((m) => !m.id.startsWith("test-")).map((m) => m.id).join(", ")}).` };
    }
    case "mode": {
      const t = text.toLowerCase();
      const all = Object.values(modes());
      const mode = all.find((m) => m.id === t) ?? all.find((m) => m.name.toLowerCase() === t);
      return mode ? { value: mode.id } : { error: `"${text}" is no game mode (${all.filter((m) => !m.id.startsWith("test-")).map((m) => m.id).join(", ")}).` };
    }
    default:
      return { value: text };
  }
}

/** The command's arguments from the words after its name, or why they are not (said, and nothing runs). */
function readArgs(def: AdminCommandDef, words: readonly Word[]): { readonly values: (AdminValue | undefined)[] } | { readonly error: string } {
  const values: (AdminValue | undefined)[] = [];
  let w = 0;
  for (const arg of def.args) {
    const text = arg.rest
      ? words
          .slice(w)
          .map((x) => x.text)
          .join(" ")
      : words[w]?.text;
    if (text === undefined || (arg.rest && text === "")) {
      if (!arg.optional) return { error: `${def.id} needs ${/^[aeiou]/i.test(arg.name) ? "an" : "a"} ${arg.name}: ${adminUsage(def)}` };
      values.push(undefined);
      continue;
    }
    w = arg.rest ? words.length : w + 1;
    const read = readArg(arg, text);
    if ("error" in read) return read;
    values.push(read.value);
  }
  if (w < words.length) return { error: `${def.id} takes ${def.args.length === 0 ? "no argument" : `no more than ${def.args.length}`}: ${adminUsage(def)}` };
  return { values };
}

/** The console as a behaviour sees it, for `caller`'s line, printing to `print`. */
function contextOf(host: AdminHost, caller: Caller, print: Printer, depth: number, budget: { lines: number }): AdminContext {
  return {
    host,
    caller,
    depth,
    budget,
    say: (text) => print(line("say", text)),
    row: (name, text) => print(line("row", text, name)),
    head: (text) => print(line("head", text)),
    warn: (text) => print(line("warn", text)),
    fail: (text) => print(line("error", text)),
    changed: (text) => host.log(`${text} (${caller.who})`),
    run: (text) => runLine(host, text, caller, print, depth + 1, budget),
  };
}

/** Run `text` on `host` as `caller`, printing to `print` (see the header). */
export function runLine(host: AdminHost, text: string, caller: Caller, print: Printer, depth = 0, budget = { lines: EXEC_LINES_MOST }): void {
  const c = contextOf(host, caller, print, depth, budget);
  const parsed = parseLine(text.trim());
  if (parsed.open) return c.fail("A quote is opened and never closed.");
  const [first, ...rest] = parsed.words;
  if (!first) return;
  const named = first.quoted ? null : lookup(first.text);
  // (A script's own command or rule, where nothing built in has the name: server/admin/runs-scripts.ts.)
  if (!named && !first.quoted && scriptNamed(c, host.scripts, first.text, rest)) return;
  if (!named) {
    const near = nearestName(first.text, caller.operator);
    return c.fail(`"${first.text}" is no command and no variable of the server.${near ? ` The nearest is ${near}.` : " help lists them."}`);
  }
  try {
    if (named.command) {
      const def = named.command;
      if (def.may === "operator" && !caller.operator) return c.fail(`${def.id}: ${OPERATOR_ONLY}.`);
      const run = ADMIN_RUNS[def.id];
      if (!run) return c.fail(`${def.id} does nothing yet: no behaviour is registered for it.`);
      const read = readArgs(def, rest);
      if ("error" in read) return c.fail(read.error);
      return run(c, read.values);
    }
    const v = named.variable;
    if (!caller.operator) return c.fail(`${v.id}: ${OPERATOR_ONLY}.`);
    if (rest.length === 0) printVariable(c, v, named.alias);
    else setVariable(c, v, rest.map((w) => w.text).join(" "), named.alias);
  } catch (err) {
    c.fail(`${first.text}: ${messageOf(err)}`);
  }
}

/** `text` as the log may hold it: the value given to a variable whose value is a secret (a password) left out. */
export function loggable(text: string): string {
  const first = parseLine(text.trim()).words[0];
  const named = first && !first.quoted ? lookup(first.text) : null;
  return named?.variable?.secret === true ? `${first!.text} …` : text.trim();
}
