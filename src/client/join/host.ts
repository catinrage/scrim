/**
 * A game this page hosts (docs/plan D2, D21; M9): what the menu's Host a
 * game asks of the session (`HostRequest`), how the session has it hosted
 * (`HostPort`: the desktop app's bridge starts the server program —
 * client/desktop-bridge.ts; a browser's page has none), and what the page
 * knows of a game it hosts (`Hosted`: the addresses to give).
 *
 * The session asks the port to start the server, joins it on this machine's
 * own address as its operator — with the word the app made for that run,
 * which is shown nowhere — and stops it when the match is left
 * (client/session/session.ts).
 */
import type { HostAnswer, HostFailure, HostSetup, UpnpStatus } from "../desktop-api";
import type { JoinFailure } from "./join";

/** A game to host and to play in as its host. */
export interface HostRequest {
  /** What the app is asked to host (src/client/desktop-api.ts). */
  readonly setup: HostSetup;
  /** The host's own name in it (default: the one the page remembers). */
  readonly name?: string;
}

/** How a game is hosted, and stopped. */
export interface HostPort {
  start(setup: HostSetup): Promise<HostAnswer>;
  /** Stop the game this page hosts (nothing when it hosts none). */
  stop(): void;
}

/** A game this page hosts, once it is up. */
export interface Hosted {
  readonly port: number;
  /** This machine's addresses on its networks, the likeliest first, without the port (server/announce.ts). */
  readonly addresses: readonly string[];
  /** Public IP mapped via UPnP IGD when auto port-forwarding succeeded. */
  readonly externalAddress?: string;
  /** Outcome of UPnP auto port-forwarding for this hosted game. */
  readonly upnp?: UpnpStatus;
}

/** The address a page joins the game it hosts by: this machine's own. */
export const ownAddress = (port: number): string => `127.0.0.1:${port}`;

/** The addresses to give for a hosted game: each with its port, as a friend types it. */
export const giveAddresses = (hosted: Hosted): string[] => hosted.addresses.map((a) => (a.includes(":") ? `[${a}]:${hosted.port}` : `${a}:${hosted.port}`));

/** Public `ws://<external-ip>:<port>` address when UPnP mapped the hosted port; null otherwise. */
export const publicAddress = (hosted: Hosted): string | null =>
  hosted.externalAddress ? `ws://${hosted.externalAddress.includes(":") ? `[${hosted.externalAddress}]` : hosted.externalAddress}:${hosted.port}` : null;

const TITLES: Readonly<Record<HostFailure, string>> = {
  setup: "Could not host",
  missing: "Cannot host",
  port: "Port in use",
  start: "Could not host",
  busy: "One moment",
};

/** Why a game could not be hosted, as the player is told it: the app's own words. */
export const hostFailure = (answer: Extract<HostAnswer, { ok: false }>): JoinFailure => ({ kind: "host", title: TITLES[answer.reason] ?? "Could not host", message: answer.message });

/** What a page that cannot host says when asked to. */
export const NO_HOST: JoinFailure = { kind: "host", title: "Cannot host", message: "Only the desktop app can host a game: a browser's page cannot accept connections." };
