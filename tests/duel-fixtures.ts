/**
 * Shots at a moving body over a link that takes time (not a test file itself): what lag compensation is measured by
 * (sim/rewind.ts; tests/net-rewind.test.ts, tools/net-feel.ts). The real server on its own clock and real drivers
 * behind loopback links (tests/lag-fixtures.ts); the shooter stands still and fires single rounds at the body **as
 * its own picture shows it** — the crosshair on the drawn body's middle, as a player who aims well holds it.
 *
 * - `strafeDuel`: the body runs up and down across the shooter's line of fire, in the open.
 * - `coverDuel`: the body runs from the open in behind a wall; the shooter fires for as long as its picture still
 *   shows it — and how far in behind the wall the body really was when a round struck it is what its player pays for
 *   the shooter's delay.
 */
import { shares } from "../src/client/listen";
import type { LagOptions } from "../src/client/net/lag";
import type { ClientMessage } from "../src/net/protocol";
import type { ServerOptions } from "../src/server/match-server";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { traceLine } from "../src/sim/hitscan";
import type { MapDef } from "../src/sim/map-types";
import type { MatchRecipe } from "../src/sim/recipe";
import type { Replay } from "../src/sim/replay";
import { AIM_HEIGHT } from "../src/sim/types";
import { NetWorld, type NetClient } from "./lag-fixtures";

/** An open yard with one wall to run in behind: its west face on x = 21, from y = 2 down to y = 6. */
export const DUEL_YARD_DEF: MapDef = {
  id: "test-duel-yard",
  name: "Duel yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H............................H",
    "H....................#.......H",
    "H....................#.......H",
    "H....................#.......H",
    "H....................#.......H",
    "H............................H",
    "H.A..........................H",
    "H............................H",
    "H..........................B.H",
    "H............................H",
    "H............................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};

const RECIPE: MatchRecipe = { mode: "sandbox", map: DUEL_YARD_DEF, bots: [0, 0], seed: 4, options: { players: [{ name: "shooter", team: 0 }, { name: "body", team: 1 }], rules: { botsAi: false, godMode: true, infiniteAmmo: true, spawnProtection: 0 } } };

/** Where the shooter stands: 11 or 12 m from the body, well inside its own screen. */
const SHOOTER = { x: 11.5, y: 7.5 };
/** The body's path in `coverDuel`: north along this x. */
const COVER_X = 23.5;
const NORTH = -Math.PI / 2;

export interface DuelOptions {
  /** The shooter's link. */
  readonly lag: LagOptions;
  /** The server compensates (default true). */
  readonly compensate?: boolean;
  readonly seconds?: number;
  /**
   * Ticks between two of the shooter's rounds, and a phase. Default 32: half a second — its gun has come to rest
   * (17 ticks do it), and each is a first round. (`coverDuel`: 17, which shares nothing with the run's 256 ticks —
   * round after round the trigger falls at another moment of the run, the last one a round still strikes among them.)
   */
  readonly every?: number;
  readonly phase?: number;
  /** The shooter lies about what it saw (`NetWorld.join`'s `tamper`). */
  readonly tamper?: (message: ClientMessage) => ClientMessage;
  /** The players are sent what a dedicated server sends its clients (their own share, nothing of the server's own, the others at their precision). */
  readonly guest?: boolean;
  /** The crosshair is held this far off the drawn body's middle, along the way it runs (m; default 0: on its middle). */
  readonly off?: number;
  /**
   * The crosshair is held where the shooter's picture had the body this many of its commands ago, not where it has
   * it now (default 0): what a client that lies about how old its picture is would aim at to make its lie pay.
   */
  readonly aimBack?: number;

  /** The match is recorded (`replay` in the result). */
  readonly record?: boolean;
  /** The server has a clock (the world's): it measures each link's round trip, and holds a rewind to that link's delay. */
  readonly clock?: boolean;
}

export interface DuelResult {
  /** Rounds the shooter fired with the body in its picture, and those of them that struck it. */
  readonly shots: number;
  readonly hits: number;
  /** For each hit: how old the picture was that it was judged by (ticks), and how far the body had come since (m). */
  readonly ages: number[];
  readonly moved: number[];
  /** The ticks of the rounds that struck nothing of the body. */
  readonly missed: number[];
  /** For each hit, how far north the body's middle was of the line where the wall hides it from the shooter on the cover run (m; under 0: still in sight). */
  readonly behind: number[];
  /** The shooter's link, as it knew it. */
  readonly net: ReturnType<NetClient["driver"]["net"]>;
  readonly replay: Replay | null;
}

/** The duel's world: the two players placed, the shooter armed, each behind its link. `body`: what the body's player does. */
function duel(o: DuelOptions, start: { x: number; y: number }, body: (tick: number, me: { x: number; y: number }) => Command, fair: boolean, defaultEvery: number): DuelResult {
  // (The world's clock, once there is a world: the server reads it as it is made.)
  let made: NetWorld | null = null;
  const server: ServerOptions = {
    ...(o.clock ? { now: () => made?.ms ?? 0 } : {}),
    ...(o.compensate === false ? { compensate: false } : {}),
    ...(o.record ? { record: { ...RECIPE, map: DUEL_YARD_DEF.id } } : {}),
    ...(o.guest ? { ...shares(true), known: true, precise: true } : {}),
  };
  const world = new NetWorld(RECIPE, server);
  made = world;
  const sim = world.server.sim;
  const [shooterId, bodyId] = [world.server.players[0]!, world.server.players[1]!];
  const shooter = sim.soldier(shooterId)!;
  const target = sim.soldier(bodyId)!;
  // (The scene is set by actions: a recording of the match has them, and plays back from the same places.)
  sim.dispatch({ type: "teleport", id: shooterId, x: SHOOTER.x, y: SHOOTER.y });
  sim.dispatch({ type: "teleport", id: bodyId, x: start.x, y: start.y });
  sim.dispatch({ type: "give", id: shooterId, item: "carbine" });
  const every = o.every ?? defaultEvery;
  const phase = o.phase ?? 0;
  const off = o.off ?? 0;
  const map = sim.map;
  /** Is the middle of a body at (x, y) in the shooter's sight, chest to chest? */
  const inSight = (x: number, y: number): boolean => {
    const d = Math.hypot(x - SHOOTER.x, y - SHOOTER.y);
    return traceLine(map, SHOOTER.x, SHOOTER.y, AIM_HEIGHT, (x - SHOOTER.x) / d, (y - SHOOTER.y) / d, 0, d) === null;
  };
  // South of this line the shooter sees the middle of a body on the cover run's path; north of it the wall hides it.
  let [hidden, shown] = [3, 9];
  for (let i = 0; i < 40; i++) {
    const mid = (hidden + shown) / 2;
    if (inSight(COVER_X, mid)) shown = mid;
    else hidden = mid;
  }
  const coverLine = shown;
  /** The ticks on which the shooter pulled its trigger with the body in its picture. */
  const pulled = new Set<number>();
  const aimBack = o.aimBack ?? 0;
  /** Where its picture had the body as each of its last commands was given (a shooter that aims back). */
  const drawn = new Map<number, { x: number; y: number }>();
  world.join({
    lag: { seed: 91, ...o.lag },
    ...(o.tamper ? { tamper: o.tamper } : {}),
    play: (tick, client) => {
      const now = client.drawn(bodyId);
      if (now && aimBack > 0) drawn.set(tick, { x: now.x, y: now.y });
      drawn.delete(tick - aimBack - 4);
      const seen = aimBack > 0 ? (drawn.get(tick - aimBack) ?? null) : now;
      const aim = seen ? Math.atan2(seen.y + off - SHOOTER.y, seen.x - SHOOTER.x) : 0;
      const dist = seen ? Math.hypot(seen.x - SHOOTER.x, seen.y + off - SHOOTER.y) : 8;
      // One round at a time, at what its picture shows — and (a fair shooter) only while it shows it.
      const fire = seen !== null && tick > 128 && (tick + phase) % every === 0 && (!fair || inSight(seen.x, seen.y));
      if (fire) pulled.add(tick);
      return { ...idleCommand(aim), aimAngle: aim, aimDist: dist, buttons: fire ? BUTTON.Fire : 0 };
    },
  });
  const victim = world.join({ lag: { ping: 20, seed: 92 }, phase: 5, play: (tick, client) => body(tick, client.replica.soldier(bodyId) ?? start) });
  void victim;
  let shots = 0;
  let hits = 0;
  const ages: number[] = [];
  const moved: number[] = [];
  const behind: number[] = [];
  sim.events.on("shot", (e) => {
    if (e.soldierId === shooterId && pulled.has(world.server.steps + 1)) shots++;
  });
  const missed: number[] = [];
  sim.events.on("bullet", (e) => {
    if (e.soldierId !== shooterId || !pulled.has(world.server.steps + 1)) return;
    if (e.end !== "body") return void missed.push(world.server.steps + 1);
    // (The round's line ends on the body where it was judged: how far the body is from there now, less its own width.)
    moved.push(Math.max(0, Math.hypot(target.x - e.x1, target.y - e.y1) - target.radius));
  });
  sim.events.on("hit", (e) => {
    if (e.attackerId !== shooterId || e.targetId !== bodyId || !pulled.has(world.server.steps + 1)) return;
    hits++;
    ages.push(shooter.lastCommand?.rewind ?? 0);
    behind.push(coverLine - target.y);
  });
  world.run((o.seconds ?? 20) * 1000);
  const net = world.clients[0]!.driver.net();
  const replay = o.record ? world.server.replay() : null;
  world.close();
  return { shots, hits, ages, moved, missed, behind, net, replay };
}

/** The body runs up and down the yard, 8 m from the shooter, across its line of fire and clear of the wall: 80 ticks each way. */
export function strafeDuel(o: DuelOptions): DuelResult {
  return duel(o, { x: 19.5, y: 10.5 }, (tick) => ({ ...idleCommand(NORTH), moveY: Math.floor(tick / 80) % 2 === 0 ? -1 : 1 }), false, 32);
}

/** The body runs north along x = 23.5 from the open in behind the wall, and waits there; then back out, and again. */
export function coverDuel(o: DuelOptions): DuelResult {
  return duel(
    o,
    { x: COVER_X, y: 10.5 },
    (tick, me) => {
      // In (north) for 100 ticks, a pause behind the wall, out (south) again: a round trip every 256 ticks.
      const t = tick % 256;
      const move = t < 100 ? -1 : t < 128 ? 0 : t < 228 ? 1 : 0;
      return { ...idleCommand(NORTH), moveY: move === -1 && me.y <= 3 ? 0 : move === 1 && me.y >= 10.5 ? 0 : move };
    },
    true,
    17,
  );
}
