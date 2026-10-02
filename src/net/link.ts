/**
 * A link: the way between a server and one of its clients, as its two ends
 * see it (docs/plan D2, D6). Each end sends messages and is handed the other's;
 * neither knows what carries them: a loopback inside the page (net/loopback.ts:
 * single player's listen server) or a WebSocket (net/ws-link.ts, the client's
 * end; server/ws-host.ts, a server's); a datagram socket or a worker's port
 * take their place without either end changing, because of what a link
 * promises and what it asks:
 *
 * - **Messages are plain data** — numbers, strings, booleans, null, arrays
 *   and plain objects — so they survive a JSON round trip or a structured
 *   clone. An end may be handed the very object the other sent or a copy of
 *   it: it never writes into what it sent after sending it, and what it
 *   receives is its own to keep.
 * - **Two lanes** (D6: offered from day one). On the `reliable` lane every
 *   message arrives, once, in the order it was sent: states and their events,
 *   actions and their answers. On the `unreliable` lane a message may be
 *   lost, or arrive late or out of order, and is never sent again: only what
 *   the next message makes up for goes there (a tick's commands, each stamped
 *   with its tick).
 * - **Nothing nests by contract.** A transport may hand a message over while
 *   its receiver is still busy with the one before (the loopback does: `send`
 *   delivers before it returns); each end keeps its own order (the server's
 *   and the driver's inboxes), so neither relies on the transport for it.
 */

/** How a message travels (see the header). */
export type Lane = "reliable" | "unreliable";

/**
 * Why a link closed, as the end that closed it said: a code (a WebSocket's close codes: 1000 a plain goodbye,
 * 4000–4999 an application's own — net/ws-link.ts `CLOSE`) and a few words. A link that broke says so with a code no
 * end chose (1006).
 */
export interface Closing {
  readonly code: number;
  readonly reason: string;
}

/** A plain goodbye: what a link closed without a word is closed with. */
export const GOODBYE: Closing = { code: 1000, reason: "" };

/** How an end's unreliable lane is doing, where it has one of its own and can tell (net/lane.ts). */
export interface LaneStats {
  /** It travels as datagrams now (false: on the stream — no lane was offered, none came up, or it fell back). */
  readonly datagrams: boolean;
  /**
   * Of the datagrams the other end sent in the last second, the share that never came; and of this end's own, as the
   * other end last told (0..1; NaN: not known — the lane is on the stream, or nothing was sent).
   */
  readonly lossIn: number;
  readonly lossOut: number;
  /** Since the link opened: datagrams sent and taken; those dropped as none of this lane's (`bad`), as seen before or too old (`again`), as more than a lane takes (`flood`); messages too large for a datagram, sent on the stream (`large`). */
  readonly sent: number;
  readonly taken: number;
  readonly bad: number;
  readonly again: number;
  readonly flood: number;
  readonly large: number;
}

/** One end of a link: it sends `Out` and receives `In`. */
export interface LinkEnd<Out, In> {
  /** Neither end has closed it. */
  readonly open: boolean;
  /**
   * Its unreliable lane is one of its own now — datagrams: what is sent there may be lost or overtake, and never
   * waits behind the reliable lane (a match's server then sends its states by it: net/protocol.ts). Absent or false:
   * both lanes travel on one stream (a WebSocket; a lane that fell back to it).
   */
  readonly datagrams?: boolean;
  /** How that lane is doing, where the end can tell (a link with a lane of its own: net/lane.ts; undefined: it cannot). */
  lane?(): LaneStats | undefined;
  /** Send `message` to the other end (on a closed link: nothing). */
  send(message: Out, lane?: Lane): void;
  /**
   * Take what the other end sends: `handler` gets each message with the lane it came on. One handler an end; what
   * arrived before it was set is handed over as it is set, in order.
   */
  receive(handler: (message: In, lane: Lane) => void): void;
  /** `handler` is called once, when the link closes — whichever end closed it (at once on a link already closed) — with why. */
  onClose(handler: (why: Closing) => void): void;
  /** Close the link, saying why (default: a plain goodbye): nothing more is sent or received on either end. */
  close(why?: Closing): void;
}

/** A link's two ends: the client's sends `Up` and receives `Down`, the server's the other way round. */
export interface Link<Up, Down> {
  readonly client: LinkEnd<Up, Down>;
  readonly server: LinkEnd<Down, Up>;
}
