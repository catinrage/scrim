/**
 * The audio director hears every sim event (audio/director.ts): it listens to
 * the cue handlers' own list (audio/cues.ts CUE_EVENTS: one handler per
 * event, the compiler insists), so an appended event is heard as soon as it
 * has a handler. A hand-kept list fell behind P2 and the crouch round: the
 * bang's ringing (it comes with the local player's `deafened` status) and
 * the crouch's rustle (`stance`) were never played.
 */
import { describe, expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
import { CUE_EVENTS } from "../src/audio/cues";
import type { ClientContext } from "../src/client/system";
import type { SimEventType } from "../src/sim/events";
import { Sim } from "../src/sim/sim";
import { RANGE } from "./sim-fixtures";

describe("the audio director's ears", () => {
  test("the cues handle every event the sim announces, the appended ones too", () => {
    const appended: readonly SimEventType[] = ["spawn", "shot", "explode", "flash", "stance", "status", "statusEnd", "heal", "tile", "sighting", "give"];
    for (const type of appended) expect(CUE_EVENTS).toContain(type);
    expect(new Set(CUE_EVENTS).size).toBe(CUE_EVENTS.length);
  });

  test("attached to a game, it listens to every one of them", () => {
    const sim = new Sim(RANGE, { seed: 1 });
    const heard: string[] = [];
    const events = { on: (type: string) => (heard.push(type), () => {}) };
    const game = { localId: -1, sim: { map: sim.map, events } } as unknown as ClientContext;
    const director = new AudioDirector();
    director.attach(game);
    expect([...heard].sort()).toEqual([...CUE_EVENTS].sort());
    director.detach();
  });
});

describe("the spinning guns' loops hear only their own rounds", () => {
  test("a rifle fired with a minigun slung never counts as the minigun firing; the minigun's own round does", () => {
    const sim = new Sim(RANGE, { seed: 1 });
    const handlers = new Map<string, (payload: unknown) => void>();
    const events = { on: (type: string, fn: (payload: unknown) => void) => (handlers.set(type, fn), () => {}) };
    const game = { localId: -1, sim: { map: sim.map, events, state: sim.state } } as unknown as ClientContext;
    const director = new AudioDirector();
    director.attach(game);
    const lastShot = (director.spins as unknown as { lastShot: Map<number, number> }).lastShot;
    const shot = (weapon: string) => handlers.get("shot")?.({ soldierId: 7, weapon, x: 0, y: 0, z: 1.4, angle: 0, burst: 0, mag: 10 });
    shot("m4a4");
    expect(lastShot.has(7)).toBe(false);
    shot("m134");
    expect(lastShot.has(7)).toBe(true);
    director.detach();
  });
});
