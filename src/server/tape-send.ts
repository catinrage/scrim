/**
 * Replay files sent to the clients that asked for them (docs/plan D23; net/protocol.ts `TapeMessage`): a server's
 * console queues one (`replay_get`: server/admin/runs-replays.ts) and its match server sends it on the client's
 * reliable lane, a piece at a time, between two ticks (server/match-server.ts `advance`).
 *
 * **Never in a tick's way.** What goes out is held to two shares of the link, each a budget of bytes that fills with
 * real time: a client's own (`TAPE_RATE`) and everyone's together (`TAPES_RATE`) — so a match's end, when everyone
 * asks at once, costs the host's uplink no more than a few states' worth, and each call sends a few pieces at most.
 * The clients take turns, a piece each.
 *
 * **Bounded.** A client has at most `TAPES_QUEUED` files under way (more is refused, in words); one that leaves takes
 * its own with it.
 *
 * Plain TypeScript: no clock of its own (the time that passed is handed in), no socket — the match server sends.
 */
import { toBase64 } from "../net/base64";
import { TAPE_PIECE, type TapeMessage } from "../net/protocol";

/** Bytes a second one client is sent of replay files, and all of them together. */
export const TAPE_RATE = 64 * 1024;
export const TAPES_RATE = 256 * 1024;
/** Files a client may have under way at once. */
export const TAPES_QUEUED = 2;
/** The most a budget holds while nothing is sent (seconds of its rate): a burst after a pause is no larger. */
const BURST_S = 0.25;

/** A tape message without its number among the client's messages (the match server numbers what it sends). */
export type TapePiece = Omit<TapeMessage, "n">;

interface Transfer {
  readonly id: number;
  readonly name: string;
  readonly bytes: Uint8Array;
  at: number;
}

interface Queue {
  readonly files: Transfer[];
  /** Bytes it may be sent now. */
  allowance: number;
}

export class TapeSending<S> {
  private readonly queues = new Map<S, Queue>();
  private all = 0;
  private next = 1;
  /** Where the last round of turns stopped: the next starts after it. */
  private turn = 0;

  /** Files under way, all clients together (tests, the status). */
  get pending(): number {
    let n = 0;
    for (const q of this.queues.values()) n += q.files.length;
    return n;
  }

  /** Is client `seat` still being sent something? */
  sending(seat: S): boolean {
    return (this.queues.get(seat)?.files.length ?? 0) > 0;
  }

  /** Send `bytes` — a replay file named `name` — to `seat`: its transfer's number, or why not (it has as many under way as it may). */
  queue(seat: S, name: string, bytes: Uint8Array): number | { readonly refused: string } {
    let q = this.queues.get(seat);
    if (!q) this.queues.set(seat, (q = { files: [], allowance: TAPE_RATE * BURST_S }));
    if (q.files.length >= TAPES_QUEUED) return { refused: `${TAPES_QUEUED} replays are on their way to you already: wait for them.` };
    const id = this.next++;
    q.files.push({ id, name, bytes: bytes.slice(), at: 0 });
    return id;
  }

  /** A transfer that cannot be made: the piece that says why (with a number of its own). */
  refusal(name: string, why: string): TapePiece {
    return { t: "tape", id: this.next++, name, size: 0, at: 0, data: "", refused: why };
  }

  /** Client `seat` has gone: what was on its way to it is dropped. */
  drop(seat: S): void {
    this.queues.delete(seat);
  }

  /**
   * `seconds` of real time have passed: the budgets fill, and every client whose own and everyone's allow it is sent
   * its next pieces (`send`), in turns. `alive`: is the client still there (one that is not is dropped).
   */
  pump(seconds: number, send: (seat: S, piece: TapePiece) => void, alive: (seat: S) => boolean): void {
    if (this.queues.size === 0) {
      this.all = TAPES_RATE * BURST_S;
      return;
    }
    const dt = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    this.all = Math.min(TAPES_RATE * BURST_S, this.all + TAPES_RATE * dt);
    for (const [seat, q] of this.queues) {
      if (!alive(seat)) this.queues.delete(seat);
      else q.allowance = Math.min(Math.max(TAPE_RATE * BURST_S, TAPE_PIECE), q.allowance + TAPE_RATE * dt);
    }
    const seats = [...this.queues.keys()];
    // A piece each, in turns, while there is room for one.
    for (let round = 0, sent = true; sent && seats.length > 0; round++) {
      sent = false;
      for (let k = 0; k < seats.length; k++) {
        const seat = seats[(this.turn + k) % seats.length]!;
        const q = this.queues.get(seat);
        const file = q?.files[0];
        if (!q || !file) continue;
        const size = Math.min(TAPE_PIECE, file.bytes.length - file.at);
        if (size > q.allowance || size > this.all) continue;
        q.allowance -= size;
        this.all -= size;
        send(seat, { t: "tape", id: file.id, name: file.name, size: file.bytes.length, at: file.at, data: toBase64(file.bytes.subarray(file.at, file.at + size)) });
        file.at += size;
        if (file.at >= file.bytes.length) q.files.shift();
        if (q.files.length === 0) this.queues.delete(seat);
        sent = true;
      }
      this.turn = (this.turn + 1) % Math.max(1, seats.length);
    }
  }
}
