import { expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { devourSystem } from "../src/client/systems/arcana/devour-fx";
import { soldierSystem } from "../src/client/systems/soldiers";
import { spawnProjectile } from "../src/sim/projectiles/projectile";
import { RANGE_DEF } from "./sim-fixtures";
import { harness } from "./effects-fixtures";
import { addPickup } from "./world-fixtures";

function scene(players = false) {
  const h = harness({ entities: true, players, map: RANGE_DEF });
  const fx = devourSystem();
  fx.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), [h.entities!, fx]);
  const advance = (dt: number) => fx.update?.(h.ctx, h.frame(dt));
  const pearl = spawnProjectile(h.ctx.sim, { def: "void-pearl", item: "void-pearl", owner: -1, team: 0, x: 15, y: 4.5, z: 0, vx: 0, vy: 0, vz: 0, fuse: 3 });
  pearl.armed = pearl.resting = true;
  return { h, fx, builder, build, advance, pearl };
}

for (const item of ["carbine", "he", "satchel"]) test(`${item} keeps its model after being devoured, then contracts, rises, fades and ends`, () => {
  const { h, build, advance } = scene();
  const sim = h.ctx.sim;
  const object = item === "carbine" ? addPickup(sim, item, 15.7, 4.5) : spawnProjectile(sim, { def: item, item, owner: -1, team: 0, x: 15.7, y: 4.5, z: 0.1, vx: 0, vy: 0, vz: 0, fuse: 10 });
  build();
  sim.world.remove(object, "devoured");
  expect(sim.world.get(object.id)).toBeUndefined();
  const beginning = build().entities.filter(e => e.visualScale !== undefined && e.shader.startsWith("model"));
  expect(beginning).toHaveLength(1);
  expect(beginning[0]!.visualScale).toBe(1);
  advance(0.25);
  const middle = build().entities.find(e => e.visualScale !== undefined && e.shader.startsWith("model"))!;
  expect(middle).toBeDefined();
  expect(middle.visualScale).toBeGreaterThan(0);
  expect(middle.visualScale).toBeLessThan(0.7);
  expect(middle.opacity).toBeLessThan(0.7);
  expect(middle.params[14]).toBeGreaterThan(0.5);
  expect(Math.hypot(middle.params[12]! - 15, middle.params[13]! - 4.5)).toBeLessThan(0.7);
  advance(0.35);
  expect(build().entities.some(e => e.visualScale !== undefined)).toBe(false);
  expect(DEBUG_EXT.devour!.stats!()).toEqual({ watching: 0, fading: 0 });
});

test("ordinary pickup and reset leave no consumption afterimage", () => {
  const { h, build, advance } = scene();
  const gun = addPickup(h.ctx.sim, "carbine", 15.7, 4.5);
  build();
  h.ctx.sim.world.remove(gun, "picked-up");
  expect(build().entities.some(e => e.visualScale !== undefined)).toBe(false);
  const next = addPickup(h.ctx.sim, "ak47", 15.7, 4.5);
  build();
  h.ctx.sim.world.remove(next, "devoured");
  expect(build().entities.some(e => e.visualScale !== undefined)).toBe(true);
  h.ctx.sim.reset();
  advance(0.05);
  expect(build().entities.some(e => e.visualScale !== undefined)).toBe(false);
});

test("a projectile hidden from the eye has no afterimage, and a round clears visible ones", () => {
  const { h, fx, build } = scene(true);
  h.ctx.sim.dispatch({ type: "setRules", rules: { fogOfWar: true } });
  h.tick();
  h.ctx.visibility.canSee = () => false;
  const hidden = spawnProjectile(h.ctx.sim, { def: "he", item: "he", owner: 999, team: 1, x: 15.7, y: 4.5, z: 0.1, vx: 0, vy: 0, vz: 0, fuse: 10 });
  build();
  h.ctx.sim.world.remove(hidden, "devoured");
  expect(build().entities.some(e => e.visualScale !== undefined)).toBe(false);
  const gun = addPickup(h.ctx.sim, "ak47", 15.7, 4.5);
  build();
  h.ctx.sim.world.remove(gun, "devoured");
  expect(build().entities.some(e => e.visualScale !== undefined)).toBe(true);
  fx.clearRound?.();
  expect(build().entities.some(e => e.visualScale !== undefined)).toBe(false);
});

test("a consumed body finishes visibly while living soldiers keep their ordinary draws", () => {
  const { h, fx, builder, pearl, advance } = scene(true);
  pearl.armed = false;
  const soldiers = soldierSystem();
  soldiers.attach?.(h.ctx);
  const corpse = h.ctx.sim.state.soldiers.find(s => s.isBot)!;
  Object.assign(corpse, { x: 15.7, y: 4.5, respawnTimer: 99 });
  h.tick();
  soldiers.update?.(h.ctx, h.frame(0.01));
  h.ctx.sim.dispatch({ type: "suicide", id: corpse.id });
  corpse.respawnTimer = 99;
  for (let i = 0; i < 50; i++) { h.step(); soldiers.update?.(h.ctx, h.frame(1 / 64)); }
  pearl.armed = true;
  const build = () => builder.build(h.ctx, h.frame(0), [soldiers, h.entities!, fx]);
  build();
  expect(corpse.fell).not.toBeNull();
  corpse.fell!.consumed = true;
  advance(0.01);
  let view = build();
  expect(view.entities.some(e => e.shader === "soldier" && e.visualScale !== undefined)).toBe(true);
  expect(view.entities.some(e => e.shader === "soldier" && e.visualScale === undefined)).toBe(true);
  advance(0.25);
  view = build();
  const dying = view.entities.find(e => e.shader === "soldier" && e.visualScale !== undefined)!;
  expect(dying.opacity).toBeLessThan(0.7);
  expect(dying.visualScale).toBeLessThan(0.7);
  advance(0.4);
  expect(build().entities.some(e => e.shader === "soldier" && e.visualScale !== undefined)).toBe(false);
});
