/**
 * Real-time bridge between Scrim Hammer (`EditorState` + `EditorCamera`) and
 * Scrim's live WebGL2 `Session` / `Game` renderer:
 * - Tile strokes sync directly via `game.liveEditTiles()` (60+ FPS, zero reload)
 * - Lamp/prop drag & rotation sync directly via `game.liveMoveProp()` (60+ FPS shadow sweep)
 * - Structural edits (add/delete lamps/props/doors/racks, resize/load map) reload
 *   the lightweight editor backdrop seamlessly (adopting LevelTextures, keeping
 *   exact camera position, zoom, time of day, and weather)
 * - Time of Day slider & Weather selector update `game.settings` live.
 */
import type { Game, GameOptions } from "../client/game";
import type { Session } from "../client/session/session";
import { PRESET_WIND, type GroundState, type WeatherKind } from "../client/weather";
import type { EditorCamera } from "./camera-controller";
import { livePropIndex, type SelectionRef } from "./selection";
import type { EditorState, EditorTileUpdate } from "./state";

export interface EditorEnvironment {
  timeOfDay: number;
  weather: WeatherKind;
  weatherIntensity: number;
}

/** Realistic immediate ground state when previewing a weather preset in the editor. */
export function editorGroundFor(weather: WeatherKind): Partial<GroundState> {
  if (weather === "rain") return { wet: 0.72, puddles: 0.55, snowCover: 0 };
  if (weather === "storm") return { wet: 0.95, puddles: 0.88, snowCover: 0 };
  if (weather === "snow") return { wet: 0, puddles: 0, snowCover: 0.65 };
  if (weather === "blizzard") return { wet: 0, puddles: 0, snowCover: 0.95 };
  if (weather === "mist") return { wet: 0.25, puddles: 0.08, snowCover: 0 };
  return { wet: 0, puddles: 0, snowCover: 0 };
}

/** Format an hour (0..24) as crisp 24h clock text (`18:00`, `06:30`, `00:15`). */
export function formatClockHour(hours: number): string {
  const wrapped = ((hours % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.round((wrapped - h) * 60) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export class EditorLiveBridge {
  readonly env: EditorEnvironment = {
    timeOfDay: 18,
    weather: "clear",
    weatherIntensity: 0.85,
  };

  private session: Session | null = null;
  private game: Game | null = null;
  /** Snapshot signature of non-tile scene elements so undo/redo knows whether a fast tile-only sync suffices. */
  private sceneSig = "";

  attach(session: Session): void {
    this.session = session;
    if (session.started && session.game.backdrop) {
      this.game = session.game;
    }
  }

  get liveGame(): Game | null {
    if (this.game && !this.game.disposed) return this.game;
    if (this.session?.started && this.session.game.backdrop && !this.session.game.disposed) {
      this.game = this.session.game;
      return this.game;
    }
    return null;
  }

  /** Build `GameOptions` for launching or reloading the live editor backdrop world. */
  buildOptions(state: EditorState): GameOptions {
    return {
      backdrop: true,
      map: state.toPreviewMapDef(),
      mode: "sandbox",
      bots: [],
      spawnProtection: 0,
      record: false,
      deferLevel: false,
      settings: {
        timeOfDay: this.env.timeOfDay,
        weather: this.env.weather,
        weatherIntensity: this.env.weatherIntensity,
        windStrength: PRESET_WIND[this.env.weather],
        fogOfWar: false,
        botsAi: false,
      },
    };
  }

  /** Apply saved camera + settled weather to a newly built editor backdrop `Game`. */
  prepareGame(game: Game, state: EditorState, camera: EditorCamera): void {
    this.game = game;
    this.sceneSig = this.signatureOf(state);
    camera.applyTo(game.camera);
    game.weather.settle(game.settings, editorGroundFor(this.env.weather));
  }

  /** Load or reload the edited map into the live WebGL2 viewport, preserving camera when requested. */
  reloadWorld(state: EditorState, camera: EditorCamera, keepCamera = true): boolean {
    if (!this.session) return false;
    const saved = keepCamera ? camera.snapshot() : null;
    const opts = this.buildOptions(state);
    const game = this.session.enterEditor(opts, (g) => {
      if (saved) camera.restore(saved);
      else camera.fitMap(state.w, state.h);
      this.prepareGame(g, state, camera);
    });
    return game !== null;
  }

  /** Fast live sync for brush / rect / fill / erase tile edits (no match rebuild). */
  syncTiles(state: EditorState, camera: EditorCamera, updates: readonly EditorTileUpdate[]): void {
    if (updates.length === 0) return;
    const g = this.liveGame;
    if (!g || g.sim.map.w !== state.w || g.sim.map.h !== state.h) {
      this.reloadWorld(state, camera, true);
      return;
    }
    g.liveEditTiles(updates);
  }

  /**
   * Smart sync after Undo / Redo: if map size and world placements (lamps,
   * props, doors, dummies) are unchanged, sync tiles in place at 60 FPS;
   * otherwise reload the lightweight backdrop keeping exact camera.
   */
  syncAfterHistory(state: EditorState, camera: EditorCamera): void {
    const g = this.liveGame;
    const nextSig = this.signatureOf(state);
    if (g && g.sim.map.w === state.w && g.sim.map.h === state.h && nextSig === this.sceneSig) {
      g.liveSyncAllTiles(state);
      return;
    }
    this.reloadWorld(state, camera, true);
  }

  /** Move or rotate an existing lamp/prop in place at 60+ FPS so real WebGL2 shadows sweep live. */
  moveSelectedLive(state: EditorState, ref: SelectionRef | null): boolean {
    const g = this.liveGame;
    if (!g || !ref) return false;
    const idx = livePropIndex(state, ref);
    if (idx === null) return false;
    if (ref.kind === "lamp") {
      const l = state.lamps[ref.index];
      if (!l) return false;
      return g.liveMoveProp(idx, l.x, l.y, l.rot ?? 0);
    }
    const p = state.props[ref.index];
    if (!p) return false;
    return g.liveMoveProp(idx, p.x, p.y, p.rot ?? 0);
  }

  /** Move or rotate all selected lamps/props in place at 60+ FPS so real WebGL2 shadows sweep live. */
  moveSelectionLive(state: EditorState, refs: readonly SelectionRef[]): boolean {
    let any = false;
    for (const ref of refs) {
      if (this.moveSelectedLive(state, ref)) any = true;
    }
    return any;
  }

  /** Update live Time of Day (`0..24`) directly on the running WebGL2 world. */
  setTimeOfDay(hours: number): void {
    const h = Math.max(0, Math.min(24, hours));
    this.env.timeOfDay = h;
    const g = this.liveGame;
    if (!g) return;
    g.settings.timeOfDay = h;
    g.dispatch({ type: "setTimeOfDay", hour: h });
    g.applySettings();
  }

  /** Update live Weather preset directly on the running WebGL2 world with immediate ground response. */
  setWeather(kind: WeatherKind): void {
    this.env.weather = kind;
    const g = this.liveGame;
    if (!g) return;
    g.settings.weather = kind;
    g.settings.weatherIntensity = this.env.weatherIntensity;
    g.settings.windStrength = PRESET_WIND[kind];
    g.applySettings();
    g.weather.settle(g.settings, editorGroundFor(kind));
  }

  /** Push the editor camera into the live WebGL2 game every frame. */
  syncCamera(camera: EditorCamera): void {
    const g = this.liveGame;
    if (!g) return;
    camera.applyTo(g.camera);
  }

  private signatureOf(state: EditorState): string {
    // Elements drawn by the 3D world (lamps, props, doors, vehicles, dummies) require a backdrop reload.
    const worldEnts = state.entities.filter((e) => e.kind === "door" || e.kind === "pickup" || e.kind === "humvee" || e.kind === "quad");
    return JSON.stringify([state.w, state.h, state.lamps, state.props, worldEnts, state.dummies]);
  }
}
