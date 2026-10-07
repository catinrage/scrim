/**
 * A replay as a file a player keeps (docs/plan D23: `.scrim-replay`): a
 * header that says what it is (src/replay/header.ts: one line of JSON), then
 * the tape — a replay as sim/replay.ts has it: the match's recipe, the
 * actions, the hashes a playback is held to, and the commands, packed
 * (src/replay/commands.ts) — and its marks: what happened when, for a
 * timeline (a kill, a match's end). Inputs only, never a state: a ten-minute
 * match is a few kilobytes of bots and under a megabyte for each human at the
 * controls.
 *
 *   {"scrim":"replay","format":2, … ,"bytes":N,"sum":S}\n
 *   gzip of:
 *     varuint + JSON     the recipe, the actions, the marks, the hash interval — and the state it starts at, where
 *                        it begins in the middle of a sitting (a server's next match: sim/replay.ts `start`)
 *     varuint + u32 …    the hashes, then the final one
 *     varuint + bytes    the commands, packed against their guess (src/replay/command-grid.ts)
 *
 * (A file of format 1 — the first build's — is the same but for the gzip and the guess, and is read as it was.)
 *
 * **Read as untrusted data** (`decodeTape`): a file of another format, one
 * cut short, one whose bytes were changed, one that is no replay at all or
 * one of absurd size is refused with a sentence a player can read — never
 * thrown on. What the format allows is then held to what the sim takes
 * (sim/replay.ts `cleanReplay`: every action one the sim would take, every
 * step in order). A tape another build's sim or other content made is a
 * replay all the same, and is named as such (`problems`): it would not play
 * as it was recorded, and whoever opens it for a player refuses it.
 */
import { Reader, TEXT, textOf, WireFault, Writer } from "../net/wire/bytes";
import { contentHash } from "../sim/content";
import { cleanReplay, engineFingerprint, REPLAY_FORMAT, REPLAY_FORMATS, type Replay, type ReplayParts } from "../sim/replay";
import { unpackCommands } from "./commands";
import { gunzip, gzip } from "./gzip";
import { bodyStart, headerLine, headerOf, headText, sumOf, TAPE_FILE_MOST, TAPE_FORMAT, TAPE_FORMATS, type TapeHeader } from "./header";

/** The most a body of format 2 may inflate to (bytes): an hour of sixteen players is well under it. */
export const TAPE_INNER_MOST = 64 * 1024 * 1024;

/** Something that happened in the match, for a timeline: at which step, what, and whom it names (soldier ids, a side; -1: nobody). */
export interface TapeMark {
  readonly step: number;
  /** "kill" (`a` killed `b`), "end" (the match ended: `a` won, -1 a draw), "start" (match `a` began), or a mode's own word (a heist's "alarm", "loot", "caught"). */
  readonly kind: string;
  readonly a: number;
  readonly b: number;
}

/** The most marks a tape holds: a timeline shows no more. */
export const MARKS_MOST = 4096;

/** A match's tape as its recorder holds it: a replay's parts, its commands still packed, and its marks. */
export interface Tape extends ReplayParts {
  /** The commands, packed (src/replay/commands.ts). */
  readonly packed: Uint8Array;
  readonly marks: readonly TapeMark[];
}

/** What a header says that the tape itself does not hold: who recorded it and when, what the match was called, how it ended. */
export type TapeMeta = Pick<TapeHeader, "build" | "modeName" | "mapName" | "teams" | "players" | "date" | "ended" | "winner" | "result" | "kept">;

const hex = (h: number): string => (h >>> 0).toString(16).padStart(8, "0");

/** The replay a tape is: its commands unpacked. Throws for a tape whose bytes are not a command log (a recorder's own never are). */
export const replayOf = (tape: Tape): Replay => {
  const { packed, marks: _marks, ...parts } = tape;
  return { ...parts, commands: unpackCommands(packed, tape.steps) };
};

/** A tape as the bytes of its file, under a header made of `meta` and of what the tape itself says (its body gzipped: async). */
export async function encodeTape(tape: Tape, meta: TapeMeta): Promise<Uint8Array<ArrayBuffer>> {
  const w = new Writer(4096);
  const text = JSON.stringify({ recipe: tape.recipe, actions: tape.actions, marks: tape.marks.slice(0, MARKS_MOST).map((m) => [m.step, m.kind, m.a, m.b]), hashEvery: tape.hashEvery, ...(tape.start ? { start: tape.start } : {}) });
  const how = textOf(text) === TEXT.Ascii ? TEXT.Ascii : TEXT.Utf8;
  w.varuint(Writer.textSize(text, how));
  w.text(text, how);
  w.varuint(tape.hashes.length);
  for (const h of tape.hashes) w.u32(h);
  w.u32(tape.final);
  w.varuint(tape.packed.length);
  // (The commands as their recorder packed them: copied in, never read again.)
  const lead = w.take();
  const inner = new Uint8Array(lead.length + tape.packed.length);
  inner.set(lead);
  inner.set(tape.packed, lead.length);
  const whole = await gzip(inner);
  const header: TapeHeader = {
    scrim: "replay",
    format: TAPE_FORMAT,
    tape: tape.format,
    build: meta.build,
    engine: tape.engine,
    content: tape.content,
    mode: tape.recipe.mode ?? "sandbox",
    modeName: meta.modeName,
    map: tape.recipe.map,
    mapName: meta.mapName,
    teams: meta.teams,
    players: meta.players,
    date: meta.date,
    steps: tape.steps,
    ended: meta.ended,
    winner: meta.winner,
    result: meta.result,
    kept: meta.kept,
    bytes: whole.length,
    sum: sumOf(whole),
  };
  return withHeader(header, whole);
}

/** A file: `header`'s line, a newline, `body`. */
function withHeader(header: TapeHeader, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const line = new TextEncoder().encode(`${headerLine(header)}\n`);
  const out = new Uint8Array(line.length + body.length);
  out.set(line);
  out.set(body, line.length);
  return out;
}

/** What `decodeTape` answers: the file's header, its replay and its marks — or why it is none (with its header, when it has one). */
export type Decoded =
  | { readonly header: TapeHeader; readonly replay: Replay; readonly marks: readonly TapeMark[]; readonly problems: readonly string[]; readonly refused?: undefined }
  | { readonly refused: string; readonly header?: TapeHeader; readonly replay?: undefined };

const megabytes = (bytes: number): string => `${(bytes / 1048576).toFixed(bytes < 10 * 1048576 ? 1 : 0)} MB`;

/**
 * Why a tape of `header` would not play here as it was recorded — another file format, another build's sim, other
 * content — each in a sentence; none: []. Told from the header alone: a list marks such a tape without reading it.
 */
export function headerProblems(header: Pick<TapeHeader, "format" | "tape" | "engine" | "content" | "build">): string[] {
  const out: string[] = [];
  if (!TAPE_FORMATS.includes(header.format)) out.push(`It is a replay file of format ${header.format}; this build reads format ${TAPE_FORMAT}.`);
  else if (!REPLAY_FORMATS.includes(header.tape)) out.push(`Its tape is of format ${header.tape}; this build plays format ${REPLAY_FORMAT}.`);
  const from = header.build === "" ? "another build" : `build ${header.build}`;
  if (header.content !== hex(contentHash())) out.push(`It was recorded by ${from} with other content (${header.content}; this build has ${hex(contentHash())}).`);
  else if (header.engine !== engineFingerprint()) out.push(`It was recorded by ${from}, whose match plays out differently (${header.engine}; this build is ${engineFingerprint()}).`);
  return out;
}

function marksOf(raw: unknown, steps: number): TapeMark[] {
  if (!Array.isArray(raw) || raw.length > MARKS_MOST) throw new WireFault("its marks are no list of marks");
  const out: TapeMark[] = [];
  let step = 0;
  for (const entry of raw as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 4) throw new WireFault("a mark that is none");
    const [at, kind, a, b] = entry as unknown[];
    const whole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= -1 && v <= 0x7fffffff;
    if (!whole(at) || at < step || at > steps + 1 || typeof kind !== "string" || !/^[a-z]{1,16}$/.test(kind) || !whole(a) || !whole(b)) throw new WireFault("a mark that is none");
    step = at;
    out.push({ step: at, kind, a, b });
  }
  return out;
}

/**
 * The replay a file's bytes are, with its header and its marks — or why they are none, in a sentence a player can
 * read (see the header). Never throws; async (a body of format 2 is inflated).
 */
export async function decodeTape(bytes: Uint8Array): Promise<Decoded> {
  if (!(bytes instanceof Uint8Array)) return { refused: "This is not a replay file." };
  if (bytes.length > TAPE_FILE_MOST) return { refused: `This file is ${megabytes(bytes.length)}: a replay is ${megabytes(TAPE_FILE_MOST)} at most.` };
  const start = bodyStart(bytes);
  const header = start < 0 ? null : headerOf(headText(bytes));
  if (!header) return { refused: "This is not a replay file: it does not begin with a replay's header." };
  if (!TAPE_FORMATS.includes(header.format) || !REPLAY_FORMATS.includes(header.tape)) return { refused: headerProblems(header)[0]!, header };
  const file = bytes.subarray(start);
  if (file.length < header.bytes) return { refused: `This replay file is cut short: ${file.length} of its ${header.bytes} bytes are there.`, header };
  if (file.length > header.bytes) return { refused: "This replay file holds more than its header says: it is not the file that was written.", header };
  if (sumOf(file) !== header.sum) return { refused: "This replay file is damaged: its bytes are not the ones that were written.", header };
  const body = header.format === 1 ? file : await gunzip(file, TAPE_INNER_MOST);
  if (!body) return { refused: "This replay file is damaged: its body does not inflate to a replay.", header };
  try {
    const r = new Reader(body);
    const said = JSON.parse(r.text(r.count(), TEXT.Utf8)) as { recipe?: unknown; actions?: unknown; marks?: unknown; hashEvery?: unknown; start?: unknown } | null;
    if (said === null || typeof said !== "object" || Array.isArray(said)) throw new WireFault("it says nothing of its match");
    const n = r.count(4);
    const hashes = new Array<number>(n);
    for (let i = 0; i < n; i++) hashes[i] = r.u32();
    const final = r.u32();
    const size = r.count();
    if (size !== r.left) throw new WireFault("more follows where its commands end");
    const commands = unpackCommands(body.subarray(r.at, r.at + size), header.steps, header.format === 1 ? 1 : 2);
    // What the format allows, held to what the sim takes: its steps in order, every action one the sim would take.
    const replay = cleanReplay({ format: header.tape, engine: header.engine, content: header.content, recipe: said.recipe, steps: header.steps, commands, actions: said.actions, hashEvery: said.hashEvery, hashes, final, ...(said.start !== undefined ? { start: said.start } : {}) });
    if ((replay.recipe.mode ?? "sandbox") !== header.mode || replay.recipe.map !== header.map) throw new WireFault("its header names another match than its tape");
    return { header, replay, marks: marksOf(said.marks, header.steps), problems: headerProblems(header) };
  } catch (err) {
    // A reader's fault, the sim's own check, JSON that is none, a stack too deep: refused, never thrown on.
    const why = err instanceof WireFault ? err.message : err instanceof Error && err.message.startsWith("Not a replay: ") ? err.message.slice("Not a replay: ".length) : "it could not be read";
    return { refused: `This replay file is damaged (${why}).`, header };
  }
}

/**
 * The file `bytes` are, under a header changed by `change` (kept by hand, or no longer) — its body as it was. Null:
 * `bytes` are no replay file.
 */
export function reheadTape(bytes: Uint8Array, change: Partial<Pick<TapeHeader, "kept">>): Uint8Array<ArrayBuffer> | null {
  const start = bodyStart(bytes);
  const header = start < 0 ? null : headerOf(headText(bytes));
  if (!header) return null;
  return withHeader({ ...header, ...change }, bytes.subarray(start));
}
