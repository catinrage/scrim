/**
 * The Sunlance (Arcana, batch 4: sim/content/arcana/light.ts): a heavy that calls a column of sunlight down on its
 * aim point for as long as Fire is held (the `sustain` behaviour: sim/items/sustain.ts) and drags it after the aim at
 * a walk (the area's `follow`: sim/areas/follow.ts). The column comes from the sky (`sky`): it burns and spots whoever
 * stands in it, lights what stands near it at night, melts the snow, and stops at a roof.
 */
import { describe, expect, test } from "bun:test";
import { heatNow } from "../src/client/snow-melt";
import type { MeltStamp } from "../src/render/frame";
import { areaExtent, type AreaEntity } from "../src/sim/areas/area";
import { inArea } from "../src/sim/areas/apply";
import { BUTTON, type Command } from "../src/sim/command";
import { AMMO, AREAS, ITEMS } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { SUNBEAM, SUNBEAM_CALL, SUNBEAM_FADE, SUNLANCE, SUN_CELL } from "../src/sim/content/arcana/light";
import { statusOf } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import { sustained } from "../src/sim/items/sustain";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { DAY, MOONLESS, at, lightYard, ticks } from "./arcana-light-fixtures";
import { arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { areas } from "./world-fixtures";
import { onAim } from "./grid-fixtures";

const LANCE = SUNLANCE.id;
const BEAM = SUNBEAM.id;

/** `s` holds Fire for `seconds`, aiming along `aim` at a point `dist` m out. */
const call = (sim: Sim, s: Soldier, aim: number, dist: number, seconds: number, extra: Partial<Command> = {}): Logged[] =>
  runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire, ...extra })]]));

/** `s` aims (Fire let go) for `seconds`. */
const rest = (sim: Sim, s: Soldier, aim: number, dist: number, seconds: number): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ aimAngle: aim, aimDist: dist })]]));

const beamOf = (sim: Sim): AreaEntity | undefined => areas(sim).find((a) => a.def === BEAM);
const burning = (s: Soldier): number => statusOf(s, "burning")?.amount ?? 0;
const spotted = (s: Soldier): boolean => (statusOf(s, "spotted")?.amount ?? 0) > 0;

describe("the Sunlance's numbers", () => {
  test("an Arcana heavy on a sustain action: 7 s to a cell, 6 s to overheat, a column 1.5 m in radius that walks", () => {
    const item = ITEMS.get(LANCE);
    expect(item).toMatchObject({ name: "Sunlance", category: "heavy", aim: "floor", fire: { kind: "sustain", area: BEAM, trigger: { press: "hold", rpm: 3840 } } });
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot?.role).toBe("fight");
    expect(AMMO.get(SUN_CELL.id)).toBeDefined();
    // A tick of column a tick of Fire: 448 ticks to a cell (7 s), 384 on end to overheat (6 s).
    expect(60 / 3840).toBeCloseTo(TICK_DT, 12);
    expect([item.ammo!.magazine * TICK_DT, item.ammo!.reserve / item.ammo!.magazine, 1 / item.heat!.perShot! / 64]).toEqual([7, 2, 6]);
    const beam = AREAS.get(BEAM);
    expect(beam).toMatchObject({ radius: 1.5, swell: 0.8, fade: 0.4, pool: false, sky: true, follow: { speed: 2.4, range: 22 }, light: 6.5, heat: 1.6, max: 4 });
    expect(beam.apply).toMatchObject({ status: "burning", dose: 6, hold: 0.6, every: 0.125, who: "all" });
    expect(beam.also).toMatchObject({ status: "spotted", hold: 1.5, who: "hostile" });
    expect(beam.sears).toEqual({ power: 1, every: 0.25 });
    // It blocks no sight and swallows nothing: it is light.
    expect([beam.sight, beam.swallows, beam.drift]).toEqual([undefined, undefined, undefined]);
    expect([SUNBEAM_CALL, SUNBEAM_FADE]).toEqual([0.8, 0.4]);
  });
});

describe("the Sunlance: Fire held calls the column down", () => {
  test("it starts at the aim point, its wielder's and the lance's; it is whole in 0.8 s and stands while Fire is held", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 10.5);
    arm(sim, me, LANCE);
    const log = call(sim, me, 0, 9, 0.1);
    const started = of(log, "area");
    expect(started.length).toBe(1);
    expect(started[0]).toMatchObject({ def: BEAM, item: LANCE, owner: me.id, radius: 1.5 });
    expect(started[0]!.x).toBeCloseTo(13.5, 6);
    expect(started[0]!.y).toBeCloseTo(10.5, 6);
    const beam = beamOf(sim)!;
    expect([beam.owner, beam.item]).toEqual([me.id, LANCE]);
    expect(sustained(sim, me.id, BEAM)).toBe(beam);
    // Coming down: a third of a second in it is smaller than whole.
    const extent = { radius: 0, density: 0 };
    call(sim, me, 0, 9, 0.25);
    expect(areaExtent(beam, extent).radius).toBeLessThan(1.3);
    call(sim, me, 0, 9, 0.6);
    expect(areaExtent(beam, extent).radius).toBeCloseTo(1.5, 6);
    expect(extent.density).toBe(1);
    // Held for four more seconds: the same column, whole, never into its fade.
    const more = call(sim, me, 0, 9, 4);
    expect(of(more, "area")).toEqual([]);
    expect(of(more, "areaEnd")).toEqual([]);
    expect(beamOf(sim)).toBe(beam);
    expect(areaExtent(beam, extent).density).toBe(1);
    expect(beam.age).toBeLessThanOrEqual(beam.duration - SUNBEAM_FADE);
  });

  test("let go, it fades out in 0.4 s; called again it comes down anew where the aim is", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 10.5);
    arm(sim, me, LANCE);
    call(sim, me, 0, 9, 1.5);
    const first = beamOf(sim)!;
    const extent = { radius: 0, density: 0 };
    const gone = rest(sim, me, 0, 9, 0.2);
    expect(of(gone, "areaEnd")).toEqual([]);
    expect(areaExtent(first, extent).density).toBeLessThan(0.75);
    const end = of(rest(sim, me, 0, 9, 0.3), "areaEnd");
    expect(end.map((e) => [e.def, e.reason])).toEqual([[BEAM, "expired"]]);
    expect(beamOf(sim)).toBeUndefined();
    // Again, aimed elsewhere.
    const again = of(call(sim, me, Math.PI / 2, 2, 0.1), "area");
    expect(again.length).toBe(1);
    // (To the grid the sim holds an aim to: sim/command.ts.)
    expect(again[0]!.x).toBeCloseTo(4.5, 4);
    expect(again[0]!.y).toBeCloseTo(12.5, 4);
  });

  test("a tick of it spends a unit of its cell and heats it: it runs dry in 7 s, and 6 s on end overheat it", () => {
    const sim = lightYard({ ...DAY, infiniteAmmo: false });
    const me = at(sim, 4.5, 10.5);
    arm(sim, me, LANCE);
    const item = held(me)!;
    const full = item.mag;
    expect(full).toBe(448);
    call(sim, me, 0, 9, 1);
    expect(full - item.mag).toBe(64);
    expect(item.heat).toBeGreaterThan(0.1);
    // Held on: at 6 s it locks, and the column, kept up by nothing, fades out.
    const log = call(sim, me, 0, 9, 5.6);
    expect(of(log, "areaEnd").map((e) => e.reason)).toEqual(["expired"]);
    expect(of(log, "areaEnd")[0]!.at).toBeGreaterThan(ticks(4.9));
    expect(beamOf(sim)).toBeUndefined();
    expect(item.mag).toBeGreaterThan(448 - 400);
    expect(item.mag).toBeLessThanOrEqual(448 - 384 + 2);
  });

  test("it reaches 22 m and no further: aimed past that it comes down at 22 m", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 2.5, 2.5);
    arm(sim, me, LANCE);
    call(sim, me, 0, 30, 0.1);
    const beam = beamOf(sim)!;
    expect(beam.x).toBeCloseTo(24.5, 6);
    expect(beam.y).toBeCloseTo(2.5, 6);
  });
});

describe("the Sunlance: dragged across the ground at a walk", () => {
  test("the column goes after the aim at 2.4 m/s and no faster, over a wall and under nothing", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 4.5);
    arm(sim, me, LANCE);
    call(sim, me, 0, 8, 1);
    const beam = beamOf(sim)!;
    expect(beam.x).toBeCloseTo(12.5, 6);
    // The aim leaps 12 m east: a second later the column has walked 2.4 m of it.
    call(sim, me, 0, 20, 1);
    expect(beam.x).toBeCloseTo(12.5 + 2.4, 3);
    expect(beam.y).toBeCloseTo(4.5, 6);
    // A tick's step is never more than its speed's.
    let most = 0;
    let last = beam.x;
    runTicks(sim, ticks(1), () => {
      most = Math.max(most, Math.abs(beam.x - last));
      last = beam.x;
      return new Map([[me.id, cmd({ aimAngle: 0, aimDist: 20, buttons: BUTTON.Fire })]]);
    });
    expect(most).toBeLessThanOrEqual(2.4 * TICK_DT + 1e-9);
    // Its ground is wherever it is now.
    expect([beam.originX, beam.originY]).toEqual([beam.x, beam.y]);
    // Let go and called again where the aim is: a small move it makes at once, and then it stands on the aim.
    rest(sim, me, 0, 20, 1);
    call(sim, me, 0, 20, 1);
    const next = beamOf(sim)!;
    expect(next).not.toBe(beam);
    expect(next.x).toBeCloseTo(24.5, 6);
    call(sim, me, 0.02, 20, 0.5);
    expect(Math.hypot(next.x - (4.5 + Math.cos(onAim(0.02)) * 20), next.y - (4.5 + Math.sin(onAim(0.02)) * 20))).toBeLessThan(1e-6);
  });

  test("dragged over the wall it stands on both sides of it at once; its owner dead, it stays and fades", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 12.5, 6.5);
    arm(sim, me, LANCE);
    const north = at(sim, 20.5, 6.9, 1);
    const south = at(sim, 20.5, 12.4, 1);
    // Called down north of the wall (y 8), then dragged south onto it.
    call(sim, me, Math.atan2(0.4, 8), Math.hypot(0.4, 8), 1.2);
    expect(burning(north)).toBeGreaterThan(0);
    call(sim, me, Math.atan2(1.6, 8), Math.hypot(1.6, 8), 1.5);
    const beam = beamOf(sim)!;
    expect(beam.y).toBeGreaterThan(7.9);
    // Its disc lies across the wall: on the open sand north of it — and it does not flood, so a wall is nothing to it.
    expect(inArea(sim, beam, 20.5, 6.9, 1.8)).toBe(true);
    expect(inArea(sim, beam, 21.5, 7.5, 1.8)).toBe(true);
    // South of the wall is the roofed strip: under the roof it is not.
    expect(inArea(sim, beam, 20.5, 9.4, 1.8)).toBe(false);
    expect(south.hp).toBe(100);
    // Its owner dies: nothing moves it, nothing keeps it.
    me.alive = false;
    me.respawnTimer = 60;
    const at0 = [beam.x, beam.y];
    const log = runTicks(sim, ticks(1));
    expect([beam.x, beam.y]).toEqual(at0);
    expect(of(log, "areaEnd").map((e) => e.reason)).toEqual(["expired"]);
  });
});

describe("the Sunlance: what the column does", () => {
  test("whoever stands in it burns — its wielder too — and is dead in about two seconds; a step outside it, nothing", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 10.5);
    arm(sim, me, LANCE);
    const foe = at(sim, 13.5, 10.5, 1);
    const edge = at(sim, 13.5, 11.8, 1);
    const out = at(sim, 13.5, 12.6, 1);
    const log = call(sim, me, 0, 9, 1.4);
    expect(burning(foe)).toBeGreaterThan(3);
    expect(foe.hp).toBeLessThan(100);
    expect(edge.hp).toBeLessThan(100);
    expect([burning(out), out.hp]).toEqual([0, 100]);
    // The fire is the lance's: its kill is fed as the lance's, its wielder's.
    const rest2 = call(sim, me, 0, 9, 1.6);
    const death = of([...log, ...rest2], "death").find((d) => d.victimId === foe.id)!;
    expect(death).toMatchObject({ killerId: me.id, source: LANCE });
    expect(death.at).toBeGreaterThan(ticks(1.2));
    // Out of it the fire is out 0.6 s later.
    expect(edge.alive).toBe(false);
    // Its own wielder, walking into it, burns too.
    const sim2 = lightYard(DAY);
    const me2 = at(sim2, 4.5, 10.5);
    arm(sim2, me2, LANCE);
    call(sim2, me2, 0, 0.5, 1.2);
    expect(burning(me2)).toBeGreaterThan(0);
    expect(me2.hp).toBeLessThan(100);
  });

  test("stepping out of it, the fire goes out 0.6 s later", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 10.5);
    arm(sim, me, LANCE);
    const foe = at(sim, 13.5, 10.5, 1);
    call(sim, me, 0, 9, 1);
    expect(burning(foe)).toBeGreaterThan(0);
    // The column is dragged off it (the aim far away): out of it within a second.
    Object.assign(foe, { x: 13.5, y: 2.5 });
    call(sim, me, 0, 9, 0.5);
    expect(burning(foe)).toBeGreaterThan(0);
    call(sim, me, 0, 9, 0.3);
    expect(burning(foe)).toBe(0);
  });

  test("on a dark night it is a searchlight: bodies in it and near it are lit, and those in it are spotted for its wielder's team", () => {
    const sim = lightYard(MOONLESS);
    const me = at(sim, 4.5, 11.5);
    arm(sim, me, LANCE);
    const inside = at(sim, 26.5, 11.5, 1);
    const near = at(sim, 26.5, 6.5, 1);
    const far = at(sim, 26.5, 2.5, 1);
    runTicks(sim, 2);
    // A moonless night, 22 m off: nobody is lit, nobody seen.
    expect([inside.lit, near.lit, far.lit]).toEqual([false, false, false]);
    expect(teamSees(sim.state, 0, inside.id)).toBe(false);
    call(sim, me, 0, 22, 1.2);
    // In it: lit, fully exposed, spotted (its wielder's team sees it across the yard).
    expect([inside.lit, inside.exposure]).toEqual([true, 1]);
    expect(spotted(inside)).toBe(true);
    expect(statusOf(inside, "spotted")!.by).toBe(me.id);
    expect(teamSees(sim.state, 0, inside.id)).toBe(true);
    // 5 m from it, in its light: lit, not spotted — and seen all the same, as a lit body is.
    expect([near.lit, near.exposure, spotted(near)]).toEqual([true, 1, false]);
    // 9 m from it: beyond its light.
    expect([far.lit, spotted(far)]).toEqual([false, false]);
    // Let go: the spot outlasts the column by a second and a half, the light not at all.
    rest(sim, me, 0, 22, 0.6);
    expect(beamOf(sim)).toBeUndefined();
    expect(spotted(inside)).toBe(true);
    expect(near.lit).toBe(false);
    rest(sim, me, 0, 22, 1.5);
    expect(spotted(inside)).toBe(false);
    // A friend in it is lit and nobody's mark — and burns only where friends can hurt each other (a blast's rule).
    for (const friendlyFire of [false, true]) {
      const sim2 = lightYard({ ...MOONLESS, friendlyFire });
      const me2 = at(sim2, 4.5, 11.5);
      arm(sim2, me2, LANCE);
      const friend = at(sim2, 13.5, 11.5, 0);
      call(sim2, me2, 0, 9, 1.2);
      expect([spotted(friend), burning(friend) > 0, friend.lit]).toEqual([false, friendlyFire, true]);
    }
  });

  test("under a roof it stops at the roof: whoever stands below is neither burnt, spotted nor lit", () => {
    const sim = lightYard(MOONLESS);
    const me = at(sim, 12.5, 12.5);
    arm(sim, me, LANCE);
    // The roofed strip (x 17–23, y 9–11); the column called down on its middle.
    const under = at(sim, 20.5, 10.5, 1);
    const beside = at(sim, 20.5, 12.6, 1);
    const north = at(sim, 20.5, 4.6, 1);
    call(sim, me, Math.atan2(-2, 8), Math.hypot(2, 8), 1.5);
    const beam = beamOf(sim)!;
    expect([beam.x, beam.y].map((v) => Math.round(v * 10) / 10)).toEqual([20.5, 10.5]);
    expect([burning(under), under.hp, spotted(under), under.lit, under.exposure]).toEqual([0, 100, false, false, 0]);
    // It shines from the roof's top: across the yard north of it a body 6 m off is lit; right by the eaves, 0.6 m
    // south of the roof's edge, the roof itself is in the way.
    expect(north.lit).toBe(true);
    expect([burning(beside), beside.lit]).toEqual([0, false]);
    // Dragged off the roof onto the open sand south of it, it burns there — and still nobody under the roof.
    call(sim, me, Math.atan2(0.2, 8), Math.hypot(0.2, 8), 2);
    expect(burning(beside)).toBeGreaterThan(0);
    expect([under.hp, burning(under)]).toEqual([100, 0]);
  });

  test("it melts the lying snow round where it stands: a hot area to the weather", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 10.5);
    arm(sim, me, LANCE);
    const none: MeltStamp[] = heatNow(sim, []);
    expect(none).toEqual([]);
    call(sim, me, 0, 9, 1.2);
    const stamps = heatNow(sim, []);
    expect(stamps.length).toBe(1);
    expect(stamps[0]!.x).toBeCloseTo(13.5, 6);
    expect(stamps[0]!.y).toBeCloseTo(10.5, 6);
    // 1.6 of its radius.
    expect(stamps[0]!.r).toBeCloseTo(2.4, 6);
  });
});
