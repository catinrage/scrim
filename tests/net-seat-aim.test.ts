/**
 * The player's own seat answers at once, whatever the ping (the owner, 2026-10-07: "when ping is high … even the
 * client's own things feel slow — like rotating the gun pointer"; client/net/prediction-seat.ts). The real `Game` on
 * a link of ping 250 ± 20 and 400 ± 40 (client/net/lag.ts: the server in the page, on the link's time), against the
 * same game alone, its player in a seat:
 *
 * - **a manned gun** (an M2 nest) and **a vehicle's turret** (a Humvee's ring): the gun as the picture draws it starts
 *   to turn on the frame the aim moves, as alone, and follows a sweeping aim no further behind than alone — while the
 *   server's own gun turns a round trip later; the gun's shot is heard on the frame of the click, once;
 * - **the drone**: it starts to turn to where it is pointed, and to fly where its stick says, on the frame of it, as
 *   alone, and the feed's camera goes with it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { Game } from "../src/client/game";
import type { LagOptions } from "../src/client/net/lag";
import { mountAt, mountFrame, type Crewed } from "../src/client/mounts";
import { PREDICTED } from "../src/client/replica-driver";
import { angleDiff } from "../src/core/math";
import { DRONES } from "../src/sim/content";
import { launchDrone } from "../src/sim/drone/drone";
import type { DroneEntity } from "../src/sim/drone/types";
import type { MapDef } from "../src/sim/map-types";
import { EMPLACEMENT } from "../src/sim/seats/emplacement";
import { takeSeat } from "../src/sim/seats/seats";
import type { CrewedEntity } from "../src/sim/seats/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { DRONE_FIELD_DEF } from "./drone-fixtures";
import { EMPLACEMENT_RANGE_DEF, NEST } from "./emplacement-fixtures";
import { gamesToEnd, type FakeRenderer, type ScriptedInput } from "./game-fixtures";
import { HUMVEE_AT, YARD_DEF } from "./vehicle-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const FPS = 60;
const LINKS: readonly (readonly [string, LagOptions])[] = [
  ["ping 250 ± 20", { ping: 250, jitter: 20, seed: 5 }],
  ["ping 400 ± 40", { ping: 400, jitter: 40, seed: 5 }],
];

interface Seated {
  readonly game: Game;
  readonly input: ScriptedInput;
  /** The id of what the player sits in. */
  readonly id: number;
  frames(n: number): void;
}

/** A game on `map`, alone or on `net`; `seat(game)` puts its player in a seat (in the server's sim) and says what in. */
function play(map: MapDef, seat: (game: Game) => number, net?: LagOptions): Seated {
  const { game, renderer, input } = games.make({ map, seed: 3, prefs: {}, bots: [0, 1], settings: { botsAi: false, godMode: true }, ...(net ? { net } : {}) });
  input.mouseInside = true;
  const frames = (n: number): void => {
    for (let f = 0; f < n; f++) {
      game.advance(1 / FPS);
      (renderer as FakeRenderer).frames.length = 0;
      input.endFrame();
    }
  };
  frames(2 * FPS);
  const id = seat(game);
  frames(3 * FPS);
  return { game, input, id, frames };
}

/** Frames until `done()` holds (1: the very next frame), at most `most`; -1: never. */
function until(p: Seated, done: () => boolean, most = 90): number {
  for (let f = 1; f <= most; f++) {
    p.frames(1);
    if (done()) return f;
  }
  return -1;
}

// ------------------------------------------------------------------ a manned gun, a turret

/** Mount 0 of what the player mans as the picture draws it this frame (the replica's record, the game's blend). */
function drawnMount(p: Seated): { x: number; y: number; yaw: number } {
  const e = p.game.sim.world.get(p.id) as unknown as Crewed;
  return mountAt(e, 0, p.game.interp, p.game.driver.alpha, mountFrame());
}

/** The server's own gun (the sim that is stepped). */
const serverYaw = (p: Seated): number => (p.game.authority.world.get(p.id) as unknown as CrewedEntity).mounts[0]!.yaw;

/** Aim at the point `reach` m from the gun's pivot along `angle`. */
function aimFrom(p: Seated, angle: number, reach = 9): void {
  const at = drawnMount(p);
  p.game.aimOverride = { x: at.x + Math.cos(angle) * reach, y: at.y + Math.sin(angle) * reach };
}

const nest = (game: Game): number => {
  const sim = game.authority;
  const e = sim.world.all(EMPLACEMENT)[0]!;
  expect(takeSeat(sim, sim.soldier(game.localId)!, e, 0)).toBe(true);
  return e.id;
};

const turret = (game: Game): number => {
  const sim = game.authority;
  const e = sim.world.all(VEHICLE)[0]!;
  // The Humvee's ring: its gunner's seat.
  expect(takeSeat(sim, sim.soldier(game.localId)!, e, 1)).toBe(true);
  return e.id;
};

const GUNS: readonly (readonly [string, MapDef, (game: Game) => number, number])[] = [
  ["a manned M2 nest", { ...EMPLACEMENT_RANGE_DEF, entities: [{ kind: "mg", x: NEST.x, y: NEST.y, angle: 0, params: { team: 0 } }] }, nest, 0.7],
  ["a Humvee's turret", { ...YARD_DEF, entities: [{ kind: "humvee", x: HUMVEE_AT.x, y: HUMVEE_AT.y, angle: 0 }] }, turret, 1.2],
];

/** The gun's response, frame by frame: frames until it starts to turn after the aim jumps, and how far behind a sweeping aim it is drawn (mean and worst, rad). */
function gunFeel(p: Seated, sweep: number) {
  aimFrom(p, 0);
  p.frames(FPS);
  const before = drawnMount(p).yaw;
  // The aim jumps half a radian: the gun starts toward it.
  aimFrom(p, 0.5);
  const turns = until(p, () => angleDiff(before, drawnMount(p).yaw) > 1e-6);
  const serverTurns = serverYaw(p);
  aimFrom(p, 0);
  p.frames(2 * FPS);
  // A sweep across the arc, slower than the gun traverses: how far behind it the gun is drawn.
  let sum = 0;
  let worst = 0;
  let server = 0;
  const n = 3 * FPS;
  for (let f = 0; f < n; f++) {
    const want = sweep * Math.sin((f / FPS) * 1.2);
    aimFrom(p, want);
    p.frames(1);
    const gap = Math.abs(angleDiff(drawnMount(p).yaw, want));
    sum += gap;
    worst = Math.max(worst, gap);
    server = Math.max(server, Math.abs(angleDiff(serverYaw(p), want)));
  }
  return { turns, mean: sum / n, worst, server, serverTurns };
}

describe("a manned gun and a turret, at any ping", () => {
  for (const [what, map, seat, sweep] of GUNS) {
    for (const [name, link] of LINKS) {
      test(`${what}, ${name}: it turns on the frame the aim moves and follows a sweep as alone — the server's a round trip later`, () => {
        const alone = gunFeel(play(map, seat), sweep);
        const p = play(map, seat, link);
        expect(p.game.driver.own).not.toBeNull();
        const r = gunFeel(p, sweep);
        expect(alone.turns).toBeGreaterThan(0);
        expect(r.turns).toBeGreaterThan(0);
        expect(r.turns).toBeLessThanOrEqual(alone.turns + 1);
        expect(r.mean).toBeLessThan(alone.mean + 0.01);
        expect(r.worst).toBeLessThan(alone.worst + 0.03);
        // The record the HUD, the effects and the soldier read: the soldier faces where its gun points.
        const me = p.game.sim.soldier(p.game.localId)!;
        expect(me.aim).toBe((p.game.sim.world.get(p.id) as unknown as CrewedEntity).mounts[0]!.yaw);
        // (The link really takes time: the server's gun is far behind the sweep, and had not started as the drawn one did.)
        expect(r.server).toBeGreaterThan(alone.worst + 0.1);
      }, 60_000);
    }
  }

  test("the gun's shot, ping 250: heard on the frame of the click — its flash, its sound — and once: the server's copy is not heard again", () => {
    const [, map, seat] = GUNS[0]!;
    const p = play(map, seat, LINKS[0]![1]);
    aimFrom(p, 0);
    p.frames(FPS);
    const heard: { predicted: boolean; frame: number }[] = [];
    let frame = 0;
    p.game.sim.events.on("shot", (e, at) => {
      if (e.soldierId === p.game.localId && e.mountId === p.id) heard.push({ predicted: at.seq === PREDICTED, frame });
    });
    let made = 0;
    p.game.authority.events.on("shot", (e) => void (e.soldierId === p.game.localId && e.mountId === p.id && made++));
    p.input.down.add("fire");
    p.input.pressedNow.add("fire");
    for (; frame < 20; frame++) p.frames(1);
    p.input.down.delete("fire");
    p.frames(2 * FPS);
    expect(heard[0]).toEqual({ predicted: true, frame: 0 });
    expect(made).toBeGreaterThan(2);
    // Every one of them heard once, the prediction's.
    expect(heard.length).toBe(made);
    expect(heard.every((h) => h.predicted)).toBe(true);
  }, 60_000);
});

// ------------------------------------------------------------------ the drone

/** A kit's drone put up beside the player, the player at its controls: once it flies, it is the drone. */
const pilot = (game: Game): number => {
  const sim = game.authority;
  const s = sim.soldier(game.localId)!;
  const e = launchDrone(sim, DRONES.get("quad"), s, { x: s.x + 1.5, y: s.y, z: 0, angle: 0 }, -1);
  expect(takeSeat(sim, s, e, 0)).toBe(true);
  return e.id;
};

/** The drone as the picture draws it this frame. */
function drawnDrone(p: Seated): { x: number; y: number; angle: number } {
  const e = p.game.sim.world.get(p.id) as unknown as DroneEntity;
  return p.game.interp.pose(e.id, e.x, e.y, e.z, e.angle, p.game.driver.alpha, { x: 0, y: 0, z: 0, angle: 0 });
}

/** The drone's response: frames until it starts to turn after it is pointed elsewhere, and to move after its stick is pushed; the feed's camera, where the drawn drone is. */
function droneFeel(p: Seated) {
  const at = drawnDrone(p);
  p.game.aimOverride = { x: at.x + 10, y: at.y };
  p.frames(2 * FPS);
  expect((p.game.sim.world.get(p.id) as unknown as DroneEntity).mode).toBe("fly");
  const facing = drawnDrone(p).angle;
  const here = drawnDrone(p);
  p.game.aimOverride = { x: here.x, y: here.y + 10 };
  const turns = until(p, () => angleDiff(facing, drawnDrone(p).angle) > 1e-6);
  p.frames(FPS);
  const still = drawnDrone(p);
  p.input.move = { x: 1, y: 0 };
  const flies = until(p, () => drawnDrone(p).x > still.x + 1e-6);
  p.frames(10);
  const drawn = drawnDrone(p);
  const follow = p.game.camera.follow;
  const server = p.game.authority.world.get(p.id) as unknown as DroneEntity;
  p.input.move = { x: 0, y: 0 };
  return { turns, flies, camera: follow ? Math.hypot(follow.x - drawn.x, follow.y - drawn.y) : Infinity, server: drawn.x - server.x };
}

describe("the drone, at any ping", () => {
  const field: MapDef = { ...DRONE_FIELD_DEF, entities: [] };
  for (const [name, link] of LINKS) {
    test(`${name}: it turns where it is pointed and flies where its stick says on the frame of it, as alone — and the feed's camera goes with it`, () => {
      const alone = droneFeel(play(field, pilot));
      const r = droneFeel(play(field, pilot, link));
      expect(alone.turns).toBeGreaterThan(0);
      expect(alone.flies).toBeGreaterThan(0);
      expect(r.turns).toBeGreaterThan(0);
      expect(r.turns).toBeLessThanOrEqual(alone.turns + 1);
      expect(r.flies).toBeGreaterThan(0);
      expect(r.flies).toBeLessThanOrEqual(alone.flies + 1);
      expect(r.camera).toBeLessThan(1e-6);
      // (The server's drone is behind the one drawn: it has not had the stick as long.)
      expect(r.server).toBeGreaterThan(0.1);
    }, 60_000);
  }
});
