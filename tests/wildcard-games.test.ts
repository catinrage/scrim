/** Wildcard's games with rules of their own (examples/wildcard/games.ts, potato.ts): each rule as it is played, and a
 * full 8v8 round of each with bots that play it — inside the script's work budget. */
import { afterEach, describe, expect, test } from "bun:test";
import { CARDS } from "../examples/wildcard/catalogue";
import { customGameScripts } from "../src/custom-games/catalog";
import { BUTTON } from "../src/sim/command";
import { regionsOf } from "../src/sim/map-regions";
import type { ReplayRecipe } from "../src/sim/replay";
import { roundsOf } from "../src/sim/rounds/state";
import type { Soldier } from "../src/sim/state";
import { cmd } from "./sim-fixtures";
import { hostedMatch, NONE, run, source, type Hosted } from "./script-host-fixtures";

const RECIPE: ReplayRecipe = { mode: "wildcard", map: "wildcard", seed: 241, bots: [8, 8], options: { rules: { botsAi: false }, modeOptions: { overTime: .25 } } };
const BOTS: ReplayRecipe = { ...RECIPE, options: { ...RECIPE.options, rules: { botsAi: true } } };
const NEW = ["arms-race", "king-of-the-hill", "kingpin", "bloodlust", "phantoms", "roulette", "jailbreak", "one-chamber", "hot-potato", "turncoat"] as const;
const hosts: Hosted[] = [];
afterEach(() => { for (const h of hosts.splice(0)) h.host.close(); });
const data = (h: Hosted) => h.sim.state.scripts!.bags.wildcard!.data;
const mine = (h: Hosted, s: Soldier) => h.sim.state.scripts!.bags.wildcard!.soldiers[String(s.id)] ?? {};
const errors = (h: Hosted) => h.reports.filter(r => r.level === "error");
const control = source("test-control", `import {command,player} from 'scrim';command('test.killBy',(_,[v,k])=>{player(Number(v))?.kill(Number(k))});`);
const team = (h: Hosted, t: number) => h.sim.state.soldiers.filter(s => s.team === t && s.alive);
const center = (h: Hosted, id: string) => regionsOf(h.sim.map.data, "callout").find(r => r.name === `Wildcard:${id}`)!;
const others = (s: Soldier) => s.items.filter(i => i.def !== "knife").map(i => i.def);
const killBy = (h: Hosted, victim: Soldier, killer: Soldier) => { h.host.runCommand("test.killBy", [String(victim.id), String(killer.id)]); run(h.sim, 1); };

/** A match dealt game `id`, in its countdown (or, `live`, just after it). */
async function dealt(id: string, recipe = RECIPE, live = true) {
  const h = await hostedMatch(recipe, [...customGameScripts("wildcard"), control]); hosts.push(h);
  h.host.runCommand("wc.next", [id]); h.host.runCommand("wc.skip", []); run(h.sim, 20);
  expect(data(h)).toMatchObject({ card: id, phase: "prepare" });
  if (live) { run(h.sim, 64 * 4 + 16); expect(data(h).phase).toBe("live"); }
  expect(errors(h)).toEqual([]);
  return h;
}

describe("Wildcard's new games", () => {
  test("ten more cards, each with its own arena and a kit the game has", () => {
    expect(CARDS).toHaveLength(22);
    expect(new Set(CARDS.map(c => c.id)).size).toBe(22);
    for (const id of NEW) expect(CARDS.some(c => c.id === id), id).toBe(true);
  });

  test("Arms Race trades a killer's gun up the ladder", async () => {
    const h = await dealt("arms-race"), [a] = team(h, 0), [b, c] = team(h, 1);
    expect(others(a!)).toEqual(["glock-18"]);
    killBy(h, b!, a!); expect(others(a!)).toEqual(["mp9"]);
    killBy(h, c!, a!); expect(others(a!)).toEqual(["nova"]);
    expect(a!.items.find(i => i.uid === a!.hand)?.def).toBe("nova"); expect(errors(h)).toEqual([]);
  });

  test("King of the Hill: twelve seconds alone on the hill takes the round", async () => {
    const h = await dealt("king-of-the-hill"), hill = center(h, "king-of-the-hill"), [a] = team(h, 0);
    h.sim.dispatch({ type: "teleport", id: a!.id, x: hill.x, y: hill.y });
    for (let n = 0; n < 64 * 13 && data(h).phase === "live"; n++) h.sim.step(NONE);
    expect(roundsOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0, reason: "hill" }); expect(errors(h)).toEqual([]);
  });

  test("Kingpin crowns one of each side, and dropping one ends the round; the next deal sizes it back", async () => {
    const h = await hostedMatch(RECIPE, [...customGameScripts("wildcard"), control]); hosts.push(h);
    h.host.runCommand("wc.next", ["kingpin"]); h.host.runCommand("wc.skip", []); run(h.sim, 20);
    const kings = (data(h).kingpins as number[]).map(id => h.sim.soldier(id)!);
    expect(kings.map(k => k.team).sort()).toEqual([0, 1]);
    for (const k of kings) { expect(others(k)).toEqual(["negev"]); expect(k.hp).toBe(350); expect(k.radius).toBeGreaterThan(.3); }
    run(h.sim, 64 * 4 + 16);
    killBy(h, kings[1]!, team(h, kings[0]!.team)[0]!);
    expect(roundsOf(h.sim.state)).toMatchObject({ phase: "over", winner: kings[0]!.team, reason: "kingpin" });
    h.host.runCommand("wc.next", ["boomtown"]); run(h.sim, 64 * 5);
    for (const k of kings) expect(k.radius).toBeCloseTo(.3, 5);
    expect(errors(h)).toEqual([]);
  });

  test("Bloodlust drains everyone to no less than 1 HP, and a hit heals its shooter", async () => {
    const h = await dealt("bloodlust"), [a] = team(h, 0), [b] = team(h, 1);
    run(h.sim, 64 * 5);
    expect(a!.hp).toBeLessThan(110); expect(a!.hp).toBeGreaterThan(90);
    const before = a!.hp;
    a!.isBot = false;
    h.sim.dispatch({ type: "teleport", id: a!.id, x: b!.x - 3, y: b!.y });
    h.sim.step(new Map([[a!.id, cmd({ aimAngle: 0, aimDist: 3, buttons: BUTTON.Fire })]]));
    expect(b!.hp).toBeLessThan(before); expect(a!.hp).toBeGreaterThan(before - 1);
    run(h.sim, 64 * 40); expect(team(h, 0).every(s => s.hp >= 1)).toBe(true); expect(errors(h)).toEqual([]);
  });

  test("Phantoms play in the fog, cloaked beyond 5 m; a shot gives its shooter away a moment", async () => {
    const h = await dealt("phantoms"), [a] = team(h, 0);
    expect(h.sim.rules.fogOfWar).toBe(true); run(h.sim, 2);
    expect(h.sim.state.soldiers.every(s => s.cloak === 5)).toBe(true);
    a!.isBot = false;
    h.sim.step(new Map([[a!.id, cmd({ aimAngle: 0, aimDist: 5, buttons: BUTTON.Fire })]])); run(h.sim, 16);
    expect(a!.cloak).toBe(0);
    run(h.sim, 96); expect(a!.cloak).toBe(5);
    h.host.runCommand("wc.next", ["boomtown"]); h.host.runCommand("wc.skip", []); run(h.sim, 20);
    expect(h.sim.rules.fogOfWar).toBe(false); expect(h.sim.state.soldiers.every(s => s.cloak === 0)).toBe(true); expect(errors(h)).toEqual([]);
  });

  test("Roulette deals everyone the same wheel weapon, then spins it", async () => {
    const h = await dealt("roulette"), first = String(data(h).spin);
    for (const s of h.sim.state.soldiers) expect(others(s)).toEqual([first]);
    run(h.sim, 64 * 8 + 16);
    const next = String(data(h).spin); expect(next).not.toBe(first);
    for (const s of h.sim.state.soldiers) expect(others(s)).toEqual([next]);
    expect(String((data(h).deal as { note: string }).note)).toMatch(/next spin in \d s/); expect(errors(h)).toEqual([]);
  });

  test("Jailbreak: a kill breaks the killer's longest-held teammate out, back on its pad", async () => {
    const h = await dealt("jailbreak"), [a, c] = team(h, 0), [b] = team(h, 1);
    const pad = { x: a!.x, y: a!.y };
    h.host.runCommand("test.killBy", [String(a!.id), "-1"]); run(h.sim, 1);
    expect(a!.alive).toBe(false); expect(data(h).jail).toEqual([a!.id]);
    h.sim.dispatch({ type: "teleport", id: c!.id, x: pad.x, y: pad.y + 6 });
    killBy(h, b!, c!);
    expect(a!.alive).toBe(true); expect(Math.hypot(a!.x - pad.x, a!.y - pad.y)).toBeLessThan(.5);
    expect(others(a!)).toEqual(["m4a1s"]); expect(data(h).jail).toEqual([b!.id]); expect(errors(h)).toEqual([]);
  });

  test("One in the Chamber loads one round with none spare; a kill loads one more", async () => {
    const h = await dealt("one-chamber"), [a] = team(h, 0), [b] = team(h, 1);
    expect(h.sim.rules.infiniteAmmo).toBe(false);
    for (const s of h.sim.state.soldiers) expect(s.items.find(i => i.def === "deagle")).toMatchObject({ mag: 1 });
    killBy(h, b!, a!); expect(a!.items.find(i => i.def === "deagle")).toMatchObject({ mag: 2 });
    h.host.runCommand("wc.next", ["boomtown"]); h.host.runCommand("wc.skip", []); run(h.sim, 20);
    expect(h.sim.rules.infiniteAmmo).toBe(true); expect(errors(h)).toEqual([]);
  });

  test("Hot Potato: a stab hands the bomb over and hurts nobody; a fuse that runs out blows its carrier up", async () => {
    const h = await dealt("hot-potato"); run(h.sim, 16);
    const bombs = () => data(h).bombs as { holder: number; fuse: number }[];
    expect(bombs().map(b => h.sim.soldier(b.holder)!.team).sort()).toEqual([0, 1]);
    const carrier = h.sim.soldier(bombs()[0]!.holder)!, prey = team(h, 1 - carrier.team).find(s => !bombs().some(b => b.holder === s.id))!;
    carrier.isBot = false;
    h.sim.dispatch({ type: "teleport", id: prey.id, x: carrier.x + .9, y: carrier.y });
    for (let n = 0; n < 40 && bombs()[0]!.holder === carrier.id; n++) h.sim.step(new Map([[carrier.id, cmd({ aimAngle: 0, aimDist: 1, buttons: n % 8 < 4 ? BUTTON.Fire : 0 })]]));
    expect(bombs()[0]!.holder).toBe(prey.id); expect(prey.hp).toBe(100);
    const blown = h.sim.soldier(bombs()[1]!.holder)!;
    for (let n = 0; n < 64 * 9 && blown.alive; n++) h.sim.step(NONE);
    expect(blown.alive).toBe(false); run(h.sim, 20);
    expect(bombs().every(b => h.sim.soldier(b.holder)?.alive)).toBe(true); expect(errors(h)).toEqual([]);
  });

  test("Turncoat: the killed get up on the killer's side, and go home for the next game", async () => {
    const h = await dealt("turncoat"), [a] = team(h, 0), [b] = team(h, 1);
    const fell = { x: b!.x, y: b!.y };
    killBy(h, b!, a!);
    expect(b!).toMatchObject({ alive: true, team: 0 }); expect(Math.hypot(b!.x - fell.x, b!.y - fell.y)).toBeLessThan(.5);
    expect(others(b!)).toEqual(["ak47"]);
    h.host.runCommand("wc.next", ["boomtown"]); h.host.runCommand("wc.skip", []); run(h.sim, 20);
    expect(b!.team).toBe(1); expect(team(h, 0)).toHaveLength(8); expect(team(h, 1)).toHaveLength(8); expect(errors(h)).toEqual([]);
  });

  /** What shows a game was played by its own rules, read as the round goes (every quarter-second). */
  const PLAYED: Record<(typeof NEW)[number], (h: Hosted, seen: Set<string>) => void> = {
    "arms-race": (h, seen) => { if (h.sim.state.soldiers.some(s => others(s).some(i => i !== "glock-18"))) seen.add("upgraded"); },
    "king-of-the-hill": (h, seen) => { const c = center(h, "king-of-the-hill"); if (h.sim.state.soldiers.some(s => s.alive && Math.hypot(s.x - c.x, s.y - c.y) < 3.5)) seen.add("on the hill"); },
    kingpin: (h, seen) => { if ((data(h).kingpins as number[]).length === 2) seen.add("crowned"); },
    bloodlust: (h, seen) => { if (h.sim.state.soldiers.some(s => s.alive && s.hp < 125)) seen.add("bleeding"); },
    phantoms: (h, seen) => { if (h.sim.state.soldiers.some(s => s.alive && s.cloak === 5)) seen.add("cloaked"); },
    roulette: (h, seen) => { if (h.sim.state.soldiers.some(s => s.alive && others(s).length === 1)) seen.add("wheel"); },
    jailbreak: (h, seen) => { if ((data(h).jail as number[] | undefined)?.length) seen.add("jailed"); },
    "one-chamber": (h, seen) => { if (h.sim.state.soldiers.some(s => s.items.some(i => i.def === "deagle" && i.mag === 0))) seen.add("spent"); },
    "hot-potato": (h, seen) => { for (const b of data(h).bombs as { holder: number; from: number }[]) if (b.from >= 0) seen.add("passed"); },
    turncoat: (h, seen) => { if (h.sim.state.soldiers.some(s => mine(h, s).home !== undefined)) seen.add("turned"); },
  };

  test.each([...NEW])("%s: a full 8v8 round of bots plays it inside the script's work budget", async id => {
    const h = await dealt(id, BOTS);
    let deaths = 0; const off = h.sim.events.on("death", () => deaths++), seen = new Set<string>();
    for (let n = 0; n < 64 * 30 && data(h).phase !== "over"; n++) { h.sim.step(NONE); if (n % 16 === 0) PLAYED[id](h, seen); }
    off();
    expect(errors(h)).toEqual([]);
    expect(deaths).toBeGreaterThan(id === "hot-potato" ? 1 : 4);
    expect(seen.size, `${id} was played by its rules`).toBe(1);
  }, 30_000);
});
