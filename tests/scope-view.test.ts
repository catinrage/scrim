/**
 * The scope's view (effects + ui): the mask hides everything but its circle
 * and the line of fire (a dim lane from the shooter to the circle, so a body
 * in the way reads before the shot hits it), and the DOM floaters over the
 * world — name tags, damage numbers — follow the same shape (client/post.ts
 * scopeShows, the composite's mask in glsl/post.ts).
 */
import { describe, expect, test } from "bun:test";
import { createPost, scopeShows } from "../src/client/post";
import { AIM_HEIGHT } from "../src/sim/types";
import { BUTTON } from "../src/sim/command";
import { headlessGame } from "./game-fixtures";
import { arm, RANGE_DEF } from "./sim-fixtures";

const ASPECT = 16 / 9;

describe("what the scope lets through", () => {
  test("unscoped, everything; scoped, its circle and the lane from the shooter, nothing else", () => {
    const p = createPost();
    expect(scopeShows(p, 0.05, 0.05, ASPECT)).toBe(true);
    Object.assign(p, { scope: 1, scopeRadius: 0.4, scopeX: 0.7, scopeY: 0.5, scopeFromX: 0.1, scopeFromY: 0.5, scopeLane: 0.03 });
    expect(scopeShows(p, 0.7, 0.8, ASPECT)).toBe(true); // in the circle
    expect(scopeShows(p, 0.3, 0.5, ASPECT)).toBe(true); // on the line of fire
    expect(scopeShows(p, 0.3, 0.52, ASPECT)).toBe(true);
    expect(scopeShows(p, 0.3, 0.6, ASPECT)).toBe(false); // beside it
    expect(scopeShows(p, 0.02, 0.5, ASPECT)).toBe(false); // behind the shooter
    expect(scopeShows(p, 0.1, 0.1, ASPECT)).toBe(false);
    // No lane: only the circle.
    p.scopeLane = 0;
    expect(scopeShows(p, 0.3, 0.5, ASPECT)).toBe(false);
  });

  test("scoped with the Longshot, an enemy 8 m down the line of fire (under the black before) is on the lane; one beside it is not", () => {
    const { game, renderer } = headlessGame({ map: RANGE_DEF, settings: { botsAi: false, fogOfWar: false } });
    // (Armed and moved by hand: in the sim that is stepped, the server's.)
    const me = game.authority.soldier(game.localId)!;
    const viper = game.authority.state.soldiers.find((s) => s.isBot)!;
    game.teleport(5.5, 4.5);
    game.teleport(13.5, 4.5, viper.id);
    arm(game.authority, me, "longshot");
    game.aimOverride = { x: 25.5, y: 4.5 };
    game.advance(0.2);
    for (let i = 0; i < 2; i++) {
      game.forced = { buttons: BUTTON.Alt };
      game.advance(1 / 60);
      game.forced = null;
      game.advance(0.3);
    }
    game.advance(1.5);
    expect(me.scope).toBe(2);
    const post = renderer.frames.at(-1)!.post;
    expect(post.scope).toBeGreaterThan(0.9);
    expect(post.scopeLane!).toBeGreaterThan(0);
    const aspect = game.aspect();
    const at = (x: number, y: number) => game.camera.worldToScreen(x, y, aspect, AIM_HEIGHT);
    const v = at(viper.x, viper.y);
    // Outside the circle...
    expect(Math.hypot((v.x - post.scopeX) * aspect, v.y - post.scopeY)).toBeGreaterThan(post.scopeRadius);
    // ...but on the line of fire; two metres beside it is black.
    expect(scopeShows(post, v.x, v.y, aspect)).toBe(true);
    const off = at(viper.x, viper.y + 2);
    expect(scopeShows(post, off.x, off.y, aspect)).toBe(false);
  });
});
