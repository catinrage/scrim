/**
 * The post chain's fade (client/fade.ts): restarts and the local player's
 * respawns cut to black and fade back in on real time.
 */
import { describe, expect, test } from "bun:test";
import { FADE, ScreenFade } from "../src/client/fade";
import { createPost } from "../src/client/post";

describe("ScreenFade", () => {
  test("a restart goes black at once and clears over its seconds, softly", () => {
    const post = createPost();
    const fade = new ScreenFade();
    fade.update(1 / 60, post);
    expect(post.fade).toBe(0);
    fade.cut(FADE.restart);
    fade.update(0, post);
    expect(post.fade).toBeCloseTo(1, 9);
    fade.update(FADE.restart.seconds / 2, post);
    expect(post.fade).toBeCloseTo(0.5, 6);
    const mid = post.fade;
    fade.update(FADE.restart.seconds / 4, post);
    expect(post.fade).toBeLessThan(mid);
    fade.update(FADE.restart.seconds, post);
    expect(post.fade).toBe(0);
    expect(fade.active).toBe(false);
  });

  test("a weaker cut never lightens a fade under way; clear() ends it", () => {
    const post = createPost();
    const fade = new ScreenFade();
    fade.cut(FADE.restart);
    fade.cut(FADE.respawn);
    fade.update(0, post);
    expect(post.fade).toBeCloseTo(1, 9);
    fade.clear(post);
    expect(post.fade).toBe(0);
    fade.update(0.1, post);
    expect(post.fade).toBe(0);
  });

  test("a respawn is a short dip, shorter than a restart", () => {
    expect(FADE.respawn.seconds).toBeLessThan(FADE.restart.seconds);
    const post = createPost();
    const fade = new ScreenFade();
    fade.cut(FADE.respawn);
    fade.update(0, post);
    expect(post.fade).toBeGreaterThan(0.8);
    fade.update(FADE.respawn.seconds + 1e-6, post);
    expect(post.fade).toBe(0);
  });
});
