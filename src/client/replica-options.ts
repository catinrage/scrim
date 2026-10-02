/**
 * What a replica's driver is made with (client/replica-driver.ts `ReplicaDriver`): the map registry, the server when
 * it runs in this process, and how the link keeps time.
 */
import type { TapeStatus } from "../replay/recorder";
import type { Tape } from "../replay/tape";
import type { MapData } from "../sim/map-types";
import type { Replay } from "../sim/replay";
import type { PlaybackInfo } from "../sim/replay-seek";
import type { Sim } from "../sim/sim";

/** A match's server in this process, as its client's driver uses it (server/match-server.ts `MatchServer` is one). */
export interface ListenServer {
  /** The authoritative sim (tests and the debug API poke it: `SimDriver.authority`). */
  readonly sim: Sim;
  readonly alpha: number;
  /** Was its sim written to behind its back since it last sent? */
  readonly dirty: boolean;
  /** Make the ticks now due, calling `beforeTick` before each. */
  advance(realSeconds: number, beforeTick?: () => void): number;
  /** Send what changed since the last send, now. */
  sync(): void;
  replay(): Replay | null;
  close(): void;
  // appended (replays kept and watched: src/replay/, sim/replay-seek.ts)
  /** The match's tape so far, when it is recorded and can be replayed (what a file is made of); else null. */
  tape?(): Tape | null;
  /** How the tape stands; null: the match is not recorded. */
  readonly taping?: TapeStatus | null;
  /** The match can no longer be replayed from its inputs: its state was written by hand. */
  spoil?(why: string): void;
  /** How the replay it plays stands; null: a match that is played. */
  readonly playback?: PlaybackInfo | null;
  /** Put the head of the replay it plays at recorded step `step`. */
  seek?(step: number): void;
}

export interface ReplicaOptions {
  /** The map a server's hello names, parsed: the page's registry (the server's own parse when it is in this process). */
  readonly map: (id: string) => MapData;
  /** The server, when it runs in this process: the frame makes its time pass, and the driver ends it as it closes. */
  readonly server?: ListenServer;
  /**
   * Tests: check that nothing wrote to the replica between the server's words (its hash, taken after a state is
   * shown, is still its hash when the next arrives — every state at first, then every few). Whoever did is told: a
   * scene is set in the sim that is stepped.
   */
  readonly watch?: boolean;
  // appended (the client's timing on a link that takes time: client/net/)
  /**
   * The link takes time — a socket, a loopback with latency —: the driver keeps time of its own (see the header).
   * Whoever opens a match over such a link says so (client/join/join.ts, client/listen.ts). Default: false — a server
   * in this process is stepped by the frame, and a link that delivers at once (a test's) shows each state as it comes.
   */
  readonly timed?: boolean;
  /** On a link that takes time, the player's own soldier is predicted (default true; false: it too is the server's, in the past). */
  readonly predict?: boolean;
  /** The time, ms, on a link that takes time (default `performance.now()`; a loopback's own clock, a test's). */
  readonly now?: () => number;
  /**
   * A server in this process behind a link that takes time: called as each frame starts with the real seconds that
   * passed — whoever makes that time pass for the server and the link (client/net/lag.ts). The driver does not step
   * such a server itself.
   */
  readonly pass?: (realSeconds: number) => void;
}

/** The number within its tick of an event the client's own prediction said (`EventStamp.seq`): the server's count from 0. */
export const PREDICTED = -1;
