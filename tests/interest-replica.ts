/**
 * A client behind a server's interest filter, in small (not a test file itself): the real `Game` and all its systems
 * reading a **replica with holes** — a sim that is never stepped, holding only what its player may know — so a test
 * can play a match and see that nothing on the client throws, draws a ghost or goes silent (docs/plan M7 "a replica
 * with holes must work").
 *
 * `filteredDriver` is a `SimDriver` (client/driver.ts) for `GameOptions.driver`. The sim the game made is the
 * replica; the match itself goes on in a twin made from it (the **server**: the same state, stepped here), and after
 * every tick — and every action — the filter (sim/interest/ `Interest`) says what the client's player is sent: the
 * state, cut down, reaches the replica as a patch against what it was last sent (net/delta.ts: every record that
 * stays is the object it was, as a real link's would be), and the events it may have are published on the replica's
 * emitter in order.
 *
 * What a match server will do behind its send-side seam (server/seat.ts `ShareFilter`), without the server.
 */
import type { SimDriver } from "../src/client/driver";
import type { Game, GameOptions } from "../src/client/game";
import { FixedStep } from "../src/client/loop";
import * as delta from "../src/net/delta";
import { applyPatch, diffInto, rosterChanged, type ObjectPatch } from "../src/net/delta";
import type { Dispatch } from "../src/sim/actions";
import type { SimEventMap, SimEventType } from "../src/sim/events";
import { Interest, type Share, type TickEvent } from "../src/sim/interest";
import { Sim, type CommandSet } from "../src/sim/sim";
import { applyDamage } from "../src/sim/damage/damage";
import { clonePlain } from "../src/sim/snapshot";
import type { Soldier } from "../src/sim/state";
import { gamesToEnd } from "./game-fixtures";
import { VIEW_YARD_DEF, WEST } from "./interest-fixtures";

export interface FilteredDriver extends SimDriver {
  /** The match as it is: the sim that is stepped. */
  readonly server: Sim;
  /** What the client reads: the sim the game made, never stepped. */
  readonly replica: Sim;
  readonly interest: Interest;
  /** The soldier the client's player is (-1: it watches); it follows a take-over. */
  seat: number;
  /** What the client was sent last: the state and the events. */
  last: Share | null;
  /** What the filter was given then: every event of the match since the send before. */
  raw: readonly TickEvent[];
  /** Every event the client has been sent, by type: how often. */
  readonly sent: Map<string, number>;
}

/** A driver that plays `replica`'s match in a twin of it and feeds `replica` what the filter lets its player have. */
export function filteredDriver(replica: Sim): FilteredDriver {
  const server = new Sim(replica.map.data, { mode: replica.state.mode.id });
  const opened = replica.snapshot();
  server.loadState(opened);
  const interest = new Interest(server);
  const loop = new FixedStep();
  const pending: TickEvent[] = [];
  const sent = new Map<string, number>();
  server.events.onAny((type, payload, stamp) => pending.push({ type, tick: stamp.tick, seq: stamp.seq, payload }));
  // What the client was last sent, as the delta keeps it (net/delta.ts: its own shadow of a state where it has one —
  // `shadowOf` —, a plain copy where it diffs against that).
  const shadowOf = (delta as { shadowOf?: (state: object) => object }).shadowOf ?? ((state: object): object => clonePlain(state));
  let shadow: object | null = null;
  const publish = replica.events.publish.bind(replica.events) as (type: SimEventType, payload: SimEventMap[SimEventType], stamp: TickEvent) => void;

  const driver: FilteredDriver = {
    server,
    replica,
    interest,
    // The player: the first soldier that is no bot.
    seat: server.state.soldiers.find((s) => !s.isBot)?.id ?? -1,
    last: null,
    raw: [],
    sent,
    get view() {
      return replica;
    },
    get events() {
      return replica.events;
    },
    get alpha() {
      return loop.alpha;
    },
    get timeScale() {
      return loop.timeScale;
    },
    set timeScale(scale: number) {
      loop.timeScale = scale;
    },
    advance(realSeconds: number, commands: () => CommandSet): number {
      const ticks = loop.advance(realSeconds);
      for (let i = 0; i < ticks; i++) {
        server.step(commands());
        sync();
      }
      return ticks;
    },
    dispatch: ((action) => {
      const answer = server.dispatch(action);
      sync();
      return answer;
    }) as Dispatch,
    resync: () => loop.reset(),
    close() {
      replica.events.clear();
      server.events.clear();
    },
  };
  server.events.on("control", (e) => {
    if (e.fromId === driver.seat) driver.seat = e.soldierId;
  });

  /** The client is sent what its player may have now: the state as a patch, then the events. */
  function sync(): void {
    const raw = pending.splice(0);
    const share = interest.share(0, driver.seat, raw);
    driver.last = share;
    driver.raw = raw;
    if (!shadow) {
      shadow = shadowOf(share.state);
      replica.loadState({ ...opened, state: clonePlain(share.state), queued: [], seq: 0 }, true);
    } else {
      const patch = diffInto(shadow as never, share.state);
      if (patch) {
        applyPatch(replica.state, patch);
        const o = (patch as Partial<ObjectPatch>).o;
        if (!o || o.tiles !== undefined) replica.map.applyTiles(replica.state.tiles);
        if (!o || rosterChanged(o.entities) || rosterChanged(o.soldiers)) replica.world.rebuild();
      }
    }
    for (const e of share.events) {
      sent.set(e.type, (sent.get(e.type) ?? 0) + 1);
      publish(e.type, e.payload, e);
    }
    replica.events.rethrow();
  }
  sync();
  return driver;
}

/** A game on a filtered replica and its driver: `game.sim` is what its player was sent, `driver.server` the match as it is. */
export interface FilteredGame {
  readonly game: Game;
  readonly driver: FilteredDriver;
}

/**
 * Games on filtered replicas for a test file that ends what it makes (tests/game-fixtures.ts `gamesToEnd`): `make`
 * one from the game's options, `yard` one on the interest tests' view yard — the player west of its tall wall, nobody
 * else: soldiers are put in by hand (`add`) and stand still —, `end` them all (the file's `afterEach`).
 */
export function filteredGames() {
  const games = gamesToEnd();
  const make = (opts: GameOptions): FilteredGame => {
    let made: FilteredDriver | null = null;
    const { game } = games.make({ ...opts, driver: (sim) => (made = filteredDriver(sim)) });
    return { game, driver: made! };
  };
  const frames = (game: Game, n: number): void => {
    for (let i = 0; i < n; i++) game.advance(1 / 60, true);
  };
  const yard = () => {
    const { game, driver } = make({ map: VIEW_YARD_DEF, bots: [0, 0], seed: 5 });
    game.teleport(WEST.x, WEST.y);
    const add = (x: number, y: number, team = 1, name = `s${x}`): Soldier => {
      const id = driver.dispatch({ type: "addSoldier", init: { name, team, x, y } }) as number;
      return driver.server.soldier(id)!;
    };
    frames(game, 4);
    return { game, driver, add };
  };
  return { make, yard, frames, end: () => games.end() };
}

/** Soldier `s` of the server dies where it stands (by `killer`'s hand: -1, nobody's), and stays down. */
export function kill(driver: FilteredDriver, s: Soldier, killer = -1): void {
  applyDamage(driver.server, s.id, { attackerId: killer, source: killer < 0 ? "world" : "carbine", damage: 1000, angle: 0, x: s.x, y: s.y, z: 1, type: "crush", penetration: 1, byId: -1, fromAbove: false });
  s.respawnTimer = 600;
}

