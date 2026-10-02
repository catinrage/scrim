/**
 * What a match costs on the wire, counted (not a test file itself: tests/net-budget.test.ts holds the budget with
 * it, tools/net-bytes.ts prints it): a bot match behind a real server, a client seated at every soldier — each a
 * player who plays as that bot does, sent what its player may know — and every message that goes down each link
 * packed as a socket's link packs it (net/wire/).
 *
 * Beside the bytes that do travel, the same shares are sent two older ways, so that each step's worth can be read
 * off one run: as the JSON of a patch that knows of no step and no precision (what travelled before there was a
 * wire), and as that same patch packed (the format alone).
 */
import { diffInto, shadowOf, type Shadow, type StatePatch } from "../src/net/delta";
import type { ServerMessage, WireEvent } from "../src/net/protocol";
import { dictionary, newSession, Packer, Wire, Writer, type Session } from "../src/net/wire";
import type { ServerOptions } from "../src/server/match-server";
import type { MatchRecipe } from "../src/sim/recipe";
import { TICK_RATE } from "../src/sim/types";
import { Rng } from "../src/core/rng";
import { play, type WireMatch } from "./wire-matches";

/** Bytes a second, a client. */
export interface Rate {
  /** Everything a client is sent after its hello. */
  readonly down: number;
  /** Of that: the patches, the events, and the rest of each message (its counts, how the client's commands arrived). */
  readonly patch: number;
  readonly events: number;
  readonly envelope: number;
}

export interface Measured {
  readonly clients: number;
  readonly seconds: number;
  /** The mean over the clients, and the client sent the most. */
  readonly mean: Rate;
  readonly worst: number;
  /**
   * The same shares as they travelled before: the JSON of a plain patch and of the events (characters a second, a
   * client) … (Read it off a run that is not `precise`: the plain patch is made of what the client holds.)
   */
  readonly json: number;
  /** … and that plain patch packed, with the events as they travel now: the format alone, nothing stepping by itself. */
  readonly packedPlain: number;
  /** The hello, bytes (the mean over the clients). */
  readonly hello: number;
  /** Of the states, the share that travelled as datagrams, and the largest of those (bytes, with its header). */
  readonly loose: number;
  readonly largest: number;
  /** The patches' bytes by field ("soldiers[].x"), when asked for: bytes a second, a client. */
  readonly fields: ReadonlyMap<string, number>;
  /** The events' bytes by type, when asked for. */
  readonly types: ReadonlyMap<string, number>;
}

export interface MeasureOptions {
  readonly seconds: number;
  /** The server's way of sending (net/state-plan.ts): what a server elsewhere sends by default here. */
  readonly server?: Pick<ServerOptions, "known" | "precise" | "bases">;
  /** Each client is sent everything (no interest filter). */
  readonly whole?: boolean;
  readonly drive?: WireMatch["drive"];
  /** Count the patches' bytes by field and the events' by type. */
  readonly detail?: boolean;
  /** Count the older ways beside (`json`, `packedPlain`): slower — every client's state is copied every tick. */
  readonly before?: boolean;
  /**
   * The states travel as datagrams (net/protocol.ts), each client saying what it holds as that stood `acks` ticks ago
   * (a round trip), and counted with `header` bytes more: what the lane puts before a datagram (net/lane.ts). `loss`:
   * the share of them lost on the way down (what is counted is what was sent).
   */
  readonly lane?: { readonly acks: number; readonly header: number; readonly loss?: number };
}

const wire = new Wire(dictionary());
const scratch = new Writer();
const packer = new Packer(scratch, dictionary());

/** The bytes a patch node takes on the wire. */
function nodeSize(node: unknown): number {
  scratch.rewind(0);
  packer.node(node, 0);
  return scratch.at;
}

function keySize(key: string): number {
  scratch.rewind(0);
  packer.key(key);
  return scratch.at;
}

/**
 * A patch's bytes, by the field they are for: a list's and a record's own bytes (tags, counts, places) under "(…)".
 * `own`: is the soldier at this place of the list (`at`), or of this id (`id`), the client's own? — its fields are
 * counted apart ("soldiers[own]").
 */
function byField(node: unknown, path: string, into: Map<string, number>, own: (at: number, id: number) => boolean): void {
  const add = (where: string, bytes: number): void => void into.set(where, (into.get(where) ?? 0) + bytes);
  if (node === null || typeof node !== "object") return add(path, nodeSize(node));
  const p = node as { s?: unknown; o?: Record<string, unknown>; d?: unknown; a?: unknown[]; n?: unknown; u?: unknown[]; l?: unknown[] };
  if (p.o !== undefined && p.a === undefined && p.u === undefined) {
    let inside = 0;
    for (const k in p.o) {
      const size = keySize(k) + nodeSize(p.o[k]);
      inside += size;
      const child = p.o[k];
      const leaf = child === null || typeof child !== "object";
      if (leaf) add(`${path}.${k}`, size);
      else {
        add(`${path}.${k}`, keySize(k));
        byField(child, `${path}.${k}`, into, own);
      }
    }
    return add(`${path} (records)`, nodeSize(node) - inside);
  }
  if (Array.isArray(p.a) || Array.isArray(p.u)) {
    const pairs = (p.a ?? p.u)!;
    let inside = 0;
    for (let j = 1; j < pairs.length; j += 2) {
      inside += nodeSize(pairs[j]);
      const which = path === ".soldiers" ? ((p.a ? own(pairs[j - 1] as number, -1) : own(-1, pairs[j - 1] as number)) ? "[own]" : "[other]") : "[]";
      byField(pairs[j], `${path}${which}`, into, own);
    }
    return add(`${path} (list)`, nodeSize(node) - inside);
  }
  // A value brought whole (a record come into view, a list replaced).
  add(`${path} (whole)`, nodeSize(node));
}

/** Play `recipe` with a client at every soldier and count what each is sent (see the header). */
export function measure(recipe: MatchRecipe, o: MeasureOptions): Measured {
  const fields = new Map<string, number>();
  const types = new Map<string, number>();
  interface Tally {
    down: number;
    patch: number;
    events: number;
    hello: number;
    json: number;
    plain: number;
    shadow: Shadow | null;
    /** What its link's states stand to (net/wire/messages.ts): each is packed as the next one. */
    session: Session;
  }
  const tallies: Tally[] = [];
  const of = (seat: number): Tally => (tallies[seat] ??= { down: 0, patch: 0, events: 0, hello: 0, json: 0, plain: 0, shadow: null, session: newSession() });
  const eventsSize = (events: readonly WireEvent[], tick: number): number => wire.pack({ t: "state", n: 0, tick, step: tick, ack: tick, held: 0, events }).length - wire.pack({ t: "state", n: 0, tick, step: tick, ack: tick, held: 0, events: [] }).length;
  let states = 0;
  let loose = 0;
  let largest = 0;
  const isDatagram = (m: unknown): m is ServerMessage => (m as ServerMessage).t === "state" && (m as { n: number }).n === 0;
  /** A message is on its way down to client `seat`: counted as it is sent (a datagram may never arrive). */
  const count = (seat: number, m: ServerMessage): void => {
    const t = of(seat);
    // (A datagram stands by itself: no state before it to stand to, and the lane's own header before it.)
    const datagram = isDatagram(m);
    const size = datagram ? wire.pack(m, null).length + (o.lane?.header ?? 0) : wire.pack(m, t.session).length;
    if (m.t === "state") states++;
    if (datagram) {
      loose++;
      largest = Math.max(largest, size);
    }
    if (m.t === "hello") {
      t.hello += size;
      return;
    }
    t.down += size;
    if (m.t !== "state") return;
    const patch = m.patch === undefined ? 0 : nodeSize(m.patch);
    const events = m.events.length > 0 ? eventsSize(m.events, m.tick) : 0;
    t.patch += patch;
    t.events += events;
    // (As JSON: the events' own characters, less the list's brackets — the message they came in is counted below.)
    t.json += JSON.stringify(m.events).length - 2;
    if (!o.detail) return;
    if (m.patch) {
      // (The client's copy as the patch leaves it: where its own soldier stands in its list.)
      const held = played.server.heldBy(played.seats[seat]!)?.soldiers ?? [];
      const me = played.seats[seat]!.soldier;
      byField(m.patch, "", fields, (at, id) => (at >= 0 ? held[at]?.id === me : id === me));
    }
    for (const e of m.events) types.set(e.type, (types.get(e.type) ?? 0) + eventsSize([e], m.tick));
  };
  // (What arrives is counted as it arrives; a datagram as it is sent, by the link's own question of whether it is lost.)
  const onDown = (seat: number, m: ServerMessage): void => {
    if (!o.lane || !isDatagram(m)) count(seat, m);
  };
  const dice = new Rng(0x1055);
  const loss = o.lane?.loss ?? 0;
  const link = (seat: number) => ({
    datagrams: true,
    lose: (m: unknown, toward: string): boolean => {
      if (toward !== "client") return false;
      if (isDatagram(m)) count(seat, m);
      return loss > 0 && dice.chance(loss);
    },
  });
  const played = play(recipe, { ...(o.whole ? { whole: true } : {}), ...(o.drive ? { drive: o.drive } : {}), ...(o.lane ? { link, acks: o.lane.acks } : {}), talk: true, server: { known: true, ...o.server }, onDown });
  // The same shares, the way they travelled before: each client's own plain shadow, patched tick by tick.
  const { server, seats } = played;
  const ticks = Math.round(o.seconds * TICK_RATE);
  for (let i = 0; i < ticks; i++) {
    played.step();
    if (!o.before) continue;
    for (const [seat, view] of seats.entries()) {
      const t = of(seat);
      const held = server.heldBy(view);
      if (!held) continue;
      // (What the server holds that the client has is its share, cut: the plain way is measured on the same.)
      if (t.shadow === null) {
        t.shadow = shadowOf(held);
        continue;
      }
      const patch: StatePatch | null = diffInto(t.shadow, held);
      const message = { t: "state", n: i, tick: i, step: i, ack: i, held: 0, patch, events: [] };
      t.json += JSON.stringify(message).length;
      t.plain += wire.pack(message).length;
    }
  }
  const n = tallies.length;
  const per = (pick: (t: Tally) => number): number => tallies.reduce((sum, t) => sum + pick(t), 0) / n / o.seconds;
  const down = per((t) => t.down);
  const patch = per((t) => t.patch);
  const events = per((t) => t.events);
  for (const [k, v] of fields) fields.set(k, v / n / o.seconds);
  for (const [k, v] of types) types.set(k, v / n / o.seconds);
  return {
    clients: n,
    seconds: o.seconds,
    mean: { down, patch, events, envelope: down - patch - events },
    worst: Math.max(...tallies.map((t) => t.down)) / o.seconds,
    json: per((t) => t.json),
    packedPlain: per((t) => t.plain) + events,
    hello: per((t) => t.hello) * o.seconds,
    loose: states > 0 ? loose / states : 0,
    largest,
    fields,
    types,
  };
}
