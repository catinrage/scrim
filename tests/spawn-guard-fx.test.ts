/**
 * Spawn protection, seen (client/systems/spawn-guard-fx.ts): a halo of glow particles round a protected soldier —
 * up at the spawn, a gentle pulse, fading at the end and blinking fast in its last half second — and sparks off it
 * where a blow it turned away struck.
 */
import { describe, expect, test } from "bun:test";
import { GLOW_KIND } from "../src/client/particles";
import { guardGlow, GUARD_LOOK } from "../src/client/systems/spawn-guard-fx";
import { applyDamage } from "../src/sim/damage/damage";
import type { FrameView } from "../src/render/frame";
import { headlessGame } from "./game-fixtures";

const TOTAL = 3;

/** Glow particles of `kind` in a frame within `r` m of (x, y) across the floor. */
function glowsNear(view: FrameView, kind: number, x: number, y: number, r: number): number {
  const b = view.glow;
  let n = 0;
  for (let i = 0; i < b.count; i++) {
    const k = i * 12;
    if (Math.floor(b.data[k + 11]!) === kind && Math.hypot(b.data[k]! - x, b.data[k + 1]! - y) <= r) n++;
  }
  return n;
}

describe("the spawn protection's halo", () => {
  test("up at the spawn, a gentle pulse, fading as it ends and blinking faster in its last half second; none after", () => {
    expect(guardGlow(0, TOTAL, 1.2)).toBe(0);
    expect(guardGlow(-0.1, TOTAL, 1.2)).toBe(0);
    expect(guardGlow(TOTAL, TOTAL, 0.4)).toBe(0);
    let lo = 1;
    let hi = 0;
    for (let t = 0; t < 2; t += 0.01) {
      const k = guardGlow(2, TOTAL, t);
      lo = Math.min(lo, k);
      hi = Math.max(hi, k);
    }
    expect(hi).toBeCloseTo(1, 2);
    expect(lo).toBeCloseTo(1 - GUARD_LOOK.depth, 2);
    // The last half second: the glow over its fading envelope dips again and again, faster than the pulse.
    let dips = 0;
    let down = false;
    for (let left = GUARD_LOOK.blinkFrom; left > 0.01; left -= 0.002) {
      const k = guardGlow(left, TOTAL, 0.25 / GUARD_LOOK.pulse) / Math.min(1, left / GUARD_LOOK.fade);
      if (!down && k < 0.3) dips++;
      down = k < 0.3;
    }
    expect(dips).toBeGreaterThanOrEqual(3);
    expect(GUARD_LOOK.blink).toBeGreaterThan(GUARD_LOOK.pulse * 3);
  });

  test("in the game: a ring and glints round the protected player; gone once it ends; a deflected round throws sparks", () => {
    const { game, renderer } = headlessGame({ spawnProtection: TOTAL, bots: [] });
    // (Struck and written to by hand below: in the sim that is stepped, the server's.)
    const me = game.authority.soldier(game.localId)!;
    for (let i = 0; i < 20; i++) game.advance(1 / 60);
    let view = renderer.frames.at(-1)!;
    expect(me.spawnGuard).toBeGreaterThan(0);
    expect(glowsNear(view, GLOW_KIND.Ring, me.x, me.y, 0.3)).toBe(1);
    expect(glowsNear(view, GLOW_KIND.Spark, me.x, me.y, GUARD_LOOK.radius + 0.3)).toBe(GUARD_LOOK.glints);
    // A round turned away: sparks where it struck, off the halo.
    applyDamage(game.authority, me.id, { attackerId: -1, source: "carbine", damage: 30, angle: 0, x: me.x - 0.3, y: me.y, z: 1, type: "bullet", penetration: 0, byId: -1, fromAbove: false });
    game.advance(1 / 60);
    view = renderer.frames.at(-1)!;
    expect(glowsNear(view, GLOW_KIND.Spark, me.x - 0.3, me.y, 0.4)).toBeGreaterThan(GUARD_LOOK.glints);
    me.spawnGuard = 0;
    for (let i = 0; i < 30; i++) game.advance(1 / 60);
    view = renderer.frames.at(-1)!;
    expect(glowsNear(view, GLOW_KIND.Ring, me.x, me.y, 0.3)).toBe(0);
  });
});
