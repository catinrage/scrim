/**
 * The entity renderers (foundation P7c, client/renderers/) through the
 * `entities` client system, headless: every kind drawn with the calls and
 * order values it had (dummies, weapons on the floor, grenades and their
 * footprints), racked guns drawn with their items' models on the rack's top,
 * grenades with their models and the canister under a cloud, the fog of war
 * applied once, and per-entity state that goes with its entity.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { ENTITY_RENDERERS } from "../src/client/renderers";
import { RACKED_ORDER } from "../src/client/renderers/pickup";
import { THROWN_ORDER } from "../src/client/renderers/thrown";
import { ORDER } from "../src/client/rig/draw";
import type { EntityDraw } from "../src/render/frame";
import { PROP_INFO } from "../src/sim/map-types";
import { entityKinds } from "../src/sim/world/kinds";
import { harness } from "./effects-fixtures";
import { ROCKET, RPG, useProjectileFixtures } from "./projectile-fixtures";
import { RANGE_DEF } from "./sim-fixtures";
import { addCloud, addGrenade, addPickup, clouds, dummies, pickups, racks } from "./world-fixtures";

useProjectileFixtures();

const stats = () => DEBUG_EXT.entities!.stats!() as { drawn: Record<string, number>; hidden: number; held: Record<string, number> };
const models = (list: readonly EntityDraw[]) => list.filter((e) => e.shader === "model");
/** Parameters as the renderer gets them (float32). */
const f32 = (xs: readonly number[]): number[] => [...new Float32Array(xs)];
/** The grenade shader in shadow mode: a thrown thing's footprint. */
const footprints = (list: readonly EntityDraw[]) => list.filter((e) => e.shader === "grenade" && e.params[3] === 1);

describe("ENTITY_RENDERERS", () => {
  test("one renderer per kind, each for a kind the sim has", () => {
    const kinds = ENTITY_RENDERERS.map((make) => make().kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    for (const k of kinds) expect(Object.keys(entityKinds())).toContain(k);
    expect(kinds).toEqual(["custom", "dummy", "pickup", "projectile", "mine", "emplacement", "supply", "portal", "drone", "drone-station", "vehicle", "wreck", "loot", "safe", "cuffs", "door", "switch", "building", "ruin", "decoy", "bomb", "beacon", "flag", "unit"]);
  });
});

describe("the entities system", () => {
  test("dummies are drawn with their shadows, whoever's eye (they belong to nobody)", () => {
    const h = harness({ entities: true, fog: true });
    const view = h.build();
    const n = dummies(h.ctx.sim).length;
    expect(n).toBeGreaterThan(0);
    expect(view.entities.filter((e) => e.shader === "dummy")).toHaveLength(n);
    expect(view.entities.filter((e) => e.shader === "dummy").every((e) => e.order === ORDER.dummy && e.depth)).toBe(true);
    expect(stats().drawn.dummy).toBe(n);
  });

  test("a dummy's wobble waits for the tracer of the round that hit it", () => {
    const h = harness({ entities: true });
    const d = dummies(h.ctx.sim)[0]!;
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const tilt = () => h.build().entities.find((e) => e.shader === "dummy" && e.params[0] === d.x && e.params[1] === d.y)!.params[5]!;
    // A shot from 24 m: its tracer flies 0.08 s.
    h.emit("shot", { soldierId: me.id, weapon: "carbine", x: d.x - 24, y: d.y, z: 1.2, angle: 0, burst: 0, mag: 29 });
    h.emit("hit", { targetId: d.id, targetKind: "dummy", attackerId: me.id, source: "carbine", damage: 30, armourDamage: 0, hpLeft: 70, x: d.x, y: d.y, z: 1.2, angle: 0, headshot: false });
    h.tick(1 / 60);
    expect(tilt()).toBe(0);
    for (let i = 0; i < 8; i++) h.tick(1 / 60);
    expect(tilt()).toBeGreaterThan(0.01);
  });

  test("a weapon on the floor is its item's model at the floor order; one on a rack lies on the rack's top, along it", () => {
    const h = harness({ entities: true, map: RANGE_DEF });
    const sim = h.ctx.sim;
    const rack = racks(sim)[0]!;
    const onRack = pickups(sim).find((d) => d.rack === rack.id)!;
    expect(onRack).toBeDefined();
    const lying = addPickup(sim, "carbine", 6.5, 4.5);
    h.ctx.camera.snap(4.5, 5.5);
    const view = h.build();
    const floor = models(view.entities).filter((e) => e.order === ORDER.drop);
    const racked = models(view.entities).filter((e) => e.order === RACKED_ORDER);
    expect(floor).toHaveLength(1);
    expect(racked).toHaveLength(1);
    // Where each lies (uP[3].xy) and the height its fog of war and contact shadow go by (uP[3].z).
    expect([floor[0]!.params[12], floor[0]!.params[13], floor[0]!.params[14]]).toEqual(f32([lying.x, lying.y, 0]));
    expect([racked[0]!.params[12], racked[0]!.params[13], racked[0]!.params[14]]).toEqual(f32([rack.x, rack.y, PROP_INFO.rack.top!]));
    // Along the planks: the rack's facing turned a quarter (uP[0].w, the yaw).
    expect(racked[0]!.params[3]).toBeCloseTo(rack.angle + Math.PI / 2, 6);
    expect(racked[0]!.params[15]).toBeGreaterThan(0);
    // Taken, the rack shows empty until it refills.
    sim.world.remove(onRack, "picked-up");
    rack.pickup = -1;
    rack.timer = 10;
    expect(models(h.build().entities).filter((e) => e.order === RACKED_ORDER)).toHaveLength(0);
  });

  test("a grenade in the air is its model over the bodies and a footprint pushed along the sun; a smoke cloud's canister likewise", () => {
    const h = harness({ entities: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const g = addGrenade(h.ctx.sim, "he", 5.5, 8.5, { owner: me.id, team: 0, z: 1, vx: 5, vz: 1, fuse: 1, angle: 0.3, spinRate: 5 });
    addCloud(h.ctx.sim, { x: 12.5, y: 12.5, originX: 12, originY: 12.2, age: 4, duration: 16.25, radius: 3.5 });
    const view = h.build();
    const bodies = models(view.entities);
    expect(bodies).toHaveLength(2);
    expect(bodies.every((e) => e.order === THROWN_ORDER.body && e.depth)).toBe(true);
    const he = bodies.find((e) => Math.abs(e.params[12]! - g.x) < 1e-9)!;
    // Drawn larger than life (uP[1].w: its look's scale), judged by the fog of war at its centre, above its lowest point.
    expect(he.params[7]).toBeGreaterThan(1.5);
    expect(he.params[14]).toBeGreaterThan(g.z);
    const shadows = footprints(view.entities);
    expect(shadows).toHaveLength(2);
    expect(shadows.every((e) => e.order === THROWN_ORDER.shadow && e.z < 0.1)).toBe(true);
    const can = bodies.find((e) => e !== he)!;
    expect([can.params[12], can.params[13]]).toEqual(f32([12, 12.2]));
  });

  test("what flies without a model (a launcher's test rocket) is a plain shell along its flight, with its shadow", () => {
    const h = harness({ entities: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    addGrenade(h.ctx.sim, ROCKET.id, me.x + 3, me.y, { item: RPG.id, owner: me.id, team: me.team, z: 1.2, vx: 30, fuse: 5 });
    const view = h.build();
    expect(models(view.entities)).toHaveLength(0);
    // The grenade shader's canister (kind 2) over the bodies, and its footprint on the ground.
    const shell = view.entities.filter((e) => e.shader === "grenade" && e.params[3] === 0);
    expect(shell).toHaveLength(1);
    expect([shell[0]!.params[0], shell[0]!.order]).toEqual([2, THROWN_ORDER.body]);
    expect(footprints(view.entities)).toHaveLength(1);
  });

  test("an enemy's grenade the eye cannot see is not drawn; the player's own team's always is", () => {
    const h = harness({ entities: true, fog: true });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const them = sim.state.soldiers.find((s) => s.team !== me.team)!;
    h.tick();
    // Far beyond the eye's reach, round the yard's walls: one of each team's.
    const far = { x: me.x + 60, y: me.y };
    addGrenade(sim, "he", far.x, far.y, { owner: them.id, team: them.team, fuse: 5, resting: true });
    addGrenade(sim, "he", far.x, far.y + 1, { owner: me.id, team: me.team, fuse: 5, resting: true });
    h.ctx.camera.snap(far.x, far.y);
    h.tick();
    expect(h.ctx.visibility.canSee(far.x, far.y, 0.06)).toBe(false);
    const view = h.build();
    expect(models(view.entities)).toHaveLength(1);
    expect(stats().hidden).toBe(1);
  });

  test("what the renderers keep per grenade and per cloud goes with them; a restart clears the rest", () => {
    // Regression (the effects' headings and canisters before P7c): one entry per throw for the whole session.
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    for (let n = 0; n < 30; n++) {
      const kind = (["he", "flash", "smoke"] as const)[n % 3]!;
      addGrenade(sim, kind, 6.5 + (n % 5), 8.5, { owner: me.id, team: 0, fuse: 0.05, resting: true });
      h.build(); // drawn once: its pose is kept
      for (let i = 0; i < 8; i++) h.step();
    }
    // Every grenade went off: the smoke clouds' canisters are kept, nothing else.
    expect(clouds(sim).length).toBeGreaterThan(0);
    expect(stats().held.projectile).toBe(clouds(sim).length);
    for (let i = 0; i < 64 * 20; i++) h.step();
    expect(clouds(sim)).toHaveLength(0);
    expect(stats().held.projectile).toBe(0);
    h.build();
    expect(stats().held.dummy).toBe(dummies(sim).length);
    sim.reset();
    expect(stats().held.dummy).toBe(0);
  });

  test("a smoke canister lies under its cloud as the grenade came to rest", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    addGrenade(sim, "smoke", 8.5, 8.5, { owner: me.id, team: 0, fuse: 3, vx: 3, angle: 0.4 });
    /** The grenade's model as last drawn (its parameters: the draw list reuses its records). */
    let last: Float32Array | null = null;
    for (let i = 0; i < 64 * 3 && clouds(sim).length === 0; i++) {
      const drawn = models(h.build().entities)[0];
      if (drawn) last = drawn.params.slice();
      h.step();
    }
    expect(clouds(sim)).toHaveLength(1);
    expect(last).not.toBeNull();
    const can = models(h.build().entities)[0]!;
    // Its yaw (uP[0].w), pitch (uP[1].y: lying, 0) and roll (uP[1].z) as last drawn.
    expect(can.params[3]).toBeCloseTo(last![3]!, 6);
    expect(can.params[5]).toBeCloseTo(0, 6);
    expect(can.params[6]).toBeCloseTo(last![6]!, 6);
  });
});
