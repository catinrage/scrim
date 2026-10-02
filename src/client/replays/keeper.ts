/**
 * A match's tape, kept as a file (docs/plan D23: every match is recorded,
 * and kept): what the page's session tells of its matches (client/session)
 * is turned into replay files in the player's store (client/replays/store.ts).
 *
 * - **By itself**, as a match ends by its mode's own word (`ended`), and as
 *   one that had not ended is left after half a minute of play (`left`): one
 *   of the last few the store keeps. A mode that plays match after match in
 *   one sitting keeps one file of it: the sitting so far, written again as
 *   each match ends, the one before it removed.
 * - **By hand** (`byHand`: the console's `record`), at any time: the tape so
 *   far, kept until the player removes it. A match kept by hand and left
 *   right after is not kept a second time by itself.
 *
 * The file's header is made here (src/replay/header.ts): the build, the
 * match's names, who is in it, when it began (the page's clock, never the
 * sim's), how it ended (src/replay/result.ts).
 *
 * **What cannot be kept is said** in the game's log, once a match: a tape
 * that is full (an hour: what follows is not recorded), a match whose state
 * was written by hand, a match on a server elsewhere — the server has its
 * tape, not this page.
 */
import { lengthText, type TapePlayer } from "../../replay/header";
import type { TapeStatus } from "../../replay/recorder";
import { resultOf, unfinished } from "../../replay/result";
import { encodeTape, type Tape, type TapeMeta } from "../../replay/tape";
import { rosterOf } from "../../sim/interest/roster";
import { modeById } from "../../sim/teams/modes";
import { teamDef } from "../../sim/teams/teams";
import { TICK_RATE } from "../../sim/types";
import type { SimView } from "../../sim/view";
import type { ReplayStore, Saved } from "./store";

/** A game, as far as its tape is kept. */
export interface TapedGame {
  readonly sim: SimView;
  /** The match's tape so far (null: there is none — `taping` says why), and how it stands (null: it is not recorded). */
  tape(): Tape | null;
  taping(): TapeStatus | null;
}

export interface KeeperOptions {
  readonly store: ReplayStore;
  /** The build that records, as its version line prints it. */
  readonly build: string;
  /** The page's clock (a match's date). */
  now?(): Date;
  /** The game's log: something kept, and something the player should know. */
  note?(text: string): void;
  warn?(text: string): void;
}

/** Seconds a match that is left before its end must have run for its tape to be kept by itself: a look round the sandbox is not a match. */
export const LEFT_LEAST = 30;

/** What is known of a game's tape. */
interface Held {
  /** When the match began (ISO 8601, UTC, to the second). */
  readonly date: string;
  /** The last tape of it kept by itself: its length, whether the match stood ended, and — once the store has answered — its file. */
  own: { readonly steps: number; readonly over: boolean; name: string | null } | null;
  /** How long the tape was when it was last kept by hand (0: never). */
  hand: number;
  /** What was said of it already: that it is full, that it is lost. */
  full: boolean;
  lost: boolean;
  /** What is being written for it: the next waits for it. */
  busy: Promise<unknown>;
}

const stamp = (date: Date): string => `${date.toISOString().slice(0, 19)}Z`;

/** The header's words for the match `game` plays, as it stands now. */
export function metaOf(game: TapedGame, date: string, build: string, steps: number, full: boolean, kept: boolean): TapeMeta {
  const st = game.sim.state;
  const players: TapePlayer[] = rosterOf(st)
    .slice(0, 64)
    .map((r) => ({ id: r.id, name: r.name, team: r.team, bot: r.isBot }));
  return {
    build,
    modeName: modeById(st.mode.id).name,
    mapName: game.sim.map.data.def.name,
    teams: st.teams.map((_, t) => teamDef(st, t).name),
    players,
    date,
    // (A tape that filled before the match's end holds no end; one kept by hand while the match runs is its first part.)
    ...((full ? null : resultOf(st)) ?? unfinished(steps, full ? "full" : kept ? "" : "left")),
    kept,
  };
}

export class TapeKeeper {
  private readonly held = new WeakMap<object, Held>();

  constructor(private readonly o: KeeperOptions) {}

  /** The player's store (the list, the console). */
  get store(): ReplayStore {
    return this.o.store;
  }

  private of(game: TapedGame): Held {
    let held = this.held.get(game);
    if (!held) this.held.set(game, (held = { date: stamp(this.o.now?.() ?? new Date()), own: null, hand: 0, full: false, lost: false, busy: Promise.resolve() }));
    return held;
  }

  /** A match has been made: its tape's date is now. */
  began(game: TapedGame): void {
    this.of(game);
  }

  /** Once a frame of a match: a tape that has filled says so, once. */
  frame(game: TapedGame): void {
    const held = this.held.get(game);
    if (!held || held.full) return;
    const status = game.taping();
    if (!status?.full) return;
    held.full = true;
    this.o.warn?.(`This match's tape is full (${lengthText(status.steps)}): what follows is not recorded.`);
  }

  /** The match's tape as a file's bytes now — or why there is none. */
  file(game: TapedGame, kept: boolean): { readonly bytes: Uint8Array; readonly steps: number; readonly refused?: undefined } | { readonly refused: string } {
    const status = game.taping();
    if (!status) return { refused: "This match is not recorded." };
    const tape = status.lost === null ? game.tape() : null;
    if (!tape) return { refused: status.lost ?? "This match has no tape." };
    if (tape.steps === 0) return { refused: "Nothing of this match has been played yet." };
    return { bytes: encodeTape(tape, metaOf(game, this.of(game).date, this.o.build, tape.steps, status.full, kept)), steps: tape.steps };
  }

  /** The match ended by its mode's own word: its tape is kept by itself. */
  ended(game: TapedGame): void {
    this.own(game, true);
  }

  /**
   * The match is left (another takes its place, or the menu): its tape is kept by itself when it had not ended —
   * and had run `LEFT_LEAST` seconds, or that much since it was last kept, by itself or by hand.
   */
  left(game: TapedGame): void {
    const held = this.held.get(game);
    const status = game.taping();
    if (!held || !status) return;
    const over = resultOf(game.sim.state) !== null;
    // Kept as it ended, and it stands ended still: that file is the match.
    if (held.own?.over && over) return;
    if (status.lost === null && status.steps - Math.max(held.own?.steps ?? 0, held.hand) < LEFT_LEAST * TICK_RATE) return;
    this.own(game, over);
  }

  /** Keep the tape so far by the player's own hand (the console's `record`): its entry in the store, or why not. */
  byHand(game: TapedGame): Promise<Saved> {
    const made = this.file(game, true);
    if (made.refused !== undefined) return Promise.resolve({ refused: made.refused });
    const held = this.of(game);
    const before = held.hand;
    // (Counted as kept from now: a match left while its file is being written is not kept twice. Refused, it was not.)
    held.hand = Math.max(before, made.steps);
    const saved = held.busy.then(() => this.o.store.save(made.bytes, true));
    held.busy = saved.then(
      (kept) => void (kept.refused !== undefined && (held.hand = before)),
      () => void (held.hand = before),
    );
    return saved;
  }

  /** Keep the tape so far by itself, in the place of the one kept of this match before. */
  private own(game: TapedGame, over: boolean): void {
    const held = this.of(game);
    const status = game.taping();
    if (!status) return;
    if (status.lost !== null) {
      // (Said once: a match without a tape is no surprise the second time.)
      if (!held.lost) this.o.note?.(status.lost);
      held.lost = true;
      return;
    }
    const made = this.file(game, false);
    if (made.refused !== undefined) return;
    const before = held.own;
    if (before && before.steps === made.steps) return;
    const now = { steps: made.steps, over, name: null as string | null };
    held.own = now;
    const st = game.sim.state;
    const what = `${modeById(st.mode.id).name} on ${game.sim.map.data.def.name}, ${lengthText(made.steps)}`;
    held.busy = held.busy
      .then(() => this.o.store.save(made.bytes, false))
      .then(async (saved) => {
        if (saved.refused !== undefined) {
          // (None are kept by themselves: the player's own setting, and nothing to say.)
          if (this.o.store.bound > 0) this.o.warn?.(`The replay of ${what} was not kept: ${saved.refused}`);
          return;
        }
        now.name = saved.name;
        // The one kept of this sitting before is this one's first part: it goes.
        if (before?.name && before.name !== saved.name) await this.o.store.remove(before.name);
        this.o.note?.(`Replay kept: ${what}.`);
      })
      .catch(() => undefined);
  }

  /** Everything asked of the store for `game` so far is done (tests). */
  settled(game: TapedGame): Promise<unknown> {
    return this.held.get(game)?.busy ?? Promise.resolve();
  }
}
