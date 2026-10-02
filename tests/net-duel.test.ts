/**
 * A scripted duel over two links that take time (client/net/timeline.ts;
 * docs/plan M8a): two players, each on a link of ping 100 ± 10 and at its
 * own frame rate, walk into the open and shoot it out; the server on its own
 * clock is the one truth. It reads the same on both clients, within the
 * latency:
 *
 * - both hear every shot, hit and death the server made — the same events,
 *   the same stamps, in the same order — each about a way's time and the
 *   play-out after the server made it, and within a few frames of the other;
 * - what each draws of the other at the moment a round lands is where the
 *   server had that body on that tick (the others are drawn in the past, on
 *   the server's own timeline with their events), and what it draws of
 *   itself is ahead of the server's by no more than it runs in the latency;
 * - when the match stands still, both replicas are the server's state (but
 *   for each player's own body, which its commands still run ahead with).
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { SimEventType } from "../src/sim/events";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import { NetWorld, type NetClient } from "./lag-fixtures";

const PAIR: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [0, 0], seed: 8, options: { players: [{ name: "A", team: 0 }, { name: "B", team: 1 }], rules: { botsAi: false } } };
/** On the courtyard's open sand: seven metres apart, nothing between. */
const SPOT = { ax: 24.5, bx: 31.5, y: 14.5 } as const;
const DUEL: readonly SimEventType[] = ["shot", "hit", "death", "spawn"];
const LINK = { ping: 100, jitter: 10 } as const;

interface Heard {
  readonly key: string;
  /** The world's time as it was heard (ms). */
  readonly at: number;
}

describe("a scripted duel on two links of ping 100 ± 10", () => {
  test("it reads the same on both clients, within the latency", () => {
    const world = new NetWorld(PAIR);
    const sim = world.server.sim;
    const [idA, idB] = world.server.players as [number, number];
    sim.dispatch({ type: "teleport", id: idA, x: SPOT.ax, y: SPOT.y });
    sim.dispatch({ type: "teleport", id: idB, x: SPOT.bx, y: SPOT.y });
    /** Where the server had each body after each of its ticks (by the sim's tick: what an event is stamped with). */
    const truth = new Map<number, Map<number, { x: number; y: number }>>();
    const step = sim.step.bind(sim);
    sim.step = (commands: CommandSet, actions) => {
      step(commands, actions);
      truth.set(sim.state.tick, new Map(sim.state.soldiers.map((s) => [s.id, { x: s.x, y: s.y }])));
    };
    // The script, by the server's tick: both sidestep, turning with each other; A opens fire first, B answers.
    const play = (me: number, other: number, from: number) => (tick: number, c: NetClient): Command => {
      const mine = c.replica.soldier(me);
      const theirs = c.replica.soldier(other);
      const aimAngle = mine && theirs ? Math.atan2(theirs.y - mine.y, theirs.x - mine.x) : 0;
      const aimDist = mine && theirs ? Math.hypot(theirs.x - mine.x, theirs.y - mine.y) : 7;
      return { ...idleCommand(aimAngle), aimDist, moveY: Math.floor(tick / 48) % 2 === 0 ? 1 : -1, buttons: tick >= from && tick % 64 < 40 ? BUTTON.Fire : 0 };
    };
    const a = world.join({ lag: { ...LINK, seed: 21 }, fps: 60, play: play(idA, idB, 64) });
    const b = world.join({ lag: { ...LINK, seed: 22 }, fps: 165, phase: 3, play: play(idB, idA, 160) });
    const made: Heard[] = [];
    sim.events.onAny((type, _payload, stamp) => {
      if (DUEL.includes(type)) made.push({ key: `${stamp.tick}.${stamp.seq} ${type}`, at: world.ms });
    });
    /** What a client heard, and how far what it drew then was from where the server had each body on that tick. */
    const heard = new Map<NetClient, Heard[]>([[a, []], [b, []]]);
    const off = { other: 0, own: 0, hits: 0 };
    for (const c of [a, b]) {
      const [me, other] = c === a ? [idA, idB] : [idB, idA];
      c.replica.events.onAny((type, _payload, stamp) => {
        if (!DUEL.includes(type)) return;
        heard.get(c)!.push({ key: `${stamp.tick}.${stamp.seq} ${type}`, at: world.ms });
        if (type !== "hit") return;
        // The state the event belongs to is the one shown, and the other's body in it is the server's of that tick.
        expect(c.replica.state.tick).toBe(stamp.tick);
        const at = truth.get(stamp.tick)!;
        const theirs = c.replica.soldier(other)!;
        const mine = c.drawn(me)!;
        off.other = Math.max(off.other, Math.hypot(theirs.x - at.get(other)!.x, theirs.y - at.get(other)!.y));
        off.own = Math.max(off.own, Math.hypot(mine.x - at.get(me)!.x, mine.y - at.get(me)!.y));
        off.hits++;
      });
    }
    world.run(9000);
    // The match stands still: all that is on its way arrives and is shown.
    world.server.pace(0);
    world.run(1500);

    const keys = (list: readonly Heard[]): string[] => list.map((e) => e.key);
    expect(made.filter((e) => e.key.endsWith("death")).length).toBeGreaterThanOrEqual(1);
    expect(made.filter((e) => e.key.endsWith("shot")).length).toBeGreaterThan(30);
    expect(off.hits).toBeGreaterThan(10);
    // The same duel, event for event.
    expect(keys(heard.get(a)!)).toEqual(keys(made));
    expect(keys(heard.get(b)!)).toEqual(keys(made));
    // Each heard a way's time (50 ± 5 ms) and the play-out (33 ms) after the server made it — a frame more at most —
    // and the two within a few frames of each other.
    const lateA = heard.get(a)!.map((e, i) => e.at - made[i]!.at);
    const lateB = heard.get(b)!.map((e, i) => e.at - made[i]!.at);
    for (const late of [lateA, lateB]) {
      expect(Math.min(...late)).toBeGreaterThanOrEqual(45);
      expect(Math.max(...late)).toBeLessThanOrEqual(LINK.ping + 20);
    }
    expect(Math.max(...lateA.map((t, i) => Math.abs(t - lateB[i]!)))).toBeLessThanOrEqual(40);
    // What each drew as a round landed: the other where the server had it on that tick, to the bit; itself ahead of
    // the server's by no more than it sidesteps in the latency (a fifth of a second at 5 m/s is a metre).
    expect(off.other).toBe(0);
    expect(off.own).toBeGreaterThan(0.05);
    expect(off.own).toBeLessThan(1);
    // And nothing was mispredicted on the way but where a round, a death or a respawn moved the body (the server's doing).
    for (const c of [a, b]) {
      const net = c.driver.net()!;
      expect(net.exact).toBeGreaterThan(0.97);
      expect(world.server.commandsOf(c.seat)!.late).toBe(0);
      // The replica is the server's state — once the player's own body is as the server sent it, not as it is predicted
      // (the commands sampled for ticks the server has not made yet are still ahead of it).
      c.driver.timing!.prediction!.restore();
      expect(c.replica.stateHash()).toBe(sim.stateHash());
    }
    world.close();
  }, 60_000);
});
