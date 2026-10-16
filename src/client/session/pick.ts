/**
 * The team pick, as the page's session runs it (docs/plan M9: "a team pick
 * belongs to the ready step"; net/protocol.ts has the step itself). A
 * server's match is shown and its server waits for this client to say it is
 * ready — for which side:
 *
 * - **the player is asked** where the match has sides and nobody said which
 *   (the menu's Join a server): the pick is shown over the match — the sides
 *   as the server last said them, "auto" first — and nobody is at the
 *   controls until the player is seated;
 * - **nobody is asked** where the match has no sides to pick (a
 *   free-for-all), or the request named a side (`?join=…&side=auto`, a
 *   tool): the server is told at once, as it always was.
 *
 * Either way the server may answer that the side was not given (it is full):
 * the client waits on, and the pick is shown — again, or for the first time —
 * with the server's own words. It goes once the server has said who the
 * player is — or that it watches (one who came late into a round of Strike
 * watches with its side until the next freeze).
 *
 * The pick offers to **spectate** instead — CS's spectator team, with no
 * side, the whole match to see — wherever the match allows spectators (its
 * rules' `allowSpectators`: server/team-change.ts), joining or hosting, in
 * every mode. The same choice is the team menu's in play (ui/team-menu.ts).
 *
 * It is followed once a frame (`follow`): what the server said is read off
 * the game's driver, nothing is waited for with a clock.
 */
import type { SideCount } from "../../net/protocol";
import type { TeamsView } from "../../sim/teams/teams";
import type { SimDriver } from "../driver";

/** What the pick shows (ui/shell/pick-screen.ts prints it). */
export interface PickView {
  readonly kind: "pick";
  /** The server, as it is shown. */
  readonly address: string;
  /** The game is this page's own to host (the host picks too): it is not a server it joined. */
  readonly hosting?: boolean;
  /** The match's teams (their names and colours are read off them) and how each stands, by the server's last word. */
  readonly teams: TeamsView;
  readonly sides: readonly SideCount[];
  /** A side may be asked for (false: only "auto" — a free-for-all whose server would not seat the player). */
  readonly sided: boolean;
  /** Why the side last asked for was not given, in the server's words; null: nothing was refused. */
  readonly refused: string | null;
  /** A side was asked for and the server has not answered yet. */
  readonly pending: boolean;
  /** Play for side `side` (a team in play); null: wherever the server puts the player. `watch`: watch the match instead (a spectator). */
  choose(side: number | null, watch?: boolean): void;
  /** Give up: back to the menu (null: the page has none). */
  readonly leave: (() => void) | null;
  // appended (M8b: watchers)
  /** The player may watch instead of playing, with no side: a spectator, where the match allows them (its rules' `allowSpectators`). */
  readonly spectate?: boolean;
  // appended (the team menu: ui/team-menu.ts)
  /** The choice is the team menu's, over a match the player is in already (absent: the ready step's). */
  readonly menu?: boolean;
  /** Where the player is now (the team menu's): the side it plays for, or "watch" — it spectates. Absent: nowhere yet. */
  readonly current?: number | "watch";
  /** The match is played in rounds that hold a newcomer back (its mode's `late`: Strike's): what a change costs is said so. */
  readonly rounds?: boolean;
}

/** The game whose player is to be seated, as far as the pick reads it. */
export interface PickedGame {
  readonly driver: Pick<SimDriver, "waiting" | "sides" | "sidesSaid" | "you" | "watcher">;
  readonly sim: { readonly state: TeamsView & { readonly mode: { readonly id: string }; readonly rules: { readonly allowSpectators: boolean } } };
  enter(side?: number, watch?: boolean): void;
}

export interface PickHost {
  /** Show the pick (null: it goes). */
  show(view: PickView | null): void;
  /** The pick is up, or gone: while it is up nobody is at the game's controls. */
  held(on: boolean): void;
}

export class SidePick {
  /** The pick is on the screen. */
  private shown = false;
  /** A side was asked for, and the server has not answered. */
  private pending = false;
  /** How often the server had said how the sides stand when the pick was last printed. */
  private said = -1;
  /** The player is seated: nothing more to follow. */
  done = false;

  constructor(
    private readonly game: PickedGame,
    private readonly address: string,
    private readonly leave: (() => void) | null,
    private readonly host: PickHost,
    /** The game is this page's own to host. */
    private readonly hosting = false,
  ) {}

  /**
   * The match shows. `side`: the side the request named ("auto": the server's choice); none named, the player is
   * asked — where the match has sides. A game whose server does not wait for it has nothing to pick.
   */
  start(side: number | "auto" | undefined): void {
    const driver = this.game.driver;
    if (!driver.waiting) {
      this.done = true;
      return this.game.enter();
    }
    if (side === undefined && driver.sides?.pick === true) return this.print();
    this.ask(typeof side === "number" ? side : null);
  }

  /** The pick is on the screen (the session's debug API says so). */
  get open(): boolean {
    return this.shown;
  }

  /** Once a frame: the player seated — the pick goes —, or the server's new word on the sides: printed. */
  follow(): void {
    if (this.done) return;
    const driver = this.game.driver;
    // (Seated — or watching by the server's word: one who came late watches with its side until its mode lets it in.)
    if (!driver.waiting && ((driver.you ?? -1) >= 0 || (driver.watcher ?? null) !== null)) return this.close();
    // (Waiting again after a side was asked for: it was not given.)
    if (driver.waiting && this.pending) this.pending = false;
    const said = driver.sidesSaid ?? 0;
    if (said === this.said) return;
    // Its new word: how the sides stand now — and, a side refused, why (the pick comes up for it if it was not up).
    if (this.shown || (driver.waiting === true && driver.sides?.refused !== undefined)) this.print();
    else this.said = said;
  }

  /** The player's choice (the pick's own control, the debug API): the server is told. Nothing while one is on its way. */
  choose(side: number | null, watch = false): void {
    if (this.done || this.pending || !this.game.driver.waiting) return;
    this.ask(side, watch);
    if (this.shown) this.print();
  }

  /** The match is over for this client before the player was seated (it left, the link was lost): the pick goes. */
  end(): void {
    if (this.done) return;
    this.done = true;
    if (this.shown) this.hide();
  }

  private ask(side: number | null, watch = false): void {
    this.pending = true;
    this.game.enter(side ?? undefined, watch);
  }

  private print(): void {
    const driver = this.game.driver;
    const sides = driver.sides ?? null;
    this.said = driver.sidesSaid ?? 0;
    if (!this.shown) {
      this.shown = true;
      this.host.held(true);
    }
    this.host.show({
      kind: "pick",
      address: this.address,
      ...(this.hosting ? { hosting: true } : {}),
      teams: this.game.sim.state,
      sides: sides?.sides ?? [],
      sided: sides?.pick === true,
      refused: sides?.refused ?? null,
      pending: this.pending,
      choose: (side, watch) => this.choose(side, watch),
      leave: this.leave,
      // (A spectator with no side, wherever the match allows them: CS's spectator team, the host's too.)
      ...(this.game.sim.state.rules.allowSpectators ? { spectate: true } : {}),
    });
  }

  private close(): void {
    this.done = true;
    if (this.shown) this.hide();
  }

  private hide(): void {
    this.shown = false;
    this.host.show(null);
    this.host.held(false);
  }
}
