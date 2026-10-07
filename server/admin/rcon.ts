/**
 * `rcon` as a server takes it (docs/plan M9, track S): a line sent with a word, run as the server's operator when that
 * word is its admin token. A guess is cheap to send, so the guesses are counted: a few wrong ones a minute from one
 * address, and that address is refused for a while — whatever it sends then, the right word too. The word is compared
 * whole (src/server/door.ts `sameWord`: the time it takes says nothing of where it differs), and never written to the
 * log, nor said back.
 */
import { sameWord } from "../../src/server/door";

/** Wrong words an address may send in `RCON_WINDOW_MS` before it is refused for `RCON_LOCK_MS`. */
export const RCON_TRIES = 3;
export const RCON_WINDOW_MS = 60_000;
export const RCON_LOCK_MS = 5 * 60_000;
/** Addresses whose guesses are kept at most (the oldest forgotten first). */
const KEPT = 256;

/** What became of an rcon word: right; wrong (and how many more may be tried this minute); refused, the address locked; or no rcon at all — the server has no token. */
export type RconVerdict = { readonly ok: true } | { readonly ok: false; readonly why: "wrong"; readonly left: number } | { readonly ok: false; readonly why: "locked"; readonly seconds: number } | { readonly ok: false; readonly why: "off" };

export class RconGuard {
  /** By address: when its wrong words came (ms), and until when it is refused. */
  private readonly tried = new Map<string, { at: number[]; until: number }>();

  constructor(
    /** The host's clock, ms. */
    private readonly now: () => number,
  ) {}

  /** Judge `word` from `address` against `token` (the server's admin token; "": none). */
  judge(address: string, word: string, token: string): RconVerdict {
    if (token === "") return { ok: false, why: "off" };
    const now = this.now();
    const seen = this.tried.get(address) ?? { at: [], until: Number.NEGATIVE_INFINITY };
    if (now < seen.until) return { ok: false, why: "locked", seconds: Math.ceil((seen.until - now) / 1000) };
    if (sameWord(word, token)) return { ok: true };
    seen.at = seen.at.filter((t) => now - t < RCON_WINDOW_MS);
    seen.at.push(now);
    this.tried.delete(address);
    this.tried.set(address, seen);
    if (this.tried.size > KEPT) this.tried.delete(this.tried.keys().next().value!);
    if (seen.at.length >= RCON_TRIES) {
      seen.at = [];
      seen.until = now + RCON_LOCK_MS;
      return { ok: false, why: "locked", seconds: Math.ceil(RCON_LOCK_MS / 1000) };
    }
    return { ok: false, why: "wrong", left: RCON_TRIES - seen.at.length };
  }
}
