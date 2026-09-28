/**
 * window.__echo — the debug API the shot harness and the console drive.
 * `?manual` pages never start the real-time loop: time only moves through
 * debugStep(), so screenshots are deterministic. `?live` runs the loop.
 */
import { BUTTON, type Command } from "../sim/command";
import { DEBUG_EXT, type DebugHelpers } from "./debug-ext";
import type { CameraOverride } from "./camera";
import type { Game } from "./game";
import { TIME_PRESETS, type TimePreset } from "./sky";

export interface EchoDebug {
  readonly game: Game;
  /** Button bits for `hold` / `debugStep` commands, e.g. { buttons: __echo.BUTTON.Fire }. */
  readonly BUTTON: typeof BUTTON;
  /** Per-track helpers registered with registerDebug() (client/debug-ext.ts). */
  readonly ext: Readonly<Record<string, DebugHelpers>>;
  /** True once every shader is built. */
  readonly ready: boolean;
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
}

export function createDebugApi(game: Game): EchoDebug {
  return {
    game,
    BUTTON,
    ext: DEBUG_EXT,
    get ready() {
      return game.ready;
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
  };
}
