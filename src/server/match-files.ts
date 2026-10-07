/**
 * The replay files a match server sends its clients (src/server/tape-send.ts has how: a piece at a time, within the
 * link's shares): what its host asks of it — a file for a client, the word that one will not come, the pieces due as
 * real time passes —, held to the clients that are its own and to a match that is open. The match server makes one
 * (server/match-server.ts `files`) with its hooks: whose seat a view is, how a piece goes out, who is still there.
 */
import type { SeatView } from "./seat";
import { TapeSending, type TapePiece } from "./tape-send";

/** What a match server lends its files: its own record of a client, a piece sent on its reliable lane, whether it may send now. */
export interface FilesHost<S> {
  own(seat: SeatView): S | null;
  send(seat: S, piece: TapePiece): void;
  alive(seat: S): boolean;
  /** The match is open and between two ticks: pieces may go out now. */
  ready(): boolean;
}

export class MatchFiles<S> {
  private readonly sending = new TapeSending<S>();

  constructor(private readonly host: FilesHost<S>) {}

  /** Send client `seat` the replay file `bytes`, named `name` (a store's name), from the next `pump` on. Null: it is on its way; else why not. */
  send(seat: SeatView, name: string, bytes: Uint8Array): string | null {
    const own = this.host.own(seat);
    if (!own) return "That client is no longer here.";
    const queued = this.sending.queue(own, name, bytes);
    return typeof queued === "number" ? null : queued.refused;
  }

  /** Tell client `seat` the file `name` it asked for will not come, and why (one that could not be read). */
  refuse(seat: SeatView, name: string, why: string): void {
    const own = this.host.own(seat);
    if (own) this.host.send(own, this.sending.refusal(name, why));
  }

  /** `seconds` of real time passed: the files on their way are sent their next pieces (the match server's `advance` does it; a host whose match waits calls it itself). */
  pump(seconds: number): void {
    if (this.host.ready()) this.sending.pump(seconds, (seat, piece) => this.host.send(seat, piece), (seat) => this.host.alive(seat));
  }

  /** Is a file on its way to client `seat`? */
  to(seat: SeatView): boolean {
    const own = this.host.own(seat);
    return own !== null && this.sending.sending(own);
  }

  /** Client `seat` has gone: what was on its way to it is dropped. */
  drop(seat: S): void {
    this.sending.drop(seat);
  }
}
