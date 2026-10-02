/**
 * What a page says of the server it is on (`__scrim.ext.server.status()`; a test run of the desktop app posts it:
 * desktop/boot-report.ts): where its session stands, which server, who its player is, and where everyone its client
 * holds a body of stands — what a check of two clients in one match compares (one's own soldier with the other's
 * picture of it, at the server's tick both name).
 */
import type { Game } from "../game";
import type { SideCount } from "../../net/protocol";
import type { Screen } from "../session/machine";
import type { PickView } from "../session/pick";
import { rosterOf } from "../../sim/interest/roster";
import { giveAddresses, type Hosted } from "./host";
import type { JoinFailure } from "./join";

export interface NetBody {
  readonly id: number;
  readonly name: string;
  readonly team: number;
  readonly bot: boolean;
  readonly alive: boolean;
  /** Where it stands (m), to a millimetre. */
  readonly x: number;
  readonly y: number;
}

export interface NetStatus {
  /** What the session shows: connecting, loading, playing, failed … */
  readonly screen: Screen;
  /** The server the page is on, as it is shown (null: none — a match of its own). */
  readonly server: string | null;
  /** The match is a server's elsewhere, and the player does not run it. */
  readonly remote: boolean;
  readonly guest: boolean;
  /** The player's soldier (-1: none yet), the sim's tick and the mode and map its replica is of. */
  readonly you: number;
  readonly tick: number;
  readonly mode: string;
  readonly map: string;
  /** The bodies the client's state holds: its own, and whoever its player knows of. */
  readonly bodies: readonly NetBody[];
  /** Everyone in the match by name: the players first say who is a player. */
  readonly players: readonly string[];
  readonly bots: number;
  /** Why the server's match is not there, when the failure screen is up. */
  readonly failure: Pick<JoinFailure, "kind" | "title" | "message"> | null;
  // appended (M9: the team pick)
  /** The team pick, while the player is asked which side to play for: how the sides stand, and why the last one asked for was not given. */
  readonly pick: { readonly sides: readonly SideCount[]; readonly refused: string | null; readonly pending: boolean } | null;
  // appended (M9: a game hosted from the desktop app)
  /** The game this page hosts, while its match runs: its port and the addresses to give, each with the port (null: it hosts none). */
  readonly hosting: { readonly port: number; readonly addresses: readonly string[] } | null;
  /** What the player was last told as it was put back at the menu: the game it was a guest of went with its host (null: nothing). */
  readonly notice: Pick<JoinFailure, "kind" | "title" | "message"> | null;
  // appended (M8b: a lane of its own)
  /**
   * How the page's link to its server is doing (client/net/timeline.ts `NetStats`; null: it has no link that takes
   * time): what its unreliable lane travels on — datagrams of its own, or the stream —, the share the lane lost each
   * way (null: not known), the round trip (ms; null: not known yet), and of the last second the states that arrived
   * and the frames in which the picture of the others stood.
   */
  readonly link: { readonly lane: "datagram" | "stream"; readonly lossIn: number | null; readonly lossOut: number | null; readonly ping: number | null; readonly states: number; readonly stood: number } | null;
}

/** What `net.status()` reads of the session. */
export interface NetSession {
  readonly screen: Screen;
  readonly started: boolean;
  readonly game: Game;
  readonly server: string | null;
  readonly failed: JoinFailure | null;
  readonly picking?: PickView | null;
  readonly hosting?: Hosted | null;
  readonly noticed?: JoinFailure | null;
}

const mm = (v: number): number => Math.round(v * 1000) / 1000;

export function netStatus(session: NetSession): NetStatus {
  const game = session.started ? session.game : null;
  const state = game?.sim.state;
  const roster = state ? rosterOf(state) : [];
  const failure = session.failed;
  const net = game?.net() ?? null;
  const known = (v: number): number | null => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
  return {
    screen: session.screen,
    server: session.server,
    remote: game?.remote === true,
    guest: game?.guest === true,
    you: game?.localId ?? -1,
    tick: state?.tick ?? -1,
    mode: state?.mode.id ?? "",
    map: game?.sim.map.data.def.id ?? "",
    bodies: (state?.soldiers ?? []).map((s) => ({ id: s.id, name: s.name, team: s.team, bot: s.isBot, alive: s.alive, x: mm(s.x), y: mm(s.y) })),
    players: roster.filter((r) => !r.isBot).map((r) => r.name),
    bots: roster.filter((r) => r.isBot).length,
    failure: failure ? { kind: failure.kind, title: failure.title, message: failure.message } : null,
    pick: session.picking ? { sides: session.picking.sides, refused: session.picking.refused, pending: session.picking.pending } : null,
    hosting: session.hosting ? { port: session.hosting.port, addresses: giveAddresses(session.hosting) } : null,
    notice: session.noticed ? { kind: session.noticed.kind, title: session.noticed.title, message: session.noticed.message } : null,
    link: net ? { lane: net.lane, lossIn: known(net.lossIn), lossOut: known(net.lossOut), ping: known(net.ping), states: net.states, stood: net.stood } : null,
  };
}
