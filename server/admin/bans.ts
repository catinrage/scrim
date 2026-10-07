/**
 * The addresses a server keeps out (`ban`, `unban`, `banlist`: server/admin/), for as long as it runs — kept in
 * memory, nowhere else (a ban by file is for later). The door asks before anything else is judged (src/server/door.ts
 * `banned`); the operator's token lets its client in whatever its address.
 */

/** A banned address: why, and the player it was banned with (when it was a player's). */
export interface Ban {
  readonly address: string;
  readonly reason: string;
  readonly name: string;
}

/** The most addresses kept: a list that grows without end is a list nobody reads. */
export const BANS_MOST = 1024;

export class Bans {
  private readonly list: Ban[] = [];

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
    this.list.push({ address, reason, name });
    return true;
  }

  /** Let `which` in again — an address, or `#n`: the n-th of `all` (from 1). The ban taken off, or null: none such. */
  remove(which: string): Ban | null {
    const n = /^#(\d+)$/.exec(which.trim());
    const at = n ? Number(n[1]) - 1 : this.list.findIndex((b) => b.address === which.trim());
    if (at < 0 || at >= this.list.length) return null;
    return this.list.splice(at, 1)[0] ?? null;
  }
}
