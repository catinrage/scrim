/**
 * What the page remembers of joining servers (the main menu's "Join a
 * server": ui/shell): the last few addresses a player connected to, newest
 * first, and the name it plays under. In the page's storage, beside the
 * settings (client/config/store.ts) and as wary as they are: storage may be
 * missing or throw, and what it holds is never trusted.
 */
import { ADDRESS_MAX, serverUrl } from "../../net/address";
import { PLAYER_NAME_MAX } from "../../net/protocol";
import type { SettingStorage } from "../config/store";

/** Where the addresses are kept (a JSON list), and the name. */
export const RECENT_KEY = "scrim:servers:recent";
export const NAME_KEY = "scrim:player:name";
/** How many addresses are remembered. */
export const RECENT_MAX = 5;
/** The name a player has until it gives one. */
export const DEFAULT_NAME = "Player";

/** A name as a server takes it: one space between words, none at its ends, no longer than a name may be; the usual one when nothing is left. */
export function cleanName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, PLAYER_NAME_MAX) : "";
  return name === "" ? DEFAULT_NAME : name;
}

/** The setting that holds the player's name (client/config/defs-page.ts: the settings' Game tab). */
export const NAME_SETTING = "game.name";

export class RecentServers {
  constructor(private readonly storage: SettingStorage | null) {}

  /** The addresses remembered (socket URLs: net/address.ts), newest first. */
  list(): string[] {
    try {
      const raw: unknown = JSON.parse(this.storage?.getItem(RECENT_KEY) ?? "[]");
      if (!Array.isArray(raw)) return [];
      const out: string[] = [];
      for (const item of raw) {
        const url = typeof item === "string" && item.length <= ADDRESS_MAX ? serverUrl(item) : null;
        if (url && !out.includes(url)) out.push(url);
      }
      return out.slice(0, RECENT_MAX);
    } catch {
      return [];
    }
  }

  /** `url` was connected to: it is the newest, and the oldest past RECENT_MAX goes. */
  add(url: string): void {
    const clean = serverUrl(url);
    if (!clean) return;
    const list = [clean, ...this.list().filter((u) => u !== clean)].slice(0, RECENT_MAX);
    try {
      this.storage?.setItem(RECENT_KEY, JSON.stringify(list));
    } catch {
      // (Not remembered: nothing else depends on it.)
    }
  }

  /** The name the player joins under. */
  get name(): string {
    try {
      const raw = this.storage?.getItem(NAME_KEY);
      const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, PLAYER_NAME_MAX) : "";
      return name === "" ? DEFAULT_NAME : name;
    } catch {
      return DEFAULT_NAME;
    }
  }

  set name(name: string) {
    try {
      this.storage?.setItem(NAME_KEY, name.replace(/\s+/g, " ").trim().slice(0, PLAYER_NAME_MAX));
    } catch {
      // (Not remembered.)
    }
  }
}
