/**
 * Sound made visible (PLAN §3 "Line of sight", lead M6): the pings' hearing
 * ranges are the audio's own (CUE_INFO reach through a wall), the player's own
 * grenades never ping, and the world draws each ping as faint sound fronts.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO } from "../src/audio/cues";
import { distanceGain, hearingRange, WALL_GAIN } from "../src/audio/spatial";
import { GLOW_KIND, Particles } from "../src/client/particles";
import { PING_LOOK, spawnPingRings } from "../src/client/systems/hud-pings";
import { PING_HEARD, PING_REACH, UiEvents, type Listener, type Ping } from "../src/ui/ui-events";
import { addAt, rangeSim } from "./sim-fixtures";

function unseen(localId: number, x: number, y: number): Listener {
  return { localId, soundPings: true, ear: () => ({ x, y }), canSee: () => false, canSeeSoldier: () => false };
}

describe("sound pings", () => {
  test("hearingRange is where the audio's gain (through a wall) falls to the threshold", () => {
    for (const reach of [CUE_INFO.shot.reach, CUE_INFO.explode.reach, CUE_INFO.step.reach]) {
      const d = hearingRange(reach, PING_HEARD, true);
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThanOrEqual(reach.max);
      expect(distanceGain(d - 0.01, reach.half, reach.max) * WALL_GAIN).toBeGreaterThanOrEqual(PING_HEARD);
      expect(distanceGain(d + 0.01, reach.half, reach.max) * WALL_GAIN).toBeLessThan(PING_HEARD);
    }
    expect(hearingRange({ half: 1, max: 1 }, 2, false)).toBe(0);
  });

  test("pings carry as far as the audio plays them", () => {
    expect(PING_REACH.shot).toBeCloseTo(hearingRange(CUE_INFO.shot.reach, PING_HEARD, true), 6);
    expect(PING_REACH.blast).toBeCloseTo(hearingRange(CUE_INFO.explode.reach, PING_HEARD, true), 6);
    expect(PING_REACH.step).toBeCloseTo(hearingRange(CUE_INFO.step.reach, PING_HEARD, true), 6);
    // A blast carries further than a shot, a shot than a running step.
    expect(PING_REACH.blast).toBeGreaterThan(PING_REACH.shot);
    expect(PING_REACH.shot).toBeGreaterThan(PING_REACH.step);
  });

  test("the player's own grenades never ping; anyone else's blast out of sight does", () => {
    const sim = rangeSim({ rules: { botsAi: false } });
    const me = addAt(sim, 5.5, 4.5, { name: "Player" });
    const ui = new UiEvents(sim, unseen(me.id, me.x, me.y));
    sim.events.emit("explode", { grenadeId: 1, ownerId: me.id, x: 12, y: 4.5, z: 0.1, radius: 4.5 });
    sim.events.emit("flash", { grenadeId: 2, ownerId: me.id, x: 12, y: 4.5, z: 0.1 });
    expect(ui.counts.pings).toBe(0);
    sim.events.emit("explode", { grenadeId: 3, ownerId: 77, x: 12, y: 4.5, z: 0.1, radius: 4.5 });
    expect(ui.counts.pings).toBe(1);
    expect(ui.newPings[0]).toMatchObject({ kind: "blast", x: 12, y: 4.5 });
  });

  test("each ping becomes thin sound fronts on the floor (a double front for shots and blasts)", () => {
    const glow = new Particles(64);
    const fresh: Ping[] = [
      { x: 3, y: 4, kind: "shot", age: 0, life: 1 },
      { x: 6, y: 1, kind: "step", age: 0, life: 1 },
    ];
    expect(spawnPingRings(glow, fresh)).toBe(3);
    expect(fresh).toHaveLength(0);
    glow.update(0.05);
    const batch = glow.batch();
    const kinds = new Set<number>();
    for (let i = 0; i < batch.count; i++) kinds.add(Math.floor(batch.data[i * 12 + 11]! + 0.001));
    expect([...kinds]).toEqual([GLOW_KIND.Front]);
    // The line's width in metres rides in the stretch slot.
    expect(batch.data[10]).toBeCloseTo(PING_LOOK.shot.width, 6);
  });
});
