/**
 * The console without a page (docs/plan/milestones/shell.md SH.5): its
 * scrollback, its history, and what a line does. A line is echoed, kept, cut
 * into its commands where a `;` outside quotes parts them (split.ts: CS's
 * `say hi; spectate`), each command into words (parse.ts), and its first
 * word says what it is:
 *
 * - a **command** (defs.ts `COMMANDS`): refused where the player may not run
 *   it — an operator's by a guest, a tool in a mode without the sandbox's
 *   tools, one that needs a match on the main menu —; else its arguments are
 *   read by their kinds (args.ts: a word that is none of its kind is said so,
 *   and nothing runs), and its behaviour is handed them;
 * - a **variable** (variables.ts: a setting's id): alone it is printed, with
 *   a value it is set;
 * - neither: said, with the nearest name there is.
 *
 * What a command changes it changes through the env (env.ts): the page's
 * settings, the match by action, the session. A behaviour that throws is an
 * error line, never the page's problem.
 *
 * The page's console (ui/console) is this plus a view and the devices; a
 * test drives it as it is.
 */
import { settingById } from "../config";
import { aliasedSetting } from "../config/defs-rules";
import { commandCandidates, kindOf, variableCandidates, type ArgScope } from "./args";
import { completionsFor, fitting, type Completion } from "./complete";
import { COMMANDS, refusalOf, runOf, usageOf, type ArgValue, type CommandDef, type ConsoleContext } from "./defs";
import { standing, type ConsoleEnv, type Standing } from "./env";
import { ConsoleHistory } from "./history";
import { ConsoleLog } from "./log";
import { parseLine, type Word } from "./parse";
import { splitCommands } from "./split";
import { printVariable, setVariable, variableOffered } from "./variables";
import { goesToServer, noServer } from "./server-lines";
import { runLocalScriptReload } from "./commands/scripts";
import { lookup } from "../../server/admin/defs";

export interface CoreOptions {
  /** Where it writes (default: a log of its own). */
  readonly log?: ConsoleLog;
  /** The lines run before (default: none kept). */
  readonly history?: ConsoleHistory;
  /** A command asked the console to step aside. */
  readonly close?: () => void;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export class ConsoleCore {
  readonly log: ConsoleLog;
  readonly history: ConsoleHistory;
  /**
   * The password `rcon` sends (`rcon_password`), and the server it was given for: kept here while the page is on that
   * server — never stored, never in the history —, forgotten as it leaves it (`rconWord`).
   */
  private rcon: { readonly password: string; readonly server: string; readonly join: number } | null = null;

  constructor(
    readonly env: ConsoleEnv,
    private readonly o: CoreOptions = {},
  ) {
    this.log = o.log ?? new ConsoleLog();
    this.history = o.history ?? new ConsoleHistory();
  }

  /** What the argument kinds and the completion are told: the env, and where the player stands now. */
  scope(): ArgScope {
    return { env: this.env, standing: standing(this.env) };
  }

  /** What the word at the caret could be (complete.ts). */
  complete(line: string, caret: number, all = false): Completion {
    return completionsFor(line, caret, this.scope(), all);
  }

  /** The rcon password, while the page is on the server it was given for (on another, or none: forgotten). */
  private rconWord(): string | null {
    const session = this.env.session;
    if (this.rcon && (this.rcon.server !== (session?.server ?? null) || this.rcon.join !== (session?.joins ?? 0))) this.rcon = null;
    return this.rcon?.password ?? null;
  }

  /**
   * Run a line as it was typed: echoed, kept in the history, carried out (see the header) — each of its commands in
   * turn where `;` parts them (split.ts). `bound`: a key's line (`bind f "say hi"`), run as it was pressed — neither
   * echoed nor kept, but answered here as a typed one is, and refused as a typed one is.
   */
  run(line: string, bound = false): void {
    const text = line.trim();
    if (text === "") return;
    // (A server left: its rcon password with it.)
    this.rconWord();
    const parts = splitCommands(text);
    if (!bound) this.echo(text, parts);
    for (const part of parts.length > 0 ? parts : [text]) this.one(part);
  }

  /** The line as typed, in the scrollback and the history — a secret (rcon_password) echoed as dots, and never kept. */
  private echo(text: string, parts: readonly string[]): void {
    let secret = false;
    const shown = parts.map((part) => {
      const words = parseLine(part).words;
      const first = words[0];
      const def = first && !first.quoted ? COMMANDS.find(first.text.toLowerCase()) : undefined;
      // (A secret from an argument on — connect's admin token — where it is given: what is in front of it shows.)
      const from = def?.secret === true ? 0 : def?.secretFrom;
      if (from === undefined || (from > 0 && words.length <= from + 1)) return part;
      secret = true;
      return `${part.slice(0, words[from]!.end)} ${"•".repeat(8)}`;
    });
    if (secret) return this.log.add("typed", shown.join("; "));
    this.log.add("typed", text);
    this.history.push(text);
  }

  /** One command of a line: carried out (see the header). */
  private one(text: string): void {
    const parsed = parseLine(text);
    const [first, ...rest] = parsed.words;
    const name = (first?.text ?? "").toLowerCase();
    const own = first && !first.quoted ? COMMANDS.find(name) : undefined;
    const scope = this.scope();
    const c = this.context(scope.standing);
    if (parsed.open) return c.fail("A quote is opened and never closed.");
    if (!first) return;
    try {
      // The server's own, on a server: the line goes to it as it was typed (client/console/server-lines.ts).
      if (!first.quoted && goesToServer(name, scope.standing)) return c.server(text);
      const command = own;
      if (command) return this.command(c, scope, command, rest);
      // (A rule answers to CS's own name too: mp_forcecamera is mp.spectate.)
      const variable = first.quoted ? undefined : (settingById(name) ?? aliasedSetting(name));
      if (!variable) {
        const srv = !first.quoted ? lookup(name) : null;
        if (srv?.command?.id === "script.reload") return runLocalScriptReload(c, rest);
        return c.fail(srv ? noServer(name) : this.unknown(first.text, scope));
      }
      if (!variableOffered(variable, scope.standing)) return c.fail(variable.rule !== undefined ? `${variable.id} is not a rule of ${scope.standing.mode}.` : `${variable.id} is not part of ${scope.standing.mode}: it has no sandbox tools.`);
      if (rest.length === 0) printVariable(c, variable);
      else setVariable(c, variable, rest.map((w) => w.text).join(" "));
    } catch (err) {
      c.fail(`${name}: ${messageOf(err)}`);
    }
  }

  /** A command's line: refused where the player may not run it, its arguments read, its behaviour run. */
  private command(c: ConsoleContext, scope: ArgScope, def: CommandDef, words: readonly Word[]): void {
    const refusal = refusalOf(def, scope.standing);
    if (refusal) return c.fail(refusal);
    const run = runOf(def);
    if (!run) return c.fail(`${def.id} does nothing yet: no behaviour is registered for it.`);
    const values: (ArgValue | undefined)[] = [];
    const own: ArgScope = { ...scope, def };
    let w = 0;
    for (const arg of def.args) {
      const text = arg.rest
        ? words
            .slice(w)
            .map((x) => x.text)
            .join(" ")
        : words[w]?.text;
      if (text === undefined || (arg.rest && text === "")) {
        if (!arg.optional) return c.fail(`${def.id} needs ${/^[aeiou]/i.test(arg.name) ? "an" : "a"} ${arg.name}: ${usageOf(def)}`);
        values.push(undefined);
        continue;
      }
      w = arg.rest ? words.length : w + 1;
      const read = kindOf(arg).read(text, own, arg);
      if ("error" in read) return c.fail(read.error);
      values.push(read.value);
    }
    if (w < words.length) return c.fail(`${def.id} takes ${def.args.length === 0 ? "no argument" : `no more than ${def.args.length}`}: ${usageOf(def)}`);
    run(c, values, def);
  }

  /** What to say of a first word that names nothing: the nearest name there is beside it. */
  private unknown(word: string, scope: ArgScope): string {
    const near = fitting([...commandCandidates(scope), ...variableCandidates(scope)], word).candidates[0];
    return `"${word}" is no command and no variable.${near ? ` The nearest is ${near.value}.` : " help lists them."}`;
  }

  /** The console as a behaviour sees it (defs.ts `ConsoleContext`). */
  private context(s: Standing): ConsoleContext {
    const log = this.log;
    const fail = (text: string): void => log.add("error", text);
    return {
      env: this.env,
      standing: s,
      say: (text) => log.add("say", text),
      row: (name, text) => log.add("row", text, name),
      head: (text) => log.add("head", text),
      warn: (text) => log.add("warn", text),
      fail,
      match: () => {
        if (!s.match) fail("No match is being played.");
        return s.match;
      },
      ask: (action, answer) => {
        if (!s.world) return fail("No world runs yet.");
        this.env.request(action, (result, error) => (error === undefined ? answer?.(result) : fail(error)));
      },
      clear: () => log.clear(),
      close: () => this.o.close?.(),
      server: (line, rcon = false) => {
        const admin = s.match?.admin;
        if (!s.match || !s.remote || !admin) return fail(noServer(parseLine(line).words[0]?.text ?? line));
        const word = this.rconWord();
        if (rcon && word === null) return fail("rcon needs the server's password first: rcon_password <password>.");
        admin.run(line, (lines) => {
          for (const l of lines) log.add(l.kind, l.text, l.name ?? "");
        }, rcon ? (word ?? undefined) : undefined);
      },
      setRcon: (password) => {
        const server = this.env.session?.server ?? null;
        if (password !== null && server === null) return false;
        this.rcon = password === null || server === null ? null : { password, server, join: this.env.session?.joins ?? 0 };
        return true;
      },
    };
  }
}
