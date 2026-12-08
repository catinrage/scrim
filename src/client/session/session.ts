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
 *   ended and the new one built on the same renderer, and drawn under the
 *   curtain until a frame of it is whole (worlds.ts);
 * - **it is shown**: once the GPU has really drawn that frame the curtain
 *   lifts and the scene comes up out of black (the menu comes in over its
 *   backdrop) — its clock held until then, so nothing of a match happens
 *   unseen;
 * - **while a match runs** it watches it once a frame: paused or not, over or
 *   not — which is all the machine needs to know of a match.
 *
 * The page's first world opens under the page's own loading screen instead
 * of the curtain (`boot`): the main menu's backdrop, or — when the page's
 * address names a match — that match, with the menu a way back from it. On
 * the shot harness's page (`manual`) nothing waits and nothing moves: a world
 * is opened, drawn and shown in one call.
 *
 * A match asks for what only the session can do through `MatchHost`
 * (client/system.ts): itself again, another mode or map, the way back to the
 * menu. The menu asks for a match through `play` — and for another scene
 * behind itself through `restage` (worlds.ts).
 *
 * **A server elsewhere** (docs/plan M8a) is joined through `join` — the one
 * way in, whoever asks: the menu's Join, the page's address
 * (`?join=ws://host:port`), the console. The server is asked for its match
 * while whatever ran goes on behind the join screen (joining.ts); once it has
 * answered, its match is opened as any other is, and the server is told the
 * client is ready as the match shows — the player asked which side to play
 * for first, where it has sides. If it does not answer, refuses, or its link
 * is lost while the match loads or is played, the join screen says why, with
 * the ways on: again, or the menu. `leave` is the way out of a server's match
 * as of any (the game's end closes its link). **A game this page hosts**
 * (docs/plan D2, M9) is a server's match all the same; a guest of such a game
 * whose host ended it is back at its menu, and told so
 * (`SessionOptions.notice`).
 *
 * **Every match is recorded** (docs/plan D23), and its tape kept as a file as
 * it ends or is left; a match can be watched again from its results, and a
 * tape of the player's store watched from the menu (replays.ts).
 *
 * Its parts: what it is made with (ports.ts); the worlds on the renderer —
 * made, drawn, landed, the menu's stage changed (worlds.ts); a server asked
 * for its match, and the player seated in it (joining.ts, pick.ts); the
 * replays (replays.ts); what a match is made of (spec.ts). This is the
 * conductor: what the page asks of it, and the machine's effects carried out.
 */
import type { Game } from "../game";
import type { GameOptions } from "../game-options";
import type { Hosted } from "../join/host";
import type { JoinFailure, JoinRequest } from "../join/join";
import { freshDraw } from "../match-recipe";
import type { MatchChange, MatchHost } from "../system";
import { homeOf } from "../../sim/teams/modes";
import { Joiner } from "./joining";
import { initialSession, inputOf, reduce, type Screen, type SessionEffect, type SessionEvent, type SessionState } from "./machine";
import type { PickView } from "./pick";
import type { LoadProgress, MenuHandle, SessionOptions } from "./ports";
import { SessionReplays } from "./replays";
import { changedSpec, matchLabel, restartSpec, specOf, type MatchPlan, type MatchSpec, type WorldLabel } from "./spec";
import { MATCH_FADE_IN, STAGE_FADE_IN, messageOf, Worlds } from "./worlds";

export type { CurtainPort, FencePort, JoinPort, JoinView, LoadProgress, MenuHandle, MenuPort, SessionInput, SessionOptions } from "./ports";
export { FENCE_PATIENCE, MATCH_FADE_IN, STAGE_FADE_IN } from "./worlds";

/** The world's sound goes down this long (s) as the curtain comes down. */
const SOUND_OUT = 0.3;
/** What the curtain says while the menu's backdrop is made. */
const MENU_LABEL: WorldLabel = { title: "Main menu", note: "Scrim" };

export class Session implements MatchHost {
  private state: SessionState;
  /** The worlds on the renderer: the one that runs, and how the next takes its place (worlds.ts). */
  private readonly worlds: Worlds;
  /** The server being joined, the one whose match runs, or the one that failed — and the ready step of the match that shows (joining.ts). */
  private readonly joiner: Joiner;
  /** The plan of the match that runs, which a restart or a change starts from (null: none yet). */
  private plan: MatchPlan | null = null;
  private handle: MenuHandle | null = null;
  /** No world has been shown yet (the page's loading screen is still up). */
  private first = true;
  /** Raised at each opening: a curtain that closes for an opening since overtaken does nothing. */
  private opening = 0;
  private booted = false;
  /** True while the WebGL context is lost and recovering: input is paused while the live match and connection stay up. */
  private graphicsLost = false;
  /** True while the player is choosing a side on the team-pick overlay. */
  private pickingSide = false;
  /** Pending live Map Editor world to build instead of the menu backdrop (`?editor` or returning from Test Play). */
  private editorPending: { readonly options: GameOptions; readonly prepare?: (game: Game) => void } | null = null;
  /** The match's tape kept, the match watched again, a tape of the player's store watched (replays.ts). */
  readonly replays: SessionReplays;

  constructor(private readonly o: SessionOptions) {
    this.state = initialSession(o.menu !== null, o.menuFirst === false ? "playing" : "menu");
    this.editorPending = o.editorFirst ?? null;
    o.input.enabled = false;
    this.joiner = new Joiner(o.join, { first: () => this.first, send: (event) => void this.send(event), leave: () => void this.leave() });
    this.replays = new SessionReplays(o.tapes, { game: () => this.worlds.current, plan: () => this.plan, play: (plan) => this.play(plan) });
    this.worlds = new Worlds(o, {
      match: this,
      screen: () => this.state.screen,
      first: () => this.first,
      handle: () => this.handle,
      ending: (old) => {
        this.pickingSide = false;
        this.joiner.unseat();
        this.replays.left(old);
      },
      watch: (game) => this.watch(game),
      ready: (paused) => void this.send({ type: "ready", paused }),
      fatal: (message, cause) => this.fatal(message, cause),
    });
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
    return this.worlds.current !== null;
  }

  /** The world that runs: the match, or the menu's backdrop. Throws before `boot`. */
  get game(): Game {
    if (!this.worlds.current) throw new Error("The session has no game yet");
    return this.worlds.current;
  }

  /**
   * Open the page's first world, under the page's own loading screen: the menu's backdrop, or the match of its
   * address — a server's, when the address names one: it is asked first, and its match opened once it has answered.
   */
  boot(): void {
    if (this.worlds.current || this.booted) return;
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
    const server = plan.join !== undefined || plan.hosting !== undefined;
    const took = this.send({ type: server ? "join" : "play", spec: specOf(plan) });
    if (took && server) this.joins++;
    return took;
  }

  /** How many times a server was asked for (a join, a game hosted): a change of map's joining again is none (the console's rcon password goes with a join: client/console). */
  joins = 0;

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
    return this.joiner.asked && this.leave();
  }

  /** The address of the server being asked for its match, as it is shown (null: none is). */
  get connecting(): string | null {
    return this.state.screen === "connecting" ? this.joiner.address : null;
  }

  /** The address of the server that is being asked, whose match runs, or that failed, as it is shown (null: the page is on no server). */
  get server(): string | null {
    return this.joiner.address;
  }

  /** The game this page hosts, while its match runs: its port and the addresses to give (null: it hosts none). */
  get hosting(): Hosted | null {
    return this.joiner.hosted;
  }

  /** What the player was last told as it was put back at the menu (`SessionOptions.notice`); null: nothing yet. */
  noticed: JoinFailure | null = null;
  /** What it is to be told once the menu is up again (said there, not under the curtain on the way). */
  private telling: JoinFailure | null = null;

  /** Why the server's match is not there, while the failure screen says so (null: no failure shows). */
  get failed(): JoinFailure | null {
    return this.state.screen === "failed" ? this.joiner.failure : null;
  }

  /** The team pick, while the player is asked which side to play for (null: nobody is asked). */
  get picking(): PickView | null {
    return this.joiner.picking;
  }

  /** Answer the team pick as its screen would (the debug API, a scenario): side `side` — null: the server's choice. Nothing while nobody is asked. */
  pickSide(side: number | null): void {
    this.joiner.picking?.choose(side);
  }

  /**
   * The match again (the pause menu's Restart, the results' Play again): its roster and settings as they stand.
   * `over`: with these of its options changed, from now on (the console's `record`: recorded, this match and the
   * ones that take its place).
   */
  restart(over?: Partial<MatchPlan>): boolean {
    const game = this.worlds.current;
    // (A server's match is its server's to start again.)
    if (!game || !this.plan || game.backdrop || game.remote) return false;
    const teams = game.sim.state.teams.length;
    // (Each on the side it began on: a mode whose sides change in play — a night's turned — keeps them as they began.)
    const bots = Array.from({ length: teams }, (_, t) => game.sim.state.soldiers.filter((s) => s.isBot && !s.summon && homeOf(game.sim, s) === t && s.id !== game.homeId).length);
    const spec = restartSpec(this.plan, { settings: game.settings, bots });
    return this.send({ type: "play", spec: over ? { options: { ...spec.options, ...over }, plan: { ...spec.plan, ...over } } : spec });
  }

  /** The match that runs is a replay being watched (its plan brought one: client/replay-driver.ts): its inputs are the recorded ones. */
  get replaying(): boolean {
    return this.replays.watching;
  }

  /** Another mode or map in the match's place (the sandbox panel's pickers). */
  change(to: MatchChange): boolean {
    const game = this.worlds.current;
    if (!this.plan || game?.backdrop || game?.remote) return false;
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
   * Live Map Editor: replace the backdrop world on the existing renderer with
   * the edited map (no curtain, no shader recompiles, LevelTextures adopted
   * when tiles are unchanged). Disposes the menu shell while editing.
   */
  enterEditor(options: GameOptions, prepare?: (game: Game) => void): Game | null {
    if (this.state.screen !== "menu") return null;
    this.editorPending = null;
    this.handle?.leave();
    this.handle = null;
    const game = this.worlds.make({ ...options, backdrop: true, bots: [], spawnProtection: 0, record: false, deferLevel: false }, false);
    if (!game) return null;
    prepare?.(game);
    game.onReady = () => {
      if (this.first) this.worlds.ready(game);
    };
    this.o.onMatch?.(game);
    if (this.o.manual) this.worlds.drawStill(game, () => { if (this.first) this.worlds.ready(game); });
    else game.start();
    return game;
  }

  /**
   * Live Map Editor: leave a Test Play match directly back into the editor's
   * live WebGL2 backdrop world (skipping a wasted menu backdrop build).
   */
  leaveToEditor(options: GameOptions, prepare?: (game: Game) => void): boolean {
    this.editorPending = { options, ...(prepare ? { prepare } : {}) };
    if (this.leave()) return true;
    this.editorPending = null;
    return false;
  }

  /**
   * Live Map Editor: exit the editor and restore the main menu over its live
   * backdrop.
   */
  exitEditor(): boolean {
    if (this.state.screen !== "menu" || !this.o.menu) return false;
    this.editorPending = null;
    const o = this.o;
    const menu = o.menu;
    if (!menu) return false;
    const game = this.worlds.make({ ...menu.backdrop(), backdrop: true }, false);
    if (!game) return false;
    this.handle = menu.open(game, (plan) => this.play(plan), (stage) => this.restage(stage));
    game.onReady = () => {
      if (!o.manual) game.fade.cut(STAGE_FADE_IN);
      game.fade.update(0, game.post);
      this.handle?.enter();
    };
    o.onMatch?.(game);
    if (o.manual) this.worlds.drawStill(game, () => this.handle?.enter());
    else game.start();
    return true;
  }

  /**
   * The menu's backdrop on another stage (`stage`: a map's id; the menu asks when the game in focus has its scene on
   * another ground): the match behind the menu ends and that stage's is made on the same renderer — no curtain, the
   * menu staying up, through a dip to black (worlds.ts `restage`). False unless the menu shows over a backdrop.
   */
  restage(stage: string): boolean {
    return this.worlds.restage(stage);
  }

  /** The page's renderer lost its context, or stopped some other way outside a frame: the world that runs halts on it. */
  haltOn(err: unknown): void {
    const game = this.worlds.current;
    if (game && !game.disposed) game.haltOn(err);
    else this.fatal(messageOf(err), err);
  }

  /** True while rendering is paused for a transient WebGL context loss/restore cycle. */
  get contextLost(): boolean {
    return this.graphicsLost;
  }

  /** Pause or resume input across a transient WebGL context loss without tearing down the active match or connection. */
  setContextLost(lost: boolean): void {
    if (this.state.screen === "halted" || this.graphicsLost === lost) return;
    this.graphicsLost = lost;
    this.o.input.endFrame();
    this.syncInput();
  }

  /** How far the world being made has come (the curtain prints it while it waits). */
  progress(): LoadProgress {
    return this.worlds.progress();
  }

  private syncInput(): void {
    this.o.input.enabled = !this.graphicsLost && !this.pickingSide && inputOf(this.state) !== "none";
  }

  // ----------------------------------------------------------------- machine
  /** Hand the machine an event and carry out what it decides. False: the screen has no use for it — nothing changed. */
  private send(event: SessionEvent<MatchSpec>): boolean {
    const step = reduce(this.state, event);
    if (step.state === this.state) return false;
    this.state = step.state;
    this.syncInput();
    for (const effect of step.effects) this.carryOut(effect);
    return true;
  }

  private carryOut(effect: SessionEffect<MatchSpec>): void {
    if (effect.type === "show") return this.show(effect.screen);
    if (effect.type === "connect") return this.joiner.connect(effect.spec);
    if (effect.type === "fail") return this.fail();
    if (effect.type === "resume") return this.resume();
    const spec = effect.world === "match" ? effect.spec : null;
    // Another world than the server's that was asked for: that attempt is given up (its game's end closes a link that was joined).
    if (!spec || !this.joiner.opens(spec.options)) this.joiner.drop();
    this.joiner.show(null);
    const opening = ++this.opening;
    this.worlds.built = false;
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

  /** The server's match is not there: what was being made of it and never showed ends here; the join screen says why, with the ways on. */
  private fail(): void {
    this.pickingSide = false;
    this.joiner.unseat();
    // The server is changing its map: it is joined again at once, the side the player had kept (a game hosted here too).
    if (this.joiner.failure?.kind === "changing") {
      const again = this.joiner.rejoin();
      if (again && this.send({ type: "join", spec: again })) return;
    }
    // A game this page hosted and could not join, or lost: its server has nobody to run it.
    this.joiner.stopHosted();
    // The game went with its host: nothing to try again — the menu, and a word of why.
    const failure = this.joiner.failure;
    const ended = failure?.kind === "ended" && this.state.menu ? failure : null;
    if (ended) {
      this.noticed = this.telling = ended;
      return void this.leave();
    }
    this.worlds.lose();
    this.joiner.showFailure((plan) => void this.play(plan), this.state.menu ? () => void this.leave() : null);
  }

  /** The menu again, as it stood behind the join screen. */
  private resume(): void {
    this.joiner.drop();
    this.joiner.show(null);
  }

  // ------------------------------------------------------------------ worlds
  /** End the world that runs and build the next on the same renderer: a match (`spec`), or the menu's backdrop (null). */
  private build(spec: MatchSpec | null): void {
    const o = this.o;
    const ed = spec === null ? this.editorPending : null;
    if (ed) this.editorPending = null;
    // Live solo matches started or restarted without an explicit `?seed=` draw a fresh seed each run so
    // bot decisions, Deathmatch spawns, Nightfall Hollow picks, and BR loot never repeat identically.
    const matchOpts =
      spec && !o.manual && spec.options.seed === undefined && !spec.options.match && !spec.options.open && !spec.options.join && !spec.options.hosting
        ? { ...spec.options, seed: freshDraw() }
        : spec?.options;
    const game = this.worlds.make(
      matchOpts ? matchOpts : ed ? { ...ed.options, backdrop: true, bots: [], spawnProtection: 0, record: false, deferLevel: false } : { ...o.menu!.backdrop(), backdrop: true },
      spec !== null,
    );
    if (!game) return;
    if (ed) ed.prepare?.(game);
    this.plan = spec ? spec.plan : this.plan;
    this.replays.made(game, spec?.plan ?? null);
    game.onReady = () => this.worlds.ready(game);
    if (!spec && !ed) this.handle = o.menu!.open(game, (plan) => this.play(plan), (stage) => this.restage(stage));
    o.onMatch?.(game);
    if (o.manual) this.worlds.drawStill(game, () => this.worlds.ready(game));
    else game.start();
  }

  /** The world just made is shown: it is the player's (or the menu's) from here. */
  private show(screen: "menu" | "playing" | "paused"): void {
    const game = this.worlds.current;
    if (!game) return;
    const first = this.first;
    this.first = false;
    this.worlds.shown = game;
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

  /** The ready step of `game`, which shows (joining.ts `seat`): its server is told at once, or the player is asked which side first. */
  private seat(game: Game): void {
    // While the player is asked nobody is at the controls (the pick has its own devices); seated, they are the match's again.
    this.joiner.seat(game, this.state.menu ? () => this.leave() : null, (on) => {
      this.pickingSide = on;
      this.syncInput();
      if (!game.disposed) game.setControlsEnabled(!on && this.state.screen === "playing");
    });
  }

  /**
   * Once a frame: a world whose first frame the GPU has drawn (or that has waited its patience out) gets its curtain
   * lifted, a backdrop gone dark for another stage is changed (worlds.ts `frame`); and while a match runs, what the
   * machine needs to know of it — paused or not, over or not.
   */
  private watch(game: Game): void {
    if (game !== this.worlds.current) return;
    // (The stage changed under the menu: this game has ended.)
    if (this.worlds.frame(game)) return;
    if (game.backdrop) return;
    const screen = this.state.screen;
    if (screen !== "playing" && screen !== "paused" && screen !== "results") return;
    // The ready step: the player seated, or the server's word on the side it asked for.
    this.joiner.follow();
    this.replays.frame(game);
    if (game.paused !== (screen === "paused")) this.send({ type: game.paused ? "pause" : "resume" });
    // (The match's end, by its mode's own word: its tape is kept as it stands here.)
    if (this.state.screen === "playing" && game.matchOver) this.send({ type: "over" }) && this.replays.ended(game);
    else if (this.state.screen === "results" && !game.matchOver) this.send({ type: "again" });
  }

  /** The page stops for good, once: the machine halts, the input is off, the error screen gets what it stopped on. */
  private fatal(message: string, cause?: unknown): void {
    if (this.state.screen === "halted") return;
    this.graphicsLost = false;
    this.pickingSide = false;
    this.send({ type: "halt" });
    this.o.input.enabled = false;
    this.o.onFatal(message, cause);
  }
}
