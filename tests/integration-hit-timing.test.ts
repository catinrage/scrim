/**
 * Integration (lead): what a hit means is shown when its tracer arrives, not
 * on the sim's instant bullet — the target's fall (the rig), the gun it lets
 * go of, the hit marker, the damage number and the kill-feed row — through
 * the real Game and every client system, headless. The sim stays
 * authoritative: the kill itself happens at once.
 */
import { describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { TRACER_SPEED } from "../src/client/tracer";
import { BUTTON } from "../src/sim/command";
import { headlessGame } from "./game-fixtures";
import { arm, RANGE_DEF } from "./sim-fixtures";
import { PICKUP } from "../src/sim/drops";

const DT = 1 / 120;

function stage() {
  const h = headlessGame({ map: RANGE_DEF, settings: { botsAi: false, fogOfWar: false } });
  const { game } = h;
  // (Armed and hurt by hand: in the sim that is stepped, the server's.)
  const me = game.authority.soldier(game.localId)!;
  const viper = game.authority.state.soldiers.find((s) => s.isBot)!;
  game.teleport(5.5, 4.5);
  game.teleport(29.5, 4.5, viper.id);
  arm(game.authority, me, "longshot");
  viper.hp = 20;
  game.aimOverride = { x: 29.5, y: 4.5 };
  game.advance(0.1);
  return { ...h, me, viper };
}

const loose = (h: ReturnType<typeof stage>) => h.renderer.frames.at(-1)!.entities.filter((e) => e.shader === "model" && e.order === 3).length;

describe("hit feedback waits for the tracer", () => {
  test("a 24 m kill: the body falls, the gun flies and the marker, number and feed row show when the round lands", () => {
    const h = stage();
    const { game, viper } = h;
    const soldier = DEBUG_EXT.soldier!;
    const ui = DEBUG_EXT.ui!;
    game.forced = { buttons: BUTTON.Fire };
    let t = 0;
    while (viper.alive && t < 1) {
      game.advance(DT);
      t += DT;
    }
    game.forced = null;
    expect(viper.alive).toBe(false);
    const killedAt = game.sim.state.time;
    const stats = () => ui.stats!() as { markers: number; numbers: number; feed: number; kills: number };
    // The sim knows at once; the screen does not yet (24 m at TRACER_SPEED: a few frames).
    const flight = 24 / TRACER_SPEED;
    expect(stats().kills).toBe(1);
    expect(soldier.fallen!(viper.id as never)).toBe(false);
    expect(stats()).toMatchObject({ markers: 0, numbers: 0, feed: 0 });
    expect(loose(h)).toBe(0);
    while (game.sim.state.time < killedAt + flight * 0.5) game.advance(DT);
    expect(soldier.fallen!(viper.id as never)).toBe(false);
    expect(stats().feed).toBe(0);
    expect(loose(h)).toBe(0);
    while (game.sim.state.time < killedAt + flight + 0.04) game.advance(DT);
    expect(soldier.fallen!(viper.id as never)).toBe(true);
    expect(stats().markers).toBeGreaterThan(0);
    expect(stats().numbers).toBe(1);
    expect(stats().feed).toBe(1);
    expect(loose(h)).toBe(1);
  });

  test("the loose gun leaves the falling hands: it is first drawn near where it was let go of, then catches up", () => {
    const h = stage();
    const { game, viper } = h;
    game.forced = { buttons: BUTTON.Fire };
    while (viper.alive) game.advance(DT);
    game.forced = null;
    while (loose(h) === 0) game.advance(DT);
    const gun = () => h.renderer.frames.at(-1)!.entities.find((e) => e.shader === "model" && e.order === 3)!;
    const drop = game.sim.world.all(PICKUP).find((d) => d.rack < 0)!;
    // Drawn about a tracer's flight behind the sim: close to the hands, well short of the sim's gun.
    // Where a model on the floor lies: uP[3].xy (render/glsl/entity-model.ts).
    const first = gun().params;
    const drawn = Math.hypot(first[12]! - 29.5, first[13]! - 4.5);
    expect(drawn).toBeLessThan(0.15);
    expect(Math.hypot(drop.x - 29.5, drop.y - 4.5)).toBeGreaterThan(drawn + 0.2);
    // Once it has settled, it is drawn where the sim has it.
    for (let i = 0; i < 240 * 3; i++) game.advance(DT);
    const last = gun().params;
    expect(Math.hypot(last[12]! - drop.x, last[13]! - drop.y)).toBeLessThan(1e-3);
  });

  test("a respawn before a long shot's fall shows plays the fall first (a corpse is left)", () => {
    const h = stage();
    const { game, viper } = h;
    game.forced = { buttons: BUTTON.Fire };
    while (viper.alive) game.advance(DT);
    game.forced = null;
    const corpses = DEBUG_EXT.soldier!.corpses!() as number;
    // The sandbox brings it straight back (as Space does for the player).
    viper.respawnTimer = 0;
    game.advance(DT);
    game.advance(DT);
    expect(game.sim.soldier(viper.id)!.alive).toBe(true);
    expect(DEBUG_EXT.soldier!.corpses!()).toBe(corpses + 1);
    expect(DEBUG_EXT.soldier!.fallen!(viper.id as never)).toBe(false);
  });
});
