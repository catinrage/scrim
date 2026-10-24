/**
 * Which games' briefs the player has been shown (client/looks/mode-briefs.ts): a game's brief comes up by itself
 * only the first time it is played (ui/mode-brief.ts), so the page remembers, by brief id, which it has shown — in its
 * storage, so it outlives the page, under a key of its own (it is no setting: nothing on the settings page sets it).
 *
 * Storage can be missing or throw (private windows, blocked site data): every access is wrapped, and a failure means
 * only that it is remembered for this page's life. What it holds is never trusted: anything but a list of strings is
 * read as nothing shown.
 */
import type { SettingStorage } from "./config/store";

/** Where the briefs shown are kept: a JSON list of brief ids. */
export const BRIEFS_KEY = "scrim:briefs-seen:v1";

export class BriefMemory {
  private readonly seen: Set<string>;

  /** `storage`: the page's (client/config/store.ts `browserStorage`); null: remembered for this page's life only. */
  constructor(private readonly storage: SettingStorage | null) {
    this.seen = new Set(read(storage));
  }

  /** Has the brief `id` been shown? */
  has(id: string): boolean {
    return this.seen.has(id);
  }

  /** The brief `id` was shown: kept. */
  add(id: string): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    try {
      this.storage?.setItem(BRIEFS_KEY, JSON.stringify([...this.seen]));
    } catch {
      // (Not kept: it is remembered for this page's life.)
    }
  }
}

/** The ids kept in `storage`: none where there is nothing, or nothing readable. */
function read(storage: SettingStorage | null): string[] {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(BRIEFS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}
