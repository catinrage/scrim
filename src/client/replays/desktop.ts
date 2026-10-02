/**
 * The desktop app keeps a player's replays as files in its profile folder
 * (`replays/`: desktop/replays.ts), and the page reaches them through the
 * app's bridge (client/desktop-api.ts `ReplayBridge`) — this is that back of
 * the store (client/replays/store.ts). The page names no path: a file is
 * known by the name the app gave it, and what crosses is plain values and
 * bytes.
 *
 * What comes back over the bridge is held to its shape here all the same: a
 * list that is none is no list, a name that is none is no file.
 */
import { isTapeName, TAPE_FILE_MOST, TAPE_HEAD_MOST } from "../../replay/header";
import type { ReplayBridge } from "../desktop-api";
import type { Picked, TapeFile, TapeFiles } from "./store";

/** Files a listing takes at most. */
const LISTED_MOST = 1000;

export class BridgeTapes implements TapeFiles {
  constructor(private readonly bridge: ReplayBridge) {}

  async list(): Promise<TapeFile[]> {
    const raw: unknown = await this.bridge.list();
    if (!Array.isArray(raw)) return [];
    const out: TapeFile[] = [];
    for (const item of raw.slice(0, LISTED_MOST) as unknown[]) {
      if (item === null || typeof item !== "object") continue;
      const { name, size, head } = item as Record<string, unknown>;
      if (!isTapeName(name) || typeof head !== "string" || head.length > TAPE_HEAD_MOST + 1) continue;
      out.push({ name, size: typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : 0, head });
    }
    return out;
  }

  async read(name: string): Promise<Uint8Array | null> {
    if (!isTapeName(name)) return null;
    const raw: unknown = await this.bridge.read(name);
    return raw instanceof Uint8Array && raw.length <= TAPE_FILE_MOST ? raw : null;
  }

  async save(bytes: Uint8Array): Promise<string | null> {
    if (bytes.length > TAPE_FILE_MOST) return null;
    const name: unknown = await this.bridge.save(bytes);
    return isTapeName(name) ? name : null;
  }

  async remove(name: string): Promise<boolean> {
    return isTapeName(name) && (await this.bridge.remove(name)) === true;
  }

  async reveal(name: string): Promise<boolean> {
    return isTapeName(name) && (await this.bridge.reveal(name)) === true;
  }

  async pick(): Promise<Picked> {
    const raw: unknown = await this.bridge.pick();
    if (raw === null || typeof raw !== "object") return null;
    const { name, refused } = raw as Record<string, unknown>;
    if (typeof refused === "string") return { refused: refused.slice(0, 300) };
    return isTapeName(name) ? { name } : null;
  }
}

/** The bridge's replays, when what the app exposes of them has the shape this reads; else null (an app that keeps none, a browser). */
export function replayBridge(bridge: { readonly replays?: unknown } | null): ReplayBridge | null {
  const r = bridge?.replays as Partial<Record<keyof ReplayBridge, unknown>> | undefined;
  if (!r || typeof r !== "object") return null;
  for (const key of ["list", "read", "save", "remove", "reveal", "pick"] as const) if (typeof r[key] !== "function") return null;
  return r as unknown as ReplayBridge;
}
