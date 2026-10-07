/**
 * A guest's inputs held to their bounds (docs/plan M8b piece 4): a command's numbers — however a client made them up —
 * come out finite and in range, it drives no soldier but its own, and what it says of its picture's age is held to
 * the cap.
 */
import { describe, expect, test } from "bun:test";
import { mapForMode } from "../src/maps";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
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
    // An aim angle past its range is the same direction, within a turn.
    const far = sanitizeCommand({ ...idleCommand(), aimAngle: 60 });
    expect(Math.abs(far.aimAngle)).toBeLessThanOrEqual(Math.PI);
    expect(Math.cos(far.aimAngle)).toBeCloseTo(Math.cos(60), 9);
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
