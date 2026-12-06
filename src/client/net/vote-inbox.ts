/**
 * Client-side inbox for end-of-match map & mode voting (`src/server/map-vote.ts`).
 *
 * Receives `voteStart` and `voteState` messages from the server, exposes the latest
 * vote snapshot (`current`) with a monotonic `version` for zero-churn DOM updates,
 * and sends `voteCast` when the player clicks a candidate or presses `1–4`.
 */
import type { VoteCandidate, VoteCastMessage, VoteStartMessage, VoteStateMessage } from "../../net/protocol";

export interface MapVoteState {
  readonly id: number;
  readonly candidates: readonly VoteCandidate[];
  readonly tallies: readonly number[];
  readonly left: number;
  readonly yours: number;
  readonly voters: number;
  readonly winner?: number;
}

export class VoteInbox {
  private state: MapVoteState | null = null;
  private rev = 0;

  constructor(private readonly send: (message: VoteCastMessage) => void) {}

  /** Active vote state, or null when no vote is open. */
  get current(): MapVoteState | null {
    return this.state;
  }

  /** Monotonic revision counter bumped on every incoming update or reset. */
  get version(): number {
    return this.rev;
  }

  /** True when a vote is open and still accepting votes. */
  get open(): boolean {
    return this.state !== null && this.state.winner === undefined;
  }

  /** Apply an incoming `voteStart` or `voteState` message from the server. */
  take(message: VoteStartMessage | VoteStateMessage): void {
    if (message.t === "voteStart") {
      this.state = {
        id: message.id,
        candidates: message.candidates,
        tallies: new Array<number>(message.candidates.length).fill(0),
        left: message.seconds,
        yours: -1,
        voters: 0,
      };
      this.rev++;
      return;
    }
    if (!this.state || this.state.id !== message.id) return;
    this.state = {
      id: this.state.id,
      candidates: this.state.candidates,
      tallies: message.tallies,
      left: message.left,
      yours: message.yours,
      voters: message.voters,
      ...(message.winner !== undefined ? { winner: message.winner } : {}),
    };
    this.rev++;
  }

  /** Cast or change this client's vote to candidate index `choice` (0..candidates.length-1). */
  cast(choice: number): boolean {
    const cur = this.state;
    if (!cur || cur.winner !== undefined) return false;
    if (!Number.isInteger(choice) || choice < 0 || choice >= cur.candidates.length) return false;
    if (cur.yours === choice) return false;
    this.send({ t: "voteCast", id: cur.id, choice });
    return true;
  }

  /** Clear active vote state (on match reset or relink). */
  clear(): void {
    if (this.state === null) return;
    this.state = null;
    this.rev++;
  }
}
