/**
 * A test run of a page that joined a server (`--boot-net[=SECONDS]`, with `--query=join=ws://host:port`;
 * desktop/net-check.ts runs two at once in one server's match): once every program is built, what the page says of
 * its server (`__scrim.ext.server.status()`, src/client/join/status.ts: where its session stands, who its player is,
 * where everyone its client holds a body of stands) is posted as `{ stage: "net" }` a few times a second, for SECONDS
 * or until the answer says `end`.
 *
 * The answer may also say which way the page's player is to walk (`hold`: the move keys and nothing else, through the
 * debug API's own `__scrim.hold`) — which is how the check has one client move and looks for it in the other's
 * picture. A page whose join failed (nobody there, refused) says so the same way, once, and the run ends there.
 *
 * None of it runs outside a test run: the address the posts go to, and whose answers are heard, is the run's own
 * `--boot-report`.
 */
import type { PageRead } from "./frame-report";

/** Between two posts (ms). */
export const NET_POLL_MS = 200;
/** How long the posts go on unless the option says (s). */
export const NET_SECONDS = 120;

/** The move keys held for the page's player: -1..1 each way (x: east, y: south). */
export interface NetHold {
  readonly moveX: number;
  readonly moveY: number;
}

/** What the answer to a post asks of the app. */
export interface NetAnswer {
  /** Hold these move keys from now on; null: let go. Absent: as it was. */
  readonly hold?: NetHold | null;
  /** Enough: the run goes on to its end. */
  readonly end?: boolean;
}

/** In the page: what it says of its server, as JSON; null before the debug API is there. */
export const NET_STATUS = "(() => { const s = window.__scrim && window.__scrim.ext && window.__scrim.ext.server; return s ? JSON.stringify(s.status()) : null; })()";

const axis = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

/** What an answer asks for, whatever came back: anything that is not one asks for nothing. */
export function netAnswer(raw: unknown): NetAnswer {
  if (raw === null || typeof raw !== "object") return {};
  const { hold, end } = raw as { readonly hold?: unknown; readonly end?: unknown };
  const held = hold === null ? null : typeof hold === "object" ? { moveX: axis((hold as Partial<NetHold>).moveX), moveY: axis((hold as Partial<NetHold>).moveY) } : undefined;
  return { ...(held !== undefined ? { hold: held } : {}), ...(end === true ? { end: true } : {}) };
}

/** In the page: its player walks that way from the next tick on (null: the keys are the player's own again). */
export const holdScript = (hold: NetHold | null): string => `window.__scrim && window.__scrim.hold(${hold ? JSON.stringify({ moveX: axis(hold.moveX), moveY: axis(hold.moveY) }) : "null"})`;

/** What the page said of its server (`NET_STATUS`'s JSON), or null when it said nothing that reads. */
export function netStatusOf(raw: unknown): Readonly<Record<string, unknown>> | null {
  if (typeof raw !== "string") return null;
  try {
    const status = JSON.parse(raw) as unknown;
    return status !== null && typeof status === "object" ? (status as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Post what the page says of its server every NET_POLL_MS for `seconds`, or until an answer says `end` — holding the
 * move keys each answer names. `ask` posts and gives the answer's JSON (null: none); `gone`: the window is no more.
 */
export async function netReport(read: PageRead, ask: (body: Record<string, unknown>) => Promise<unknown>, seconds: number, gone: () => boolean): Promise<void> {
  const until = Date.now() + seconds * 1000;
  const free = holdScript(null);
  let held = free;
  while (Date.now() < until && !gone()) {
    const answer = netAnswer(await ask({ stage: "net", at: Date.now(), status: netStatusOf(await read(NET_STATUS)) }));
    if (answer.hold !== undefined) {
      const code = holdScript(answer.hold);
      if (code !== held) await read(code);
      held = code;
    }
    if (answer.end) break;
    await sleep(NET_POLL_MS);
  }
  if (held !== free && !gone()) await read(free);
}
