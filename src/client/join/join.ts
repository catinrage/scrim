/**
 * Joining a server elsewhere (docs/plan D2, D21; M8a): the client's side of
 * the door (server/door.ts). `joinServer` opens a link to an address
 * (net/ws-link.ts), says hello — this build's protocol and content, the
 * player's name — and hears one of two things:
 *
 * - **joined**: the server's own hello came, and it is a match this game can
 *   show (a protocol it speaks, and its map loaded). A missing or changed map
 *   downloads from the server's hash-addressed endpoint and is cached in the
 *   profile; only validated map data is used, scoped to this match. What
 *   it hands over is the way a game opens that match (`GameOptions.open`):
 *   the replica the hello made and its driver (client/replica-driver.ts) —
 *   the same driver single player's match has, on another link. The client's
 *   player is not in the match yet: the game says when it is ready
 *   (`SimDriver.enter`).
 * - **failed**, with words the player can read (`JoinFailure`): what was
 *   typed is no address; nobody answered; the server refused (it is full, it
 *   is closing, it is another version: its own words); its map cannot be
 *   downloaded or validated. After joining, the same hearer hears when the
 *   link is lost — the server closed it, or it broke.
 *
 * A join that failed is not tried again: whoever asked decides (the
 * session's failure screen offers it: client/session).
 *
 * **A match's link that drops** is another matter (docs/plan M8.8; CS the
 * yardstick). Where the server holds seats (its hello gave a word:
 * net/protocol.ts) and the link broke — or the server, which speaks all
 * along, has said nothing for `SILENT_MS`, whatever the socket says —, the
 * client comes back by itself: a new link, a hello with the word, again every
 * `RETRY_MS` for as long as the seat is held — the driver says how that
 * stands, for whoever shows it (client/replica-driver.ts `trouble`:
 * "Connection lost · reconnecting 12 s"). The server's hello there is the
 * match again, whole, into the same replica (`relink`): the game goes on.
 * Told that its place was not kept, or the time over, the hearer is told once
 * (`failed`, kind "dropped"). A link the client closed itself (it left) or the
 * server closed for cause is never come back on.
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
import type { DatagramSocket } from "../../net/lane";
import type { Closing, Lane } from "../../net/link";
import { PROTOCOL, type HelloMessage, type RefusedMessage, type ServerInfo } from "../../net/protocol";
import { cleanServerPack } from "../../net/wire/messages";
import { CLOSE, dropped } from "../../net/ws-link";
import { registerCustomModels } from "../looks/custom-models";
import { installCustomItems } from "../../packages/items";
import type { ClientIntegrityClaim } from "../../core/integrity";
import { desktopBridge } from "../desktop-bridge";
import { installCustomVfx } from "../../packages/vfx";
import type { UnpackedPackage } from "../../packages/pack";
import { contentHash } from "../../sim/content";
import { hashValue } from "../../sim/hash";
import { parseMap } from "../../sim/map-parser";
import type { MapData, MapDef } from "../../sim/map-types";
import type { MatchOpener } from "../listen";
import type { LagOptions } from "../net/lag";
import { ReplicaDriver } from "../replica-driver";
import { serverLink, Tap, type JoinLink } from "./link";
import type { MapCache } from "./map-cache";
import { serverMap, type MapFetch } from "./map-download";
import type { PackCache } from "./pack-cache";
import { serverPack, type PackFetch } from "./pack-download";
import { forgetReconnectToken, rememberReconnectToken } from "./reconnect-tokens";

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
  | "changing"
  // appended (M8b: a seat that outlives its link)
  /** The match's link dropped and its seat could not be had again — the time ran out, or the server did not keep it. */
  | "dropped"
  /** The server's map could not be downloaded or validated. */
  | "map"
  /** The server's compressed `.scrimpack` addon bundle could not be downloaded or validated. */
  | "pack";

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
  /** Explicit desktop integrity claim (defaults to the cached boot verification result in Electron). */
  readonly integrity?: ClientIntegrityClaim;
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
  // appended (Zero-VPS Networking: dropped-player seat hold reconnect token)
  /** Explicit reconnect token to reclaim a held seat on this server. */
  readonly resume?: string;
}

/** A server's match, joined: what a game is opened on. */
export interface JoinedMatch {
  /** The socket's address. */
  readonly url: string;
  /** What the server said of itself (null: nothing). */
  readonly server: ServerInfo | null;
  /** The match's validated map (bundled, cached or downloaded), and its mode. */
  readonly map: MapDef;
  readonly mode: string;
  /** How a game opens it (`GameOptions.open`). */
  readonly open: MatchOpener;
  /** Validated `.scrimpack` client bundle downloaded for this match, if the server runs an addon package. */
  readonly pack?: UnpackedPackage;
}

export interface JoinHearers {
  /** The match is there to be opened. */
  joined(match: JoinedMatch): void;
  /** The attempt failed; or, after `joined`, the link was lost. Heard once. */
  failed(why: JoinFailure): void;
  /** A missing map is loading from the profile's cache or downloading from the server. */
  progress?(message: string): void;
}

export type { JoinLink } from "./link";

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
  // appended (M8b: a link that drops — see the header)
  /** How long after a try to come back that failed the next is made (ms; default RETRY_MS). */
  readonly retryMs?: number;
  /** Downloaded map storage and HTTP transport; tests can supply an isolated cache and server. */
  readonly mapCache?: MapCache;
  readonly fetchMap?: MapFetch;
  readonly mapWaitMs?: number;
  /** Downloaded `.scrimpack` storage and HTTP transport; tests can supply an isolated cache and server. */
  readonly packCache?: PackCache;
  readonly fetchPack?: PackFetch;
  readonly packWaitMs?: number;
}


/** An attempt under way, or a match joined. */
export interface Joining {
  /** The socket's address (null: what was typed is none). */
  readonly url: string | null;
  /** Give up, or leave: the link is closed and nothing more is heard. */
  cancel(): void;
}

/** How long a server has to answer a hello (ms): a socket that never opens is given up on, not waited for. */
export const ANSWER_WAIT_MS = 12_000;
/** A missing map's download, including cache lookup and validation, is bounded separately from the hello. */
export const MAP_WAIT_MS = 60_000;
/**
 * A server that has said nothing for this long has lost its link (ms: client/replica-driver.ts `quiet`): the client
 * comes back on another. Never judged across a stretch the page itself stood still (a program built, a tab hidden):
 * the server's word waits in the socket meanwhile.
 */
export const SILENT_MS = 12_000;
/** The most of the time between two looks that counts (ms): a page that stood still longer has not heard yet what came meanwhile. */
const STOOD_MS = 1000;
/** How often that is looked at (ms). */
const LISTEN_EVERY_MS = 250;
/** Coming back: how long a try has to be answered, and how long after one that failed the next is made (ms). */
export const ATTEMPT_WAIT_MS = 4000;
export const RETRY_MS = 1000;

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
  resume: "Your place was not kept",
  integrity: "Integrity check required",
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
  resume: "The server did not keep your place in the match: you were away too long, or the match started again.",
  integrity: "This server requires a verified Scrim desktop install (sv.pure).",
};

let cachedDesktopIntegrity: ClientIntegrityClaim | null = null;

/** Cache the desktop app's boot-verified integrity claim so `joinServer` sends it synchronously in `hello`. */
export function setDesktopIntegrityClaim(claim: ClientIntegrityClaim | null): void {
  cachedDesktopIntegrity = claim;
}

/** A refusal as the player is told it: the server's own words. */
export function refusalFailure(refused: RefusedMessage): JoinFailure {
  const version = refused.reason === "protocol" || refused.reason === "content";
  return { kind: version ? "version" : "refused", title: REFUSAL_TITLE[refused.reason] ?? "Refused", message: refused.message };
}

/** What a player is told whose link dropped and did not come back while its seat was held. */
export const GAVE_UP: JoinFailure = { kind: "dropped", title: "Connection lost", message: "The connection to the server was lost, and it did not come back in time. Your place in the match is gone." };

/** What a guest is told when the game it was in went with its host. */
export const HOST_ENDED: JoinFailure = { kind: "ended", title: "The host ended the game", message: "The player who hosted it has left, and the game went with them." };

/** The refusal a link was closed for, when its words were lost on the way: the close still says which it was (null: it does not). */
function refusedBy(why: Closing): RefusedMessage | null {
  const reason = why.reason as RefusedMessage["reason"];
  return why.code === CLOSE.Refused && Object.hasOwn(REFUSAL_WORDS, reason) ? { t: "refused", reason, message: REFUSAL_WORDS[reason] } : null;
}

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
    const said = refusedBy(why);
    return said ? refusalFailure(said) : { kind: "refused", title: "Refused", message: "The server would not let this game in." };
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

/** Join the server at `request.address` (see the header). The hearers are called later, never inside this call. */
export function joinServer(request: JoinRequest, hear: JoinHearers, env: JoinEnv = {}): Joining {
  const url = serverUrl(request.address);
  const later = env.later ?? timeout;
  const now = env.now ?? ((): number => performance.now());
  let over = false;
  let download: AbortController | null = null;
  /** One word to whoever asked, once; `after`: what to do once it is said. */
  let cleanupItems: (() => void) | null = null;
  let cleanupModels: (() => void) | null = null;
  let cleanupVfx: (() => void) | null = null;
  const releaseItems = (): void => {
    cleanupItems?.();
    cleanupItems = null;
    cleanupModels?.();
    cleanupModels = null;
    cleanupVfx?.();
    cleanupVfx = null;
  };
  const fail = (why: JoinFailure): void => {
    if (over) return;
    over = true;
    download?.abort();
    releaseItems();
    hear.failed(why);
  };
  if (!url) {
    later(() => fail({ kind: "address", title: "Not an address", message: `"${request.address.trim()}" is not a server's address. Type its host and, when it is not the usual one, its port: 192.168.1.20, or my-host:4500.` }), 0);
    return { url: null, cancel: () => void (over = true) };
  }
  const maps = env.maps ?? MAPS;
  let joined = false;
  let parsed: MapData | null = null;
  const buffered: { message: import("../../net/protocol").ServerMessage; lane: Lane }[] = [];
  /** The link in use — the one the match came by, or the one being tried after it dropped (null: none, between two tries). */
  let current: JoinLink | null = null;
  /** The link dropped, and the client is coming back (see the header): since when (ms), and how long its seat is held (s). */
  let away: { readonly since: number; readonly hold: number } | null = null;
  /** Cancels the currently scheduled reconnect backoff wait when the player clicks "Reconnect now". */
  let retryOff: (() => void) | null = null;
  const first = serverLink(url, request.net, env, later);
  const tap = new Tap(first, () => {
    over = true;
    retryOff?.();
    retryOff = null;
    download?.abort();
    releaseItems();
    // Explicit close/leave invalidates any remembered token for this address.
    forgetReconnectToken(url);
    // (A try under way to come back is given up with the game.)
    if (current && current !== first) current.close();
  });
  const driver = new ReplicaDriver(tap, {
    map: () => {
      if (!parsed) throw new Error("The server's map has not loaded");
      return parsed;
    },
    // A socket takes time: the driver keeps its own (the world a little in the past, the player's soldier predicted).
    timed: env.timed !== false,
    ...(env.now ? { now: env.now } : {}),
  });

  /** The match's link is gone (`why`): its seat is held, and the client comes back for it — or it is over, and said. */
  const drop = (why: Closing): void => {
    if (over || away) return;
    current = null;
    // (One that still waits to be let in has no seat to come back to: the server holds none for it.)
    if (driver.word === null || driver.hold <= 0 || driver.waiting || !dropped(why.code)) {
      if (why.code === CLOSE.HostEnded || why.code === CLOSE.Kicked || why.code === CLOSE.Changing || why.code === CLOSE.Away) forgetReconnectToken(url);
      return fail(closedFailure(why, true));
    }
    rememberReconnectToken(url, driver.word, driver.hold, now());
    away = { since: now(), hold: driver.hold };
    driver.reconnecting = { since: now(), hold: driver.hold };
    again(0);
  };
  /** Try once more in `ms` — or give up: the seat's time is over. */
  const again = (ms: number): void => {
    retryOff?.();
    retryOff = later(() => {
      retryOff = null;
      if (over || !away || current) return;
      if (now() - away.since >= away.hold * 1000) {
        forgetReconnectToken(url);
        return fail(GAVE_UP);
      }
      // (The word of the seat, as the server last gave it: never shown, never logged.)
      open(serverLink(url, request.net, env, later), driver.word);
    }, ms);
  };
  driver.onReconnectNow = () => {
    if (over || !away) return;
    if (now() - away.since >= away.hold * 1000) {
      forgetReconnectToken(url);
      return fail(GAVE_UP);
    }
    if (current) {
      const stale = current;
      current = null;
      stale.close({ code: CLOSE.Stale, reason: "Manual reconnect retry" });
    }
    again(0);
  };

  /** The server's hello came on the first link: the match this game is to show, or why it cannot. */
  const loaded = (end: JoinLink, message: HelloMessage, lane: Lane, map: MapDef, pack?: UnpackedPackage): void => {
    if (over || current !== end) return;
    releaseItems();
    if (pack?.data?.models) cleanupModels = registerCustomModels(pack.data.models);
    if (pack?.data?.items && pack.data.items.length > 0) cleanupItems = installCustomItems(pack.data.items);
    if (pack?.data?.vfx && pack.data.vfx.length > 0) cleanupVfx = installCustomVfx(pack.data.vfx);
    parsed = parseMap(map);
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
    for (const held of buffered.splice(0)) tap.handler?.(held.message, held.lane);
    if (message.resume !== undefined && (message.hold ?? 0) > 0) {
      rememberReconnectToken(url, message.resume, message.hold!, now());
    }
    hear.joined({ url, server: message.server ?? null, map, mode: driver.sim.state.mode.id, open: () => ({ sim: driver.sim, driver, you: driver.you }), ...(pack ? { pack } : {}) });
    listen();
  };

  /** A bundled map is immediate. An advertised `.scrimpack` or missing/different map is resolved before seating. */
  const greeted = (end: JoinLink, message: HelloMessage, lane: Lane): void => {
    if (message.protocol !== PROTOCOL) {
      const judged = judgeServer(message, maps);
      fail(judged.failed ?? { kind: "version", title: "Different version", message: `The server speaks protocol ${message.protocol}, this game ${PROTOCOL}.` });
      end.close();
      return;
    }
    if (message.server?.pack !== undefined) {
      const packInfo = cleanServerPack(message.server.pack);
      if (!packInfo) {
        fail({ kind: "pack", title: "Addon pack invalid", message: "The server advertised malformed addon pack metadata." });
        end.close();
        return;
      }
      const controller = new AbortController();
      download = controller;
      const off = later(() => {
        if (over || current !== end) return;
        fail({ kind: "pack", title: "Addon download timed out", message: "The server's addon pack did not arrive in time. Join again to retry." });
        end.close();
      }, env.packWaitMs ?? env.mapWaitMs ?? MAP_WAIT_MS);
      void (async () => {
        const pkg = await serverPack(url, packInfo, controller.signal, {
          cache: env.packCache,
          fetch: env.fetchPack,
          progress: (text) => { if (!over) hear.progress?.(text); },
        });
        let map: MapDef | null = null;
        if (pkg.customMap && pkg.customMap.id === message.snapshot.map) {
          if (message.server?.mapHash !== undefined && hashValue(pkg.customMap) !== message.server.mapHash) {
            throw new Error("The addon pack's map does not match the server's map hash.");
          }
          map = pkg.customMap;
        } else {
          const judged = judgeServer(message, maps);
          if (!judged.failed) map = judged.map;
          else if (message.server?.mapDownload === true) {
            map = await serverMap(url, message.snapshot.map, message.server.mapHash, controller.signal, {
              cache: env.mapCache,
              fetch: env.fetchMap,
              progress: (text) => { if (!over) hear.progress?.(text); },
            });
          } else {
            throw new Error(judged.failed.message);
          }
        }
        return { pkg, map };
      })().then(({ pkg, map }) => {
        off();
        loaded(end, message, lane, map, pkg);
      }).catch((error: unknown) => {
        off();
        if (over || current !== end) return;
        fail({ kind: "pack", title: "Addon download failed", message: error instanceof Error ? error.message : "The server's addon pack could not be loaded. Join again to retry." });
        end.close();
      });
      return;
    }
    const judged = judgeServer(message, maps);
    if (!judged.failed) return loaded(end, message, lane, judged.map);
    if (message.server?.mapDownload !== true) {
      fail(judged.failed);
      end.close();
      return;
    }
    const controller = new AbortController();
    download = controller;
    const off = later(() => {
      if (over || current !== end) return;
      fail({ kind: "map", title: "Map download timed out", message: "The server's map did not arrive in time. Join again to retry." });
      end.close();
    }, env.mapWaitMs ?? MAP_WAIT_MS);
    void serverMap(url, message.snapshot.map, message.server.mapHash, controller.signal, { cache: env.mapCache, fetch: env.fetchMap, progress: (text) => { if (!over) hear.progress?.(text); } }).then((map) => {
      off();
      loaded(end, message, lane, map);
    }).catch((error: unknown) => {
      off();
      if (over || current !== end) return;
      fail({ kind: "map", title: "Map download failed", message: error instanceof Error ? error.message : "The server's map could not be loaded. Join again to retry." });
      end.close();
    });
  };

  /**
   * `fn` once `ms` of the page's waking time have passed: a stretch it stood still (a program built, a tab hidden)
   * counts STOOD_MS at most — what came meanwhile is heard first. Returns the way to call it off.
   */
  const awake = (fn: () => void, ms: number): (() => void) => {
    let left = ms;
    let at = now();
    let off = later(look, LISTEN_EVERY_MS);
    function look(): void {
      const t = now();
      left -= Math.min(t - at, STOOD_MS);
      at = t;
      if (left <= 0) fn();
      else off = later(look, LISTEN_EVERY_MS);
    }
    return () => off();
  };

  /** Say hello on `end` — for a seat of its own, or (`word`) for the one it had — and hear what comes of it. */
  const open = (end: JoinLink, word: string | null): void => {
    current = end;
    let refused: RefusedMessage | null = null;
    /** The server's hello came by this link: the match is on it. */
    let live = false;
    // (A try to come back is waited for on the page's waking time: a page that stood still has not heard yet.)
    const answered = (word !== null ? awake : later)(
      () => {
        if (live || over || current !== end) return;
        current = null;
        if (word !== null) again(env.retryMs ?? RETRY_MS);
        else fail(end.connected === false ? unreachable(url) : { kind: "closed", title: "No answer", message: `The server at ${shownAddress(url)} did not answer in time.` });
        // (A try to come back let go as stale, never with a goodbye: the server may have given it the seat, and holds it.)
        end.close(word !== null ? { code: CLOSE.Stale, reason: "No answer in time" } : undefined);
      },
      word !== null ? ATTEMPT_WAIT_MS : (env.answerWaitMs ?? ANSWER_WAIT_MS),
    );
    end.onClose((why) => {
      answered();
      if (over || current !== end) return;
      // The match's own link: its seat may be held. One that was being tried: refused in words, or not there yet.
      if (live) return drop(why);
      current = null;
      if (word !== null) {
        const said = refused ?? refusedBy(why);
        if (said) {
          if (said.reason === "resume") {
            forgetReconnectToken(url);
            // If this was an initial join using an expired/stale remembered token, fall back cleanly to a fresh join.
            if (!joined && request.resume === undefined) {
              open(serverLink(url, request.net, env, later), null);
              return;
            }
          }
          return fail(said.reason === "resume" ? { kind: "dropped", title: REFUSAL_TITLE.resume, message: said.message } : refusalFailure(said));
        }
        if (away) return again(env.retryMs ?? RETRY_MS);
        return fail(end.connected === false ? unreachable(url) : closedFailure(why, false));
      }
      // Refused: the server's own words. Never answered: nobody is there. Else the link was lost.
      fail(refused ? refusalFailure(refused) : end.connected === false ? unreachable(url) : closedFailure(why, false));
    });
    end.receive((message, lane) => {
      if (over || current !== end) return;
      if (live) {
        if (message.t !== "refused") {
          if (joined) tap.handler?.(message, lane);
          else if (buffered.length < 512) buffered.push({ message, lane });
          else { fail({ kind: "map", title: "Map download failed", message: "The server sent too much while its map was loading." }); end.close(); }
        }
        return;
      }
      if (message?.t === "refused") {
        refused = message;
        return;
      }
      if (message?.t !== "hello") return;
      answered();
      live = true;
      if (!joined) return greeted(end, message, lane);
      // Back, on another link: the driver takes the match whole again, into the replica its game shows.
      away = null;
      retryOff?.();
      retryOff = null;
      if (message.resume !== undefined && (message.hold ?? 0) > 0) {
        rememberReconnectToken(url, message.resume, message.hold!, now());
      }
      tap.swap(end);
      driver.relink();
      tap.handler?.(message, lane);
    });
    const integrity = request.integrity ?? cachedDesktopIntegrity ?? undefined;
    if (!integrity) {
      const bridge = desktopBridge();
      if (bridge?.verifyIntegrity) {
        void bridge.verifyIntegrity().then((r) => {
          if (r && r.verified) cachedDesktopIntegrity = { verified: r.ok, hash: r.bundleHash };
        }).catch(() => undefined);
      }
    }
    end.send({
      t: "hello",
      protocol: PROTOCOL,
      content: contentHash(),
      name: request.name ?? "Player",
      ...(request.token ? { token: request.token } : {}),
      ...(request.password ? { password: request.password } : {}),
      ...(word !== null ? { resume: word } : {}),
      ...(integrity ? { integrity } : {}),
    });
  };

  /**
   * While the match runs: a server that has said nothing for too long has lost its link, whatever the socket says (a
   * cable pulled sends no goodbye) — the link is let go as stale, and the client comes back on another.
   */
  let looked = now();
  /** The server's silence as counted on the page's waking time (ms): a stretch the page stood still counts STOOD_MS at most. */
  let silent = 0;
  const listen = (): void => {
    later(() => {
      if (over) return;
      const at = now();
      const passed = at - looked;
      looked = at;
      const quiet = driver.quiet;
      // (Away, nothing is judged: the count starts again on the link it comes back on. Heard since the last look — or as
      // it was taken, on a clock too coarse to say which came first —: its silence starts there. Else it goes on, by no
      // more than a waking look's worth.)
      silent = away ? 0 : quiet <= passed ? Math.min(quiet, STOOD_MS) : silent + Math.min(passed, STOOD_MS);
      const end = current;
      // (Only where there is a seat to come back to: a server that holds none is waited for, as it always was.)
      if (end && !away && driver.word !== null && driver.hold > 0 && !driver.waiting && silent >= SILENT_MS) {
        const stale: Closing = { code: CLOSE.Stale, reason: "No word from the server" };
        drop(stale);
        end.close(stale);
      }
      listen();
    }, LISTEN_EVERY_MS);
  };

  open(first, request.resume ?? null);
  return {
    url,
    cancel: () => {
      if (over && !joined) return;
      over = true;
      retryOff?.();
      retryOff = null;
      download?.abort();
      releaseItems();
      forgetReconnectToken(url);
      // (A game that was opened on it closes its driver, and with it the link; an attempt given up has no game.)
      current?.close();
      if (current !== first) first.close();
    },
  };
}

const unreachable = (url: string): JoinFailure => ({ kind: "unreachable", title: "No answer", message: `Nobody answers at ${shownAddress(url)}. Check the address, and that the server is running and can be reached from here.` });
