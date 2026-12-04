/**
 * Guesses at a server's secret words, counted by address (docs/plan M9, track S): the admin token — sent with an rcon
 * line, or in a hello to come in as the operator — and the server's password. A guess is cheap to send, so a few
 * wrong ones a minute from one address and that address is refused for a while: whatever it sends then, the right
 * word too (so a locked address learns nothing). Every word is compared whole over a fixed length
 * (src/server/door.ts `sameWord`: the time it takes says nothing of where it differs), and never written to the log,
 * nor said back.
 */
import { sameWord } from "../../src/server/door";
import { plainAddress } from "../forwarded";

/** Wrong words an address may send in `RCON_WINDOW_MS` before it is refused for `RCON_LOCK_MS`. */
export const RCON_TRIES = 3;
export const RCON_WINDOW_MS = 60_000;
export const RCON_LOCK_MS = 5 * 60_000;
/** Addresses whose guesses are kept at most (expired entries are pruned first; active/locked entries are never evicted). */
export const RCON_KEPT = 1024;

/** What became of an rcon word: right; wrong (and how many more may be tried this minute); refused, the address locked; or no rcon at all — the server has no token. */
export type RconVerdict = { readonly ok: true } | { readonly ok: false; readonly why: "wrong"; readonly left: number } | { readonly ok: false; readonly why: "locked"; readonly seconds: number } | { readonly ok: false; readonly why: "off" };

export class RconGuard {
  /** By normalized address: when its wrong words came (ms), and until when it is refused. */
  private readonly tried = new Map<string, { at: number[]; until: number }>();

  constructor(
    /** The host's clock, ms. */
    private readonly now: () => number,
    private readonly kept = RCON_KEPT,
  ) {}

  /** Remove entries whose lockout and attempt window have both expired. */
  private prune(now: number): void {
    for (const [key, entry] of this.tried) {
      if (now < entry.until) continue;
      if (entry.at.length === 0 || now - entry.at[entry.at.length - 1]! >= RCON_WINDOW_MS) {
        this.tried.delete(key);
      }
    }
  }

  /** Earliest timestamp (ms) when at least one active entry expires. */
  private soonestExpiry(now: number): number {
    let soonest = Number.POSITIVE_INFINITY;
    for (const entry of this.tried.values()) {
      const exp = now < entry.until ? entry.until : entry.at.length > 0 ? entry.at[entry.at.length - 1]! + RCON_WINDOW_MS : now;
      if (exp < soonest) soonest = exp;
    }
    return soonest;
  }

  /** Seconds `address` is still refused for (0: it is not). Fails closed for unseen addresses when the table is full of active entries. */
  locked(address: string): number {
    const key = plainAddress(address);
    const now = this.now();
    const own = this.tried.get(key);
    if (own !== undefined) {
      return now < own.until ? Math.ceil((own.until - now) / 1000) : 0;
    }
    if (this.tried.size >= this.kept) {
      this.prune(now);
      if (this.tried.size >= this.kept) {
        return Math.max(1, Math.ceil((this.soonestExpiry(now) - now) / 1000));
      }
    }
    return 0;
  }

  /** One more wrong word from `address`: how many more it may send this minute (0: it is refused from now, for RCON_LOCK_MS). */
  wrong(address: string): number {
    const key = plainAddress(address);
    const now = this.now();
    let seen = this.tried.get(key);
    if (seen === undefined) {
      if (this.tried.size >= this.kept) {
        this.prune(now);
        if (this.tried.size >= this.kept) return 0;
      }
      seen = { at: [], until: Number.NEGATIVE_INFINITY };
    }
    seen.at = seen.at.filter((t) => now - t < RCON_WINDOW_MS);
    seen.at.push(now);
    this.tried.delete(key);
    this.tried.set(key, seen);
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
