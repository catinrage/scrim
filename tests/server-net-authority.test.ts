/**
 * Regression tests for Track 1A (`fix-net-authority`):
 * 1. Client-injected `Command.steps` & `Command.rewind` bypass, duplicate-id steps, wire bounds, and `back` age bounds.
 * 2. Server-to-client unbounded array length DoS (`T.PlacesLength`).
 * 3. Silent `rewindCap` inflation via selective `echoed` delay.
 * 4. Unbounded `seat.answers` memory growth while paused.
 * 5. Unthrottled `waiting`/`ready` spam.
 * 6. `"script"` action omitted from `SERVER_ACTIONS`.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { loopback } from "../src/net/loopback";
import { COMMANDS_MOST, REPEATS_MOST, type ClientMessage, type ServerMessage, type SidesMessage, type StateMessage, type TickCommands } from "../src/net/protocol";
import { unpack } from "../src/net/wire";
import { FRAME } from "../src/net/wire/messages";
import { PLACE_MOST, T } from "../src/net/wire/tags";
import { isCommands } from "../src/server/checks";
import { AHEAD_MOST, CommandBuffer, judgedBy, stepsTaken } from "../src/server/command-buffer";
import { Echoes, ECHO_EVERY_MS } from "../src/server/latency";
import { MatchServer } from "../src/server/match-server";
import { mayAct, SERVER_ACTIONS, type MatchOf } from "../src/server/policy";
import { GUEST_ASKS_BURST } from "../src/server/seat";
import type { SimAction } from "../src/sim/actions";
import { idleCommand, REWIND_MOST, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import { DEFAULT_RULES } from "../src/sim/state";
import { NetWorld } from "./lag-fixtures";

const SANDBOX: MatchRecipe = {
  mode: "sandbox",
  map: DUST_YARD,
  bots: [0, 0],
  seed: 4,
  options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } },
};

const varint = (v: number): number[] => {
  const out: number[] = [];
  let n = v;
  while (n >= 0x80) {
    out.push((n % 128) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};

describe("1. Client-injected Command.steps & Command.rewind bypass + wire bounds + back age", () => {
  test("a guest injecting Command.steps over the wire cannot speedhack (8x move) or inject rewind", () => {
    const honest = new MatchServer(SANDBOX);
    const hacked = new MatchServer(SANDBOX);
    const meH = honest.players[0]!;
    const meX = hacked.players[0]!;
    const linkH = loopback<ClientMessage, ServerMessage>({ copy: "wire" });
    const linkX = loopback<ClientMessage, ServerMessage>({ copy: "wire" });
    linkH.client.receive(() => {});
    linkX.client.receive(() => {});
    honest.connect(linkH.server, { soldier: meH, operator: false });
    hacked.connect(linkX.server, { soldier: meX, operator: false });

    const seenSteps: (readonly (Command | null)[] | undefined)[] = [];
    const seenRewind: (number | undefined)[] = [];
    const origStep = hacked.sim.step.bind(hacked.sim);
    hacked.sim.step = (commands: CommandSet, actions) => {
      const c = commands.get(meX);
      seenSteps.push(c?.steps);
      seenRewind.push(c?.rewind);
      origStep(commands, actions);
    };

    const move: Command = { ...idleCommand(0), moveX: 1 };
    const attack: Command = { ...move, rewind: 12, steps: Array.from({ length: 8 }, () => ({ ...move, rewind: 12 })) };
    for (let tick = 1; tick <= 16; tick++) {
      linkH.client.send({ t: "cmd", tick, commands: [[meH, move]] }, "unreliable");
      linkX.client.send({ t: "cmd", tick, commands: [[meX, attack]] }, "unreliable");
      honest.step();
      hacked.step();
    }
    const sh = honest.sim.soldier(meH)!;
    const sx = hacked.sim.soldier(meX)!;
    expect([sx.x, sx.y]).toEqual([sh.x, sh.y]);
    expect(seenSteps.every((s) => s === undefined)).toBe(true);
    expect(seenRewind.every((r) => r === undefined)).toBe(true);
  });

  test("a guest injecting steps: [] cannot freeze spawn protection indefinitely", () => {
    const recipe: MatchRecipe = {
      mode: "sandbox",
      map: DUST_YARD,
      bots: [0, 0],
      seed: 4,
      options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false, spawnProtection: 1 } },
    };
    const server = new MatchServer(recipe);
    const me = server.players[0]!;
    const link = loopback<ClientMessage, ServerMessage>({ copy: "wire" });
    link.client.receive(() => {});
    server.connect(link.server, { soldier: me, operator: false });

    expect(server.sim.soldier(me)!.spawnGuard).toBeGreaterThan(0);
    const freeze: Command = { ...idleCommand(), steps: [] };
    for (let tick = 1; tick <= 70; tick++) {
      link.client.send({ t: "cmd", tick, commands: [[me, freeze]] }, "unreliable");
      server.step();
    }
    expect(server.sim.soldier(me)!.spawnGuard).toBe(0);
  });

  test("judgedBy and isCommands unconditionally strip client-supplied steps and rewind (including frozen records)", () => {
    const poisoned: Command = { ...idleCommand(), steps: [idleCommand(), idleCommand()], rewind: 11 };
    const noAge = judgedBy(poisoned, Number.NaN);
    expect("steps" in noAge).toBe(false);
    expect("rewind" in noAge).toBe(false);

    const withAge = judgedBy(poisoned, 4);
    expect("steps" in withAge).toBe(false);
    expect(withAge.rewind).toBe(4);

    const pairs: unknown = [[1, { ...poisoned }]];
    expect(isCommands(pairs)).toBe(true);
    const clean = (pairs as TickCommands)[0]![1];
    expect("steps" in clean).toBe(false);
    expect("rewind" in clean).toBe(false);

    // Frozen tuple/command must not throw in isCommands and must still be stripped by CommandBuffer.
    const frozenCmd = Object.freeze({ ...poisoned });
    const frozenPair = Object.freeze([1, frozenCmd] as const);
    const frozenList = Object.freeze([frozenPair]);
    expect(isCommands(frozenList)).toBe(true);
    const buf = new CommandBuffer();
    buf.put(1, frozenList as unknown as TickCommands, [], 0, Number.NaN);
    const slots = buf.take(1);
    const stored = slots[0]!.commands![0]![1];
    expect("steps" in stored).toBe(false);
    expect("rewind" in stored).toBe(false);
  });

  test("duplicate soldier ids or empty commands in multi-slot catch-up cannot multiply steps or freeze a soldier", () => {
    const out = new Map<number, Command>();
    const move: Command = { ...idleCommand(), moveX: 1 };
    const dupSlot: TickCommands = [
      [1, move],
      [1, move],
      [1, move],
      [1, move],
    ];
    stepsTaken(
      [
        { tick: 9, commands: dupSlot, age: Number.NaN },
        { tick: 10, commands: [[1, move]], age: Number.NaN },
      ],
      10,
      1,
      false,
      new Set([1]),
      new Set([1]),
      out,
    );
    expect(out.get(1)?.steps).toHaveLength(2);

    // Empty commands in multi-slot catch-up advance with null steps rather than freezing with steps: [].
    const emptyOut = new Map<number, Command>();
    stepsTaken(
      [
        { tick: 9, commands: [], age: Number.NaN },
        { tick: 10, commands: [], age: Number.NaN },
      ],
      10,
      1,
      false,
      new Set([1]),
      new Set([1]),
      emptyOut,
    );
    expect(emptyOut.get(1)?.steps).toEqual([null, null]);
  });

  test("unpackCommands enforces COMMANDS_MOST (256) and REPEATS_MOST (7) with WireFault", () => {
    // 257 commands in one tick inside FRAME.Commands (head = 4, tick = 1, n = 257, 257 * [id=1, Other=0x80, Null=0xa0]).
    const tooManyCmds = new Uint8Array([FRAME.Commands, 1, ...varint(COMMANDS_MOST + 1), ...Array.from({ length: COMMANDS_MOST + 1 }, () => [1, 0x80, 0xa0]).flat()]);
    expect(unpack(tooManyCmds).why).toBe("malformed");

    // Exact bound: 256 commands succeeds.
    const maxCmds = new Uint8Array([FRAME.Commands, 1, ...varint(COMMANDS_MOST), ...Array.from({ length: COMMANDS_MOST }, () => [1, 0x80, 0xa0]).flat()]);
    expect(unpack(maxCmds).bad).toBeUndefined();

    // 8 repeats in back inside FRAME.Commands (flags = CF.Back = 1 -> head = 4 | (1 << 4) = 0x14, tick = 10, commands = 0, back.length = 8, 8 empty ticks [0]).
    const tooManyBack = new Uint8Array([FRAME.Commands | (1 << 4), 10, 0, ...varint(REPEATS_MOST + 1), ...new Array<number>(REPEATS_MOST + 1).fill(0)]);
    expect(unpack(tooManyBack).why).toBe("malformed");

    // Exact bound: 7 repeats succeeds.
    const maxBack = new Uint8Array([FRAME.Commands | (1 << 4), 10, 0, ...varint(REPEATS_MOST), ...new Array<number>(REPEATS_MOST).fill(0)]);
    expect(unpack(maxBack).bad).toBeUndefined();
  });

  test("CommandBuffer.put sanitizes negative age, refused ahead ticks' back age, and pre-tick-0 back age", () => {
    const cmd: TickCommands = [[1, idleCommand()]];

    // Negative age (future seen > tick) must not turn into a positive rewind when executed late.
    const negBuf = new CommandBuffer();
    negBuf.put(1, cmd, [], 0, -0.5);
    negBuf.take(1);
    negBuf.take(2); // waits
    negBuf.put(2, cmd, [], 2.5, -0.5);
    const lateSlots = negBuf.take(3);
    expect(lateSlots).toHaveLength(1);
    expect(Number.isNaN(lateSlots[0]!.age)).toBe(true);

    // Refused ahead tick must not propagate its age to back ticks.
    const aheadBuf = new CommandBuffer();
    aheadBuf.put(1, cmd, [], 0, 2);
    aheadBuf.take(1);
    const tooFar = 1 + AHEAD_MOST + 1;
    aheadBuf.put(tooFar, cmd, [cmd], 1, 10);
    expect(aheadBuf.refused).toBe(1);
    for (let t = 2; t < tooFar - 1; t++) {
      aheadBuf.put(t, cmd, [], t - 0.5, 2);
      aheadBuf.take(t);
    }
    const backSlot = aheadBuf.take(tooFar - 1);
    expect(backSlot).toHaveLength(1);
    expect(Number.isNaN(backSlot[0]!.age)).toBe(true);

    // Back tick near tick 0 cannot inherit an age larger than its own tick number.
    const earlyBuf = new CommandBuffer();
    earlyBuf.put(6, cmd, [cmd, cmd, cmd, cmd, cmd], 0.5, 5);
    const s1 = earlyBuf.take(1);
    expect(s1[0]!.age).toBeLessThanOrEqual(1);
  });
});

describe("2. Server-to-client unbounded array length DoS (T.PlacesLength)", () => {
  test("T.PlacesLength rejects n > PLACE_MOST (e.g. 0xffffffff) with WireFault while allowing valid lengths", () => {
    const dos = new Uint8Array([FRAME.Value, T.PlacesLength, 0, ...varint(0xffffffff)]);
    expect(unpack(dos).why).toBe("malformed");

    const over32 = new Uint8Array([FRAME.Value, T.PlacesLength, 0, ...varint(2 ** 32)]);
    expect(unpack(over32).why).toBe("malformed");

    const ok = new Uint8Array([FRAME.Value, T.PlacesLength, 0, ...varint(16)]);
    expect(unpack(ok).message).toEqual({ a: [], n: 16 });

    const edge = new Uint8Array([FRAME.Value, T.PlacesLength, 0, ...varint(PLACE_MOST)]);
    expect(unpack(edge).message).toEqual({ a: [], n: PLACE_MOST });
  });
});

describe("3. Silent rewindCap inflation via selective echoed delay", () => {
  test("Echoes.bound resists 1-in-8 and 2-in-8 delayed echoes while tracking honest jitter", () => {
    const feed = (samples: readonly number[]): Echoes => {
      const e = new Echoes();
      samples.forEach((ms, i) => {
        e.at.push((i + 1) * ECHO_EVERY_MS);
        e.took.push(ms);
      });
      return e;
    };
    const now = 8 * ECHO_EVERY_MS;
    expect(new Echoes().bound(now)).toBeNull();
    expect(feed([10]).bound(ECHO_EVERY_MS)).toBe(10);
    expect(feed([10, 210]).bound(2 * ECHO_EVERY_MS)).toBe(10);
    expect(feed([10, 10, 10, 10, 10, 10, 10, 210]).bound(now)).toBe(10);
    expect(feed([10, 10, 10, 10, 10, 10, 210, 210]).bound(now)).toBe(10);
    expect(feed([10, 10, 10, 10, 10, 210, 210, 210]).bound(now)!).toBeLessThanOrEqual(42);
    // Honest jittery link (100 ± 10 ms): upper quartile covers jitter.
    const honest = feed([90, 93, 96, 99, 101, 104, 107, 110]).bound(now)!;
    expect(honest).toBeGreaterThanOrEqual(100);
    expect(honest).toBeLessThanOrEqual(110);
  });

  test("on a clocked server, a 10ms client delaying 1-in-8 echoes by 200ms cannot inflate rewindCap to 200ms", () => {
    let world: NetWorld | null = null;
    const w = new NetWorld(SANDBOX, { now: () => world?.ms ?? 0 });
    world = w;
    const held: { at: number; m: ClientMessage }[] = [];
    let echoes = 0;
    const c = w.join({
      lag: { ping: 10, seed: 1 },
      play: () => idleCommand(),
      tamper: (m) => (m.t === "cmd" ? { ...m, seen: m.tick - 64 } : m),
    });
    const end = c.link.client;
    const realSend = end.send.bind(end);
    end.send = (message, lane) => {
      if (message.t === "echoed" && ++echoes % 8 === 0) {
        held.push({ at: w.ms + 200, m: message });
        return;
      }
      realSend(message, lane);
    };
    const rewinds: number[] = [];
    const origStep = w.server.sim.step.bind(w.server.sim);
    w.server.sim.step = (commands: CommandSet, actions) => {
      const got = commands.get(c.you);
      if (w.ms > 2500 && got?.rewind !== undefined) rewinds.push(got.rewind);
      origStep(commands, actions);
    };
    for (let i = 0; i < 6000; i++) {
      w.run(1);
      while (held.length > 0 && held[0]!.at <= w.ms) realSend(held.shift()!.m, "unreliable");
    }
    expect(echoes).toBeGreaterThanOrEqual(16);
    expect(w.server.pingOf(c.seat)).toBe(10);
    expect(rewinds.length).toBeGreaterThan(100);
    // 10 ms link -> ceil(10 / 15.625) + 4 = 5 ticks, never REWIND_MOST (12.8).
    expect(Math.max(...rewinds)).toBeLessThanOrEqual(6);
    expect(Math.max(...rewinds)).toBeLessThan(REWIND_MOST / 2);
    w.close();
  });
});

describe("4. Unbounded seat.answers memory growth while paused", () => {
  test("over-budget guest actions while paused are capped and do not grow seat.answers unboundedly", () => {
    const server = new MatchServer(SANDBOX);
    const me = server.players[0]!;
    const link = loopback<ClientMessage, ServerMessage>();
    const states: StateMessage[] = [];
    link.client.receive((m) => {
      if (m.t === "state") states.push(m);
    });
    server.connect(link.server, { soldier: me, operator: false });
    server.pace(0);
    const beforeStates = states.length;
    for (let i = 1; i <= 500; i++) {
      link.client.send({ t: "act", tick: 0, seq: i, action: { type: "setSkin", id: me, skin: i % 2 } });
    }
    // First GUEST_ASKS_BURST succeeded and flushed immediately; the rest did not flush while paused.
    expect(states.length - beforeStates).toBe(GUEST_ASKS_BURST);
    server.pace(1);
    server.step();
    const last = states.at(-1)!;
    expect((last.answers ?? []).length).toBeLessThanOrEqual(64);
    expect((last.answers ?? []).length).toBeGreaterThan(0);
  });
});

describe("5. Unthrottled waiting/ready spam", () => {
  test("waiting guest spamming invalid ready messages is rate-limited, then admitted once budget refills", () => {
    let now = 0;
    let seatedCalls = 0;
    const server = new MatchServer(SANDBOX, {
      now: () => now,
      seated: (_seat, _sim, side) => {
        seatedCalls++;
        return side === 0 ? server.players[0]! : { refused: "There is no such side in this game." };
      },
      sides: () => ({ pick: true, sides: [{ team: 0, people: 0, bots: 0, seats: 2 }] }),
    });
    const link = loopback<ClientMessage, ServerMessage>();
    const sides: SidesMessage[] = [];
    link.client.receive((m) => {
      if (m.t === "sides") sides.push(m);
    });
    const seat = server.connect(link.server, { waiting: true, operator: false });
    for (let i = 0; i < 240; i++) link.client.send({ t: "ready", side: 999 });
    expect(seatedCalls).toBe(GUEST_ASKS_BURST);
    expect(sides.length).toBe(GUEST_ASKS_BURST);
    expect(seat.waiting).toBe(true);

    // After time passes and budget refills, a valid team pick succeeds.
    now += 1000;
    link.client.send({ t: "ready", side: 0 });
    expect(seat.waiting).toBe(false);
    expect(seat.soldier).toBe(server.players[0]!);
  });
});

describe('6. "script" action in SERVER_ACTIONS', () => {
  const match = { mode: { id: "sandbox", state: null }, rules: { ...DEFAULT_RULES, tools: true } } as unknown as MatchOf;
  const action: SimAction = { type: "script", op: "detach", id: "demo" };

  test("script action is refused over act from both guest and non-harness operator, while harness and direct sim.dispatch stay allowed", () => {
    expect(SERVER_ACTIONS.has("script")).toBe(true);
    expect(mayAct({ operator: false, soldier: 0 }, action, match, { playing: false, cheats: true })).toBe(false);
    expect(mayAct({ operator: true, soldier: 0 }, action, match, { playing: false })).toBe(false);
    expect(mayAct({ operator: true, soldier: 0 }, action, match, { playing: false, harness: true })).toBe(true);

    const server = new MatchServer(SANDBOX);
    const link = loopback<ClientMessage, ServerMessage>();
    const states: StateMessage[] = [];
    link.client.receive((m) => {
      if (m.t === "state") states.push(m);
    });
    server.connect(link.server, { soldier: server.players[0]!, operator: true });
    link.client.send({ t: "act", tick: 0, seq: 7, action });
    const ans = states.flatMap((s) => s.answers ?? []).find((a) => a.seq === 7);
    expect(ans).toEqual({ seq: 7, result: false });
    expect(server.sim.actionLog.some((l) => l.action.type === "script")).toBe(false);
  });
});
