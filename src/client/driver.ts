/**
 * The seam between the game and the sim it shows (the sim boundary; docs/plan
 * M4.9's `SimDriver`, the network spike's answer 2). The game does three
 * things with its sim: it advances it once a frame, it hands it actions, and
 * it reads it — the state and the events — through a read-only view. A
 * `SimDriver` is exactly that, and nothing above it knows where the sim's
 * ticks come from.
 *
 * The game's own is the `ReplicaDriver` (client/replica-driver.ts): its sim
 * is a never-stepped replica of a server's — single player's server runs in
 * the page, behind a loopback link (client/listen.ts). `LocalDriver`, here,
 * is the way it was: the sim lives in the page and is stepped by the driver
 * itself, tick by tick, on the fixed-step loop. It stays for one release as a
 * fallback (`GameOptions.local`, `?local=1`) and as what the tests compare
 * the server's path with.
 */
import type { WatchAsk } from "../sim/perception/watch";
import type { SidesInfo } from "../net/protocol";
import type { LinkTrouble } from "./net/link-trouble";
import type { TapeStatus } from "../replay/recorder";
import type { Tape } from "../replay/tape";
import type { Dispatch, Request } from "../sim/actions";
import type { Replay } from "../sim/replay";
import type { PlaybackInfo } from "../sim/replay-seek";
import type { CommandSet, Sim } from "../sim/sim";
import type { SimEvents, SimView } from "../sim/view";
import { FixedStep } from "./loop";
import type { OwnPose } from "./net/prediction";
import type { AheadPose } from "./net/prediction-stand-ins";
import type { NetStats } from "./net/timeline";
import type { ServerConsole } from "./net/server-console";
import type { ChatInbox } from "./net/chat-inbox";
import type { VoteInbox } from "./net/vote-inbox";
import type { TapeFetches } from "./net/tape-fetch";

export interface SimDriver {
  /** The sim as the client reads it: its state and its queries (sim/view.ts). */
  readonly view: SimView;
  /** What happens in it, to subscribe to (handlers run as its ticks do). */
  readonly events: SimEvents;
  /** How far the frame stands between the last tick and the next, 0..1: what rendering blends by. */
  readonly alpha: number;
  /** Game time per real second: 1, slow motion's ½ or ¼, 0 while paused. */
  timeScale: number;
  /**
   * Advance by `realSeconds` of real time: every tick now due is made, and `commands()` is asked for each one's
   * commands just before it (so a command is sampled per tick, never per frame). Returns the ticks made.
   */
  advance(realSeconds: number, commands: () => CommandSet): number;
  /** Hand the sim an action (sim/actions.ts). Answers what it did when that is known at once. */
  dispatch: Dispatch;
  /** Start counting time afresh (after a restart: no fraction of a tick left over). */
  resync(): void;
  /**
   * The match is over for this client (it starts another, or goes back to its menu: client/session): nothing more
   * comes from the sim — every listener on its events is let go, whoever subscribed and whether or not it kept its
   * way to unsubscribe — and what the driver made for the match ends with it (its link, a server in the page). A
   * driver that is closed is not advanced again.
   */
  close(): void;
  // appended (single player through a server: client/replica-driver.ts)
  /**
   * The sim that is stepped, when it is in this page and this client's to run — the local driver's own, the server's
   * behind its operator's replica —: what the game's debug channel is made of (client/debug-channel.ts: a test and
   * the debug API poke it through `Game.authority`, the debug views read their facts off it). `writing` (the
   * default): the caller may write to it — from then on `sync` compares the whole state; false: it only reads.
   * Undefined: it is on a server elsewhere, or this client is a guest of it.
   */
  authority?(writing?: boolean): Sim | undefined;
  /**
   * The view shows what `authority` holds now: for whoever wrote to it behind the driver's back (a test, the debug
   * API). `deep` (the default): fields written by hand too, not only actions and events. Nothing to do for a sim
   * the driver steps itself.
   */
  sync?(deep?: boolean): void;
  /** The match so far as a replay (sim/replay.ts), when it is being recorded; else null. */
  recording?(): Replay | null;
  // appended (M8a: a server elsewhere — client/replica-driver.ts)
  /**
   * Hand the sim an action and hear what it did when that is known: at once from a sim in this page, with the
   * server's word from one elsewhere (where `dispatch` answers nothing). Absent: `dispatch`'s answer is all there is.
   */
  request?: Request;
  /** The soldier the match's server says the player is now (-1: none); absent: the game's own to know (a sim stepped in the page). */
  readonly you?: number;
  /** The player runs the match (its sandbox tools, its clock); absent: it does (a sim stepped in the page). */
  readonly operator?: boolean;
  /**
   * The game is shown and its player at the controls: a server that waits for the client to be ready is told (nothing
   * to do otherwise) — `side`: the side its player asks to play for (none: the server's choice); `watch`: it asks to
   * watch, not to play (with that side, where the mode's watchers know a side's alone).
   */
  enter?(side?: number, watch?: boolean): void;
  /** The match's server is elsewhere (at the other end of a socket): nothing of it is stepped in this page. Absent or false: it is here. */
  readonly remote?: boolean;
  // appended (the client's timing on a link that takes time: client/net/timeline.ts)
  /**
   * The driver shows its states on a timeline of its own, apart from the ticks it asks commands for (a link that takes
   * time): it calls `capture` before each new tick's state — where whoever blends between two states takes the one
   * shown until then. Absent or false: a state is shown right after its tick's commands are asked for, and that is
   * the moment.
   */
  readonly buffered?: boolean;
  capture?: (() => void) | null;
  /** The player's own soldier as the picture draws it, when the driver predicts it (client/net/prediction.ts); null or absent: as any other body. */
  readonly own?: OwnPose | null;
  /** How the link is doing (the net graph: ui/net-graph.ts); null or absent: nothing waits on it. */
  net?(): NetStats | null;
  // appended (M8b: what the player's own hands threw, shown at once — client/net/prediction-stand-ins.ts)
  /** The things the picture draws ahead of the world, by entity id (`Interpolator.ahead`); null or absent: none. */
  readonly ahead?: ReadonlyMap<number, AheadPose> | null;
  // appended (M9: the team pick — the ready step, net/protocol.ts)
  /** Its player is not in the match yet: the server waits for the client to say it is ready (`enter`). Absent or false: it is in it. */
  readonly waiting?: boolean;
  /**
   * How the match's sides stand, as its server last said while the client waits (`refused`: why the side asked for
   * was not given — the client waits on), and how often it has said so. Null or absent: it said nothing of them.
   */
  readonly sides?: (SidesInfo & { readonly refused?: string }) | null;
  readonly sidesSaid?: number;
  // appended (replays kept and watched: src/replay/, sim/replay-seek.ts)
  /**
   * The match's tape so far (src/replay/tape.ts: what a file is made of), when whoever steps it is in this page and
   * records it, and it can be replayed; null: there is none (`taping` says why).
   */
  tape?(): Tape | null;
  /**
   * How the match's tape stands: its length, whether it is full, and — `lost` — why the match cannot be replayed
   * from it: its state was written by hand, or its server is elsewhere (the server has the tape, not this page).
   * Null or absent: the match is not recorded, and nothing is to be said of it (a backdrop, a replay being watched).
   */
  taping?(): TapeStatus | null;
  /** How the replay being played stands; null or absent: a match that is played. */
  playback?(): PlaybackInfo | null;
  /** Put the head of the replay being played at recorded step `step` (nothing for a match that is played): the world is shown afresh there, after a `reset`. */
  seek?(step: number): void;
  // appended (every player's round trip: the scoreboard's PING)
  /**
   * Every player's round trip as the match's server measured it (server/latency.ts), by soldier: whole milliseconds,
   * or `LATENCY_AWAY` (its link is down, its seat held) — and how often the server has said them. Real time, beside
   * the roster: not the sim's. Absent, or empty: none was said (a match stepped in this page has no link to time).
   */
  readonly latency?: ReadonlyMap<number, number>;
  readonly latencySaid?: number;
  // appended (M9: the server's console — client/net/server-console.ts)
  /** The match's server's console, as this client reaches it: a line run there, what the server said to everyone. Absent: none (a sim stepped in the page). */
  readonly admin?: ServerConsole;
  // appended (spectating: sim/perception/watch.ts)
  /** Tell the match's server how the player asks to watch while it is down (`watch`: net/protocol.ts). Absent: nobody to tell (a sim stepped in the page). */
  watchAs?(ask: WatchAsk): void;
  // appended (M8b: people come and go — a watcher, a link that drops)
  /**
   * The client watches, by its server's word (`you` is then -1): the side it watches with (-1: none), and whether it
   * came late and plays once its mode lets it in (`waits`). Null or absent: it plays, or waits to be let in.
   */
  readonly watcher?: { readonly side: number; readonly waits: boolean } | null;
  /** How the match's link stands where it can drop and be come back on (client/net/link-trouble.ts); null or absent: it is up. */
  trouble?(): LinkTrouble | null;
  /** Trigger an immediate reconnect attempt while the link is dropped and a hold token is present. */
  reconnectNow?(): void;
  // appended (replays fetched from the server: client/net/tape-fetch.ts)
  /** The replay files the match's server sends this client, as they come. Absent: none come (a sim stepped in the page). */
  readonly fetches?: TapeFetches;
  // appended (the team menu: CS's jointeam and spectate — client/team-menu.ts, server/team-change.ts)
  /**
   * The player asks to be elsewhere in the match (its client has its seat): to watch (`watch`), or to play for side
   * `side` (none: the server's choice). The server's answer is its next word: who the player is (`you`, `watcher`), or
   * why not (`team`) — and `answer` hears it: null, taken; else why not. Absent: there is nobody to ask (a sim stepped
   * in the page).
   */
  change?(side?: number, watch?: boolean, answer?: (refused: string | null) => void): void;
  /** How the player's last ask of `change` stands (absent: it asked none, or there is nobody to ask). */
  readonly team?: TeamAsk;
  // appended (chat: client/net/chat-inbox.ts, server/chat.ts)
  /** Chat with the match's server: what the player says, the lines it may read. Absent: nobody to talk to (a sim stepped in the page, a replay). */
  readonly chat?: ChatInbox;
  // appended (Zero-VPS Networking: end-of-match map & mode vote — client/net/vote-inbox.ts)
  /** End-of-match map & mode vote inbox for a server match. Absent on local-only / replay drivers. */
  readonly vote?: VoteInbox;
}

/** How a player's ask to be elsewhere in the match stands (`SimDriver.team`). */
export interface TeamAsk {
  /** It is on its way: the server has not answered it yet. */
  readonly pending: boolean;
  /** Why the last was not taken, in the server's words; null: it was taken, or none was refused. */
  readonly refused: string | null;
  /** How many the server has answered (whoever shows them sees a new word by it). */
  readonly said: number;
}

/** How a game gets its driver for the sim it made (`GameOptions.driver`). */
export type DriverFactory = (sim: Sim) => SimDriver;

/** Past this many logged actions the driver keeps the newest half (sim/sim.ts `actionLog`): a replay's recorder keeps its own record. */
const LOG_CAP = 4096;

/** What is told every step a driver makes, with the commands it gave the sim (a match's tape: src/replay/recorder.ts). */
export interface StepRecorder {
  record(commands: CommandSet): void;
  /** What it has recorded so far, when that is a replay (null: the match cannot be replayed). */
  replay?(): Replay | null;
  /** The same as a tape, and how it stands (src/replay/recorder.ts). */
  tape?(): Tape | null;
  readonly status?: TapeStatus;
  /** The match can no longer be replayed from its inputs: its state was written by hand. */
  spoil?(why: string): void;
}

/** Why a match whose state was written by hand has no tape (the debug API's `game.authority`, a test's). */
export const WRITTEN_BY_HAND = "This match cannot be replayed: its state was written by hand (the debug API), and a replay holds only what was played.";
/** Why a guest of a server elsewhere has no tape. */
export const SERVERS_TAPE = "This match is a server's: the server has its tape, not this page — replay_get (or Download the replay, at its end) fetches it into your Replays.";

/** The sim stepped in the page, with no server: the fallback (see the header). */
export class LocalDriver implements SimDriver {
  /** The fixed-step accumulator: the sim steps by exactly one tick at a time, rendering blends between two. */
  readonly loop = new FixedStep();
  /** Told each step as it is made (a replay being recorded); null: nobody. */
  recorder: StepRecorder | null = null;

  constructor(readonly sim: Sim) {}

  get view(): SimView {
    return this.sim;
  }

  get events(): SimEvents {
    return this.sim.events;
  }

  /** The sim it steps is the one it shows: handed out to be written to (`writing`), its tape is lost. */
  authority(writing = true): Sim {
    if (writing) this.recorder?.spoil?.(WRITTEN_BY_HAND);
    return this.sim;
  }

  get alpha(): number {
    return this.loop.alpha;
  }

  get timeScale(): number {
    return this.loop.timeScale;
  }

  set timeScale(scale: number) {
    this.loop.timeScale = scale;
  }

  recording(): Replay | null {
    return this.recorder?.replay?.() ?? null;
  }

  tape(): Tape | null {
    return this.recorder?.tape?.() ?? null;
  }

  taping(): TapeStatus | null {
    return this.recorder?.status ?? null;
  }

  advance(realSeconds: number, commands: () => CommandSet): number {
    const ticks = this.loop.advance(realSeconds);
    for (let i = 0; i < ticks; i++) {
      const given = commands();
      this.sim.step(given);
      this.recorder?.record(given);
    }
    const log = this.sim.actionLog;
    // (While a match is recorded the log is trimmed only once a step has been made: the recorder took what was logged
    // up to it, and has yet to see what was dispatched since.)
    if (log.length > LOG_CAP && (ticks > 0 || !this.recorder)) log.splice(0, log.length - LOG_CAP / 2);
    return ticks;
  }

  dispatch: Dispatch = (action) => this.sim.dispatch(action);

  resync(): void {
    this.loop.reset();
  }

  close(): void {
    this.sim.events.clear();
  }
}
