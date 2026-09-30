/**
 * Heat melts the snow (the fix round): what is hot and how far it melts
 * (client/snow-melt.ts — by data: AreaDef.heat, StatusDef.heat, a burning
 * hull, every blast, every beam), and the melt model the map and the scene
 * share (render/melt-layout.ts: a patch stays bare while its heat lasts, then
 * whitens from its edge in, only while it snows; rebases keep the half floats
 * small and change nothing).
 */
import { describe, expect, test } from "bun:test";
import { beamMelt, blastMelt, HEAT, heatNow, REGROW_RATE, stepClock } from "../src/client/snow-melt";
import type { MeltStamp } from "../src/render/frame";
import { MELT_REBASE, meltBase, meltLeft, stampValue } from "../src/render/melt-layout";
import { areaExtent, spawnArea } from "../src/sim/areas/area";
import { BUTTON } from "../src/sim/command";
import { AREAS, VEHICLES } from "../src/sim/content";
import { applyStatus } from "../src/sim/damage/status";
import { WRECK } from "../src/sim/vehicles/wreck";
import { addAt, arm, cmd, hold, of, rangeSim } from "./sim-fixtures";

const N = -Math.PI / 2;
const at = (x: number, y: number) => ({ x, y, owner: -1, team: -1, item: "world", source: -1 });
const discsAt = (stamps: readonly MeltStamp[], x: number, y: number) => stamps.filter((s) => s.x === x && s.y === y && s.x2 === x && s.y2 === y);

describe("what is hot", () => {
  test("a fire's pool, a fire patch and a flare melt round themselves as big as they burn; smoke and gas do not", () => {
    const sim = rangeSim();
    const fire = spawnArea(sim, AREAS.get("fire"), at(10.5, 4.5), { age: 2 });
    spawnArea(sim, AREAS.get("fire-patch"), at(16.5, 4.5), { age: 1 });
    spawnArea(sim, AREAS.get("flare"), at(22.5, 4.5), { age: 5 });
    spawnArea(sim, AREAS.get("smoke"), at(30.5, 4.5), { age: 5 });
    spawnArea(sim, AREAS.get("gas"), at(38.5, 4.5), { age: 5 });
    const out = heatNow(sim, []);
    expect(out.map((s) => s.x)).toEqual([10.5, 16.5, 22.5]);
    expect(out[0]!.r).toBeCloseTo(areaExtent(fire).radius * AREAS.get("fire").heat!, 9);
    expect(out[0]!.r).toBeGreaterThan(2.5);
    expect(out[1]!.r).toBeGreaterThan(0.8);
    expect(out[2]!.r).toBeGreaterThan(0.8);
    expect(out.every((s) => s.melt === HEAT.area.melt)).toBe(true);
    // A fire being smothered melts less round it.
    fire.strength = 0.5;
    expect(heatNow(sim, [])[0]!.r).toBeCloseTo(areaExtent(fire).radius * AREAS.get("fire").heat! * 0.5, 9);
  });

  test("a burning soldier melts round itself while it burns; one not burning does not", () => {
    const sim = rangeSim();
    const s = addAt(sim, 12.5, 4.5, { aim: N });
    addAt(sim, 20.5, 4.5, { aim: N });
    expect(heatNow(sim, [])).toEqual([]);
    applyStatus(sim, s, "burning", 1, { source: "test", by: -1, fromX: 12, fromY: 4 });
    expect(heatNow(sim, [])).toEqual([{ x: 12.5, y: 4.5, x2: 12.5, y2: 4.5, r: 0.9, melt: HEAT.status.melt }]);
  });

  test("a wreck melts round its hull while it burns, not once it only smoulders", () => {
    const sim = rangeSim();
    const def = VEHICLES.all[0]!;
    const w = sim.world.spawn(WRECK, { x: 20, y: 4.5, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, def: def.id, age: 1 });
    const [s] = discsAt(heatNow(sim, []), 20, 4.5);
    expect(s!.r).toBeGreaterThan(Math.hypot(def.hull.length, def.hull.width) / 2);
    w.age = def.wreck.burn + 1;
    expect(heatNow(sim, [])).toEqual([]);
  });

  test("a blast melts a round patch its size's share, grown over a moment; one high in the air melts nothing", () => {
    const he = { x: 8, y: 6, z: 0.1, radius: 4.5 };
    const full = blastMelt(he)!;
    expect(full.r).toBeGreaterThan(2.4);
    expect(full.r).toBeLessThanOrEqual(HEAT.blast.max);
    expect(blastMelt(he, 0.5)!.r).toBeCloseTo(full.r / 2, 9);
    expect(blastMelt({ ...he, radius: 40 })!.r).toBeLessThanOrEqual(HEAT.blast.max);
    expect(blastMelt({ ...he, z: 5 })).toBeNull();
  });

  test("the laser's beam melts a thin strip under its whole stretch and a wider spot where it strikes the wall", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5, { aim: N });
    arm(sim, s, "laser-rifle");
    s.drawTimer = 0;
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire, aimAngle: N, aimDist: 3 }), 0.1);
    const beams = of(log, "beam");
    expect(beams.length).toBeGreaterThan(3);
    const out: MeltStamp[] = [];
    beamMelt(beams[0]!, out);
    const [strip, spot] = out;
    // From the muzzle to the north wall's face (y 1), a finger's width either side; the spot there, wider.
    expect(strip!.r).toBe(HEAT.beam.strip);
    expect(Math.hypot(strip!.x - s.x, strip!.y - s.y)).toBeLessThan(1.2);
    expect(strip!.y2).toBeCloseTo(1, 1);
    expect(spot).toMatchObject({ x: strip!.x2, y: strip!.y2, x2: strip!.x2, y2: strip!.y2, r: HEAT.beam.strike });
    // A stretch into thin air or into a portal: the strip only.
    const air: MeltStamp[] = [];
    beamMelt({ ...beams[0]!, end: "range" }, air);
    expect(air).toHaveLength(1);
  });
});

describe("the melt model", () => {
  test("a patch stays bare while its heat lasts, then whitens from its edge in while it snows — and not when it stops", () => {
    const c0 = 3.2;
    const r = 2;
    const centre = stampValue(c0, HEAT.area.melt, 0, r);
    const edge = stampValue(c0, HEAT.area.melt, 1.8, r);
    expect(meltLeft(centre, c0)).toBe(1);
    expect(meltLeft(stampValue(c0, 1, r, r), c0)).toBe(0);
    // It stops snowing: the clock stops, the patch stays as it is.
    expect(stepClock(c0, 0, 600)).toBe(c0);
    // Full snow: the edge comes back first; the centre is white again after melt / REGROW_RATE s.
    const after = (s: number) => stepClock(c0, 1, s);
    expect(meltLeft(edge, after(20))).toBeLessThan(meltLeft(centre, after(20)));
    expect(meltLeft(centre, after(20))).toBe(1);
    expect(meltLeft(centre, after(HEAT.area.melt / REGROW_RATE + 1))).toBe(0);
    // About a minute and a half of full snow for a patch to whiten again.
    expect(1 / REGROW_RATE).toBeGreaterThan(60);
    expect(1 / REGROW_RATE).toBeLessThan(120);
  });

  test("a stamp keeps the barer of what was there and itself (the map's max)", () => {
    const old = stampValue(1, 1.8, 0, 3);
    const fresh = stampValue(2.5, 1.1, 0, 0.5);
    expect(meltLeft(Math.max(old, fresh), 2.5)).toBe(1);
    expect(Math.max(old, fresh)).toBe(fresh);
    // Round the fresh one's edge the older, bigger patch still shows.
    expect(meltLeft(Math.max(old, stampValue(2.5, 1.1, 0.49, 0.5)), 2.5)).toBeCloseTo(meltLeft(old, 2.5), 9);
  });

  test("a rebase lowers the clock and every stored value together: nothing changes on the ground", () => {
    expect(meltBase(0)).toBe(0);
    expect(meltBase(MELT_REBASE - 0.01)).toBe(0);
    expect(meltBase(MELT_REBASE * 2 + 3)).toBe(MELT_REBASE * 2);
    const clock = MELT_REBASE + 5.3;
    const stored = stampValue(clock - 0.4, 1.2, 0.2, 1);
    const base = meltBase(clock);
    expect(meltLeft(stored - base, clock - base)).toBeCloseTo(meltLeft(stored, clock), 9);
  });
});
