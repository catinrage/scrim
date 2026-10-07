/**
 * A match that is watched, not played (docs/plan D23): a replay today, a live
 * match seen as a spectator later — the same controls for both. What a
 * viewer decides is here, and nothing of it is the match's:
 *
 * - **whom the camera follows**: a soldier of the match — the game's
 *   `localId` is then that soldier's, so the HUD, the radar, the audio's ear
 *   and the camera's lean are its own, and its aim is the aim it had, never
 *   the viewer's pointer — or nobody: a **free camera** the viewer moves
 *   (the move keys, the left stick) and zooms (the wheel);
 * - **whose eyes the fog is**: the followed soldier's, or none — the whole
 *   match seen at once (a free camera has no eyes);
 * - **the pace**: held or running, and how fast (¼, ½, 1, 2, 4, 8), where the
 *   pace is the viewer's to set; a live match keeps its server's;
 * - **where the head is**, where what is watched has a timeline to put it on
 *   (`seek`: a replay's; a live match has none, and no length yet).
 *
 * `SpectatePort` is all a bar needs of it (ui/spectate): it holds nothing
 * that assumes a tape. `Spectating` is the game's own, over the driver that
 * plays what is watched (client/driver.ts: `playback`, `seek`).
 */
import type { InputSource } from "../core/input";
import { rosterOf } from "../sim/interest/roster";
import type { RosterRow } from "../sim/state";
import { TICK_RATE } from "../sim/types";
import type { SimView } from "../sim/view";
import type { Camera, Point } from "./camera";
import type { SimDriver } from "./driver";
import type { Pose } from "./interpolate";

/** Something that happened in what is watched, for its timeline (a tape's marks: src/replay/tape.ts `TapeMark`). */
export interface SpectateMark {
  readonly step: number;
  /** "kill", "end", "start", or a mode's own word. */
  readonly kind: string;
  /** Whom it names (soldier ids, a side; -1: nobody). */
  readonly a: number;
  readonly b: number;
}

/** The paces a viewer may ask for, slowest first. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8] as const;

/** Nobody is followed: the camera is the viewer's own. */
export const FREE_CAMERA = -1;

/** What a bar reads of a match that is watched, and asks of it (see the header). */
export interface SpectatePort {
  /** The step shown, and how many there are (null: a live match — it has no end yet). */
  readonly at: number;
  readonly length: number | null;
  /** Steps a second (a timeline's clock). */
  readonly rate: number;
  /** Held by the viewer. */
  readonly held: boolean;
  readonly speed: number;
  /** The paces the viewer may ask for ([]: the pace is not the viewer's to set). */
  readonly speeds: readonly number[];
  /** The step the head is on its way to (null: it is where it shows). */
  readonly seeking: number | null;
  /** What happened when (none for a match with no timeline). */
  readonly marks: readonly SpectateMark[];
  /** The soldier followed (`FREE_CAMERA`: nobody), and whether the fog is its eyes'. */
  readonly follow: number;
  readonly eyes: boolean;
  /** Everyone in the match now, in roster order: whom the viewer may follow. */
  players(): readonly RosterRow[];
  hold(on: boolean): void;
  setSpeed(speed: number): void;
  /** Put the head at `step`; absent: what is watched has no timeline to put it on. */
  seek?(step: number): void;
  /** Follow soldier `id` (`FREE_CAMERA`: nobody — the camera stays where it is, the viewer's from then on). */
  watch(id: number): void;
  setEyes(on: boolean): void;
  /** What is watched did not play as it was recorded from this step on (-1: it did; a live match never says otherwise). */
  readonly differsAt: number;
}

/** The game, as far as watching it reaches. */
export interface SpectatedGame {
  readonly sim: SimView;
  readonly driver: Pick<SimDriver, "playback" | "seek">;
  readonly camera: Camera;
  localId: number;
  /** Everything local starts afresh (a jump: the interpolation, the particles, the decals), and the camera is on whoever is followed. */
  afresh(fade: boolean): void;
  /** The pace changed: the driver is told (the game's own word on its clock). */
  applySettings(): void;
}

/** How fast a free camera moves across the ground (view heights a second), and how the wheel zooms it. */
const FREE_SPEED = 0.9;
const ZOOM_STEP = 1.12;
const ZOOM = { least: 8, most: 44 } as const;

export class Spectating implements SpectatePort {
  readonly rate = TICK_RATE;
  readonly speeds: readonly number[] = SPEEDS;
  held = false;
  speed = 1;
  eyes = true;
  /** The free camera's spot (where it was left: a soldier let go of is where it starts). */
  private readonly spot: Point = { x: 0, y: 0 };
  /** The aim of whoever is followed, as the picture has it (reused). */
  private readonly aimed: Point = { x: 0, y: 0 };
  /** A jump has landed since the last frame (the match said `reset`): what is local starts afresh. */
  private landed = false;
  /** The viewer's own zoom over the settings' view (1: none). */
  private zoom = 1;

  /** `cut`: everything local settles on the soldier followed now — the camera cuts to it (the game's own part: client/local-player.ts). */
  constructor(
    private readonly game: SpectatedGame,
    readonly marks: readonly SpectateMark[],
    private readonly cut: () => void,
  ) {
    // (The match's own listener: it goes with the match.)
    game.sim.events.on("reset", () => void (this.landed = true));
    this.spot.x = game.camera.x;
    this.spot.y = game.camera.y;
  }

  get at(): number {
    return this.game.driver.playback?.()?.step ?? this.game.sim.state.tick;
  }

  get length(): number | null {
    return this.game.driver.playback?.()?.steps ?? null;
  }

  get seeking(): number | null {
    return this.game.driver.playback?.()?.seeking ?? null;
  }

  get differsAt(): number {
    return this.game.driver.playback?.()?.differsAt ?? -1;
  }

  get follow(): number {
    return this.game.localId;
  }

  /** The soldier whose eyes the fog is this frame (-1: nobody's — everything is seen). */
  get eyesOf(): number {
    return this.eyes ? this.game.localId : -1;
  }

  players(): readonly RosterRow[] {
    return rosterOf(this.game.sim.state);
  }

  /** The pace the match is to run at now: none while the viewer holds it, or a menu does (`paused`). */
  pace(paused: boolean): number {
    return paused || this.held ? 0 : this.speed;
  }

  hold(on: boolean): void {
    if (this.held === on) return;
    this.held = on;
    this.game.applySettings();
  }

  setSpeed(speed: number): void {
    const to = this.speeds.includes(speed) ? speed : 1;
    if (to === this.speed) return;
    this.speed = to;
    this.game.applySettings();
  }

  seek(step: number): void {
    const length = this.length;
    if (length === null || !Number.isFinite(step)) return;
    this.game.driver.seek?.(Math.max(0, Math.min(length, Math.round(step))));
  }

  watch(id: number): void {
    const game = this.game;
    if (id === game.localId) return;
    if (id < 0 || !game.sim.soldier(id)) {
      // Let go: the camera stays where it is, and is the viewer's from here.
      this.spot.x = game.camera.x;
      this.spot.y = game.camera.y;
      game.localId = FREE_CAMERA;
      return;
    }
    game.localId = id;
    this.cut();
  }

  setEyes(on: boolean): void {
    this.eyes = on;
  }

  /**
   * Once a frame, before the camera moves: the wheel zooms the view (`base`: the settings' own view height, which the
   * zoom is over), a free camera goes where the viewer's move keys (or stick) push it, held to the map; a followed
   * soldier that is no longer in the match (it left) is let go of. `live`: no menu holds the viewer's devices.
   */
  frame(input: Pick<InputSource, "moveVector" | "pressed">, realSeconds: number, live: boolean, base = this.game.camera.baseViewHeight): void {
    const { game } = this;
    const camera = game.camera;
    if (game.localId >= 0 && !game.sim.soldier(game.localId)) this.watch(FREE_CAMERA);
    if (live && base > 0) {
      // (Held between a close look and the whole of a small map, whatever the settings' own view is.)
      const least = Math.min(1, ZOOM.least / base);
      const most = Math.max(1, ZOOM.most / base);
      if (input.pressed("prev")) this.zoom = Math.max(least, this.zoom / ZOOM_STEP);
      if (input.pressed("next")) this.zoom = Math.min(most, this.zoom * ZOOM_STEP);
    }
    if (game.localId >= 0) {
      camera.follow = null;
      return;
    }
    if (live) {
      const move = input.moveVector();
      const reach = camera.viewHeight * FREE_SPEED * realSeconds;
      const data = game.sim.map.data;
      this.spot.x = Math.max(0, Math.min(data.w, this.spot.x + move.x * reach));
      this.spot.y = Math.max(0, Math.min(data.h, this.spot.y + move.y * reach));
    }
    camera.follow = this.spot;
  }

  /** The view's height the viewer's zoom asks for, over the settings' own `base`. */
  viewHeight(base: number): number {
    return base * this.zoom;
  }

  /**
   * Where whoever is followed aims, as the picture has it — its own aim, never the viewer's pointer: along its aim
   * from where it is drawn (`pose`), as far as its aim point was. A free camera aims at its own spot (it leans nowhere).
   */
  aim(pose: Pose): Point {
    const s = this.game.localId >= 0 ? this.game.sim.soldier(this.game.localId) : undefined;
    if (!s) {
      this.aimed.x = this.spot.x;
      this.aimed.y = this.spot.y;
      return this.aimed;
    }
    this.aimed.x = pose.x + Math.cos(pose.angle) * s.aimDist;
    this.aimed.y = pose.y + Math.sin(pose.angle) * s.aimDist;
    return this.aimed;
  }

  /** Once a frame, after the match has taken its ticks: a jump that landed starts everything local afresh. */
  settle(): void {
    if (!this.landed) return;
    this.landed = false;
    this.game.afresh(false);
  }
}
