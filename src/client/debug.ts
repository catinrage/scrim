/**
 * window.__scrim — the debug API the shot harness and the console drive.
 * `?manual` pages never start the real-time loop: time only moves through
 * debugStep(), so screenshots are deterministic. `?live` runs the loop.
 */
import { BUTTON, type Command } from "../sim/command";
import { categoryIndex, held, pickOf, type ItemInstance } from "../sim/items/inventory";
import { holdNow, putIn } from "../sim/loadout";
import { DEBUG_EXT, type DebugHelpers } from "./debug-ext";
import type { CameraOverride } from "./camera";
import type { Game } from "./game";
import { TIME_PRESETS, type TimePreset } from "./sky";
import type { BootReport } from "./boot/timeline";

export interface ScrimDebug {
  readonly game: Game;
  /** Button bits for `hold` / `debugStep` commands, e.g. { buttons: __scrim.BUTTON.Fire }. */
  readonly BUTTON: typeof BUTTON;
  /** Per-track helpers registered with registerDebug() (client/debug-ext.ts). */
  readonly ext: Readonly<Record<string, DebugHelpers>>;
  /** True once every shader is built. */
  readonly ready: boolean;
  /** The boot report (client/boot/timeline.ts): steps, program builds, long tasks, memory; null without one. */
  readonly boot: BootReport | null;
  /** Advance `seconds` of real time at `fps` frames per second, forcing command fields, then render. */
  debugStep(seconds: number, fps?: number, command?: Partial<Command>): void;
  /** Hold command fields for every following tick (live mode), or clear with null. */
  hold(command: Partial<Command> | null): void;
  teleport(x: number, y: number, id?: number): void;
  /** Aim the local player at a world point (null: back to the cursor). */
  setAim(x: number | null, y?: number): void;
  /** Pin camera fields (x, y, viewHeight, height), or null to follow again. */
  camera(overrides: CameraOverride | null): void;
  /** Sandbox restart (ClientContext.restart). */
  restart(): void;
  /** Hours (0..24) or a preset name. */
  timeOfDay(t: number | TimePreset): void;
  /** 1, 0.5 or 0.25. */
  slowMotion(scale: number): void;
  /** JSON dump of the sim state (and the camera). */
  dump(): string;
  /** Short summary of a soldier (default: the local player). */
  soldier(id?: number): { id: number; x: number; y: number; vx: number; vy: number; aim: number; alive: boolean } | null;
  // Items (foundation P3b: the inventory, sim/items/inventory.ts) — the scenario kits' shortcuts, never play: no
  // event, nothing drops. `id` defaults to the local player; `fields` sets the instance's magazine, reserve or count.
  /** Put `item` in hand at once, drawn and ready (a fresh one in its category; a belt's kind carried is raised as it is). */
  arm(item: string, fields?: ItemFields, id?: number): ItemInstance | null;
  /** Put a fresh `item` in its category, the hands left alone (unless it took the place of what was in them). */
  stow(item: string, fields?: ItemFields, id?: number): ItemInstance | null;
  /** Hold the carried `item` at once, the timers untouched (a belt's other kind: what setting `grenadeKind` did). */
  pick(item: string, id?: number): ItemInstance | null;
  /** What a soldier holds: the item, its category (`Command.slot`) and its instance (null: nothing). */
  held(id?: number): { item: string; category: number; instance: ItemInstance } | null;
  /** The item a soldier's category holds (its pick: what its key raises; the instance itself), or null. */
  carried(category: number, id?: number): ItemInstance | null;
}

/** An item instance's fields a kit may set. */
export type ItemFields = Partial<Pick<ItemInstance, "mag" | "reserve" | "count">>;

export function createDebugApi(game: Game, boot?: () => BootReport): ScrimDebug {
  return {
    game,
    BUTTON,
    ext: DEBUG_EXT,
    get ready() {
      return game.ready;
    },
    get boot() {
      return boot ? boot() : null;
    },
    debugStep(seconds, fps = 60, command) {
      const frames = Math.max(1, Math.round(seconds * fps));
      const before = game.forced;
      if (command) game.forced = { ...before, ...command };
      try {
        for (let i = 0; i < frames; i++) game.advance(1 / fps, false);
      } finally {
        game.forced = before;
      }
      game.render();
    },
    hold(command) {
      game.forced = command;
    },
    teleport(x, y, id) {
      game.teleport(x, y, id);
    },
    setAim(x, y) {
      game.aimOverride = x === null ? null : { x, y: y ?? 0 };
    },
    camera(overrides) {
      game.cameraOverride = overrides;
    },
    restart() {
      // No fade to black: scenario stills right after a restart stay deterministic.
      game.restart(false);
    },
    timeOfDay(t) {
      game.settings.timeOfDay = typeof t === "number" ? t : TIME_PRESETS[t];
    },
    slowMotion(scale) {
      game.settings.slowMotion = scale === 0.5 || scale === 0.25 ? scale : 1;
      game.applySettings();
    },
    dump() {
      const c = game.camera.view();
      return JSON.stringify({ state: game.sim.state, camera: c, aim: game.aim });
    },
    soldier(id = game.localId) {
      const s = game.sim.soldier(id);
      if (!s) return null;
      return { id: s.id, x: s.x, y: s.y, vx: s.vx, vy: s.vy, aim: s.aim, alive: s.alive };
    },
    arm(item, fields, id = game.localId) {
      const s = game.sim.soldier(id);
      if (!s) return null;
      const it = Object.assign(putIn(game.sim.state, s, item), fields);
      holdNow(s, it);
      // Drawn and at rest: no draw, reload, cycle, swing or pin under way.
      Object.assign(s, { drawTimer: 0, reloadStage: "idle", reloadTimer: 0, fireCooldown: 0, actionTimer: 0, grenadeHold: 0 });
      return it;
    },
    stow(item, fields, id = game.localId) {
      const s = game.sim.soldier(id);
      return s ? Object.assign(putIn(game.sim.state, s, item), fields) : null;
    },
    pick(item, id = game.localId) {
      const it = game.sim.soldier(id)?.items.find((x) => x.def === item);
      if (!it) return null;
      holdNow(game.sim.soldier(id)!, it);
      return it;
    },
    held(id = game.localId) {
      const s = game.sim.soldier(id);
      const it = s ? held(s) : null;
      return it ? { item: it.def, category: categoryIndex(it.def), instance: it } : null;
    },
    carried(category, id = game.localId) {
      const s = game.sim.soldier(id);
      return s ? pickOf(s, category, { infiniteAmmo: true }) : null;
    },
  };
}
