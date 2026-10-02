/**
 * The page's session (docs/plan/milestones/shell.md SH.3): it owns what
 * outlives a match — the renderer and its programs, the input devices, the
 * audio engine — and runs one world at a time on them: a match that is
 * played, or the main menu's backdrop (a match nobody plays). Its state
 * machine (machine.ts) says which screen shows, which world runs and who has
 * the input; this carries out what the machine decides:
 *
 * - **a world is opened** behind the curtain: the input is taken, the world's
 *   sound turned down, the curtain comes down; then the game that ran is
 *   ended (`Game.dispose`: nothing of it is drawn or heard again) and the new
 *   one built on the same renderer — no page load, no program rebuilt — and
 *   drawn under the curtain until a frame of it is whole;
 * - **it is shown**: once the GPU has really drawn that frame (`FencePort`: a
 *   driver that finishes a program at its first draw does it under the
 *   curtain), the curtain lifts and the scene comes up out of black (the menu
 *   comes in over its backdrop) — its clock held until then, so nothing of a
 *   match happens unseen;
 * - **while a match runs** it watches it once a frame: paused or not, over or
 *   not — which is all the machine needs to know of a match.
 *
 * The page's first world opens under the page's own loading screen instead
 * of the curtain (`boot`): the main menu's backdrop, or — when the page's
 * address names a match — that match, with the menu a way back from it. On the shot harness's page (`manual`) nothing
 * waits and nothing moves: a world is opened, drawn and shown in one call.
 *
 * A match asks for what only the session can do through `MatchHost`
 * (client/system.ts): itself again, another mode or map, the way back to the
 * menu. The menu asks for a match through `play` — and for another scene
 * behind itself through `restage`: the backdrop's match ends and one on
 * another stage is made on the same renderer, the menu staying up, behind
 * the dip to black a camera's cut goes through.
 *
 * **A server elsewhere** (docs/plan M8a) is joined through `join` — the one
 * way in, whoever asks: the menu's Join, the page's address
 * (`?join=ws://host:port`), the console. The server is asked for its match
 * (client/join/join.ts) while whatever ran goes on behind the join screen;
 * once it has answered, its match is opened as any other is — the same game,
 * on the driver the join hands over — and the server is told the client is
 * ready as the match shows (`Game.enter`). If it does not answer, refuses, or
 * its link is lost while the match loads or is played, the join screen says
 * why, with the ways on: again, or the menu. `leave` is the way out of a
 * server's match as of any (the game's end closes its link). Where the
 * server's match has sides, the player is asked which to play for as the
 * match shows (the team pick: client/session/pick.ts), and is at the controls
 * once seated.
 *
 * **A game this page hosts** (docs/plan D2, M9; client/join/host.ts) is a
 * server's match all the same: the session first has it hosted — the desktop
 * app starts its server — then joins it on this machine's own address as its
 * host, and stops it when the match is left. A guest of such a game whose
 * host ended it is back at its menu, and told so (`SessionOptions.notice`).
 */
import type { AudioCore } from "../../audio/engine";
import type { Renderer } from "../../render/renderer";
import type { FadeCut } from "../fade";
import { Game } from "../game";
import type { GameInput, GameOptions, StepTimer } from "../game-options";
import type { SettingsHost } from "../config/host";
import { serverUrl, shownAddress } from "../../net/address";
import { hostFailure, NO_HOST, ownAddress, type Hosted, type HostPort, type HostRequest } from "../join/host";
import type { JoinFailure, JoinHearers, JoinRequest, JoinedMatch, Joining } from "../join/join";
import type { MatchChange, MatchHost } from "../system";
import { initialSession, inputOf, reduce, type Screen, type SessionEffect, type SessionEvent, type SessionState } from "./machine";
import { SidePick, type PickView } from "./pick";
import { changedSpec, joinedSpec, matchLabel, restartSpec, specOf, type MatchPlan, type MatchSpec, type WorldLabel } from "./spec";

/** The input devices, as the session needs them: the game's, and a switch (nobody has the input while a world is made). */
export interface SessionInput extends GameInput {
  enabled: boolean;
}

/** The menu over a backdrop, for as long as a backdrop runs behind it (it ends with the last of them: a match takes their place). */
export interface MenuHandle {
  /** The menu comes in (its backdrop has drawn). */
  enter(): void;
  /** The menu goes (a match is starting): its parts leave, its devices are let go. */
  leave(): void;
  /**
   * Its backdrop's match is about to end for one on another stage (`Session.restage`): the menu stays up, with no
   * world behind it, until `stage` hands it the next. Absent (with `stage`): a menu that stands on one stage.
   */
  unstage?(): void;
  /** The match that runs behind the menu from now on. */
  stage?(game: Game): void;
}

/** The main menu, as the session opens it (ui/shell/open.ts). */
export interface MenuPort {
  /** The options of the match behind the menu: its own stage's — or stage `stage`'s (a map's id: client/looks/backdrops.ts `STAGES`). */
  backdrop(stage?: string): GameOptions;
  /**
   * Open the menu on its backdrop's game; `play` is how it starts a match, `restage` how it asks for another stage
   * behind itself (false: not now).
   */
  open(game: Game, play: (plan: MatchPlan) => void, restage?: (stage: string) => boolean): MenuHandle;
}

/** The curtain between two worlds (ui/shell/curtain.ts). */
export interface CurtainPort {
  /** Come down over whatever shows, saying what is being made; `done` once nothing shows through (at once on a still page). */
  close(label: WorldLabel, done: () => void): void;
  /** Lift, once it has been down its least time: the world behind is ready. `then`: as it starts to lift. */
  open(then: () => void): void;
}

/**
 * What the join screen says (ui/shell/join-screen.ts): a server is being asked, or why its match is not there, with
 * the ways on — or, its match shown, which side the player is to play for (the team pick: client/session/pick.ts).
 */
export type JoinView =
  | { readonly kind: "connecting"; readonly address: string; cancel(): void }
  /** A game this page hosts is being started (client/join/host.ts). */
  | { readonly kind: "starting"; cancel(): void }
  | { readonly kind: "failed"; readonly address: string; readonly failure: JoinFailure; retry(): void; readonly leave: (() => void) | null; /** The game was this page's own to host. */ readonly hosting?: boolean }
  | PickView;

/** How the session joins a server elsewhere, and says how that goes (ui/shell/join-port.ts: the page's; a test's own). */
export interface JoinPort {
  /** Ask the server for its match (client/join/join.ts `joinServer`). */
  join(request: JoinRequest, hear: JoinHearers): Joining;
  /** The screen over the page while a server is asked, and when that failed; null: it goes. */
  show(view: JoinView | null): void;
  /** How a game is hosted, where this page can host one (client/join/host.ts); absent: it cannot. */
  readonly host?: HostPort;
}

/** The GPU's own word on what it was asked to draw (render/frame-fence.ts). */
export interface FencePort {
  /** Everything asked of it until now. */
  mark(): void;
  /** Has it drawn all of that? */
  readonly passed: boolean;
}

/** How far the world being made has come: what the curtain prints while it waits. */
export interface LoadProgress {
  /** What is being done: "Building the level", "Preparing shaders 12/31", "Drawing the first frame". */
  readonly step: string;
  /** 0..1. */
  readonly fraction: number;
  /** The program being built now ("": none). */
  readonly detail: string;
  /** What is waited for is the shaders, prepared for the first time on this machine: the loading state says so. */
  readonly first?: boolean;
}

export interface SessionOptions {
  /** Are the shaders being prepared for the first time on this machine (client/boot/shader-history.ts)? Absent: not known, not said. */
  readonly firstShaders?: () => boolean;
  readonly renderer: Renderer;
  readonly input: SessionInput;
  /** The page's audio engine: every match plays through it. */
  readonly audio: AudioCore;
  /** The main menu; null: the page has none — it opens the match of its address, and has no menu to go back to. */
  readonly menu: MenuPort | null;
  /**
   * The page opens on its main menu (the gate: ui/shell/gate.ts; default true). False: on the match of its address
   * (`first`), and the menu is the way back from it.
   */
  readonly menuFirst?: boolean;
  /** The match the page opens when it does not open on the menu: its address's options. */
  readonly first: MatchPlan;
  /** How a server elsewhere is joined (absent: this page joins none, and says so when asked). */
  readonly join?: JoinPort;
  readonly curtain: CurtainPort;
  /** The curtain lifts once the GPU has drawn the new world's first frame (none: once the frame is asked for). */
  readonly fence?: FencePort;
  /** The shot harness's page: the clock never runs and nothing animates. */
  readonly manual: boolean;
  /** The page's settings, live (client/config/host.ts): every world is built from them and handed to them. Absent: each game reads the page's storage itself. */
  readonly profile?: SettingsHost;
  /** Times the first game's construction for the boot report. */
  readonly timeline?: StepTimer;
  /** The page stopped for good: the message, and the error it stopped on. */
  onFatal(message: string, cause?: unknown): void;
  /** A world has drawn its first whole frame; `first`: the page's own first (its loading screen goes). */
  onReady?(first: boolean): void;
  /** A game was built and is the world that runs from now on (the page's own parts follow it). */
  onMatch?(game: Game): void;
  /** Something the player is told as it is put back at the menu (a toast): the game it was a guest of went with its host. */
  notice?(what: JoinFailure): void;
  /** How the next frame is asked for (the page's requestAnimationFrame; tests pass their own). */
  readonly raf?: (cb: () => void) => void;
}

/** A match comes up out of black as the curtain lifts. */
export const MATCH_FADE_IN: FadeCut = { from: 1, seconds: 0.9 };
/**
 * The menu's scene on another stage: black at once, held while the stage is made (`STAGE_DARK`: a fade that never
 * clears by itself), then up out of it as a camera's cut comes up (client/backdrop/director.ts `DIRECTOR.cut`, from
 * full black).
 */
export const STAGE_FADE_IN: FadeCut = { from: 1, seconds: 0.6 };
const STAGE_DARK: FadeCut = { from: 1, seconds: Number.POSITIVE_INFINITY };
/** Frames the old scene is drawn dark before the stages are changed: the black is on the screen by then. */
const STAGE_DARK_FRAMES = 2;
/** The world's sound goes down this long (s) as the curtain comes down. */
const SOUND_OUT = 0.3;
/**
 * A world waits at most this many frames for the GPU's word on its first one; then the curtain lifts anyway. Frames,
 * not seconds: a GPU that is really still drawing lets few frames through, and is waited for as long as it takes; a
 * driver whose fence never signals lets them through at their pace, and is given up on in seconds.
 */
export const FENCE_PATIENCE = 600;
/** What the curtain says while the menu's backdrop is made. */
const MENU_LABEL: WorldLabel = { title: "Main menu", note: "Scrim" };
/** What a page that joins no server says when asked to. */
const NO_JOIN: JoinFailure = { kind: "unreachable", title: "Not here", message: "This page cannot join a server." };

/** A server asked for its match: whom, the attempt itself, and the match once it has answered. */
interface Attempt {
  readonly spec: MatchSpec;
  /** Whom to join (a game this page hosts: itself, once it is up — with the word that makes it the host). */
  request: JoinRequest;
  handle: Joining | null;
  match: JoinedMatch | null;
  /** The game is this page's own to host (client/join/host.ts), and — once it is up — what it is given by. */
  readonly hosting: HostRequest | null;
  hosted: Hosted | null;
}

const messageOf = (err: unknown): string => (err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
/** A server's address as it is shown: as a socket takes it without its scheme, or as it was typed when it is none. */
const addressOf = (request: JoinRequest): string => shownAddress(serverUrl(request.address) ?? request.address.trim());

export class Session implements MatchHost {
  private state: SessionState;
  private current: Game | null = null;
  /** The plan of the match that runs, which a restart or a change starts from (null: none yet). */
  private plan: MatchPlan | null = null;
  private handle: MenuHandle | null = null;
  /** No world has been shown yet (the page's loading screen is still up). */
  private first = true;
  /** Raised at each opening: a curtain that closes for an opening since overtaken does nothing. */
  private opening = 0;
  /** The world asked for is built (false while the curtain is still coming down over the one before it). */
  private built = false;
  /** The world whose first frame is asked for and not yet drawn, the fence put after it, the frames waited (null: none waits). */
  private landing: { readonly game: Game; readonly fence: FencePort; frames: number } | null = null;
  /** The menu's backdrop gone dark for another stage (`restage`): the stage asked for, and the frames it has been dark (null: none). */
  private staging: { readonly game: Game; stage: string; frames: number } | null = null;
  /** The world last shown (a world that is made and lost before it shows is not one the player ever saw). */
  private shown: Game | null = null;
  /** The server being joined, or the one whose match runs (null: none). */
  private attempt: Attempt | null = null;
  /** Why the last join failed, or the server's match was lost. */
  private failure: JoinFailure | null = null;
  /** The ready step of the match that shows (the team pick: null before a match has shown), and what it shows now. */
  private pick: SidePick | null = null;
  private pickView: PickView | null = null;
  private booted = false;

  constructor(private readonly o: SessionOptions) {
    this.state = initialSession(o.menu !== null, o.menuFirst === false ? "playing" : "menu");
    o.input.enabled = false;
  }

  /** What is on screen (client/session/machine.ts). */
  get screen(): Screen {
    return this.state.screen;
  }

  /** The page has a main menu to go back to. */
  get menu(): boolean {
    return this.state.menu;
  }

  /** A world has been made (false before `boot`, and when the first could not be built: the error screen is up). */
  get started(): boolean {
    return this.current !== null;
  }

  /** The world that runs: the match, or the menu's backdrop. Throws before `boot`. */
  get game(): Game {
    if (!this.current) throw new Error("The session has no game yet");
    return this.current;
  }

  /**
   * Open the page's first world, under the page's own loading screen: the menu's backdrop, or the match of its
   * address — a server's, when the address names one: it is asked first, and its match opened once it has answered.
   */
  boot(): void {
    if (this.current || this.booted) return;
    this.booted = true;
    if (this.state.to !== "menu" && this.o.first.join) return void this.send({ type: "join", spec: specOf(this.o.first) });
    this.build(this.state.to === "menu" ? null : specOf(this.o.first));
  }

  /**
   * A match in the place of whatever runs (the menu's Start) — a server's, when the plan says whom to join, or what
   * to host. False, and nothing changes, where the screen has no use for it (machine.ts: a world is being made, a
   * server is being asked): so it is with `join`, `restart`, `change` and `leave` — whoever must say so asks (the
   * console).
   */
  play(plan: MatchPlan): boolean {
    return this.send({ type: plan.join || plan.hosting ? "join" : "play", spec: specOf(plan) });
  }

  /**
   * Join a server elsewhere, in the place of whatever runs: the one way in (see the header) — the menu's Join, the
   * page's address, the console's `connect` (an address alone: as the player the page remembers). `leave` is the way
   * out; `disconnect`, the same for whoever must not leave a match that is the page's own.
   */
  join(request: JoinRequest | string): boolean {
    return this.play({ join: typeof request === "string" ? { address: request } : request });
  }

  /** Leave the server the page is on — asked, failed, or its match played — for the menu; nothing when it is on none. */
  disconnect(): boolean {
    return this.attempt !== null && this.leave();
  }

  /** The address of the server being asked for its match, as it is shown (null: none is). */
  get connecting(): string | null {
    return this.state.screen === "connecting" && this.attempt ? addressOf(this.attempt.request) : null;
  }

  /** The address of the server that is being asked, whose match runs, or that failed, as it is shown (null: the page is on no server). */
  get server(): string | null {
    return this.attempt ? addressOf(this.attempt.request) : null;
  }

  /** The game this page hosts, while its match runs: its port and the addresses to give (null: it hosts none). */
  get hosting(): Hosted | null {
    return this.attempt?.match ? this.attempt.hosted : null;
  }

  /** What the player was last told as it was put back at the menu (`SessionOptions.notice`); null: nothing yet. */
  noticed: JoinFailure | null = null;
  /** What it is to be told once the menu is up again (said there, not under the curtain on the way). */
  private telling: JoinFailure | null = null;

  /** Why the server's match is not there, while the failure screen says so (null: no failure shows). */
  get failed(): JoinFailure | null {
    return this.state.screen === "failed" ? this.failure : null;
  }

  /** The team pick, while the player is asked which side to play for (null: nobody is asked). */
  get picking(): PickView | null {
    return this.pickView;
  }

  /** Answer the team pick as its screen would (the debug API, a scenario): side `side` — null: the server's choice. Nothing while nobody is asked. */
  pickSide(side: number | null): void {
    this.pickView?.choose(side);
  }

  /**
   * The match again (the pause menu's Restart, the results' Play again): its roster and settings as they stand.
   * `over`: with these of its options changed, from now on (the console's `record`: recorded, this match and the
   * ones that take its place).
   */
  restart(over?: Partial<MatchPlan>): boolean {
    const game = this.current;
    // (A server's match is its server's to start again.)
    if (!game || !this.plan || game.backdrop || game.remote) return false;
    const teams = game.sim.state.teams.length;
    const bots = Array.from({ length: teams }, (_, t) => game.sim.state.soldiers.filter((s) => s.isBot && !s.summon && s.team === t && s.id !== game.homeId).length);
    const spec = restartSpec(this.plan, { settings: game.settings, bots });
    return this.send({ type: "play", spec: over ? { options: { ...spec.options, ...over }, plan: { ...spec.plan, ...over } } : spec });
  }

  /** The match that runs is a replay being watched (its plan brought one: client/replay-driver.ts): its inputs are the recorded ones. */
  get replaying(): boolean {
    return this.current !== null && !this.current.backdrop && this.plan?.replay !== undefined;
  }

  /** Another mode or map in the match's place (the sandbox panel's pickers). */
  change(to: MatchChange): boolean {
    if (!this.plan || this.current?.backdrop || this.current?.remote) return false;
    let spec: MatchSpec;
    try {
      spec = changedSpec(this.plan, to);
    } catch (err) {
      // A mode or a map the registries do not have: nothing changes (the pickers offer only what they have).
      console.error(`[session] ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
    return this.send({ type: "play", spec });
  }

  /** Back to the main menu (nothing on a page without one). */
  leave(): boolean {
    return this.send({ type: "leave" });
  }

  /**
   * The menu's backdrop on another stage (`stage`: a map's id; the menu asks when the game in focus has its scene on
   * another ground): the match behind the menu ends and that stage's is made on the same renderer — no curtain, the
   * menu staying up. The scene goes black with this frame, as at a camera's cut; the stages are changed once that
   * black frame is on the screen (`STAGE_DARK_FRAMES`: whatever making a match costs is spent in the dark), and the
   * new scene comes up out of black once a frame of it is whole. False, and nothing changes, unless the menu shows
   * over a backdrop; asked again before the change is made, it is the last stage asked for that is made.
   */
  restage(stage: string): boolean {
    const old = this.current;
    if (this.state.screen !== "menu" || !old?.backdrop || !this.o.menu || !this.handle?.stage) return false;
    if (this.o.manual) return this.changeStage(stage);
    if (this.staging?.game === old) {
      this.staging.stage = stage;
      return true;
    }
    old.fade.cut(STAGE_DARK);
    this.staging = { game: old, stage, frames: 0 };
    return true;
  }

  /** The stage is changed now: the backdrop that runs ends, the menu left standing, and `stage`'s is made and handed to it. */
  private changeStage(stage: string): boolean {
    const menu = this.o.menu;
    const handle = this.handle;
    const staging = this.staging;
    const old = this.current;
    this.staging = null;
    if (this.state.screen !== "menu" || !old?.backdrop || !menu || !handle?.stage) {
      // Not now (the menu has gone on: a server is being asked, a match is being made): the scene that went dark
      // for the change comes back as it was.
      if (staging && staging.game === old && !old.disposed) old.fade.cut(STAGE_FADE_IN);
      return false;
    }
    handle.unstage?.();
    const game = this.make({ ...menu.backdrop(stage), backdrop: true });
    if (!game) return false;
    game.onReady = () => this.staged(game);
    handle.stage(game);
    this.o.onMatch?.(game);
    if (this.o.manual) this.drawStill(game, () => this.staged(game));
    else {
      // (Black while it is made and until a frame of it is whole.)
      game.fade.cut(STAGE_DARK);
      game.fade.update(0, game.post);
      game.start();
    }
    return true;
  }

  /** The stage just made has drawn its first whole frame: it comes up out of black behind the menu. */
  private staged(game: Game): void {
    if (game !== this.current || game.disposed) return;
    if (!this.o.manual) game.fade.cut(STAGE_FADE_IN);
    game.fade.update(0, game.post);
  }

  /** The page's renderer lost its context, or stopped some other way outside a frame: the world that runs halts on it. */
  haltOn(err: unknown): void {
    if (this.current && !this.current.disposed) this.current.haltOn(err);
    else this.fatal(messageOf(err), err);
  }

  /** How far the world being made has come (the curtain prints it while it waits). */
  progress(): LoadProgress {
    // (Nothing is made until the curtain is down: the world that still shows runs on under it.)
    if (!this.built) return { step: "Loading", fraction: 0, detail: "" };
    const p = this.o.renderer.buildProgress();
    const level = this.current ? this.current.levelBuilt : 0;
    // (Only what the next screen waits for: programs pre-warming in the background hold nothing up.)
    const waiting = Math.max(0, p.pending);
    if (level < 1) return { step: "Building the level", fraction: level * (waiting > 0 ? 0.5 : 0.9), detail: "" };
    if (waiting > 0) return { step: `Preparing shaders ${p.ready}/${p.ready + waiting}`, fraction: 0.5 + 0.5 * (p.ready / Math.max(1, p.ready + waiting)), detail: p.building, ...(this.o.firstShaders?.() === true ? { first: true } : {}) };
    return { step: "Drawing the first frame", fraction: 1, detail: "" };
  }

  // ----------------------------------------------------------------- machine
  /** Hand the machine an event and carry out what it decides. False: the screen has no use for it — nothing changed. */
  private send(event: SessionEvent<MatchSpec>): boolean {
    const step = reduce(this.state, event);
    if (step.state === this.state) return false;
    this.state = step.state;
    this.o.input.enabled = inputOf(this.state) !== "none";
    for (const effect of step.effects) this.carryOut(effect);
    return true;
  }

  private carryOut(effect: SessionEffect<MatchSpec>): void {
    if (effect.type === "show") return this.show(effect.screen);
    if (effect.type === "connect") return this.connect(effect.spec);
    if (effect.type === "fail") return this.fail();
    if (effect.type === "resume") return this.resume();
    const spec = effect.world === "match" ? effect.spec : null;
    // Another world than the server's that was asked for: that attempt is given up (its game's end closes a link that was joined).
    const joined = this.attempt?.match;
    if (!spec || !joined || spec.options.open !== joined.open) this.drop();
    this.o.join?.show(null);
    const opening = ++this.opening;
    this.built = false;
    // The world that shows goes under the curtain: its sound with it, the menu's parts on their own way out.
    this.handle?.leave();
    this.handle = null;
    // No world has shown yet: the page's own loading screen is still up, and is the curtain.
    if (this.first) return this.build(spec);
    this.o.audio.fade(SOUND_OUT);
    this.o.curtain.close(spec ? matchLabel(spec.options) : MENU_LABEL, () => {
      if (opening === this.opening && this.state.screen === "loading") this.build(spec);
    });
  }

  // ----------------------------------------------------------------- joining
  /** Ask the server of `spec` for its match: the join screen says so, and `joined` or `lost` follows. */
  private connect(spec: MatchSpec): void {
    this.drop();
    const hosting = spec.plan.hosting ?? null;
    // (A game to host is joined on this machine's own address, once it is up.)
    const request: JoinRequest = spec.plan.join ?? { address: ownAddress(hosting?.setup.port ?? 0), own: true };
    const attempt: Attempt = { spec, request, handle: null, match: null, hosting, hosted: null };
    this.attempt = attempt;
    this.failure = null;
    const port = this.o.join;
    if (!port) {
      this.failure = NO_JOIN;
      return void this.send({ type: "lost" });
    }
    if (hosting) return this.host(attempt, hosting, port);
    // (A page still under its own loading screen says it there: `connecting`.)
    if (!this.first) port.show({ kind: "connecting", address: addressOf(request), cancel: () => this.leave() });
    this.ask(attempt, port);
  }

  /**
   * Have the game of `attempt` hosted, then join it as its host: the join screen says it is being started, and
   * `joined` or `lost` follows — the app's own words when it did not come up.
   */
  private host(attempt: Attempt, hosting: HostRequest, port: JoinPort): void {
    const host = port.host;
    if (!host) {
      this.failure = NO_HOST;
      return void this.send({ type: "lost" });
    }
    if (!this.first) port.show({ kind: "starting", cancel: () => this.leave() });
    void host.start(hosting.setup).then((answer) => {
      // (Given up meanwhile: a game that came up all the same has nobody to host it.)
      if (this.attempt !== attempt) return;
      if (!answer.ok) {
        this.failure = hostFailure(answer);
        return void this.send({ type: "lost" });
      }
      attempt.hosted = { port: answer.port, addresses: answer.addresses };
      // Its host: the word the app made for this run is the page's to say, and nobody's to see.
      attempt.request = { address: ownAddress(answer.port), ...(hosting.name ? { name: hosting.name } : {}), token: answer.token, own: true };
      this.ask(attempt, port);
    });
  }

  /** Ask the server of `attempt` for its match. */
  private ask(attempt: Attempt, port: JoinPort): void {
    const { spec, request } = attempt;
    attempt.handle = port.join(request, {
      joined: (match) => {
        if (this.attempt !== attempt || attempt.match) return;
        attempt.match = match;
        this.send({ type: "joined", spec: joinedSpec(spec.plan, match) });
      },
      failed: (why) => {
        if (this.attempt !== attempt) return;
        this.failure = why;
        this.send({ type: "lost" });
      },
    });
  }

  /** The server's match is not there: what was being made of it and never showed ends here; the join screen says why, with the ways on. */
  private fail(): void {
    const attempt = this.attempt;
    const game = this.current;
    this.pick?.end();
    // A game this page hosted and could not join, or lost: its server has nobody to run it.
    if (attempt?.hosting) this.o.join?.host?.stop();
    // The game went with its host: nothing to try again — the menu, and a word of why.
    const ended = this.failure?.kind === "ended" && this.state.menu ? this.failure : null;
    if (ended) {
      this.noticed = this.telling = ended;
      return void this.leave();
    }
    if (game && game.remote) {
      if (game !== this.shown) {
        // (Under the curtain still: nothing of it was seen.)
        this.current = null;
        this.landing = null;
        for (const line of game.dispose()) console.error(`[session] the match did not end cleanly: ${line}`);
      } else game.setControlsEnabled(false);
    }
    const request = attempt?.request ?? { address: "" };
    const plan = attempt?.spec.plan ?? { join: request };
    this.o.join?.show({
      kind: "failed",
      address: addressOf(request),
      failure: this.failure ?? NO_JOIN,
      retry: () => this.play(plan),
      leave: this.state.menu ? () => this.leave() : null,
      ...(attempt?.hosting ? { hosting: true } : {}),
    });
  }

  /** The menu again, as it stood behind the join screen. */
  private resume(): void {
    this.drop();
    this.o.join?.show(null);
  }

  /** Let go of the server that was asked: an attempt under way is given up (a match that was joined ends with its game). */
  private drop(): void {
    const attempt = this.attempt;
    this.attempt = null;
    if (attempt && !attempt.match) attempt.handle?.cancel();
    // A game this page hosted goes with it: its server is stopped, and its guests are told the host ended it.
    if (attempt?.hosting) this.o.join?.host?.stop();
  }

  /** End the world that runs and build the next on the same renderer: a match (`spec`), or the menu's backdrop (null). */
  private build(spec: MatchSpec | null): void {
    const o = this.o;
    const game = this.make(spec ? spec.options : { ...o.menu!.backdrop(), backdrop: true }, spec !== null);
    if (!game) return;
    this.plan = spec ? spec.plan : this.plan;
    game.onReady = () => this.ready(game);
    if (!spec) this.handle = o.menu!.open(game, (plan) => this.play(plan), (stage) => this.restage(stage));
    o.onMatch?.(game);
    if (o.manual) this.drawStill(game, () => this.ready(game));
    else game.start();
  }

  /**
   * End the world that runs and make a game of `options` in its place, on the same renderer: the settings apply to it
   * from now on, nobody plays it yet, and the session watches it once a frame. `played`: it is a match that is played.
   * Null when it could not be made (the page has stopped on its error screen).
   */
  private make(options: GameOptions, played = false): Game | null {
    const o = this.o;
    const old = this.current;
    this.current = null;
    this.landing = null;
    this.staging = null;
    this.built = false;
    this.pick?.end();
    this.pick = null;
    if (old) for (const line of old.dispose()) console.error(`[session] the match did not end cleanly: ${line}`);
    // A match that is played waits for every program where a build would block a frame (nothing builds during play).
    if (played) o.renderer.requireAll();
    let game: Game;
    try {
      game = new Game(o.renderer, o.input, { ...options, host: this, audio: o.audio, deferLevel: !o.manual, ...(o.profile ? { profile: o.profile } : {}), ...(this.first && o.timeline ? { timeline: o.timeline } : {}) });
    } catch (err) {
      this.fatal(messageOf(err), err);
      return null;
    }
    this.current = game;
    this.built = true;
    // The settings apply to this world from now on.
    o.profile?.attach(game);
    game.onFatal = (message, cause) => this.fatal(message, cause);
    // Nobody plays a world that is still being made (the machine hands the input over when it shows).
    game.setControlsEnabled(false);
    game.addSystem({ name: "session", update: () => this.watch(game) });
    return game;
  }

  /**
   * The shot harness's page: every program built (the renderer builds them all there), one whole frame drawn, the
   * clock never started — at once when the programs are built already (every world but the page's first).
   */
  private drawStill(game: Game, ready: () => void): void {
    const r = this.o.renderer;
    const next = this.o.raf ?? ((cb: () => void) => void requestAnimationFrame(cb));
    const poll = (): void => {
      if (game !== this.current || game.disposed) return;
      try {
        r.pump();
        if (r.buildsIdle) {
          game.render();
          if (r.frameWhole) {
            r.markBooted();
            ready();
            return;
          }
        }
      } catch (err) {
        game.haltOn(err);
        return;
      }
      next(poll);
    };
    poll();
  }

  /** `game` has drawn its first whole frame: the curtain may lift (the page's loading screen, the first time, goes at once). */
  private ready(game: Game): void {
    if (game !== this.current) return;
    if (this.first) return void this.send({ type: "ready", paused: game.paused });
    // Its clock waits for the curtain, which stays down a moment: nothing of the match happens unseen.
    game.driver.timeScale = 0;
    const fence = this.o.manual ? undefined : this.o.fence;
    if (!fence) return this.lift(game);
    // The frame is asked for, not drawn yet: the curtain waits for the GPU's word on it (`watch`, once a frame).
    fence.mark();
    this.landing = { game, fence, frames: 0 };
  }

  /** The new world is on the screen behind the curtain: it lifts. */
  private lift(game: Game): void {
    this.o.curtain.open(() => {
      if (game !== this.current || game.disposed) return;
      // The curtain lifts: the clock runs again (as the match's pause and slow motion say), and the machine is told.
      game.applySettings();
      this.send({ type: "ready", paused: game.paused });
    });
  }

  /** The world just made is shown: it is the player's (or the menu's) from here. */
  private show(screen: "menu" | "playing" | "paused"): void {
    const game = this.current;
    if (!game) return;
    const first = this.first;
    this.first = false;
    this.shown = game;
    if (screen !== "menu") {
      // Whatever was pressed while it loaded is not a command.
      this.o.input.endFrame();
      game.setControlsEnabled(screen === "playing");
      // (The page's first match shows as the loading screen goes, as it always did: no fade of its own.)
      if (!first && !this.o.manual) game.fade.cut(MATCH_FADE_IN);
      // The match shows, its player at the controls: a server that waited for this client is told it is ready — once
      // its player has said for which side, where its match has sides and nobody said (the team pick).
      this.seat(game);
    }
    this.o.onReady?.(first);
    this.handle?.enter();
    // Back at the menu because the game went with its host: said now that the menu is up.
    if (screen === "menu" && this.telling) {
      const what = this.telling;
      this.telling = null;
      this.o.notice?.(what);
    }
    // Whatever fade the world comes up through (the match's, the menu's own) is in the picture from this frame on.
    game.fade.update(0, game.post);
  }

  /** The ready step of `game`, which shows (client/session/pick.ts): its server is told at once, or the player is asked first. */
  private seat(game: Game): void {
    const attempt = this.attempt?.match ? this.attempt : null;
    this.pick = new SidePick(game, attempt ? addressOf(attempt.request) : "", this.state.menu ? () => this.leave() : null, {
      show: (view) => {
        this.pickView = view;
        this.o.join?.show(view);
      },
      // While the player is asked nobody is at the controls (the pick has its own devices); seated, they are the match's again.
      held: (on) => {
        this.o.input.enabled = !on && inputOf(this.state) !== "none";
        if (!game.disposed) game.setControlsEnabled(!on && this.state.screen === "playing");
      },
    }, attempt?.hosting !== null && attempt?.hosting !== undefined);
    this.pick.start(attempt?.request.side);
  }

  /**
   * Once a frame: a world whose first frame the GPU has drawn (or that has waited its patience out) gets its curtain
   * lifted; and while a match runs, what the machine needs to know of it — paused or not, over or not.
   */
  private watch(game: Game): void {
    if (game !== this.current) return;
    // A backdrop gone dark for another stage: changed once its black frame is on the screen.
    const staging = this.staging;
    if (staging?.game === game && ++staging.frames > STAGE_DARK_FRAMES) {
      this.changeStage(staging.stage);
      return;
    }
    const landing = this.landing;
    if (landing?.game === game && (landing.fence.passed || ++landing.frames >= FENCE_PATIENCE)) {
      this.landing = null;
      this.lift(game);
    }
    if (game.backdrop) return;
    const screen = this.state.screen;
    if (screen !== "playing" && screen !== "paused" && screen !== "results") return;
    // The ready step: the player seated, or the server's word on the side it asked for.
    this.pick?.follow();
    if (game.paused !== (screen === "paused")) this.send({ type: game.paused ? "pause" : "resume" });
    if (this.state.screen === "playing" && game.matchOver) this.send({ type: "over" });
    else if (this.state.screen === "results" && !game.matchOver) this.send({ type: "again" });
  }

  /** The page stops for good, once: the machine halts, the input is off, the error screen gets what it stopped on. */
  private fatal(message: string, cause?: unknown): void {
    if (this.state.screen === "halted") return;
    this.send({ type: "halt" });
    this.o.input.enabled = false;
    this.o.onFatal(message, cause);
  }
}
