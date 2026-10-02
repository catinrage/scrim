/**
 * The Nightveil (Arcana, batch 4: sim/content/arcana/light.ts; the veil: sim/veil.ts): worn, never switched. Crouched
 * in the dark — out of doors on a dark night away from lights, or under a roof with no light on it — its wearer is
 * made out only within 2 m; standing up, a run, a shot or a light on it breaks it at once. It is the sight rule's
 * (sim/perception/sight.ts): a bot, a guard's meter, a team's sight and the fog of war all obey it.
 */
import { describe, expect, test } from "bun:test";
import { Visibility } from "../src/client/visibility";
import { visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { NIGHTVEIL_VEIL } from "../src/sim/content/arcana/light";
import { stepLight } from "../src/sim/dark-sight";
import { ALERT } from "../src/sim/guards/alert";
import { canSee } from "../src/sim/perception";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { stepVeils, veiledFrom, veilOf, veilReach } from "../src/sim/veil";
import { DAY, LANTERN, at, lightYard, ticks } from "./arcana-light-fixtures";
import { DEPOT_SPOTS, depot, play, put } from "./guard-fixtures";
import { arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

const VEIL = "nightveil";
const CROUCH = cmd({ buttons: BUTTON.Crouch });

/** `seconds` with soldier `s` crouched and still (everyone else idle). */
const crouched = (sim: Sim, s: Soldier, seconds: number): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, { ...CROUCH, aimAngle: s.aim }]]));

/** A wearer at (x, y) in the light yard, the veil given; and a bot of the other side `d` m west of it, looking at it. */
function pair(sim: Sim, x: number, y: number, d: number): { wearer: Soldier; bot: Soldier } {
  const wearer = at(sim, x, y, 1, { aim: Math.PI });
  sim.give(wearer.id, VEIL);
  const bot = at(sim, x - d, y, 0, { isBot: true, aim: 0 });
  return { wearer, bot };
}

/** How long the veil takes from the first tick of a crouch: down far enough, then gathered. */
const GATHER = 0.18 * NIGHTVEIL_VEIL.crouch + NIGHTVEIL_VEIL.settle + 3 * TICK_DT;

describe("the Nightveil's numbers", () => {
  test("Arcana equipment worn at the arm's slot, never switched: on from the moment it is given, its key does nothing", () => {
    const def = ITEMS.get(VEIL);
    expect(def).toMatchObject({ name: "Nightveil", category: "equipment", worn: { slot: "arm", fixed: true, passive: { veil: { within: 2 } } } });
    expect(def.tags).toContain(ARCANA_TAG);
    expect(NIGHTVEIL_VEIL).toEqual({ within: 2, crouch: 0.6, exposure: 0.3, speed: 2.2, quiet: 1.2, settle: 0.9 });
    const sim = lightYard();
    const s = at(sim, 12.5, 6.5);
    sim.give(s.id, VEIL);
    const it = s.items.find((i) => i.def === VEIL)!;
    expect([it.on, veilOf(s)?.item]).toEqual([true, VEIL]);
    // The arm's key (`Command.equip` 2): nothing.
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd(i === 0 ? { equip: 2 } : {})]]));
    expect([it.on, of(log, "toggle").length, of(log, "busy").length]).toEqual([true, 0, 0]);
    // The slot holds one thing: an hourglass takes its place.
    sim.give(s.id, "backstep-hourglass");
    expect(s.items.some((i) => i.def === VEIL)).toBe(false);
    expect(veilOf(s)).toBeNull();
  });
});

describe("the veil gathers", () => {
  test("crouched in the dark, still and quiet: whole in about a second, and said so", () => {
    const sim = lightYard();
    const { wearer } = pair(sim, 14.5, 6.5, 6);
    // Standing: nothing.
    runTicks(sim, ticks(0.5));
    expect([wearer.exposure, wearer.veil]).toEqual([0, 0]);
    // Down: it gathers, and the reach closes from the whole view to 2 m.
    crouched(sim, wearer, 0.5);
    expect(wearer.veil).toBeGreaterThan(0.2);
    expect(wearer.veil).toBeLessThan(0.6);
    expect(veilReach(wearer)).toBeCloseTo(2 / wearer.veil, 9);
    const log = crouched(sim, wearer, GATHER - 0.5);
    expect(wearer.veil).toBe(1);
    expect(veilReach(wearer)).toBe(2);
    expect(of(log, "veil")).toMatchObject([{ soldierId: wearer.id, item: VEIL, on: true, x: wearer.x, y: wearer.y }]);
    // Creeping keeps it (a crouched walk is under its speed).
    const creep = runTicks(sim, ticks(1), () => new Map([[wearer.id, cmd({ buttons: BUTTON.Crouch, moveY: 1, aimAngle: wearer.aim })]]));
    expect(wearer.veil).toBe(1);
    expect(Math.hypot(wearer.vx, wearer.vy)).toBeGreaterThan(1);
    expect(of(creep, "veil")).toEqual([]);
  });

  test("never by day in the open; under a roof with no light on it, by day too", () => {
    const sim = lightYard(DAY);
    const open = at(sim, 12.5, 6.5, 1);
    const roofed = at(sim, 20.5, 10.5, 1);
    sim.give(open.id, VEIL);
    sim.give(roofed.id, VEIL);
    runTicks(sim, ticks(GATHER), () => new Map([[open.id, CROUCH], [roofed.id, CROUCH]]));
    expect([open.exposure, open.veil, roofed.exposure, roofed.veil]).toEqual([1, 0, 1, 1]);
    // A torch on the one under the roof: broken, by day as by night.
    const torch = at(sim, 20.5, 12.5, 0, { aim: -Math.PI / 2 });
    torch.flashlight = true;
    const log = runTicks(sim, 1, () => new Map([[open.id, CROUCH], [roofed.id, CROUCH]]));
    expect(roofed.veil).toBe(0);
    expect(of(log, "veil")).toMatchObject([{ soldierId: roofed.id, on: false, why: "light" }]);
  });
});

describe("a veiled body is made out only close by", () => {
  test("a bot, its team's sight and the fog of war: not from 4 m, from under 2 m as ever", () => {
    const sim = lightYard();
    const { wearer, bot } = pair(sim, 14.5, 6.5, 4);
    runTicks(sim, 1);
    // Four metres off on the darkest night: within the dark-sight range — seen.
    expect([canSee(sim, bot, wearer), visibleEnemy(sim, bot)?.id, teamSees(sim.state, 0, wearer.id)]).toEqual([true, wearer.id, true]);
    crouched(sim, wearer, GATHER);
    expect(wearer.veil).toBe(1);
    expect([canSee(sim, bot, wearer), visibleEnemy(sim, bot), teamSees(sim.state, 0, wearer.id)]).toEqual([false, null, false]);
    expect([veiledFrom(wearer, 4, 0), veiledFrom(wearer, 1.9, 0)]).toEqual([true, false]);
    const vis = new Visibility();
    vis.update(sim, bot.id);
    expect(vis.canSeeSoldier(wearer.x, wearer.y, undefined, wearer.id)).toBe(false);
    // Its own eyes see as before.
    expect(canSee(sim, wearer, bot)).toBe(true);
    // The bot steps up to it: under two metres the veil hides nothing.
    bot.x = wearer.x - 1.9;
    crouched(sim, wearer, 2 * TICK_DT);
    expect(wearer.veil).toBe(1);
    expect([canSee(sim, bot, wearer), visibleEnemy(sim, bot)?.id, teamSees(sim.state, 0, wearer.id)]).toEqual([true, wearer.id, true]);
    vis.update(sim, bot.id);
    expect(vis.canSeeSoldier(wearer.x, wearer.y, undefined, wearer.id)).toBe(true);
  });

  test("a guard's meter: a thief it would have noticed in the dark is not noticed veiled", () => {
    /** The most the guard's meter reaches in 8 s of a thief crouched 4.5 m off, to the side of its view and out of its beam. */
    const watched = (veiled: boolean): { most: number; alert: number; veil: number } => {
      const { sim, thief, guard } = depot();
      const g = guard(DEPOT_SPOTS.watchPost);
      play(sim, 1);
      if (veiled) sim.give(thief.id, VEIL);
      put(thief, { x: DEPOT_SPOTS.watchPost.x + 4.5 * Math.cos(0.95), y: DEPOT_SPOTS.watchPost.y - 4.5 * Math.sin(0.95) }, -Math.PI / 2);
      let most = 0;
      play(
        sim,
        8,
        () => {
          most = Math.max(most, g.notice);
          return false;
        },
        () => new Map([[thief.id, { ...CROUCH, aimAngle: thief.aim }]]),
      );
      return { most, alert: g.alert, veil: thief.veil };
    };
    const bare = watched(false);
    expect(bare.most).toBeGreaterThan(0.35);
    expect(bare.alert).toBeGreaterThanOrEqual(ALERT.Suspicious);
    const veiled = watched(true);
    // (The first moments, before the veil has gathered, are all it gets.)
    expect(veiled.veil).toBe(1);
    expect(veiled.most).toBeLessThan(0.2);
    expect(veiled.alert).toBe(ALERT.Calm);
  });
});

describe("what breaks the veil", () => {
  /** A wearer whose veil is whole, in the open dark. */
  const veiled = (): { sim: Sim; wearer: Soldier; bot: Soldier } => {
    const sim = lightYard();
    const { wearer, bot } = pair(sim, 14.5, 6.5, 4);
    crouched(sim, wearer, GATHER);
    expect(wearer.veil).toBe(1);
    return { sim, wearer, bot };
  };

  test("standing up", () => {
    const { sim, wearer, bot } = veiled();
    const log = runTicks(sim, ticks(0.12), () => new Map([[wearer.id, cmd({ aimAngle: wearer.aim })]]));
    expect(wearer.veil).toBe(0);
    expect(of(log, "veil")).toMatchObject([{ soldierId: wearer.id, on: false, why: "stand" }]);
    expect(canSee(sim, bot, wearer)).toBe(true);
  });

  test("going too fast", () => {
    const { sim, wearer } = veiled();
    wearer.vx = 3;
    const seen: string[] = [];
    sim.events.on("veil", (e) => seen.push(`${e.on} ${e.why}`));
    stepVeils(sim);
    expect([wearer.veil, seen]).toEqual([0, ["false move"]]);
  });

  test("firing: gone with the shot, and back only a while after the last one", () => {
    const { sim, wearer, bot } = veiled();
    arm(sim, wearer, "sidearm");
    crouched(sim, wearer, GATHER);
    expect(wearer.veil).toBe(1);
    const log = runTicks(sim, 2, (i) => new Map([[wearer.id, cmd({ buttons: BUTTON.Crouch | (i === 0 ? BUTTON.Fire : 0), aimAngle: wearer.aim })]]));
    expect(of(log, "shot")).toHaveLength(1);
    expect(wearer.veil).toBe(0);
    expect(of(log, "veil")).toMatchObject([{ on: false, why: "shot" }]);
    // (Its flash showed it, and the bot four metres off sees it again.)
    expect(canSee(sim, bot, wearer)).toBe(true);
    crouched(sim, wearer, NIGHTVEIL_VEIL.quiet - 0.1);
    expect(wearer.veil).toBe(0);
    crouched(sim, wearer, 0.1 + NIGHTVEIL_VEIL.settle + 2 * TICK_DT);
    expect(wearer.veil).toBe(1);
  });

  test("light: a torch's beam on it, a flare near it, a lamp's pool, its own torch", () => {
    const beam = veiled();
    // (A soldier of the other side with its torch on it: a bot's own is the rules' to switch.)
    const torch = at(beam.sim, beam.wearer.x - 6, beam.wearer.y, 0, { aim: 0 });
    torch.flashlight = true;
    let log = crouched(beam.sim, beam.wearer, TICK_DT);
    expect([beam.wearer.lit, beam.wearer.veil]).toEqual([true, 0]);
    expect(of(log, "veil")).toMatchObject([{ on: false, why: "light" }]);

    const flare = veiled();
    addCloud(flare.sim, { def: "flare", x: flare.wearer.x + 2, y: flare.wearer.y + 1 });
    log = crouched(flare.sim, flare.wearer, TICK_DT);
    expect([flare.wearer.lit, flare.wearer.veil]).toEqual([true, 0]);

    const lamp = veiled();
    lamp.wearer.x = LANTERN.x + 2;
    lamp.wearer.y = LANTERN.y;
    crouched(lamp.sim, lamp.wearer, TICK_DT);
    expect([lamp.wearer.lit, lamp.wearer.veil]).toEqual([true, 0]);
    // At the dim edge of the lamp's pool it is not lit, but too exposed: no veil gathers there.
    lamp.wearer.x = LANTERN.x + 4.6 * 0.9;
    crouched(lamp.sim, lamp.wearer, GATHER);
    stepLight(lamp.sim);
    expect(lamp.wearer.lit).toBe(false);
    expect(lamp.wearer.exposure).toBeGreaterThan(NIGHTVEIL_VEIL.exposure);
    expect(lamp.wearer.veil).toBe(0);

    const own = veiled();
    own.wearer.flashlight = true;
    crouched(own.sim, own.wearer, TICK_DT);
    expect(own.wearer.veil).toBe(0);
  });
});
