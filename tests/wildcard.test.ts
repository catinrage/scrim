/** The shipped isolated script, physical stages, native weapons and repeated round lifecycle. */
import { afterEach, describe, expect, test } from "bun:test";
import { CARDS } from "../examples/wildcard/catalogue";
import { configOf } from "../server/config";
import { customGameScripts } from "../src/custom-games/catalog";
import { mapById } from "../src/maps";
import { buildWildcard, WILDCARD } from "../src/maps/wildcard";
import { ScriptHost } from "../src/script/host/host";
import { widgetOf, readWidgets } from "../src/script/widget-protocol";
import { BUTTON } from "../src/sim/command";
import type { Soldier } from "../src/sim/state";
import type { Card } from "../examples/wildcard/catalogue";
import { ITEMS } from "../src/sim/content";
import { regionsOf, regionProblems } from "../src/sim/map-regions";
import { parseMap } from "../src/sim/map-parser";
import { playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { roundsOf } from "../src/sim/rounds/state";
import { respawnDelayOf } from "../src/sim/teams/modes";
import { isFrozen } from "../src/sim/teams/modes";
import { cmd } from "./sim-fixtures";
import { kill } from "./strike-fixtures";
import { hostedMatch, run, source, NONE, type Hosted } from "./script-host-fixtures";

const RECIPE: ReplayRecipe = { mode: "wildcard", map: "wildcard", seed: 241, bots: [8, 8], options: { rules: { botsAi: false }, modeOptions: { overTime: .25 } } };
const hosts: Hosted[] = [];
afterEach(() => { for (const h of hosts.splice(0)) h.host.close(); });
const bag = (h: Hosted) => h.sim.state.scripts!.bags.wildcard!;
const data = (h: Hosted) => bag(h).data;
const errors = (h: Hosted) => h.reports.filter(r => r.level === "error");
/** The card's kit, and the knife everyone always carries. */
function expectKit(p: Soldier, c: Card) {
  expect(p.items.filter(i => i.def === "knife")).toHaveLength(1);
  const rest = p.items.filter(i => i.def !== "knife");
  if (c.prefers) {
    expect(rest).toHaveLength(1);
    expect(ITEMS.get(rest[0]!.def).fire).toMatchObject({ kind: c.prefers.fire, damageType: c.prefers.damageType });
  } else expect(rest.map(i => i.def).sort()).toEqual([...c.kit].sort());
}
const control = source("test-control", `import {command,players,player} from 'scrim';command('test.kill',(_,[team])=>{for(const p of players.ofTeam(Number(team)))p.kill()});command('test.hurt',(_,[id])=>player(Number(id))?.damage(50));`);
async function make(recipe = RECIPE) {
  const h = await hostedMatch(recipe, [...customGameScripts("wildcard"), control]); hosts.push(h); expect(errors(h)).toEqual([]); return h;
}
function next(h: Hosted, id?: string) {
  if (id) h.host.runCommand("wc.next", [id]);
  h.host.runCommand("wc.skip", []); run(h.sim, 20);
  expect(data(h).phase).toBe("prepare"); expect(errors(h)).toEqual([]);
}
function live(h: Hosted) { run(h.sim, 64 * 4 + 16); expect(data(h).phase).toBe("live"); expect(errors(h)).toEqual([]); }

describe("Wildcard", () => {
  test("every game's connected stage is isolated from each other, with sixteen clear arrival pads each", () => {
    expect(buildWildcard()).toEqual(WILDCARD);
    const map = parseMap(WILDCARD), regions = regionsOf(map, "callout");
    expect(regionProblems(map)).toEqual([]); expect(map.spawns).toHaveLength(16);
    const flood = (x: number, y: number) => {
      const seen = new Set<number>(), pending = [Math.floor(y) * map.w + Math.floor(x)];
      while (pending.length) { const i = pending.pop()!; if (seen.has(i) || map.solid[i] !== 0) continue; seen.add(i); for (const j of [i - 1, i + 1, i - map.w, i + map.w]) if (j >= 0 && j < map.solid.length) pending.push(j); }
      return seen;
    };
    const islands: Set<number>[] = [];
    for (const c of CARDS) {
      for (const item of c.kit) expect(ITEMS.find(item), item).toBeDefined();
      const entries = [0, 1].map(t => regions.find(r => r.name === `Wildcard:${c.id}:${t}`)!);
      const center = regions.find(r => r.name === `Wildcard:${c.id}`)!;
      expect(map.solid[Math.floor(center.y) * map.w + Math.floor(center.x)]).toBe(0);
      const island = flood(entries[0]!.x, entries[0]!.y);
      expect(island.size).toBeGreaterThan(600);
      for (const entry of entries) for (let n = 0; n < 8; n++) {
        const x = entry.x + (n % 2 === 0 ? -.8 : .8), y = entry.y + (Math.floor(n / 2) - 1.5) * 3;
        expect(island.has(Math.floor(y) * map.w + Math.floor(x))).toBe(true);
      }
      expect(islands.every(other => !other.has([...island][0]!))).toBe(true); islands.push(island);
    }
  });

  test("the server preset is 8v8 and the script gives identical fresh kits on distinct pads", async () => {
    const preset = await Bun.file(`${import.meta.dir}/../examples/wildcard/server.json`).json();
    expect(configOf(preset).errors).toEqual([]); expect([preset.bots, preset.maxPlayers]).toEqual(["8v8", 16]);
    const h = await make(), c = CARDS.find(c => c.id === data(h).card)!;
    expect(data(h).phase).toBe("prepare"); expect(h.sim.state.soldiers).toHaveLength(16);
    const positions = h.sim.state.soldiers.map(p => `${p.x},${p.y}`); expect(new Set(positions).size).toBe(16);
    for (const p of h.sim.state.soldiers) expectKit(p, c);
    const who = h.sim.state.soldiers[0]!; h.host.runCommand("test.hurt", [String(who.id)]); expect(who.hp).toBe(c.hp);
    live(h); expect(h.sim.rules).toMatchObject({ fogOfWar: c.rules?.fogOfWar ?? false, infiniteAmmo: c.rules?.infiniteAmmo ?? true, noReloads: false });
    expect(roundsOf(h.sim.state)).toMatchObject({ phase: "live", round: 1 });
  });

  test("the shuffle bag plays every game before repeating, including across bag boundaries", async () => {
    const h = await make(), seen = [String(data(h).card)];
    for (let i = 1; i < CARDS.length; i++) { next(h); seen.push(String(data(h).card)); }
    expect(new Set(seen).size).toBe(CARDS.length);
    const last = data(h).card; next(h); expect(data(h).card).not.toBe(last);
  });

  test("the mode is a game of rounds built on Elimination: its countdown holds the freeze, and nobody respawns without the script either", async () => {
    const h = await make();
    run(h.sim, 64 * 3); expect(roundsOf(h.sim.state)?.phase).toBe("freeze"); expect(data(h).phase).toBe("prepare");
    live(h); expect(roundsOf(h.sim.state)?.phase).toBe("live");
    h.host.close();
    const dead = h.sim.state.soldiers.find(p => p.team === 1)!;
    kill(h.sim, dead);
    run(h.sim, 64 * 10); expect(dead.alive).toBe(false); expect(respawnDelayOf(h.sim, dead)).toBeNull();
  });

  test("team elimination scores once, dead players spectate and the next round replaces all old gear", async () => {
    const h = await make(); live(h);
    const old = h.sim.state.soldiers[0]!;
    h.host.runCommand("test.kill", ["1"]); run(h.sim, 1);
    expect(roundsOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0, reason: "eliminated" }); expect(h.sim.state.teams[0]!.score).toBe(1); expect(isFrozen(h.sim)).toBe(false);
    expect(data(h).phase).toBe("over");
    const dead = h.sim.state.soldiers.find(p => p.team === 1)!; expect(dead.alive).toBe(false); expect(respawnDelayOf(h.sim, dead)).toBeNull();
    run(h.sim, 20); expect(roundsOf(h.sim.state)?.round).toBe(2); expect(h.sim.state.soldiers.every(p => p.alive)).toBe(true);
    const c = CARDS.find(c => c.id === data(h).card)!; expectKit(old, c); expect(old.hp).toBe(c.hp); expect(errors(h)).toEqual([]);
  });

  test("Golden Shot kills with a real non-headshot Deagle bullet", async () => {
    const h = await make(); next(h, "golden-shot"); live(h);
    const region = regionsOf(h.sim.map.data, "callout").find(r => r.name === "Wildcard:golden-shot")!;
    const a = h.sim.state.soldiers.find(p => p.team === 0)!, b = h.sim.state.soldiers.find(p => p.team === 1)!;
    a.isBot = false;
    h.sim.dispatch({ type: "teleport", id: a.id, x: region.x - 3, y: region.y });
    h.sim.dispatch({ type: "teleport", id: b.id, x: region.x + 3, y: region.y });
    h.sim.step(new Map([[a.id, cmd({ aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire })]]));
    expect(b.alive).toBe(false); expect(errors(h)).toEqual([]);
  });

  test("Stormfront finds an installed chain-lightning weapon through its capabilities", async () => {
    const h = await make(); next(h, "stormfront");
    for (const p of h.sim.state.soldiers) {
      expectKit(p, CARDS.find(c => c.id === "stormfront")!);
      expect(ITEMS.get(p.items.find(i => i.uid === p.hand)!.def).fire).toMatchObject({ kind: "beam", damageType: "shock", chain: { jumps: 3 } });
    }
    expect(errors(h)).toEqual([]);
  });

  test.each(["frag-factory", "flashpoint"])("%s bots actually throw repeatedly and keep their unlimited grenades", async id => {
    const h = await make({ ...RECIPE, bots: [2, 2], options: { ...RECIPE.options, rules: { botsAi: true } } });
    next(h, id); live(h);
    const protect = h.sim.hooks.damage.add(() => null);
    const thrown: number[] = []; const off = h.sim.events.on("throw", e => thrown.push(e.soldierId));
    run(h.sim, 64 * 12); off(); protect();
    expect(thrown.length).toBeGreaterThan(2);
    for (const p of h.sim.state.soldiers.filter(p => p.alive)) expect(p.items.some(i => i.def === (id === "flashpoint" ? "molotov" : "he") && i.count > 0)).toBe(true);
    expect(errors(h)).toEqual([]);
  });

  test("a full 8v8 throw-only round keeps the script within its work budget, and the bots throw and score", async () => {
    // (16 bots each searching a path in one director call overran the 8192 native work and stopped the whole script.)
    const h = await make({ ...RECIPE, options: { ...RECIPE.options, rules: { botsAi: true } } });
    next(h, "frag-factory"); live(h);
    let thrown = 0, deaths = 0; const off = h.sim.events.on("throw", () => thrown++), dead = h.sim.events.on("death", () => deaths++);
    run(h.sim, 64 * 15); off(); dead();
    expect(errors(h)).toEqual([]);
    expect(thrown).toBeGreaterThan(8); expect(deaths).toBeGreaterThan(0);
  });

  test("all-dead ticks draw and the complete rotation replays deterministically", async () => {
    const h = await make({ ...RECIPE, bots: [1, 1] }), recorder = new ReplayRecorder(h.sim, { ...RECIPE, bots: [1, 1] });
    const step = (n: number) => { for (let i = 0; i < n; i++) { h.sim.step(NONE); recorder.record(NONE); } };
    step(272); h.host.runCommand("test.kill", ["0"]); h.host.runCommand("test.kill", ["1"]); step(1);
    expect(roundsOf(h.sim.state)?.winner).toBe(-1); step(300);
    const replay = recorder.replay();
    expect(playReplay(replay, mapById, undefined, await ScriptHost.resolver(replay.scripts!))).toMatchObject({ ok: true, final: replay.final }); expect(errors(h)).toEqual([]);
  });

  test("overtime warns visibly and removes camping players while the central survivor wins", async () => {
    const h = await make(); h.host.setRule("wc.time_scale", .25); live(h);
    const c = CARDS.find(c => c.id === data(h).card)!, center = regionsOf(h.sim.map.data, "callout").find(r => r.name === `Wildcard:${c.id}`)!;
    run(h.sim, Math.round(c.seconds * .25 * 64)); expect(data(h).phase).toBe("overtime");
    const survivor = h.sim.state.soldiers[0]!;
    expect(h.sim.dispatch({ type: "teleport", id: survivor.id, x: center.x, y: center.y })).toBe(true);
    const rings: number[] = [], off = h.sim.events.on("scriptMedia", e => { if (e.kind === "effect" && e.id === "ring") rings.push(e.scale); });
    for (let n = 0; n < 64 * 30 && data(h).phase === "overtime"; n++) h.sim.step(NONE);
    off(); expect(data(h).phase).toBe("over"); expect(roundsOf(h.sim.state)?.winner).toBe(survivor.team);
    expect(rings.length).toBeGreaterThan(0); expect(rings.every(r => r <= 4)).toBe(true); expect(errors(h)).toEqual([]);
  });

  test("compact HUD panels survive the wire; bad anchors and interactive top panels fail closed", () => {
    const panel = widgetOf("round", "panel", { title: "Frag Factory", anchor: "top", text: ["Round 1"] })!;
    expect(readWidgets(JSON.parse(JSON.stringify([panel])))[0]?.anchor).toBe("top");
    expect(widgetOf("round", "panel", { title: "Bad", anchor: "elsewhere" })).toBeNull();
    expect(widgetOf("round", "panel", { title: "Bad", anchor: "top", buttons: [{ label: "Click", command: "!go" }] })).toBeNull();
    expect(readWidgets([{ ...panel, kind: "dialog" }])).toEqual([]);
  });
});
