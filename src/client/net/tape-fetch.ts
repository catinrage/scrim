/**
 * Replay files a client is sent by its server (docs/plan D23; net/protocol.ts `TapeMessage`): the pieces put
 * together as they come, each file whole once its last piece is in — for whoever keeps it (client/session/replays.ts:
 * the player's store) — and how the newest one stands (`latest`: the results screen's "Downloading… 40 %").
 *
 * What arrives is untrusted data: a name that is no store's, a size past what a replay may be, a piece out of order,
 * text that is no base64, more than the size said — the file is given up, and `latest` says it came broken. Nothing
 * here is thrown on, and nothing is kept but what a replay file may be.
 */
import { fromBase64 } from "../../net/base64";
import type { TapeMessage } from "../../net/protocol";
import { isTapeName, TAPE_FILE_MOST } from "../../replay/header";

/** A file that came whole. */
export interface FetchedTape {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** How the newest file asked for stands. */
export interface FetchState {
  readonly name: string;
  readonly size: number;
  /** Bytes in so far. */
  readonly got: number;
  /** It is whole. */
  readonly done: boolean;
  /** It will not come whole: why, in a sentence (the server's words, or that it came broken). */
  readonly refused?: string;
}

/** Files coming at once, at most (the server sends no more than a couple a client). */
const COMING_MOST = 4;
/** Whole files kept until whoever keeps them takes them. */
const READY_MOST = 4;

interface Coming {
  readonly name: string;
  readonly size: number;
  readonly bytes: Uint8Array;
  got: number;
}

export class TapeFetches {
  private readonly coming = new Map<number, Coming>();
  private readonly ready: FetchedTape[] = [];
  /** How the newest file stands (null: none was sent yet). */
  latest: FetchState | null = null;
  /** How many files have come whole, or been given up (whoever shows them sees a new word by it). */
  said = 0;

  /** A piece of a file (see the header). */
  take(m: TapeMessage): void {
    const id = m.id;
    if (!Number.isSafeInteger(id)) return;
    const name = isTapeName(m.name) ? m.name : "";
    if (typeof m.refused === "string") {
      this.coming.delete(id);
      return this.end({ name, size: 0, got: 0, done: false, refused: m.refused.slice(0, 300) });
    }
    let file = this.coming.get(id);
    if (!file) {
      // A file's first piece: what it says of the whole is held to what a replay may be.
      if (name === "" || !Number.isSafeInteger(m.size) || m.size < 0 || m.size > TAPE_FILE_MOST || m.at !== 0) return this.end({ name, size: 0, got: 0, done: false, refused: "The replay came broken: it is not a file a replay may be." });
      if (this.coming.size >= COMING_MOST) this.coming.delete(this.coming.keys().next().value!);
      file = { name, size: m.size, bytes: new Uint8Array(m.size), got: 0 };
      this.coming.set(id, file);
    }
    const piece = fromBase64(m.data);
    if (m.name !== file.name || m.size !== file.size || m.at !== file.got || !piece || file.got + piece.length > file.size) {
      this.coming.delete(id);
      return this.end({ name: file.name, size: file.size, got: file.got, done: false, refused: "The replay came broken: a piece of it was not the one that follows." });
    }
    file.bytes.set(piece, file.got);
    file.got += piece.length;
    if (file.got < file.size) {
      this.latest = { name: file.name, size: file.size, got: file.got, done: false };
      return;
    }
    this.coming.delete(id);
    this.ready.push({ name: file.name, bytes: file.bytes });
    if (this.ready.length > READY_MOST) this.ready.shift();
    this.end({ name: file.name, size: file.size, got: file.got, done: true });
  }

  /** The files that came whole since the last call, oldest first (each handed out once). */
  drain(): FetchedTape[] {
    return this.ready.splice(0);
  }

  /** Files still coming. */
  get pending(): number {
    return this.coming.size;
  }

  private end(state: FetchState): void {
    this.latest = state;
    this.said++;
  }
}
