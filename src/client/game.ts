/**
 * The client game: input → commands, the camera, the client systems and the
 * renderer, over the sim its driver advances (client/driver.ts: today the
 * sim is local and stepped in the page). One rendered frame:
 *
 *   input → latch presses → the settings' requests → N fixed ticks (capture
 *   for interpolation, command, step) → systems update → particles → camera →
 *   FrameBuilder → render
 *
 * The game changes the sim by action only (`dispatch`), and its systems read
 * it through a read-only view (client/system.ts).
 */
import type { InputSource } from "../core/input";
import { DEFAULT_MAP_ID, mapById } from "../maps";
import { ContextLostError } from "../render/gl-errors";
import { LevelTextures } from "../render/level-textures";
import { ProgramFailedError } from "../render/program-builds";
import type { Renderer } from "../render/renderer";
import type { ActionResult, SimAction } from "../sim/actions";
import { idleCommand, type Command, type PingCommand } from "../sim/command";
import { heldDef } from "../sim/items/inventory";
import { parseMap } from "../sim/map-parser";
import type { MapDef } from "../sim/map-types";
import { addBots, createMatch, MAX_BOTS_PER_TEAM, type BotRoster } from "../sim/recipe";
import type { CommandSet, Sim } from "../sim/sim";
import { DEFAULT_MODE, modeById, type ModeOptions } from "../sim/teams/modes";
import { FLASHLIGHT_DARKNESS, flashlightsAt } from "../sim/daylight";
import { teamStates } from "../sim/teams/teams";
import { TICK_DT } from "../sim/types";
import { cursorAimHeight } from "./aim";
import { aimedItem } from "./mounts";
import { airAimOf, clearAirAim, pickAirTarget } from "./air-aim";
import { Camera, type CameraOverride, type Point } from "./camera";
import { CommandSampler, pinOut } from "./controls";
import { FADE, ScreenFade } from "./fade";
import { SubViews } from "./sub-views";
import { PortalSteer } from "./portal-steer";
import { FrameBuilder } from "./frame-builder";
import { Interpolator, type Pose } from "./interpolate";
import { LocalDriver, type SimDriver } from "./driver";
import { Particles } from "./particles";
import { AdaptiveResolution } from "./perf";
import { applyQuality } from "./quality";
import { createPost } from "./post";
import { modeHudOf } from "./looks/mode-huds";
import { pickedSkin, teamLook } from "./looks/team-looks";
import { ScopeAim } from "./scope-aim";
import { aimAtMine } from "./aim-deployed";
import { matchOptions, MatchRequests, rulesFrom, startingSettings } from "./match-settings";
import type { SandboxSettings } from "./settings";
import { savedPrefs } from "../ui/prefs";
import type { ClientContext, ClientSystem, FrameInfo, FrameStats } from "./system";
import { SYSTEM_FACTORIES } from "./systems";
import { Visibility } from "./visibility";
import { boundEye } from "./systems/seats";
import { WeatherState } from "./weather";

/** What the game needs from the input devices. */
export interface GameInput extends InputSource {
  pollGamepad(): void;
  endFrame(): void;
}

// The roster's shape and its limits are the match recipe's (sim/recipe.ts), passed on under their names here.
export { addBots, MAX_BOTS_PER_TEAM, rulesFrom, type BotRoster };

export interface GameOptions {
  map?: MapDef;
  seed?: number;
  settings?: Partial<SandboxSettings>;
  /** Default: one enemy, "Viper" (?bots=FvE in the page URL; ?bots=AvBvC with three teams). */
  bots?: BotRoster;
  /** The teams in play, by index (TEAMS ids; ?teams=a,b,c): default the sandbox's raiders and task force. The player is on team 0. */
  teams?: readonly string[];
  /** Everyone hostile, each team to itself too (?ffa): a free-for-all (sim/teams/teams.ts). */
  freeForAll?: boolean;
  // appended (foundation P6b: game modes)
  /** The game mode (?mode=: "sandbox" by default, "tdm", "dm"; sim/teams/modes.ts): its teams, rules and HUD. */
  mode?: string;
  /** Its knobs over its defaults (?limit= the score to win, ?minutes= the time limit). */
  modeOptions?: ModeOptions;
  // appended (load performance: the boot timeline, client/boot/timeline.ts)
  /** Times the construction's steps (the map, the sim, the level textures, the systems) for the boot report. */
  timeline?: StepTimer;
  /** Build the level's distance field while loading, a few ms a frame (loadFrame), not at once (the page's loading). */
  deferLevel?: boolean;
  // appended (the playtest round: spawn protection, sim/spawn-guard.ts)
  /** Seconds each spawn is protected (0: none); absent, its mode's, else SPAWN_PROTECTION (`gameSpawnProtection`). */
  spawnProtection?: number;
  // appended (the shell: the main menu's live backdrop, ui/shell/backdrop.ts)
  /** A match to look at, not to play: nobody joins as the player (`localId` −1: no fog of war, no HUD), only the roster's bots. */
  backdrop?: boolean;
  // appended (the sim boundary, M3.12: rules apart from preferences)
  /**
   * What the page remembers of the player's settings (ui/prefs.ts), under `settings`: the match is created with them.
   * Absent: read from the page's storage (none for a backdrop, the shot harness or a test).
   */
  prefs?: Partial<SandboxSettings>;
  // appended (the sim boundary: the driver seam, client/driver.ts)
  /** What advances the game's sim; default: a LocalDriver (the sim stepped in the page). Where a loopback or a remote driver plugs in. */
  driver?: (sim: Sim) => SimDriver;
}

/** Times a synchronous step (client/boot/timeline.ts BootTimeline.run). */
export interface StepTimer {
  run<T>(name: string, fn: () => T): T;
}

const UNTIMED: StepTimer = { run: (_name, fn) => fn() };

/** The sandbox roster without a panel (PLAN §4): one bot to fight (the sandbox mode HUD's: client/looks/mode-huds.ts). */
export const DEFAULT_BOTS: BotRoster = modeHudOf(DEFAULT_MODE).bots;

/** Longest real frame the game catches up on (a longer hitch is dropped). */
const MAX_FRAME = 0.25;
/** CPU time a loading frame spends building the level (ms): the loading screen keeps its frame rate. */
const LOAD_SLICE_MS = 10;
/** Stick aim reaches this far from the soldier (m). */
const STICK_AIM_RANGE = 6;

// When bots carry their flashlights on (dusk to dawn) is the sim's rule (sim/daylight.ts).
export { FLASHLIGHT_DARKNESS, flashlightsAt };

export class Game implements ClientContext {
  readonly sim: Sim;
  readonly camera = new Camera();
  /** What advances the sim, takes its actions and shows it (client/driver.ts): local today. */
  readonly driver: SimDriver;
  readonly interp = new Interpolator();
  readonly controls = new CommandSampler();
  readonly glow = new Particles();
  readonly lit = new Particles(3000);
  readonly post = createPost();
  readonly settings: SandboxSettings;
  readonly visibility = new Visibility();
  /** The post chain's fade to black: restarts and the local player's respawns cut through it. */
  readonly fade = new ScreenFade();
  readonly stats: FrameStats = { frameTime: 0, renderScale: 1, ticks: 0, lights: 0, entities: 0, particles: 0 };
  /** The weather as it is shown: the sim's own (its environment: sim/environment.ts), with the picture's drain and lightning. */
  readonly weather = new WeatherState();
  /** Views rendered besides the camera's this frame: portals' windows (the portal gun, client/sub-views.ts). */
  readonly subViews = new SubViews();
  localId = -1;
  /** The player's own soldier: the one it joined as ("Back to <name>"); its kit is the player's pick. */
  homeId = -1;
  /** A match with no local player, behind the shell's menus (GameOptions.backdrop). */
  readonly backdrop: boolean;
  /** Debug: fields forced into the local player's command every tick. */
  forced: Partial<Command> | null = null;
  /** Debug: aim at this world point instead of the cursor. */
  aimOverride: Point | null = null;
  /**
   * Debug: called before each tick with the tick it is about to make (scripted sessions: what a script sets or
   * dispatches here lands on that tick whatever the frame rate — tests/boundary-frame-rate.test.ts).
   */
  onTick: ((tick: number) => void) | null = null;
  /**
   * Debug: commands for other soldiers by id (shot scenarios, the console). A
   * bot with one is a puppet (the sim's rule: a given command drives it); its
   * missing fields idle, aiming where it aims now.
   */
  readonly puppets = new Map<number, Partial<Command>>();
  /** Called once, as the game stops for good (`halt`): the message, and the error it stopped on when there is one (the error screen reads both). */
  onFatal: (message: string, cause?: unknown) => void = () => {};
  /** Called once, when every shader is built and the first frame is drawn (right after it). */
  onReady: () => void = () => {};

  private readonly systems: ClientSystem[];
  private readonly builder: FrameBuilder;
  private readonly textures: LevelTextures;
  private readonly perf: AdaptiveResolution;
  private readonly commands = new Map<number, Command>();
  private readonly aimPoint: Point = { x: 0, y: 0 };
  private readonly aimOffset: Point = { x: 4, y: 0 };
  /** Scoped: the camera's push axis, and the aim kept away from the player (client/scope-aim.ts). */
  private readonly scopeAim = new ScopeAim();
  private readonly pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  /** The move keys through a portal (the portal gun), and the last command's move before them. */
  private readonly steer = new PortalSteer();
  private readonly rawMove = { x: 0, y: 0 };
  private running = false;
  /** Stopped for good (a fatal error, the GPU context lost): see halt(). */
  private haltedFlag = false;
  private pausedFlag = false;
  /** What the settings ask of the match, as actions (client/match-settings.ts). */
  private readonly requests: MatchRequests;
  private readyFired = false;
  /** Programs built when the last loading frame was drawn (loadFrame draws again only once another is built). */
  private loadBuilt = -1;
  private last = 0;

  constructor(
    private readonly renderer: Renderer,
    readonly input: GameInput,
    opts: GameOptions = {},
  ) {
    // The game mode (sim/teams/modes.ts): its teams unless the page names others, its rules, knobs, HUD and map.
    const mode = opts.mode ?? DEFAULT_MODE;
    const timed = opts.timeline ?? UNTIMED;
    const def = timed.run("map", () => opts.map ?? mapById(modeHudOf(mode).map ?? DEFAULT_MAP_ID));
    // A backdrop has no player: the camera is the shell's (ui/shell/backdrop.ts), and it starts where the map's middle is.
    this.backdrop = opts.backdrop === true;
    // The player's settings before the match is made: what the page remembers (not for a backdrop), the mode's own hour
    // and weather, the page's own. The rules among them are what the match is created with (M3.12).
    this.settings = startingSettings(mode, opts.prefs ?? (this.backdrop ? {} : savedPrefs()), opts.settings);
    const data = timed.run("map-parse", () => parseMap(def));
    // The match (sim/recipe.ts): the mode's teams unless the page names others, the settings' rules, hour and weather,
    // the player in its picked kit, then the mode's own roster unless the page asks for one (the sandbox's: Viper).
    const teams = opts.teams ?? modeById(mode).teams;
    const skin = pickedSkin(this.settings, teamLook({ teams: teamStates(teams), relations: [] }, 0));
    const match = timed.run("sim", () =>
      createMatch({
        mode,
        map: data,
        bots: opts.bots ?? modeHudOf(mode).bots,
        seed: opts.seed,
        options: {
          ...matchOptions(this.settings),
          ...(opts.teams ? { teams: opts.teams } : {}),
          ...(opts.freeForAll ? { freeForAll: true } : {}),
          ...(opts.modeOptions ? { modeOptions: opts.modeOptions } : {}),
          ...(opts.spawnProtection !== undefined ? { spawnProtection: opts.spawnProtection } : {}),
          players: this.backdrop ? [] : [{ name: "Player", team: 0, skin }],
        },
      }),
    );
    this.sim = match.sim;
    this.driver = opts.driver ? opts.driver(match.sim) : new LocalDriver(match.sim);
    const me = this.sim.soldier(match.players[0] ?? -1) ?? null;
    const start = me ?? { x: data.w / 2, y: data.h / 2, aim: 0 };
    this.localId = me?.id ?? -1;
    this.homeId = this.localId;
    // The settings ask the match for what they hold from now on, as actions; the weather shown is the sim's.
    this.requests = new MatchRequests(this.settings, { rules: () => this.sim.rules, env: () => this.sim.state.env, dispatch: (a) => this.dispatch(a) });
    this.weather.bind({ env: () => this.sim.state.env, dispatch: (a) => this.dispatch(a) }, this.settings);
    // A respawn is a jump: no interpolation glide from the corpse, and the local camera cuts through a dip to black.
    this.interp.follow(this.sim.events);
    this.sim.events.on("spawn", (e) => {
      if (e.soldierId !== this.localId) return;
      this.camera.snap(e.x, e.y);
      this.fade.cut(FADE.respawn);
      this.steer.clear();
    });
    // Taking control of another soldier (the sandbox's: Sim.takeControl, whoever asked): everything local follows it.
    this.sim.events.on("control", (e) => {
      if (e.fromId === this.localId) this.follow(e.soldierId);
    });
    // Through a portal (the portal gun): the camera and the aim point jump with the local soldier, keeping the framing;
    // the move keys held carry on the way they did (client/portal-steer.ts).
    this.sim.events.on("transit", (e) => {
      if (e.what !== "soldier" || e.id !== this.localId) return;
      const dx = e.x2 - e.x;
      const dy = e.y2 - e.y;
      this.camera.x += dx;
      this.camera.y += dy;
      this.aimPoint.x += dx;
      this.aimPoint.y += dy;
      this.steer.through(e.turn, this.rawMove.x, this.rawMove.y);
    });
    // A jump of the local soldier's (a teleport, a swap, a rewind: sim/warp.ts): the camera and the aim point go with
    // it at once, keeping the framing — a cut, never a pan across the map.
    this.sim.events.on("warp", (e) => {
      if (e.soldierId !== this.localId) return;
      const dx = e.x2 - e.x;
      const dy = e.y2 - e.y;
      this.camera.x += dx;
      this.camera.y += dy;
      this.aimPoint.x += dx;
      this.aimPoint.y += dy;
    });
    // The sim's own tiles (a broken wall is this sim's): rebuilt round a changed tile, and whole after a restart put them back.
    this.textures = timed.run("level-textures", () => new LevelTextures(renderer.gl, this.sim.map.tiles, { deferDistances: opts.deferLevel }));
    renderer.setLevel(this.textures);
    let tiles = this.sim.map.version;
    this.sim.events.on("tile", (e) => {
      this.textures.markTile(e.tx, e.ty);
      tiles = this.sim.map.version;
    });
    this.sim.events.on("reset", () => {
      if (this.sim.map.version !== tiles) this.textures.markDirty();
      tiles = this.sim.map.version;
    });
    this.builder = new FrameBuilder(this.post);
    this.perf = new AdaptiveResolution(renderer);
    this.camera.snap(start.x, start.y);
    this.aimOffset.x = Math.cos(start.aim) * 4;
    this.aimOffset.y = Math.sin(start.aim) * 4;
    this.aimPoint.x = start.x + this.aimOffset.x;
    this.aimPoint.y = start.y + this.aimOffset.y;
    this.systems = timed.run("systems", () => SYSTEM_FACTORIES.map((f) => f()));
    timed.run("systems-attach", () => {
      for (const s of this.systems) s.attach?.(this);
    });
    this.applySettings();
  }

  get ready(): boolean {
    return this.renderer.ready;
  }

  /** The driver's clock under its old name (`game.loop.timeScale`, `.alpha`: the scenarios and the console read it). */
  get loop(): Pick<SimDriver, "timeScale" | "alpha"> {
    return this.driver;
  }

  aspect(): number {
    return this.renderer.width / Math.max(1, this.renderer.height);
  }

  /** The settings changed: what they ask of the match goes to the sim as actions; the loop, the camera and the quality follow them. */
  applySettings(): void {
    const s = this.settings;
    this.requests.apply();
    this.weather.request(s);
    this.driver.timeScale = this.pausedFlag ? 0 : s.slowMotion;
    this.camera.shakeScale = s.screenShake ? 1 : 0;
    this.camera.baseViewHeight = s.viewHeight;
    this.camera.height = s.cameraHeight;
    this.camera.baseHeight = s.cameraHeight;
    // Crouch: C held, or toggled (Settings › Controls); a change of mode stands the player up.
    const toggle = s.crouch === "toggle";
    if (this.controls.crouchToggle !== toggle) this.controls.standUp();
    this.controls.crouchToggle = toggle;
    applyQuality(s.graphicsQuality, { resolution: this.perf, frame: this.builder, glow: this.glow, lit: this.lit, renderer: this.renderer });
    // The player wears the kit picked for its team (client/looks/team-looks.ts; the sim's sandbox action) — on its own
    // soldier, not on one it took control of.
    const me = this.sim.soldier(this.homeId);
    const kit = me ? pickedSkin(s, teamLook(this.sim.state, me.team)) : 0;
    if (me && me.skin !== kit) this.dispatch({ type: "setSkin", id: me.id, skin: kit });
  }

  /** An action for the sim (ClientContext.dispatch; sim/actions.ts): everything the game, its systems and the UI change in it. */
  dispatch<A extends SimAction>(action: A): ActionResult<A> | undefined {
    return this.driver.dispatch(action);
  }

  /** Debug: pin camera fields, or null to see the following camera again. */
  set cameraOverride(o: CameraOverride | null) {
    this.camera.override = o;
  }

  get cameraOverride(): CameraOverride | null {
    return this.camera.override;
  }

  /** Sandbox restart (see ClientContext.restart): the local player keeps its place in the roster; fades in from black unless `fade` is false (debug stills). */
  restart(fade = true): void {
    const index = this.sim.state.soldiers.findIndex((s) => s.id === this.localId);
    const home = this.sim.state.soldiers.findIndex((s) => s.id === this.homeId);
    this.dispatch({ type: "reset" });
    this.puppets.clear();
    this.localId = this.sim.state.soldiers[index]?.id ?? -1;
    this.homeId = this.sim.state.soldiers[home]?.id ?? this.localId;
    this.interp.reset();
    this.driver.resync();
    this.glow.clear();
    this.lit.clear();
    this.builder.clearDecals();
    const me = this.sim.soldier(this.localId);
    if (me) this.camera.snap(me.x, me.y);
    if (fade) this.fade.cut(FADE.restart);
    else this.fade.clear(this.post);
  }

  /**
   * Sandbox (F1 › Bots › Take control): play as soldier `id`, enemy or ally. The sim moves the bot brain (the body left
   * is its team's bot: Sim.takeControl) and its `control` event moves everything local here (`follow`). True when the
   * player is soldier `id` now.
   */
  takeControl(id: number): boolean {
    if (id === this.localId) return true;
    return this.dispatch({ type: "takeControl", from: this.localId, to: id }) === true;
  }

  /**
   * The player is soldier `id` now: the camera cuts to it through a short dip, the aim starts along its own, the toggled
   * crouch and the portal steering start afresh, and a debug puppet command on it lets go. The HUD, the radar and the
   * team's sight, the fog of war, the name tags, the kill feed's "You", the audio listener, the channel dial, the mode
   * HUD and the scope read `localId` each frame and follow.
   */
  private follow(id: number): void {
    this.localId = id;
    this.puppets.delete(id);
    this.controls.standUp();
    this.steer.clear();
    const s = this.sim.soldier(id);
    if (!s) return;
    this.camera.snap(s.x, s.y);
    this.fade.cut(FADE.control);
    this.aimOffset.x = Math.cos(s.aim) * 4;
    this.aimOffset.y = Math.sin(s.aim) * 4;
    this.aimPoint.x = s.x + this.aimOffset.x;
    this.aimPoint.y = s.y + this.aimOffset.y;
  }

  get paused(): boolean {
    return this.pausedFlag;
  }

  setPaused(paused: boolean): void {
    this.pausedFlag = paused;
    this.controls.enabled = !paused;
    this.applySettings();
  }

  setControlsEnabled(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  /** The player's controls are live (no menu or panel holds them): ClientContext.controlsLive. */
  get controlsLive(): boolean {
    return this.controls.enabled;
  }

  /** Ping on the next tick (ClientContext.sendPing: the ping wheel, client/systems/pings.ts). */
  sendPing(ping: PingCommand): void {
    this.controls.ping(ping);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  /**
   * Stop for good after a fatal error or a lost GPU context: no more frames or
   * ticks (the sim and the bots stop), the controls go, and every system is
   * disposed (the audio closes its context, so no gunfire or ambience plays on
   * behind the overlay). Then `onFatal` shows the message (`cause`: the error it stopped on).
   */
  halt(message: string, cause?: unknown): void {
    if (this.haltedFlag) return;
    this.haltedFlag = true;
    this.running = false;
    this.controls.enabled = false;
    this.driver.timeScale = 0;
    const errors: string[] = [];
    for (const s of this.systems) {
      try {
        s.dispose?.();
      } catch (err) {
        errors.push(`(${s.name} dispose: ${err instanceof Error ? err.message : String(err)})`);
      }
    }
    this.onFatal([message, ...errors].join("\n"), cause);
  }

  /**
   * Stop for good on an error a frame threw. What the game stops on by its own rules — a lost context
   * (render/gl-errors.ts), a shader program it cannot draw without (render/program-builds.ts) — says all there is to
   * say; anything else also says where it was thrown.
   */
  haltOn(err: unknown): void {
    const known = err instanceof ContextLostError || err instanceof ProgramFailedError;
    this.halt(err instanceof Error ? (known ? err.message : `${err.message}\n${err.stack ?? ""}`) : String(err), err);
  }

  get halted(): boolean {
    return this.haltedFlag;
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    const raw = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    try {
      if (!this.readyFired) {
        // Loading: the world as it stands is drawn under the loading screen until a frame is drawn whole.
        if (this.loadFrame()) {
          this.readyFired = true;
          this.perf.settle();
          this.renderer.markBooted();
          // The first frame is drawn (the boot timeline's; the loading screen goes).
          this.onReady();
        }
        requestAnimationFrame(this.frame);
        return;
      }
      // The programs not built yet are pre-warmed in the background (render/program-builds.ts).
      this.renderer.pump();
      this.perf.update(raw);
      this.advance(Math.min(raw, MAX_FRAME));
    } catch (err) {
      this.haltOn(err);
      return;
    }
    requestAnimationFrame(this.frame);
  };

  /** Advance the game by `realSeconds` (ticking the sim as the accumulator dictates) and optionally render. */
  advance(realSeconds: number, render = true): void {
    if (this.haltedFlag) return;
    const input = this.input;
    input.pollGamepad();
    this.updateAim(realSeconds);
    this.controls.latch(input);
    // What the settings ask of the match (a change is an action, once); the weather shown is the sim's, eased by its ticks.
    this.requests.follow();
    this.weather.update(this.settings, realSeconds * this.driver.timeScale);
    const ticks = this.driver.advance(realSeconds, this.tick);
    const frame = this.frameInfo(realSeconds, ticks);
    // The local eye: its soldier's, or a camera in the sky it looks through (a drone's: client/systems/drone-view.ts).
    const eye = this.camera.eye;
    if (eye) this.visibility.update(this.sim, this.localId, eye, true);
    else this.visibility.update(this.sim, this.localId, this.localPose());
    // A mortar's targeting view shows far more than its crew sees in play: the eye still sees only its own view.
    this.visibility.bound(boundEye(this), this.sim.rules);
    // The systems ask for the frame's extra views afresh (the portals' windows).
    this.subViews.clear();
    for (const s of this.systems) s.update?.(this, frame);
    this.glow.update(frame.dt);
    this.lit.update(frame.dt);
    this.fade.update(realSeconds, this.post);
    this.updateCamera(realSeconds);
    if (render) this.render(frame);
    input.endFrame();
  }

  /**
   * One loading frame (load performance): the program builds move on, and once another program is built the world
   * is drawn as it stands — no time passes — which asks for every program that frame shows (render/program-builds.ts).
   * True once a frame is drawn whole (every program it needed built).
   */
  loadFrame(): boolean {
    this.renderer.pump();
    // The level's distance field, a few ms a frame (LevelTextures.buildSome), while the driver compiles.
    const level = this.textures.complete || this.textures.buildSome(performance.now() + LOAD_SLICE_MS);
    const built = this.renderer.buildProgress().ready + (level ? 1 : 0);
    if (built === this.loadBuilt) return false;
    this.loadBuilt = built;
    this.advance(0);
    return level && this.renderer.frameWhole;
  }

  /** Render the current state without advancing time. */
  render(frame = this.frameInfo(0, 0)): void {
    if (this.haltedFlag) return;
    const view = this.builder.build(this, frame, this.systems);
    this.renderer.render(view);
    const st = this.stats;
    st.frameTime = this.perf.lastAverage;
    st.renderScale = this.renderer.renderScale;
    st.ticks = frame.ticks;
    st.lights = view.lights.length;
    st.entities = view.entities.length;
    st.particles = view.glow.count + view.lit.count;
  }

  /** The local player's aim point this frame (world: chest height, or the floor with a grenade in hand). */
  get aim(): Point {
    return this.aimPoint;
  }

  /** The commands of the tick the driver is about to make (asked once per tick: client/driver.ts). */
  private tick = (): CommandSet => {
    this.onTick?.(this.sim.state.tick + 1);
    this.interp.capture(this.sim.state);
    this.commands.clear();
    const me = this.sim.soldier(this.localId);
    // A toggled crouch ends with the life it was pressed in.
    if (me && !me.alive) this.controls.standUp();
    if (me) {
      const dx = this.aimPoint.x - me.x;
      const dy = this.aimPoint.y - me.y;
      // A gun with the cursor on a mine the player can see: aimed down at it (client/aim-deployed.ts).
      const input = this.input;
      const mine = input.mouseInside && !this.aimOverride ? aimAtMine(this, this.camera, me, input.mouseX / input.viewWidth, input.mouseY / input.viewHeight, this.aspect()) : null;
      const aim = mine ? { angle: mine.angle, dist: mine.dist, z: mine.z } : { angle: Math.atan2(dy, dx), dist: Math.hypot(dx, dy) };
      let cmd = this.controls.next(this.input, aim, pinOut(me));
      // Aimed at a drone overhead: up at its height (client/air-aim.ts).
      const air = airAimOf();
      if (air) cmd = { ...cmd, aimZ: air.z };
      if (this.forced) cmd = { ...cmd, ...this.forced };
      // Through a portal, the move keys held carry on the way they did (client/portal-steer.ts).
      this.rawMove.x = cmd.moveX;
      this.rawMove.y = cmd.moveY;
      cmd = this.steer.apply(cmd);
      this.commands.set(me.id, cmd);
    }
    for (const [id, c] of this.puppets) {
      const s = this.sim.soldier(id);
      if (s?.alive && id !== this.localId) this.commands.set(id, { ...idleCommand(s.aim), ...c });
    }
    // A human soldier nobody is at the controls of idles, and is told so: the sim would hold its last command for a
    // while (sim/sim.ts `CommandSet`), which is for commands lost on the way, not for bodies nobody drives.
    for (const s of this.sim.state.soldiers) if (!s.isBot && !this.commands.has(s.id)) this.commands.set(s.id, idleCommand(s.aim));
    return this.commands;
  };

  private frameInfo(realSeconds: number, ticks: number): FrameInfo {
    const alpha = this.driver.alpha;
    return {
      dt: realSeconds * this.driver.timeScale,
      realDt: realSeconds,
      time: Math.max(0, this.sim.state.time - (1 - alpha) * TICK_DT),
      alpha,
      ticks,
      interp: this.interp,
      aim: this.aimPoint,
    };
  }

  /** Interpolated pose of the local soldier (or the camera centre when there is none). */
  private localPose(): Pose {
    const me = this.sim.soldier(this.localId);
    if (!me) return { x: this.camera.x, y: this.camera.y, z: 0, angle: 0 };
    // z: how far down it is (client/interpolate.ts), for the eye's height.
    return this.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, this.driver.alpha, this.pose);
  }

  /**
   * Aim from the cursor (unprojected at chest height), the right stick, or held relative to the soldier; scoped,
   * the aim stays SCOPE_MIN_DIST along the scope's axis (a debug override is honoured as given).
   */
  private updateAim(dt: number): void {
    const me = this.localPose();
    const input = this.input;
    const soldier = this.sim.soldier(this.localId);
    let fromCursor = false;
    if (this.aimOverride) {
      clearAirAim();
      this.aimPoint.x = this.aimOverride.x;
      this.aimPoint.y = this.aimOverride.y;
    } else if (input.mouseInside) {
      // A gun aims at chest height under the cursor, a grenade at the floor (it lands there): client/aim.ts.
      // What it aims with: the gun it mans (a mortar aims at the floor), else what it holds (client/mounts.ts).
      const height = cursorAimHeight(soldier ? aimedItem(this.sim, soldier) : null);
      const p = this.camera.screenToWorld(input.mouseX / input.viewWidth, input.mouseY / input.viewHeight, this.aspect(), height);
      // On a drone overhead the aim takes the drone itself: its spot, up at its height (client/air-aim.ts).
      const air = pickAirTarget(this.sim, this.camera, this.visibility, this.localId, input.mouseX, input.mouseY, input.viewWidth, input.viewHeight, this.interp, this.driver.alpha);
      this.aimPoint.x = air ? air.x : p.x;
      this.aimPoint.y = air ? air.y : p.y;
      fromCursor = true;
    } else {
      clearAirAim();
      const stick = input.aimStick();
      if (stick) {
        this.aimOffset.x = stick.x * STICK_AIM_RANGE;
        this.aimOffset.y = stick.y * STICK_AIM_RANGE;
      }
      this.aimPoint.x = me.x + this.aimOffset.x;
      this.aimPoint.y = me.y + this.aimOffset.y;
    }
    const level = soldier?.alive ? soldier.scope : 0;
    this.scopeAim.update(dt, level, me, me.angle, this.aimPoint, !this.aimOverride);
    this.camera.scopeAngle = this.scopeAim.angle;
    if (fromCursor || this.aimOverride) {
      this.aimOffset.x = this.aimPoint.x - me.x;
      this.aimOffset.y = this.aimPoint.y - me.y;
    }
  }

  private updateCamera(realSeconds: number): void {
    this.camera.update(realSeconds, this.localPose(), this.aimPoint);
  }

  /** Move a soldier instantly (debug): no interpolation smear, camera follows at once. */
  teleport(x: number, y: number, id = this.localId): void {
    if (!this.sim.soldier(id)) throw new Error(`No soldier ${id}`);
    this.dispatch({ type: "teleport", id, x, y });
    this.interp.reset();
    if (id === this.localId) this.camera.snap(x, y);
  }

  /**
   * A system of the page's own, added once the game is built (the shell's: ui/shell/shell.ts): attached at once,
   * updated and drawn after the game's, and disposed with them.
   */
  addSystem(system: ClientSystem): void {
    this.systems.push(system);
    system.attach?.(this);
  }

  dispose(): void {
    for (const s of this.systems) s.dispose?.();
    this.textures.dispose(this.renderer.gl);
  }
}
