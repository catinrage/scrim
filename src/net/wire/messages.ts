/**
 * A message as bytes (net/wire/index.ts has the format whole): one head byte
 * — what kind of frame it is in its low four bits, four flags of that kind's
 * in its high ones — and the kind's body.
 *
 * - **a value** (0): any message, as the plain value it is (net/wire/values.ts).
 *   What every message without a frame of its own travels as, and any message
 *   that does not fit its frame — so a message of a new kind, or one with a
 *   field its frame cannot hold, still travels.
 * - **a hello** (1): a message whose `t` is "hello", either way. Before the
 *   value: the format's version, the dictionary's hash and the protocol the
 *   message names — read first, so that two builds find out they differ
 *   before either reads a word of the other's.
 * - **plain** (2): a value packed with no dictionary, every string inline: a
 *   message both builds must be able to read (`t: "refused"`).
 * - **a state** (3): a `StateMessage` (net/protocol.ts). Its counts as they
 *   stand to its `step` (flags: the tick is the step, the acknowledgement is,
 *   nothing held, no events), its patch by the patch's own tags, its events
 *   each as its type's word, its tick's distance from the state's, its number
 *   and its fields. On a link — where every message arrives, in order — a
 *   state is **the next one** (5): its step and its number as they stand to
 *   those of the state before it (`Session`), a byte each however long the
 *   match has run. A state that says its number among the states, the one
 *   it stands to or its events' (one that travels as a datagram:
 *   net/protocol.ts) is **a numbered one** (6): the same, with those counts —
 *   its number as it stands to its step, its base as it stands to its number.
 * - **commands** (4): a `CommandsMessage` (net/wire/commands.ts): each
 *   command's usual fields in their order with no key, and of a command
 *   sent again — the same soldier's of the tick before, in the same message —
 *   only what differs from the one before it; with what the client holds of
 *   its states (7).
 *
 * A frame keeps a message's keys in their order — an object is the same
 * object on the other side, to the canonical hash (sim/hash.ts) — by holding
 * it against the frame's own list (`fit`): a key the list does not know
 * travels after the rest with its place (`extras`); a message whose keys
 * stand another way is not this frame's, and travels as a value.
 */
import { folds, WireFault } from "./bytes";
import { FORMAT, type Dictionary } from "./dictionary";
import { fieldsOf, type Packer, type Unpacker } from "./values";

export const FRAME = { Value: 0, Hello: 1, Plain: 2, State: 3, Commands: 4, StateNext: 5, StateNumbered: 6, CommandsHeld: 7, VoteStart: 8, VoteCast: 9, VoteState: 10 } as const;

/**
 * What the states of one way of a link stand to (see the header: "a state"): the step and the number of the last one
 * that went that way. Each end of a link keeps one for what it sends on the reliable lane and one for what it is
 * sent: a state then travels as the next one — a byte for how far its step is on, a byte for its number.
 */
export interface Session {
  step: number;
  n: number;
}

export const newSession = (): Session => ({ step: 0, n: 0 });

export type Rec = Record<string, unknown>;

export const plain = (v: unknown): v is Rec => v !== null && typeof v === "object" && !Array.isArray(v);
export const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER && (v !== 0 || 1 / v > 0);
const whole = (v: unknown): v is number => typeof v === "number" && folds(v);

/** How an object stands to a frame's list of keys: which of them it has (a bit each), and its other keys, each with its place (place, key, value …). */
interface Fit {
  readonly mask: number;
  readonly extras: unknown[] | null;
}

/** `o` held against `keys` (see the header); null: its keys stand in another order than the list's. */
export function fit(o: Rec, keys: readonly string[]): Fit | null {
  let mask = 0;
  let at = 0;
  let place = 0;
  let extras: unknown[] | null = null;
  for (const k in o) {
    const v = o[k];
    if (v === undefined) continue;
    let j = at;
    while (j < keys.length && keys[j] !== k) j++;
    if (j < keys.length) {
      mask |= 1 << j;
      at = j + 1;
    } else if (keys.includes(k)) return null;
    else (extras ??= []).push(place, k, v);
    place++;
  }
  return { mask, extras };
}

/** An object of `keys` (those of `mask`, their values in `values` by the key's index) with `extras` back in their places. */
export function unfit(keys: readonly string[], mask: number, values: readonly unknown[], extras: readonly unknown[] | null): Rec {
  const out: Rec = {};
  let e = 0;
  let place = 0;
  const n = extras ? extras.length : 0;
  for (let i = 0; i < keys.length; i++) {
    if ((mask & (1 << i)) === 0) continue;
    while (e < n && extras![e] === place) {
      out[extras![e + 1] as string] = extras![e + 2];
      e += 3;
      place++;
    }
    out[keys[i]!] = values[i];
    place++;
  }
  for (; e < n; e += 3) out[extras![e + 1] as string] = extras![e + 2];
  return out;
}

export function packExtras(p: Packer, extras: readonly unknown[]): void {
  p.w.varuint(extras.length / 3);
  for (let e = 0; e < extras.length; e += 3) {
    p.w.varuint(extras[e] as number);
    p.key(extras[e + 1] as string);
    p.value(extras[e + 2], 1);
  }
}

export function unpackExtras(u: Unpacker): unknown[] {
  const n = u.r.count(3);
  const out = new Array<unknown>(n * 3);
  for (let e = 0; e < n; e++) {
    out[e * 3] = u.r.varuint();
    const k = u.r.varuint();
    if (k === 0) throw new WireFault("a key that is none");
    out[e * 3 + 1] = u.key(k);
    out[e * 3 + 2] = u.value(1);
  }
  return out;
}

// ---------------------------------------------------------------- a state

const STATE_KEYS = ["t", "n", "tick", "step", "ack", "held", "of", "lead", "patch", "snapshot", "events", "answers", "you", "count", "said", "from"] as const;
const S = { t: 1, n: 2, tick: 4, step: 8, ack: 16, held: 32, of: 64, lead: 128, patch: 256, snapshot: 512, events: 1024, answers: 2048, you: 4096, count: 8192, said: 16384, from: 32768 } as const;
/** A numbered state's own flags (a byte after its optional keys'): which of its counts it has, and that it has no number among the reliable lane's messages (`n` is 0: a datagram). */
const SN = { count: 1, said: 2, from: 4, loose: 8 } as const;
const STATE_NEEDS = S.t | S.n | S.tick | S.step | S.ack | S.held | S.events;
/** A state's flags (the head's high bits), and which of its optional keys it has (a byte after the head). */
const SF = { NoEvents: 1, TickIsStep: 2, AckIsStep: 4, NoneHeld: 8 } as const;
/** (`fields`: its patch is the usual `{o}`, and travels as those fields with no tag.) */
const SO = { of: 1, lead: 2, patch: 4, snapshot: 8, answers: 16, extras: 32, fields: 64, you: 128 } as const;
/** The largest number an event may have within its tick (its low bit travels with it). */
const SEQ_MOST = 2 ** 40;

const EVENT_KEYS = "type,tick,seq,payload";

/** Is every event of the list the record the protocol says — its type, its stamp, its fields, in that order? */
function regular(events: readonly unknown[]): boolean {
  for (const e of events) {
    if (!plain(e) || typeof e.type !== "string" || !whole(e.tick) || !count(e.seq) || e.seq > SEQ_MOST || !plain(e.payload)) return false;
    let keys = "";
    for (const k in e) if (e[k] !== undefined) keys += keys === "" ? k : `,${k}`;
    if (keys !== EVENT_KEYS) return false;
  }
  return true;
}

/** Has `payload` exactly the fields `shape` names, in their order? */
function shaped(payload: Rec, shape: readonly string[]): boolean {
  let i = 0;
  for (const k in payload) {
    if (payload[k] === undefined) continue;
    if (shape[i] !== k) return false;
    i++;
  }
  return i === shape.length;
}

/** A state's frame — the next one of `session`, when the link keeps one —; false (nothing written): it does not fit one. */
export function packState(p: Packer, m: Rec, session: Session | null): boolean {
  const f = fit(m, STATE_KEYS);
  if (!f || (f.mask & STATE_NEEDS) !== STATE_NEEDS || m.t !== "state") return false;
  const { mask, extras } = f;
  const { n, tick, step, ack, held, events } = m;
  if (!count(step) || !whole(n) || !whole(tick) || !whole(ack) || !count(held) || !Array.isArray(events)) return false;
  if ((mask & S.of) !== 0 && !whole(m.of)) return false;
  // Its counts among the states (see the header: a numbered one): each a count, its base no later than itself.
  const numbered = (mask & (S.count | S.said | S.from)) !== 0;
  if ((mask & S.count) !== 0 && !count(m.count)) return false;
  if ((mask & S.said) !== 0 && !count(m.said)) return false;
  if ((mask & S.from) !== 0 && !((mask & S.count) !== 0 && count(m.from) && m.from <= (m.count as number))) return false;
  const w = p.w;
  const fields = (mask & S.patch) !== 0 ? fieldsOf(m.patch) : null;
  const flags = (events.length === 0 ? SF.NoEvents : 0) | (tick === step ? SF.TickIsStep : 0) | (ack === step ? SF.AckIsStep : 0) | (held === 0 ? SF.NoneHeld : 0);
  const next = session !== null && !numbered;
  w.u8((numbered ? FRAME.StateNumbered : next ? FRAME.StateNext : FRAME.State) | (flags << 4));
  w.u8(((mask & S.of) !== 0 ? SO.of : 0) | ((mask & S.lead) !== 0 ? SO.lead : 0) | ((mask & S.patch) !== 0 ? SO.patch : 0) | ((mask & S.snapshot) !== 0 ? SO.snapshot : 0) | ((mask & S.answers) !== 0 ? SO.answers : 0) | (extras ? SO.extras : 0) | (fields ? SO.fields : 0) | ((mask & S.you) !== 0 ? SO.you : 0));
  if (numbered) w.u8(((mask & S.count) !== 0 ? SN.count : 0) | ((mask & S.said) !== 0 ? SN.said : 0) | ((mask & S.from) !== 0 ? SN.from : 0) | (n === 0 ? SN.loose : 0));
  if (next) {
    w.fold(step - session.step);
    w.fold(n - session.n - 1);
  } else {
    w.varuint(step);
    if (!numbered || n !== 0) w.fold(n - step);
  }
  if ((mask & S.count) !== 0) w.fold((m.count as number) - step);
  if ((mask & S.from) !== 0) w.varuint((m.count as number) - (m.from as number));
  if ((mask & S.said) !== 0) w.varuint(m.said as number);
  if (tick !== step) w.fold(tick - step);
  if (ack !== step) w.fold(ack - step);
  if (held !== 0) w.varuint(held);
  if ((mask & S.of) !== 0) w.fold((m.of as number) - step);
  if ((mask & S.lead) !== 0) p.value(m.lead, 1);
  if (fields) p.fields(fields, 1, true);
  else if ((mask & S.patch) !== 0) p.node(m.patch, 1);
  if ((mask & S.snapshot) !== 0) p.value(m.snapshot, 1);
  if (events.length > 0) {
    // Each event by its type's word, its tick as it stands to the state's, its number, and its fields — their values
    // alone when they are its type's usual ones (the number's low bit says so) — or, a list that holds anything else,
    // as the value it is.
    if (regular(events)) {
      w.varuint(events.length * 2 + 1);
      for (const e of events as readonly Rec[]) {
        const payload = e.payload as Rec;
        const shape = p.shapes.get(e.type as string);
        p.key(e.type as string);
        w.fold((e.tick as number) - tick);
        if (shape && shaped(payload, shape)) {
          w.varuint((e.seq as number) * 2 + 1);
          for (const k of shape) p.value(payload[k], 3);
        } else {
          w.varuint((e.seq as number) * 2);
          p.fields(payload, 2, false);
        }
      }
    } else {
      w.varuint(events.length * 2);
      p.value(events, 1);
    }
  }
  if ((mask & S.answers) !== 0) p.value(m.answers, 1);
  if ((mask & S.you) !== 0) p.value(m.you, 1);
  if (extras) packExtras(p, extras);
  // (Written whole: the next one of the reliable lane stands to this — one that travelled as a datagram is none of its.)
  if (session && n !== 0) {
    session.step = step;
    session.n = n;
  }
  return true;
}

/** A state's frame read back: `kind`, which of the three it is (`session`: what the next one stands to, and what a numbered one of the reliable lane leaves for it). */
export function unpackState(u: Unpacker, flags: number, session: Session | null, kind: number = session ? FRAME.StateNext : FRAME.State): Rec {
  const r = u.r;
  const has = r.u8();
  const numbers = kind === FRAME.StateNumbered ? r.u8() : 0;
  const next = kind === FRAME.StateNext;
  if (next && !session) throw new WireFault("a state that stands to one before it, on no link");
  const step = next ? session!.step + r.fold() : r.varuint();
  const n = next ? session!.n + 1 + r.fold() : (numbers & SN.loose) !== 0 ? 0 : r.fold() + step;
  if (!count(step) || !whole(n)) throw new WireFault("a state out of step");
  const numbered = (numbers & SN.count) !== 0 ? r.fold() + step : -1;
  const from = (numbers & SN.from) !== 0 ? numbered - r.varuint() : -1;
  const said = (numbers & SN.said) !== 0 ? r.varuint() : -1;
  if ((numbers & SN.count) !== 0 && !count(numbered)) throw new WireFault("a state with no number");
  if ((numbers & SN.from) !== 0 && !((numbers & SN.count) !== 0 && count(from))) throw new WireFault("a state that stands to none");
  const tick = (flags & SF.TickIsStep) !== 0 ? step : r.fold() + step;
  const ack = (flags & SF.AckIsStep) !== 0 ? step : r.fold() + step;
  const held = (flags & SF.NoneHeld) !== 0 ? 0 : r.varuint();
  const values = new Array<unknown>(STATE_KEYS.length);
  let mask = STATE_NEEDS;
  values[0] = "state";
  values[1] = n;
  values[2] = tick;
  values[3] = step;
  values[4] = ack;
  values[5] = held;
  if ((has & SO.of) !== 0) {
    mask |= S.of;
    values[6] = r.fold() + step;
  }
  if ((has & SO.lead) !== 0) {
    mask |= S.lead;
    values[7] = u.value(1);
  }
  if ((has & SO.patch) !== 0) {
    mask |= S.patch;
    values[8] = (has & SO.fields) !== 0 ? { o: u.fields({}, 1) } : u.value(1);
  }
  if ((has & SO.snapshot) !== 0) {
    mask |= S.snapshot;
    values[9] = u.value(1);
  }
  let events: unknown = [];
  if ((flags & SF.NoEvents) === 0) {
    const head = r.varuint();
    if (head % 2 === 0) events = u.value(1);
    else {
      // (An event is four bytes at the least: its type, its tick, its number, its fields' end.)
      const many = (head - 1) / 2;
      if (many * 4 > r.left) throw new WireFault("a count of more than the message holds");
      const list = new Array<unknown>(many);
      for (let i = 0; i < many; i++) {
        const k = r.varuint();
        if (k === 0) throw new WireFault("a key that is none");
        const type = u.key(k);
        const at = r.fold() + tick;
        const head = r.varuint();
        let payload: Rec;
        if (head % 2 === 1) {
          const shape = u.shapes.get(type);
          if (!shape) throw new WireFault("an event of a shape its type has none of");
          payload = {};
          for (const key of shape) payload[key] = u.value(3);
        } else payload = u.fields({}, 2);
        list[i] = { type, tick: at, seq: Math.floor(head / 2), payload };
      }
      events = list;
    }
  }
  values[10] = events;
  if ((has & SO.answers) !== 0) {
    mask |= S.answers;
    values[11] = u.value(1);
  }
  if ((has & SO.you) !== 0) {
    mask |= S.you;
    values[12] = u.value(1);
  }
  if ((numbers & SN.count) !== 0) {
    mask |= S.count;
    values[13] = numbered;
  }
  if ((numbers & SN.said) !== 0) {
    mask |= S.said;
    values[14] = said;
  }
  if ((numbers & SN.from) !== 0) {
    mask |= S.from;
    values[15] = from;
  }
  const out = unfit(STATE_KEYS, mask, values, (has & SO.extras) !== 0 ? unpackExtras(u) : null);
  // (Read whole: the next one of the reliable lane stands to this.)
  if (session && n !== 0) {
    session.step = step;
    session.n = n;
  }
  return out;
}

// ---------------------------------------------------------------- a hello

/** What a hello says before its value: read by `unpackHello` whatever the dictionary. */
export interface HelloHead {
  readonly format: number;
  readonly hash: number;
  /** The protocol the message names (-1: none). */
  readonly protocol: number;
}

export function packHello(p: Packer, m: Rec, dictionary: Dictionary, session: Session | null): void {
  // (A server's hello is the first of its messages: the states that follow stand to its step and its number.)
  if (session) seed(session, m);
  const w = p.w;
  w.u8(FRAME.Hello);
  w.u8(FORMAT);
  w.u32(dictionary.hash);
  w.fold(whole(m.protocol) ? m.protocol : -1);
  p.value(m, 0);
}

/** A hello that names a step and a number (a server's) is what the next state stands to. */
export function seed(session: Session, hello: unknown): void {
  if (!plain(hello) || !count(hello.step) || !whole(hello.n)) return;
  session.step = hello.step;
  session.n = hello.n;
}

/** A hello's head (the value after it is read only by an end whose dictionary is the sender's). */
export function unpackHelloHead(u: Unpacker): HelloHead {
  const r = u.r;
  return { format: r.u8(), hash: r.u32(), protocol: r.fold() };
}

// ---------------------------------------------------------------- a server pack descriptor

const PACK_HASH_RE = /^[0-9a-f]{64}$/;
const PACK_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const PACK_SIZE_MAX = 16 * 1024 * 1024;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f\u2028-\u202e]/;

/** Validated `ServerInfo.pack` metadata carried in `HelloMessage` / `InfoMessage`. */
export interface WireServerPack {
  readonly id: string;
  readonly title: string;
  readonly version: string;
  readonly hash: string;
  readonly size: number;
}

/** Validate a decoded `ServerInfo.pack` object from the wire; returns null if malformed. */
export function cleanServerPack(raw: unknown): WireServerPack | null {
  if (!plain(raw)) return null;
  const { id, title, version, hash, size } = raw;
  if (typeof id !== "string" || !PACK_ID_RE.test(id)) return null;
  if (typeof title !== "string" || title.length === 0 || title.length > 64 || CONTROL_CHAR_RE.test(title)) return null;
  if (typeof version !== "string" || version.length === 0 || version.length > 32 || CONTROL_CHAR_RE.test(version)) return null;
  if (typeof hash !== "string" || !PACK_HASH_RE.test(hash)) return null;
  if (!count(size) || size < 1 || size > PACK_SIZE_MAX) return null;
  return { id, title, version, hash, size };
}

/** Compact positional encoder for `ServerInfo.pack` metadata. */
export function packServerPack(p: Packer, pack: WireServerPack): void {
  p.value(pack.id, 1);
  p.value(pack.title, 1);
  p.value(pack.version, 1);
  p.value(pack.hash, 1);
  p.w.varuint(pack.size);
}

/** Compact positional decoder for `ServerInfo.pack` metadata (validates all fields strictly). */
export function unpackServerPack(u: Unpacker): WireServerPack {
  const id = u.value(1);
  const title = u.value(1);
  const version = u.value(1);
  const hash = u.value(1);
  const size = u.r.varuint();
  const clean = cleanServerPack({ id, title, version, hash, size });
  if (!clean) throw new WireFault("invalid server pack metadata");
  return clean;
}

// ---------------------------------------------------------------- map & mode vote

const VOTE_START_KEYS = ["t", "n", "id", "seconds", "candidates"] as const;
const VOTE_CAST_KEYS = ["t", "id", "choice"] as const;
const VOTE_STATE_KEYS = ["t", "n", "id", "tallies", "left", "yours", "voters", "winner"] as const;
const VOTE_CANDIDATE_KEYS = ["id", "map", "mapName", "mode", "modeName", "replay"] as const;
const VOTE_CANDIDATES_MOST = 4;

/** Compact positional encoder for `VoteStartMessage`; false if keys/types don't match canonical shape. */
export function packVoteStart(p: Packer, m: Rec): boolean {
  const f = fit(m, VOTE_START_KEYS);
  if (!f || f.extras || f.mask !== 0x1f || m.t !== "voteStart") return false;
  if (!count(m.n) || !count(m.id) || !count(m.seconds) || !Array.isArray(m.candidates)) return false;
  const list = m.candidates;
  if (list.length === 0 || list.length > VOTE_CANDIDATES_MOST) return false;
  for (const item of list) {
    if (!plain(item)) return false;
    const cf = fit(item, VOTE_CANDIDATE_KEYS);
    if (!cf || cf.extras || (cf.mask & 0x1f) !== 0x1f) return false;
    if (!count(item.id) || typeof item.map !== "string" || typeof item.mapName !== "string" || typeof item.mode !== "string" || typeof item.modeName !== "string") return false;
    if ((cf.mask & 0x20) !== 0 && item.replay !== true) return false;
  }
  const w = p.w;
  w.u8(FRAME.VoteStart);
  w.varuint(m.n);
  w.varuint(m.id);
  w.varuint(m.seconds);
  w.u8(list.length);
  for (const item of list as readonly Rec[]) {
    w.u8(item.replay === true ? 1 : 0);
    w.varuint(item.id as number);
    p.value(item.map, 1);
    p.value(item.mapName, 1);
    p.value(item.mode, 1);
    p.value(item.modeName, 1);
  }
  return true;
}

/** Compact positional decoder for `VoteStartMessage`. */
export function unpackVoteStart(u: Unpacker): Rec {
  const r = u.r;
  const n = r.varuint();
  const id = r.varuint();
  const seconds = r.varuint();
  const len = r.u8();
  if (len === 0 || len > VOTE_CANDIDATES_MOST) throw new WireFault("invalid vote candidate count");
  const candidates: Rec[] = new Array(len);
  for (let i = 0; i < len; i++) {
    const flags = r.u8();
    if (flags > 1) throw new WireFault("invalid vote candidate flags");
    const cid = r.varuint();
    const map = u.value(1);
    const mapName = u.value(1);
    const mode = u.value(1);
    const modeName = u.value(1);
    if (
      typeof map !== "string" ||
      typeof mapName !== "string" ||
      typeof mode !== "string" ||
      typeof modeName !== "string" ||
      map.length === 0 ||
      map.length > 64 ||
      mapName.length === 0 ||
      mapName.length > 96 ||
      mode.length === 0 ||
      mode.length > 64 ||
      modeName.length === 0 ||
      modeName.length > 96 ||
      CONTROL_CHAR_RE.test(map) ||
      CONTROL_CHAR_RE.test(mapName) ||
      CONTROL_CHAR_RE.test(mode) ||
      CONTROL_CHAR_RE.test(modeName)
    ) {
      throw new WireFault("invalid vote candidate fields");
    }
    candidates[i] = flags === 1 ? { id: cid, map, mapName, mode, modeName, replay: true } : { id: cid, map, mapName, mode, modeName };
  }
  return { t: "voteStart", n, id, seconds, candidates };
}

/** Compact positional encoder for `VoteCastMessage`. */
export function packVoteCast(p: Packer, m: Rec): boolean {
  const f = fit(m, VOTE_CAST_KEYS);
  if (!f || f.extras || f.mask !== 0x07 || m.t !== "voteCast") return false;
  if (!count(m.id) || !count(m.choice) || m.choice >= VOTE_CANDIDATES_MOST) return false;
  const w = p.w;
  w.u8(FRAME.VoteCast);
  w.varuint(m.id);
  w.u8(m.choice);
  return true;
}

/** Compact positional decoder for `VoteCastMessage`. */
export function unpackVoteCast(u: Unpacker): Rec {
  const r = u.r;
  const id = r.varuint();
  const choice = r.u8();
  if (choice >= VOTE_CANDIDATES_MOST) throw new WireFault("invalid vote choice");
  return { t: "voteCast", id, choice };
}

/** Compact positional encoder for `VoteStateMessage`. */
export function packVoteState(p: Packer, m: Rec): boolean {
  const f = fit(m, VOTE_STATE_KEYS);
  if (!f || f.extras || (f.mask & 0x7f) !== 0x7f || m.t !== "voteState") return false;
  if (!count(m.n) || !count(m.id) || !Array.isArray(m.tallies) || !count(m.left) || !whole(m.yours) || !count(m.voters)) return false;
  const hasWinner = (f.mask & 0x80) !== 0;
  if (hasWinner && !count(m.winner)) return false;
  const tallies = m.tallies;
  if (tallies.length === 0 || tallies.length > VOTE_CANDIDATES_MOST || !tallies.every((v) => count(v))) return false;
  const w = p.w;
  w.u8(FRAME.VoteState | ((hasWinner ? 1 : 0) << 4));
  w.varuint(m.n);
  w.varuint(m.id);
  w.u8(tallies.length);
  for (const v of tallies as readonly number[]) w.varuint(v);
  w.varuint(m.left);
  w.fold(m.yours);
  w.varuint(m.voters);
  if (hasWinner) w.varuint(m.winner as number);
  return true;
}

/** Compact positional decoder for `VoteStateMessage`. */
export function unpackVoteState(u: Unpacker, flags: number): Rec {
  if (flags > 1) throw new WireFault("invalid vote state flags");
  const r = u.r;
  const n = r.varuint();
  const id = r.varuint();
  const len = r.u8();
  if (len === 0 || len > VOTE_CANDIDATES_MOST) throw new WireFault("invalid vote tallies length");
  const tallies: number[] = new Array(len);
  for (let i = 0; i < len; i++) tallies[i] = r.varuint();
  const left = r.varuint();
  const yours = r.fold();
  const voters = r.varuint();
  if (flags === 1) {
    const winner = r.varuint();
    if (winner >= len) throw new WireFault("invalid vote winner index");
    return { t: "voteState", n, id, tallies, left, yours, voters, winner };
  }
  return { t: "voteState", n, id, tallies, left, yours, voters };
}
