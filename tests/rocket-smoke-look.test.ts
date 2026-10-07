/**
 * A rocket's smoke as it is seen (sim/projectiles/trail.ts; client/systems/effects-clouds.ts): the client draws the
 * trail and the backblast's cloud the sim lays with the smoke grenade's puffs — as many as their area's look says, no
 * canister at their heart — and hands them to the frame as clouds (the eye's row, the veil over whoever stands in
 * them); the old cosmetic trail is gone (only the first wisp at the nozzle is the client's), and the backblast's gas
 * is only its jet, so smoke is not drawn twice.
 */
import { describe, expect, test } from "bun:test";
import { cloudLookOf } from "../src/client/looks/area-looks";
import { LIT_KIND } from "../src/client/particles";
import type { ClientContext } from "../src/client/system";
import { projectilesSystem } from "../src/client/systems/projectiles";
import type { EntityDraw } from "../src/render/frame";
import { AREA } from "../src/sim/areas/area";
import { BUTTON } from "../src/sim/command";
import { ROCKET_SMOKE_AREA } from "../src/sim/content/areas";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { TICK_DT } from "../src/sim/types";
import { emitted } from "./arcana-nature-fixtures";
import { harness } from "./effects-fixtures";
import { arm, cmd } from "./sim-fixtures";

/** 60 × 14 of open sand walled round: the local player's spawn at the west end, the bot's at the east. */
const OPEN = {
  id: "test-rocket-look",
  name: "Rocket Look",
  map: Array.from({ length: 14 }, (_, y) =>
    Array.from({ length: 60 }, (_, x) => {
      if (x === 0 || y === 0 || x === 59 || y === 13) return "H";
      if (x === 4 && y === 7) return "A";
      if (x === 56 && y === 12) return "B";
      return ".";
    }).join(""),
  ),
};

/** The local player fires an RPG east, and the client (the effects, the entities, the projectiles' own) runs `seconds`. */
function fired(seconds: number) {
  const h = harness({ map: OPEN, entities: true });
  const sim = h.ctx.sim;
  const me = sim.soldier(h.ctx.localId)!;
  arm(sim, me, "rpg7");
  const flying = projectilesSystem();
  flying.attach?.(h.ctx as unknown as ClientContext);
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
    h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist: 40, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    flying.update?.(h.ctx as unknown as ClientContext, h.frame(TICK_DT));
  }
  return { h, sim, me, puffs: sim.world.all(AREA).filter((a) => a.def === ROCKET_SMOKE_AREA.id) };
}

const models = (list: readonly EntityDraw[]) => list.filter((e) => e.shader === "model");

describe("a rocket's smoke is drawn as a smoke grenade's", () => {
  test("its puffs are the grenade's cloud's, as many as its look says, each of them a cloud of the frame; no canister", () => {
    const { h, sim, puffs } = fired(0.8);
    expect(sim.world.all(PROJECTILE)).toHaveLength(0);
    expect(puffs.length).toBeGreaterThan(10);
    const pool = h.ctx.lit.count;
    const view = h.build();
    // The frame's clouds: every puff (the eye's row and the veil read them), within the frame's budget.
    expect(view.smokes.length).toBe(Math.min(16, sim.world.sightBlockers().length));
    for (const p of puffs) expect(view.smokes.some((s) => s.x === p.x && s.y === p.y && s.radius > 0)).toBe(true);
    // The smoke grenade's puffs (CarvedSmoke: cut by holes, kept out of walls), its look's count a puff of trail.
    const look = cloudLookOf(puffs[0]!);
    expect(look).toEqual({ puffs: expect.any(Number), canister: false });
    expect(look.puffs).toBeLessThan(cloudLookOf({}).puffs);
    const drawn = emitted(pool, view.lit, LIT_KIND.CarvedSmoke);
    expect(drawn).toHaveLength(puffs.length * look.puffs);
    for (const p of puffs) expect(drawn.filter((d) => Math.hypot(d.x - p.x, d.y - p.y) <= p.radius).length).toBeGreaterThan(look.puffs / 2);
    // No canister lies under it (a grenade's cloud has one: tests/renderers.test.ts).
    expect(models(view.entities)).toHaveLength(0);
  });

  test("no old trail: what the client lays along the path itself is a wisp at the nozzle, gone within a second", () => {
    const { h, me } = fired(0.6);
    let along = 0;
    for (let i = 0; i < h.ctx.lit.count; i++) {
      const q = h.ctx.lit.peek(i)!;
      if (q.kind !== LIT_KIND.Smoke || q.x < me.x + 4) continue;
      along++;
      expect(q.life).toBeLessThan(1);
    }
    // (The wisps of its last half second of burning are still about.)
    expect(along).toBeGreaterThan(0);
  });

  test("the backblast's gas is only its jet: none of it lingers behind the tube, the sim's cloud does", () => {
    const { h, me, puffs } = fired(1.2);
    expect(puffs.some((p) => p.x < me.x - 1)).toBe(true);
    for (let i = 0; i < h.ctx.lit.count; i++) {
      const q = h.ctx.lit.peek(i)!;
      if (q.kind === LIT_KIND.Smoke && q.x < me.x - 0.5) throw new Error(`gas behind the tube still about at ${q.x.toFixed(2)}`);
    }
  });
});
