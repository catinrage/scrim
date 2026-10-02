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
 *   match has run.
 * - **commands** (4): a `CommandsMessage`: each command's usual fields in
 *   their order with no key (a bit says which of the optional ones are there).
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

export const FRAME = { Value: 0, Hello: 1, Plain: 2, State: 3, Commands: 4, StateNext: 5 } as const;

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

type Rec = Record<string, unknown>;

const plain = (v: unknown): v is Rec => v !== null && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER && (v !== 0 || 1 / v > 0);
const whole = (v: unknown): v is number => typeof v === "number" && folds(v);

/** How an object stands to a frame's list of keys: which of them it has (a bit each), and its other keys, each with its place (place, key, value …). */
interface Fit {
  readonly mask: number;
  readonly extras: unknown[] | null;
}

/** `o` held against `keys` (see the header); null: its keys stand in another order than the list's. */
function fit(o: Rec, keys: readonly string[]): Fit | null {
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
function unfit(keys: readonly string[], mask: number, values: readonly unknown[], extras: readonly unknown[] | null): Rec {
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

function packExtras(p: Packer, extras: readonly unknown[]): void {
  p.w.varuint(extras.length / 3);
  for (let e = 0; e < extras.length; e += 3) {
    p.w.varuint(extras[e] as number);
    p.key(extras[e + 1] as string);
    p.value(extras[e + 2], 1);
  }
}

function unpackExtras(u: Unpacker): unknown[] {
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

const STATE_KEYS = ["t", "n", "tick", "step", "ack", "held", "of", "lead", "patch", "snapshot", "events", "answers", "you"] as const;
const S = { t: 1, n: 2, tick: 4, step: 8, ack: 16, held: 32, of: 64, lead: 128, patch: 256, snapshot: 512, events: 1024, answers: 2048, you: 4096 } as const;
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
  const w = p.w;
  const fields = (mask & S.patch) !== 0 ? fieldsOf(m.patch) : null;
  const flags = (events.length === 0 ? SF.NoEvents : 0) | (tick === step ? SF.TickIsStep : 0) | (ack === step ? SF.AckIsStep : 0) | (held === 0 ? SF.NoneHeld : 0);
  w.u8((session ? FRAME.StateNext : FRAME.State) | (flags << 4));
  w.u8(((mask & S.of) !== 0 ? SO.of : 0) | ((mask & S.lead) !== 0 ? SO.lead : 0) | ((mask & S.patch) !== 0 ? SO.patch : 0) | ((mask & S.snapshot) !== 0 ? SO.snapshot : 0) | ((mask & S.answers) !== 0 ? SO.answers : 0) | (extras ? SO.extras : 0) | (fields ? SO.fields : 0) | ((mask & S.you) !== 0 ? SO.you : 0));
  if (session) {
    w.fold(step - session.step);
    w.fold(n - session.n - 1);
  } else {
    w.varuint(step);
    w.fold(n - step);
  }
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
  // (Written whole: the next one stands to this.)
  if (session) {
    session.step = step;
    session.n = n;
  }
  return true;
}

export function unpackState(u: Unpacker, flags: number, session: Session | null): Rec {
  const r = u.r;
  const has = r.u8();
  const step = session ? session.step + r.fold() : r.varuint();
  const n = session ? session.n + 1 + r.fold() : r.fold() + step;
  if (!count(step) || !whole(n)) throw new WireFault("a state out of step");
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
  const out = unfit(STATE_KEYS, mask, values, (has & SO.extras) !== 0 ? unpackExtras(u) : null);
  // (Read whole: the next one stands to this.)
  if (session) {
    session.step = step;
    session.n = n;
  }
  return out;
}

// ---------------------------------------------------------------- commands

const COMMANDS_KEYS = ["t", "tick", "commands", "back"] as const;
const C = { t: 1, tick: 2, commands: 4, back: 8 } as const;
const COMMANDS_NEEDS = C.t | C.tick | C.commands;
/** A commands message's flags: it repeats earlier ticks' (`back`); it has keys of its own (extras). */
const CF = { Back: 1, Extras: 2 } as const;

/** A command's fields (sim/command.ts), in the order every maker of one writes them: the first six always, the rest when given. */
const COMMAND_KEYS = ["moveX", "moveY", "aimAngle", "aimDist", "buttons", "slot", "aimZ", "item", "equip", "seat", "ping", "build"] as const;
const COMMAND_NEEDS = 0b111111;
/** A command's lead byte: a bit for each optional field it has, one for keys of its own — or `Other`: it is no such record, and follows as the value it is. */
const CO = { Extras: 0x40, Other: 0x80 } as const;

/** A tick's commands, as a message carries them: pairs of a soldier's id and a record. */
function isCommands(v: unknown): v is readonly (readonly [number, Rec])[] {
  if (!Array.isArray(v)) return false;
  for (const pair of v) if (!Array.isArray(pair) || pair.length !== 2 || !count(pair[0]) || !plain(pair[1])) return false;
  return true;
}

function packCommand(p: Packer, c: Rec): void {
  const w = p.w;
  const f = fit(c, COMMAND_KEYS);
  if (!f || (f.mask & COMMAND_NEEDS) !== COMMAND_NEEDS) {
    w.u8(CO.Other);
    return p.value(c, 2);
  }
  w.u8((f.mask >> 6) | (f.extras ? CO.Extras : 0));
  for (let i = 0; i < COMMAND_KEYS.length; i++) if ((f.mask & (1 << i)) !== 0) p.value(c[COMMAND_KEYS[i]!], 3);
  if (f.extras) packExtras(p, f.extras);
}

function unpackCommand(u: Unpacker): unknown {
  const lead = u.r.u8();
  if ((lead & CO.Other) !== 0) return u.value(2);
  const mask = COMMAND_NEEDS | ((lead & 0x3f) << 6);
  const values = new Array<unknown>(COMMAND_KEYS.length);
  for (let i = 0; i < COMMAND_KEYS.length; i++) if ((mask & (1 << i)) !== 0) values[i] = u.value(3);
  return unfit(COMMAND_KEYS, mask, values, (lead & CO.Extras) !== 0 ? unpackExtras(u) : null);
}

function packTick(p: Packer, commands: readonly (readonly [number, Rec])[]): void {
  p.w.varuint(commands.length);
  for (const [id, command] of commands) {
    p.w.varuint(id);
    packCommand(p, command);
  }
}

function unpackTick(u: Unpacker): unknown[] {
  // (A soldier's commands are eight bytes at the least: its id, the lead byte, six fields.)
  const n = u.r.count(8);
  const out = new Array<unknown>(n);
  for (let i = 0; i < n; i++) {
    const id = u.r.varuint();
    out[i] = [id, unpackCommand(u)];
  }
  return out;
}

/** A commands message's frame; false (nothing written): it does not fit one. */
export function packCommands(p: Packer, m: Rec): boolean {
  const f = fit(m, COMMANDS_KEYS);
  if (!f || (f.mask & COMMANDS_NEEDS) !== COMMANDS_NEEDS || m.t !== "cmd" || !count(m.tick) || !isCommands(m.commands)) return false;
  const back = m.back;
  if ((f.mask & C.back) !== 0 && !(Array.isArray(back) && back.every(isCommands))) return false;
  const w = p.w;
  w.u8(FRAME.Commands | ((((f.mask & C.back) !== 0 ? CF.Back : 0) | (f.extras ? CF.Extras : 0)) << 4));
  w.varuint(m.tick);
  packTick(p, m.commands);
  if ((f.mask & C.back) !== 0) {
    const ticks = back as readonly (readonly (readonly [number, Rec])[])[];
    w.varuint(ticks.length);
    for (const tick of ticks) packTick(p, tick);
  }
  if (f.extras) packExtras(p, f.extras);
  return true;
}

export function unpackCommands(u: Unpacker, flags: number): Rec {
  const r = u.r;
  const values = new Array<unknown>(COMMANDS_KEYS.length);
  let mask = COMMANDS_NEEDS;
  values[0] = "cmd";
  values[1] = r.varuint();
  values[2] = unpackTick(u);
  if ((flags & CF.Back) !== 0) {
    mask |= C.back;
    const n = r.count();
    const back = new Array<unknown>(n);
    for (let i = 0; i < n; i++) back[i] = unpackTick(u);
    values[3] = back;
  }
  return unfit(COMMANDS_KEYS, mask, values, (flags & CF.Extras) !== 0 ? unpackExtras(u) : null);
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
