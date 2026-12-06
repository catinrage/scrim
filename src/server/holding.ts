/**
 * Seats that outlive a link (docs/plan M8.8; CS the yardstick: a player whose connection drops keeps its place a while):
 * a client whose link drops is not gone at once. Its seat is held for a time the server says, and a client that comes
 * back with the word its hello gave it takes the seat again — the same soldier, its money and its kit, its side
 * (server/match-server.ts `resume`). This is the word and the bounds; the body's fate meanwhile is its mode's
 * (sim/presence.ts), and who keeps the seat is server/people.ts.
 *
 * - **The word** (`wordOf`): 192 bits of the host's dice, in hex — one a seat, for as long as the seat is (a hello that
 *   is lost on the way back does not cost the seat its word: the client comes again with the one it has). It is kept
 *   here and nowhere else — not on the seat, which a host's log may print — and nothing here writes it anywhere.
 * - **Whose it is** (`claim`): compared whole with every word there is (server/door.ts `sameWord`), so the time it
 *   takes says nothing of how near a guess came. A word names one seat: nobody chooses whose seat it takes, and whoever
 *   comes with it is that seat's client (its link before it, if still open, is closed).
 * - **How many are held** (`room`): no more than `most` at once, and no more than `perAddress` from one address — so
 *   that nobody keeps a server's places by connecting and dropping. One that would be over leaves at once, as before
 *   there were held seats. A held seat keeps its place among the server's clients.
 * - **How long** (`seconds`, read as it stands: the server's `sv.reconnect_time`): counted on the host's real time
 *   (`MatchServer.advance`), whatever the match does — paused, frozen, slow — so that no seat is held without end.
 *
 * Not held at all: a client that said goodbye (it left by its menu), one the server closed for cause (a code of this
 * game's own: net/ws-link.ts `dropped`), one that still waits at the ready step (its player is not in the match), and —
 * where the host says so (`operators` false: a game hosted from the app goes with its host) — the match's operator.
 */
import { sameWord } from "./door";
import { DEFAULT_SEAT_HOLD_S, generateReconnectToken, RECONNECT_TOKEN_LENGTH } from "./seat-hold";
import type { Seat } from "./seat";

/** How a server holds seats. */
export interface HoldOptions {
  /** How long a seat is held for a client whose link dropped (s); read whenever it is asked (0 or less: none is; absent: `mp.seat_hold_s` / 90s). */
  readonly seconds?: number;
  /** The most seats held at once (default: as many as there are). */
  readonly most?: number;
  /** The most seats held for clients of one address (default `PER_ADDRESS`); an address nobody named counts for itself alone. */
  readonly perAddress?: number;
  /** The match's operator's seat is held too (default false: a game hosted from the app goes with its host). */
  readonly operators?: boolean;
  /**
   * The dice its words are drawn with: numbers nobody outside can foresee, 0 .. 2³² − 1 (default: the server's own,
   * `ServerOptions.random`). Its own where the match's must stay a test's (a host that hands the match no dice keeps
   * its spread unkeyed: sim/random.ts `spreadJitter`).
   */
  readonly dice?: () => number;
}

/** A seat is held this long unless the server says otherwise (s): CS2's own window for a dropped player. */
export const HOLD_S = 120;
/** The most seats held for one address unless the server says otherwise. */
export const PER_ADDRESS = 2;
/** A word's length (hex digits). */
export const TOKEN_LENGTH = RECONNECT_TOKEN_LENGTH;

export class Holding {
  /** Each seat's word, by the server's number for its client. */
  private readonly words = new Map<number, string>();

  constructor(
    private readonly o: HoldOptions,
    /** The host's dice: a number nobody outside can foresee, 0 .. 2³² − 1. */
    private readonly random: () => number,
    /** Fallback hold seconds from match rules (`mp.seat_hold_s`) when `o.seconds` is omitted. */
    private readonly fallbackSeconds: () => number = () => DEFAULT_SEAT_HOLD_S,
  ) {}

  /** How long a seat is held now (s). */
  get seconds(): number {
    const s = this.o.seconds ?? this.fallbackSeconds();
    return Number.isFinite(s) ? Math.max(0, s) : 0;
  }

  /** Does `seat` get a word to come back with (see the header: not an operator's, where the host says so)? */
  gives(seat: Pick<Seat, "operator">): boolean {
    return !seat.operator || this.o.operators === true;
  }

  /** Client `id`'s word: the one it has, or — the first time it is asked for — a new one. */
  wordOf(id: number): string {
    const had = this.words.get(id);
    if (had !== undefined) return had;
    const word = generateReconnectToken(this.random);
    this.words.set(id, word);
    return word;
  }

  /** The client whose word this is (-1: nobody's — or no word at all). Every word is compared, whole. */
  claim(word: unknown): number {
    // (A word of another length is nobody's: how long a word is, is no secret.)
    const said = typeof word === "string" && word.length === TOKEN_LENGTH ? word : "";
    let found = -1;
    for (const [id, own] of this.words) if (sameWord(said, own) && said !== "") found = id;
    return found;
  }

  /** Client `id` has no word any more (it left; its seat's time ran out). */
  drop(id: number): void {
    this.words.delete(id);
  }

  /** May `seat` be held now, with `seats` as they stand (see the header)? */
  room(seats: Iterable<Seat>, seat: Seat): boolean {
    if (this.seconds <= 0 || seat.waiting || seat.away || !this.gives(seat) || !this.words.has(seat.id)) return false;
    let held = 0;
    let near = 0;
    for (const other of seats) {
      if (!other.away) continue;
      held++;
      if (seat.from !== "" && other.from === seat.from) near++;
    }
    return held < (this.o.most ?? Number.POSITIVE_INFINITY) && near < (this.o.perAddress ?? PER_ADDRESS);
  }
}
