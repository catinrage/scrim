/**
 * The console's commands (docs/plan/milestones/shell.md SH.5): every command
 * is a definition here — its name, its arguments and what each is (an item,
 * a map, a number …: client/console/args.ts), one line of help, who may run
 * it, and what it does. Nothing is a command outside this registry: `help`
 * lists it, the completion reads it, and a line is run by it.
 *
 * A definition is plain data (sim/registry.ts `Registry`: frozen, no
 * functions), as the settings' are (client/config/registry.ts) — so what a
 * command does is a behaviour the code looks up by name (`COMMAND_RUNS`):
 * its own (`give`, `map`), or one several share (`set`: "time", "moonlight"
 * and "slowmo" each set a setting; `switch`: a debug view on and off).
 *
 * **To add a command:** one `define({ id, group, may, args, help }, run)` in
 * the file of its group (client/console/commands/), which client/console/index.ts
 * registers in one fixed order. `run(c, args)` gets the console's context
 * (`ConsoleContext`: the env, the way to say, warn and fail, the way to ask
 * the match for an action) and its arguments, already parsed by their types.
 * A test adds its own through tests/test-defs.ts.
 *
 * The console's **variables** are not here: they are the registry of
 * settings, each by its id (client/console/variables.ts).
 */
import { DEMO } from "../../core/demo-gate";
import type { ActionResult, SimAction } from "../../sim/actions";
import { Registry } from "../../sim/registry";
import type { ConsoleEnv, ConsoleWorld, Standing } from "./env";

/**
 * Where `help` lists a command, and what it is to the match: `sandbox` and `debug` are the sandbox's tools — the
 * operator's, and absent where the match's mode has none (docs/plan D22).
 */
export type CommandGroup = "console" | "controls" | "session" | "sandbox" | "debug" | "net";

/** The groups in the order `help` lists them, each with its heading. */
export const COMMAND_GROUPS: readonly { readonly id: CommandGroup; readonly title: string }[] = [
  { id: "console", title: "Console" },
  { id: "controls", title: "Controls" },
  { id: "session", title: "Match" },
  { id: "sandbox", title: "Sandbox" },
  { id: "debug", title: "Debug views" },
  { id: "net", title: "Network" },
];

/** Who may run a command: anyone at the keyboard, or only who runs the match (its server takes an operator's actions alone). */
export type MayRun = "anyone" | "operator";

export interface ArgDef {
  /** What `help` calls it: "item", "hour". */
  readonly name: string;
  /** What it is: an ARG_KINDS id ("item", "map", "number", "word" …). */
  readonly type: string;
  /** It may be left out (so may every argument after it). */
  readonly optional?: boolean;
  /** It takes every word that is left (a binding's keys, an address with spaces): the last argument only. */
  readonly rest?: boolean;
  /** `word`: what it may be. */
  readonly choices?: readonly string[];
  /** `number`: its bounds. */
  readonly min?: number;
  readonly max?: number;
}

export interface CommandDef {
  /** Its name, as it is typed: lower case, one word. */
  readonly id: string;
  readonly group: CommandGroup;
  readonly may: MayRun;
  readonly args: readonly ArgDef[];
  /** One line: what it does. */
  readonly help: string;
  /** What it does: a behaviour's name (`COMMAND_RUNS`); absent: its own, under its id. */
  readonly does?: string;
  /** `set`, `switch`: the setting it sets (a SETTINGS id). */
  readonly setting?: string;
  /** It needs a match that is played: on the main menu there is nothing for it to act on. */
  readonly match?: boolean;
  /** It puts another match in the place of the one that runs: a match on a server elsewhere is that server's to change. */
  readonly local?: boolean;
  // appended (M9: the server's console)
  /** What follows its name is a secret (a password): echoed as dots, and never kept in the history. */
  readonly secret?: boolean;
  // appended (connect's admin token)
  /** The arguments from this one on (0: the first) are a secret where they are given: echoed as dots, and the line never kept in the history. */
  readonly secretFrom?: number;
  // appended (the itch.io demo: core/demo-gate.ts)
  /** It reaches what the demo leaves out (other modes and maps, servers, replays): the demo build has no such command. */
  readonly full?: boolean;
}

export const COMMANDS = new Registry<CommandDef>("command");

/** An argument as its type read it: a number, a switch's on or off, or a word (an id, a name, text). */
export type ArgValue = number | boolean | string;

/** What a behaviour is handed besides its arguments: the console as a command sees it. */
export interface ConsoleContext {
  readonly env: ConsoleEnv;
  /** Where the player stands with the match, as the line began. */
  readonly standing: Standing;
  /** An answer. */
  say(text: string): void;
  /** An answer in two columns: a name, and what is said of it. */
  row(name: string, text: string): void;
  /** A heading over what follows. */
  head(text: string): void;
  /** Done, but not as asked — or something the player should know. */
  warn(text: string): void;
  /** Refused, or failed. */
  fail(text: string): void;
  /** The match that is played; none: null, and the line is refused saying so. */
  match(): ConsoleWorld | null;
  /**
   * Ask the match for an action (sim/actions.ts), and hear what it did when that is known: at once from a server in
   * the page, with its word from one elsewhere (`undefined`: none to give — the action waits for its tick). An action
   * that could not be taken at all is said as an error, and `answer` is not called.
   */
  ask<A extends SimAction>(action: A, answer?: (result: ActionResult<A> | undefined) => void): void;
  /** Empty the scrollback. */
  clear(): void;
  /** The console steps aside (the line changes what is on screen: another match, the menu). */
  close(): void;
  // appended (M9: the server's console — client/console/server-lines.ts)
  /**
   * Run `line` on the match's server (a server elsewhere), and print what it printed when it comes back — `rcon`: with
   * the password `rcon_password` gave (as whoever knows the server's admin token). Refused, saying why, where there is
   * no server to ask, or no password yet.
   */
  server(line: string, rcon?: boolean): void;
  /** The password rcon sends from now on, to the server the page is on (null: none). False: the page is on no server. */
  setRcon(password: string | null): boolean;
}

/** What a command does, given its arguments in order (one left out: undefined). */
export type CommandRun = (c: ConsoleContext, args: readonly (ArgValue | undefined)[], def: CommandDef) => void;

/** The behaviours, by name (see the header). */
export const COMMAND_RUNS: Record<string, CommandRun> = {};

/** A command as its file writes it: the definition, and its own behaviour when it has one. */
export interface DefinedCommand {
  readonly def: CommandDef;
  readonly run?: CommandRun;
}

/** One command (see the header). `run`: its behaviour; without one it names a shared behaviour (`does`). */
export function define(def: CommandDef, run?: CommandRun): DefinedCommand {
  return run ? { def, run } : { def };
}

/** Register `list` in order: each definition, and its behaviour under its name. */
/** The commands of `list` this build has: all of them; the demo's, none marked `full`. */
export const inBuild = (list: readonly DefinedCommand[], demo = DEMO): readonly DefinedCommand[] => (demo ? list.filter((c) => c.def.full !== true) : list);

export function registerCommands(list: readonly DefinedCommand[]): void {
  for (const { def, run } of list) if (run) COMMAND_RUNS[def.does ?? def.id] = run;
  COMMANDS.add(...list.map((c) => c.def));
}

/** The behaviour of `def`, or undefined: none is registered under its name. */
export const runOf = (def: CommandDef): CommandRun | undefined => COMMAND_RUNS[def.does ?? def.id];

/** Is `def` one of the sandbox's tools (see `CommandGroup`)? */
export const isTool = (def: Pick<CommandDef, "group">): boolean => def.group === "sandbox" || def.group === "debug";

/**
 * Why `def` cannot be run where the player stands, in a sentence — or null: it can. A tool is not part of a mode
 * without the sandbox's tools; an operator's command is the operator's; a command that acts on a match needs one.
 */
export function refusalOf(def: CommandDef, s: Standing): string | null {
  if (isTool(def) && !s.tools) return `${def.id} is not part of ${s.mode}: it has no sandbox tools.`;
  if (def.match === true && !s.match) return `${def.id} needs a match: none is being played.`;
  // (A server whose cheats are on lets everyone use the tools: it judges each one asked — server/acting.ts.)
  if (def.may === "operator" && !s.operator && !(isTool(def) && s.cheats)) return `${def.id} is for whoever runs the match: you are a guest in it.`;
  if (def.local === true && s.remote) return `${def.id} is the match's server's to do: this match is not the page's own.`;
  if (isTool(def) && s.replaying) return `${def.id} changes the match: a replay only plays what was recorded.`;
  return null;
}

/** Is `def` there at all where the player stands (`help` lists it, the completion offers it)? Not a tool where the mode has none. */
export const offered = (def: CommandDef, s: Standing): boolean => !(isTool(def) && !s.tools);

/** How a command is used, as `help` prints it: "give <item>", "weather <kind> [amount]". */
export function usageOf(def: CommandDef): string {
  const args = def.args.map((a) => {
    const name = a.rest ? `${a.name}…` : a.name;
    return a.optional ? `[${name}]` : `<${name}>`;
  });
  return [def.id, ...args].join(" ");
}
