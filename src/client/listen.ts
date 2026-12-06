/**
 * How a game gets its match (docs/plan principle 1, D2): single player runs
 * through the same path as online play. The match is made and stepped by a
 * `MatchServer` in the page (server/match-server.ts: a listen server); the
 * game is its one client, an operator, at the other end of a loopback link
 * (net/loopback.ts), and what it shows is a replica (client/replica-driver.ts).
 * Nothing waits on the way: the server steps inside the client's frame.
 *
 * What the server sends each client is the interest filter's (docs/plan
 * principle 6: only what its player may know — sim/interest/). The client
 * that runs the match (an operator: this page's own) is sent every body and
 * every thing — its sandbox panel, its debug helpers and the shot harness
 * read all of the match — unless it asks to be sent what any other client is
 * (`filtered`, `?filtered=1`): then its replica has holes, as a guest's.
 * Nobody is sent the server's own fields (a bot's mind, the dice: the state
 * as a client may know it, sim/known.ts): what reads those reads the sim
 * that is stepped, through the debug channel (client/debug-channel.ts).
 *
 * A link that takes time (`net`, `?ping=…`: client/net/lag.ts) is the same
 * server and the same loopback, told how long each way takes: the server
 * then runs on real time, not inside the frame, and the game keeps time as
 * it does on a socket — the world a little in the past, its own soldier
 * predicted (client/net/timeline.ts).
 *
 * The way it was — the game's own sim, stepped in the page by a `LocalDriver`
 * (client/driver.ts) — stays for one release behind `local` (`?local=1`), as
 * a fallback and as what the tests compare the server's path with; a driver
 * handed in (`driver`: a test's) steps a local sim too.
 *
 * **Its seats** are a server's (server/own-seats.ts): the player holds the
 * place of the bot its side would have had, and its team menu (CS's
 * jointeam and spectate: server/team-change.ts) takes it to watch the bots
 * play — a bot keeps its place — and back, as a guest of a server elsewhere
 * goes. A replay played has none: nobody is in it.
 *
 * **Every match is recorded** from its first tick by whoever steps it
 * (docs/plan D23; src/replay/recorder.ts): the page's server keeps the tape
 * of the match it makes, unless it is told not to (`record: false`), plays a
 * replay, or the match is nobody's (a backdrop, which asks for it).
 */
import { DEBUG_API } from "../core/debug-gate";
import { loopback, type LoopbackCopy } from "../net/loopback";
import type { ClientMessage, ServerMessage } from "../net/protocol";
import { MatchServer, type ServerOptions } from "../server/match-server";
import { OwnSeats } from "../server/own-seats";
import type { SeatView } from "../server/seat";
import { interestFilter } from "../sim/interest";
import type { MapData } from "../sim/map-types";
import { applyPackageDataToSim, type PackageDataBundle } from "../packages/data";
import { TapeRecorder } from "../replay/recorder";
import { createMatch, type MatchRecipe } from "../sim/recipe";
import type { Replay, ReplayRecipe } from "../sim/replay";
import type { Sim } from "../sim/sim";
import { LocalDriver, type DriverFactory, type SimDriver } from "./driver";
import { LagHost, lagLink, type LagOptions } from "./net/lag";
import { ReplayDriver } from "./replay-driver";
import { ReplicaDriver } from "./replica-driver";
import { hostAddons, registerPackageCleanup } from "./addons";

/** How a match is opened: what of `GameOptions` decides it. */
export interface OpenOptions {
  /**
   * Another way to open the match, whole (`MatchOpener`): a link to a server elsewhere, a tool's own wiring. Default:
   * the page's server behind a loopback link, as below.
   */
  readonly open?: MatchOpener;
  /** Step the sim in the page, with no server. */
  readonly local?: boolean;
  /** A driver for a sim made in the page (a test's). */
  readonly driver?: DriverFactory;
  /** Record the match as it is stepped (default: yes — `recorded`). */
  readonly record?: boolean;
  /** A match nobody plays (the menu's backdrop): not recorded unless it asks. */
  readonly backdrop?: boolean;
  /** Play this replay: the recipe is its own. */
  readonly replay?: Replay;
  /** What every message between the game and its server goes through (net/loopback.ts): nothing by default. */
  readonly wire?: LoopbackCopy;
  /** Tests: fail when something writes to the replica (client/replica-driver.ts `watch`). */
  readonly watchReplica?: boolean;
  /** The page's own client is sent only what its player may know, as any other client of its match (see the header). */
  readonly filtered?: boolean;
  /** The link between the game and its server takes time (see the header): the round trip, its jitter, its losses. */
  readonly net?: LagOptions;
  /** Extra folder addons its server hosts (client/addons.ts). Bundled custom games load automatically; replays use their recorded source. */
  readonly scripts?: readonly string[];
  /** Optional static package data (`data/attributes.json`, `data/teams.json`) applied deterministically to the local loopback server. */
  readonly packageData?: PackageDataBundle;
}

/**
 * What a match's server sends each of its clients, as the page's is made with it (`ServerOptions.filter`, `left`): the
 * match's interest filter (sim/interest/filter.ts) — every client its own player's share, but one that runs the match
 * (an operator), which is sent the whole unless `filtered`.
 */
export function shares(filtered = false): Pick<ServerOptions, "filter" | "left" | "known"> {
  const filter = interestFilter<SeatView>(undefined, filtered ? undefined : (seat) => seat.operator);
  // (`known`: nothing of the server's own is sent to anyone — not walked for the page's own client either, whose
  // share is the sim's state itself: a bot's mind is the debug channel's to show, client/debug-channel.ts.)
  return { filter, left: filter.left, known: true };
}

/** A match opened: the sim the game reads (a replica, unless it is stepped in the page), what advances it, and who the player is. */
export interface OpenedMatch {
  readonly sim: Sim;
  readonly driver: SimDriver;
  /** The player's soldier (-1: nobody plays). */
  readonly you: number;
}

/**
 * Opens the match a recipe makes: where a server elsewhere plugs in (its opener connects, waits for the hello and
 * answers the replica's driver; the recipe is then the server's own and this one only names the map), and how a tool
 * wires a server its own way (tools/loopback-bench.ts).
 */
export type MatchOpener = (recipe: MatchRecipe & { readonly map: MapData }) => OpenedMatch;

/** Is the match `o` opens recorded? Unless it says: every match that is played — not a replay being watched, not a backdrop. */
export const recorded = (o: Pick<OpenOptions, "record" | "replay" | "backdrop">): boolean => !o.replay && (o.record ?? o.backdrop !== true);

/** Open the match `recipe` makes, on its parsed map (see the header). */
export function openMatch(recipe: MatchRecipe & { readonly map: MapData }, o: OpenOptions = {}): OpenedMatch {
  if (o.open) return o.open(recipe);
  const mapId = recipe.map.def.id;
  const taped: ReplayRecipe = { ...recipe, map: mapId };
  const record = recorded(o);
  if (o.driver || o.local) {
    const match = createMatch(recipe);
    const driver = o.driver ? o.driver(match.sim) : o.replay ? new ReplayDriver(match.sim, o.replay) : new LocalDriver(match.sim);
    // Recorded as it is played (src/replay/recorder.ts): the recipe it was made from, then every step the local driver makes.
    if (record && driver instanceof LocalDriver) driver.recorder = new TapeRecorder(match.sim, taped);
    return { sim: match.sim, driver, you: match.players[0] ?? -1 };
  }
  // (A replay's jumps are run a few milliseconds a frame: the page's clock says when to stop.)
  const playback = o.replay ? { playback: o.replay, ...(typeof performance === "undefined" ? {} : { seekClock: () => performance.now() }) } : {};
  // (No `copy` of its own unless asked: the tests' default may be the wire — tests/as-on-a-wire.ts.)
  const link = loopback<ClientMessage, ServerMessage>({ ...(o.wire ? { copy: o.wire } : {}), ...(o.net ? lagLink(o.net) : {}) });
  // (On a link that takes time the server has a clock, the link's own: it times its client's round trip by it.)
  // (Its operator is the page's own debug harness only where the build has one: src/core/debug-gate.ts.)
  // (Its seats: the player's, and the team menu's way to watch and back — not in a replay, where nobody is.)
  const seats = o.replay ? null : new OwnSeats();
  const server = new MatchServer(recipe, { ...shares(o.filtered), ...(seats ? seats.options() : {}), ...(record ? { record: taped } : {}), ...playback, ...(o.net ? { now: () => link.now } : {}), harness: DEBUG_API });
  const map = (id: string): MapData => {
    if (id !== mapId) throw new Error(`The server's match is on map "${id}", not "${mapId}"`);
    return recipe.map;
  };
  // A link that takes time: real time passes for the server and the link together, and the driver keeps its own.
  const lag = o.net ? new LagHost({ link, server }) : null;
  const driver = new ReplicaDriver(link.client, { map, server, ...(o.watchReplica ? { watch: true } : {}), ...(lag ? { timed: true, pass: lag.pass, now: lag.now } : {}) });
  // The page's one client runs its match: its panel's actions are taken, its commands may drive any soldier.
  const player = server.players[0] ?? -1;
  const seat = server.connect(link.server, { soldier: player, operator: true, name: server.sim.soldier(player)?.name ?? "" });
  seats?.took(server.sim, seat.id, player);
  // Apply static package data tuning (data/attributes.json, data/items.json) on the local loopback server before scripts attach.
  if (!o.replay && o.packageData) registerPackageCleanup(server, applyPackageDataToSim(server.sim, o.packageData));
  // Its scripts (client/addons.ts): their engines made meanwhile, attached as soon as they are — a replay has its own.
  if (!o.replay) hostAddons(server, o.scripts ?? [], undefined, { applyPackageData: !o.packageData });
  // (The hello is here at once, however long the link takes: a game is made on the match it brings.)
  if (lag) link.flush();
  return { sim: driver.sim, driver, you: driver.you };
}
