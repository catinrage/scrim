/**
 * A round of the player's own, predicted (client/net/prediction-events.ts): its shot is heard at the click, and what
 * it struck comes with the server's word a round trip later — in a frame that shows no shot of its shooter's (the
 * server's copy is not heard again). The tracer clocks (client/tracer.ts `HeardShots`; the effects' and the audio's
 * keep one each) take a blow whose shot was not shown that frame, in a frame where a shot was heard and not seen (a
 * server's `sound`: an unseen shooter's), for a round that flew from where that shot rang out. A blow of the player's
 * own round is never that: it flew from the player's own muzzle, whoever else fired unseen in the frame it came.
 */
import { describe, expect, test } from "bun:test";
import { AudioDirector } from "../src/audio/director";
import { PREDICTED } from "../src/client/replica-driver";
import type { ClientContext } from "../src/client/system";
import { HeardShots, TRACER_SPEED, TracerClock } from "../src/client/tracer";
import { Emitter, type EventStamp } from "../src/core/events";
import type { SimEventMap } from "../src/sim/events";
import { Sim } from "../src/sim/sim";
import { RANGE } from "./sim-fixtures";

const ME = 3;
const OTHER = 8;
/** The player's muzzle, and a wall six metres from it. */
const MUZZLE = { x: 10, y: 10 };
const WALL = { x: 16, y: 10 };
const shotOf = (soldierId: number, x: number, y: number): SimEventMap["shot"] => ({ soldierId, weapon: "carbine", x, y, z: 1.2, angle: 0, burst: 0, mag: 20 }) as SimEventMap["shot"];
/** A shot heard and not seen, sixty metres east of the wall: nobody's. */
const HEARD: SimEventMap["sound"] = { of: "shot", x: 76, y: 10, z: 1.2, by: -1, item: "carbine" };
const FROM_MUZZLE = 6 / TRACER_SPEED;
const FROM_HEARD = 60 / TRACER_SPEED;
/** A stamp of the server's, one of its filter's own news (said ahead of the tick's events: under 0 too), and the prediction's. */
const SERVERS: EventStamp = { tick: 100, seq: 0 };
const FILTERS: EventStamp = { tick: 100, seq: -1 };
const OWN: EventStamp = { tick: 100, seq: PREDICTED };

describe("what a round of the player's own struck, in a frame where an unseen shooter's shot is heard", () => {
  test("the heard-shots book: a shooter whose shot was said ahead of the server's word is never one heard and not seen", () => {
    const heard = new HeardShots();
    heard.onShot(ME, OWN);
    // The frame of the click ends; a round trip passes.
    for (let i = 0; i < 12; i++) heard.turn();
    heard.onSound(HEARD);
    expect(heard.from(ME)).toBeNull();
    // Anybody else's blow in that frame flew from where the shot rang out.
    expect(heard.from(OTHER)).toEqual({ x: HEARD.x, y: HEARD.y });
    // One shown by the server's word — whatever its stamp's number — is its own muzzle's this frame only, as ever.
    heard.onShot(OTHER, FILTERS);
    expect(heard.from(OTHER)).toBeNull();
    heard.turn();
    heard.onSound(HEARD);
    expect(heard.from(OTHER)).toEqual({ x: HEARD.x, y: HEARD.y });
    expect(heard.from(ME)).toBeNull();
  });

  test("a tracer clock: the blow waits for the flight from the player's own muzzle, not from where the other shot rang out", () => {
    const ev = new Emitter<SimEventMap>();
    const clock = new TracerClock();
    clock.follow(ev);
    // The click: the prediction says the shot.
    ev.publish("shot", shotOf(ME, MUZZLE.x, MUZZLE.y), OWN);
    for (let i = 0; i < 12; i++) clock.advance(1 / 60);
    // The frame the server's word of the round comes: its own copy of the shot is not heard — and a shot is, far off.
    ev.publish("sound", HEARD, SERVERS);
    expect(clock.delay(ME, "carbine", WALL.x, WALL.y)).toBeCloseTo(FROM_MUZZLE, 9);
    // (A body felled in that frame by a shooter never shown waits for the round from where it rang out.)
    expect(clock.delay(OTHER, "carbine", WALL.x, WALL.y)).toBeCloseTo(FROM_HEARD, 9);
  });

  test("a tracer clock: a shooter shown by the server's word a while ago, then heard and not seen, is timed from where it was heard", () => {
    const ev = new Emitter<SimEventMap>();
    const clock = new TracerClock();
    clock.follow(ev);
    for (const stamp of [SERVERS, FILTERS]) {
      ev.publish("shot", shotOf(OTHER, MUZZLE.x, MUZZLE.y), stamp);
      for (let i = 0; i < 12; i++) clock.advance(1 / 60);
      ev.publish("sound", HEARD, SERVERS);
      expect(clock.delay(OTHER, "carbine", WALL.x, WALL.y)).toBeCloseTo(FROM_HEARD, 9);
      clock.advance(1 / 60);
    }
  });

  test("the audio's clock: the blow's sound is timed from the player's own muzzle too", () => {
    const sim = new Sim(RANGE, { seed: 1 });
    const handlers = new Map<string, (payload: unknown, stamp: EventStamp) => void>();
    const events = { on: (type: string, fn: (payload: unknown, stamp: EventStamp) => void) => (handlers.set(type, fn), () => {}) };
    // (A game as far as the director's frame reads it before it has a sound to make: nobody at the controls.)
    const game = { localId: ME, sim: { map: sim.map, events, state: sim.state, soldier: () => undefined }, camera: { x: 0, y: 0, viewHeight: 15 }, aspect: () => 16 / 9 } as unknown as ClientContext;
    const director = new AudioDirector();
    director.attach(game);
    handlers.get("shot")!(shotOf(ME, MUZZLE.x, MUZZLE.y), OWN);
    for (let i = 0; i < 12; i++) director.update();
    handlers.get("sound")!(HEARD, SERVERS);
    expect(director.muzzleOf(ME)).toEqual(MUZZLE);
    expect(director.muzzleOf(OTHER)).toEqual({ x: HEARD.x, y: HEARD.y });
    director.detach();
  });
});
