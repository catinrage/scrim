/**
 * A base-war unit's shot (client/systems/effects-guns.ts): its round names the player whose building sent it, and the
 * unit as its mount — its flash, smoke and brass come out of the unit's gun, never out of that player's hands (the
 * playtest: a possessed soldier, and every player at its base, flashed and dropped brass for each of its units' rounds).
 */
import { expect, test } from "bun:test";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { spawnSquad, UNIT } from "../src/sim/units";
import { harness } from "./effects-fixtures";

test("a unit's round flashes and throws its brass where the unit stands, not at its owner", () => {
  const h = harness();
  const sim = h.ctx.sim;
  const me = sim.soldier(h.ctx.localId)!;
  spawnSquad(sim, { unit: "rifleman", team: 0, owner: me.id, x: me.x + 12, y: me.y, angle: 0, lane: -1, count: 1 });
  const u = sim.world.all(UNIT)[0]!;
  sim.emit("shot", { soldierId: me.id, weapon: "ak47", x: u.x + 0.6, y: u.y, z: 1.2, angle: 0, burst: 0, mag: 29, tracer: false, spread: 0, mountId: u.id });
  const near = (x: number, y: number) => Math.hypot(x - u.x, y - u.y) < 1.5;
  const star = [...Array(h.ctx.glow.count).keys()].map((i) => h.ctx.glow.peek(i)!).filter((p) => p.kind === GLOW_KIND.Star);
  const brass = [...Array(h.ctx.lit.count).keys()].map((i) => h.ctx.lit.peek(i)!).filter((p) => p.kind === LIT_KIND.Casing);
  expect(star.length).toBe(1);
  expect(brass.length).toBe(1);
  expect([...star, ...brass].every((p) => near(p.x, p.y))).toBe(true);
  // (And the owner's camera is not kicked by a round it did not fire.)
  expect(h.ctx.camera.kicks.length).toBe(0);
});
