import { control } from "../../sim/hooks/control";
/**
 * The commands and rules scripts define (M10 SC3), as the server's console and its chat know them:
 *
 * - **commands** — "!word" / "/word": a chat command (a player's line that begins so is the script's, not chat);
 *   "word": a command of the server's console (its operator's, rcon's, server.cfg's). Either runs as a `script`
 *   action's call (`cmd:<word>`), inside the match — so what it does is replayed;
 * - **rules** — a variable of the console and of server.cfg (`gg.levels 20`): its value kept in the match (the script's
 *   host part), set by a `script` action's call (`rule:<name>`); the host remembers what the server set, and hands it
 *   to the script as it is attached to the next match (its input).
 *
 * A name a built-in command or variable has is refused (`taken`). Defined by the scripts of the match that runs: a new
 * match defines them again as its scripts load.
 */
import type { Json } from "../../sim/scripts/types";
import type { Registrar, RuleSpecOf } from "./natives/own";
import type { HostedScript } from "./script";

/** A command's word: what follows its mark in chat, or its whole name in the console. */
const CHAT_WORD = /^[a-z0-9_]{1,32}$/;
const CONSOLE_NAME = /^[a-z][a-z0-9_.]{1,47}$/;

export interface ScriptCommand {
  readonly script: HostedScript;
  /** Its word ("gg"), and whether it is said in chat (else typed in the console). */
  readonly word: string;
  readonly chat: boolean;
  readonly help: string;
}

export interface ScriptRuleDef {
  readonly script: HostedScript;
  readonly name: string;
  readonly spec: RuleSpecOf;
}

/** `v` as a value of `spec`'s kind and range (a word of the console's: "on", "1", "0.5" …), or undefined: not one. */
export function ruleValue(spec: RuleSpecOf, v: unknown): Json | undefined {
  const kind = typeof spec.value;
  if (kind === "boolean") {
    if (typeof v === "boolean") return v;
    if (v === 1 || v === "1" || v === "on" || v === "true") return true;
    if (v === 0 || v === "0" || v === "off" || v === "false") return false;
    return undefined;
  }
  if (kind === "number") {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
    if (!Number.isFinite(n)) return undefined;
    return Math.min(spec.max ?? Number.POSITIVE_INFINITY, Math.max(spec.min ?? Number.NEGATIVE_INFINITY, n));
  }
  return typeof v === "string" || typeof v === "number" ? String(v).slice(0, 200) : undefined;
}

export class ScriptBook implements Registrar {
  readonly commands = new Map<string, ScriptCommand>();
  readonly rules = new Map<string, ScriptRuleDef>();
  readonly uiEvents = new Map<string, Set<HostedScript>>();
  /** The rules' values as the server set them, by name: what a script is handed at its next attach. */
  readonly values = new Map<string, Json>();

  /** `name` is a built-in's (a command or a variable of the console's own): a script may not take it. */
  constructor(private readonly taken: (name: string) => boolean = () => false) {}

  command(hs: HostedScript, name: string, help: string): void {
    const chat = name.startsWith("!") || name.startsWith("/");
    const word = chat ? name.slice(1) : name;
    if (!(chat ? CHAT_WORD : CONSOLE_NAME).test(word)) throw new Error(`"${name}" is no command's name (!word in chat, word in the console)`);
    if (!chat && this.taken(word)) throw new Error(`the console has a "${word}" of its own`);
    const key = `${chat ? "!" : ""}${word}`;
    const had = this.commands.get(key);
    if (had && had.script !== hs) throw new Error(`script "${had.script.id}" has the command "${name}" already`);
    this.commands.set(key, { script: hs, word, chat, help });
    hs.api.handle(`cmd:${word}`, (args) => {
      const ctx = hs.api.sim;
      if (ctx.hooks.playerAction.size && !control(ctx, "playerAction", { soldierId: typeof args[0] === "number" ? args[0] : -1, action: word })) return false;
      hs.failures(hs.call("call", [`cmd:${word}`, JSON.stringify(args)]));
    });
    hs.api.onDetach(() => {
      if (this.commands.get(key)?.script === hs) this.commands.delete(key);
    });
  }

  uiEvent(hs: HostedScript, event: string): void {
    let set = this.uiEvents.get(event);
    if (!set) {
      set = new Set();
      this.uiEvents.set(event, set);
    }
    if (set.has(hs)) return;
    set.add(hs);
    const handlerName = `ui:${event}`;
    hs.api.handle(handlerName, (args) => {
      hs.failures(hs.call("call", [handlerName, JSON.stringify(args)]));
    });
    hs.api.onDetach(() => {
      const cur = this.uiEvents.get(event);
      if (!cur) return;
      cur.delete(hs);
      if (cur.size === 0) this.uiEvents.delete(event);
    });
  }

  rule(hs: HostedScript, name: string, spec: RuleSpecOf): Json {
    if (!CONSOLE_NAME.test(name)) throw new Error(`"${name}" is no rule's name (lower case letters, digits, _ and .)`);
    if (!["number", "boolean", "string"].includes(typeof spec.value)) throw new Error(`rule "${name}" has no value (a number, a switch or a word)`);
    if (this.taken(name)) throw new Error(`the console has a "${name}" of its own`);
    const had = this.rules.get(name);
    if (had && had.script !== hs) throw new Error(`script "${had.script.id}" has the rule "${name}" already`);
    this.rules.set(name, { script: hs, name, spec });
    hs.api.onDetach(() => {
      if (this.rules.get(name)?.script === hs) this.rules.delete(name);
    });
    const part = hs.part();
    if (!Object.hasOwn(part.rules, name)) {
      hs.must("Defining a rule");
      const given = hs.input.rules?.[name];
      part.rules[name] = (given !== undefined ? ruleValue(spec, given) : undefined) ?? (ruleValue(spec, spec.value) as Json);
    }
    hs.api.handle(`rule:${name}`, (args) => {
      const kept = this.setRule(hs, name, args[0]);
      if (kept === undefined) return false;
      hs.failures(hs.call("call", [`rule:${name}`, JSON.stringify(kept)]));
      return true;
    });
    return part.rules[name]!;
  }

  setRule(hs: HostedScript, name: string, value: unknown): Json | undefined {
    const def = this.rules.get(name);
    if (!def || def.script !== hs) return undefined;
    const ctx = hs.api.sim;
    if (ctx.hooks.ruleChange.size) {
      const p = control(ctx, "ruleChange", { name, value: JSON.stringify(value) ?? "null" });
      if (!p) return undefined;
      try { value = JSON.parse(p.value); } catch { return undefined; }
    }
    const v = ruleValue(def.spec, value);
    if (v === undefined) return undefined;
    hs.part().rules[name] = v;
    return v;
  }

  /** A new match: the last one's scripts' commands and rules are gone (its scripts define theirs again as they load). */
  clear(): void {
    this.commands.clear();
    this.rules.clear();
    this.uiEvents.clear();
  }

  /** What a script is handed of its rules as it is attached: the values the server set of those it has defined before. */
  inputRules(): Record<string, Json> {
    return Object.fromEntries(this.values);
  }
}
