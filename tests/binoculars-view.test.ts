/**
 * Looking through the binoculars, as the player sees it (client/systems/effects-post.ts, client/post.ts, the rig):
 * the scope's mask in the shape of a pair of eyepieces — two circles side by side round the aim, no line of fire —,
 * the DOM floaters following the same shape, and the pair raised to the eyes while looked through.
 */
import { describe, expect, test } from "bun:test";
import { createPost, scopeShows } from "../src/client/post";
import { livePose } from "../src/client/rig/anchors";
import { BINOCULAR_SPREAD } from "../src/render/glsl/post";
import { BUTTON } from "../src/sim/command";
import { headlessGame } from "./game-fixtures";
import { arm, RANGE_DEF } from "./sim-fixtures";

const ASPECT = 16 / 9;

describe("what the binoculars let through", () => {
  test("their two circles either side of the aim, overlapping round it; not the scope's one circle", () => {
    const R = 0.3;
    const p = createPost();
    Object.assign(p, { scope: 1, scopeRadius: R, scopeX: 0.5, scopeY: 0.5, scopeLane: 0, scopeShape: 1 });
    const at = (dx: number, dy: number): boolean => scopeShows(p, 0.5 + dx / ASPECT, 0.5 + dy, ASPECT);
    const eye = R * BINOCULAR_SPREAD;
    expect(at(0, 0)).toBe(true);
    // Deep in either eyepiece, past where a single circle would end.
    expect(at(eye + R * 0.9, 0)).toBe(true);
    expect(at(-eye - R * 0.9, 0)).toBe(true);
    // Straight above the aim, at 0.9 of a radius: where the two circles pinch in, black.
    expect(at(0, R * 0.9)).toBe(false);
    p.scopeShape = 0;
    expect(at(0, R * 0.9)).toBe(true);
    expect(at(eye + R * 0.9, 0)).toBe(false);
  });

  test("looking through them: the eyepieces' mask, no line of fire, and the pair up at the eyes", () => {
    const { game, renderer } = headlessGame({ map: RANGE_DEF, settings: { botsAi: false, fogOfWar: false } });
    // (Armed by hand: in the sim that is stepped, the server's.)
    const me = game.authority.soldier(game.localId)!;
    game.teleport(5.5, 4.5);
    arm(game.authority, me, "binoculars");
    game.aimOverride = { x: 25.5, y: 4.5 };
    game.advance(0.6);
    const low = livePose(me.id)!.weapon.origin.z;
    expect(livePose(me.id)!.weapon.id).toBe("binoculars");
    game.forced = { buttons: BUTTON.Alt };
    game.advance(1 / 60);
    game.forced = null;
    game.advance(1);
    expect(me.scope).toBe(1);
    const post = renderer.frames.at(-1)!.post;
    expect(post.scope).toBeGreaterThan(0.9);
    expect(post.scopeShape).toBe(1);
    expect(post.scopeLane).toBe(0);
    // Raised from the chest to the eyes: some 30 cm up (the draw scale on top).
    expect(livePose(me.id)!.weapon.origin.z - low).toBeGreaterThan(0.25);
  });
});
