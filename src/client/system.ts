/**
 * Client systems: the plug-in point for every track that turns sim state and
 * events into pictures, sound and HUD (effects, audio, soldier rig, props,
 * lights, UI). A system subscribes to sim events in attach(), advances its
 * own state in update(), and contributes to the frame in draw(). Systems
 * never mutate the sim, and cannot: `ctx.sim` is a read-only view
 * (sim/view.ts), and what a system asks of the sim it asks by action
 * (`ctx.dispatch`, sim/actions.ts). Register a system with ONE line in
 * systems/index.ts.
 */
import type { InputSource } from "../core/input";
import type { Camera, Point } from "./camera";
import type { Interpolator } from "./interpolate";
import type { Particles } from "./particles";
import type { SandboxSettings } from "./settings";
import type { DrawLists } from "./frame-builder";
import type { VisibilityQuery } from "./visibility";
import type { WeatherState } from "./weather";
import type { SubViews } from "./sub-views";
import type { SimView } from "../sim/view";
import type { PingCommand } from "../sim/command";
import type { Dispatch } from "../sim/actions";

/** What the last frame cost and held (debug overlay, perf scenario). */
export interface FrameStats {
  /** Average real frame time over the last second (s). */
  frameTime: number;
  /** Adaptive resolution factor (0.5..1). */
  renderScale: number;
  /** Sim ticks run in the last frame. */
  ticks: number;
  /** What the last rendered frame drew. */
  lights: number;
  entities: number;
  particles: number;
}

export interface ClientContext {
  /**
   * The simulation, to read (sim/view.ts): its state, its queries, its events to subscribe to. Nothing changes it
   * through here — the type has no mutator and its state is read-only at every depth; `dispatch` is the way.
   */
  readonly sim: SimView;
  readonly camera: Camera;
  readonly settings: SandboxSettings;
  /** Additive particles (sparks, tracers, flashes). */
  readonly glow: Particles;
  /** Lit alpha particles (smoke, dust, blood mist, debris). */
  readonly lit: Particles;
  /** Soldier id of the local player (-1 = spectating). */
  readonly localId: number;
  /** Input devices (read actions such as "panel" or "scoreboard"; commands are built by the game). */
  readonly input: InputSource;
  /** True while the sim clock is stopped (pause menu). */
  readonly paused: boolean;
  /** Fog of war: hide enemies and their effects where `canSee` is false (M6). */
  readonly visibility: VisibilityQuery;
  /** Last frame's timings and counts. */
  readonly stats: Readonly<FrameStats>;
  /**
   * The weather (client/weather.ts, appended): the sky's mix easing toward
   * the panel's pick and what it left on the ground — the sim's own
   * (sim/environment.ts), presented — with the roofs' drain and the
   * lightning, which are the picture's. Systems read it.
   */
  readonly weather: WeatherState;
  /**
   * Views the frame renders besides the camera's (appended, the portal gun: client/sub-views.ts): portals' windows,
   * asked for in `update`; what culls to the camera's view keeps what stands in them too (`near`). Absent in tests'
   * bare contexts.
   */
  readonly subViews?: SubViews;
  /**
   * The player's own soldier (appended, the sandbox tools): the one it joined as, which "Back to <name>" returns to;
   * `localId` differs from it while the player controls another soldier (`takeControl`). Absent in tests' bare contexts.
   */
  readonly homeId?: number;
  /**
   * Sandbox (appended: F1 › Bots › Take control): play as soldier `id`, enemy or ally — the body left becomes its
   * team's bot (Sim.takeControl) and everything local follows the new one. False if it cannot be taken.
   */
  takeControl?(id: number): boolean;
  /**
   * Ping for the local player's side on the next tick (appended, team pings: `Command.ping`, client/systems/pings.ts);
   * dropped while a menu or panel has the controls. Absent in tests' bare contexts.
   */
  sendPing?(ping: PingCommand): void;
  /** The player's controls are live: no menu or panel holds them (appended, team pings). Absent: live. */
  readonly controlsLive?: boolean;
  /**
   * A match with no local player, shown behind the shell's menus (appended, the shell: GameOptions.backdrop): the HUD
   * is not built, and nothing is hidden by a fog of war. Absent: a match being played.
   */
  readonly backdrop?: boolean;
  /**
   * Ask the sim for something (the sim boundary: sim/actions.ts): the only way the client changes it — a rule, the
   * hour, the weather, an item given, a bot added or removed, a restart, a debug poke. Answers what the action did
   * when the sim is local and took it at once; `undefined` when that is not known yet (it waits for the next tick, or
   * for a server's word).
   */
  dispatch: Dispatch;
  /** Drawing-buffer aspect ratio (width / height). */
  aspect(): number;
  /** Stop / restart the sim clock (menus). Slow motion resumes from settings. */
  setPaused(paused: boolean): void;
  /** Stop turning input into commands (a panel has focus) without pausing. */
  setControlsEnabled(enabled: boolean): void;
  /** `settings` changed: what they ask of the match goes to the sim as actions; the loop and the camera follow them. */
  applySettings(): void;
  /**
   * Sandbox restart: the sim goes back to its first tick (it emits `reset`,
   * then a `spawn` per soldier), particles and interpolation are cleared and
   * the decal map is wiped. `localId` may change.
   */
  restart(): void;
}

export interface FrameInfo {
  /** Game seconds since the last frame (scaled by slow motion; 0 when paused). */
  dt: number;
  /** Real seconds since the last frame. */
  realDt: number;
  /** Interpolated sim time (seconds). */
  time: number;
  /** Blend between the previous and current tick. */
  alpha: number;
  /** Ticks the sim ran this frame. */
  ticks: number;
  interp: Interpolator;
  /** The local player's aim point (world) this frame: at chest height, or on the floor with a grenade in hand (client/aim.ts). */
  aim: Point;
}

export interface ClientSystem {
  readonly name: string;
  /** Once, when the game starts or the map loads: subscribe to sim events here. */
  attach?(ctx: ClientContext): void;
  /** Every rendered frame, after the sim ticks. */
  update?(ctx: ClientContext, frame: FrameInfo): void;
  /** Every rendered frame: add entities, lights, shocks, decals; raise post layers. */
  draw?(ctx: ClientContext, frame: FrameInfo, out: DrawLists): void;
  /** Unsubscribe and free resources. */
  dispose?(): void;
}

export type SystemFactory = () => ClientSystem;
