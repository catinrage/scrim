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
 * And it may ask the page to be driven as a player drives it (`do`: desktop/host-check.ts hosts a game through the
 * menu's own path so): a few named steps, each a fixed call of the page's debug API with arguments checked here — a
 * menu's action, a row stepped or pressed, digits typed on the port's line, a side picked, the pause menu, the way
 * back to the main menu — and for the window's picture as it is now (`shot`). No answer runs words of its own.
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

/** A step the page is driven by (see the header): each a call of its debug API. */
export type NetDo =
  /** A menu's action, as a device would give it (`__scrim.ext.shell.act`). */
  | { readonly op: "nav"; readonly action: "up" | "down" | "left" | "right" | "accept" | "back" }
  /** A click on a setup row's step back (−1) or on (1), and a click on a row (`__scrim.ext.shell.step`, `.press`). */
  | { readonly op: "step"; readonly row: number; readonly dir: 1 | -1 }
  | { readonly op: "press"; readonly row: number }
  /** Digits typed on the port's line of Host a game (`__scrim.ext.shell.type`). */
  | { readonly op: "port"; readonly port: number }
  /** The team pick answered: a team in play, or null — the server's choice (`__scrim.ext.server.pick`). */
  | { readonly op: "pick"; readonly side: number | null }
  /** The pause menu opened, or left (`__scrim.ext.ui.key`). */
  | { readonly op: "key"; readonly key: "pause" | "back" }
  /** Back to the main menu (`__scrim.ext.session.leave`). */
  | { readonly op: "leave" };

/** What the answer to a post asks of the app. */
export interface NetAnswer {
  /** Hold these move keys from now on; null: let go. Absent: as it was. */
  readonly hold?: NetHold | null;
  /** Enough: the run goes on to its end. */
  readonly end?: boolean;
  /** Drive the page: these steps, in order (`DO_MOST` at most). */
  readonly do?: readonly NetDo[];
  /** Post the window's picture as it is now. */
  readonly shot?: boolean;
}

/** The most steps one answer may ask for. */
export const DO_MOST = 16;

/**
 * In the page: what it says of its server — and, while its main menu is up, where that stands (`shell`: its level,
 * the row in focus, the game being set up to host) —, as JSON; null before the debug API is there.
 */
export const NET_STATUS =
  "(() => { const s = window.__scrim && window.__scrim.ext && window.__scrim.ext.server; const m = window.__scrim && window.__scrim.ext && window.__scrim.ext.shell; return s ? JSON.stringify(Object.assign({}, s.status(), { shell: m ? m.state() : null })) : null; })()";

const axis = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

const NAV: readonly string[] = ["up", "down", "left", "right", "accept", "back"];
const row = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 64;

/** A step, whatever came back: one of the steps with arguments of their kinds and ranges, or null. */
export function netDo(raw: unknown): NetDo | null {
  if (raw === null || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  if (d.op === "nav") return typeof d.action === "string" && NAV.includes(d.action) ? { op: "nav", action: d.action as Extract<NetDo, { op: "nav" }>["action"] } : null;
  if (d.op === "step") return row(d.row) && (d.dir === 1 || d.dir === -1) ? { op: "step", row: d.row, dir: d.dir } : null;
  if (d.op === "press") return row(d.row) ? { op: "press", row: d.row } : null;
  if (d.op === "port") return typeof d.port === "number" && Number.isInteger(d.port) && d.port >= 1 && d.port <= 65535 ? { op: "port", port: d.port } : null;
  if (d.op === "pick") return d.side === null || row(d.side) ? { op: "pick", side: d.side } : null;
  if (d.op === "key") return d.key === "pause" || d.key === "back" ? { op: "key", key: d.key } : null;
  return d.op === "leave" ? { op: "leave" } : null;
}

/** In the page: step `d`, as a call of its debug API (nothing where the part of it the step is for is not there). */
export function doScript(d: NetDo): string {
  const shell = "window.__scrim && window.__scrim.ext && window.__scrim.ext.shell && window.__scrim.ext.shell";
  if (d.op === "nav") return `${shell}.act(${JSON.stringify(d.action)})`;
  if (d.op === "step") return `${shell}.step(${d.row}, ${d.dir})`;
  if (d.op === "press") return `${shell}.press(${d.row})`;
  if (d.op === "port") return `${shell}.type("port", ${JSON.stringify(String(d.port))})`;
  if (d.op === "pick") return `window.__scrim && window.__scrim.ext && window.__scrim.ext.server && window.__scrim.ext.server.pick(${d.side === null ? "null" : d.side})`;
  if (d.op === "key") return `window.__scrim && window.__scrim.ext && window.__scrim.ext.ui && window.__scrim.ext.ui.key(${JSON.stringify(d.key)})`;
  return "window.__scrim && window.__scrim.ext && window.__scrim.ext.session && window.__scrim.ext.session.leave()";
}

/** What an answer asks for, whatever came back: anything that is not one asks for nothing. */
export function netAnswer(raw: unknown): NetAnswer {
  if (raw === null || typeof raw !== "object") return {};
  const { hold, end, do: steps, shot } = raw as { readonly hold?: unknown; readonly end?: unknown; readonly do?: unknown; readonly shot?: unknown };
  const held = hold === null ? null : typeof hold === "object" ? { moveX: axis((hold as Partial<NetHold>).moveX), moveY: axis((hold as Partial<NetHold>).moveY) } : undefined;
  const asked = Array.isArray(steps) ? steps.slice(0, DO_MOST).map(netDo).filter((d): d is NetDo => d !== null) : [];
  return { ...(held !== undefined ? { hold: held } : {}), ...(end === true ? { end: true } : {}), ...(asked.length > 0 ? { do: asked } : {}), ...(shot === true ? { shot: true } : {}) };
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
 * move keys each answer names, driving the page by the steps it asks for, and posting the window's picture when it
 * asks (`shot`: how the picture is taken and posted; absent: none is). `ask` posts and gives the answer's JSON (null:
 * none); `gone`: the window is no more.
 */
export async function netReport(read: PageRead, ask: (body: Record<string, unknown>) => Promise<unknown>, seconds: number, gone: () => boolean, shot?: () => Promise<void>): Promise<void> {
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
    for (const step of answer.do ?? []) await read(doScript(step));
    if (answer.shot && shot && !gone()) await shot();
    if (answer.end) break;
    await sleep(NET_POLL_MS);
  }
  if (held !== free && !gone()) await read(free);
}
