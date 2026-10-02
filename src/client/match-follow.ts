/**
 * What a game follows of its match that is not the sim's own events
 * (client/game.ts): a restart, and who the player is by its server's word.
 *
 * - **A restart** (`restart`: the sandbox's, by action) deals the soldiers'
 *   ids again; the player keeps its place in the roster. What is local starts
 *   afresh — the interpolation, the particles, the decals, the camera on the
 *   player through a fade — once the match's `reset` has been heard and
 *   everything that came with it: before `restart` returns in a match stepped
 *   in this page (as it always was), at the next frame when the server is
 *   elsewhere and its word comes later. A restart nobody here asked for is
 *   followed too on a server elsewhere (its operator's doing); in a match
 *   stepped in this page it is whoever restarted it who follows up (a test,
 *   the console's `sim.reset()`).
 * - **The server put the player somewhere itself** (`SimDriver.you`: its
 *   player came into the match as the client was ready — M8a's ready step —
 *   or a restart dealt the ids again): the player is that soldier, its own,
 *   and everything local follows. (A take-over is the sim's own `control`
 *   event: the game follows that itself.)
 */
import type { Request } from "../sim/actions";
import { rosterOf } from "../sim/interest/roster";
import type { SimView } from "../sim/view";
import type { SimDriver } from "./driver";

/** The game, as far as this follows it. */
export interface FollowedGame {
  readonly sim: SimView;
  readonly driver: Pick<SimDriver, "you">;
  /** The match's server is elsewhere. */
  readonly remote: boolean;
  localId: number;
  homeId: number;
  request: Request;
  /** What is local starts afresh after a restart; `fade`: the scene comes up through one (false: none — a debug still). */
  afresh(fade: boolean): void;
  /** The player is soldier `localId` now by its server's word: the camera, the aim and the controls go to it. */
  landed(): void;
}

export class MatchFollow {
  /** A restart asked for and not heard of yet: where the player and its own soldier stand in the roster, and whether the scene fades in. */
  private restarting: { readonly index: number; readonly home: number; readonly fade: boolean } | null = null;
  /** The match's `reset` was heard: what is local starts afresh (`settle`). */
  private resetHeard = false;
  /** The soldier the match's server last said the player is. */
  private told: number;

  constructor(private readonly game: FollowedGame) {
    this.told = game.driver.you ?? -1;
    game.sim.events.on("reset", () => void (this.resetHeard = true));
  }

  /** Ask for a restart (see the header). */
  restart(fade: boolean): void {
    const game = this.game;
    // (By the roster: a state a server filtered holds everyone's row, not everyone's body.)
    const rows = rosterOf(game.sim.state);
    this.restarting = { index: rows.findIndex((r) => r.id === game.localId), home: rows.findIndex((r) => r.id === game.homeId), fade };
    let here = true;
    let answered = false;
    game.request({ type: "reset" }, (done) => {
      answered = true;
      // (Refused by a server elsewhere: nothing restarts.)
      if (!here && done !== true) this.restarting = null;
    });
    here = false;
    // Answered already — the match is stepped in this page —: the scene starts afresh now, as it always did.
    if (answered) this.resetHeard = true;
    this.settle();
  }

  /** Once a frame, before anything else of it: what a server elsewhere said since the last of a restart, and of who the player is. */
  follow(): void {
    this.settle();
    this.seated();
  }

  /** The match has restarted, and everything that came with it was heard: the player is the soldier at its place in the roster, and what is local starts afresh. */
  private settle(): void {
    if (!this.resetHeard) return;
    this.resetHeard = false;
    const game = this.game;
    const asked = this.restarting;
    this.restarting = null;
    if (!asked && !game.remote) return;
    if (asked) {
      const rows = rosterOf(game.sim.state);
      game.localId = rows[asked.index]?.id ?? -1;
      game.homeId = rows[asked.home]?.id ?? game.localId;
    }
    game.afresh(asked ? asked.fade : true);
  }

  /** The server put the player somewhere itself: the player is that soldier, its own. */
  private seated(): void {
    const game = this.game;
    const you = game.driver.you;
    if (you === undefined || you === this.told) return;
    this.told = you;
    if (you === game.localId) return;
    game.localId = game.homeId = you;
    game.landed();
  }
}
