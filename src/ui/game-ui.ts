/**
 * The DOM overlay (PLAN §5: "The HUD and panels are a DOM overlay"): builds
 * every view inside #ui and drives them from the client system in
 * client/systems/hud.ts — update() reads the input (Esc, F1, Tab, a
 * gamepad in menus) and moves timers; draw() places everything pinned to the
 * world after the camera has moved, and draws the radar and debug views.
 *
 * What only the page can do it asks of the page's session (`ctx.host`,
 * client/session): the match again (the pause menu's Restart), another mode
 * or map (the sandbox panel's pickers), the way back to the main menu (the
 * pause menu, and the results' way on while the session says the match is
 * over). A game on its own (no host) restarts in place and offers no way out.
 *
 * The pause menu, the settings page and the results' way on are the kit's
 * screens (ui/match-screens.ts): they keep their own focus and hear their own
 * devices, and say how far the frame behind them is held (`PostParams.hold`).
 * The sandbox panel and the take-control picker still walk the DOM's own
 * focus (ui/focus.ts).
 */
import { cursorAimHeight } from "../client/aim";
import { aimedItem, ownItemUp } from "../client/mounts";
import type { Point } from "../client/camera";
import type { DrawLists } from "../client/frame-builder";
import type { Pose } from "../client/interpolate";
import { scopeShows } from "../client/post";
import { livePunch, punchedPoint } from "../client/shown-punch";
import { requestOf, type ClientContext, type FrameInfo } from "../client/system";
import { sightScale } from "../sim/bot-blind";
import { ITEMS } from "../sim/content";
import { blindness } from "../sim/damage/status";
import { PICKUP, type PickupEntity } from "../sim/drops";
import { smokeDisc } from "../client/sight-carve";
import { eyeSight } from "../client/visibility";
import { tagVeil } from "../client/smoke-veil";
import { aimedOf, spreadCone } from "../sim/items/spread";
import type { RosterRow } from "../sim/state";
import { eyeHeight } from "../sim/stance";
import { sightingOf } from "../sim/team-sight";
import { friendly, teamOfGroup } from "../sim/teams/teams";
import { AIM_HEIGHT, type TeamId } from "../sim/types";
import { teamCss } from "../client/looks/team-looks";
import { interactable } from "../sim/world/interact";
import { Crosshair } from "./crosshair";
import { SpectatorCursor } from "./spectator-cursor";
import { bodiesOf, DebugOverlay, type DebugFlags, type DebugFrame } from "./debug-overlay";
import { Floaters, glareFade, tagOver, type Projector } from "./floaters";
import { GpuReadout } from "./gpu-readout";
import { heldWhileDown, hipRingPixels, showsHipRing, hudModel, killedBy, pickupText, respawnModel, sandboxStatus, shownVitals, spreadPixels, statusBeyond, isMoonLabel, type HudModel } from "./format";
import { startingSettings } from "../client/match-settings";
import { modeHudOf } from "../client/looks/mode-huds";
import { modeById, modeHurries, respawnDelayOf, toolsOn } from "../sim/teams/modes";
import { ModeHudView } from "./mode-hud";
import { SeenThings } from "../client/seen-things";
import { StealthHud } from "./stealth-hud";
import { IDLE_WATCH, WatchFrames } from "./watch-frame";
import { WatchMarks } from "./watch-marks";
import { HudView } from "./hud-view";
import { deployHint } from "./deploy-hint";
import { buildingHint, kitHint, planHint } from "./build-hints";
import { seatedCone, seatedHud, seatHint } from "./seat-hud";
import { TargetingView } from "./targeting";
import { DroneFeedView } from "./drone-feed";
import { AirLockView } from "./air-lock";
import { droneFeedModel } from "./drone-feed-model";
import { droneHint } from "./drone-hints";
import { fixtureHint } from "./fixture-hints";
import { cuffHint, freeHint } from "./cuff-hints";
import { heistHint } from "./heist-hints";
import { bombHint } from "./bomb-model";
import { feedCutOf, feedOf } from "../client/systems/drone-view";
import { shownPings } from "../client/systems/pings";
import { targetingModel } from "./targeting-model";
import { KillFeed } from "./killfeed";
import { controlsOn, isPausedLayer, layerOnBlur, nextLayer, type Layer, type LayerKey } from "./layers";
import { moveFocus, nudge } from "./focus";
import { standaloneHost, type SettingsHost } from "../client/config/host";
import { MatchScreens } from "./match-screens";
import { keyLabels, relabelKeys } from "./key-labels";
import { Radar } from "./radar";
import { absentRows, RadarContacts, radarLineClear } from "./radar-contacts";
import { SandboxPanel } from "./sandbox-panel";
import { PanelHandle } from "./cheats-tab";
import { ViewerBar } from "./viewer/bar";
import { Scoreboard } from "./scoreboard";
import { RAY_LIFE, type UiEvents } from "./ui-events";
import { ChannelBar } from "./channel-bar";
import { HandsUpHint } from "./hands-up-hint";
import { ModeCallout } from "./mode-callout";
import { ScriptWords } from "./script-words";
import { StatusRow, statusChips, WornRow, wornChips } from "./status-row";
import { ArmourLine, armourHud } from "./armour-hud";
import { HullView, vehicleHullModel } from "./vehicle-hull";
import { ControlPicker } from "./take-control";
import type { Known, KnownSoldier, OwnSoldier } from "../sim/known";
import { ownSoldier } from "../sim/view";
import { ChatBox } from "./chat/chat-box";
import { GroundItemTooltip } from "./ground-item-tip";

/** Seconds of play before the key reminder fades. */
const KEYS_FADE_AFTER = 14;
/** Keep projected points this far outside the screen (px) before dropping them. */
const SCREEN_MARGIN = 60;
/** No body to outline (the hitboxes are off). */
const NO_BODIES: DebugFrame["bodies"] = [];

export class GameUi {
  private readonly groundTip: GroundItemTooltip;
  readonly hud: HudView;
  readonly crosshair: Crosshair;
  private readonly spectatorCursor: SpectatorCursor;
  readonly feed: KillFeed;
  readonly floaters: Floaters;
  readonly radar: Radar;
  /** The mortar's targeting view while the local player mans one (ui/targeting.ts). */
  readonly targeting: TargetingView;
  /** The drone's feed HUD while the local player flies one (ui/drone-feed.ts). */
  readonly droneFeed: DroneFeedView;
  /** The ring round a drone the local player's aim has taken (ui/air-lock.ts). */
  readonly airLock: AirLockView;
  /** Who the radar shows: friends, enemies the team sees, last-seen marks (ui/radar-contacts.ts). */
  readonly contacts = new RadarContacts();
  /** Who is in the match and out of the state this frame (reused: ui/radar-contacts.ts `absentRows`). */
  private readonly absent: RosterRow[] = [];
  readonly debug: DebugOverlay;
  readonly scoreboard: Scoreboard;
  /** The game mode's bar and banner (ui/mode-hud.ts; nothing in the sandbox). */
  readonly mode: ModeHudView;
  /** A mode's stealth instruments (Heist): on the screen (ui/stealth-hud.ts) and in the world (ui/watch-marks.ts). */
  readonly stealth: StealthHud;
  readonly watch: WatchMarks;
  private readonly watchFrames = new WatchFrames();
  /** What the local eye sees and has seen: what a mode's HUD may show of the world (client/seen-things.ts). */
  readonly seen = new SeenThings();
  /** The kit's screens over the match: the pause menu, its settings, the way on from the match's end (ui/match-screens.ts). */
  private readonly screens: MatchScreens;
  /** The frame is held behind a result (the root's `has-result`). */
  private resultHeld = false;
  /** A match that is watched, not played (`ClientContext.watch`: a replay): the viewer's bar in the place of a player's controls (ui/viewer); null: it is played. */
  private readonly viewer: ViewerBar | null;
  /** Watching, nobody is followed (the free camera): there is no soldier's HUD to show (the root's `is-free`). */
  private free = false;
  /** What the match's server has said to everyone that the feed has shown, and of which server's console (client/net/server-console.ts). */
  private saidSeen = 0;
  private saidBy: unknown = null;
  readonly panel: SandboxPanel;
  private readonly handle: PanelHandle;
  /** Take control's picker over the world (ui/take-control.ts: the `pick` layer). */
  readonly picker: ControlPicker;
  /** The channel dial (P7d: a bandage wrapped, a crate put down, a mask pulled on …), the status row, the worn kit. */
  readonly channel: ChannelBar;
  private readonly handsUp = new HandsUpHint();
  /** A gun's mode changed: its name under the crosshair (the Arsenal polish). */
  readonly callout: ModeCallout;
  /** What scripts say to the player (ui/script-words.ts). */
  private readonly words: ScriptWords;
  readonly statuses: StatusRow;
  readonly worn: WornRow;
  /** The body armour worn, on the vitals' line (ui/armour-hud.ts). */
  readonly armour: ArmourLine;
  /** The hull's health of the vehicle the local player rides in (ui/vehicle-hull.ts). */
  readonly hull: HullView;
  /** CS's chat box, bottom left (ui/chat/): null where there is nobody to talk to (a replay, a sim stepped in the page). */
  readonly chat: ChatBox | null;
  layer: Layer = "none";
  private played = 0;
  /** The view's CSS height at the last draw (the crosshair's spread is sized against it). */
  private viewH = 720;
  /** The HUD model of the last frame the player was alive (the arms block fades out on it while down). */
  private lastAlive: HudModel | null = null;
  /** The page's settings, live (client/config/host.ts): the match's own when the page gave it none. */
  private readonly profile: SettingsHost;
  private readonly pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  private readonly tagPose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  /** The aim point turned by the local player's punch (reused). */
  private readonly punched: Point = { x: 0, y: 0 };
  private readonly gpu = new GpuReadout();
  /**
   * The controls come back at the end of an update, not at once. A key or click that closed a menu between frames
   * (Space on Resume) is still "pressed" when the game latches the next frame's presses and would respawn the
   * player; the game latches before the systems update, so by then that frame went by with the controls off.
   */
  private controlsDue = false;
  private readonly debugFlags: DebugFlags = { hitboxes: false, rays: false, occlusion: false, stats: false };
  private readonly offReset: () => void;
  /** Stops hearing the bindings change. */
  private readonly offKeys: () => void;

  constructor(
    private readonly root: HTMLElement,
    private readonly ctx: ClientContext,
    private readonly events: UiEvents,
  ) {
    // The shot harness (?manual) gets the defaults and a game that never pauses by itself.
    const manual = new URLSearchParams(location.search).has("manual");
    // (What the page remembers is in the settings already: the game read it before it made its match — client/config/store.ts.)
    this.profile = ctx.profile ?? standaloneHost(ctx);
    root.replaceChildren();
    root.classList.add("is-live");
    const mapName = ctx.sim.map.data.def.name;
    this.debug = new DebugOverlay(root);
    this.floaters = new Floaters(root);
    this.hud = new HudView(root);
    // Teams and their spawn groups in their looks' colours (the sim's teams are set for its life).
    const teams = ctx.sim.state;
    this.radar = new Radar(this.hud.root, ctx.sim.map, { team: (t) => teamCss(teams, t), group: (g) => teamCss(teams, teamOfGroup(teams, g)) });
    this.channel = new ChannelBar(this.hud.root, (type, fn) => ctx.sim.events.on(type, fn), () => ctx.localId);
    this.statuses = new StatusRow(this.hud.vitals);
    this.hull = new HullView(this.hud.vitals);
    this.worn = new WornRow(this.hud.arms);
    this.armour = new ArmourLine(this.hud.vitals);
    this.feed = new KillFeed(root);
    const input = ctx.input;
    this.chat = ctx.chat && !ctx.watch ? new ChatBox(this.hud.root, { inbox: ctx.chat, colorOf: (side) => teamCss(teams, side), ...(input.hold ? { hold: () => input.hold!() } : {}) }) : null;
    // Under the mode's banner: a guard's mark never stands over a result.
    this.watch = new WatchMarks(root);
    this.stealth = new StealthHud(root);
    this.mode = new ModeHudView(root);
    this.offReset = ctx.sim.events.on("reset", () => this.seen.clear());
    this.crosshair = new Crosshair(root);
    this.spectatorCursor = new SpectatorCursor(root);
    this.callout = new ModeCallout(this.crosshair.root, (type, fn) => ctx.sim.events.on(type, fn), () => ctx.localId);
    // What scripts say to this player (ui/script-words.ts): its chat, the callout's words, the feed.
    this.words = new ScriptWords((type, fn) => ctx.sim.events.on(type, fn), { chat: ctx.chat ?? null, feed: (text) => this.events.say(text), center: (text) => this.callout.say(text) });
    // The mortar's targeting view (ui/targeting.ts): over the world, under the menus.
    this.targeting = new TargetingView(root, ctx.sim, () => ownSoldier(ctx.sim, ctx.localId)?.team ?? null);
    // The drone's feed HUD (ui/drone-feed.ts): over the world, under the menus.
    this.droneFeed = new DroneFeedView(root);
    this.groundTip = new GroundItemTooltip(root);
    this.airLock = new AirLockView(root);
    this.scoreboard = new Scoreboard(root, mapName);
    this.panel = new SandboxPanel(root, this.profile, () => ctx.sim, {
      dispatch: (a) => ctx.dispatch(a),
      request: requestOf(ctx),
      close: () => this.setLayer("none"),
      restart: () => this.restart(),
      localId: () => ctx.localId,
      homeId: () => ctx.homeId ?? ctx.localId,
      pickControl: () => this.setLayer("pick"),
      backHome: () => this.take(ctx.homeId ?? ctx.localId),
      ...(ctx.host ? { change: (to) => ctx.host?.change(to) } : {}),
    });
    this.picker = new ControlPicker(root, ctx, { take: (id) => this.take(id) });
    // (The shot harness's page: nothing of the menus animates.)
    this.screens = new MatchScreens(root, ctx, { profile: this.profile, mode: this.mode, still: manual }, { layer: () => this.layer, setLayer: (layer) => this.setLayer(layer), restartMatch: () => this.restartMatch() });
    // A viewer's hands are on the bar, and the pointer is theirs all the while (the page's `ui-watching`: its own mark —
    // `ui-cursor` says a menu is up).
    this.viewer = ctx.watch ? new ViewerBar(root, ctx, ctx.watch, manual) : null;
    root.classList.toggle("is-watching", this.viewer !== null);
    document.body.classList.toggle("ui-watching", this.viewer !== null);
    window.addEventListener("keydown", this.onKey);
    if (!manual) window.addEventListener("blur", this.onBlur);
    this.handle = new PanelHandle(root, this.hud, () => this.key("panel"));
    this.hud.briefKey = this.screens.briefs.has;
    // The keys the HUD prints follow the bindings (ui/key-labels.ts): now, and as the player rebinds one.
    this.printKeys();
    this.offKeys = this.profile.on((def) => {
      if (def.apply === "bind") this.printKeys();
    });
  }

  /** Print every hint and key cap of the HUD by the key its action has now. */
  private printKeys(): void {
    const labels = keyLabels(this.profile.bindings());
    this.hud.setKeyLabels(labels);
    this.targeting.keys = this.mode.keys = labels;
    this.worn.keys = this.panel.keys = labels;
    this.armour.relabel(labels);
    relabelKeys(this.root, labels);
  }

  /** True while a menu or panel is up (the OS cursor shows, the crosshair hides). */
  get menuOpen(): boolean {
    return this.layer !== "none";
  }

  /** Esc / F1 / B as the layer machine sees them. */
  key(k: LayerKey): void {
    const next = nextLayer(this.layer, k);
    this.screens.opening(next);
    this.setLayer(next);
  }

  setLayer(layer: Layer): void {
    const ctx = this.ctx;
    const before = this.layer;
    this.layer = layer;
    this.screens.show(layer, before);
    this.panel.show(layer === "panel");
    this.picker.show(layer === "pick");
    this.root.classList.toggle("has-panel", layer === "panel");
    // Under the pause menu, its settings, the team menu and the game's brief the HUD steps back: the frame is the world's alone (css/pause.css).
    this.root.classList.toggle("has-screen", layer === "pause" || layer === "settings" || layer === "team" || layer === "brief");
    document.body.classList.toggle("ui-cursor", layer !== "none");
    if (isPausedLayer(layer) !== ctx.paused) ctx.setPaused(isPausedLayer(layer));
    ctx.setControlsEnabled(false);
    this.controlsDue = controlsOn(layer);
    if (before !== "none" && layer === "none") {
      (document.activeElement as HTMLElement | null)?.blur();
      document.getElementById("view")?.focus({ preventScroll: true });
    }
  }

  update(ctx: ClientContext, frame: FrameInfo): void {
    const input = ctx.input;
    if (input.pressed("pause")) this.key("pause");
    // (The sandbox's panel is its match's operator's — a guest of a server has it only while the server's cheats are
    // on, its tools taken of its own soldier there: server/policy.ts — and no part of a mode without the sandbox's
    // tools: docs/plan D22.)
    const mine = !ctx.guest || ctx.admin?.cheats === true;
    if (this.handle.update(mine && !this.viewer && toolsOn(ctx.sim.state), this.layer) && input.pressed("panel")) this.key("panel");
    // The team menu (CS's M): where the player may ask its server to be elsewhere — not in a replay.
    if (input.pressed("teamMenu") && ctx.team && !this.viewer) this.key("team");
    // The match's end, as the page's session reads it: its way on has the pointer until play goes on (or a menu opens).
    // The session's join screen is over the match (its server's link is lost): whatever menu was up here steps away.
    if (ctx.host?.screen === "failed" && this.layer !== "none") this.setLayer("none");
    const over = ctx.host?.menu === true && ctx.host.screen === "results";
    if (over && this.layer === "none") this.setLayer("results");
    else if (!over && this.layer === "results") this.setLayer("none");
    if (input.pressed("radar") && this.layer === "none") this.radar.cycleZoom();
    // Chat (CS's: I to everyone, U to the side) while no menu is up; a menu that comes up lets the line go.
    if (this.chat) {
      if (this.layer !== "none") this.chat.cancel();
      else if (this.chat.mode === null && input.pressed("chatAll")) this.chat.open("all");
      else if (this.chat.mode === null && input.pressed("chatTeam")) this.chat.open("team");
      this.chat.update(frame.realDt);
    }
    // The kit's screens hear their devices, and ease the hold of the frame behind them (real time: a pause stops the clock).
    this.screens.update(input, frame.realDt);
    // The viewer's bar has the keys and the buttons while no menu is up.
    this.viewer?.update(input, frame.realDt, this.layer === "none");
    // Behind a result at the centre the frame is held too: the HUD steps back but for the mode's own bar and banner
    // (css/pause.css; a result that is a caption under the scene holds nothing — known once its banner is up).
    const result = this.layer === "results" && this.screens.holds(this.layer);
    if (result !== this.resultHeld) {
      this.resultHeld = result;
      this.root.classList.toggle("has-result", result);
    }
    if (this.layer === "panel" || this.layer === "pick") this.padMenu(ctx);
    const dt = ctx.paused ? 0 : frame.realDt;
    this.played += dt;
    this.channel.update(dt);
    this.hud.keysVisible = this.played < KEYS_FADE_AFTER;
    const status = statusBeyond(sandboxStatus(ctx.settings), this.modeStatus(ctx.sim.state.mode.id));
    this.hud.status = [...(this.statusMoves ? status.filter((l) => !isMoonLabel(l)) : status), ...this.controlStatus(ctx)];
    this.scoreboard.show(input.isDown("scoreboard") && !isPausedLayer(this.layer));
    const solid = this.events.solid;
    const marker = this.events.takeMarker();
    if (marker) this.crosshair.hit(marker, ctx.settings.hitFlash, solid);
    // Timers run here, on the step's real time (the harness's stepped frames draw only once).
    this.radar.tick(frame.realDt);
    this.groundTip.tick(frame.realDt);
    this.debug.record(frame.realDt);
    this.gpu.update(frame.realDt, ctx.settings.showStats);
    const me = ownSoldier(ctx.sim, ctx.localId);
    this.handsUp.update(me, input.pressed("handsUp"), frame.realDt);
    this.crosshair.setLook(ctx.settings.crosshairStyle, ctx.settings.crosshairColor, ctx.settings.crosshairSize);
    if (me) {
      this.callout.watch(me);
      const dist = Math.hypot(frame.aim.x - me.x, frame.aim.y - me.y);
      const cone = seatedCone(ctx.sim, me) ?? spreadCone(me);
      const view = ctx.camera.view();
      // An unscoped gun with a hip spread (a sniper) rings the whole of its spread at the pointer (never from a seat).
      const up = ownItemUp(ctx.sim, me);
      const hip = up !== null && showsHipRing(aimedOf(ITEMS.get(up.def), up)?.spread, me.scope);
      this.crosshair.tick(frame.realDt, spreadPixels(cone, dist, view, this.viewH, AIM_HEIGHT), hipRingPixels(hip, cone, dist, view, this.viewH, AIM_HEIGHT));
    }
    if (this.controlsDue) {
      this.controlsDue = false;
      ctx.setControlsEnabled(true);
    }
  }

  draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists): void {
    const me = ownSoldier(ctx.sim, ctx.localId);
    if (this.viewer && this.free !== !me) this.root.classList.toggle("is-free", (this.free = !me));
    const freeCamera = ctx.watch ? ctx.localId < 0 : ctx.deadWatch?.now.free === true && !me?.alive;
    this.spectatorCursor.place(ctx.input.mouseX, ctx.input.mouseY, freeCamera && ctx.input.mouseInside && !ctx.paused && !this.menuOpen && ctx.controlsLive !== false);
    const hold = this.screens.hold;
    if (hold > 0) out.post.hold = Math.max(out.post.hold ?? 0, hold);
    // Measure the view before this frame's writes: a size read after them forces a style recalc.
    const w = ctx.input.viewWidth;
    const h = ctx.input.viewHeight;
    this.viewH = h;
    const proj = this.projector(ctx, w, h);
    const vitals = this.events.vitals;
    // A flashbang's whiteout hides what the HUD pins to the world with the world itself (its panels stay).
    const glare = glareFade(me ? blindness(me) : 0);
    const tipOn = this.layer === "none" && ctx.controlsLive !== false && !ctx.paused && glare > 0.1 && this.chat?.mode == null
      && scopeShows(out.post, ctx.input.mouseX / w, ctx.input.mouseY / h, ctx.aspect());
    this.groundTip.render(ctx, tipOn);
    const st = ctx.sim.state;
    // The mode's bar and banner (the sandbox has none); while its banner is up, the centre is its. What it may show
    // of the world is what the local eye sees and has seen.
    const hud = modeHudOf(st.mode.id);
    this.seen.update(ctx.sim, ctx.visibility, hud.remembers, me?.alive ? me : null);
    const mode = hud.model(st, ctx.localId, this.seen);
    this.mode.render(mode);
    this.stealth.render(mode);
    // Its marks in the world: over the guards the local eye sees, on the job's thing, where a lesson is done.
    const marks = !!mode?.watch?.length || !!mode?.objective?.marker || !!mode?.lesson?.marker;
    this.watch.render(marks ? mode : null, marks ? this.watchFrames.of(ctx, frame, me, proj, w, h, glare) : IDLE_WATCH);
    const banner = !!mode?.banner;
    // (One who watches with no soldier of its own — a server's watcher, a late joiner — has no vitals, arms or keys of
    // play to show: the spectator's bar is its HUD; the radar and the mode's bar stay.)
    this.hud.root.classList.toggle("is-bodiless", me === undefined && ctx.localId < 0);
    if (me) {
      // Manning a gun, the arms block is the gun's (ui/seat-hud.ts).
      const live = seatedHud(ctx.sim, me, hudModel(me, ctx.sim.rules), ctx.sim.rules);
      if (live.alive) this.lastAlive = live;
      // Hurt (and down) when the enemy's round lands, not on the sim's instant bullet.
      const model = shownVitals(heldWhileDown(live, this.lastAlive), me, vitals);
      const up = model.alive;
      // How long the mode keeps it down (null: until the mode brings it back — the next round: there is no dial to
      // run and no key to press, and what the dead do meanwhile is the rule's to show: client/systems/spectate.ts).
      const delay = up || banner ? null : respawnDelayOf(ctx.sim, me);
      this.hud.render(model, {
        hint: me.alive ? this.handsUp.text || planHint(ctx.sim, me) || this.pickupHint(ctx, me) || deployHint(ctx.sim, me) || kitHint(ctx.sim, me) : "",
        hintFade: glare,
        respawn: delay === null ? null : respawnModel(me, delay, modeHurries(ctx.sim.state.mode.id)),
        killer: delay === null ? null : killedBy(me, (id) => this.whoIs(ctx, id)),
      });
      this.channel.render(me, frame.alpha);
      this.statuses.render(statusChips(me));
      this.hull.render(vehicleHullModel(ctx.sim, me));
      this.worn.render(me.alive ? wornChips(me) : []);
      this.armour.render(armourHud(me, ctx.sim.state.tick));
      const at = this.crosshairAt(ctx, frame, proj, cursorAimHeight(aimedItem(ctx.sim, me)), me);
      // Flying a drone, its feed's HUD is the screen's (ui/drone-feed.ts): the soldier's crosshair and arms give way.
      const feed = this.menuOpen ? null : droneFeedModel(ctx.sim, feedOf(), ctx.localId, ctx.camera, ctx.aspect(), w, h, frame.interp, frame.alpha);
      this.droneFeed.render(feed, w, h, frame.time, feedCutOf() > 0.15);
      // Aimed at a drone overhead: a ring round it (client/air-aim.ts).
      const air = up && !this.menuOpen ? (ctx.airAim ?? null) : null;
      this.airLock.render(air ? proj.toScreen(air.x, air.y, air.z) : null, air ? Math.hypot(air.x - me.x, air.y - me.y, air.z - 1.2) : 0);
      this.root.classList.toggle("is-feed", feed !== null && feed.up > 0.5);
      const visible = up && !model.scoped && !ctx.paused && !this.menuOpen && at !== null && !(feed && feed.up > 0.5);
      this.crosshair.place(at?.x ?? 0, at?.y ?? 0, visible);
      // (A match played without a radar shows none: its rule, sim/state.ts `radar`.)
      this.radar.root.hidden = !ctx.sim.rules.radar;
      if (ctx.sim.rules.radar) this.drawRadar(ctx, frame, me, out);
      // Manning a mortar: its targeting view over the world (ui/targeting-model.ts).
      const tg = this.menuOpen ? null : targetingModel(ctx.sim, me, ctx.camera, ctx.aspect(), w, h, at ?? { x: w / 2, y: h / 2 }, this.targeting.shells);
      this.targeting.render(tg, w, h, frame.time);
    } else {
      this.crosshair.place(0, 0, false);
      this.hull.render(null);
      this.targeting.render(null, w, h, 0);
      this.droneFeed.render(null, w, h, 0);
      this.airLock.render(null, 0);
    }
    // What the server said to everyone (its console's say, what it did to the match): a line of the feed each.
    const admin = ctx.admin;
    if (admin && admin !== this.saidBy) [this.saidBy, this.saidSeen] = [admin, 0];
    if (admin && admin.saidCount !== this.saidSeen) {
      for (const text of admin.since(this.saidSeen)) this.events.say(text);
      this.saidSeen = admin.saidCount;
    }
    this.feed.render(this.events.feed, (t) => teamCss(st, t));
    this.scoreboard.render(st, ctx.localId, mode ? `${mode.title} · ${mode.goal}` : null, ctx.latency);
    // Friends' tags where the eye sees them (the local player's side: sim/teams/teams.ts); an enemy has none (ui/floaters.ts `tagOver`)
    // — but under the sandbox's debug view (its operator's, in a mode that has the tools), and for a watcher with no body.
    const friend = (s: KnownSoldier): boolean => me !== undefined && friendly(st, me, s);
    // (Allies' tags are the match's rule: `nameTags`, on unless its host says otherwise.)
    const tagged = (s: KnownSoldier): boolean => friend(s) && ctx.sim.rules.nameTags;
    const foes = me === undefined || (ctx.settings.showFoeTags && !ctx.guest && toolsOn(st));
    // Scoped, what the black hides stays hidden: a tag or number shows only through the circle or the line of fire.
    const aspect = ctx.aspect();
    const seen = (x: number, y: number): boolean => {
      const p = ctx.camera.worldToScreen(x, y, aspect, AIM_HEIGHT);
      return scopeShows(out.post, p.x, p.y, aspect);
    };
    this.floaters.renderTags(
      ctx.sim.state.soldiers,
      (s) => tagOver({ own: s.id === ctx.localId, friend: tagged(s), foes, seen: () => ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id) }),
      (s) => frame.interp.pose(s.id, s.x, s.y, 0, s.aim, frame.alpha, this.tagPose),
      proj,
      (s, p) => (seen(p.x, p.y) ? this.smokeVeil(ctx, friend(s), p.x, p.y) * glare : 0),
      vitals,
      (s) => teamCss(st, s.team),
    );
    this.floaters.renderNumbers(this.events.numbers, ctx.settings.damageNumbers, proj, (n) => seen(n.x, n.y), glare);
    if (this.layer === "pick") this.picker.frame(ctx, frame, w, h);
    this.drawDebug(ctx, frame, out, me, w, h);
  }

  /** Take control of soldier `id` (enemy or ally; the player's own: back to it) and close whatever was open. */
  private take(id: number): void {
    this.ctx.takeControl?.(id);
    this.setLayer("none");
  }

  /**
   * What the mode in play raises on the status line by itself — its own rules, hour and moon (a heist's counted
   * ammunition and dark moon): not the sandbox's doing, so not said there. Nothing for the modes with no rule of
   * their own on that line.
   */
  private modeStatus(mode: string): readonly string[] {
    if (mode !== this.statusFor) {
      this.statusFor = mode;
      this.statusOwn = sandboxStatus(startingSettings(mode, {}));
      this.statusMoves = modeById(mode).env?.moves === true;
    }
    return this.statusOwn;
  }

  private statusFor = "";
  private statusOwn: readonly string[] = [];
  /** The mode in play moves the moon itself (Nightfall): no moon label is the sandbox's. */
  private statusMoves = false;

  /** "As Viper" in the sandbox status while the player controls a soldier not its own. */
  private controlStatus(ctx: ClientContext): string[] {
    // (Watched, nobody is anybody: the bar says whom the camera follows.)
    if (this.viewer) return [];
    const home = ctx.homeId ?? ctx.localId;
    const now = home === ctx.localId ? undefined : ownSoldier(ctx.sim, ctx.localId);
    return now ? [`As ${now.name}`] : [];
  }

  dispose(): void {
    this.channel.dispose();
    this.callout.dispose();
    this.words.dispose();
    this.offReset();
    this.offKeys();
    this.watch.dispose();
    this.stealth.dispose();
    window.removeEventListener("keydown", this.onKey);
    this.chat?.dispose();
    window.removeEventListener("blur", this.onBlur);
    this.screens.dispose();
    this.viewer?.dispose();
    this.gpu.dispose();
    this.targeting.dispose();
    this.droneFeed.dispose();
    this.airLock.dispose();
    document.body.classList.remove("ui-cursor", "ui-watching");
    this.root.replaceChildren();
    this.root.classList.remove("is-live", "has-panel", "has-screen", "has-result", "is-watching", "is-free");
  }

  /** World → CSS px on a w × h view (null well off screen). */
  projector(ctx: ClientContext, w: number, h: number): Projector {
    const aspect = ctx.aspect();
    return {
      toScreen: (x, y, z) => {
        const p = ctx.camera.worldToScreen(x, y, aspect, z);
        const sx = p.x * w;
        const sy = p.y * h;
        if (sx < -SCREEN_MARGIN || sy < -SCREEN_MARGIN || sx > w + SCREEN_MARGIN || sy > h + SCREEN_MARGIN) return null;
        return { x: sx, y: sy };
      },
    };
  }

  /**
   * How plainly a soldier at (x, y) shows through smoke, as its tag and blip do (client/smoke-veil.ts):
   * a friend (`friend`) always; anyone else fades with its body and is gone once only a ghost of it shows.
   */
  private smokeVeil(ctx: ClientContext, friend: boolean, x: number, y: number): number {
    const clouds = ctx.sim.world.sightBlockers();
    // Eyes that see heat (thermal: client/visibility.ts) see through it.
    if (clouds.length === 0 || ctx.visibility.heat) return 1;
    const me = ownSoldier(ctx.sim, ctx.localId);
    return tagVeil(clouds, friend, x, y, { cam: ctx.camera.view(), ground: ctx.sim.map, eye: me ?? undefined });
  }

  /** A body's name, team and its colour for the respawn prompt. */
  private whoIs(ctx: ClientContext, id: number): { name: string; team: TeamId | -1; color: string | null } | null {
    const name = this.events.nameOf(id);
    // (Off the roster: whoever killed the player need not be a body its state holds.)
    const team = this.events.teamOf(id);
    return name === null ? null : { name, team, color: teamCss(ctx.sim.state, team) };
  }

  /** The sandbox's restart, in place (the panel's "Restart the yard"): the sim goes back to its first tick, its roster and rules as they are. */
  private restart(): void {
    this.setLayer("none");
    this.ctx.restart();
    this.played = 0;
  }

  /** The match again (the pause menu's Restart, the results' Play again): a new one in its place, through the page's session — in place where there is none. */
  private restartMatch(): void {
    const host = this.ctx.host;
    if (!host) return this.restart();
    this.setLayer("none");
    host.restart();
  }

  /**
   * The radar: enemies only while the team sees them (the sim's team sight, or the local eye on this screen), then
   * where they were last seen; washed out by a flashbang's whiteout as the world is.
   */
  private drawRadar(ctx: ClientContext, frame: FrameInfo, me: KnownSoldier, out: DrawLists): void {
    const eye = frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, this.pose);
    const st = ctx.sim.state;
    const glare = blindness(me);
    const aspect = ctx.aspect();
    const scale = sightScale(glare);
    const contacts = this.contacts.update({
      soldiers: st.soldiers,
      localId: me.id,
      friendly: (s) => friendly(st, me, s),
      now: st.time,
      sighting: (id) => sightingOf(st, me.team, id),
      mine: (s) => this.seesOnScreen(ctx, me, s, aspect, scale, out),
      vitals: this.events.vitals,
      // (Behind a server: whoever is out of sight is out of the state, and keeps its last-seen mark.)
      absent: absentRows(st.roster, st.soldiers, this.absent),
    });
    this.radar.update({
      x: eye.x,
      y: eye.y,
      aim: eye.angle,
      team: me.team,
      friends: contacts.friends,
      enemies: contacts.enemies,
      ghosts: contacts.ghosts,
      pings: ctx.sim.rules.soundPings ? this.events.pings : [],
      smokes: ctx.visibility.heat ? [] : ctx.sim.world.sightBlockers(),
      fog: ctx.visibility.enabled,
      sight: eyeSight(ctx.sim.rules),
      eyeZ: ctx.visibility.eyeZ,
      glare,
      darkGlare: ctx.settings.reduceFlashes,
      // The team's pings (client/systems/pings.ts): the world markers' list.
      marks: shownPings(),
    });
  }

  /**
   * The local eye sees enemy `s` on this screen now: where the camera looks (a wide window, a scope's push, a
   * lookout — not the sim's 16:9 view), shrunk by a whiteout as the sim shrinks anyone's (`scale`: sightScale),
   * not behind the scope's black, and drawn by the fog of war (eye to eye, not lost in smoke).
   */
  private seesOnScreen(ctx: ClientContext, me: KnownSoldier, s: KnownSoldier, aspect: number, scale: number, out: DrawLists): boolean {
    if (scale <= 0) return false;
    const p = ctx.camera.worldToScreen(s.x, s.y, aspect, AIM_HEIGHT);
    const half = 0.5 * scale;
    if (Math.abs(p.x - 0.5) > half || Math.abs(p.y - 0.5) > half || !scopeShows(out.post, p.x, p.y, aspect)) return false;
    if(!ctx.visibility.enabled&&!radarLineClear(ctx.sim.map,ctx.visibility.heat?[]:ctx.sim.world.sightBlockers(),me,s))return false;
    return ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id) && this.smokeVeil(ctx, friendly(ctx.sim.state, me, s), s.x, s.y) > 0;
  }

  private drawDebug(ctx: ClientContext, frame: FrameInfo, out: DrawLists, me: KnownSoldier | undefined, w: number, h: number): void {
    const s = ctx.settings;
    const flags = this.debugFlags;
    flags.hitboxes = s.showHitboxes;
    flags.rays = s.showBulletRays;
    flags.occlusion = s.showOcclusion;
    flags.stats = s.showStats;
    if (!flags.hitboxes && !flags.rays && !flags.occlusion && !flags.stats) {
      this.debug.idle();
      return;
    }
    const aspect = ctx.aspect();
    const eye = me ? frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, this.pose) : null;
    const smokes = flags.occlusion ? ctx.sim.world.sightBlockers().map((c) => smokeDisc(c)).filter((d) => d !== null) : [];
    this.debug.render({
      flags,
      state: ctx.sim.state,
      // The match's bodies through the debug channel, where the game has one; else those the client's state holds.
      bodies: flags.hitboxes ? (ctx.debug?.bodies() ?? bodiesOf(ctx.sim.state.soldiers)) : NO_BODIES,
      map: ctx.sim.map,
      rays: this.events.rays,
      rayLife: RAY_LIFE,
      eye: eye ? { x: eye.x, y: eye.y, z: ctx.visibility.eyeZ } : null,
      sight: eyeSight(ctx.sim.rules),
      smokes,
      lights: out.lights.requests,
      stats: ctx.stats,
      gpu: this.gpu.state,
      quality: ctx.settings.graphicsQuality,
      project: (x, y, z) => {
        const p = ctx.camera.worldToScreen(x, y, aspect, z);
        return { x: p.x * w, y: p.y * h };
      },
      width: w,
      height: h,
    });
  }

  /**
   * On the mouse (no lag), or over the stick's aim point at the height it aims at (client/aim.ts: a grenade's is the
   * floor). A hit's punch moves it where the next round goes — the aim point turned round the soldier — and it eases
   * back with the punch (client/shown-punch.ts).
   */
  private crosshairAt(ctx: ClientContext, frame: FrameInfo, proj: Projector, height: number, me: KnownSoldier): Point | null {
    const input = ctx.input;
    // (Watched, the crosshair is where whoever is followed aimed: the pointer is the viewer's own.)
    const at = input.mouseInside && !this.viewer ? { x: input.mouseX, y: input.mouseY } : proj.toScreen(frame.aim.x, frame.aim.y, height);
    const punch = livePunch(me.id);
    if (!at || punch === 0) return at;
    const body = frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, this.pose);
    const turned = punchedPoint(body.x, body.y, frame.aim.x, frame.aim.y, punch, this.punched);
    const from = proj.toScreen(frame.aim.x, frame.aim.y, height);
    const to = proj.toScreen(turned.x, turned.y, height);
    if (from && to) {
      at.x += to.x - from.x;
      at.y += to.y - from.y;
    }
    return at;
  }

  /**
   * "[E] Pick up Longshot" when E would take a weapon — "[E] Replace AK-47 with Longshot" when its slot is full (E
   * swaps them; with the slot empty, walking over it picks it up) —: the sim's own rule for what E reaches (sim/world/interact.ts);
   * "[E] Man the M2" near a gun it may man, how to leave it while it mans one (ui/seat-hud.ts).
   */
  private pickupHint(ctx: ClientContext, me: OwnSoldier): string {
    const e = me.seat >= 0 ? null : interactable(ctx.sim, me);
    // A drone flown, a station's table or a drone lying switched off in reach (ui/drone-hints.ts).
    const drone = droneHint(ctx.sim, me, e);
    if (drone) return drone;
    const seat = seatHint(ctx.sim, me, e);
    if (seat) return seat;
    // Cuffs carried and an enemy in reach to put them on (ui/cuff-hints.ts): E's first business (sim/pickup.ts); a friend's to take off.
    const cuffs = me.seat >= 0 ? "" : cuffHint(ctx.sim, me) || freeHint(ctx.sim, me, e);
    if (cuffs) return cuffs;
    // A door or a switch in reach (ui/fixture-hints.ts).
    const fixture = fixtureHint(ctx.sim, me, e);
    if (fixture) return fixture;
    // The heist's safe and loot (ui/heist-hints.ts).
    const heist = heistHint(ctx.sim, me, e);
    if (heist) return heist;
    // Strike's bomb (ui/bomb-model.ts): plant it, defuse it, pick it up.
    const bomb = bombHint(ctx.sim, me, e);
    if (bomb) return bomb;
    // A building in reach (ui/build-hints.ts): a site to help with, one to take down, a lamp's switch.
    const building = buildingHint(ctx.sim, me, e);
    if (building) return building;
    return e?.kind === PICKUP.id ? pickupText(me, (e as Known<PickupEntity>).item.def) : "";
  }

  /** A gamepad in a menu: d-pad moves, A presses, B backs out. */
  private padMenu(ctx: ClientContext): void {
    const input = ctx.input;
    if (input.pressed("menuBack")) {
      this.key("back");
      return;
    }
    const screen = this.layerRoot();
    if (!screen) return;
    if (input.pressed("menuUp")) moveFocus(screen, -1);
    if (input.pressed("menuDown")) moveFocus(screen, 1);
    const active = document.activeElement as HTMLElement | null;
    if (!active || !screen.contains(active)) return;
    if (input.pressed("menuLeft")) nudge(active, -1);
    if (input.pressed("menuRight")) nudge(active, 1);
    if (input.pressed("menuAccept")) active.click();
  }

  /** The layer's root, for the two that walk the DOM's own focus (the kit's screens keep theirs in a model). */
  private layerRoot(): HTMLElement | null {
    if (this.layer === "panel") return this.panel.root;
    if (this.layer === "pick") return this.picker.root;
    return null;
  }

  /**
   * Leaving the window (alt-tab) pauses a match played alone in a window that fills the screen; a framed window, or a
   * match on a server, goes on in view (ui/layers.ts `layerOnBlur`).
   */
  private onBlur = (): void => {
    const layer = layerOnBlur(this.layer, { remote: this.ctx.remote === true, filled: this.fillsScreen() });
    if (layer !== this.layer) this.setLayer(layer);
  };

  /** The window fills the screen: the desktop app says its mode (fullscreen, borderless); a browser's page is asked itself. */
  private fillsScreen(): boolean {
    if (this.profile.get("video.window") !== "windowed") return true;
    return document.fullscreenElement !== null || (window.innerWidth >= window.screen.width && window.innerHeight >= window.screen.height);
  }

  /**
   * Keyboard in the sandbox panel and the picker (Input cancels the browser's own handling of these keys): ↑ ↓ move
   * through the items (W S stay the player's: the world runs on behind the drawer), ← → move a slider or a choice,
   * Space presses. (The kit's screens hear their own keys: ui/kit/nav.ts.)
   */
  private onKey = (e: KeyboardEvent): void => {
    const screen = this.layerRoot();
    if (!screen) return;
    const active = document.activeElement as HTMLElement | null;
    const inside = !!active && screen.contains(active);
    if (e.code === "Space" && inside && active!.matches("button, input[type=checkbox]")) {
      e.preventDefault();
      if (!e.repeat) active!.click();
      return;
    }
    const side = e.code === "ArrowLeft" ? -1 : e.code === "ArrowRight" ? 1 : 0;
    if (side !== 0 && inside) {
      if (nudge(active!, side)) e.preventDefault();
      return;
    }
    const up = e.code === "ArrowUp";
    const down = e.code === "ArrowDown";
    if (!up && !down) return;
    e.preventDefault();
    moveFocus(screen, up ? -1 : 1);
  };
}
