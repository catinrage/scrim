/**
 * A tick's commands as a frame (net/wire/messages.ts has the frames; net/protocol.ts `CommandsMessage`): what a
 * client sends 64 times a second, with the commands of the ticks just before it sent again so that one message lost
 * loses none.
 *
 * - **A command** (sim/command.ts) is a lead byte — a bit for each of its optional fields that is there, one for keys
 *   of its own — and its fields' values in their order, with no key. One that is no such record travels as the value
 *   it is (`Other`).
 * - **A command sent again** costs what changed: when the message has already carried a command of the same soldier
 *   (the tick it is for, then the ticks before it, newest first), a second byte says which of the six fields every
 *   command has are the very values of that one, and those are not written. A player who holds their keys and their
 *   aim is three bytes a repeated tick.
 * - **`seen`** — the instant of the match the player's picture showed, in ticks — is written as it stands to the
 *   message's tick, in 256ths, when it is a whole number of them (two bytes; the client rounds it so:
 *   client/net/timeline.ts); any other number as the number it is.
 * - **`have`, `heard`, `lost`, `waits`** — the newest state the client holds, the events it has heard, the states
 *   that never came, and whether one waits (net/protocol.ts: its states come as datagrams) — are three counts after
 *   the rest, the first with a bit for the last, in a frame of their own kind.
 *
 * Everything comes back as it was sent, key for key. The reader holds every count against the bytes left.
 */
import { COMMANDS_MOST, REPEATS_MOST } from "../protocol";
import { folds, WireFault } from "./bytes";
import { count, fit, FRAME, packExtras, plain, unfit, unpackExtras, type Rec } from "./messages";
import type { Packer, Unpacker } from "./values";

const COMMANDS_KEYS = ["t", "tick", "commands", "back", "seen", "have", "heard", "lost", "waits"] as const;
const C = { t: 1, tick: 2, commands: 4, back: 8, seen: 16, have: 32, heard: 64, lost: 128, waits: 256 } as const;
const C_HOLDS = C.have | C.heard | C.lost;
const COMMANDS_NEEDS = C.t | C.tick | C.commands;
/** A commands message's flags: it repeats earlier ticks' (`back`); it has keys of its own; it says what was seen — as a number, or (`Near`) as 256ths of a tick from its own. */
const CF = { Back: 1, Extras: 2, Seen: 4, Near: 8 } as const;
/** The 256ths of a tick `seen` is written in. */
const SEEN_STEPS = 256;

/** A command's fields (sim/command.ts), in the order every maker of one writes them: the first six always, the rest when given. */
const COMMAND_KEYS = ["moveX", "moveY", "aimAngle", "aimDist", "buttons", "slot", "aimZ", "item", "equip", "seat", "ping", "build"] as const;
const ALWAYS = 6;
const COMMAND_NEEDS = (1 << ALWAYS) - 1;
/** A command's lead byte: a bit for each optional field it has, one for keys of its own — or `Other`: it is no such record, and follows as the value it is. */
const CO = { Extras: 0x40, Other: 0x80 } as const;

type Tick = readonly (readonly [number, Rec])[];

/** A tick's commands, as a message carries them: pairs of a soldier's id and a record. */
function isTick(v: unknown): v is Tick {
  if (!Array.isArray(v) || v.length > COMMANDS_MOST) return false;
  for (const pair of v) if (!Array.isArray(pair) || pair.length !== 2 || !count(pair[0]) || !plain(pair[1])) return false;
  return true;
}

/** The last command of each soldier the frame being written (or read) has carried so far: what one sent again stands to. */
const packed = new Map<number, Rec>();
const read = new Map<number, Rec>();

function packCommand(p: Packer, id: number, c: Rec): void {
  const w = p.w;
  const f = fit(c, COMMAND_KEYS);
  if (!f || (f.mask & COMMAND_NEEDS) !== COMMAND_NEEDS) {
    w.u8(CO.Other);
    return p.value(c, 2);
  }
  w.u8((f.mask >> ALWAYS) | (f.extras ? CO.Extras : 0));
  const before = packed.get(id);
  let same = 0;
  if (before) {
    for (let i = 0; i < ALWAYS; i++) if (Object.is(c[COMMAND_KEYS[i]!], before[COMMAND_KEYS[i]!])) same |= 1 << i;
    w.u8(same);
  }
  for (let i = 0; i < COMMAND_KEYS.length; i++) if ((f.mask & (1 << i)) !== 0 && (same & (1 << i)) === 0) p.value(c[COMMAND_KEYS[i]!], 3);
  if (f.extras) packExtras(p, f.extras);
  packed.set(id, c);
}

function unpackCommand(u: Unpacker, id: number): unknown {
  const lead = u.r.u8();
  if ((lead & CO.Other) !== 0) return u.value(2);
  const mask = COMMAND_NEEDS | ((lead & 0x3f) << ALWAYS);
  const before = read.get(id);
  const same = before ? u.r.u8() : 0;
  const values = new Array<unknown>(COMMAND_KEYS.length);
  for (let i = 0; i < COMMAND_KEYS.length; i++) {
    if ((mask & (1 << i)) === 0) continue;
    values[i] = (same & (1 << i)) !== 0 && i < ALWAYS ? before![COMMAND_KEYS[i]!] : u.value(3);
  }
  const c = unfit(COMMAND_KEYS, mask, values, (lead & CO.Extras) !== 0 ? unpackExtras(u) : null);
  read.set(id, c);
  return c;
}

function packTick(p: Packer, commands: Tick): void {
  p.w.varuint(commands.length);
  for (const [id, command] of commands) {
    p.w.varuint(id);
    packCommand(p, id, command);
  }
}

function unpackTick(u: Unpacker): unknown[] {
  // (A soldier's command is two bytes at the least: its id and the lead byte.)
  const n = u.r.count(2);
  if (n > COMMANDS_MOST) throw new WireFault("too many commands in a tick");
  const out = new Array<unknown>(n);
  for (let i = 0; i < n; i++) {
    const id = u.r.varuint();
    out[i] = [id, unpackCommand(u, id)];
  }
  return out;
}

/** How far `seen` stands from `tick`, in 256ths of a tick, when that is a whole number of them that gives `seen` back to the bit (null: it is not). */
function near(seen: unknown, tick: number): number | null {
  if (typeof seen !== "number") return null;
  const d = (seen - tick) * SEEN_STEPS;
  return folds(d) && tick + d / SEEN_STEPS === seen && Object.is(tick + d / SEEN_STEPS, seen) ? d : null;
}

/** A commands message's frame; false (nothing written): it does not fit one. */
export function packCommands(p: Packer, m: Rec): boolean {
  const f = fit(m, COMMANDS_KEYS);
  if (!f || (f.mask & COMMANDS_NEEDS) !== COMMANDS_NEEDS || m.t !== "cmd" || !count(m.tick) || !isTick(m.commands)) return false;
  const back = m.back;
  if ((f.mask & C.back) !== 0 && !(Array.isArray(back) && back.length <= REPEATS_MOST && back.every(isTick))) return false;
  // (What it holds of its states: all three counts — and, when it waits, that it does — or the message is no frame's.)
  const holds = (f.mask & (C_HOLDS | C.waits)) !== 0;
  if (holds && !((f.mask & C_HOLDS) === C_HOLDS && count(m.have) && m.have < 2 ** 52 && count(m.heard) && count(m.lost) && ((f.mask & C.waits) === 0 || m.waits === true))) return false;
  const w = p.w;
  const d = (f.mask & C.seen) !== 0 ? near(m.seen, m.tick) : null;
  const flags = ((f.mask & C.back) !== 0 ? CF.Back : 0) | (f.extras ? CF.Extras : 0) | ((f.mask & C.seen) !== 0 ? CF.Seen : 0) | (d !== null ? CF.Near : 0);
  w.u8((holds ? FRAME.CommandsHeld : FRAME.Commands) | (flags << 4));
  w.varuint(m.tick);
  packed.clear();
  try {
    packTick(p, m.commands);
    if ((f.mask & C.back) !== 0) {
      const ticks = back as readonly Tick[];
      w.varuint(ticks.length);
      for (const tick of ticks) packTick(p, tick);
    }
  } finally {
    packed.clear();
  }
  if (d !== null) w.fold(d);
  else if ((f.mask & C.seen) !== 0) p.value(m.seen, 1);
  if (holds) {
    w.varuint((m.have as number) * 2 + ((f.mask & C.waits) !== 0 ? 1 : 0));
    w.varuint(m.heard as number);
    w.varuint(m.lost as number);
  }
  if (f.extras) packExtras(p, f.extras);
  return true;
}

export function unpackCommands(u: Unpacker, flags: number, holds = false): Rec {
  const r = u.r;
  const values = new Array<unknown>(COMMANDS_KEYS.length);
  let mask = COMMANDS_NEEDS;
  const tick = r.varuint();
  values[0] = "cmd";
  values[1] = tick;
  read.clear();
  try {
    values[2] = unpackTick(u);
    if ((flags & CF.Back) !== 0) {
      mask |= C.back;
      const n = r.count();
      if (n > REPEATS_MOST) throw new WireFault("too many repeated ticks");
      const back = new Array<unknown>(n);
      for (let i = 0; i < n; i++) back[i] = unpackTick(u);
      values[3] = back;
    }
  } finally {
    read.clear();
  }
  if ((flags & CF.Seen) !== 0) {
    mask |= C.seen;
    values[4] = (flags & CF.Near) !== 0 ? tick + r.fold() / SEEN_STEPS : u.value(1);
  } else if ((flags & CF.Near) !== 0) throw new WireFault("a frame that says what is not there");
  if (holds) {
    const have = r.varuint();
    mask |= C_HOLDS | (have % 2 === 1 ? C.waits : 0);
    values[5] = Math.floor(have / 2);
    values[6] = r.varuint();
    values[7] = r.varuint();
    values[8] = true;
  }
  return unfit(COMMANDS_KEYS, mask, values, (flags & CF.Extras) !== 0 ? unpackExtras(u) : null);
}
