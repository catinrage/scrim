/**
 * A hostile client (docs/plan M8b piece 4; track S.2): a stranger on a server sends whatever it likes — messages of
 * every kind with fields made up at random, frames of random bytes, real frames with their bytes mutated — tick after
 * tick, alongside a bot match. The server must never throw, never stall a tick, and never let any of it reach the sim:
 * the match goes on to the same state, tick for tick, as its twin with nobody hostile in it. And at the door, a
 * dedicated server takes any first message at all and goes on.
 *
 * The dice are seeded (core/rng.ts): a failure names its case and plays again.
 */
import { describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { LinkEnd } from "../src/net/link";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import { decodeFrame, encodeFrame } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { usualKeys } from "../src/server/latency";
import { MatchServer, type ServerOptions } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { contentHash } from "../src/sim/content";
import { interestFilter } from "../src/sim/interest";
import type { MatchRecipe } from "../src/sim/recipe";
import { TICK_DT } from "../src/sim/types";

const RECIPE: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 11 };
const TICKS = 320;
/** Messages the stranger sends a tick: structured, random bytes, mutated frames. */
const EACH = { made: 6, noise: 2, mutated: 3 } as const;
/** The longest the stranger's messages may take the server in a tick, nearly always (ms): a tick is 15.6. */
const STALL_MS = 8;

const TYPES = ["cmd", "act", "clock", "ready", "echoed", "watch", "console", "chat", "hello", "state", "nonsense", "__proto__", "constructor"] as const;
const ACTIONS = [
  "setRules", "setTimeOfDay", "setWeatherTarget", "settleWeather", "addSoldier", "removeSoldier", "takeControl", "setSkin", "give", "refill", "spawnVehicle",
  "removeVehicles", "reset", "teleport", "debug", "away", "back", "quit", "watch", "unwatch", "buy", "refund", "setModeOptions", "toString", "__proto__",
] as const;
const WORDS = ["", "x", "__proto__", "constructor", "prototype", "toString", "carbine", "godMode", "infiniteAmmo", "scoreLimit", "a".repeat(600)] as const;

/** A value of any shape a stranger may write. */
function anything(r: Rng, depth = 0): unknown {
  const k = r.int(0, depth > 2 ? 6 : 9);
  switch (k) {
    case 0:
      return r.pick([0, -0, 1, -1, 0.5, 1e308, -1e308, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 2 ** 53, -(2 ** 31), 1e-320]);
    case 1:
      return r.int(-5, 40);
    case 2:
      return r.pick(WORDS);
    case 3:
      return r.chance(0.5);
    case 4:
      return null;
    case 5:
      return undefined;
    case 6:
      return Array.from({ length: r.int(0, 5) }, () => anything(r, depth + 1));
    default: {
      const out: Record<string, unknown> = {};
      for (let i = r.int(0, 5); i > 0; i--) out[r.pick([...WORDS, "id", "x", "y", "item", "type", "rules", "options", "init"])] = anything(r, depth + 1);
      return out;
    }
  }
}

/** A number a field might hold: mostly plausible, sometimes not. */
const num = (r: Rng, lo: number, hi: number): unknown => (r.chance(0.7) ? r.range(lo, hi) : anything(r));

/** A message of a kind the server knows, its fields made up (soldiers' ids among them: the real ones too). */
function made(r: Rng, ids: readonly number[], tick: number): unknown {
  const t = r.pick(TYPES);
  const id = (): unknown => (r.chance(0.6) ? r.pick(ids) : anything(r));
  const command = (): unknown => ({ moveX: num(r, -2, 2), moveY: num(r, -2, 2), aimAngle: num(r, -9, 9), aimDist: num(r, -9, 900), buttons: num(r, -1, 2 ** 20), slot: num(r, -2, 9), ...(r.chance(0.3) ? { ping: anything(r) } : {}), ...(r.chance(0.2) ? { rewind: anything(r) } : {}) });
  switch (t) {
    case "cmd":
      return {
        t,
        tick: r.chance(0.8) ? tick + r.int(-4, 40) : anything(r),
        commands: r.chance(0.8) ? Array.from({ length: r.int(0, 4) }, () => [id(), command()]) : anything(r),
        ...(r.chance(0.5) ? { back: r.chance(0.7) ? [[[id(), command()]]] : anything(r) } : {}),
        ...(r.chance(0.5) ? { seen: num(r, tick - 200, tick + 10) } : {}),
        ...(r.chance(0.3) ? { have: anything(r), heard: anything(r), lost: anything(r), waits: anything(r) } : {}),
      };
    case "act": {
      const action: Record<string, unknown> = { type: r.chance(0.9) ? r.pick(ACTIONS) : anything(r) };
      for (const key of ["id", "item", "x", "y", "angle", "def", "hour", "rules", "options", "init", "from", "to", "op", "args", "skin", "target", "name", "team"]) if (r.chance(0.3)) action[key] = key === "id" || key === "from" || key === "to" ? id() : anything(r);
      return { t, tick: anything(r), seq: r.chance(0.8) ? r.int(0, 1000) : anything(r), action: r.chance(0.95) ? action : anything(r) };
    }
    case "clock":
      return { t, scale: anything(r), resync: anything(r) };
    case "ready":
      return { t, side: anything(r) };
    case "echoed":
      return { t, key: anything(r) };
    case "watch":
      return { t, follow: id(), free: anything(r) };
    case "console":
      return { t, seq: anything(r), line: r.pick(["status", "kick 1", "mp.friendly_fire 1", "say hi", "quit", ...WORDS]), ...(r.chance(0.3) ? { rcon: anything(r) } : {}) };
    case "chat":
      return { t, text: r.chance(0.6) ? r.pick(["gg", "rush b", "\u0000\u202e", ...WORDS]) : anything(r), ...(r.chance(0.4) ? { team: anything(r) } : {}) };
    default:
      return { t, ...(anything(r) as object | null) };
  }
}

/** Bytes a stranger may send: noise, or a real frame with some of its bytes changed, cut or spliced. */
function noise(r: Rng): Uint8Array {
  const out = new Uint8Array(r.int(0, 300));
  for (let i = 0; i < out.length; i++) out[i] = r.int(0, 256);
  // (Most of the time it names a lane: the wire reads on.)
  if (out.length > 0 && r.chance(0.7)) out[0] = r.pick([0x72, 0x75]);
  return out;
}

function mutated(r: Rng, frame: Uint8Array): Uint8Array {
  const out = new Uint8Array(frame);
  for (let i = r.int(1, 6); i > 0 && out.length > 1; i--) {
    const at = r.int(1, out.length);
    out[at] = r.chance(0.5) ? out[at]! ^ (1 << r.int(0, 8)) : r.pick([0, 0xff, 0x7f, 0x80, r.int(0, 256)]);
  }
  return r.chance(0.2) ? out.subarray(0, r.int(1, out.length + 1)) : out;
}

/** A match's server as a dedicated server makes it: every client filtered, nothing of the server's own sent, a clock. */
function server(clock: { ms: number }): MatchServer {
  const filter = interestFilter<SeatView>();
  const options: ServerOptions = { filter, left: filter.left, known: true, precise: true, now: () => clock.ms, random: usualKeys(), record: { ...RECIPE, map: DUST_YARD.id } };
  return new MatchServer(RECIPE, options);
}

describe("a hostile client", () => {
  test("whatever it sends, the server never throws, never stalls a tick, and the match is its twin's, tick for tick", () => {
    const r = new Rng(0xbad5eed);
    const clock = { ms: 0 };
    const a = server(clock);
    const b = server(clock);
    // The stranger: one that watches, and one let in to wait — whatever either says, neither has a body to move.
    const ends: LinkEnd<ClientMessage, ServerMessage>[] = [];
    for (const seat of [{ soldier: -1, operator: false }, { soldier: -1, operator: false, waiting: true }]) {
      const link = loopback<ClientMessage, ServerMessage>({ copy: "none" });
      link.client.receive(() => {});
      a.connect(link.server, seat);
      ends.push(link.client);
    }
    const ids = a.sim.state.soldiers.map((s) => s.id);
    /** Each tick: the time the stranger's messages took the server, and the time its twin's tick took (ms). */
    const hostile: number[] = [];
    const twin: number[] = [];
    let decoded = 0;
    for (let tick = 1; tick <= TICKS; tick++) {
      clock.ms += TICK_DT * 1000;
      let spent = 0;
      for (const end of ends) {
        const sends: unknown[] = [];
        for (let i = 0; i < EACH.made; i++) sends.push(made(r, ids, a.steps));
        // Frames off the wire, as a socket's end reads them: what reads as a message is taken.
        const frames = [...Array.from({ length: EACH.noise }, () => noise(r)), ...Array.from({ length: EACH.mutated }, () => mutated(r, encodeFrame(made(r, ids, a.steps), "reliable")))];
        for (const bytes of frames) {
          const frame = decodeFrame(bytes, null, 16 * 1024);
          if (frame.bad === undefined) {
            decoded++;
            sends.push(frame.message);
          }
        }
        const t0 = performance.now();
        for (const m of sends) {
          try {
            end.send(m as ClientMessage);
          } catch (err) {
            throw new Error(`tick ${tick}: the server threw on ${JSON.stringify(m)}: ${String(err)}`);
          }
        }
        spent += performance.now() - t0;
      }
      a.advance(TICK_DT);
      hostile.push(spent);
      const t1 = performance.now();
      b.advance(TICK_DT);
      twin.push(performance.now() - t1);
      if (a.sim.stateHash() !== b.sim.stateHash()) throw new Error(`tick ${tick}: the stranger reached the sim`);
    }
    expect(a.steps).toBe(TICKS);
    expect(decoded).toBeGreaterThan(50);
    // No tick stalls: what the stranger sends costs the server a small share of what a tick of the match itself does,
    // and hardly ever more than a share of a tick's period (a busy machine's pauses aside: the 95th of the ticks).
    const sum = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0);
    expect(sum(hostile)).toBeLessThan(sum(twin));
    expect([...hostile].sort((x, y) => x - y)[Math.floor(hostile.length * 0.95)]!).toBeLessThan(STALL_MS);
    // Nothing it asked for was logged as the match's input, and nobody was put in for it.
    expect(a.sim.actionLog).toEqual(b.sim.actionLog);
    expect(JSON.stringify(a.replay()?.commands)).toBe(JSON.stringify(b.replay()?.commands));
    expect(a.sim.state.soldiers.length).toBe(b.sim.state.soldiers.length);
  }, 60_000);

  test("at a dedicated server's door, any first message is judged and the server goes on", () => {
    const config = configOf({ port: 0, logEvery: 0, seed: 5, bots: "1v1", maxPlayers: 4 });
    expect(config.errors).toEqual([]);
    const dedicated = new Dedicated(config.config, { log: () => {} });
    const r = new Rng(0xd00d);
    for (let i = 0; i < 300; i++) {
      const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ copy: "none" });
      link.client.receive(() => {});
      dedicated.open(link.server as DoorEnd, "stranger");
      const first = r.chance(0.3) ? { t: "hello", protocol: r.chance(0.5) ? PROTOCOL : anything(r), content: r.chance(0.5) ? contentHash() : anything(r), name: anything(r), token: anything(r), password: anything(r) } : anything(r);
      link.client.send(first as JoinMessage);
      // (Let in, it says more nonsense as it waits.)
      for (let j = 0; j < 4; j++) link.client.send(made(r, [0, 1], 0) as ClientMessage);
      dedicated.advance(TICK_DT);
      if (r.chance(0.5)) link.client.close();
    }
    expect(dedicated.match.ended).toBe(false);
    expect(dedicated.match.sim.state.soldiers.filter((s) => !s.isBot)).toHaveLength(dedicated.match.joined.filter((s) => !s.waiting && s.soldier >= 0).length);
  });
});
