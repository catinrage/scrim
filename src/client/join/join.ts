/**
 * Joining a server elsewhere (docs/plan D2, D21; M8a): the client's side of
 * the door (server/door.ts). `joinServer` opens a link to an address
 * (net/ws-link.ts), says hello — this build's protocol and content, the
 * player's name — and hears one of two things:
 *
 * - **joined**: the server's own hello came, and it is a match this game can
 *   show (a protocol it speaks, a map it has, the same version of it). What
 *   it hands over is the way a game opens that match (`GameOptions.open`):
 *   the replica the hello made and its driver (client/replica-driver.ts) —
 *   the same driver single player's match has, on another link. The client's
 *   player is not in the match yet: the game says when it is ready
 *   (`SimDriver.enter`).
 * - **failed**, with words the player can read (`JoinFailure`): what was
 *   typed is no address; nobody answered; the server refused (it is full, it
 *   is closing, it is another version: its own words); it plays a map this
 *   game does not have. After it has joined, the same hearer is told when the
 *   link is lost — the server closed it, or it broke.
 *
 * Nothing is tried again: whoever asked decides (the session's failure
 * screen offers it: client/session).
 *
 * **The link's two lanes.** Where this client has a datagram socket to give
 * the link (`JoinEnv.datagrams`: the desktop app's, a headless client's) its
 * unreliable lane gets a lane of its own (net/lane.ts): asked for once the
 * server's hello is through, up once a probe is answered, back on the
 * WebSocket when nothing comes — the game plays either way, and the link says
 * which it is on (`LinkEnd.lane`). A page in a browser has no such socket:
 * both its lanes travel on the WebSocket.
 */
import { MAPS } from "../../maps";
import { serverUrl, shownAddress } from "../../net/address";
import { conditionedEnd } from "../../net/conditioned";
import { LaneClient, type DatagramSocket } from "../../net/lane";
import { GOODBYE, type Closing, type Lane, type LaneStats, type LinkEnd } from "../../net/link";
import { PROTOCOL, type ClientMessage, type HelloMessage, type JoinMessage, type RefusedMessage, type ServerInfo, type ServerMessage } from "../../net/protocol";
import { CLOSE, wsClient } from "../../net/ws-link";
import { contentHash } from "../../sim/content";
import { hashValue } from "../../sim/hash";
import { parseMap } from "../../sim/map-parser";
import type { MapData, MapDef } from "../../sim/map-types";
import type { MatchOpener } from "../listen";
import { lagLink, type LagOptions } from "../net/lag";
import { ReplicaDriver } from "../replica-driver";

/** What kind of thing went wrong (the failure screen's mark; a test's handle). */
export type JoinFailureKind =
  /** What was typed is no address. */
  | "address"
  /** Nobody answered there. */
  | "unreachable"
  /** The server would not let this client in (full, closing). */
  | "refused"
  /** The server and this game are different versions (protocol, content, the map). */
  | "version"
  /** The link closed: the server shut it, or it broke. */
  | "closed"
  /** The match's host ended it (a game hosted from another player's desktop app goes with its host): nothing to try again. */
  | "ended"
  /** A game this page was to host did not come up (client/join/host.ts). */
  | "host"
  // appended (M9: the server's console)
  /** The server's operator put this client out (`kick`, `ban`): its words. */
  | "kicked"
  /** The server is changing its map (`changelevel`): the session joins it again at once (client/session/session.ts). */
  | "changing";

/** Why a join failed, or a joined match was lost, as the player is told. */
export interface JoinFailure {
  readonly kind: JoinFailureKind;
  /** A few words: the screen's title. */
  readonly title: string;
  /** What happened, and what to do about it. */
  readonly message: string;
}

/** Whom to join, and as whom. */
export interface JoinRequest {
  /** The server's address, as typed (net/address.ts `serverUrl`). */
  readonly address: string;
  /** The player's name (default: "Player"). */
  readonly name?: string;
  /** The server's admin token, for whoever runs it. */
  readonly token?: string;
  // appended (M9: the team pick)
  /**
   * The side to play for, where the server's match has sides (a team in play, by its index; "auto": wherever the
   * server puts the player — the side with fewer people). Absent: the player is asked as the match shows
   * (client/session/pick.ts).
   */
  readonly side?: number | "auto";
  /** The server is this page's own (a game it hosts: client/join/host.ts): its address is not one to remember. */
  readonly own?: boolean;
  /**
   * The link is made to take time on this client's end (net/conditioned.ts; `?join=…&ping=…&jitter=…&loss=…`): a bad
   * link to feel, and to look at, against a real server. Absent: the link as it is.
   */
  readonly net?: LagOptions;
  // appended (M9: a server's password — `sv.password`)
  /** The server's password, where it has one (never remembered). */
  readonly password?: string;
}

/** A server's match, joined: what a game is opened on. */
export interface JoinedMatch {
  /** The socket's address. */
  readonly url: string;
  /** What the server said of itself (null: nothing). */
  readonly server: ServerInfo | null;
  /** The match's map, as this game has it, and its mode. */
  readonly map: MapDef;
  readonly mode: string;
  /** How a game opens it (`GameOptions.open`). */
  readonly open: MatchOpener;
}

export interface JoinHearers {
  /** The match is there to be opened. */
  joined(match: JoinedMatch): void;
  /** The attempt failed; or, after `joined`, the link was lost. Heard once. */
  failed(why: JoinFailure): void;
}

/** A link's client end, with what a socket knows beside: whether anybody ever answered. */
export type JoinLink = LinkEnd<ClientMessage | JoinMessage, ServerMessage | RefusedMessage> & { readonly connected?: boolean };

export interface JoinEnv {
  /** How the link to a socket's address is made (default: a WebSocket). A test hands in its own. */
  readonly link?: (url: string) => JoinLink;
  /** The maps this game has (default: the registry). */
  readonly maps?: readonly MapDef[];
  /** How long the server has to answer the hello (ms; default ANSWER_WAIT_MS). */
  readonly answerWaitMs?: number;
  /** How a wait is timed (tests; default `setTimeout`): returns the way to call it off. */
  readonly later?: (fn: () => void, ms: number) => () => void;
  /**
   * Does the joined match's driver keep time of its own (client/replica-driver.ts `timed`: the world a little in the
   * past, the player's own soldier predicted)? Default: it does — a game's link takes time. False: a client that
   * plays in step with a server stepped by hand (tests, a headless client): states are shown as they arrive.
   */
  readonly timed?: boolean;
  /** The time such a driver keeps, ms (default: `performance.now()`; a test's link has a clock of its own). */
  readonly now?: () => number;
  // appended (M8b: a lane of its own)
  /**
   * What carries the datagrams of the link's unreliable lane to the server at `url` (see the header); null, or absent:
   * this client has none, and both lanes travel on the WebSocket.
   */
  readonly datagrams?: (url: string) => DatagramSocket | null;
}

/** How often a lane keeps its time (net/lane.ts `tick`), ms. */
const LANE_BEAT_MS = 100;

/** An attempt under way, or a match joined. */
export interface Joining {
  /** The socket's address (null: what was typed is none). */
  readonly url: string | null;
  /** Give up, or leave: the link is closed and nothing more is heard. */
  cancel(): void;
}

/** How long a server has to answer a hello (ms): a socket that never opens is given up on, not waited for. */
export const ANSWER_WAIT_MS = 12_000;

const timeout = (fn: () => void, ms: number): (() => void) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/** What a refusal is called on the failure screen. */
const REFUSAL_TITLE: Readonly<Record<RefusedMessage["reason"], string>> = {
  protocol: "Different version",
  content: "Different version",
  full: "Server full",
  hello: "Refused",
  closing: "Server closing",
  password: "Password needed",
  banned: "Banned",
  locked: "Too many tries",
};

/** What a refusal means when the server's own words did not arrive (its close says which it was: server/door.ts). */
const REFUSAL_WORDS: Readonly<Record<RefusedMessage["reason"], string>> = {
  protocol: "The server and this game are different versions: update the older one.",
  content: "The server and this game hold different content: one of them is another version.",
  full: "The server is full.",
  hello: "The server did not understand this game: it is not a version it knows.",
  closing: "The server is shutting down.",
  password: "The server asks for a password: type it under Join a server.",
  banned: "This address is banned from the server.",
  locked: "Too many wrong passwords from here: try again in a few minutes.",
};

/** A refusal as the player is told it: the server's own words. */
export function refusalFailure(refused: RefusedMessage): JoinFailure {
  const version = refused.reason === "protocol" || refused.reason === "content";
  return { kind: version ? "version" : "refused", title: REFUSAL_TITLE[refused.reason] ?? "Refused", message: refused.message };
}

/** What a guest is told when the game it was in went with its host. */
export const HOST_ENDED: JoinFailure = { kind: "ended", title: "The host ended the game", message: "The player who hosted it has left, and the game went with them." };

/** A link that closed, as the player is told it; `joined`: the match had begun. */
export function closedFailure(why: Closing, joined: boolean): JoinFailure {
  if (why.code === CLOSE.HostEnded) return HOST_ENDED;
  if (why.code === CLOSE.Changing) return { kind: "changing", title: "Changing map", message: "The server is changing its map: joining it again." };
  if (why.code === CLOSE.Kicked) return { kind: "kicked", title: why.reason.startsWith("Banned") ? "Banned" : "Kicked", message: why.reason !== "" ? `${why.reason}.`.replace(/\.\.$/, ".") : "The server's operator put you out of the game." };
  if (why.code === CLOSE.Away) return { kind: "closed", title: "Server closed", message: "The server is shutting down." };
  if (why.code === CLOSE.Flood) return { kind: "closed", title: "Disconnected", message: "The server closed the connection: this game sent it too much at once." };
  // (Before the match showed: its hello was waited for. After: its word that it is ready — the match loaded, a side picked.)
  if (why.code === CLOSE.Silent) return { kind: "closed", title: "Disconnected", message: joined ? "The server gave up waiting for this game to come in: it took too long to load, or to pick a side. Join again." : "The server gave up waiting for this game to say hello." };
  if (why.code === CLOSE.Broken) return { kind: "closed", title: "Connection lost", message: joined ? "The connection to the server was lost." : "The connection was lost before the match began." };
  if (why.code === CLOSE.Refused) {
    // (Its words were lost on the way: the close still says which refusal it was.)
    const reason = why.reason as RefusedMessage["reason"];
    return Object.hasOwn(REFUSAL_WORDS, reason) ? refusalFailure({ t: "refused", reason, message: REFUSAL_WORDS[reason] }) : { kind: "refused", title: "Refused", message: "The server would not let this game in." };
  }
  return { kind: "closed", title: "Server closed", message: `The server closed the connection${why.reason ? `: ${why.reason}` : "."}` };
}

/** What a server's hello is to this game: the map it names as this game has it, or why it cannot be played here. */
export function judgeServer(hello: HelloMessage, maps: readonly MapDef[]): { readonly map: MapDef; readonly failed?: undefined } | { readonly failed: JoinFailure; readonly map?: undefined } {
  const version = (message: string): { failed: JoinFailure } => ({ failed: { kind: "version", title: "Different version", message } });
  if (hello.protocol !== PROTOCOL) return version(`The server and this game are different versions (protocol ${hello.protocol} there, ${PROTOCOL} here): update the older one.`);
  const id = hello.snapshot?.map;
  const map = maps.find((m) => m.id === id);
  if (!map) return version(`The server plays on "${String(id)}", a map this game does not have: one of them is another version.`);
  const hash = hello.server?.mapHash;
  if (hash !== undefined && hash !== hashValue(map)) return version(`The server's ${map.name} is another version of the map than this game's: update the older one.`);
  return { map };
}

const ON_THE_STREAM: LaneStats = { datagrams: false, lossIn: Number.NaN, lossOut: Number.NaN, sent: 0, taken: 0, bad: 0, again: 0, flood: 0, large: 0 };

/** The driver's end of the link: everything goes through, but what arrives is looked at first (`joinServer`), and a close by the game is known to be one. */
class Tap implements LinkEnd<ClientMessage, ServerMessage> {
  handler: ((message: ServerMessage, lane: Lane) => void) | null = null;

  constructor(
    private readonly end: JoinLink,
    private readonly leaving: () => void,
  ) {}

  get open(): boolean {
    return this.end.open;
  }

  get datagrams(): boolean {
    return this.end.datagrams === true;
  }

  /** How the link's unreliable lane is doing (one with no lane of its own is on the stream, and counts nothing). */
  lane(): LaneStats {
    return this.end.lane?.() ?? ON_THE_STREAM;
  }

  send(message: ClientMessage, lane?: Lane): void {
    this.end.send(message, lane);
  }

  receive(handler: (message: ServerMessage, lane: Lane) => void): void {
    this.handler = handler;
  }

  onClose(handler: (why: Closing) => void): void {
    this.end.onClose(handler);
  }

  close(why: Closing = GOODBYE): void {
    this.leaving();
    this.end.close(why);
  }
}

/** Join the server at `request.address` (see the header). The hearers are called later, never inside this call. */
export function joinServer(request: JoinRequest, hear: JoinHearers, env: JoinEnv = {}): Joining {
  const url = serverUrl(request.address);
  const later = env.later ?? timeout;
  let over = false;
  /** One word to whoever asked, once; `after`: what to do once it is said. */
  const fail = (why: JoinFailure): void => {
    if (over) return;
    over = true;
    hear.failed(why);
  };
  if (!url) {
    later(() => fail({ kind: "address", title: "Not an address", message: `"${request.address.trim()}" is not a server's address. Type its host and, when it is not the usual one, its port: 192.168.1.20, or my-host:4500.` }), 0);
    return { url: null, cancel: () => void (over = true) };
  }
  const stream: JoinLink = env.link ? env.link(url) : wsClient<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>(url);
  // A lane of its own for what may be lost, where this client has a socket for it (see the header): kept in time by a
  // beat of its own, for as long as the link is open.
  const carrier = env.datagrams?.(url) ?? null;
  const laned = carrier ? new LaneClient<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>(stream, carrier, env.now ?? (() => performance.now())) : null;
  if (laned) {
    let off: () => void = () => {};
    const beat = (): void => {
      if (!laned.open) return;
      laned.tick();
      off = later(beat, LANE_BEAT_MS);
    };
    off = later(beat, LANE_BEAT_MS);
    laned.onClose(() => off());
  }
  // (The link with its lane is the link; whether anybody ever answered is still the WebSocket's to say.)
  const socket: JoinLink =
    laned === null
      ? stream
      : {
          get open() {
            return laned.open;
          },
          get datagrams() {
            return laned.datagrams;
          },
          get connected() {
            return stream.connected;
          },
          lane: () => laned.lane(),
          send: (message, lane) => laned.send(message, lane),
          receive: (handler) => laned.receive(handler),
          onClose: (handler) => laned.onClose(handler),
          close: (why) => laned.close(why),
        };
  // (A link asked to take time: both its ways wait on this end, on the clock the driver keeps.)
  const lag = request.net ? lagLink(request.net) : null;
  const end: JoinLink = lag ? conditionedEnd(socket, { ...(lag.up ? { out: lag.up } : {}), ...(lag.down ? { in: lag.down } : {}), ...(lag.lanes ? { lanes: lag.lanes } : {}), ...(lag.seed !== undefined ? { seed: lag.seed } : {}) }, { now: env.now ?? (() => performance.now()), later }) : socket;
  const maps = env.maps ?? MAPS;
  let joined = false;
  let refused: RefusedMessage | null = null;
  let parsed: MapData | null = null;
  const tap = new Tap(end, () => void (over = true));
  const driver = new ReplicaDriver(tap, {
    map: () => {
      if (!parsed) throw new Error("The server's hello named no map this game has");
      return parsed;
    },
    // A socket takes time: the driver keeps its own (the world a little in the past, the player's soldier predicted).
    timed: env.timed !== false,
    ...(env.now ? { now: env.now } : {}),
  });
  const answered = later(() => {
    if (joined || over) return;
    const silent: JoinFailure = end.connected === false ? unreachable(url) : { kind: "closed", title: "No answer", message: `The server at ${shownAddress(url)} did not answer in time.` };
    fail(silent);
    end.close();
  }, env.answerWaitMs ?? ANSWER_WAIT_MS);
  end.onClose((why) => {
    answered();
    if (over) return;
    // Refused: the server's own words. Never answered: nobody is there. Else the link was lost.
    fail(refused ? refusalFailure(refused) : !joined && end.connected === false ? unreachable(url) : closedFailure(why, joined));
  });
  end.receive((message, lane) => {
    if (over) return;
    if (!joined) {
      if (message?.t === "refused") {
        refused = message;
        return;
      }
      if (message?.t !== "hello") return;
      answered();
      const judged = judgeServer(message, maps);
      if (judged.failed) {
        fail(judged.failed);
        end.close();
        return;
      }
      parsed = parseMap(judged.map);
      tap.handler?.(message, lane);
      if (!driver.joined) {
        // (The driver would not take the hello: it says why to whoever asks for its sim.)
        let reason = "The server's hello could not be read.";
        try {
          void driver.sim;
        } catch (err) {
          reason = err instanceof Error ? err.message : String(err);
        }
        fail({ kind: "version", title: "Different version", message: reason });
        end.close();
        return;
      }
      joined = true;
      const map = judged.map;
      hear.joined({ url, server: message.server ?? null, map, mode: driver.sim.state.mode.id, open: () => ({ sim: driver.sim, driver, you: driver.you }) });
      return;
    }
    if (message.t !== "refused") tap.handler?.(message, lane);
  });
  end.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name: request.name ?? "Player", ...(request.token ? { token: request.token } : {}), ...(request.password ? { password: request.password } : {}) });
  return {
    url,
    cancel: () => {
      answered();
      if (over && !joined) return;
      over = true;
      // (A game that was opened on it closes its driver, and with it the link; an attempt given up has no game.)
      end.close();
    },
  };
}

const unreachable = (url: string): JoinFailure => ({ kind: "unreachable", title: "No answer", message: `Nobody answers at ${shownAddress(url)}. Check the address, and that the server is running and can be reached from here.` });
