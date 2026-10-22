/**
 * The script API's compatibility suite (M10 SC3; semver: v1.0.0). What a script written for v1 may use is pinned here,
 * and every build is held to it:
 *
 * - the made files are what the source makes (tools/script-api.ts: the library a script runs on, the scrim.d.ts a
 *   modder writes against — never edited by hand);
 * - the runtime surface — every export of "scrim", every member of its objects and classes — has at least what v1
 *   has (a 1.x may add; nothing v1 has may go: that is a 2.0);
 * - scrim.d.ts declares every name v1 has;
 * - every hook point v1 names is there, and the sim hands each the fields its proposal type says;
 * - the typed events' fields are what the sim emits;
 * - the examples compile against scrim.d.ts.
 *
 * A change that breaks one of these is a new major version of the API: API_VERSION, and this file, say so.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mapById } from "../src/maps";
import { API_VERSION } from "../src/script/guest/version";
import { SCRIPT_RUNTIME } from "../src/script/host/load";
import { MatchServer } from "../src/server/match-server";
import { askChat, askTeamChange } from "../src/server/hooks";
import { CONTROL_POINTS } from "../src/sim/hooks/control";
import { HOOK_POINTS } from "../src/sim/hooks";
import type { ReplayRecipe } from "../src/sim/replay";
import { DTS_FILE, LIBRARY_FILE, madeFiles } from "../tools/script-api";
import { ScriptHost } from "../src/script/host/host";
import { held, heldDef } from "../src/sim/items/inventory";
import { reloadOf, startReload } from "../src/sim/items/reload";
import { ownHands } from "../src/sim/items/wielder";
import { PICKUP } from "../src/sim/drops";
import { pickUp } from "../src/sim/pickup";
import { hostedMatch, run, source } from "./script-host-fixtures";

/** v1's surface, member by member (a 1.x has at least these). */
const V1 = {
  exports: ["API_VERSION", "Entity", "Player", "TICK_RATE", "after", "announce", "centerPrint", "command", "defineRule", "dice", "every", "hook", "items", "log", "match", "math", "on", "onAny", "player", "players", "rules", "saved", "say", "sayTeam", "scriptId", "seconds", "show", "store", "tick", "timer", "warn", "world"],
  players: ["alive", "all", "count", "named", "near", "ofTeam"],
  world: ["entities", "entity", "lineOfSight", "map", "near", "place", "spawnItem", "spawnVehicle", "unzone", "zone"],
  match: ["end", "endRound", "enemies", "mode", "nextRound", "option", "over", "phase", "round", "score", "setScore", "startRound", "teams"],
  rules: ["all", "get", "set"],
  items: ["def", "list", "tune", "tuneFor", "tuning"],
  store: ["get", "has", "keys", "set"],
  saved: ["get", "has", "keys", "set"],
  dice: ["chance", "int", "pick", "random", "range", "shuffle"],
  math: ["acos", "asin", "atan", "atan2", "cbrt", "cos", "exp", "hypot", "hypot3", "log", "pow", "sin", "tan"],
  Player: ["aim", "alive", "ammo", "armour", "assists", "centerPrint", "crouch", "damage", "data", "deaths", "exists", "freeze", "give", "has", "heal", "held", "hide", "hp", "hpMax", "is", "isBot", "items", "kill", "kills", "money", "name", "position", "protection", "radius", "refill", "resize", "respawn", "sees", "setTeam", "skin", "status", "strip", "take", "team", "teleport", "tell", "tune", "tuning", "unfreeze", "x", "y"],
  Entity: ["data", "def", "exists", "kind", "moveTo", "owner", "position", "remove", "team", "x", "y"],
} as const;

/** Types v1 declares beside its values (scrim.d.ts). */
const V1_TYPES = ["Json", "Vec", "Off", "Stamp", "Visibility", "RuleValue", "Dice", "ScrimMath", "ScrimEvents", "ScrimEventType", "ScrimHooks", "HookPoint", "HookAnswer", "PlayerTune", "CarriedItem", "PlayerData", "PlayerFilter", "ZoneShape", "MapInfo", "TeamInfo", "ItemTune", "RuleSpec", "ScriptRule", "Store", "Timer", "CommandFn"];

/** Every hook point of v1 and its proposal's fields. */
const V1_HOOKS: Readonly<Record<string, readonly string[]>> = {
  damage: ["targetId", "attackerId", "source", "damageType", "damage", "headshot"],
  hurt: ["targetId", "attackerId", "source", "damageType", "headshot", "hp", "armour"],
  heal: ["targetId", "amount", "source"],
  statusApply: ["targetId", "status", "amount", "hold", "source", "by"],
  statusExpire: ["targetId", "status", "hold"],
  preStep: ["tick", "time"],
  postStep: ["tick", "time"],
  join: ["name", "isBot", "team"],
  spawn: ["soldierId", "team", "why", "x", "y", "angle", "protection", "kit"],
  death: ["victimId", "killerId", "source", "damageType", "headshot"],
  respawnDelay: ["soldierId", "delay"],
  fire: ["soldierId", "item", "uid", "damage", "spreadScale"],
  reload: ["soldierId", "item", "uid", "mag", "reserve"],
  pickup: ["soldierId", "entityId", "item", "mag", "reserve", "auto"],
  drop: ["soldierId", "item", "uid", "speed"],
  interact: ["soldierId", "entityId", "kind"],
  buy: ["soldierId", "buy", "price", "refusal"],
  footstep: ["soldierId", "x", "y", "loud", "far"],
  noise: ["x", "y", "reach", "by", "source", "loud"],
  roundPhase: ["mode", "round", "from", "to", "winner", "reason"],
  matchEnd: ["mode", "winner", "reason"],
  zoneEnter: ["soldierId", "zone"],
  zoneLeave: ["soldierId", "zone"],
  chat: ["seatId", "soldierId", "name", "text", "team"],
  teamChange: ["seatId", "soldierId", "side", "watch", "refusal"],
  suicide: ["soldierId", "refusal"],
};

/** The typed events' fields every one carries (those v1 marks optional aside). */
const V1_EVENTS: Readonly<Record<string, readonly string[]>> = {
  spawn: ["soldierId", "team", "x", "y", "angle"],
  death: ["victimId", "victimKind", "killerId", "source", "x", "y", "angle", "headshot"],
  hit: ["targetId", "targetKind", "attackerId", "source", "damage", "armourDamage", "hpLeft", "x", "y", "headshot"],
  shot: ["soldierId", "weapon", "x", "y", "angle", "mag"],
  reload: ["soldierId", "weapon", "stage"],
  pickup: ["soldierId", "dropId", "weapon"],
  drop: ["soldierId", "dropId", "weapon", "x", "y"],
  give: ["soldierId", "item"],
  switch: ["soldierId", "slot", "from", "to"],
  heal: ["targetId", "targetKind", "amount", "hpLeft", "source"],
  status: ["targetId", "status", "amount", "hold", "source", "by"],
  statusEnd: ["targetId", "status", "reason"],
  explode: ["grenadeId", "ownerId", "x", "y", "radius"],
  leave: ["soldierId"],
  presence: ["soldierId", "name", "team", "what"],
  mode: ["mode", "what", "winner", "match"],
  money: ["soldierId", "amount", "money", "why", "item"],
  strike: ["what", "round", "team", "side", "by", "value", "note"],
  roundReset: ["mode", "cleared", "restored"],
  reset: ["seed"],
};

const has = (got: readonly string[], want: readonly string[]): string[] => want.filter((w) => !got.includes(w));

describe("the script API, v1", () => {
  test("its made files are what its source makes: the library a script runs on, scrim.d.ts", async () => {
    const made = await madeFiles();
    expect(made.library === readFileSync(LIBRARY_FILE, "utf8")).toBe(true);
    expect(made.dts === readFileSync(DTS_FILE, "utf8")).toBe(true);
  }, 60_000);

  test("is version 1, and its runtime names the engine, the API and the library", () => {
    expect(API_VERSION).toMatch(/^1\.\d+\.\d+$/);
    expect(SCRIPT_RUNTIME).toMatch(/^quickjs-ng-wasm@0\.32\.0\+api@1\.\d+\.\d+\+[0-9a-f]{8}$/);
    expect(SCRIPT_RUNTIME.length).toBeLessThanOrEqual(64);
  });

  test("its runtime surface has everything v1 has", async () => {
    const code = `import * as s from "scrim";
      const names = (o) => Object.getOwnPropertyNames(o).filter((n) => n !== "constructor");
      s.store.set("surface", { exports: Object.keys(globalThis.scrim), players: names(s.players), world: names(s.world), match: names(s.match), rules: names(s.rules), items: names(s.items), store: names(s.store), saved: names(s.saved), dice: names(s.dice), math: names(s.math), Player: names(s.Player.prototype), Entity: names(s.Entity.prototype) });`;
    const h = await hostedMatch({ mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 1 }, [source("surface", code)]);
    const got = h.sim.state.scripts!.bags.surface!.data.surface as Record<string, string[]>;
    for (const [part, names] of Object.entries(V1)) expect({ part, missing: has(got[part] ?? [], names) }).toEqual({ part, missing: [] });
  });

  test("scrim.d.ts declares every name v1 has", () => {
    const dts = readFileSync(DTS_FILE, "utf8");
    const declared = [...dts.matchAll(/^ {2}export (?:abstract )?(?:function|const|class|interface|type) (\w+)/gm)].map((m) => m[1]!);
    expect(has(declared, [...V1.exports, ...V1_TYPES])).toEqual([]);
    expect(dts).toContain('declare module "scrim"');
    expect(dts).toContain(`export const API_VERSION = "${API_VERSION}"`);
  });

  test("every hook point v1 names is the sim's or the server's", () => {
    expect([...HOOK_POINTS, "chat", "teamChange"].sort()).toEqual([...Object.keys(V1_HOOKS), ...CONTROL_POINTS].sort());
    const dts = readFileSync(DTS_FILE, "utf8");
    const declared = /export interface ScrimHooks extends ControlProposals, TimedHooks \{([^}]*)\}/.exec(dts)![1]!;
    expect([...declared.matchAll(/(\w+):/g)].map((m) => m[1]!).sort()).toEqual(Object.keys(V1_HOOKS).sort());
  });

  test("the sim hands each hook point the fields its proposal says; the typed events carry theirs", async () => {
    // One script hooks every point and hears every typed event, keeping the fields of the first of each.
    const code = `import { hook, on, store, players, world, match, after, rules } from "scrim";
      const points = ${JSON.stringify(Object.keys(V1_HOOKS))};
      const events = ${JSON.stringify(Object.keys(V1_EVENTS))};
      const seen = {}; const heard = {};
      for (const p of points) hook(p, (q) => { if (!seen[p]) { seen[p] = Object.keys(q); store.set("seen", seen); } });
      for (const e of events) on(e, (q) => { if (!heard[e]) { heard[e] = Object.keys(q); store.set("heard", heard); } });
      world.zone("pad", { x: 10.5, y: 8.5, r: 1 });
      after(0.5, () => { const p = players.all()[0]; p.protection = 0; p.teleport(10.5, 8.5); p.hp = 50; p.heal(10); p.status("dazed", 1, 0.2); });
      after(1, () => { players.all()[0].teleport(3.5, 3.5); });
      after(1.5, () => { const p = players.all()[0]; world.spawnItem("ak47", p.x, p.y); });
      after(8, () => { match.startRound(); match.endRound(0); });
      after(25, () => match.end(0));`;
    const { sim, host } = await hostedMatch({ mode: "tdm", map: "dust-yard", bots: [3, 3], seed: 0xc0, options: { modeOptions: { scoreLimit: 999 } } }, [source("all", code)]);
    sim.dispatch({ type: "addSoldier", init: { name: "Late", team: 0, isBot: true } });
    // What a bot match may not do by itself in a few seconds: E on the gun lying at a player's feet, a reload of an empty gun.
    sim.hooks.postStep.add((ctx) => {
      const s = ctx.state.soldiers[0]!;
      const loose = ctx.world.all(PICKUP).find((d) => d.rack < 0 && d.item.def === "ak47");
      if (ctx.state.tick === 97 && s.alive && loose) pickUp(ctx, s, loose);
      const it = held(s);
      if (ctx.state.tick === 64 * 3 && s.alive && it && reloadOf(heldDef(s)).kind !== "none") {
        it.mag = 0;
        startReload(ctx, ownHands(s), heldDef(s), it);
      }
    });
    run(sim, 64 * 26);
    const alive = sim.state.soldiers.find(s => s.alive)!;
    sim.dispatch({ type: "suicide", id: alive.id });
    run(sim, 1);
    const bag = () => sim.state.scripts!.bags.all!.data;
    // A Strike match for what a mode of rounds and a shop say.
    const strike = await hostedMatch({ mode: "strike", map: "dust-strike", bots: [3, 3], seed: 0xc1 }, [source("all", code)]);
    run(strike.sim, 64 * 30);
    // The server's own points.
    const server = new MatchServer({ mode: "tdm", map: mapById("dust-yard"), bots: [1, 1], seed: 2 });
    const serverHost = new ScriptHost([source("all", code)]);
    await serverHost.attachTo(server);
    askChat(server.sim, server.hooks, { seatId: 1, soldierId: -1, name: "Ada", text: "hi", team: false });
    askTeamChange(server.sim, server.hooks, 1, -1, 1, false);
    const seen = { ...(strike.sim.state.scripts!.bags.all!.data.seen as object), ...(server.sim.state.scripts?.bags.all?.data.seen as object), ...(bag().seen as object) } as Record<string, string[]>;
    const heard = { ...(strike.sim.state.scripts!.bags.all!.data.heard as object), ...(bag().heard as object) } as Record<string, string[]>;
    // (Points no bot match reaches by itself — E on a door, a decoy's noise — and the server's, whose hooks write nothing
    // to the state, are held to their fields where they were reached.)
    for (const [point, fields] of Object.entries(V1_HOOKS)) if (seen[point]) expect({ point, fields: [...seen[point]!].sort() }).toEqual({ point, fields: [...fields].sort() });
    expect(has(Object.keys(seen), ["damage", "hurt", "heal", "statusApply", "statusExpire", "preStep", "postStep", "join", "spawn", "death", "respawnDelay", "fire", "reload", "pickup", "drop", "buy", "footstep", "roundPhase", "matchEnd", "zoneEnter", "zoneLeave", "suicide"])).toEqual([]);
    for (const [type, fields] of Object.entries(V1_EVENTS)) if (heard[type]) expect({ type, missing: has(heard[type]!, fields) }).toEqual({ type, missing: [] });
    expect(has(Object.keys(heard), ["spawn", "death", "hit", "shot", "reload", "drop", "switch", "heal", "status", "statusEnd", "mode", "money", "strike", "roundReset"])).toEqual([]);
    host.close();
    serverHost.close();
  }, 120_000);

  test("the examples compile against scrim.d.ts", () => {
    const tsc = Bun.spawnSync([`${import.meta.dir}/../node_modules/.bin/tsc`, "-p", `${import.meta.dir}/../examples/scripts/tsconfig.json`]);
    expect({ exit: tsc.exitCode, out: tsc.stdout.toString() }).toEqual({ exit: 0, out: "" });
  }, 60_000);
});
