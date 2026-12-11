/**
 * The addresses a server keeps out (`ban`, `unban`, `banlist`: server/admin/). Optionally persisted to disk
 * (`bans.json`, via `server/bans-file.ts` passed through `BansOptions`) so bans survive server restarts.
 * The door asks before anything else is judged (src/server/door.ts `banned`); the operator's token lets its client in
 * whatever its address.
 */

import { plainAddress } from "../forwarded";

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
/** Maximum byte length accepted when loading a `bans.json` file from disk (1 MB). */
export const BANS_FILE_BYTES_MOST = 1024 * 1024;

const MAX_ADDR = 128;
const MAX_FIELD = 200;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028-\u202e]+/g;

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(CONTROL_RE, " ").trim().slice(0, max).trim();
}

/** Canonical form of a banned address: trimmed, IPv4-mapped IPv6 unwrapped, lowercased; "" if invalid. */
export function cleanBanAddress(raw: unknown): string {
  const cleaned = cleanText(raw, MAX_ADDR);
  if (!cleaned || /\s/.test(cleaned)) return "";
  return plainAddress(cleaned);
}

/** Parse a persisted `bans.json` payload strictly, dropping malformed entries and capping at `BANS_MOST`. */
export function parseBansJson(raw: string): Ban[] {
  if (typeof raw !== "string" || raw.length > BANS_FILE_BYTES_MOST) {
    throw new Error(`bans file exceeds size limit (${BANS_FILE_BYTES_MOST} bytes)`);
  }
  const parsed: unknown = JSON.parse(raw, (key, value) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw new Error(`reserved key "${key}"`);
    }
    return value;
  });
  if (!Array.isArray(parsed)) throw new Error("bans file must contain a JSON array");
  const seen = new Set<string>();
  const out: Ban[] = [];
  for (const item of parsed) {
    if (out.length >= BANS_MOST) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const address = cleanBanAddress(rec.address);
    if (!address || seen.has(address)) continue;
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
        const addr = cleanBanAddress(b.address);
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
    const addr = cleanBanAddress(address);
    if (!addr) return false;
    return this.list.some((b) => b.address === addr);
  }

  /** Ban `address` (again: its reason is the new one). False: invalid address or list is full. */
  add(address: string, reason = "", name = ""): boolean {
    const addr = cleanBanAddress(address);
    if (!addr) return false;
    const at = this.list.findIndex((b) => b.address === addr);
    if (at >= 0) this.list.splice(at, 1);
    else if (this.list.length >= BANS_MOST) return false;
    const cleanReason = cleanText(reason, MAX_FIELD);
    const cleanName = cleanText(name, MAX_FIELD);
    const ts = this.now?.();
    this.list.push(ts ? { address: addr, reason: cleanReason, name: cleanName, at: ts } : { address: addr, reason: cleanReason, name: cleanName });
    this.onChange?.(this.list);
    return true;
  }

  /** Let `which` in again — an address, or `#n`: the n-th of `all` (from 1). The ban taken off, or null: none such. */
  remove(which: string): Ban | null {
    const trimmed = which.trim();
    const n = /^#(\d+)$/.exec(trimmed);
    const addr = n ? "" : cleanBanAddress(trimmed);
    const at = n ? Number(n[1]) - 1 : addr ? this.list.findIndex((b) => b.address === addr) : -1;
    if (at < 0 || at >= this.list.length) return null;
    const removed = this.list.splice(at, 1)[0] ?? null;
    if (removed) this.onChange?.(this.list);
    return removed;
  }
}
