/**
 * A guest's inputs held to their bounds (docs/plan M8b piece 4): a command's numbers — however a client made them up —
 * come out finite and in range, it drives no soldier but its own, and what it says of its picture's age is held to
 * the cap.
 */
import { describe, expect, test } from "bun:test";
import { mapForMode } from "../src/maps";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { stepsTaken, type Slot } from "../src/server/command-buffer";
import { MatchServer } from "../src/server/match-server";
import { AIM_ANGLE_MOST, AIM_DIST_MAX, idleCommand, sanitizeCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";

const SANDBOX: MatchRecipe = { mode: "sandbox", map: mapForMode("sandbox"), bots: [1, 1], seed: 3, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };

function guest(server: MatchServer, soldier: number) {
  const link = loopback<ClientMessage, ServerMessage>();
  link.client.receive(() => {});
  server.connect(link.server, { soldier, operator: false });
  return (tick: number, pairs: [number, Command][]) => link.client.send({ t: "cmd", tick, commands: pairs } as ClientMessage);
}

describe("a command's numbers", () => {
  test("whatever a client writes, the sim takes finite numbers in range", () => {
    const wild = { moveX: Number.POSITIVE_INFINITY, moveY: 1e308, aimAngle: 1e300, aimDist: -5, buttons: 2 ** 40, slot: 9999, aimZ: Number.NaN, item: -3, seat: 1e9 } as Command;
    const c = sanitizeCommand(wild);
    for (const v of [c.moveX, c.moveY, c.aimAngle, c.aimDist, c.buttons, c.slot]) expect(Number.isFinite(v)).toBe(true);
    expect(Math.hypot(c.moveX, c.moveY)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.aimAngle)).toBeLessThanOrEqual(AIM_ANGLE_MOST);
    expect(c.aimDist).toBeGreaterThanOrEqual(0);
    expect(c.aimDist).toBeLessThanOrEqual(AIM_DIST_MAX);
    expect(c.slot).toBe(-1);
    expect(c.aimZ).toBeUndefined();
    expect(c.seat).toBe(-1);
    // An aim angle past its range is the same direction, within a turn (on the grid the sim holds an aim to).
    const far = sanitizeCommand({ ...idleCommand(), aimAngle: 60 });
    expect(Math.abs(far.aimAngle)).toBeLessThanOrEqual(Math.PI);
    expect(Math.cos(far.aimAngle)).toBeCloseTo(Math.cos(60), 4);
    // (One within it is as it was: a client's own are atan2's.)
    expect(sanitizeCommand({ ...idleCommand(), aimAngle: 3 }).aimAngle).toBe(3);
  });

  test("over a link: a guest's wild command leaves its soldier finite, and another's soldier untouched", () => {
    const server = new MatchServer(SANDBOX);
    const me = server.players[0]!;
    const other = server.sim.state.soldiers.find((s) => s.id !== me)!;
    const was = { x: other.x, y: other.y, aim: other.aim };
    const send = guest(server, me);
    const wild = { moveX: Number.NaN, moveY: 1e308, aimAngle: -1e290, aimDist: Number.POSITIVE_INFINITY, buttons: -1, slot: 2.5 } as Command;
    for (let t = 1; t <= 20; t++) {
      send(t, [
        [me, wild],
        [other.id, { ...idleCommand(1), moveX: 1 }],
      ]);
      server.step();
    }
    const s = server.sim.soldier(me)!;
    for (const v of [s.x, s.y, s.vx, s.vy, s.aim, s.aimDist]) expect(Number.isFinite(v)).toBe(true);
    expect(Math.abs(s.aim)).toBeLessThanOrEqual(AIM_ANGLE_MOST);
    expect({ x: other.x, y: other.y, aim: other.aim }).toEqual(was);
  });
});

describe("the age of a step's picture", () => {
  test("is held to the link's delay, a step run late too: its picture's age and how late it ran, no more than the cap", () => {
    const own = 3;
    const at = (tick: number, age: number): Slot => ({ tick, commands: [[own, idleCommand(0.5)]], age });
    const judged = (ran: Slot[], cap: number) => {
      const out = new Map<number, Command>();
      stepsTaken(ran, 100, own, false, new Set([own]), new Set(), out, { cap, exists: () => true });
      const c = out.get(own)!;
      return c.steps ? c.steps.map((s) => s?.rewind) : [c.rewind];
    };
    // On time: as old as it says, within the cap.
    expect(judged([at(100, 6)], 10)).toEqual([6]);
    expect(judged([at(100, 14)], 10)).toEqual([10]);
    // Run late (two ticks' steps in one): each as old as it was and as late as it ran — the cap still holds.
    expect(judged([at(98, 5), at(99, 5)], 20)).toEqual([7, 6]);
    expect(judged([at(98, 5), at(99, 5)], 6)).toEqual([6, 6]);
  });

  test("a client that watches drives nobody, and an operator only soldiers there are", () => {
    const out = new Map<number, Command>();
    stepsTaken([{ tick: 5, commands: [[-1, idleCommand()], [7, idleCommand()]], age: Number.NaN }], 5, -1, false, new Set(), new Set(), out);
    expect([...out.keys()]).toEqual([]);
    stepsTaken([{ tick: 5, commands: [[7, idleCommand()], [8, idleCommand()]], age: Number.NaN }], 5, -1, true, new Set(), new Set(), out, { cap: 10, exists: (id) => id === 8 });
    expect([...out.keys()]).toEqual([8]);
  });
});
