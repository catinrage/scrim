/**
 * The addresses a server keeps out (`ban`, `unban`, `banlist`: server/admin/). Optionally persisted to disk
 * (`bans.json`, via `server/bans-file.ts` passed through `BansOptions`) so bans survive server restarts.
 * The door asks before anything else is judged (src/server/door.ts `banned`); the operator's token lets its client in
 * whatever its address.
 */

/** A banned address: why, the player it was banned with (when it was a player's), and optional ISO timestamp. */
export interface Ban {
  readonly address: string;
  readonly reason: string;
  readonly name: string;
  readonly at?: string;
}

/** Optional persistence hooks for `Bans` (keeps this module pure and free of filesystem imports). */
export interface BansOptions {
  readonly initial?: readonly Ban[];
  readonly onChange?: (bans: readonly Ban[]) => void;
  readonly now?: () => string;
}

/** The most addresses kept: a list that grows without end is a list nobody reads. */
export const BANS_MOST = 1024;

const MAX_ADDR = 128;
const MAX_FIELD = 200;

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\r\n\0\t]+/g, " ").trim().slice(0, max);
}

/** Parse a persisted `bans.json` payload strictly, dropping malformed entries and capping at `BANS_MOST`. */
export function parseBansJson(raw: string): Ban[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("bans file must contain a JSON array");
  const seen = new Set<string>();
  const out: Ban[] = [];
  for (const item of parsed) {
    if (out.length >= BANS_MOST) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const address = cleanText(rec.address, MAX_ADDR);
    if (!address || address.includes(" ") || seen.has(address)) continue;
    seen.add(address);
    const reason = cleanText(rec.reason, MAX_FIELD);
    const name = cleanText(rec.name, MAX_FIELD);
    const at = cleanText(rec.at, 64);
    out.push(at ? { address, reason, name, at } : { address, reason, name });
  }
  return out;
}

/** Serialize `bans` to formatted JSON for `bans.json`. */
export function serializeBansJson(bans: readonly Ban[]): string {
  return `${JSON.stringify(bans, null, 2)}\n`;
}

export class Bans {
  private readonly list: Ban[] = [];
  private readonly onChange: ((bans: readonly Ban[]) => void) | undefined;
  private readonly now: (() => string) | undefined;

  constructor(opts: BansOptions = {}) {
    this.onChange = opts.onChange;
    this.now = opts.now;
    if (opts.initial) {
      for (const b of opts.initial) {
        if (this.list.length >= BANS_MOST) break;
        const addr = cleanText(b.address, MAX_ADDR);
        if (!addr || this.list.some((x) => x.address === addr)) continue;
        this.list.push({
          address: addr,
          reason: cleanText(b.reason, MAX_FIELD),
          name: cleanText(b.name, MAX_FIELD),
          ...(b.at ? { at: cleanText(b.at, 64) } : {}),
        });
      }
    }
  }

  /** Every ban, the oldest first. */
  get all(): readonly Ban[] {
    return this.list;
  }

  /** Is `address` banned? */
  has(address: string): boolean {
    return this.list.some((b) => b.address === address);
  }

  /** Ban `address` (again: its reason is the new one). False: the list is full. */
  add(address: string, reason = "", name = ""): boolean {
    const at = this.list.findIndex((b) => b.address === address);
    if (at >= 0) this.list.splice(at, 1);
    else if (this.list.length >= BANS_MOST) return false;
    const ts = this.now?.();
    this.list.push(ts ? { address, reason, name, at: ts } : { address, reason, name });
    this.onChange?.(this.list);
    return true;
  }

  /** Let `which` in again — an address, or `#n`: the n-th of `all` (from 1). The ban taken off, or null: none such. */
  remove(which: string): Ban | null {
    const n = /^#(\d+)$/.exec(which.trim());
    const at = n ? Number(n[1]) - 1 : this.list.findIndex((b) => b.address === which.trim());
    if (at < 0 || at >= this.list.length) return null;
    const removed = this.list.splice(at, 1)[0] ?? null;
    if (removed) this.onChange?.(this.list);
    return removed;
  }
}
