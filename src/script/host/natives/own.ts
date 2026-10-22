/**
 * The script's own natives (src/script/guest/_natives.ts names them all): its id and its log, the match's time and its
 * dice (sim/scripts/env.ts), what it listens to and hooks (src/script/host/bridge.ts), its data by scope and who may
 * know it, its timers, its commands, its own rules. Every write goes through the env or the host part, and only while
 * the match may be written.
 */
import { cleanJson } from "../../../sim/scripts/store";
import type { Json, ScriptBag } from "../../../sim/scripts/types";
import type { GuestValue, NativeFn } from "../../engine/quickjs";
import type { Bridge } from "../bridge";
import type { HostedScript } from "../script";

/** What the host keeps of every script's commands and rules (src/script/host/host.ts): where a native registers one. */
export interface Registrar {
  command(hs: HostedScript, name: string, help: string): void;
  rule(hs: HostedScript, name: string, spec: RuleSpecOf): Json;
  /** A rule of the script's own set (held to its kind and range): the value kept, or undefined — not that kind. */
  setRule(hs: HostedScript, name: string, value: unknown): Json | undefined;
}

/** A rule's definition as the guest gives it (src/script/guest/rules.ts `RuleSpec`). */
export interface RuleSpecOf {
  readonly value: number | boolean | string;
  readonly help?: string;
  readonly min?: number;
  readonly max?: number;
}

const SCOPES = ["match", "player", "entity", "saved"] as const;
type Scope = (typeof SCOPES)[number];
const scopeOf = (s: GuestValue): Scope => {
  if (typeof s === "string" && (SCOPES as readonly string[]).includes(s)) return s as Scope;
  throw new Error(`no data scope "${String(s)}"`);
};
const num = (v: GuestValue, what: string): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${what} must be a number`);
  return v;
};
const str = (v: GuestValue, what: string): string => {
  if (typeof v !== "string") throw new Error(`${what} must be a string`);
  return v;
};
const json = (v: Json | undefined): string | undefined => (v === undefined ? undefined : JSON.stringify(v));
const SHOWN = ["public", "team", "owner", "presence", "server"];
/** The most timers a script keeps at once. */
const TIMERS_MOST = 1024;

export function ownNatives(hs: HostedScript, bridge: Bridge, reg: Registrar): Record<string, NativeFn> {
  const env = () => hs.api.env;
  const bag = (): ScriptBag | undefined => hs.api.sim.state.scripts?.bags[hs.id];
  return {
    id: () => hs.id,
    log: (level, text) => hs.report(level === "warn" || level === "error" ? level : "info", String(text).slice(0, 2000)),
    tick: () => hs.api.sim.state.tick,
    time: () => hs.api.sim.state.time,
    rand: () => { hs.must("Drawing dice"); return env().random(); },
    listen: (type) => bridge.listen(str(type, "an event's type")),
    hookOn: (point) => bridge.hookOn(str(point, "a hook point")),
    dGet: (scope, rid, key) => {
      const k = str(key, "a key");
      switch (scopeOf(scope)) {
        case "match":
          return json(env().get(k));
        case "player":
          return json(env().soldierGet(num(rid, "a player"), k));
        case "entity":
          return json(env().entityGet(num(rid, "a thing"), k));
        case "saved": {
          const saved = hs.part().saved;
          return Object.hasOwn(saved, k) ? JSON.stringify(saved[k]) : undefined;
        }
      }
    },
    dSet: (scope, rid, key, text) => {
      hs.must("Keeping a value");
      const k = str(key, "a key");
      if (["$content","$actions","$mediaQuota","$widgets","$widgetSequence"].includes(k) || k.startsWith("$action.")) throw new Error("This key is owned by the script API");
      const value: unknown = text === undefined || text === null ? undefined : JSON.parse(str(text, "a value"));
      switch (scopeOf(scope)) {
        case "match":
          return env().set(k, value);
        case "player":
          return env().soldierSet(num(rid, "a player"), k, value);
        case "entity":
          return env().entitySet(num(rid, "a thing"), k, value);
        case "saved": {
          hs.must("Keeping a saved value");
          const saved = hs.part().saved;
          if (value === undefined) delete saved[k];
          else saved[k] = cleanJson(value);
          return undefined;
        }
      }
    },
    dKeys: (scope, rid) => {
      const b = bag();
      if (!b) return "[]";
      const id = String(rid);
      switch (scopeOf(scope)) {
        case "match":
          return JSON.stringify(Object.keys(b.data));
        case "player":
          return JSON.stringify(Object.keys(b.soldiers[id] ?? {}));
        case "entity":
          return JSON.stringify(Object.keys(b.entities[id] ?? {}));
        case "saved":
          return JSON.stringify(Object.keys(b.host?.saved ?? {}));
      }
    },
    show: (key, who) => {
      if (["$content","$actions","$mediaQuota","$widgets","$widgetSequence"].includes(String(key)) || String(key).startsWith("$action.")) throw new Error("This key is owned by the script API");
      if (typeof who !== "string" || !SHOWN.includes(who)) throw new Error(`no one is "${String(who)}" (public, team, owner, presence, server)`);
      env().show(str(key, "a key"), who as "public");
    },
    tAdd: (name, delay, every) => {
      hs.must("Setting a timer");
      const part = hs.part();
      if (part.timers.length >= TIMERS_MOST) throw new Error(`a script keeps ${TIMERS_MOST} timers at most`);
      const id = part.nextTimer++;
      const wait = Math.max(1, Math.floor(num(delay, "a timer's delay")));
      part.timers.push({ id, name: str(name, "a timer's name").slice(0, 200), at: hs.api.sim.state.tick + wait, every: Math.max(0, Math.floor(num(every, "a timer's period"))) });
      return id;
    },
    tDel: (id) => {
      hs.must("Cancelling a timer");
      const part = hs.part();
      part.timers = part.timers.filter((t) => t.id !== id);
    },
    cmd: (name, help) => reg.command(hs, str(name, "a command's name"), typeof help === "string" ? help.slice(0, 200) : ""),
    ruleDef: (name, spec) => JSON.stringify(reg.rule(hs, str(name, "a rule's name"), JSON.parse(str(spec, "a rule")) as RuleSpecOf)),
    ruleOwn: (name) => {
      const rules = hs.part().rules;
      const n = str(name, "a rule's name");
      return Object.hasOwn(rules, n) ? JSON.stringify(rules[n]) : "";
    },
    ruleOwnSet: (name, text) => {
      hs.must("Setting a rule");
      return reg.setRule(hs, str(name, "a rule's name"), JSON.parse(str(text, "a value"))) !== undefined;
    },
  };
}
