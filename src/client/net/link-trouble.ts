/**
 * How the link of a match on a server elsewhere stands, as the player is told it (client/systems/link-notice.ts; CS
 * the yardstick: its "connection problem" line): up — nothing is said —; **quiet** — the server, which speaks all
 * along (its echoes: server/latency.ts), has said nothing for a while: the picture stands, and says why —; or
 * **lost** — the link dropped and the client is coming back on another (client/join/join.ts), for as long as the
 * server holds its seat. Pure: the figures in, the words out (`linkLine`).
 */

/** The link's trouble: quiet for `seconds`, or lost `seconds` ago with the seat held `left` seconds more. */
export interface LinkTrouble {
  readonly phase: "quiet" | "lost";
  readonly seconds: number;
  readonly left: number;
}

/** A server that has said nothing for this long is said to be quiet (ms): a beat of its echoes missed several times over. */
export const QUIET_MS = 1500;

/** The trouble of a link the server has said nothing on for `quietMs`, or lost `lostMs` ago with its seat held `holdS` (null: it is up). */
export function linkTrouble(quietMs: number, lost: { readonly ms: number; readonly holdS: number } | null): LinkTrouble | null {
  if (lost) {
    const seconds = Math.max(0, lost.ms / 1000);
    return { phase: "lost", seconds, left: Math.max(0, lost.holdS - seconds) };
  }
  return quietMs >= QUIET_MS ? { phase: "quiet", seconds: quietMs / 1000, left: 0 } : null;
}

/** The line the player reads: "Connection problem · 3 s", "Connection lost · reconnecting 12 s" (whole seconds, as a clock counts them). */
export function linkLine(t: LinkTrouble): { readonly title: string; readonly detail: string } {
  if (t.phase === "quiet") return { title: "Connection problem", detail: `${Math.floor(t.seconds)} s` };
  return { title: "Connection lost", detail: `reconnecting ${Math.max(0, Math.ceil(t.left))} s` };
}
