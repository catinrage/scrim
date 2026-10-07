/**
 * Replays, as the page's session runs them (docs/plan D23;
 * client/session/session.ts): every match is recorded by whoever steps it
 * (client/listen.ts), and here its tape becomes something a player uses.
 *
 * - **Kept**: as a match ends by its mode's own word, and as one that had
 *   not ended is left, its tape is handed to the keeper
 *   (client/replays/keeper.ts: a file in the player's store, one of the last
 *   few kept by themselves); `keep` is the same by the player's own hand
 *   (the console's `record`).
 * - **Watched again** (`watch`: the results' "Watch the replay"): the tape of
 *   the match that runs, played in its place from its first tick — and
 *   `playAgain` is then the way back to a match like the one it came from.
 * - **A tape of the store watched** (`watchTape`: the menu's Replays, the
 *   console's `replay`): played as any match is opened.
 * - **A server's tape fetched** (`download`: the results' "Download the
 *   replay"; the console's `replay_get` alike): a match on a server elsewhere
 *   is the server's to record (docs/plan D23) — asked for, it comes a piece at
 *   a time (client/net/tape-fetch.ts), and whatever comes whole is kept in the
 *   player's store by hand.
 *
 * A replay is a match like any other to the session — a plan that brings a
 * replay, opened behind the curtain — but nothing of it is recorded or kept.
 */
import { replayOf } from "../../replay/tape";
import type { Game } from "../game";
import { replayOptions, type WatchedTape } from "../replay-driver";
import type { TapeKeeper } from "../replays/keeper";
import type { Saved } from "../replays/store";
import type { MatchReplays } from "../system";
import type { MatchPlan } from "./spec";

/** What the replays ask of the session. */
export interface ReplaysHost {
  /** The world that runs (null: none yet). */
  game(): Game | null;
  /** The plan of the match that runs (null: none yet). */
  plan(): MatchPlan | null;
  /** A match in the place of whatever runs (`Session.play`). */
  play(plan: MatchPlan): boolean;
}

export type { WatchedTape } from "../replay-driver";

/** How a replay asked of a match's server stands (see `downloaded`). */
type Asked = { readonly game: Game; refused: string | null; kept: string | null };

export class SessionReplays implements MatchReplays {
  /** While a replay is watched that came from a match this page played: that match's plan (`playAgain`); null: none. */
  private back: MatchPlan | null = null;
  /** The replay last asked of a match's server (null: none, or of a match that is gone). */
  private asked: Asked | null = null;

  constructor(
    /** The player's replays (absent: this page keeps none — a match can still be watched again while it runs). */
    private readonly keeper: TapeKeeper | undefined,
    private readonly host: ReplaysHost,
  ) {}

  /** The match that runs is a replay being watched (its plan brought one: client/replay-driver.ts): its inputs are the recorded ones. */
  get watching(): boolean {
    const game = this.host.game();
    return game !== null && !game.backdrop && this.host.plan()?.replay !== undefined;
  }

  get can(): boolean {
    const game = this.host.game();
    if (!game || game.backdrop || this.watching) return false;
    const tape = game.taping();
    return tape !== null && tape.lost === null && tape.steps > 0;
  }

  watch(): boolean {
    const game = this.host.game();
    const tape = this.can ? game?.tape() : null;
    if (!tape) return false;
    const back = this.host.plan();
    if (!this.host.play(replayOptions(replayOf(tape), tape.marks))) return false;
    this.back = back;
    return true;
  }

  /** Watch a tape of the player's store, in the place of whatever runs. False: the screen has no use for it now. */
  watchTape(tape: WatchedTape): boolean {
    return this.host.play(replayOptions(tape.replay, tape.marks));
  }

  get canPlayAgain(): boolean {
    return this.watching && this.back !== null;
  }

  playAgain(): boolean {
    return this.canPlayAgain && this.host.play(this.back!);
  }

  get canDownload(): boolean {
    const game = this.host.game();
    return this.keeper !== undefined && game !== null && !game.backdrop && game.remote && game.driver.fetches !== undefined && game.admin?.info?.replays === true;
  }

  /** Ask the match's server for its replay (its console's `replay_get`): whatever comes whole is kept (`frame`). */
  download(): boolean {
    const game = this.host.game();
    const admin = game?.admin;
    if (!game || !admin || !this.canDownload) return false;
    // (Asked once: while it is on its way, and once it is kept — asked again only after it was refused.)
    const before = this.asked?.game === game ? this.asked : null;
    if (before && before.refused === null && game.driver.fetches?.latest?.refused === undefined) return false;
    const asked: Asked = { game, refused: null, kept: null };
    this.asked = asked;
    admin.run("replay_get", (lines) => {
      const fail = lines.find((l) => l.kind === "error");
      if (fail) asked.refused = fail.text;
    });
    return true;
  }

  get downloaded(): string | null {
    const asked = this.asked;
    const game = this.host.game();
    if (!asked || asked.game !== game) return null;
    if (asked.kept !== null) return asked.kept;
    if (asked.refused !== null) return asked.refused;
    const latest = game.driver.fetches?.latest;
    if (latest?.refused) return latest.refused;
    if (!latest || latest.done || latest.size <= 0) return "Asking the server…";
    return `Downloading… ${Math.floor((latest.got / latest.size) * 100)} %`;
  }

  /** Keep the tape of the match that runs by the player's own hand: its entry in the store, or why not, in a sentence. */
  keep(): Promise<Saved> {
    const game = this.host.game();
    if (!game || game.backdrop) return Promise.resolve({ refused: "No match is being played." });
    if (this.watching) return Promise.resolve({ refused: "This is a replay: there is nothing to record in it." });
    if (!this.keeper) return Promise.resolve({ refused: "This page keeps no replays." });
    return this.keeper.byHand(game);
  }

  // ------------------------------------------------------- what the session tells
  /** A world was made: a match of `plan`, or the menu's backdrop (null). */
  made(game: Game, plan: MatchPlan | null): void {
    // (A match that is played, or the menu: whatever replay was watched before, there is no going back from this.)
    if (!plan || plan.replay === undefined) this.back = null;
    // A match's tape is dated from here.
    if (plan && plan.replay === undefined) this.keeper?.began(game);
  }

  /** Once a frame of a match: a tape that has filled says so; a server's replay that came whole is kept. */
  frame(game: Game): void {
    this.keeper?.frame(game);
    const came = game.driver.fetches?.drain();
    if (came && came.length > 0) for (const tape of came) void this.keepFetched(game, tape.bytes);
  }

  /** A replay a server sent: kept by hand in the player's store, and said — to whatever asked, and in the game's log. */
  private async keepFetched(game: Game, bytes: Uint8Array): Promise<void> {
    const store = this.keeper?.store;
    if (!store) return;
    const saved = await store.save(bytes, true).catch(() => ({ refused: "It could not be kept." }) as Saved);
    const asked = this.asked?.game === game ? this.asked : null;
    if (saved.refused !== undefined) {
      if (asked) asked.refused = `Not kept: ${saved.refused}`;
      return this.keeper?.warn(`The server's replay was not kept: ${saved.refused}`);
    }
    if (asked) asked.kept = "In your Replays";
    this.keeper?.note(`Replay kept: ${saved.header.modeName} on ${saved.header.mapName}, from the server.`);
  }

  /** The match ended by its mode's own word: its tape is kept as it stands here. */
  ended(game: Game): void {
    this.keeper?.ended(game);
  }

  /** The world that ran (`old`) ends for another: a match's tape is kept, when it was not as it ended. */
  left(old: Game | null): void {
    if (old && !old.backdrop) this.keeper?.left(old);
  }
}
