/**
 * A lane's datagrams as bytes (net/lane.ts has the lane): what one is made of, read and written, and which of their
 * numbers an end has taken.
 *
 *   1  what it is: a probe, a probe's answer or a message; which way it goes; whether a report follows
 *   6  the token
 *   …  its number (a varint)
 *   …  a report, a few times a second: the highest number this end has taken, and how many (two varints)
 *   …  a message, as the wire packs one by itself (net/wire/); a probe is padded to `PROBE_SIZE`
 *
 * Fed by strangers: what is no datagram is told by its length and its first bytes, nothing is read past the end, and
 * nothing is allocated for what is none.
 */
import { varSize } from "./wire/bytes";

/** The most bytes a datagram has: under the 1280 every IPv6 path carries, with room for a tunnel's own headers. */
export const DATAGRAM_MOST = 1200;
/** Bytes of a 48-bit path-validation challenge carried in an Answer. */
export const CHALLENGE_SIZE = 6;
/** The bytes a probe has, always: its answer is never longer (`ANSWER_MOST`). */
export const PROBE_SIZE = 24;
/** A token is a whole number from 1 to this: 48 bits. */
export const TOKEN_MOST = 2 ** 48 - 1;
/** The largest number a datagram may have (as a token: 48 bits — a lane's lifetime at 64 a second, many times over). */
export const NUMBER_MOST = 2 ** 48 - 1;
/** The largest forward sequence jump accepted at once (or on the first datagram), preventing `NUMBER_MOST` poisoning. */
export const MAX_JUMP = 4096;
/** The bytes of a datagram before its number: what it is, and the token. */
export const HEAD = 7;
/** The most bytes an answer has: its head, the longest number, and an optional 48-bit path challenge. */
export const ANSWER_MOST = HEAD + 7 + CHALLENGE_SIZE;

export const KIND = { Probe: 1, Answer: 2, Message: 3 } as const;
const KINDS = 0x03;
const DOWN = 0x04;
const REPORT = 0x08;
/** The first byte's high half, always: what is no datagram of a lane's is told by its first byte. */
const MARK = 0xa0;

/** Where a datagram came from, and may be sent. */
export interface Address {
  readonly address: string;
  readonly port: number;
}

/** A datagram, read: what it is, which way it goes, its token and number, the report it brings (-1: none), and the message's bytes. */
export interface Datagram {
  readonly kind: number;
  readonly down: boolean;
  readonly token: number;
  readonly number: number;
  readonly highest: number;
  readonly taken: number;
  readonly payload: Uint8Array;
}

/** A varint at `at` (net/wire/bytes.ts has the format): its value and where it ends, or null — it runs past the end, or is no number a lane counts to. */
function varint(bytes: Uint8Array, at: number): { readonly v: number; readonly end: number } | null {
  let v = 0;
  let scale = 1;
  for (let i = 0; i < 7; i++) {
    if (at >= bytes.length) return null;
    const byte = bytes[at++]!;
    v += (byte & 0x7f) * scale;
    if (byte < 0x80) return v <= NUMBER_MOST ? { v, end: at } : null;
    scale *= 128;
  }
  return null;
}

function putVarint(out: Uint8Array, at: number, v: number): number {
  while (v >= 0x80) {
    out[at++] = (v % 128) | 0x80;
    v = Math.floor(v / 128);
  }
  out[at++] = v;
  return at;
}

/** Read a 48-bit big-endian unsigned integer from `bytes` at `at`. */
export function readToken48(bytes: Uint8Array, at: number): number {
  return (bytes[at]! * 256 + bytes[at + 1]!) * 2 ** 32 + (((bytes[at + 2]! << 24) | (bytes[at + 3]! << 16) | (bytes[at + 4]! << 8) | bytes[at + 5]!) >>> 0);
}

/** Write a 48-bit big-endian unsigned integer into `out` at `at`. */
export function writeToken48(out: Uint8Array, at: number, value: number): void {
  const high = Math.floor(value / 2 ** 32);
  const low = value % 2 ** 32;
  out[at] = high >>> 8;
  out[at + 1] = high & 0xff;
  out[at + 2] = low >>> 24;
  out[at + 3] = (low >>> 16) & 0xff;
  out[at + 4] = (low >>> 8) & 0xff;
  out[at + 5] = low & 0xff;
}

/**
 * The datagram `bytes` are, or null: they are none of a lane's — too few, too many, another first byte, a number
 * that runs on. Nothing is allocated for what is none, and nothing is read past the end.
 */
export function readDatagram(bytes: Uint8Array): Datagram | null {
  const size = bytes.length;
  if (size < HEAD + 1 || size > DATAGRAM_MOST) return null;
  const first = bytes[0]!;
  const kind = first & KINDS;
  if ((first & 0xf0) !== MARK || kind === 0) return null;
  const token = readToken48(bytes, 1);
  const number = varint(bytes, HEAD);
  if (number === null || number.v === 0 || token === 0) return null;
  let at = number.end;
  let highest = -1;
  let taken = -1;
  if ((first & REPORT) !== 0) {
    const h = varint(bytes, at);
    const t = h === null ? null : varint(bytes, h.end);
    if (h === null || t === null) return null;
    highest = h.v;
    taken = t.v;
    at = t.end;
  }
  return { kind, down: (first & DOWN) !== 0, token, number: number.v, highest, taken, payload: bytes.subarray(at) };
}

/** A datagram's bytes (`report`: the highest number taken and how many, when it brings one; `size`: the least it is to be — a probe's), or null: it would be more than a datagram may be. */
export function writeDatagram(kind: number, down: boolean, token: number, number: number, report: readonly [highest: number, taken: number] | null, payload: Uint8Array | null, size = 0): Uint8Array | null {
  const length = HEAD + varSize(number) + (report ? varSize(report[0]) + varSize(report[1]) : 0) + (payload ? payload.length : 0);
  if (length > DATAGRAM_MOST) return null;
  const out = new Uint8Array(Math.max(length, size));
  out[0] = MARK | kind | (down ? DOWN : 0) | (report ? REPORT : 0);
  writeToken48(out, 1, token);
  let at = putVarint(out, HEAD, number);
  if (report) at = putVarint(out, putVarint(out, at, report[0]), report[1]);
  if (payload) out.set(payload, at);
  return out;
}

/** The numbers an end has taken: the highest, and which of the 64 before it — so that one is taken once, and an old one not at all. */
export class Seen {
  highest = 0;
  private low = 0;
  private high = 0;

  /** Is `n` one not taken before, not too old to tell, and within `MAX_JUMP` ahead? (It is taken now.) */
  take(n: number): boolean {
    if (!Number.isInteger(n) || n <= 0 || n > NUMBER_MOST) return false;
    const ahead = n - this.highest;
    if (ahead > MAX_JUMP) return false;
    if (ahead > 0) {
      if (ahead >= 64) this.low = this.high = 0;
      else if (ahead >= 32) {
        this.high = (this.low << (ahead - 32)) >>> 0;
        this.low = 0;
      } else {
        this.high = ((this.high << ahead) | (this.low >>> (32 - ahead))) >>> 0;
        this.low = (this.low << ahead) >>> 0;
      }
      this.low = (this.low | 1) >>> 0;
      this.highest = n;
      return true;
    }
    const back = -ahead;
    if (back >= 64) return false;
    const bit = back < 32 ? 1 << back : 1 << (back - 32);
    if (back < 32) {
      if ((this.low & bit) !== 0) return false;
      this.low = (this.low | bit) >>> 0;
    } else {
      if ((this.high & bit) !== 0) return false;
      this.high = (this.high | bit) >>> 0;
    }
    return true;
  }
}
