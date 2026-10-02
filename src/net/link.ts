/**
 * A link: the way between a server and one of its clients, as its two ends
 * see it (docs/plan D2, D6). Each end sends messages and is handed the other's;
 * neither knows what carries them. Today that is a loopback inside the page
 * (net/loopback.ts: single player's listen server); a WebSocket, a datagram
 * socket or a worker's port take its place without either end changing,
 * because of what a link promises and what it asks:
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

/** One end of a link: it sends `Out` and receives `In`. */
export interface LinkEnd<Out, In> {
  /** Neither end has closed it. */
  readonly open: boolean;
  /** Send `message` to the other end (on a closed link: nothing). */
  send(message: Out, lane?: Lane): void;
  /**
   * Take what the other end sends: `handler` gets each message with the lane it came on. One handler an end; what
   * arrived before it was set is handed over as it is set, in order.
   */
  receive(handler: (message: In, lane: Lane) => void): void;
  /** `handler` is called once, when the link closes — whichever end closed it (at once on a link already closed). */
  onClose(handler: () => void): void;
  /** Close the link: nothing more is sent or received on either end. */
  close(): void;
}

/** A link's two ends: the client's sends `Up` and receives `Down`, the server's the other way round. */
export interface Link<Up, Down> {
  readonly client: LinkEnd<Up, Down>;
  readonly server: LinkEnd<Down, Up>;
}
