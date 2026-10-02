/**
 * The Dusk Lantern (Arcana, batch 4: sim/content/arcana/light.ts): a grenade that shatters into a sphere of darkness.
 * It blocks sight as smoke does, and it swallows light (sim/areas/swallow.ts): whoever stands in it is unlit under a
 * lamp, in a beam and with its own light on — exposure 0, by day too —, no light shines through it, and eyes that
 * see heat see through it. A searing light burns holes through it and wears it away.
 */
import { describe, expect, test } from "bun:test";
import { Visibility } from "../src/client/visibility";
import { areaExtent, type AreaEntity } from "../src/sim/areas/area";
import { pushAreas } from "../src/sim/areas/push";
import { inDark, lightLine, sear, swallowed } from "../src/sim/areas/swallow";
import { visibleEnemy } from "../src/sim/bot-senses";
import { AREAS, ITEMS, PROJECTILES } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { DUSK, DUSK_HOLDS } from "../src/sim/content/arcana/light";
import { SMOKE_AREA } from "../src/sim/content/areas";
import { litNow, stepLight } from "../src/sim/dark-sight";
import { canSee } from "../src/sim/perception";
import { teamSees } from "../src/sim/team-sight";
import { DAY, LANTERN, at, lightYard, throwAt, ticks, wear } from "./arcana-light-fixtures";
import { of, runTicks, setRules } from "./sim-fixtures";
import { addCloud, areas } from "./world-fixtures";

const LANTERN_ITEM = "dusk-lantern";
const DARK = "dusk";

/** A sphere of darkness put down by hand, whole (3 s old) unless told otherwise. */
const darkAt = (sim: Parameters<typeof addCloud>[0], x: number, y: number, o: Partial<Parameters<typeof addCloud>[1]> = {}): AreaEntity => addCloud(sim, { def: DARK, x, y, age: 3, item: LANTERN_ITEM, ...o });

describe("the Dusk Lantern's numbers", () => {
  test("an Arcana grenade that shatters at its first contact into 5 m of darkness for 12 s", () => {
    const item = ITEMS.get(LANTERN_ITEM);
    expect(item).toMatchObject({ name: "Dusk Lantern", category: "grenade", fire: { kind: "throw", projectile: LANTERN_ITEM } });
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    expect(PROJECTILES.get(LANTERN_ITEM)).toMatchObject({ motion: "bounce", fuse: -1, trigger: "impact", payload: { kind: "area", area: DARK } });
    const dark = AREAS.get(DARK);
    expect(dark).toMatchObject({ radius: 5, swell: 1.1, fade: 2, pool: false, swallows: { depth: 0.75 }, carve: { light: { refill: 2.5 } } });
    // Sight's rule is smoke's own; neither a bullet nor a blast carves darkness.
    expect(dark.sight).toEqual(SMOKE_AREA.sight);
    expect([dark.carve?.bullet, dark.carve?.blast]).toEqual([undefined, undefined]);
    expect(DUSK_HOLDS).toBe(12);
  });

  test("it is dense — blocking sight, swallowing light — from a third of a second after it breaks until 12 s after", () => {
    const sim = lightYard(DAY);
    const dark = darkAt(sim, 12.5, 6.5, { age: 0 });
    const dense = (age: number): boolean => {
      dark.age = age;
      return inDark(sim, 12.5, 6.5);
    };
    expect([dense(0.1), dense(0.3), dense(6), dense(DUSK_HOLDS - 0.05), dense(DUSK_HOLDS + 0.1)]).toEqual([false, true, true, true, false]);
  });
});

describe("the Dusk Lantern thrown", () => {
  test("it shatters where it lands and its darkness starts there: a sight blocker, announced as smoke is", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 6.5);
    const log = [...throwAt(sim, me, LANTERN_ITEM, 0, 8), ...runTicks(sim, ticks(1.5))];
    const started = of(log, "area");
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ def: DARK, item: LANTERN_ITEM, owner: me.id, radius: 5 });
    expect(Math.abs(started[0]!.x - 12.5)).toBeLessThan(0.6);
    expect(of(log, "smoke").map((e) => e.item)).toEqual([LANTERN_ITEM]);
    expect(sim.world.sightBlockers().map((a) => a.def)).toEqual([DARK]);
    // No bounce is heard: it broke at its first contact.
    expect(of(log, "bounce")).toEqual([]);
  });

  test("it lasts 12 s and thins away; a fourth takes the oldest's place", () => {
    const sim = lightYard(DAY);
    const dark = darkAt(sim, 12.5, 6.5, { age: 0 });
    const log = runTicks(sim, ticks(DUSK.duration) + 2);
    expect(of(log, "areaEnd")).toMatchObject([{ areaId: dark.id, def: DARK, reason: "expired" }]);
    expect(of(log, "smokeEnd")).toHaveLength(1);
    expect(DUSK.max).toBe(3);
  });

  test("it fills the space it is in and never passes a wall; a gust blows it along as it blows smoke", () => {
    const sim = lightYard(DAY);
    // Just north of the wall along y 8: the roofed strip behind it stays out of it.
    const dark = darkAt(sim, 20.5, 6.5);
    expect([inDark(sim, 20.5, 7.5), inDark(sim, 20.5, 9.5)]).toEqual([true, false]);
    const moved = pushAreas(sim, { x: 14.5, y: 6.5, z: 1.2, angle: 0, arc: 0.6, length: 8, speed: 5 });
    expect(moved).toBe(1);
    expect(dark.vx).toBeGreaterThan(1);
  });
});

describe("the darkness swallows light", () => {
  test("in it a soldier is unlit under a lamp, in a beam and with its own light on: exposure 0", () => {
    const sim = lightYard();
    const thief = at(sim, LANTERN.x + 2, LANTERN.y, 1);
    const watcher = at(sim, LANTERN.x + 8, LANTERN.y, 0, { aim: Math.PI });
    runTicks(sim, 1);
    // Under the lantern, two metres from it: lit, wholly exposed.
    expect([thief.lit, thief.exposure]).toEqual([true, 1]);
    darkAt(sim, LANTERN.x + 2, LANTERN.y);
    runTicks(sim, 1);
    expect([thief.lit, thief.exposure]).toEqual([false, 0]);
    // The watcher's beam on it, and its own light: still nothing.
    watcher.flashlight = true;
    thief.flashlight = true;
    thief.sinceShot = 0;
    stepLight(sim);
    expect([thief.lit, thief.exposure]).toEqual([false, 0]);
    // Out of it (the darkness gone), the same lights show it at once.
    for (const a of [...areas(sim)]) sim.world.remove(a, "removed");
    stepLight(sim);
    expect([thief.lit, thief.exposure]).toEqual([true, 1]);
  });

  test("by day too: whoever stands in it has an exposure of 0, everyone else 1", () => {
    const sim = lightYard(DAY);
    const inside = at(sim, 12.5, 6.5, 1);
    const outside = at(sim, 20.5, 3.5, 1);
    darkAt(sim, 12.5, 6.5);
    runTicks(sim, 1);
    expect([inside.lit, inside.exposure, outside.lit, outside.exposure]).toEqual([false, 0, false, 1]);
  });

  test("no light shines through it: a lamp's pool ends at it, and a beam's", () => {
    const sim = lightYard();
    // Three metres from the lantern, in its bright pool.
    const far = at(sim, LANTERN.x + 3, LANTERN.y, 1);
    stepLight(sim);
    expect(far.lit).toBe(true);
    // A small darkness between the two (0.9 m: the soldier stands well clear of it).
    const dark = darkAt(sim, LANTERN.x + 1.5, LANTERN.y, { radius: 0.9 });
    expect(inDark(sim, far.x, far.y)).toBe(false);
    expect(swallowed(sim, LANTERN.x, LANTERN.y, far.x, far.y)).toBe(true);
    expect(lightLine(sim, LANTERN.x, LANTERN.y, 1.8, far.x, far.y, 1.6)).toBe(false);
    stepLight(sim);
    expect([far.lit, far.exposure]).toEqual([false, 0]);
    // Round it the lamp still reaches: a soldier off to the side of it is lit.
    const side = at(sim, LANTERN.x, LANTERN.y + 3, 1);
    stepLight(sim);
    expect(side.lit).toBe(true);
    // A beam through it is swallowed as dense smoke swallows one.
    const torch = at(sim, LANTERN.x - 3, LANTERN.y, 0, { aim: 0 });
    torch.flashlight = true;
    setRules(sim, { gloom: 1 });
    sim.state.lamps = sim.state.lamps.map(() => 1);
    stepLight(sim);
    expect(far.lit).toBe(false);
    sim.world.remove(dark, "removed");
    stepLight(sim);
    expect(far.lit).toBe(true);
  });

  test("a grazing light is not swallowed: less than its depth of darkness on the way", () => {
    const sim = lightYard();
    darkAt(sim, 12.5, 6.5, { radius: 2 });
    // A chord 0.6 m long across its rim.
    const y = 6.5 + Math.sqrt(2 * 2 - 0.3 * 0.3);
    expect(swallowed(sim, 12.2, y - 1e-6 + 0, 12.8, y - 1e-6 + 0)).toBe(false);
    expect(swallowed(sim, 9, 6.5, 16, 6.5)).toBe(true);
  });
});

describe("the darkness blocks sight", () => {
  test("nobody sees into it or out of it, by eye; a team's sight and the fog of war agree", () => {
    const sim = lightYard(DAY);
    const bot = at(sim, 4.5, 6.5, 0, { isBot: true, aim: 0 });
    const hidden = at(sim, 12.5, 6.5, 1, { aim: Math.PI });
    runTicks(sim, 1);
    expect([canSee(sim, bot, hidden), visibleEnemy(sim, bot)?.id, teamSees(sim.state, 0, hidden.id)]).toEqual([true, hidden.id, true]);
    darkAt(sim, 12.5, 6.5);
    runTicks(sim, 1);
    expect([canSee(sim, bot, hidden), canSee(sim, hidden, bot), visibleEnemy(sim, bot), teamSees(sim.state, 0, hidden.id)]).toEqual([false, false, null, false]);
    const vis = new Visibility();
    vis.update(sim, bot.id);
    expect(vis.canSeeSoldier(hidden.x, hidden.y, undefined, hidden.id)).toBe(false);
    // Inside it, close together, two still make each other out (0.75 m of it and no more).
    const close = at(sim, 13.1, 6.5, 0, { aim: Math.PI });
    expect(canSee(sim, close, hidden)).toBe(true);
  });

  test("eyes that see heat see through it", () => {
    const sim = lightYard();
    const bot = at(sim, 4.5, 6.5, 0, { isBot: true, aim: 0 });
    const hidden = at(sim, 12.5, 6.5, 1, { aim: Math.PI });
    darkAt(sim, 12.5, 6.5);
    runTicks(sim, 1);
    expect(canSee(sim, bot, hidden)).toBe(false);
    wear(sim, bot, "thermal");
    runTicks(sim, 1);
    expect([hidden.lit, canSee(sim, bot, hidden), visibleEnemy(sim, bot)?.id, teamSees(sim.state, 0, hidden.id)]).toEqual([false, true, hidden.id, true]);
  });
});

describe("a searing light burns the darkness away", () => {
  test("it burns a hole where it stands — what is in the hole is in no darkness — and the hole closes again", () => {
    const sim = lightYard();
    const dark = darkAt(sim, 12.5, 6.5);
    const body = at(sim, 14.5, 6.5, 1);
    stepLight(sim);
    expect(inDark(sim, body.x, body.y)).toBe(true);
    const n = sear(sim, { x: 14.5, y: 6.5, radius: 1.5, power: 0, carve: true, item: LANTERN_ITEM, owner: -1 });
    // (No power: nothing at all.)
    expect([n, dark.carves.length]).toEqual([0, 0]);
    const seen: string[] = [];
    sim.events.on("sear", (e) => seen.push(`sear ${e.areaId} ${e.def} ${e.x} ${e.y} ${e.radius} ${e.owner}`));
    // No bullet or blast makes it: nothing says `smokeCarve`.
    sim.events.on("smokeCarve", () => seen.push("smokeCarve"));
    sear(sim, { x: 14.5, y: 6.5, radius: 1.5, power: 1e-6, carve: true, item: LANTERN_ITEM, owner: body.id });
    expect(dark.carves).toEqual([{ ax: 14.5, ay: 6.5, bx: 14.5, by: 6.5, radius: 1.5, at: 3, refill: 2.5 }]);
    expect(seen).toEqual([`sear ${dark.id} ${DARK} 14.5 6.5 1.5 ${body.id}`]);
    expect([inDark(sim, body.x, body.y), inDark(sim, 11, 6.5)]).toEqual([false, true]);
    // In the hole its own light shows it again.
    body.flashlight = true;
    stepLight(sim);
    expect(litNow(sim, body)).toBe(true);
    expect([body.lit, body.exposure]).toEqual([true, 1]);
    runTicks(sim, ticks(2.6));
    expect(dark.carves).toHaveLength(0);
    expect([inDark(sim, body.x, body.y), body.lit, body.exposure]).toEqual([true, false, 0]);
  });

  test("it wears it away: the darkness shrinks, and is gone once an eighth of it is left", () => {
    const sim = lightYard(DAY);
    const dark = darkAt(sim, 12.5, 6.5);
    const extent = { radius: 0, density: 0 };
    const ends: { areaId: number; def: string; reason: string; tick: number }[] = [];
    sim.events.on("areaEnd", (e) => ends.push({ areaId: e.areaId, def: e.def, reason: e.reason, tick: sim.state.tick }));
    runTicks(sim, ticks(3), (i) => {
      sear(sim, { x: 12.5, y: 6.5, radius: 1.6, power: 1, carve: false, item: LANTERN_ITEM, owner: -1 });
      if (i === ticks(0.5)) {
        // Half a second of it: smaller, and still dark at its heart.
        expect(dark.strength).toBeLessThan(0.85);
        expect(areaExtent(dark, extent).radius).toBeLessThan(4.7);
        expect(dark.radius).toBeCloseTo(5 * Math.sqrt(dark.strength), 9);
        expect(inDark(sim, 12.5, 6.5)).toBe(true);
      }
      return new Map();
    });
    expect(ends).toMatchObject([{ areaId: dark.id, def: DARK, reason: "burnt" }]);
    // A sear the size of a column of sunlight, standing at its heart, is the end of it in a second and a half.
    expect(ends[0]!.tick).toBeGreaterThan(ticks(1.2));
    expect(ends[0]!.tick).toBeLessThan(ticks(2));
    expect(sim.world.sightBlockers()).toHaveLength(0);
  });

  test("past a wall it burns nothing", () => {
    const sim = lightYard(DAY);
    const dark = darkAt(sim, 20.5, 6.5);
    // Under the roofed strip, behind the wall: within its disc, not in its flood.
    expect(sear(sim, { x: 20.5, y: 9.5, radius: 1.6, power: 1, carve: true, item: LANTERN_ITEM, owner: -1 })).toBe(0);
    expect([dark.strength, dark.carves.length]).toEqual([1, 0]);
  });
});
