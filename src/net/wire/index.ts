/**
 * The wire (docs/plan M8.2): the bytes a link's messages travel in. A message
 * is plain data (net/link.ts); `pack` makes it a `Uint8Array` and `unpack`
 * makes it the same message again — the same values under the same keys in
 * the same order, so its canonical hash (sim/hash.ts) is the same on both
 * sides — or says the bytes are no message ("bad"). Pure: no DOM, no clock,
 * nothing of the engine's own (`DataView`, little-endian said so; text as
 * UTF-8, read strictly): the same bytes in Bun and in V8.
 *
 * The format, in three sentences: every value is a tag byte and the least
 * that carries it without loss — a small whole number in the tag itself, a
 * larger one as a varint, a fraction with a short binary tail as a whole
 * number over a power of two, a number exact in 32 bits as four bytes, any
 * other as eight — and every string that repeats (a field's name, an event's
 * type, an item's id) is its place in a dictionary both ends hold, the rest
 * inline (net/wire/values.ts, dictionary.ts). The shapes that travel all the
 * time have frames of their own: a state's counts as they stand to its
 * `step`, its patch by tags that are the patch's own, its events without a
 * key that is always there, a tick's commands by position
 * (net/wire/messages.ts). Whatever fits no frame — a message of a new kind,
 * a field added tomorrow — travels as the plain value it is, so nothing has
 * to be taught to the wire before it can be sent.
 *
 * **Two builds.** A hello carries the format's version and the dictionary's
 * hash before anything a dictionary is needed to read. An end handed a hello
 * of another format or another dictionary answers "bad" with a sentence a
 * player can read (`why: "build"`): nothing of it is read as rubbish. What a
 * server answers such a client is packed with no dictionary at all
 * (`t: "refused"`), so the other build can read it.
 *
 * **Strangers** (docs/plan track S.2). `unpack` takes any bytes and answers a
 * message or "bad". It never throws; it never reads past the end, loops
 * without a bound or allocates by a length it has not held against the bytes
 * left; nesting, like everything else, is capped. What it answers is plain
 * data and no more: whether it is a message the protocol knows, with the
 * fields it should have, is for whoever takes it to check (a match's server
 * does: server/match-server.ts).
 *
 * The link decides what is packed: a socket's frames are (net/ws-link.ts);
 * the loopback hands objects over as they are — single player pays nothing
 * for a format it does not need — unless a test asks for the wire
 * (net/loopback.ts `copy: "wire"`).
 */
import { Reader, WireFault, Writer } from "./bytes";
import { dictionary, FORMAT, NO_WORDS, type Dictionary } from "./dictionary";
import { packCommands, unpackCommands } from "./commands";
import { FRAME, packHello, packState, packVoteCast, packVoteStart, packVoteState, seed, unpackHelloHead, unpackState, unpackVoteCast, unpackVoteStart, unpackVoteState, type Session } from "./messages";
import { Packer, Unpacker } from "./values";

export { dictionary, dictionaryOf, FORMAT, NO_WORDS, type Dictionary } from "./dictionary";
export { newSession, type Session } from "./messages";
export { Packer } from "./values";
export { Writer } from "./bytes";

/** Why bytes are no message: they are not the format's at all, or they are another build's. */
export type BadWhy = "malformed" | "build";

/** What `unpack` answers: the message, or that the bytes are none — why, and in words a player can read. */
export type Unpacked<T = unknown> = { readonly message: T; readonly bad?: undefined; readonly why?: undefined } | { readonly bad: string; readonly why: BadWhy; readonly message?: undefined };

/** The largest message `unpack` reads unless told otherwise (bytes): a big map's whole state is a few hundred KB. */
export const MESSAGE_MOST = 8 * 1024 * 1024;

const hex = (v: number): string => (v >>> 0).toString(16).padStart(8, "0");

const otherBuild = (theirs: string, ours: string): string => `The other end runs another build of the game (${theirs}; this one ${ours}): both ends need the same build to play together.`;

type Rec = Record<string, unknown>;

/**
 * `message` written by `p` (and, a message both builds must read, by `bare`: a packer with no dictionary on the same
 * buffer), from the buffer's start — or, after `lead` (a byte of the caller's own: a link's lane), from its second
 * byte. What `Wire.pack` does; a tool that counts what is written brings packers of its own.
 */
export function packInto(p: Packer, bare: Packer, dictionary: Dictionary, message: unknown, session: Session | null = null, lead = -1): void {
  const w = p.w;
  w.rewind(0);
  if (lead >= 0) w.u8(lead);
  const start = w.at;
  if (message !== null && typeof message === "object" && !Array.isArray(message)) {
    const m = message as Rec;
    const t = m.t;
    if (t === "state") {
      if (packState(p, m, session)) return;
      w.rewind(start);
    } else if (t === "cmd") {
      if (packCommands(p, m)) return;
      w.rewind(start);
    } else if (t === "hello") return packHello(p, m, dictionary, session);
    else if (t === "voteStart") {
      if (packVoteStart(p, m)) return;
      w.rewind(start);
    } else if (t === "voteCast") {
      if (packVoteCast(p, m)) return;
      w.rewind(start);
    } else if (t === "voteState") {
      if (packVoteState(p, m)) return;
      w.rewind(start);
    } else if (t === "refused") {
      w.u8(FRAME.Plain);
      return bare.value(m, 0);
    }
  }
  w.u8(FRAME.Value);
  p.value(message, 0);
}

/** The wire, for one dictionary (the game's own unless a test brings another). */
export class Wire {
  private readonly w = new Writer();
  private readonly packer: Packer;
  private readonly bare: Packer;

  constructor(readonly dictionary: Dictionary) {
    this.packer = new Packer(this.w, dictionary);
    this.bare = new Packer(this.w, NO_WORDS);
  }

  /**
   * `message` as bytes. Throws for what is no plain data (a function, a symbol, a value that holds itself).
   * `session`: what this way of a link's states stand to (net/wire/messages.ts) — a link's own, for the messages of
   * its reliable lane alone, each packed once and in the order they are sent; absent: every message stands by itself.
   * `lead`: a byte of the caller's own before the message (a link's lane: net/ws-link.ts).
   */
  pack(message: unknown, session: Session | null = null, lead = -1): Uint8Array<ArrayBuffer> {
    packInto(this.packer, this.bare, this.dictionary, message, session, lead);
    return this.w.take();
  }

  /**
   * The message `bytes` are, or "bad" (see the header). Never throws. `session`: what this way of a link's states
   * stand to, as its other end packed them (bytes that need one and are given none are bad).
   */
  unpack<T = unknown>(bytes: Uint8Array, most = MESSAGE_MOST, session: Session | null = null): Unpacked<T> {
    try {
      if (!(bytes instanceof Uint8Array)) return { bad: "What arrived is not bytes.", why: "malformed" };
      if (bytes.length > most) return { bad: `A message of ${bytes.length} bytes: ${most} is the most one may be.`, why: "malformed" };
      const r = new Reader(bytes);
      const head = r.u8();
      const kind = head & 0x0f;
      const flags = head >> 4;
      const u = new Unpacker(r, kind === FRAME.Plain ? NO_WORDS : this.dictionary);
      let message: unknown;
      if (kind === FRAME.Value || kind === FRAME.Plain) message = u.value(0);
      else if (kind === FRAME.State || kind === FRAME.StateNumbered) message = unpackState(u, flags, session, kind);
      else if (kind === FRAME.StateNext) {
        if (!session) return { bad: "Bytes that are no message (a state that stands to one before it, on no link).", why: "malformed" };
        message = unpackState(u, flags, session, kind);
      } else if (kind === FRAME.Commands || kind === FRAME.CommandsHeld) message = unpackCommands(u, flags, kind === FRAME.CommandsHeld);
      else if (kind === FRAME.VoteStart) message = unpackVoteStart(u);
      else if (kind === FRAME.VoteCast) message = unpackVoteCast(u);
      else if (kind === FRAME.VoteState) message = unpackVoteState(u, flags);
      else if (kind === FRAME.Hello) {
        const theirs = unpackHelloHead(u);
        if (theirs.format !== FORMAT) return { bad: otherBuild(`wire format ${theirs.format}`, `format ${FORMAT}`), why: "build" };
        if (theirs.hash !== this.dictionary.hash) {
          const said = theirs.protocol >= 0 ? `protocol ${theirs.protocol}, dictionary ${hex(theirs.hash)}` : `dictionary ${hex(theirs.hash)}`;
          return { bad: otherBuild(said, `dictionary ${hex(this.dictionary.hash)}`), why: "build" };
        }
        message = u.value(0);
        if (session) seed(session, message);
      } else return { bad: "Bytes that are no message (a frame of no kind).", why: "malformed" };
      if (r.left !== 0) return { bad: "Bytes that are no message (more follows where it ends).", why: "malformed" };
      return { message: message as T };
    } catch (err) {
      // A reader's fault, or anything else a stranger's bytes brought about (a stack too deep, a string too long): bad, never thrown.
      return { bad: `Bytes that are no message (${err instanceof WireFault ? err.message : "they could not be read"}).`, why: "malformed" };
    }
  }
}

let own: Wire | null = null;

/** The wire with the game's dictionary (made at the first call). */
export function wire(): Wire {
  return (own ??= new Wire(dictionary()));
}

/** `message` as bytes, by the game's dictionary. */
export const pack = (message: unknown, session: Session | null = null, lead = -1): Uint8Array<ArrayBuffer> => wire().pack(message, session, lead);

/** The message `bytes` are by the game's dictionary, or "bad". */
export const unpack = <T = unknown>(bytes: Uint8Array, most?: number, session: Session | null = null): Unpacked<T> => wire().unpack<T>(bytes, most, session);
