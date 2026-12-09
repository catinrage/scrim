// Scrim Surface — Sandboxed Custom UI Client SDK type definitions (never shipped to clients).
// Place this file beside your package's ui/ folder for full TypeScript autocomplete.

declare module "scrim/ui" {
  export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
  export type Unsubscribe = () => void;

  export interface HitRegion {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }

  export interface SelfSnapshot {
    readonly id: number;
    readonly name: string;
    readonly team: number;
    readonly alive: boolean;
    readonly hp: number;
    readonly hpMax: number;
    readonly armour: number;
    readonly x: number;
    readonly y: number;
    readonly angle: number;
    readonly held: string | null;
    readonly ammo: number;
    readonly reserve: number;
    readonly money: number;
    readonly kills: number;
    readonly deaths: number;
  }

  export interface MatchSnapshot {
    readonly mode: string;
    readonly map: string;
    readonly phase: string;
    readonly round: number;
    readonly time: number;
    readonly scores: readonly number[];
  }

  export interface RosterEntry {
    readonly id: number;
    readonly name: string;
    readonly team: number;
    readonly alive: boolean;
    readonly kills: number;
    readonly deaths: number;
    readonly assists: number;
    readonly ping?: number;
    /** World X coordinate — ONLY present for players visible to the local client (zero fog-of-war leak). */
    readonly x?: number;
    /** World Y coordinate — ONLY present for players visible to the local client (zero fog-of-war leak). */
    readonly y?: number;
  }

  export interface ScreenPoint {
    readonly x: number;
    readonly y: number;
    readonly visible: boolean;
  }

  export interface SyncTablesClient {
    /** Read a single key from a replicated SyncTable (owner > team > public). */
    get<T extends Json = Json>(table: string, key: string): T | undefined;
    /** Read a shallow copy of all visible keys in a replicated SyncTable. */
    all(table: string): Readonly<Record<string, Json>>;
    /** Subscribe to updates on a SyncTable; invoked immediately if data exists and on every change. */
    subscribe(table: string, fn: (table: string, data: Readonly<Record<string, Json>>) => void): Unsubscribe;
  }

  export interface ScrimUIApi {
    readonly tables: SyncTablesClient;
    /** Send a typed event to the authoritative server script (payload <= 4 KB JSON, rate-limited). */
    send(event: string, payload?: Json): void;
    /** Listen for typed server -> client events sent via `ui.send`, `ui.sendTeam`, or `ui.broadcast`. */
    on<T extends Json = Json>(event: string, fn: (payload: T) => void): Unsubscribe;
    /** Current replica-safe snapshot of the local player (null when spectating). */
    self(): SelfSnapshot | null;
    /** Current replica-safe snapshot of match mode, phase, round, clock, and scores. */
    match(): MatchSnapshot;
    /** Current replica-safe roster (fog-of-war safe: hidden enemies omit x/y). */
    roster(): readonly RosterEntry[];
    /** Current replica-safe tactical HUD snapshot (vitals, arms, objectives, radar, feed, banners). */
    hud(): Record<string, unknown> | null;
    /** Compact static wall grid sent once on init for custom canvas radar rendering. */
    radarMap(): { readonly w: number; readonly h: number; readonly cols: number; readonly rows: number; readonly tiles: string } | null;
    /** Current player keybind label map honoring custom rebinds. */
    keys(): Record<string, string>;
    /** Subscribe to per-frame HUD, self, match, and roster snapshots. */
    onFrame(fn: (hud: Record<string, unknown> | null, self: SelfSnapshot | null, match: MatchSnapshot, roster: readonly RosterEntry[]) => void): Unsubscribe;
    /** Project a world coordinate (meters) into viewport CSS pixels using the current camera. */
    worldToScreen(x: number, y: number, z?: number): ScreenPoint;
    /** Resolve a local `ui/` package asset path (e.g. `"icons/gold.svg"`) to its sandboxed URL. */
    assetUrl(relPath: string): string | null;
    /** Capture full pointer & keyboard focus for modals/menus (Escape always releases to the pause menu). */
    setInteractive(on: boolean): void;
    /** Register manual screen-space hit rectangles that capture pointer clicks while empty space passes through. */
    setHitRegions(rects: readonly HitRegion[]): void;
  }
}

interface Window {
  readonly ScrimUI: import("scrim/ui").ScrimUIApi;
}
declare const ScrimUI: import("scrim/ui").ScrimUIApi;
