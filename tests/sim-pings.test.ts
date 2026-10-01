/**
 * Team pings (sim/pings.ts): a command's ping lands for the pinger's side only, lasts its kind's life, is refused past
 * three in four seconds, rides an enemy its side sees ("Enemy spotted": following, then holding where it was last
 * seen) or a thing E acts on ("Item here"), falls back to the spot otherwise, and is deterministic.
 */
import { describe, expect, test } from "bun:test";
import { sanitizeCommand, type PingCommand } from "../src/sim/command";
import { PINGS } from "../src/sim/content";
import { PING, pingSeenBy } from "../src/sim/pings";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { freeForAll } from "../src/sim/teams/teams";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { PHYS } from "./sim-yards";
import { addPickup } from "./world-fixtures";

/** The physics yard: a tall wall at x 16, y 4–9; open sand along y 2.5. */
const yard = (): Sim => new Sim(PHYS, { seed: 5 });
const kind = (id: string): number => PINGS.index(id);
const ping = (k: string, x: number, y: number, target = -1): PingCommand => ({ kind: kind(k), x, y, target });
/** One tick with `s` pinging. */
const pingOnce = (sim: Sim, s: Soldier, p: PingCommand) => runTicks(sim, 1, () => new Map([[s.id, cmd({ ping: p })]]));
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const put = (s: Soldier, x: number, y: number): void => {
  s.x = x;
  s.y = y;
};

describe("a command's ping", () => {
  test("is checked: a known kind at a finite spot, a whole target id or none", () => {
    const go = ping("go", 3, 4, 7);
    expect(sanitizeCommand(cmd({ ping: go })).ping).toEqual(go);
    expect(sanitizeCommand(cmd({ ping: { ...go, target: 1.5 } })).ping?.target).toBe(-1);
    expect(sanitizeCommand(cmd({ ping: { ...go, kind: PINGS.size } })).ping).toBeUndefined();
    expect(sanitizeCommand(cmd({ ping: { ...go, x: Number.NaN } })).ping).toBeUndefined();
    expect("ping" in sanitizeCommand(cmd())).toBe(false);
  });

  test("lands for the pinger's side only, at the spot, for its kind's life", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 11.5, { team: 0 });
    const mate = addAt(sim, 4.5, 11.5, { team: 0 });
    const enemy = addAt(sim, 20.5, 11.5, { team: 1 });
    const log = pingOnce(sim, me, ping("go", 10.25, 6.5));
    const [p] = sim.state.pings;
    expect(p).toMatchObject({ by: me.id, team: 0, kind: "go", x: 10.25, y: 6.5, target: -1, at: sim.state.time, until: sim.state.time + 5 });
    expect(of(log, "ping")).toEqual([expect.objectContaining({ pingId: p!.id, soldierId: me.id, team: 0, kind: "go", x: 10.25, y: 6.5, target: -1 })]);
    expect([me, mate, enemy].map((s) => pingSeenBy(sim.state, s, p!))).toEqual([true, true, false]);
    runTicks(sim, ticks(4.9));
    expect(sim.state.pings).toHaveLength(1);
    runTicks(sim, ticks(0.2));
    expect(sim.state.pings).toEqual([]);
  });

  test("a free-for-all's soldier alone sees its pings", () => {
    const view = { teams: [{ def: "raiders", spawns: 0, score: 0 }], relations: freeForAll(1) };
    const p = { by: 3, team: 0 };
    expect(pingSeenBy(view, { id: 3, team: 0 }, p)).toBe(true);
    expect(pingSeenBy(view, { id: 4, team: 0 }, p)).toBe(false);
  });

  test("past three in four seconds a ping is refused (the pinger's cue), and allowed again once they age out", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 11.5);
    const log = runTicks(sim, 4, (i) => new Map([[me.id, cmd({ ping: ping("spot", 5 + i, 5) })]]));
    expect(of(log, "ping")).toHaveLength(PING.burst);
    expect(of(log, "pingRefused")).toEqual([expect.objectContaining({ soldierId: me.id, kind: "spot", x: 8, y: 5 })]);
    runTicks(sim, ticks(PING.window) - 3);
    expect(of(pingOnce(sim, me, ping("spot", 9, 5)), "ping")).toHaveLength(1);
  });

  test("is clamped to the map", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 11.5);
    pingOnce(sim, me, ping("danger", -40, 900));
    expect(sim.state.pings[0]).toMatchObject({ x: 0, y: sim.map.h });
  });
});

describe("what a ping rides", () => {
  test("on an enemy its side sees: 'Enemy spotted', following it while seen, then holding where it was last seen", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 11.5, { team: 0 });
    addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 19.5, 2.5, { team: 1, aim: Math.PI });
    runTicks(sim, 1);
    pingOnce(sim, me, ping("spot", 19, 3, enemy.id));
    const p = sim.state.pings[0]!;
    expect(p).toMatchObject({ kind: "spotted", target: enemy.id, seen: true, x: 19.5, y: 2.5 });
    put(enemy, 21.5, 2.5);
    runTicks(sim, ticks(6));
    // Still seen after its 5 s: it lasts while seen.
    expect(sim.state.pings[0]).toMatchObject({ seen: true, x: 21.5, y: 2.5 });
    // Behind the tall wall: held where it was last seen, 2 s more.
    put(enemy, 19.5, 6.5);
    runTicks(sim, 1);
    expect(sim.state.pings[0]).toMatchObject({ seen: false, x: 21.5, y: 2.5 });
    runTicks(sim, ticks(1.9));
    expect(sim.state.pings).toHaveLength(1);
    runTicks(sim, ticks(0.2));
    expect(sim.state.pings).toEqual([]);
  });

  test("an enemy its side does not see leaves the ping on the spot; a riding kind asked for alone falls back", () => {
    const sim = yard();
    const me = addAt(sim, 12.5, 2.5, { team: 0 });
    const hidden = addAt(sim, 19.5, 6.5, { team: 1 });
    runTicks(sim, 1);
    pingOnce(sim, me, ping("spot", 19, 6, hidden.id));
    expect(sim.state.pings[0]).toMatchObject({ kind: "spot", target: -1, x: 19, y: 6 });
    runTicks(sim, ticks(1.5));
    pingOnce(sim, me, ping("spotted", 14, 6));
    expect(sim.state.pings[1]).toMatchObject({ kind: "enemy", target: -1 });
    pingOnce(sim, me, ping("item", 14, 7));
    expect(sim.state.pings[2]).toMatchObject({ kind: "spot", target: -1 });
  });

  test("on a weapon on the floor: 'Item here', following it while it lies there", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 11.5);
    const gun = addPickup(sim, "carbine", 5.5, 11.5);
    pingOnce(sim, me, ping("spot", 5.4, 11.6, gun.id));
    expect(sim.state.pings[0]).toMatchObject({ kind: "item", target: gun.id, seen: true, x: 5.5, y: 11.5 });
    sim.world.remove(gun, "picked-up");
    runTicks(sim, 1);
    expect(sim.state.pings[0]).toMatchObject({ kind: "item", seen: false, x: 5.5, y: 11.5 });
  });
});

describe("determinism", () => {
  test("the same commands and pings make the same state, bots answering and pinging included", () => {
    const play = (): Sim => {
      const sim = yard();
      const me = addAt(sim, 2.5, 11.5, { team: 0 });
      for (const [x, y] of [[4.5, 7.5], [6.5, 12.5]] as const) addAt(sim, x, y, { team: 0, isBot: true });
      addAt(sim, 21.5, 11.5, { team: 1, isBot: true });
      const script: Record<number, PingCommand> = { 5: ping("go", 12.5, 11.5), 90: ping("defend", 10.5, 2.5), 200: ping("enemy", 20.5, 2.5), 330: ping("help", 3.5, 10.5) };
      runTicks(sim, 600, (i) => new Map([[me.id, cmd({ ping: script[i] })]]));
      return sim;
    };
    const a = play();
    const b = play();
    expect(a.state.nextPingId).toBeGreaterThan(4);
    expect(a.stateHash()).toBe(b.stateHash());
  });
});
