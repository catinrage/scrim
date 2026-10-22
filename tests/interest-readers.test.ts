/**
 * What a client's own rules read is in a group it is sent (sim/field-groups.ts; docs/plan principle 6): the fields
 * that rules a client asks were found to read from the server's group — once the client's view was typed on what a
 * client may know (sim/known.ts), each stopped compiling — and what was done about each, played behind the filter
 * (sim/interest/): the reader says of what a client holds what it says of the truth, for whoever may know; and for
 * whoever may not, the field is not there and the reader says what it does without it.
 *
 * - a thrown thing's **armed** (presence): the pull a void pearl holds once it opens — what a client draws dust,
 *   smoke and brass into (sim/forces/forces.ts `openFields`);
 * - its **bounces** (presence): where a round that has skipped will strike (`predictStrike`: the mortar's targeting
 *   view, a drone's feed);
 * - a pickup's **age** (owner): the gun a soldier lets go of waits a moment at its feet — for it (`justDropped`);
 * - a drone's **dropIn** (owner): the clamp's "ready" on its pilot's feed;
 * - a station's **restock** (presence): "a new drone in 8 s" at its table;
 * - a hull's **hp** stays its crew's: a hull whose hit points a client is not told stands (sim/vehicles/vehicle.ts);
 * - an item's **mag** stays its bearer's: one a client is not told is not spent (sim/items/inventory.ts `spent`).
 *
 * (A guard's notice of the thief — the Heist fan — is the thief's own to know: tests/sim-guards-noticed.test.ts,
 * tests/ui-heist-stealth.test.ts. Whole matches: tests/interest-matches.test.ts.)
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { VOID_OPENS, VOID_PEARL, VOID_PEARL_PROJECTILE, VOID_PULL } from "../src/sim/content/arcana/space";
import { DRONE } from "../src/sim/drone/drone";
import { DRONE_STATION } from "../src/sim/drone/station";
import type { DroneEntity } from "../src/sim/drone/types";
import { PICKUP } from "../src/sim/drops";
import { openFields } from "../src/sim/forces/forces";
import { held, spent } from "../src/sim/items/inventory";
import { OWN_DROP_WAIT } from "../src/sim/pickup";
import { launchProjectile } from "../src/sim/projectiles/launch";
import { PROJECTILE, predictStrike, spawnProjectile } from "../src/sim/projectiles/projectile";
import { Sim } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import { TICK_DT } from "../src/sim/types";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { ownSoldier, ownThing } from "../src/sim/view";
import { interactable } from "../src/sim/world/interact";
import { kindOf } from "../src/sim/world/kinds";
import { droneHint } from "../src/ui/drone-hints";
import { droneSim, fly, launchKit, pilotAt, station, STATION } from "./drone-fixtures";
import { EAST, NEAR, serve, VIEW_YARD, WEST, type Served } from "./interest-fixtures";
import { SKIPPER, useProjectileFixtures } from "./projectile-fixtures";
import { addAt, cmd } from "./sim-fixtures";
import { pressUse, vehicle, vehicleSim } from "./vehicle-fixtures";

useProjectileFixtures();

const DEG = Math.PI / 180;
const ticks = (seconds: number): number => Math.ceil(seconds / TICK_DT);
const yard = (): Sim => new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });

/** What player `id` holds after the last step: a sim loaded with what it was sent and never stepped — as a client's replica is. */
function clientOf(served: Served, id: number): Sim {
  const sim = served.sim;
  const replica = new Sim(sim.map.data, { mode: sim.state.mode.id });
  replica.loadState({ ...sim.snapshot(), state: clonePlain(served.frame(id).state), queued: [], seq: 0 }, true);
  return replica;
}

describe("a field once it is armed (presence)", () => {
  test("whoever sees a void pearl open holds its pull as the sim does; who does not see it holds none — and nobody is told when it goes off", () => {
    const sim = yard();
    const me = addAt(sim, WEST.x, WEST.y);
    const far = addAt(sim, EAST.x, EAST.y, { team: 1 });
    const served = serve(sim, [me.id, far.id]);
    const pearl = spawnProjectile(sim, { def: VOID_PEARL_PROJECTILE.id, item: VOID_PEARL.id, owner: me.id, team: me.team, x: NEAR.x, y: NEAR.y, z: 0, vx: 0, vy: 0, vz: 0 });
    served.step();
    // It lies there, shut: no field for anyone.
    expect(pearl.armed).toBe(false);
    expect(openFields(clientOf(served, me.id), [])).toEqual([]);
    served.run(ticks(VOID_OPENS) + 1);
    expect(pearl.armed).toBe(true);
    const truth = openFields(sim, []).map((f) => ({ ...f }));
    expect(truth).toMatchObject([{ id: pearl.id, owner: me.id, x: NEAR.x, y: NEAR.y, def: VOID_PULL }]);
    expect(openFields(clientOf(served, me.id), [])).toEqual(truth);
    // Behind the wall: the pearl is no part of what it holds.
    expect(clientOf(served, far.id).world.all(PROJECTILE)).toEqual([]);
    expect(openFields(clientOf(served, far.id), [])).toEqual([]);
    // What says when it goes off stays the server's.
    const mine = clientOf(served, me.id).world.all(PROJECTILE)[0]!;
    expect(mine.armed).toBe(true);
    expect(Object.keys(mine)).not.toContain("fuse");
    expect(Object.keys(mine)).not.toContain("strike");
  });
});

describe("how often it has bounced (presence)", () => {
  test("a round that has skipped: where it will strike is foreseen from what a client holds as from the truth", () => {
    const sim = yard();
    const me = addAt(sim, WEST.x, WEST.y + 6);
    const served = serve(sim, [me.id]);
    // Fired low across the yard, in front of the watcher: it skips once off the floor and flies on to the wall.
    const speed = 30;
    const round = launchProjectile(sim, { def: SKIPPER.id, item: "test-gl", owner: -1, team: 0, x: 4.5, y: WEST.y + 2, z: 1, vx: speed * Math.cos(8 * DEG), vy: 0, vz: -speed * Math.sin(8 * DEG), angle: 0, soldierId: -1 })!;
    let skipped = false;
    for (let i = 0; i < ticks(2) && sim.world.get(round.id) && !skipped; i++) {
      served.step();
      skipped = round.bounces === 1;
    }
    expect(skipped).toBe(true);
    expect(sim.world.get(round.id)).toBeDefined();
    const truth = predictStrike(sim, round);
    expect(truth).not.toBeNull();
    const replica = clientOf(served, me.id);
    const known = replica.world.all(PROJECTILE).find((p) => p.id === round.id)!;
    expect(known.bounces).toBe(1);
    expect(predictStrike(replica, known)).toEqual(truth);
    // (It matters: a round thought not to have skipped yet is foreseen to skip again, and to strike elsewhere.)
    expect(predictStrike(sim, { ...round, bounces: 0 })).not.toEqual(truth);
  });
});

describe("how long a gun has lain (owner)", () => {
  test("the gun a soldier lets go of waits a moment at its feet for it — as its client says —, and for nobody else", () => {
    const sim = yard();
    const me = addAt(sim, WEST.x, WEST.y, { primary: "carbine" });
    const mate = addAt(sim, WEST.x + 0.8, WEST.y);
    const served = serve(sim, [me.id, mate.id]);
    served.step(new Map([[me.id, cmd({ buttons: BUTTON.Drop })]]));
    served.run(ticks(0.6));
    const drop = sim.world.all(PICKUP).find((d) => d.rack < 0 && d.owner === me.id)!;
    expect(drop.age).toBeGreaterThan(0.5);
    // Both stand over it.
    Object.assign(me, { x: drop.x - 0.3, y: drop.y });
    Object.assign(mate, { x: drop.x + 0.3, y: drop.y });
    served.step();
    const mine = clientOf(served, me.id);
    const theirs = clientOf(served, mate.id);
    // Its own: told how long it has lain, and E reaches nothing yet — the server's word.
    expect(mine.world.all(PICKUP).find((d) => d.id === drop.id)!.age).toBe(drop.age);
    expect(interactable(sim, me)).toBeNull();
    expect(interactable(mine, ownSoldier(mine, me.id)!)).toBeNull();
    // Its mate's: not told, and E takes it at once — the server's word for it too.
    expect(Object.keys(theirs.world.all(PICKUP).find((d) => d.id === drop.id)!)).not.toContain("age");
    expect(interactable(sim, mate)?.id).toBe(drop.id);
    expect(interactable(theirs, ownSoldier(theirs, mate.id)!)?.id).toBe(drop.id);
    // Once it has lain long enough, its own client says so as well.
    served.run(ticks(OWN_DROP_WAIT));
    const later = clientOf(served, me.id);
    expect(interactable(sim, me)?.id).toBe(drop.id);
    expect(interactable(later, ownSoldier(later, me.id)!)?.id).toBe(drop.id);
  });
});

describe("a drone's clamp (owner) and its station's next drone (presence)", () => {
  test("the pilot's client is told when the clamp lets go again; a teammate's is not", () => {
    const sim = droneSim({ rules: { godMode: true } });
    const pilot = pilotAt(sim, 34.5, 20.5, 0);
    const mate = addAt(sim, 33.5, 21.5);
    const e = launchKit(sim, pilot);
    const served = serve(sim, [pilot.id, mate.id]);
    // (Up to its height, and a moment more.)
    served.run(ticks(4.2), () => new Map([[pilot.id, fly(pilot, 0, 0)]]));
    served.run(2, (i) => new Map([[pilot.id, fly(pilot, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    expect(e.dropIn).toBeGreaterThan(0);
    const mine = clientOf(served, pilot.id);
    const flown = ownThing<DroneEntity>(mine.world.all(DRONE)[0]!, ownSoldier(mine, pilot.id)!)!;
    expect([flown.dropIn, flown.bombs, flown.battery]).toEqual([e.dropIn, e.bombs, e.battery]);
    // The feed's word (ui/drone-feed-model.ts): not ready yet.
    expect(flown.bombs > 0 && flown.dropIn <= 0).toBe(false);
    const theirs = clientOf(served, mate.id);
    const seen = theirs.world.all(DRONE)[0]!;
    expect(ownThing<DroneEntity>(seen, ownSoldier(theirs, mate.id)!)).toBeUndefined();
    expect(Object.keys(seen)).not.toContain("dropIn");
    expect(Object.keys(seen)).not.toContain("battery");
    // (What the server alone keeps of it: when its camera next looks.)
    expect(Object.keys(flown)).not.toContain("spotIn");
  });

  test("a station whose drone is lost says when the next one comes, to whoever stands at its table", () => {
    const sim = droneSim();
    const st = station(sim);
    const s = addAt(sim, STATION.x - 1.2, STATION.y);
    Object.assign(st, { docked: false, drone: -1, restock: 7.4 });
    const served = serve(sim, [s.id]);
    served.step();
    const replica = clientOf(served, s.id);
    expect(replica.world.all(DRONE_STATION)[0]!.restock).toBe(st.restock);
    const hint = droneHint(replica, ownSoldier(replica, s.id)!, null);
    expect(hint).toBe("Can't launch: a new drone in 8 s");
    expect(hint).toBe(droneHint(sim, sim.soldier(s.id)!, null));
  });
});

describe("what stays its crew's, and its bearer's", () => {
  test("a hull whose hit points a client is not told stands: it has its body, and E gets in — the crew's client is told them", () => {
    const sim = vehicleSim();
    const truck = vehicle(sim, "pickup");
    const s = addAt(sim, truck.x, truck.y - 2.2, { aim: Math.PI / 2 });
    const served = serve(sim, [s.id]);
    served.step();
    const outside = clientOf(served, s.id);
    const hull = outside.world.all(VEHICLE).find((v) => v.id === truck.id)!;
    expect(Object.keys(hull)).not.toContain("hp");
    expect(kindOf(hull).body?.(hull)).toEqual(kindOf(truck).body!(truck));
    expect(interactable(outside, ownSoldier(outside, s.id)!)?.id).toBe(truck.id);
    expect(interactable(sim, s)?.id).toBe(truck.id);
    // In it: its hit points are its crew's to know.
    pressUse(sim, s);
    expect(s.seat).toBe(truck.id);
    served.step();
    const inside = clientOf(served, s.id);
    expect(ownThing<VehicleEntity>(inside.world.all(VEHICLE).find((v) => v.id === truck.id)!, ownSoldier(inside, s.id)!)?.hp).toBe(truck.hp);
  });

  test("an item whose magazine a client is not told is not spent; one it is told empty is", () => {
    expect(spent({})).toBe(false);
    expect(spent({ mag: 3 })).toBe(false);
    expect(spent({ mag: 0 })).toBe(true);
    // An enemy in plain sight with an empty gun: what is in it is not sent — its client's copy is as a gun at rest.
    const sim = yard();
    const me = addAt(sim, WEST.x, WEST.y);
    const foe = addAt(sim, NEAR.x, NEAR.y, { team: 1, primary: "carbine" });
    held(foe)!.mag = 0;
    const served = serve(sim, [me.id]);
    served.step();
    const seen = clientOf(served, me.id).soldier(foe.id)!;
    expect(held(seen)?.def).toBe("carbine");
    expect(spent(held(foe)!)).toBe(true);
    expect(spent(held(seen)!)).toBe(false);
  });
});
