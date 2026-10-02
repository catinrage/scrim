/**
 * The client game: input → commands, the camera, the client systems and the
 * renderer, over the sim its driver advances (client/driver.ts). Its sim is
 * a replica of a server's (client/replica-driver.ts): single player's server
 * runs in the page, behind a loopback link (client/listen.ts), and steps
 * inside the game's frame. One rendered frame:
 *
 *   input → latch presses → the settings' requests → N fixed ticks (capture
 *   for interpolation, command, the server's step, its state and events) →
 *   systems update → particles → camera → FrameBuilder → render
 *
 * The game changes the sim by action only (`dispatch`), and its systems read
 * it through a read-only view (client/system.ts).
 *
 * A game is one match, and it ends (`dispose`): the page then starts another
 * or goes back to its menu (client/session). What ends with it is everything
 * it made — its sim's listeners, its systems and what each holds, its DOM,
 * its sounds, its timers — and nothing it was given: the renderer and its
 * programs, the input devices and the audio engine go on to the next match.
 */
import { DEFAULT_MAP_ID, mapById } from "../maps";
import { ContextLostError } from "../render/gl-errors";
import type { LevelTextures } from "../render/level-textures";
import { ProgramFailedError } from "../render/program-builds";
import type { Renderer } from "../render/renderer";
import { requestBy, type ActionResult, type Answer, type SimAction } from "../sim/actions";
import { idleCommand, type BuildOrder, type Command, type PingCommand } from "../sim/command";
import { parseMap } from "../sim/map-parser";
import { addBots, MAX_BOTS_PER_TEAM, type BotRoster } from "../sim/recipe";
import type { TapeStatus } from "../replay/recorder";
import type { Tape } from "../replay/tape";
import type { Replay } from "../sim/replay";
import type { CommandSet, Sim } from "../sim/sim";
import { DEFAULT_MODE, isFrozen } from "../sim/teams/modes";
import { FLASHLIGHT_DARKNESS, flashlightsAt } from "../sim/daylight";
import { TICK_DT } from "../sim/types";
import { Scope } from "../core/scope";
import { Spectating, type SpectatePort } from "./spectate";
import type { AudioCore } from "../audio/engine";
import type { AirAim } from "./air-aim";
import { Camera, type CameraOverride, type Point } from "./camera";
import { CommandSampler, firesPerPress, pinOut } from "./controls";
import { debugChannelOf, type DebugChannel } from "./debug-channel";
import { collectDebug } from "./debug-ext";
import { FADE, ScreenFade, type FadeCut } from "./fade";
import { FrameCap } from "./frame-cap";
import { SubViews } from "./sub-views";
import { PortalSteer } from "./portal-steer";
import { FrameBuilder } from "./frame-builder";
import type { GameInput, GameOptions, StepTimer } from "./game-options";
import { ShaderNeeds } from "./shader-needs";
import { Interpolator, type Pose } from "./interpolate";
import type { SimDriver } from "./driver";
import { openMatch } from "./listen";
import { MatchFollow } from "./match-follow";
import { recipeOf } from "./match-recipe";
import type { NetStats } from "./net/timeline";
import { LocalAim } from "./local-aim";
import { aimAtBuilding } from "./build/aim";
import { clearMatchLayer } from "./match-layer";
import { Particles } from "./particles";
import { AdaptiveResolution } from "./perf";
import { applyQualityParts, settleQuality, type GraphicsQuality } from "./quality";
import { createPost } from "./post";
import { modeHudOf } from "./looks/mode-huds";
import { pickedSkin, setTeamPalette, teamLook } from "./looks/team-looks";
import { aimAtMine } from "./aim-deployed";
import { MatchRequests, rulesFrom, startingSettings } from "./match-settings";
import type { SandboxSettings } from "./settings";
import type { SettingsHost } from "./config/host";
import { savedFields } from "./config/store";
import type { ClientContext, ClientSystem, FrameInfo, FrameStats, MatchHost } from "./system";
import { SYSTEM_FACTORIES } from "./systems";
import { Visibility } from "./visibility";
import { WeatherState } from "./weather";

export type { GameInput, GameOptions, StepTimer } from "./game-options";

// The roster's shape and its limits are the match recipe's (sim/recipe.ts), passed on under their names here.
export { addBots, MAX_BOTS_PER_TEAM, rulesFrom, type BotRoster };

const UNTIMED: StepTimer = { run: (_name, fn) => fn() };

/** The sandbox roster without a panel (PLAN §4): one bot to fight (the sandbox mode HUD's: client/looks/mode-huds.ts). */
export const DEFAULT_BOTS: BotRoster = modeHudOf(DEFAULT_MODE).bots;

/** Longest real frame the game catches up on (a longer hitch is dropped). */
const MAX_FRAME = 0.25;
/** CPU time a loading frame spends building the level (ms): the loading screen keeps its frame rate. */
const LOAD_SLICE_MS = 10;

// When bots carry their flashlights on (dusk to dawn) is the sim's rule (sim/daylight.ts).
export { FLASHLIGHT_DARKNESS, flashlightsAt };

export class Game implements ClientContext {
  /** The sim the game shows and its systems read: a replica of its server's, never stepped (stepped here only by a local driver: `GameOptions.local`). */
  readonly sim: Sim;
  readonly camera = new Camera();
  /** What advances the sim, takes its actions and shows it (client/driver.ts): a replica's driver, its server in the page. */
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
  /**
   * The player does not run its match (`ClientContext.guest`: a server's elsewhere, where only its operator does): the
   * game asks nothing of the match for its settings — they follow the match's — and the UI offers none of the
   * sandbox's tools.
   */
  readonly guest: boolean;
  /** The match's server is elsewhere (`SimDriver.remote`): nothing of it is stepped in this page, and what it does is heard when it arrives. */
  readonly remote: boolean;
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
  /**
   * What the match lets go of when it ends (`dispose`; core/scope.ts): each system's releases and its `dispose`, the
   * debug helpers registered for it, and whatever a system took through it (`ClientContext.scope`).
   */
  readonly scope = new Scope();
  /** The page's session, which hosts the match (`ClientContext.host`); undefined: a game on its own. */
  readonly host: MatchHost | undefined;
  /** The page's audio engine, which outlives the match (`ClientContext.audio`); undefined: the match's own. */
  readonly audio: AudioCore | undefined;
  /** The page's settings, live (`ClientContext.profile`); undefined: a game on its own. */
  readonly profile: SettingsHost | undefined;
  /** The page asks for the net graph (`ClientContext.netGraph`): said outright, or a link that takes time was asked for; undefined: with the frame stats. */
  readonly netGraph: boolean | undefined;
  /**
   * The debug channel (client/debug-channel.ts): what reads the sim that is stepped — the debug API, the tests
   * (`authority`), the debug views' facts (`ClientContext.debug`). There when the match is stepped in this page for
   * this client to run; undefined otherwise.
   */
  readonly debug: DebugChannel | undefined;

  private readonly systems: ClientSystem[];
  private readonly builder: FrameBuilder;
  /** The level's GPU copies: the renderer's to keep or replace from one match to the next (Renderer.useLevel). */
  private readonly textures: LevelTextures;
  private readonly perf: AdaptiveResolution;
  private readonly commands = new Map<number, Command>();
  /** Where the local player aims (client/local-aim.ts): the aim point, the scope's axis, a drone taken overhead. */
  private readonly aiming = new LocalAim();
  private readonly pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  /** The move keys through a portal (the portal gun), and the last command's move before them. */
  private readonly steer = new PortalSteer();
  private readonly rawMove = { x: 0, y: 0 };
  private running = false;
  /** Stopped for good (a fatal error, the GPU context lost): see halt(). */
  private haltedFlag = false;
  /** Ended (see dispose()): it draws, ticks and listens no more. */
  private disposedFlag = false;
  private pausedFlag = false;
  /** What the settings ask of the match, as actions (client/match-settings.ts). */
  private readonly requests: MatchRequests;
  /** A restart, and who the player is by its server's word (client/match-follow.ts). */
  private readonly followed: MatchFollow;
  /**
   * The match is watched, not played (client/spectate.ts: a replay — `GameOptions.replay`): whom the camera follows,
   * whose eyes the fog is, how fast it runs, where its head is. Null: a match that is played.
   */
  readonly watching: Spectating | null;
  private readyFired = false;
  /** The quality preset last applied (client/quality.ts `settleQuality`: one newly named sets its parts); null: none yet. */
  private quality: GraphicsQuality | null = null;
  /** The settings' frame-rate cap. */
  private readonly cap = new FrameCap();
  /** Programs built when the last loading frame was drawn (loadFrame draws again only once another is built). */
  private loadBuilt = -1;
  private last = 0;

  constructor(
    private readonly renderer: Renderer,
    readonly input: GameInput,
    opts: GameOptions = {},
  ) {
    // The game mode (sim/teams/modes.ts): its teams unless the page names others, its rules, knobs, HUD and map.
    const mode = opts.match?.mode ?? opts.mode ?? DEFAULT_MODE;
    const timed = opts.timeline ?? UNTIMED;
    this.host = opts.host;
    this.audio = opts.audio;
    this.profile = opts.profile;
    this.netGraph = opts.netGraph ?? (opts.net ? true : undefined);
    const def = timed.run("map", () => opts.map ?? mapById(modeHudOf(mode).map ?? DEFAULT_MAP_ID));
    // A backdrop has no player: the camera is the shell's (ui/shell/backdrop.ts), and it starts where the map's middle is.
    this.backdrop = opts.backdrop === true;
    // The player's settings before the match is made: what the page remembers (not for a backdrop), the mode's own hour
    // and weather, the page's own. The rules among them are what the match is created with (M3.12).
    // (A backdrop takes the player's own alone — the volumes, the quality —: its rules, hour and weather are its stage's.)
    this.settings = startingSettings(mode, opts.prefs ?? opts.profile?.fields(this.backdrop) ?? (this.backdrop ? {} : savedFields()), opts.settings);
    const data = timed.run("map-parse", () => parseMap(def));
    // The match (client/match-recipe.ts): what the page asks for, or the one it brings whole (a replay's, a server's).
    const recipe = recipeOf(opts, mode, data, this.settings, this.backdrop);
    // The match is its server's to make and to step (client/listen.ts: in the page, behind a loopback link); the game's
    // sim is the replica its driver keeps — or, asked to, the match itself, stepped here.
    const opened = timed.run("sim", () => openMatch(recipe, opts));
    this.sim = opened.sim;
    this.driver = opened.driver;
    this.debug = debugChannelOf(this.driver);
    this.guest = this.driver.operator === false;
    this.remote = this.driver.remote === true;
    // The player's soldier; with none (a replay of a match nobody played), the one the options ask to watch.
    const me = this.sim.soldier(opened.you >= 0 ? opened.you : (this.sim.state.soldiers[opts.spectate ?? -1]?.id ?? -1)) ?? null;
    const start = me ?? { x: data.w / 2, y: data.h / 2, aim: 0 };
    this.localId = me?.id ?? -1;
    this.homeId = this.localId;
    // The settings ask the match for what they hold from now on, as actions; the weather shown is the sim's.
    // (A guest asks nothing: its settings follow the match's rules, and the weather shown is the server's.)
    const ask = this.guest ? (): undefined => undefined : <A extends SimAction>(a: A): ActionResult<A> | undefined => this.dispatch(a);
    this.requests = new MatchRequests(this.settings, { rules: () => this.sim.rules, env: () => this.sim.state.env, dispatch: ask, guest: this.guest });
    this.weather.bind({ env: () => this.sim.state.env, dispatch: ask }, this.settings);
    // On a link that takes time the driver shows the server's states on a timeline of its own (client/net/timeline.ts):
    // it says when a new tick's state is about to be shown, which is where the picture takes the one before.
    if (this.driver.buffered) this.driver.capture = () => this.interp.capture(this.sim.state);
    // (The listeners below, and every system's, are on the match's own sim: they go with it — `dispose` closes the driver.)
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
      this.aiming.shift(dx, dy);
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
      this.aiming.shift(dx, dy);
    });
    // The sim's own tiles (a broken wall is this sim's): rebuilt round a changed tile, and whole after a restart put them
    // back. The textures are the renderer's: the last match's when its map was this one, untouched (Renderer.useLevel).
    this.textures = timed.run("level-textures", () => renderer.useLevel(this.sim.map.tiles, { deferDistances: opts.deferLevel }));
    // What the match can show, for the shaders (client/shader-needs.ts): where FXC compiles, a page opened on a match
    // builds its programs without the rest — said now, so they are built behind its loading state. Every match has
    // the sandbox's tools today (the panel gives any item): a mode without them says so here. The menu's backdrop
    // asks for whole programs: whatever match the menu then starts finds its own built.
    const needs = new ShaderNeeds(renderer, this.sim, { tools: true, whole: opts.backdrop === true });
    this.sim.events.on("spawn", (e) => needs.soldier(e.soldierId));
    let tiles = this.sim.map.version;
    this.sim.events.on("tile", (e) => {
      this.textures.markTile(e.tx, e.ty);
      needs.tile(e.tx, e.ty);
      tiles = this.sim.map.version;
    });
    this.sim.events.on("reset", () => {
      if (this.sim.map.version !== tiles) this.textures.markDirty();
      needs.tiles();
      tiles = this.sim.map.version;
    });
    this.builder = new FrameBuilder(this.post);
    this.followed = new MatchFollow(this);
    // A replay is watched: the viewer's hands are on its bar (ui/spectate), not on a soldier.
    this.watching = opts.replay ? new Spectating(this.spectated(), opts.marks ?? []) : null;
    this.perf = new AdaptiveResolution(renderer);
    this.camera.snap(start.x, start.y);
    this.aiming.face(start.x, start.y, start.aim);
    // What the systems hold is the match's: each one's releases as it attaches, and the debug helpers they register.
    this.systems = [];
    this.scope.add(
      collectDebug(() => {
        const made = timed.run("systems", () => SYSTEM_FACTORIES.map((f) => f()));
        timed.run("systems-attach", () => {
          for (const s of made) this.attach(s);
        });
      }),
      "debug helpers",
    );
    this.applySettings();
  }

  /** A system joins the match: attached now, updated and drawn from now on, and released with the match — what its `attach` returned, then its `dispose`. */
  private attach(system: ClientSystem): void {
    this.systems.push(system);
    // (Taken in this order, released in the other: what `attach` returned goes first.)
    if (system.dispose) this.scope.add(() => system.dispose!(), `${system.name} dispose`);
    this.scope.add(system.attach?.(this), `${system.name} release`);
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
    // (A match on a server elsewhere is everyone's: a player's own menu — its host's too — does not stop it. The pace
    // its operator sets on purpose, slow motion, is still asked for.)
    // (A match that is watched runs at its viewer's pace: held, or as fast as its bar says — client/spectate.ts.)
    this.driver.timeScale = this.watching ? this.watching.pace(this.pausedFlag) : this.pausedFlag && !this.remote ? 0 : s.slowMotion;
    this.camera.shakeScale = s.screenShake ? 1 : 0;
    this.camera.baseViewHeight = this.watching ? this.watching.viewHeight(s.viewHeight) : s.viewHeight;
    this.camera.height = s.cameraHeight;
    this.camera.baseHeight = s.cameraHeight;
    // Crouch and walk: their keys held, or toggled (Settings › Controls); a change of mode stands the player up.
    const toggle = s.crouch === "toggle";
    if (this.controls.crouchToggle !== toggle) this.controls.standUp();
    this.controls.crouchToggle = toggle;
    this.controls.setWalkToggle(s.walk === "toggle");
    this.controls.holdToFire = s.holdToFire;
    // The quality: a preset newly named sets its parts, and each part is applied from its own setting (client/quality.ts).
    settleQuality(s, this.quality);
    this.quality = s.graphicsQuality;
    applyQualityParts(s, { resolution: this.perf, frame: this.builder, glow: this.glow, lit: this.lit, renderer: this.renderer, post: this.post });
    this.cap.fps = s.fpsCap;
    // The teams' colours on the HUD and on the ground (client/looks/team-looks.ts).
    setTeamPalette(s.teamColours);
    // The player wears the kit picked for its team (client/looks/team-looks.ts; the sim's sandbox action) — on its own
    // soldier, not on one it took control of.
    const me = this.sim.soldier(this.homeId);
    const kit = me ? pickedSkin(s, teamLook(this.sim.state, me.team)) : 0;
    if (me && me.skin !== kit) this.dispatch({ type: "setSkin", id: me.id, skin: kit });
  }

  /** The match is watched, not played (`ClientContext.watch`): what its bar reads and asks. Undefined: it is played. */
  get watch(): SpectatePort | undefined {
    return this.watching ?? undefined;
  }

  /** The game, as watching it reaches it (client/spectate.ts `SpectatedGame`). */
  private spectated(): ConstructorParameters<typeof Spectating>[0] {
    const game = this;
    return {
      sim: this.sim,
      driver: this.driver,
      camera: this.camera,
      get localId() {
        return game.localId;
      },
      set localId(id: number) {
        game.localId = id;
      },
      afresh: (fade) => this.afresh(fade),
      applySettings: () => this.applySettings(),
      settle: () => this.settleOn(FADE.control),
    };
  }

  /** The match so far as a replay (sim/replay.ts), when it is being recorded (`GameOptions.record`) and can be replayed; else null. */
  replay(): Replay | null {
    return this.driver.recording?.() ?? null;
  }

  /** The match's tape so far (src/replay/tape.ts: what a replay file is made of), when it is being recorded and can be replayed; else null — `taping` says why. */
  tape(): Tape | null {
    return this.driver.tape?.() ?? null;
  }

  /** How the match's tape stands: its length, whether it is full, why the match cannot be replayed (`SimDriver.taping`); null: it is not recorded. */
  taping(): TapeStatus | null {
    return this.driver.taping?.() ?? null;
  }

  /**
   * The sim that is stepped — the server's, in the page — for whoever must write to it: a test, the debug API
   * (`__scrim.game.sim` is this one). The debug channel's (`debug`): the game itself never reads or writes it — it
   * asks by action. What is written here shows in `sim`, the replica, from the next frame on (`sync`: now). Throws
   * where there is no channel: the match's server is elsewhere, or this client is a guest of it.
   */
  get authority(): Sim {
    if (!this.debug) throw new Error("The match's sim is not this page's to reach: only the operator of a match stepped in the page has a debug channel (client/debug-channel.ts)");
    return this.debug.sim();
  }

  /** Show now what `authority` holds (`SimDriver.sync`): after writing to it, when the next frame is too late. */
  sync(deep = true): void {
    this.driver.sync?.(deep);
  }

  /** How the link to the match's server is doing (`ClientContext.net`); null: nothing waits on it. */
  net(): NetStats | null {
    return this.driver.net?.() ?? null;
  }

  /** An action for the sim (ClientContext.dispatch; sim/actions.ts): everything the game, its systems and the UI change in it. */
  dispatch<A extends SimAction>(action: A): ActionResult<A> | undefined {
    return this.driver.dispatch(action);
  }

  /** An action for the sim, and what it did once that is known (ClientContext.request): at once in this page, with the server's word from one elsewhere. */
  request<A extends SimAction>(action: A, answer?: Answer<A>): void {
    if (this.driver.request) this.driver.request(action, answer);
    else requestBy(this.driver.dispatch)(action, answer);
  }

  /** Debug: pin camera fields, or null to see the following camera again. */
  set cameraOverride(o: CameraOverride | null) {
    this.camera.override = o;
  }

  get cameraOverride(): CameraOverride | null {
    return this.camera.override;
  }

  /**
   * Sandbox restart (see ClientContext.restart): the local player keeps its place in the roster; fades in from black
   * unless `fade` is false (debug stills). What is local starts afresh once the match's `reset` has been heard
   * (client/match-follow.ts): before this returns in a match stepped in this page, as the server's word arrives from
   * one elsewhere.
   */
  restart(fade = true): void {
    this.followed.restart(fade);
    this.puppets.clear();
  }

  /** After a restart (`FollowedGame.afresh`): the interpolation, the particles and the decals start afresh, the camera is on the player, and the scene comes up through a fade. */
  afresh(fade: boolean): void {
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

  /** The server put the player in soldier `localId` itself (`FollowedGame.landed`: it came into the match; a restart dealt the ids again): the camera cuts to it through the dip of a spawn. */
  landed(): void {
    this.settleOn(FADE.respawn);
  }

  /**
   * The match is shown and its player at the controls: a server that waits for this client to be ready is told
   * (`SimDriver.enter`: M8a's ready step) — `side`: the side the player asks to play for (none: the server's choice).
   */
  enter(side?: number): void {
    this.driver.enter?.(side);
  }

  /**
   * Sandbox (F1 › Bots › Take control): play as soldier `id`, enemy or ally. The sim moves the bot brain (the body left
   * is its team's bot: Sim.takeControl) and its `control` event moves everything local here (`follow`). False when it
   * is refused at once; true when the player is soldier `id` now, or a server elsewhere was asked (its word follows).
   */
  takeControl(id: number): boolean {
    if (id === this.localId) return true;
    return this.dispatch({ type: "takeControl", from: this.localId, to: id }) !== false;
  }

  /**
   * The player is soldier `id` now: the camera cuts to it through a short dip, the aim starts along its own, the toggled
   * crouch and the portal steering start afresh, and a debug puppet command on it lets go. The HUD, the radar and the
   * team's sight, the fog of war, the name tags, the kill feed's "You", the audio listener, the channel dial, the mode
   * HUD and the scope read `localId` each frame and follow.
   */
  private follow(id: number): void {
    this.localId = id;
    this.settleOn(FADE.control);
  }

  /** Everything local settles on soldier `localId`, the camera cutting to it through the dip `cut`. */
  private settleOn(cut: FadeCut): void {
    this.puppets.delete(this.localId);
    this.controls.standUp();
    this.steer.clear();
    const s = this.sim.soldier(this.localId);
    if (!s) return;
    this.camera.snap(s.x, s.y);
    this.fade.cut(cut);
    this.aiming.face(s.x, s.y, s.aim);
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

  /** The plan the local player's kit holds up (ClientContext.holdPlan: client/systems/build/). */
  holdPlan(plan: BuildOrder | null, turning: boolean): void {
    this.controls.plan = plan;
    this.controls.planTurns = turning;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  /**
   * Stop for good after a fatal error or a lost GPU context: no more frames or
   * ticks (the sim and the bots stop), the controls go, and the match ends as
   * `dispose` ends it (its sound cut, so no gunfire or ambience plays on
   * behind the overlay). Then `onFatal` shows the message (`cause`: the error it stopped on).
   */
  halt(message: string, cause?: unknown): void {
    if (this.haltedFlag) return;
    this.haltedFlag = true;
    this.driver.timeScale = 0;
    const errors = this.dispose().map((e) => `(${e})`);
    this.onFatal([message, ...errors].join("\n"), cause);
  }

  /**
   * End the match: it draws, ticks and listens no more, and everything it made is let go — its frame loop stops; the
   * controls go; every system is released, the last attached first (what its `attach` returned, its `dispose`); the
   * debug helpers registered for it are taken out; its sim's listeners are let go, whoever subscribed (the driver's
   * `close`); what stood in its layer of the page is taken out. What it was given goes on to the next match: the
   * renderer, its programs and its level textures (kept or replaced as the next map asks), the input devices, the
   * audio engine. Returns what failed on the way, a line each ("hud dispose: …"); [] when all went, and when it had
   * ended before.
   */
  dispose(): string[] {
    if (this.disposedFlag) return [];
    this.disposedFlag = true;
    this.running = false;
    this.controls.enabled = false;
    const errors = this.scope.dispose();
    this.systems.length = 0;
    try {
      this.driver.close();
      clearMatchLayer();
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
    this.puppets.clear();
    this.glow.clear();
    this.lit.clear();
    this.onReady = () => {};
    return errors;
  }

  /** Has the match ended (`dispose`)? */
  get disposed(): boolean {
    return this.disposedFlag;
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
    // The frame-rate cap (Settings › Video; client/frame-cap.ts): a frame that comes before the next is due is passed over.
    if (this.readyFired && !this.cap.take(now)) {
      requestAnimationFrame(this.frame);
      return;
    }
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
          // (A game on its own is shown as it is ready; one in a session, when the session shows it.)
          if (!this.host) this.enter();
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
    if (this.disposedFlag) return;
    // What was written into the server's sim behind the driver's back (a test, the debug API) is in the frame from its start.
    this.driver.sync?.();
    const watching = this.watching;
    // What a server elsewhere said since the last frame of a restart, and of who the player is, is followed now.
    // (Whoever watches says whom it follows itself: client/spectate.ts.)
    if (!watching) this.followed.follow();
    const input = this.input;
    input.pollGamepad();
    if (watching) {
      // The viewer's camera (free, or on a soldier) and zoom; the aim is the followed soldier's own, never the pointer's.
      watching.frame(input, realSeconds, this.controls.enabled);
      this.camera.baseViewHeight = watching.viewHeight(this.settings.viewHeight);
      this.aimOverride = watching.aim(this.localPose());
    }
    this.aiming.update(this, realSeconds, this.localPose(), this.driver.alpha);
    this.controls.latch(input);
    // What the settings ask of the match (a change is an action, once); the weather shown is the sim's, eased by its ticks.
    this.requests.follow();
    this.weather.update(this.settings, realSeconds * this.driver.timeScale);
    const ticks = this.driver.advance(realSeconds, this.tick);
    // A jump in what is watched has landed: everything local starts afresh there.
    watching?.settle();
    // The player's own soldier, when its driver predicts it: drawn on its own timeline, ahead of the world's.
    this.interp.own = this.driver.own ?? null;
    this.interp.ahead = this.driver.ahead ?? null;
    const frame = this.frameInfo(realSeconds, ticks);
    // The local eye: its soldier's, or a camera in the sky it looks through (a drone's: client/systems/drone-view.ts).
    const eye = this.camera.eye;
    // (Whoever watches may look through nobody's eyes: the whole match is then seen — client/spectate.ts.)
    const eyes = watching ? watching.eyesOf : this.localId;
    // (Its screen is the match's rule, not this camera's: a mortar's targeting view, a camera pulled up or a wider
    // monitor show more floor, and no more of the enemy — sim/perception/screen.ts.)
    if (eye) this.visibility.update(this.sim, eyes, eye, true);
    else this.visibility.update(this.sim, eyes, this.localPose());
    // The systems ask for the frame's extra views afresh (the portals' windows).
    this.subViews.clear();
    for (const s of this.systems) s.update?.(this, frame);
    this.glow.update(frame.dt);
    this.lit.update(frame.dt);
    this.fade.update(realSeconds, this.post);
    this.updateCamera(realSeconds);
    if (render) this.draw(frame);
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
  render(): void {
    if (this.disposedFlag) return;
    this.driver.sync?.();
    this.draw(this.frameInfo(0, 0));
  }

  private draw(frame: FrameInfo): void {
    if (this.disposedFlag) return;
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
    return this.aiming.point;
  }

  /** The drone overhead the local player's aim has taken this frame (ClientContext.airAim); null: none. */
  get airAim(): AirAim | null {
    return this.aiming.air;
  }

  /** The commands of the tick the driver is about to make (asked once per tick: client/driver.ts). */
  private tick = (): CommandSet => {
    this.onTick?.(this.sim.state.tick + 1);
    // (A state is shown right after its tick's commands are asked for — unless the driver keeps a timeline of its own.)
    if (!this.driver.buffered) this.interp.capture(this.sim.state);
    this.commands.clear();
    // A match that is watched is given no command: nobody is at anybody's controls.
    if (this.watching) return this.commands;
    const me = this.sim.soldier(this.localId);
    // A toggled crouch ends with the life it was pressed in.
    if (me && !me.alive) this.controls.standUp();
    if (me) {
      const dx = this.aiming.point.x - me.x;
      const dy = this.aiming.point.y - me.y;
      // A gun with the cursor on a mine the player can see: aimed down at it (client/aim-deployed.ts).
      const input = this.input;
      const onScreen = input.mouseInside && !this.aimOverride;
      const mine = onScreen ? aimAtMine(this, this.camera, me, input.mouseX / input.viewWidth, input.mouseY / input.viewHeight, this.aspect()) : null;
      // … or on a lamp's head, or a site lower than a chest: up or down at it (client/build/aim.ts).
      const low = mine ?? (onScreen ? aimAtBuilding(this, this.camera, me, input.mouseX / input.viewWidth, input.mouseY / input.viewHeight, this.aspect()) : null);
      const aim = low ? { angle: low.angle, dist: low.dist, z: low.z } : { angle: Math.atan2(dy, dx), dist: Math.hypot(dx, dy) };
      let cmd = this.controls.next(this.input, aim, pinOut(me), firesPerPress(me));
      // Aimed at a drone overhead: up at its height (client/air-aim.ts).
      const air = this.aiming.air;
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
    // while (sim/sim.ts `CommandSet`), which is for commands lost on the way, not for bodies nobody drives. (In a match
    // this client runs in its own page: on a server elsewhere another human's soldier is another client's.)
    if (!this.remote && !this.guest) for (const s of this.sim.state.soldiers) if (!s.isBot && !this.commands.has(s.id)) this.commands.set(s.id, idleCommand(s.aim));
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
      aim: this.aiming.point,
    };
  }

  /** Interpolated pose of the local soldier (or the camera centre when there is none). */
  private localPose(): Pose {
    const me = this.sim.soldier(this.localId);
    if (!me) return { x: this.camera.x, y: this.camera.y, z: 0, angle: 0 };
    // z: how far down it is (client/interpolate.ts), for the eye's height.
    return this.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, this.driver.alpha, this.pose);
  }

  private updateCamera(realSeconds: number): void {
    this.camera.update(realSeconds, this.localPose(), this.aiming.point);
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
   * updated and drawn after the game's, and released with them as the match ends.
   */
  addSystem(system: ClientSystem): void {
    if (this.disposedFlag) return;
    this.scope.add(collectDebug(() => this.attach(system)), `${system.name} debug helpers`);
  }

  /** Has the match's mode held play at its end (sim/teams/modes.ts `frozen`: the results are up)? */
  get matchOver(): boolean {
    return isFrozen(this.sim);
  }

  /** How far the level is built while the match loads, 0..1 (a big map's distance field takes a moment: `loadFrame`). */
  get levelBuilt(): number {
    return this.textures.built;
  }
}
