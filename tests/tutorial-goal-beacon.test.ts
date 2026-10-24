/**
 * The Tutorial's goal beacon (client/systems/goal-beacon.ts): nothing while it stands nowhere; its parts and its light
 * each frame while it stands; a wave every PULSE s; a burst where it stood once the lesson is met — and none when it
 * only moves on.
 */
import { describe, expect, test } from "bun:test";
import { GLOW_KIND, Particles } from "../src/client/particles";
import { GOAL_BEACON, GoalBeacon, waveFlare } from "../src/client/systems/goal-beacon";

const AT = { x: 4.5, y: 29.5, z: 0 };

/** The kinds of this frame's parts (emitted), from a batch. */
function kinds(glow: Particles): number[] {
  const b = glow.batch();
  const out: number[] = [];
  for (let i = 0; i < b.count; i++) out.push(b.data[i * 12 + 11]!);
  return out;
}

/** The kinds of the pooled particles alive (spawned: the waves, the sparks). */
const pooled = (glow: Particles): number[] => Array.from({ length: glow.count }, (_, i) => glow.peek(i)!.kind);

describe("the goal beacon", () => {
  test("nowhere: nothing drawn, no light", () => {
    const glow = new Particles(256);
    const b = new GoalBeacon();
    b.update(glow, 1);
    expect(b.draw(glow)).toBe(false);
    expect(glow.batch().count).toBe(0);
  });

  test("standing: its rings, chevrons and gem each frame, and a light at its heart", () => {
    const glow = new Particles(256);
    const b = new GoalBeacon();
    b.set(glow, AT, false);
    b.update(glow, GOAL_BEACON.grow);
    expect(b.draw(glow)).toBe(true);
    const k = kinds(glow);
    expect(k.filter((x) => x === GLOW_KIND.Ring).length).toBe(1);
    // The dashed ring's pieces, the chevrons' eight strokes and the gem's four sides.
    expect(k.filter((x) => x === GLOW_KIND.Streak).length).toBe(GOAL_BEACON.dashes * 3 + 8 + 4);
    expect([b.light.x, b.light.y]).toEqual([AT.x, AT.y]);
    expect(b.light.color[0]).toBeGreaterThan(0);
  });

  test("a wave every PULSE s: a front across the floor and a flare that falls off", () => {
    const glow = new Particles(512);
    const b = new GoalBeacon();
    b.set(glow, AT, false);
    for (let t = 0; t < GOAL_BEACON.pulse * 2; t += 0.05) b.update(glow, 0.05);
    // Two waves so far (the first as it grows in), each a front and its echo.
    expect(pooled(glow).filter((x) => x === GLOW_KIND.Front).length).toBe(4);
    expect(waveFlare(0)).toBe(1);
    expect(waveFlare(1)).toBeLessThan(0.02);
  });

  test("met: a burst where it stood; moved on without being met (a skip), none", () => {
    const glow = new Particles(512);
    const b = new GoalBeacon();
    b.set(glow, AT, false);
    b.set(glow, { x: 10, y: 10, z: 0 }, false);
    expect(glow.count).toBe(0);
    b.set(glow, null, true);
    const k = pooled(glow);
    expect(k.filter((x) => x === GLOW_KIND.Spark).length).toBe(GOAL_BEACON.burst);
    expect(k).toContain(GLOW_KIND.Front);
    expect(b.where).toBeNull();
  });
});
