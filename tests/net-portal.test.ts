/**
 * Through a portal on a link that takes time (client/net/prediction.ts
 * `LEAP`; sim/portals/transit.ts): a transit is not the prediction's to show
 * — the camera, the aim point and the held keys follow the server's own
 * `transit` event (client/game.ts) — so the predicted body waits at the mouth
 * for the server's word, and is out of the other end in the frame that word
 * is shown. One jump, on the event; never a body drawn at the far end and
 * taken back, never one carried into the wall. (What the wait costs — a round
 * trip and the buffer — is the price until transits are predicted with the
 * hands: docs/ARCHITECTURE.md "Seams left".)
 */
import { describe, expect, test } from "bun:test";
import { SNAP } from "../src/client/net/tuning";
import { idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import { SOLDIER_RADIUS } from "../src/sim/types";
import { NetWorld } from "./lag-fixtures";
import { PORTAL_YARD_DEF, yardPair } from "./portal-fixtures";

/** The portal yard, one player and nobody else. */
const YARD: MatchRecipe = { mode: "sandbox", map: PORTAL_YARD_DEF, bots: [0, 0], seed: 3, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };
const NORTH = -Math.PI / 2;
/** The server tick from which the player holds "north" (a second and a half in: the clocks have settled). */
const GO = 96;

describe("the player's own soldier through a portal, at ping 100 ± 10", () => {
  test("it waits at the mouth for the server's word, then is out of the other end: one jump, in the frame the transit is heard", () => {
    const world = new NetWorld(YARD);
    const sim = world.server.sim;
    const id = world.server.players[0]!;
    // South of the blue portal (on the wall's south face at x = 8, y = 5), which leads out of the orange one (x = 24, y = 11).
    const body = sim.soldier(id)!;
    Object.assign(body, { x: 8.2, y: 7, vx: 0, vy: 0, aim: NORTH });
    yardPair(sim, id);
    const walk: Command = { ...idleCommand(NORTH), moveY: -1, aimAngle: NORTH, aimDist: 5 };
    const client = world.join({ lag: { ping: 100, jitter: 10, seed: 21 }, play: (tick) => (tick >= GO ? walk : idleCommand(NORTH)) });
    /** The server's own transit of the soldier: the tick it was made on. */
    let made = -1;
    sim.events.on("transit", (e) => {
      if (e.what === "soldier" && e.id === id) made = made < 0 ? world.server.steps + 1 : Number.NaN;
    });
    /** The client's frames: where the body was drawn, and how many transits of it had been heard by then. */
    const frames: { x: number; y: number; heard: number; at: number }[] = [];
    let heard = 0;
    client.replica.events.on("transit", (e) => {
      if (e.what === "soldier" && e.id === id) heard++;
    });
    world.run(3000, (c) => {
      const p = c.drawn(id)!;
      frames.push({ x: p.x, y: p.y, heard, at: world.ms });
      // (What a correction leaves to be eased in is never a body's width.)
      expect(Math.hypot(c.driver.own?.ox ?? 0, c.driver.own?.oy ?? 0)).toBeLessThan(SNAP);
    });
    // The server took it through once, and the client heard that once.
    expect(made).toBeGreaterThan(GO);
    expect(heard).toBe(1);
    const through = frames.findIndex((f) => f.heard === 1);
    const before = frames.slice(0, through);
    const after = frames.slice(through);
    // Until the word is shown the body is on the blue side, south of the wall's face — never drawn at the far end, never in the wall.
    for (const f of before) {
      expect(f.x).toBeGreaterThan(7.5);
      expect(f.x).toBeLessThan(9);
      expect(f.y).toBeGreaterThan(5 + SOLDIER_RADIUS - 0.05);
    }
    // From the frame it is shown, out of the orange end (on the wall's west face at x = 24) — never back.
    for (const f of after) {
      expect(f.x).toBeGreaterThan(18);
      expect(f.x).toBeLessThan(24 - SOLDIER_RADIUS + 0.05);
    }
    // One jump in the whole picture: the transit's.
    let jumps = 0;
    for (let i = 1; i < frames.length; i++) if (Math.hypot(frames[i]!.x - frames[i - 1]!.x, frames[i]!.y - frames[i - 1]!.y) > 1) jumps++;
    expect(jumps).toBe(1);
    // It reached the mouth ahead of the server's soldier — it is predicted — and stood there for the server's word:
    // the lead and the play-out's buffer, nine or ten frames at this ping.
    const mouth = before.findIndex((f) => f.y < 5 + SOLDIER_RADIUS + 0.12);
    expect(mouth).toBeGreaterThan(0);
    const waited = through - mouth;
    expect(waited).toBeGreaterThanOrEqual(6);
    expect(waited).toBeLessThanOrEqual(14);
    for (const f of before.slice(mouth)) expect(Math.hypot(f.x - before[mouth]!.x, f.y - before[mouth]!.y)).toBeLessThan(0.15);
    // It was no stall of the link: the body moved in the frames before, and moves on in those after (its keys still
    // say north, and no client is here to carry them through the turn: client/portal-steer.ts).
    expect(before[mouth - 1]!.y - before[mouth]!.y).toBeGreaterThan(0.01);
    expect(after[0]!.y - after[4]!.y).toBeGreaterThan(0.2);
    // And the prediction is the server's again: where it has the body is where the server will.
    const prediction = client.driver.timing!.prediction!;
    expect(prediction.last).toBe(0);
    expect(client.driver.net()!.held).toBe(0);
    world.close();
  }, 60_000);
});
