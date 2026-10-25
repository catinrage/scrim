/**
 * The console's completion (docs/plan/milestones/shell.md SH.5): for the word
 * the caret is in, what could stand there — a command or a variable for the
 * first word; for a word after it, what that argument may be (its kind's own
 * list: client/console/args.ts) or what the variable may be set to. Pure: a
 * line and a caret in, the candidates out; the console's own model walks them
 * with Tab (ui/console/model.ts).
 *
 * The candidates that begin with what is typed come first, in their
 * registry's order — the first is the ghost, and what they all share is what
 * a first Tab writes —; then those with a part of their name that begins with
 * it (`master` finds `audio.master`), then those that only hold it, in their
 * name or beside it (`ak-47` finds `ak47` by its name).
 */
import { settingById } from "../config";
import { aliasedSetting } from "../config/defs-rules";
import { kindOf, commandCandidates, valueCandidates, variableCandidates, type ArgScope, type Candidate } from "./args";
import { COMMANDS, offered, usageOf } from "./defs";
import { quoteWord, wordAtCaret } from "./parse";
import { variableOffered } from "./variables";
import { goesToServer, serverNamed, serverUsage } from "./server-lines";
import { isRcon, rconWords, serverArgOffer } from "./server-complete";

export interface Completion {
  /** The part of the line a candidate takes the place of: [start, end). */
  readonly start: number;
  readonly end: number;
  /** The word's place in the line: 0 the name, 1 its first argument … */
  readonly index: number;
  /** What is typed of that word so far. */
  readonly typed: string;
  /** What fits, the best first. */
  readonly candidates: readonly Candidate[];
  /** How many of them begin with what is typed (they stand first). */
  readonly leading: number;
  /** What the line is about, once its first word says: a command's usage or a variable's id, and its help. "": not known yet. */
  readonly usage: string;
  readonly help: string;
}

const NONE: readonly Candidate[] = [];

/** Letters typed before a part of a name is looked at, and before a name is searched through: one letter finds only what begins with it. */
const PART_FROM = 2;
const HOLDS_FROM = 3;

/** How well `c` fits `typed` (lower case): 0 it begins with it, 1 a part of its name does, 2 it holds it, 3 not at all. */
function rank(c: Candidate, typed: string): number {
  const value = c.value.toLowerCase();
  if (value.startsWith(typed)) return 0;
  if (typed.length >= PART_FROM && value.split(/[._\-+ ]/).some((part) => part.startsWith(typed))) return 1;
  return typed.length >= HOLDS_FROM && (value.includes(typed) || c.hint.toLowerCase().includes(typed)) ? 2 : 3;
}

/** Of `all`, those that fit `typed`, the best first (each rank in the order given), and how many begin with it. */
export function fitting(all: readonly Candidate[], typed: string): { readonly candidates: Candidate[]; readonly leading: number } {
  const t = typed.toLowerCase();
  if (t === "") return { candidates: [...all], leading: all.length };
  const by: Candidate[][] = [[], [], []];
  for (const c of all) {
    const r = rank(c, t);
    if (r < 3) by[r]!.push(c);
  }
  return { candidates: by.flat(), leading: by[0]!.length };
}

/** What the caret's word could be (see the header). `all`: the names too while nothing of the first word is typed (Tab on an empty line). */
export function completionsFor(line: string, caret: number, scope: ArgScope, all = false): Completion {
  const at = wordAtCaret(line, caret);
  const name = (at.before[0]?.text ?? "").toLowerCase();
  if (at.index > 0 && isRcon(name, scope.standing)) return rconCompletion(line, caret, at.before[1]?.start ?? at.start, scope);
  const command = at.index > 0 ? COMMANDS.find(name) : undefined;
  const variable = at.index > 0 && !command ? (settingById(name) ?? aliasedSetting(name)) : undefined;
  let pool: readonly Candidate[] = NONE;
  let usage = "";
  let help = "";
  const server = at.index > 0 && goesToServer(name, scope.standing) ? serverUsage(name, scope.standing) : null;
  if (at.index === 0) {
    if (at.typed !== "" || all) pool = [...commandCandidates(scope), ...variableCandidates(scope)];
  } else if (server) {
    // (The server's own: what it is, from its registry — its arguments are the server's to read.)
    usage = server.usage;
    help = server.help;
    const named = serverNamed(name, scope.standing);
    if (named) pool = serverArgOffer(named, at.index, scope);
  } else if (command && offered(command, scope.standing)) {
    usage = usageOf(command);
    help = command.help;
    // The argument the word is: the last one takes every word past it when it says so.
    const arg = command.args[at.index - 1] ?? (command.args.at(-1)?.rest ? command.args.at(-1) : undefined);
    if (arg) pool = kindOf(arg).offer?.({ ...scope, def: command }, arg) ?? NONE;
  } else if (variable && variableOffered(variable, scope.standing)) {
    usage = variable.id;
    help = variable.help;
    // One value — but a binding's keys, a word each.
    if (at.index === 1 || variable.type === "key") pool = valueCandidates(variable);
  }
  const fit = fitting(pool, at.typed);
  // The first word, once it names something by itself: what it is, for the line under the input.
  if (at.index === 0 && fit.leading > 0 && at.typed !== "") {
    const exact = fit.candidates.find((c) => c.value === at.typed.toLowerCase()) ?? (fit.candidates.length === 1 ? fit.candidates[0] : undefined);
    if (exact) {
      const def = COMMANDS.find(exact.value);
      usage = def && !goesToServer(exact.value, scope.standing) ? usageOf(def) : (serverUsage(exact.value, scope.standing)?.usage ?? exact.value);
      help = exact.help;
    }
  }
  return { start: at.start, end: at.end, index: at.index, typed: at.typed, candidates: fit.candidates, leading: fit.leading, usage, help };
}

/** What the caret's word is after `rcon` (the server's line begins at `head`): the server's as its operator types it, every place in it the line's own. */
function rconCompletion(line: string, caret: number, head: number, scope: ArgScope): Completion {
  const { at, pool, usage, help } = rconWords(line.slice(head), caret - head, scope);
  const fit = fitting(pool, at.typed);
  const rcon = COMMANDS.find("rcon");
  return { start: head + at.start, end: head + at.end, index: at.index + 1, typed: at.typed, candidates: fit.candidates, leading: fit.leading, usage: usage || (rcon ? usageOf(rcon) : ""), help: help || (rcon?.help ?? "") };
}

/** What the caret's word would be completed to: the rest of the best candidate, when it begins with what is typed. "": nothing. */
export function ghostOf(c: Completion): string {
  const best = c.leading > 0 ? c.candidates[0] : undefined;
  if (!best || c.typed === "" || best.value.length <= c.typed.length) return "";
  return best.value.slice(c.typed.length);
}

/** What the candidates that begin with what is typed all share, from their first letter on (as the first of them writes it). */
export function sharedStart(c: Completion): string {
  const lead = c.candidates.slice(0, c.leading);
  if (lead.length === 0) return "";
  let shared = lead[0]!.value;
  for (const one of lead) {
    let n = 0;
    while (n < shared.length && n < one.value.length && shared[n]!.toLowerCase() === one.value[n]!.toLowerCase()) n++;
    shared = shared.slice(0, n);
  }
  return shared;
}

/** A line with a word put in the place the completion names, and where the caret stands after it. */
export interface Edited {
  readonly line: string;
  readonly caret: number;
}

/**
 * `line` with `value` in the place of the completion's word (in quotes where it needs them); `done`: the word is
 * whole, so a space follows it (unless one is there already). `part`: it is only the start of a word (what several
 * candidates share) — the caret stays where the word goes on: inside its quotes, when it has them.
 */
export function putWord(line: string, c: Pick<Completion, "start" | "end">, value: string, done: boolean, part = false): Edited {
  const word = quoteWord(value);
  const rest = line.slice(c.end);
  const gap = done && !/^\s/.test(rest) ? " " : "";
  const head = line.slice(0, c.start) + word + gap;
  if (part && !done && word !== value) return { line: head + rest, caret: head.length - 1 };
  return { line: head + rest, caret: head.length + (done && gap === "" && rest !== "" ? 1 : 0) };
}
