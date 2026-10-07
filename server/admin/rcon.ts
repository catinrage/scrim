/**
 * Guesses at a server's secret words, counted by address (docs/plan M9, track S): the admin token — sent with an rcon
 * line, or in a hello to come in as the operator — and the server's password. A guess is cheap to send, so a few
 * wrong ones a minute from one address and that address is refused for a while: whatever it sends then, the right
 * word too (so a locked address learns nothing). Every word is compared whole over a fixed length
 * (src/server/door.ts `sameWord`: the time it takes says nothing of where it differs), and never written to the log,
 * nor said back.
 */
import { sameWord } from "../../src/server/door";

/** Wrong words an address may send in `RCON_WINDOW_MS` before it is refused for `RCON_LOCK_MS`. */
export const RCON_TRIES = 3;
export const RCON_WINDOW_MS = 60_000;
export const RCON_LOCK_MS = 5 * 60_000;
/** Addresses whose guesses are kept at most (the oldest forgotten first). */
const KEPT = 1024;

/** What became of an rcon word: right; wrong (and how many more may be tried this minute); refused, the address locked; or no rcon at all — the server has no token. */
export type RconVerdict = { readonly ok: true } | { readonly ok: false; readonly why: "wrong"; readonly left: number } | { readonly ok: false; readonly why: "locked"; readonly seconds: number } | { readonly ok: false; readonly why: "off" };

export class RconGuard {
  /** By address: when its wrong words came (ms), and until when it is refused. */
  private readonly tried = new Map<string, { at: number[]; until: number }>();

  constructor(
    /** The host's clock, ms. */
    private readonly now: () => number,
  ) {}

  /** Seconds `address` is still refused for (0: it is not). */
  locked(address: string): number {
    const until = this.tried.get(address)?.until ?? Number.NEGATIVE_INFINITY;
    const now = this.now();
    return now < until ? Math.ceil((until - now) / 1000) : 0;
  }

  /** One more wrong word from `address`: how many more it may send this minute (0: it is refused from now, for RCON_LOCK_MS). */
  wrong(address: string): number {
    const now = this.now();
    const seen = this.tried.get(address) ?? { at: [], until: Number.NEGATIVE_INFINITY };
    seen.at = seen.at.filter((t) => now - t < RCON_WINDOW_MS);
    seen.at.push(now);
    this.tried.delete(address);
    this.tried.set(address, seen);
    if (this.tried.size > KEPT) this.tried.delete(this.tried.keys().next().value!);
    if (seen.at.length < RCON_TRIES) return RCON_TRIES - seen.at.length;
    seen.at = [];
    seen.until = now + RCON_LOCK_MS;
    return 0;
  }

  /** Judge rcon word `word` from `address` against `token` (the server's admin token; "": none). */
  judge(address: string, word: string, token: string): RconVerdict {
    if (token === "") return { ok: false, why: "off" };
    const locked = this.locked(address);
    if (locked > 0) return { ok: false, why: "locked", seconds: locked };
    if (sameWord(word, token)) return { ok: true };
    const left = this.wrong(address);
    return left > 0 ? { ok: false, why: "wrong", left } : { ok: false, why: "locked", seconds: Math.ceil(RCON_LOCK_MS / 1000) };
  }
}
