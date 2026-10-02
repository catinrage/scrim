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
 * - The fog of war's eye row (occlusion row 0, CPU reference client/sight.ts)
 *   is a light's row from eye height: behind a low run the floor is hidden
 *   only in its geometric dead zone (far · 1.6 / (1.6 − h)) and seen beyond,
 *   and anything at chest height or above is seen — as canSee says.
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { canSeePoint, eyeRow, rowSees, rowSeesAt, shadowEnd, SIGHT_EPS, sightAlong } from "../src/client/sight";
import { Visibility } from "../src/client/visibility";
import { GLOW_KIND } from "../src/client/particles";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { LIGHTING } from "../src/render/glsl/lighting";
import { EYE_SIGHT_MAX, OCC_ANGLES } from "../src/render/occlusion-layout";
import { lineOfSight, soldiersSee } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SmokeCloud } from "../src/sim/state";
import { AIM_HEIGHT, EYE_HEIGHT } from "../src/sim/types";
import { UiEvents } from "../src/ui/ui-events";
import { harness, kinds } from "./effects-fixtures";
import { addCloud, clouds } from "./world-fixtures";
import { setRules } from "./sim-fixtures";

const DUST = parseMap(DUST_YARD);

/**
 * The low wall of the user's night report is tiles x 18–20, y 18 (0.95 m), open earth either side: the player just
 * south of it and Viper about 2 m behind its far side (the `heights-wall` scenario).
 */
const SOUTH = { x: 19.4, y: 19.75 } as const;
const NORTH = { x: 20.6, y: 15.9 } as const;

/** A Dust Yard sim with the local player at `at` and fog of war on; the eye is the player's. */
function sighted(at: { x: number; y: number }, smokes: SmokeCloud[] = []): { sim: Sim; v: Visibility; me: number; bot: number } {
  const sim = new Sim(DUST, { seed: 5, rules: { botsAi: false } });
  const me = sim.addSoldier({ name: "me", team: 0 });
  const bot = sim.addSoldier({ name: "Viper", team: 1, isBot: true });
  me.x = at.x;
  me.y = at.y;
  for (const c of smokes) addCloud(sim, c);
  const v = new Visibility();
  v.update(sim, me.id);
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
      const placed = k % 3 === 0 ? [cloud(ex + rng.range(-6, 6), ey + rng.range(-4, 4))] : [];
      const { v, sim } = sighted({ x: ex, y: ey }, placed);
      // The clouds as the world has them: flooded (never past a wall), what the eye and the bots both read.
      const smokes = clouds(sim);
      for (let j = 0; j < 80; j++) {
        const x = ex + rng.range(-24, 24);
        const y = ey + rng.range(-16, 16);
        if (map.isSolid(Math.floor(x), Math.floor(y))) continue;
        // On its screen (the match's rule: sim/perception/screen.ts) and within its sight.
        const within = Math.hypot(x - ex, y - ey) <= EYE_SIGHT_MAX && Math.abs(x - v.view!.x) <= v.view!.halfWidth && Math.abs(y - v.view!.y) <= v.view!.halfHeight;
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
    setRules(sim, { botsAi: true });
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
    setRules(sim, { fogOfWar: false });
    v.update(sim, me);
    expect(v.canSeeSoldier(15.5, 25.5)).toBe(true);
    setRules(sim, { fogOfWar: true });
    v.update(sim, 9999);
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

describe("the fog of war's eye row is a light's row from eye height", () => {
  const map = new Sim(DUST).map;

  test("behind the low wall of the night report the floor is hidden only in its dead zone, as canSee says", () => {
    const r = sightAlong(map, SOUTH.x, SOUTH.y, 0, -1, []);
    expect(r.near).toBeCloseTo(0.75, 6);
    expect(r.far).toBeCloseTo(1.75, 6);
    expect(r.height).toBeCloseTo(0.95, 5);
    const end = shadowEnd(r, EYE_HEIGHT);
    expect(end).toBeCloseTo((1.75 * EYE_HEIGHT) / (EYE_HEIGHT - r.height), 4);
    const { v } = sighted(SOUTH);
    let behind = 0;
    for (let d = 0.2; d < 6.5; d += 0.05) {
      if (Math.abs(d - end) < 0.02 || (d > 0.7 && d < 1.8)) continue;
      const row = rowSees(r, d, EYE_HEIGHT, 0);
      expect(row).toBe(d < 0.75 || d > end);
      expect(row).toBe(v.canSee(SOUTH.x, SOUTH.y - d));
      if (row && d > end) behind++;
      // Chest height and above: seen all along, as the line rule says.
      expect(rowSees(r, d, EYE_HEIGHT, AIM_HEIGHT)).toBe(true);
      expect(v.canSee(SOUTH.x, SOUTH.y - d, AIM_HEIGHT)).toBe(true);
    }
    expect(behind).toBeGreaterThan(20);
  });

  test("round every low solid on Dust Yard the row, read as the shader reads it, is the line rule from the eye but on edges", () => {
    const rng = new Rng(17);
    const lows: [number, number][] = [];
    for (let ty = 0; ty < map.h; ty++) for (let tx = 0; tx < map.w; tx++) if (map.heightAt(tx, ty) > 0 && map.heightAt(tx, ty) < 1) lows.push([tx, ty]);
    let checked = 0;
    let disagree = 0;
    let overLow = 0;
    for (const [tx, ty] of lows) {
      // An eye on open floor 0.4–2 m from the low tile.
      const a = rng.range(-Math.PI, Math.PI);
      const k = rng.range(0.9, 2.5);
      const ex = tx + 0.5 + Math.cos(a) * k;
      const ey = ty + 0.5 + Math.sin(a) * k;
      if (map.isSolid(Math.floor(ex), Math.floor(ey))) continue;
      const row = eyeRow(map, ex, ey, [], OCC_ANGLES);
      for (let j = 0; j < 80; j++) {
        const b = a + Math.PI + rng.range(-0.8, 0.8);
        const d = rng.range(0.6, 12);
        const x = ex + Math.cos(b) * d;
        const y = ey + Math.sin(b) * d;
        const top = map.heightAt(Math.floor(x), Math.floor(y));
        if (top > 1) continue;
        const z = top > 0 ? top : [0, 0, AIM_HEIGHT, EYE_HEIGHT][j % 4]!;
        const want = lineOfSight(map, [], ex, ey, x, y, EYE_HEIGHT, z);
        const got = rowSeesAt(row, Math.atan2(y - ey, x - ex), d, EYE_HEIGHT, z);
        checked++;
        if (want && !lineOfSight(map, [], ex, ey, x, y)) overLow++;
        if (want === got) continue;
        disagree++;
        // On an edge: a neighbouring texel's direction, or a small step along the ray, flips the exact verdict.
        const step = (Math.PI * 2) / OCC_ANGLES;
        const exact = (dj: number, dd: number) => canSeePoint(map, ex, ey, ex + Math.cos(b + dj * step) * dd, ey + Math.sin(b + dj * step) * dd, [], z);
        expect([-1, 1].some((dj) => exact(dj, d) !== want) || exact(0, d - SIGHT_EPS * 2) !== want || exact(0, d + SIGHT_EPS * 2) !== want).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(1500);
    expect(overLow).toBeGreaterThan(300);
    expect(disagree / checked).toBeLessThan(0.03);
  });

  test("the GPU builds row 0 from the eye's height and reads it like a light's row", () => {
    expect(OCCLUSION_FS).toContain("marchRow(uEye.xy, d, eyeSightMax(), uEye.z)");
    expect(LIGHTING).toContain("rowLight(0.0, uEye.xy, uEye.z, vec3(p, z))");
  });
});
