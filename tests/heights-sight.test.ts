/**
 * The heights round, client half (lead; docs/tracks/heights.md): what the
 * player sees follows the sim's one 2.5D line rule.
 *
 * - Soldiers (bodies, corpses, name tags, radar blips, awnings, the pings of
 *   their shots) are seen by `Visibility.canSeeSoldier`, which is the bots'
 *   own `soldiersSee` — eye to eye, mutual — so whoever can see and shoot
 *   the player over a low wall is drawn.
 * - Everything else is seen at its own height: `canSee(x, y, z)` is
 *   `lineOfSight` from the eye (EYE_HEIGHT) to z; the effects ask it for
 *   muzzle flashes and tracers at chest height, grenades at theirs, sparks at
 *   the impact's.
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { Visibility } from "../src/client/visibility";
import { GLOW_KIND } from "../src/client/particles";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { EYE_SIGHT_MAX } from "../src/render/occlusion-layout";
import { lineOfSight, soldiersSee } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SmokeCloud } from "../src/sim/state";
import { AIM_HEIGHT, EYE_HEIGHT } from "../src/sim/types";
import { UiEvents } from "../src/ui/ui-events";
import { harness, kinds } from "./effects-fixtures";

const DUST = parseMap(DUST_YARD);

/** The low wall of the user's night report: tiles x 18–20, y 18 (0.95 m), open earth either side. */
export const WALL = { x0: 18, x1: 21, y0: 18, y1: 19 } as const;
/** The player just south of it and Viper about 2 m behind its far side (the `heights-wall` scenario). */
export const SOUTH = { x: 19.4, y: 19.75 } as const;
export const NORTH = { x: 20.6, y: 15.9 } as const;

/** A Dust Yard sim with the local player at `at` and fog of war on; the eye is the player's. */
function sighted(at: { x: number; y: number }, smokes: SmokeCloud[] = []): { sim: Sim; v: Visibility; me: number; bot: number } {
  const sim = new Sim(DUST, { seed: 5, rules: { botsAi: false } });
  const me = sim.addSoldier({ name: "me", team: 0 });
  const bot = sim.addSoldier({ name: "Viper", team: 1, isBot: true });
  me.x = at.x;
  me.y = at.y;
  sim.state.smokes.push(...smokes);
  const v = new Visibility();
  v.update(sim, me.id, { ...DEFAULT_SETTINGS, fogOfWar: true });
  return { sim, v, me: me.id, bot: bot.id };
}

const cloud = (x: number, y: number): SmokeCloud => ({ id: 9, x, y, age: 6, duration: 16.25, radius: 3.5, carves: [] });

describe("soldiers are seen eye to eye, as they see the player", () => {
  test("canSeeSoldier is the bots' soldiersSee, and mutual, all over Dust Yard (with and without smoke)", () => {
    const rng = new Rng(11);
    const map = new Sim(DUST).map;
    let checked = 0;
    let seenOverLow = 0;
    for (let k = 0; k < 120; k++) {
      const ex = rng.range(1.5, map.w - 1.5);
      const ey = rng.range(1.5, map.h - 1.5);
      if (map.isSolid(Math.floor(ex), Math.floor(ey))) continue;
      const smokes = k % 3 === 0 ? [cloud(ex + rng.range(-6, 6), ey + rng.range(-4, 4))] : [];
      const { v } = sighted({ x: ex, y: ey }, smokes);
      for (let j = 0; j < 80; j++) {
        const x = ex + rng.range(-30, 30);
        const y = ey + rng.range(-20, 20);
        if (map.isSolid(Math.floor(x), Math.floor(y))) continue;
        const within = Math.hypot(x - ex, y - ey) <= EYE_SIGHT_MAX;
        const theirs = within && soldiersSee(map, smokes, x, y, ex, ey);
        expect(v.canSeeSoldier(x, y)).toBe(within && soldiersSee(map, smokes, ex, ey, x, y));
        expect(v.canSeeSoldier(x, y)).toBe(theirs);
        if (theirs && !lineOfSight(map, smokes, ex, ey, x, y)) seenOverLow++;
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(2500);
    // Some of those pairs see each other only over low solids (the floor-to-floor rule said no).
    expect(seenOverLow).toBeGreaterThan(20);
  });

  test("across the low wall of the night report the player sees Viper, who sees and engages the player", () => {
    const { sim, v, me, bot } = sighted(SOUTH);
    const viper = sim.soldier(bot)!;
    viper.x = NORTH.x;
    viper.y = NORTH.y;
    viper.aim = Math.atan2(SOUTH.y - NORTH.y, SOUTH.x - NORTH.x);
    expect(v.canSeeSoldier(viper.x, viper.y)).toBe(true);
    // The floor at his feet is in the wall's shadow from the eye; his eyes are not.
    expect(v.canSee(viper.x, viper.y)).toBe(false);
    expect(v.canSee(viper.x, viper.y, EYE_HEIGHT)).toBe(true);
    sim.rules.botsAi = true;
    let engaged = false;
    for (let i = 0; i < 64 && !engaged; i++) {
      sim.step(new Map());
      engaged = viper.bot?.mode === "engage" && viper.bot.targetId === me;
    }
    expect(engaged).toBe(true);
  });

  test("a wall hides a soldier both ways; so does dense smoke", () => {
    // The tall building south-west of the wall (x 13–17, y 22–24): the player north of it, a soldier south.
    const { v } = sighted({ x: 15.5, y: 20.5 });
    expect(v.canSeeSoldier(15.5, 25.5)).toBe(false);
    const smoked = sighted(SOUTH, [cloud(20, 17.5)]).v;
    expect(smoked.canSeeSoldier(NORTH.x, NORTH.y)).toBe(false);
  });

  test("with fog of war off, or no local soldier, every soldier is seen", () => {
    const { sim, v, me } = sighted({ x: 15.5, y: 20.5 });
    v.update(sim, me, { ...DEFAULT_SETTINGS, fogOfWar: false });
    expect(v.canSeeSoldier(15.5, 25.5)).toBe(true);
    v.update(sim, 9999, { ...DEFAULT_SETTINGS, fogOfWar: true });
    expect(v.canSeeSoldier(15.5, 25.5)).toBe(true);
  });
});

describe("everything else is seen at its own height", () => {
  test("canSee(x, y, z) is lineOfSight from the eye to that height", () => {
    const rng = new Rng(4);
    const { sim, v } = sighted(SOUTH);
    const map = sim.map;
    for (let k = 0; k < 3000; k++) {
      const x = SOUTH.x + rng.range(-12, 12);
      const y = SOUTH.y + rng.range(-9, 9);
      const z = [0, 0.95, AIM_HEIGHT, EYE_HEIGHT, 2.5][k % 5]!;
      expect(v.canSee(x, y, z)).toBe(lineOfSight(map, [], SOUTH.x, SOUTH.y, x, y, EYE_HEIGHT, z));
    }
  });

  test("behind the low wall: the floor at its foot is hidden, a muzzle over it is seen, the floor further back is seen again", () => {
    const { v } = sighted(SOUTH);
    // Due north of the eye: the wall's far edge is 1.75 m away, its shadow on the floor ends 1.75 × 1.6 / 0.65 ≈ 4.3 m away.
    expect(v.canSee(SOUTH.x, 17.5)).toBe(false);
    expect(v.canSee(SOUTH.x, 16)).toBe(false);
    expect(v.canSee(SOUTH.x, 17.5, AIM_HEIGHT)).toBe(true);
    expect(v.canSee(SOUTH.x, 15.2)).toBe(true);
    expect(v.canSee(SOUTH.x, 13.5)).toBe(true);
    // Its top is seen all the way across.
    expect(v.canSee(SOUTH.x, 18.1, 0.95)).toBe(true);
  });

  test("an enemy firing over the low wall: his muzzle flash and tracer are drawn; behind a wall they are not", () => {
    const h = harness({ map: DUST_YARD, fog: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    me.x = SOUTH.x;
    me.y = SOUTH.y;
    them.x = NORTH.x;
    them.y = NORTH.y;
    h.tick();
    const angle = Math.atan2(SOUTH.y - NORTH.y, SOUTH.x - NORTH.x);
    h.emit("shot", { soldierId: them.id, weapon: "carbine", x: them.x + Math.cos(angle) * 0.7, y: them.y + Math.sin(angle) * 0.7, z: AIM_HEIGHT, angle, burst: 0, mag: 20 });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Star)).toBe(1);
    h.emit("bullet", { soldierId: them.id, weapon: "carbine", x0: them.x, y0: them.y, x1: me.x, y1: me.y, z: AIM_HEIGHT, tracer: true, end: "body" });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Tracer)).toBe(1);
    // Behind the tall building south-west of the wall: unseen.
    them.x = 15.5;
    them.y = 25.5;
    me.x = 15.5;
    me.y = 20.5;
    h.tick();
    const hidden = h.ctx.glow.count;
    h.emit("shot", { soldierId: them.id, weapon: "carbine", x: them.x, y: them.y - 0.7, z: AIM_HEIGHT, angle: -Math.PI / 2, burst: 0, mag: 20 });
    expect(h.ctx.glow.count).toBe(hidden);
  });

  test("sound pings: Viper's shots over the low wall ring no ping (he is seen); a blast at the wall's far foot does", () => {
    const { sim, v, me, bot } = sighted(SOUTH);
    const viper = sim.soldier(bot)!;
    viper.x = NORTH.x;
    viper.y = NORTH.y;
    const ui = new UiEvents(sim, {
      localId: me,
      soundPings: true,
      ear: () => ({ x: SOUTH.x, y: SOUTH.y }),
      canSee: (x, y, z) => v.canSee(x, y, z),
      canSeeSoldier: (x, y) => v.canSeeSoldier(x, y),
    });
    sim.events.emit("shot", { soldierId: bot, weapon: "carbine", x: viper.x, y: viper.y + 0.7, z: AIM_HEIGHT, angle: Math.PI / 2, burst: 0, mag: 20 });
    expect(ui.pings).toHaveLength(0);
    sim.events.emit("explode", { grenadeId: 1, ownerId: bot, x: SOUTH.x, y: 17.7, z: 0.06, radius: 4.5 });
    expect(ui.pings).toHaveLength(1);
    // The same blast on the wall's top is seen: no ping.
    sim.events.emit("explode", { grenadeId: 2, ownerId: bot, x: SOUTH.x, y: 18.5, z: 1.01, radius: 4.5 });
    expect(ui.pings).toHaveLength(1);
  });
});
