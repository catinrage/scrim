import { expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { droneShieldFeedback, SHIELD_HIT_LIFE, SHIELD_HIT_ORDER } from "../src/client/systems/drone-shield-feedback";
import { DRONES } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { launchDrone } from "../src/sim/drone/drone";
import { DRONE_FIELD_DEF } from "./drone-fixtures";
import { harness } from "./effects-fixtures";

function scene(fog = false) {
  const h = harness({ entities: true, fog, map: DRONE_FIELD_DEF }), sim = h.ctx.sim, me = sim.soldier(h.ctx.localId)!;
  me.x = 30; me.y = 20; me.spawnGuard = 0;
  const e = launchDrone(sim, DRONES.get("shield-drone"), me, { x: 27, y: 20, z: 0, angle: 0 }, -1);
  e.mode = "fly"; e.z = e.alt = 4.5;
  const fx = droneShieldFeedback(); fx.attach!(h.ctx); h.step();
  const builder = new FrameBuilder(createPost());
  const draw = () => builder.build(h.ctx, h.frame(), [fx]).entities.filter(e => e.order === SHIELD_HIT_ORDER);
  const pulse = () => h.emit("shieldAbsorb", { droneId: e.id, soldierId: me.id, damage: 12, angle: 0, x: 30, y: 20, z: 1 });
  return { h, sim, me, e, fx, draw, pulse };
}

test("real absorbed damage flashes a cyan cage around the player and pulses the source, then fades away", () => {
  const { h, sim, me, fx, draw, e } = scene(); expect(draw()).toHaveLength(0);
  applyDamage(sim, me.id, { attackerId: -1, byId: -1, source: "world", type: "bullet", damage: 20, penetration: 0, angle: 0, x: 30, y: 20, z: 1, fromAbove: false });
  h.step();
  expect(me.hp).toBe(92); expect(e.hp).toBe(e.maxHp - 12);
  const impact = draw(); expect(impact.length).toBeGreaterThan(90);
  expect(impact.every(e => e.additive && e.params[10]! > e.params[8]!)).toBe(true);
  expect(impact.some(e => e.z > 4 && e.x < 28)).toBe(true);
  const peak = Math.max(...impact.map(e => e.params[7]!));
  fx.update!(h.ctx, h.frame(0.25)); expect(Math.max(...draw().map(e => e.params[7]!))).toBeLessThan(peak);
  fx.update!(h.ctx, h.frame(SHIELD_HIT_LIFE)); expect(draw()).toHaveLength(0);
  fx.dispose!();
});

test("repeated absorption refreshes one pulse, pause holds it, and round cleanup removes it", () => {
  const { h, fx, draw, pulse } = scene(); pulse(); const count = draw().length;
  fx.update!(h.ctx, h.frame(0.45)); pulse();
  expect(draw()).toHaveLength(count);
  fx.update!(h.ctx, h.frame(0)); expect(draw()).toHaveLength(count);
  fx.clearRound!(); expect(draw()).toHaveLength(0); fx.dispose!();
});

test("a protected body outside the local player's sight emits no shield indicator", () => {
  const { h, sim, fx, draw, e } = scene(true);
  const ally = sim.addSoldier({ name: "Hidden ally", team: 0, x: 75, y: 20 }); h.tick();
  h.emit("shieldAbsorb", { droneId: e.id, soldierId: ally.id, damage: 12, angle: 0, x: 75, y: 20, z: 1 });
  expect(draw()).toHaveLength(0); fx.dispose!();
});

test("an unseen source cannot reveal itself through the protected player's indicator", () => {
  const { h, e, fx, draw, pulse } = scene(true);
  e.x = 75; e.y = 20; h.tick(); pulse();
  const effect = draw(); expect(effect.length).toBeGreaterThan(90);
  expect(effect.every(e => e.x < 32)).toBe(true); fx.dispose!();
});
