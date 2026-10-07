/**
 * A dedicated server's tapes, one a match (docs/plan D23): the match server records each match from its first tick
 * (src/server/match-tapes.ts — the first from its recipe, each after it from the state it began at), and here each
 * becomes a replay file in the server's folder (server/replays.ts), with a header made as a page's is
 * (src/replay/meta.ts). A server that never changes map records every match for as long as it runs.
 *
 * - **As a match ends** (its mode's `end`, a heist won or lost) its file is written: a player fetches it from the
 *   results while the next one is on its way.
 * - **As the next begins** (by its mode's word, by a restart — `mp.restartgame`, the server's own after a match that
 *   stood over —, or its tape full after an hour) its tape is done: written again under the same name, with the
 *   intermission, its result the one it ended with — or "Restarted after 4:12", "The first 1:00:00".
 * - **As the map changes, or the server stops**, the match that runs is written once more, when it ran half a minute
 *   since it last was: "Left after 4:12".
 *
 * **Who played** in each is kept beside it (a player's key: its address and its name — what a guest fetches its own
 * by): who was seated as it began, and whoever was seated after, for as long as this run of the server lasts.
 *
 * A listener only marks that a match ended; files are made once the server's turn is over (`settle`), never inside a
 * tick — and made a file (gzipped) and written one at a time, a match's writes in their order.
 */
import type { MatchServer } from "../src/server/match-server";
import type { TapeEnd } from "../src/server/match-tapes";
import { headerOf, headText, lengthText } from "../src/replay/header";
import { metaOf, tapeDate, type Unfinished } from "../src/replay/meta";
import { encodeTape, type Tape, type TapeMeta } from "../src/replay/tape";
import { TICK_RATE } from "../src/sim/types";
import type { ServerReplays } from "./replays";

/** Seconds a match that is left must have run (since its file was last written) to be written again. */
export const SITTING_LEAST = 30;

export interface SittingOptions {
  readonly replays: ServerReplays;
  /** The build that records, as its version line prints it. */
  readonly build: string;
  /** The host's clock (a tape's date). */
  now(): Date;
  log(line: string): void;
  /** Who is seated now (keys): who plays in a match as it begins. */
  seated(): readonly string[];
}

/** A tape as a file: its bytes and its length — or why there is none. */
export type SittingFile = { readonly bytes: Uint8Array; readonly steps: number; readonly refused?: undefined } | { readonly refused: string };

/** What is known of a match's tape. */
interface MatchTape {
  /** When its first tick was made (null: none yet — a server that waits for its first player). */
  date: string | null;
  /** Its file, once written (its name stays: the next write goes over it). */
  name: string | null;
  readonly players: Set<string>;
  /** Its length when its file was last written (-1: never). */
  written: number;
  /** Its header's words as the match ended (its result, who was in it); null: it has not ended. */
  ended: TapeMeta | null;
  /** What is being written of it: the next write waits for it. */
  busy: Promise<unknown>;
}

export class Sitting {
  private now: MatchTape;
  /** Every write asked for so far (tests, a server that stops). */
  private writes: Promise<unknown> = Promise.resolve();
  /** A match ended since the last look: its file is due. */
  private due = false;
  private closed = false;

  constructor(
    readonly match: MatchServer,
    private readonly o: SittingOptions,
  ) {
    this.now = this.fresh();
    const sim = match.sim;
    // (Only marked here: the file is made once the turn is over — `settle`.)
    sim.events.on("mode", (e) => void (e.what === "end" && (this.due = true)));
    sim.events.on("heist", (e) => void ((e.what === "won" || e.what === "lost") && (this.due = true)));
  }

  /** A player is in the match (seated): its key, a guest's right to fetch the match's tape. */
  seat(key: string): void {
    this.now.players.add(key);
  }

  /** Who has played in the match that runs. */
  get players(): ReadonlySet<string> {
    return this.now.players;
  }

  /** The match that runs has ended (its results, its intermission): what a guest may fetch of it now gives nothing away. */
  get over(): boolean {
    return this.now.ended !== null;
  }

  /** The file of the match that runs, once written (its name). */
  get name(): string | null {
    return this.now.name;
  }

  /** Once the server's turn is over: the first tick dates the tape; a match that ended has its file written. */
  settle(): void {
    if (this.closed) return;
    if (this.now.date === null && (this.match.taping?.steps ?? 0) > 0) this.now.date = tapeDate(this.o.now());
    if (!this.due) return;
    this.due = false;
    const tape = this.match.tape();
    if (!tape) return;
    this.now.ended = this.metaOf(this.now, tape, "");
    this.write(this.now, tape, this.now.ended);
  }

  /** A match's tape ended (src/server/match-tapes.ts, between two ticks): it is written whole; the next match's begins. */
  ended(tape: Tape, why: TapeEnd): void {
    const done = this.now;
    this.now = this.fresh();
    if (this.closed) return;
    // (A match that ended keeps the result it ended with; one cut short says so.)
    const meta = done.ended ?? this.metaOf(done, tape, why === "full" ? "full" : why === "restart" ? "restarted" : "left");
    this.write(done, tape, meta);
  }

  /** The map changes, or the server stops: the match that runs is written once more, when there is more of it to write. */
  close(): void {
    if (this.closed) return;
    const tape = this.match.tape();
    if (tape && tape.steps - Math.max(0, this.now.written) >= SITTING_LEAST * TICK_RATE) this.write(this.now, tape, this.now.ended ?? this.metaOf(this.now, tape, "left"));
    this.closed = true;
  }

  /** The tape of the match that runs, so far, as a replay file (what `replay_get` sends of it) — or why there is none. */
  async file(): Promise<SittingFile> {
    const status = this.match.taping;
    if (!status) return { refused: "This server does not record its matches." };
    if (status.lost !== null) return { refused: status.lost };
    const tape = this.match.tape();
    if (!tape || tape.steps === 0) return { refused: "Nothing of this match has been played yet." };
    return { bytes: await encodeTape(tape, this.now.ended ?? this.metaOf(this.now, tape, "")), steps: tape.steps };
  }

  /** Every write asked for so far is done (tests). */
  async settled(): Promise<void> {
    await this.writes;
    await this.o.replays.settled();
  }

  private fresh(): MatchTape {
    return { date: null, name: null, players: new Set(this.o.seated()), written: -1, ended: null, busy: Promise.resolve() };
  }

  private metaOf(t: MatchTape, tape: Tape, why: Unfinished): TapeMeta {
    return metaOf(this.match, t.date ?? tapeDate(this.o.now()), this.o.build, tape.steps, why === "full", false, why);
  }

  /** Write match `t`'s file (in the place of the one written of it before), when its tape is longer than then. */
  private write(t: MatchTape, tape: Tape, meta: TapeMeta): void {
    if (!this.o.replays.writes || tape.steps === t.written) return;
    t.written = tape.steps;
    t.busy = t.busy
      .then(async () => {
        const bytes = await encodeTape(tape, meta);
        const header = headerOf(headText(bytes));
        if (!header) return this.o.log("replays: a match's tape could not be made into a file");
        const name = this.o.replays.write(bytes, header, t.name, t.players);
        if (name === null) return;
        const first = t.name === null;
        t.name = name;
        this.o.log(`replays: ${name} ${first ? "written" : "written again"} (${header.modeName} on ${header.mapName}, ${lengthText(tape.steps)}, ${header.result || "no end"}, ${(bytes.length / 1024).toFixed(0)} KB)`);
      })
      .catch(() => this.o.log("replays: a match's tape could not be written"));
    this.writes = Promise.all([this.writes, t.busy]);
    this.o.replays.track(t.busy);
  }
}
