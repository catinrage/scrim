/**
 * The API's own: stores and who may know them, the saved store across matches, timers, dice, events, words to
 * players, and a script's own rules and commands — set and run through the server (M10 SC3: src/script/guest/
 * store.ts, timers.ts, core.ts, events.ts, chat.ts, rules.ts; src/script/host/book.ts, host.ts).
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { ScriptHost } from "../src/script/host/host";
import { memoryStores } from "../src/script/host/options";
import { MatchServer } from "../src/server/match-server";
import { askCommand } from "../src/server/hooks";
import { applyDamage } from "../src/sim/damage/damage";
import { classOf } from "../src/sim/interest/event-classes";
import { NOBODY_LOOKING, scriptsFor } from "../src/sim/scripts/shown";
import type { SimEventMap } from "../src/sim/events";
import type { ReplayRecipe } from "../src/sim/replay";
import { hostedMatch, run, source } from "./script-host-fixtures";

const TDM: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 0x41, options: { rules: { botsAi: false } } };

describe("what a script keeps", () => {
  test("the match's store, a player's data, a thing's data — and only what is shown is anyone's to know", async () => {
    const code = `import { store, players, world, show } from "scrim";
      store.set("round", 3); store.set("secret", "the server's"); store.set("gone", 1); store.set("gone", undefined);
      const a = players.all()[0]; a.data.set("level", 4); a.data.set("hidden", true);
      const e = world.entity(world.spawnItem("ak47", 10.5, 8.5)); e.data.set("bonus", 2);
      store.set("keys", store.keys()); store.set("has", [store.has("round"), store.has("gone")]); store.set("aKeys", a.data.keys());
      show("round", "public"); show("level", "public");`;
    const h = await hostedMatch(TDM, [source("keeper", code)]);
    const bag = h.sim.state.scripts!.bags.keeper!;
    const a = h.sim.state.soldiers[0]!.id;
    expect(bag.data).toMatchObject({ round: 3, secret: "the server's", keys: ["round", "secret"], has: [true, false], aKeys: ["level", "hidden"] });
    expect(bag.soldiers[String(a)]).toEqual({ level: 4, hidden: true });
    expect(Object.values(bag.entities)).toEqual([{ bonus: 2 }]);
    // What anyone may know of it: the keys shown public, nothing else.
    const known = scriptsFor(h.sim.state.scripts!, NOBODY_LOOKING).bags.keeper!;
    expect(known.data).toEqual({ round: 3 });
    expect(known.soldiers).toEqual({ [String(a)]: { level: 4 } });
    expect(known.rng).toBe(0);
  });

  test("the saved store outlives the match: written back as it ends, handed to the script in the next — and carried in its ref", async () => {
    const saved = memoryStores();
    const code = `import { saved, store } from "scrim"; const n = (saved.get("matches") ?? 0) + 1; saved.set("matches", n); store.set("n", n);`;
    for (const n of [1, 2, 3]) {
      const h = await hostedMatch(TDM, [source("counter", code)], { saved });
      expect(h.sim.state.scripts!.bags.counter!.data.n).toBe(n);
      expect(h.sim.scripts.refs()[0]!.input).toEqual({ saved: n === 1 ? {} : { matches: n - 1 }, rules: {} });
      h.host.flush();
    }
    expect(saved.load("counter")).toEqual({ matches: 3 });
  });
});

describe("timers, dice, events", () => {
  test("after, every, a named timer with its argument, a cancel — on the match's clock", async () => {
    const code = `import { after, every, timer, store, tick } from "scrim";
      const log = (w) => store.set("log", [...(store.get("log") ?? []), [w, tick()]]);
      after(0.5, () => log("after"));
      const t = every(0.25, () => log("every")); after(0.8, () => t.cancel());
      timer("named", (arg) => log("named:" + arg)); after(1, "named", "hi");`;
    const h = await hostedMatch(TDM, [source("clock", code)]);
    run(h.sim, 64 * 2);
    expect(h.sim.state.scripts!.bags.clock!.data.log).toEqual([
      ["every", 16],
      ["after", 32],
      ["every", 32],
      ["every", 48],
      ["named:hi", 64],
    ]);
    expect(h.sim.state.scripts!.bags.clock!.host!.timers).toEqual([]);
  });

  test("its dice: a stream of the match's — the same draws in the same match, others in another seed; ranges held", async () => {
    const code = `import { dice, store } from "scrim"; store.set("draws", [dice.random(), dice.int(1, 6), dice.range(10, 20), dice.pick(["a", "b", "c"]), dice.shuffle([1, 2, 3, 4]), dice.chance(1), dice.chance(0)]);`;
    const draws = async (seed: number) => (await hostedMatch({ ...TDM, seed }, [source("dice", code)])).sim.state.scripts!.bags.dice!.data.draws as unknown[];
    const [a, b, c] = [await draws(1), await draws(1), await draws(2)];
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    const [r, i, x, pick, shuffled, yes, no] = a as [number, number, number, string, number[], boolean, boolean];
    expect(r >= 0 && r < 1 && i >= 1 && i <= 6 && Number.isInteger(i) && x >= 10 && x < 20).toBe(true);
    expect(["a", "b", "c"]).toContain(pick);
    expect([...shuffled].sort()).toEqual([1, 2, 3, 4]);
    expect([yes, no]).toEqual([true, false]);
  });

  test("events by type, typed (death, hit, spawn), and every event (onAny), each with its stamp, as the tick ends", async () => {
    const code = `import { on, onAny, store, players } from "scrim";
      const seen = {};
      onAny((type) => { seen[type] = (seen[type] ?? 0) + 1; store.set("seen", seen); });
      on("death", (e, at) => store.set("death", [e.victimId, e.killerId, at.tick]));
      on("hit", (e) => store.set("hit", [e.targetId, e.damage]));
      on("spawn", (e) => store.set("spawn", e.soldierId));
      players.all().forEach((p) => (p.protection = 0));`;
    const h = await hostedMatch(TDM, [source("ears", code)]);
    // Inside a tick: a blow, a death, a soldier joining.
    const [a, b] = h.sim.state.soldiers;
    h.sim.hooks.postStep.add((ctx) => {
      if (ctx.state.tick !== 2) return;
      b!.hp = 10;
      applyDamage(ctx, b!.id, { attackerId: a!.id, source: "world", damage: 30, angle: 0, x: b!.x, y: b!.y, z: 1, type: "fire", penetration: 0, byId: -1, fromAbove: false });
    });
    run(h.sim, 3);
    h.sim.dispatch({ type: "addSoldier", init: { name: "Late", team: 0, isBot: true } });
    run(h.sim, 1);
    const data = h.sim.state.scripts!.bags.ears!.data;
    expect(data.death).toEqual([b!.id, a!.id, 2]);
    // (What the blow took: its share of health as it landed — all 30 —, its victim at 10.)
    expect(data.hit).toEqual([b!.id, 30]);
    expect(data.spawn).toBe(h.sim.state.soldiers.at(-1)!.id);
    expect((data.seen as Record<string, number>).death).toBe(1);
  });
});

describe("words to players", () => {
  test("say, sayTeam, tell, centerPrint, announce: a scriptSay event each, to everyone, a side, or one player alone", async () => {
    const code = `import { say, sayTeam, centerPrint, announce, players, after } from "scrim";
      after(1 / 64, () => { const a = players.all()[0];
      say("to all"); sayTeam(1, "to the blues"); a.tell("to you"); a.centerPrint("in your face"); centerPrint("in everyone's"); announce("in the feed"); });`;
    const h = await hostedMatch(TDM, [source("words", code)]);
    const said: SimEventMap["scriptSay"][] = [];
    h.sim.events.on("scriptSay", (e) => said.push(e));
    run(h.sim, 2);
    const a = h.sim.state.soldiers[0]!.id;
    expect(said.map((e) => [e.kind, e.text, e.to, e.team, classOf("scriptSay", e)])).toEqual([
      ["chat", "to all", -1, -1, "public"],
      ["chat", "to the blues", -1, 1, "team"],
      ["chat", "to you", a, -1, "owner"],
      ["center", "in your face", a, -1, "owner"],
      ["center", "in everyone's", -1, -1, "public"],
      ["feed", "in the feed", -1, -1, "public"],
    ]);
    expect(said.every((e) => e.script === "words")).toBe(true);
  });
});

describe("a script's own rules and commands", () => {
  const CODE = `import { defineRule, command, store, players } from "scrim";
    const levels = defineRule("gg.levels", { value: 10, min: 2, max: 20, help: "levels" });
    const knives = defineRule("gg.knives", { value: true });
    levels.onChange((v) => store.set("changed", v));
    store.set("start", [levels.value, knives.value]);
    command("!level", (who, args) => { store.set("asked", [who?.id ?? null, args]); return "level 1"; });
    command("gg.reset", (who, args) => { store.set("reset", [who, args]); });`;

  test("a rule set by the console is the script's at once (a script action: replayed), heard by it, and handed to it next match", async () => {
    const server = new MatchServer({ ...TDM, map: mapById("dust-yard") });
    const host = new ScriptHost([source("gg", CODE)]);
    await host.attachTo(server);
    expect(server.sim.state.scripts!.bags.gg!.data.start).toEqual([10, true]);
    expect([host.setRule("gg.levels", "15"), host.setRule("gg.levels", "lots"), host.setRule("no.such", 1)]).toEqual([true, false, false]);
    expect(host.ruleNow("gg.levels")).toBe(15);
    expect(server.sim.state.scripts!.bags.gg!.data.changed).toBe(15);
    expect(host.setRule("gg.levels", 99)).toBe(true);
    expect(host.ruleNow("gg.levels")).toBe(20);
    expect(server.sim.actionLog.filter((l) => l.action.type === "script").map((l) => l.action)).toEqual([
      { type: "script", op: "call", id: "gg", name: "rule:gg.levels", args: ["15"] },
      { type: "script", op: "call", id: "gg", name: "rule:gg.levels", args: ["lots"] },
      { type: "script", op: "call", id: "gg", name: "rule:gg.levels", args: [99] },
    ]);
    // The next match: the script starts with what the server set.
    const next = new MatchServer({ ...TDM, map: mapById("dust-yard") });
    await host.attachTo(next);
    expect(next.sim.state.scripts!.bags.gg!.data.start).toEqual([20, true]);
    host.close();
  });

  test("a chat command is the script's (not said in chat), run inside the match; a console command too; what it returns is said back", async () => {
    const server = new MatchServer({ ...TDM, map: mapById("dust-yard") });
    const host = new ScriptHost([source("gg", CODE)]);
    await host.attachTo(server);
    const said: SimEventMap["scriptSay"][] = [];
    server.sim.events.on("scriptSay", (e) => said.push(e));
    const a = server.sim.state.soldiers[0]!.id;
    expect(askCommand(server.sim, server.hooks, { seatId: 1, soldierId: a, name: "Ada" }, "!level up now")).toEqual({ reply: "", show: false });
    expect(askCommand(server.sim, server.hooks, { seatId: 1, soldierId: a, name: "Ada" }, "!rtv")).toEqual({ reply: "", show: true });
    expect(server.sim.state.scripts!.bags.gg!.data.asked).toEqual([a, ["up", "now"]]);
    expect(said.map((e) => [e.kind, e.to, e.text])).toEqual([["chat", a, "level 1"]]);
    expect([host.runCommand("gg.reset", ["all"]), host.runCommand("nope", [])]).toEqual([true, false]);
    expect(server.sim.state.scripts!.bags.gg!.data.reset).toEqual([null, ["all"]]);
    expect([...host.book.commands.keys()]).toEqual(["!level", "gg.reset"]);
    host.close();
  });
});
