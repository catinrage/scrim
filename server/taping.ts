/**
 * A dedicated server's tape of its sitting (docs/plan D23): the match server records from its first tick
 * (src/server/match-server.ts `record`), and here what it records becomes a replay file in the server's folder
 * (server/replays.ts), with a header made as a page's is (src/replay/meta.ts).
 *
 * A **sitting** is one match server's life — the server's start, or a `changelevel`, to the next one or its close: a
 * mode that plays match after match plays them all in it, and the tape holds them all (a replay begins at a
 * recipe, never in the middle of one). So:
 *
 * - **as each match ends** (its mode's `end`, a heist won or lost) the sitting's file is written — and written again,
 *   under the same name, as the next one ends;
 * - **as the sitting ends** (a change of map, the server stopping) it is written once more, when it ran half a
 *   minute since it last was: "Left after 4:12";
 * - **who played** in it is kept beside it (a player's key: its address and its name — what a guest fetches its own
 *   by), for as long as this run of the server lasts.
 *
 * A listener only marks that a match ended; the file is made once the server's turn is over (`settle`, after its
 * ticks), never inside a tick. A tape that fills (an hour: `TAPE_LIMITS`) holds the sitting up to there, and the log
 * says so once.
 */
import type { MatchServer } from "../src/server/match-server";
import { headerOf, headText, lengthText } from "../src/replay/header";
import { metaOf, tapeDate, type Unfinished } from "../src/replay/meta";
import { encodeTape } from "../src/replay/tape";
import { TICK_RATE } from "../src/sim/types";
import type { ServerReplays } from "./replays";

/** Seconds a sitting that is left must have run (since its file was last written) to be written again. */
export const SITTING_LEAST = 30;

export interface SittingOptions {
  readonly replays: ServerReplays;
  /** The build that records, as its version line prints it. */
  readonly build: string;
  /** The host's clock (a tape's date). */
  now(): Date;
  log(line: string): void;
}

/** A sitting's tape as a file: its bytes and its length — or why there is none. */
export type SittingFile = { readonly bytes: Uint8Array; readonly steps: number; readonly refused?: undefined } | { readonly refused: string };

export class Sitting {
  /** When its first tick was made (null: none yet — a server that waits for its first player). */
  private date: string | null = null;
  /** Its file, once written (its name stays: the next write goes over it). */
  name: string | null = null;
  /** Who has played in it (keys: address and name). */
  readonly players = new Set<string>();
  /** A match ended since the last look: its file is due. */
  private due = false;
  /** The tape's length when its file was last written (-1: never). */
  private written = -1;
  private told = false;
  private closed = false;

  constructor(
    readonly match: MatchServer,
    private readonly o: SittingOptions,
  ) {
    const sim = match.sim;
    // (Only marked here: the file is made once the turn is over — `settle`.)
    sim.events.on("mode", (e) => void (e.what === "end" && (this.due = true)));
    sim.events.on("heist", (e) => void ((e.what === "won" || e.what === "lost") && (this.due = true)));
  }

  /** A player is in it (seated): its key, a guest's right to fetch the sitting's tape. */
  seat(key: string): void {
    this.players.add(key);
  }

  /** Once the server's turn is over: the first tick dates the tape; a match that ended has its file written. */
  settle(): void {
    if (this.closed) return;
    if (this.date === null && this.match.steps > 0) this.date = tapeDate(this.o.now());
    const status = this.match.taping;
    if (status?.full && !this.told) {
      this.told = true;
      this.o.log(`replays: the tape of this sitting is full (${lengthText(status.steps)}): what follows is not recorded until the map changes`);
    }
    if (!this.due) return;
    this.due = false;
    this.write("");
  }

  /** The sitting ends (a change of map, the server stopping): its file written once more, when there is more of it to write. */
  close(): void {
    if (this.closed) return;
    const steps = this.match.taping?.steps ?? 0;
    if (steps - Math.max(0, this.written) >= SITTING_LEAST * TICK_RATE) this.write("left");
    this.closed = true;
  }

  /** The tape so far as a replay file (what `replay_get` sends of the match that runs) — or why there is none. */
  file(why: Unfinished = ""): SittingFile {
    const status = this.match.taping;
    if (!status) return { refused: "This server does not record its matches." };
    if (status.lost !== null) return { refused: status.lost };
    const tape = this.match.tape();
    if (!tape || tape.steps === 0) return { refused: "Nothing of this match has been played yet." };
    const meta = metaOf(this.match, this.date ?? tapeDate(this.o.now()), this.o.build, tape.steps, status.full, false, status.full ? "full" : why);
    return { bytes: encodeTape(tape, meta), steps: tape.steps };
  }

  /** Write the sitting's file (in place of the one before), when its tape is longer than when it was last written. */
  private write(why: Unfinished): void {
    if (!this.o.replays.writes) return;
    const made = this.file(why);
    if (made.refused !== undefined || made.steps === this.written) return;
    const header = headerOf(headText(made.bytes));
    if (!header) return void this.o.log("replays: the sitting's tape could not be made into a file");
    const name = this.o.replays.write(made.bytes, header, this.name, this.players);
    if (name === null) return;
    const first = this.name === null;
    this.name = name;
    this.written = made.steps;
    this.o.log(`replays: ${name} ${first ? "written" : "written again"} (${header.modeName} on ${header.mapName}, ${lengthText(made.steps)}, ${(made.bytes.length / 1024).toFixed(0)} KB)`);
  }
}
