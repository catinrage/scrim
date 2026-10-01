/**
 * The drone as an eye and a bomber (docs/tracks/drone.md): its camera spots the enemies in its cone that no roof,
 * crown or smoke hides, and its team sees them (team sight: the radar, the mortar's view); its clamp lets its grenades
 * go one by one, each falling with the drone's own speed to go off where it strikes — where the reticle says — and
 * announcing itself (`incoming`) as it comes down.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { dropArc } from "../src/sim/drone/drop";
import { canopiesOf, palmCrown, palmLean, palmTop, skyClear } from "../src/sim/drone/sky";
import { droneSees, viewReach } from "../src/sim/drone/spot";
import { statusOf } from "../src/sim/damage/status";
import { PROJECTILE, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import { teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { palmCrown as clientCrown, palmTop as clientTop } from "../src/client/world-props";
import { ARCADE, droneSim, fly, flyFor, launchKit, PALM, pilotAt } from "./drone-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";

const QUAD = DRONES.get("quad");

/** A drone flown up to its height and held still over (x, y). */
function hoverAt(x: number, y: number) {
  const sim = droneSim({ rules: { godMode: true } });
  const s = pilotAt(sim, x - 6, y, 0);
  const e = launchKit(sim, s);
  flyFor(sim, s, fly(s, 0, 0), 4);
  // Put it exactly there, still (the tests' shortcut: flying there is the other tests').
  e.x = x;
  e.y = y;
  e.vx = 0;
  e.vy = 0;
  flyFor(sim, s, fly(s, 0, 0), 0.2);
  return { sim, s, e };
}

describe("its camera", () => {
  test("an enemy in its cone is spotted for the pilot's team, within half a second; the team sees it", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    const enemy = addAt(sim, 44.5, 22.5, { team: 1, isBot: false });
    expect(droneSees(sim.map, [], sim.rules, QUAD, e, enemy)).toBe(true);
    const log = flyFor(sim, s, fly(s, 0, 0), 0.52);
    const doses = of(log, "status").filter((x) => x.status === "spotted");
    expect(doses.length).toBeGreaterThanOrEqual(1);
    for (const d of doses) expect(d).toMatchObject({ targetId: enemy.id, by: s.id, source: "drone", hold: QUAD.spot.hold });
    expect(statusOf(enemy, "spotted")).toBeDefined();
    expect(teamSees(sim.state, s.team, enemy.id)).toBe(true);
    expect(of(log, "sighting").filter((x) => x.team === s.team)).toEqual([expect.objectContaining({ team: s.team, soldierId: enemy.id, seen: true, by: s.id })]);
  });

  test("its cone: at its height it sees out to its height × tan(55°), 24 m at most", () => {
    expect(viewReach(QUAD, 10)).toBeCloseTo(10 * Math.tan((55 * Math.PI) / 180), 9);
    expect(viewReach(QUAD, 40)).toBe(QUAD.spot.reach);
    const { sim, s, e } = hoverAt(40.5, 20.5);
    const near = addAt(sim, 40.5 + viewReach(QUAD, e.z) - 0.5, 20.5, { team: 1 });
    const far = addAt(sim, 40.5 + viewReach(QUAD, e.z) + 0.5, 20.5, { team: 1 });
    flyFor(sim, s, fly(s, 0, 0), 0.6);
    expect(statusOf(near, "spotted")).toBeDefined();
    expect(statusOf(far, "spotted")).toBeUndefined();
  });

  test("a roof hides what stands under it; a friend is never spotted", () => {
    const { sim, s } = hoverAt(ARCADE.x0 + 3.5, ARCADE.y0 - 2);
    const under = addAt(sim, ARCADE.x0 + 3.5, ARCADE.y0 + 2.5, { team: 1 });
    const outside = addAt(sim, ARCADE.x0 + 3.5, ARCADE.y0 - 4, { team: 1 });
    const friend = addAt(sim, ARCADE.x0 + 1.5, ARCADE.y0 - 4, { team: 0 });
    flyFor(sim, s, fly(s, 0, 0), 0.6);
    expect(statusOf(under, "spotted")).toBeUndefined();
    expect(statusOf(outside, "spotted")).toBeDefined();
    expect(statusOf(friend, "spotted")).toBeUndefined();
  });

  test("a palm's crown hides what stands under its heart; its crown is the client's (height, radius, lean)", () => {
    const sim = droneSim();
    const palm = sim.map.data.props.find((p) => p.kind === "palm")!;
    expect(palmTop(palm)).toBe(clientTop(palm));
    expect(palmCrown(palm)).toBe(clientCrown(palm));
    const lean = palmLean(palm.seed);
    const [c] = canopiesOf(sim.map);
    expect(c!.x).toBeCloseTo(PALM.x + lean.x, 9);
    // Straight down through the crown's heart onto a head under it: hidden; beside the crown: seen.
    expect(skyClear(sim.map, [], c!.x, c!.y, 10, c!.x, c!.y, 1.7)).toBe(false);
    expect(skyClear(sim.map, [], c!.x + 4, c!.y, 10, c!.x + 4, c!.y, 1.7)).toBe(true);
  });

  test("dense smoke round an enemy hides it from above", () => {
    const { sim, s } = hoverAt(40.5, 20.5);
    const enemy = addAt(sim, 43.5, 20.5, { team: 1 });
    const cloud = { id: 1, x: 43.5, y: 20.5, age: 5, duration: 20, radius: 3, carves: [] };
    expect(skyClear(sim.map, [cloud], 40.5, 20.5, 10, 43.5, 20.5, 1.7)).toBe(false);
    // Well clear of it, seen.
    expect(skyClear(sim.map, [cloud], 40.5, 20.5, 10, 36.5, 20.5, 1.7)).toBe(true);
    void s;
    void enemy;
  });

  test("with the link breaking up it spots nothing", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    const enemy = addAt(sim, 42.5, 20.5, { team: 1 });
    // Its pilot far off behind the wall: the signal all but gone (the link is checked each tick).
    s.x = 110.5;
    const log = flyFor(sim, s, fly(s, 0, 0), 0.3);
    expect(e.signal).toBeLessThan(0.15);
    expect(of(log, "status").filter((x) => x.status === "spotted" && x.targetId === enemy.id)).toEqual([]);
  });
});

describe("its clamp", () => {
  test("Fire lets a grenade go: it falls from under it and goes off where it strikes, where the reticle said", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    const arc = dropArc(sim.map, QUAD, e.x, e.y, e.z, e.vx, e.vy);
    expect(arc.struck).toBe(true);
    const log = runTicks(sim, 2, (i) => new Map([[s.id, fly(s, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    expect(e.bombs).toBe(QUAD.bombs - 1);
    const drop = of(log, "drone").find((d) => d.what === "drop")!;
    expect(drop).toMatchObject({ droneId: e.id, by: s.id });
    const bomb = sim.world.get(drop.projectileId!) as ProjectileEntity;
    expect(bomb.kind).toBe(PROJECTILE.id);
    expect(bomb.def).toBe("drone-he");
    expect(bomb.owner).toBe(s.id);
    const fall = runTicks(sim, 64 * 3, () => new Map([[s.id, fly(s, 0, 0)]]));
    const [boom] = of(fall, "explode");
    expect(boom).toMatchObject({ grenadeId: bomb.id, ownerId: s.id, item: "he" });
    expect(boom!.x).toBeCloseTo(arc.end.x, 3);
    expect(boom!.y).toBeCloseTo(arc.end.y, 3);
    // It fell about as long as a body falls 10 m (the log's ticks).
    const fell = (boom!.at - drop.at) * TICK_DT;
    expect(fell).toBeGreaterThan(1.2);
    expect(fell).toBeLessThan(1.7);
  });

  test("the grenade announces itself as it comes down (P4's incoming, from the bounce motion's prediction)", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    const arc = dropArc(sim.map, QUAD, e.x, e.y, e.z, e.vx, e.vy);
    const log = runTicks(sim, 64 * 3, (i) => new Map([[s.id, fly(s, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    const [inc] = of(log, "incoming");
    expect(inc).toMatchObject({ def: "drone-he", ownerId: s.id });
    expect(inc!.x).toBeCloseTo(arc.end.x, 3);
    expect(inc!.eta).toBeCloseTo(1.2, 1);
  });

  test("flying, its grenade carries its speed: it lands ahead of where it was let go", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    flyFor(sim, s, fly(s, 1, 0), 1.5);
    const x0 = e.x;
    const vx = e.vx;
    const log = runTicks(sim, 64 * 3, (i) => new Map([[s.id, fly(s, 1, 0, i === 0 ? BUTTON.Fire : 0)]]));
    const [boom] = of(log, "explode");
    expect(boom!.x).toBeGreaterThan(x0 + vx * 1.2);
  });

  test("one every so often, and no more than it carries: four", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    expect(e.bombs).toBe(4);
    const log = runTicks(sim, 64 * 4, (i) => new Map([[s.id, fly(s, 0, 0, i % 4 === 0 ? BUTTON.Fire : 0)]]));
    const drops = of(log, "drone").filter((d) => d.what === "drop");
    expect(drops).toHaveLength(4);
    expect(drops[1]!.at - drops[0]!.at).toBeGreaterThanOrEqual(QUAD.dropEvery - TICK_DT);
    expect(of(log, "drone").some((d) => d.what === "empty")).toBe(true);
    expect(e.bombs).toBe(0);
  });

  test("under the sandbox's No reloads the clamp never runs out: seven drops in 5 s, four still in it", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    sim.dispatch({ type: "setRules", rules: { noReloads: true } });
    const log = runTicks(sim, 64 * 5, (i) => new Map([[s.id, fly(s, 0, 0, i % 4 === 0 ? BUTTON.Fire : 0)]]));
    expect(of(log, "drone").filter((d) => d.what === "drop")).toHaveLength(7);
    expect(of(log, "drone").some((d) => d.what === "empty")).toBe(false);
    expect(e.bombs).toBe(QUAD.bombs);
  });

  test("its blast is the HE's, and the blow (and a kill) the pilot's", () => {
    const { sim, s, e } = hoverAt(40.5, 20.5);
    sim.dispatch({ type: "setRules", rules: { godMode: false } });
    const enemy = addAt(sim, e.x + 1, e.y, { team: 1 });
    enemy.armour = 0;
    enemy.hp = 60;
    const log = runTicks(sim, 64 * 3, (i) => new Map([[s.id, fly(s, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: enemy.id, attackerId: s.id, source: "he", damageType: "explosive" })]);
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: enemy.id, killerId: s.id, source: "he" })]);
  });
});
