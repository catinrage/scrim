/**
 * The bomb's renderer (client/renderers/bomb.ts) through the entities system, headless: a planted one is its model
 * on the floor where it lies with a red light that shows for a moment after each beep of its fuse's schedule — the last
 * seconds' brighter —; a defused one a steady green; a dropped one its model; and nothing ever round it — no ring, no
 * wave. Carried — an item —, it is slung on its carrier's back; in his hands it is the rig's to draw, and not on his back.
 */
import { describe, expect, test } from "bun:test";
import { BOMB_LOOKS } from "../src/client/looks/strike/looks";
import { livePose } from "../src/client/rig/anchors";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { putIn } from "../src/sim/loadout";
import { modelRow } from "../src/client/looks/models";
import { BOMB } from "../src/sim/strike/bomb";
import { BOMB_STATE, type BombEntity } from "../src/sim/strike/bomb-types";
import type { EntityDraw } from "../src/render/frame";
import { harness } from "./effects-fixtures";
import { headlessGame } from "./game-fixtures";

const models = (list: readonly EntityDraw[]) => list.filter((e) => e.shader === "model");

/** A bomb in the harness's world (a sandbox sim: the renderer asks the world, not the match), planted at sim time 0 for 40 s. */
function bomb(h: ReturnType<typeof harness>, state: string, over: Partial<BombEntity> = {}): BombEntity {
  const planted = state === BOMB_STATE.Planted;
  return h.ctx.sim.world.spawn(BOMB, {
    x: 20,
    y: 10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: 0.3,
    owner: 0,
    team: 0,
    def: "c4",
    state,
    by: planted ? 0 : -1,
    site: planted ? "A" : "",
    plantedAt: planted ? 0 : -1,
    until: planted ? 40 : -1,
    defuser: -1,
    beepAt: -1,
    droppedAt: -1,
    ...over,
  });
}

/** The red the bomb's light blinks (a light of this colour near it), as the frame lists it. */
const redLights = (_h: ReturnType<typeof harness>, view: ReturnType<ReturnType<typeof harness>["build"]>) => view.lights.filter((l) => Math.abs(l.x - 20) < 1 && Math.abs(l.y - 10) < 1 && l.color[0] > l.color[1] * 3);

describe("the bomb's renderer", () => {
  test("planted: its model on the floor; its light shows for a moment after a beep and not between two; the last seconds' brighter", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    bomb(h, BOMB_STATE.Planted);
    const row = modelRow(BOMB_LOOKS.c4!.model);
    expect(row).toBeGreaterThan(0);
    // As it is planted (a beep this tick): lit.
    h.tick();
    let view = h.build();
    expect(models(view.entities).length).toBeGreaterThan(0);
    expect(redLights(h, view).length).toBe(1);
    const first = redLights(h, view)[0]!;
    // Half a second on, between the beeps (a second apart at first): dark.
    sim.state.time = 0.5;
    h.tick();
    view = h.build();
    expect(redLights(h, view)).toEqual([]);
    // The next beep, a second on: lit again.
    sim.state.time = 1.01;
    h.tick();
    view = h.build();
    expect(redLights(h, view).length).toBe(1);
    // In the last ten seconds: brighter than the first (at a beep of them: found by the schedule's own walk).
    let found = false;
    for (let t = 33; t < 36 && !found; t += 1 / 64) {
      sim.state.time = t;
      h.tick();
      const lit = redLights(h, h.build());
      if (lit.length === 1) {
        found = true;
        expect(lit[0]!.color[0]).toBeGreaterThan(first.color[0]);
      }
    }
    expect(found).toBe(true);
  });

  test("nothing is drawn round it: a planted one's beeps and a dropped one leave no ring, no wave on the floor", () => {
    const h = harness({ entities: true });
    const emitted: unknown[] = [];
    const emit = h.ctx.glow.emit.bind(h.ctx.glow);
    h.ctx.glow.emit = (p) => {
      emitted.push(p);
      emit(p);
    };
    const b = bomb(h, BOMB_STATE.Planted);
    for (let t = 0; t < 3; t += 1 / 64) {
      h.ctx.sim.state.time = t;
      h.tick();
      h.build();
    }
    h.ctx.sim.world.remove(b, "test");
    bomb(h, BOMB_STATE.Dropped);
    h.tick();
    h.build();
    expect([h.ctx.glow.count, emitted.length]).toEqual([0, 0]);
  });

  test("defused: a steady green, no blink; dropped: its model with no light", () => {
    const h = harness({ entities: true });
    const b = bomb(h, BOMB_STATE.Defused);
    h.tick();
    const lit = h.build().lights.filter((l) => Math.abs(l.x - 20) < 1 && Math.abs(l.y - 10) < 1);
    expect(lit.length).toBe(1);
    expect(lit[0]!.color[1]).toBeGreaterThan(lit[0]!.color[0] * 3);
    h.ctx.sim.world.remove(b, "test");
    bomb(h, BOMB_STATE.Dropped);
    h.tick();
    const view = h.build();
    expect(view.lights.filter((l) => Math.abs(l.x - 20) < 1 && Math.abs(l.y - 10) < 1)).toEqual([]);
    expect(models(view.entities).length).toBeGreaterThan(0);
  });

  test("carried: slung on its carrier's back; in his hands, the rig's to draw — none on his back", () => {
    const made = headlessGame({ settings: { botsAi: false, fogOfWar: false } });
    // (The scene is set by hand in the sim that is stepped, the server's.)
    const sim = made.game.authority;
    const me = sim.soldier(made.game.localId)!;
    const it = putIn(sim.state, me, BOMB_ITEM.id)!;
    const run = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds * 60); i++) made.game.advance(1 / 60, false);
    };
    const bombs = (): EntityDraw[] => {
      made.game.advance(1 / 60);
      const view = made.renderer.frames.at(-1)!;
      return view.entities.filter((d) => d.params[4] === modelRow(BOMB_LOOKS.c4!.model) && Math.hypot(d.params[0]! - me.x, d.params[1]! - me.y) < 0.8);
    };
    run(1);
    const slung = bombs();
    expect(slung.length).toBe(1);
    // On his back: behind his chest, away from where he faces.
    const pose = livePose(me.id)!;
    const facing = Math.atan2(pose.chestForward.y, pose.chestForward.x);
    expect((slung[0]!.params[0]! - me.x) * Math.cos(facing) + (slung[0]!.params[1]! - me.y) * Math.sin(facing)).toBeLessThan(0);
    me.hand = it.uid;
    me.drawTimer = 0;
    run(1);
    // In his hands: the rig's (a held item is drawn with the body, not as a model of its own) — nothing on his back.
    expect(livePose(me.id)!.weapon.id).toBe(BOMB_ITEM.id);
    expect(bombs()).toEqual([]);
  }, 20_000);
});
