/**
 * A replay file's header (docs/plan D23; src/replay/tape.ts has the file
 * whole): its first line, as JSON — what the file is, which build and which
 * content made it, the match (its mode, its map, who played on which side),
 * when it was played, how long it ran and how it ended. A list of tapes is
 * printed from the headers alone, and `head -1` shows one to whoever is
 * curious: the file describes itself.
 *
 * Read as untrusted data: a header is a line of at most `TAPE_HEAD_MOST`
 * bytes that parses to a record of exactly these fields, each of its own
 * shape and within its range (`cleanHeader`); anything else is no header, and
 * nothing of it is taken.
 *
 * A file's name is made from its header (`tapeName`): the date, the mode and
 * the map — lower case, digits and hyphens alone — so whoever keeps tapes as
 * files (the desktop app, a server's folder) never takes a name, or a path,
 * from anyone.
 *
 * It imports nothing: the desktop app reads headers with it too.
 */

/** A replay file's extension. */
export const TAPE_EXT = ".scrim-replay";
/** The file format: raised when the shape of the file changes. (2: its body gzipped, its commands packed against their guess — src/replay/command-grid.ts.) */
export const TAPE_FORMAT = 2;
/** The file formats this build reads (1: the first build's files, kept by players before format 2). */
export const TAPE_FORMATS: readonly number[] = [1, 2];
/** The most a header's line holds (bytes): the file's first line is read to here, and no further. */
export const TAPE_HEAD_MOST = 4096;
/** The largest file a store keeps, reads or takes (bytes): an hour of sixteen players is well under it. */
export const TAPE_FILE_MOST = 32 * 1024 * 1024;
/** The most players a header lists (a match's roster is far smaller). */
export const TAPE_PLAYERS_MOST = 64;
/** The longest a name in a header is (a player's, a side's, a map's), in characters. */
const NAME_MOST = 64;

/** Someone in the match, as the header lists them. */
export interface TapePlayer {
  /** The soldier's id in the match (what the tape's marks name). */
  readonly id: number;
  readonly name: string;
  /** Its side (a team in play, by index). */
  readonly team: number;
  readonly bot: boolean;
}

export interface TapeHeader {
  /** What the file is. */
  readonly scrim: "replay";
  /** The file's format (`TAPE_FORMAT`), and the format of the tape in it (sim/replay.ts `REPLAY_FORMAT`). */
  readonly format: number;
  readonly tape: number;
  /** The build that recorded it, as its version line prints it ("0.1.0 (1a2b3c4, 2026-10-02)"; "dev": a dev server's). */
  readonly build: string;
  /** What the recording build's sim did with a canned fight, and its content's hash (8 hex digits each): another's may part from what was recorded. */
  readonly engine: string;
  readonly content: string;
  /** The game and the ground: their ids, and their names as the recording build printed them. */
  readonly mode: string;
  readonly modeName: string;
  readonly map: string;
  readonly mapName: string;
  /** The sides' names, by index. */
  readonly teams: readonly string[];
  /** Who was in it as it ended. */
  readonly players: readonly TapePlayer[];
  /** When it began, by the recorder's clock (ISO 8601, UTC: "2026-10-02T20:13:45Z"). */
  readonly date: string;
  /** How long it ran, in steps (64 a second). */
  readonly steps: number;
  /**
   * How it ended: "score" or "time" (its mode's own end), "left" (whoever played it left before its end), "full" (the
   * tape was full: the match went on), "" (it had not ended: a tape kept while it ran).
   */
  readonly ended: string;
  /** Who won: a side's index or a soldier's id, as its mode counts (-1: nobody — a draw, or no end). */
  readonly winner: number;
  /** The same in words, as a list prints it: "Raiders won", "A draw", "Left after 4:12". */
  readonly result: string;
  /** Kept by the player's own hand (`record`, an import, Keep): the bound on tapes kept by themselves passes it by. */
  readonly kept: boolean;
  /** The body after this line: how many bytes, and their sum (FNV-1a, 32 bits). */
  readonly bytes: number;
  readonly sum: number;
}

type Rec = Record<string, unknown>;

const isRecord = (v: unknown): v is Rec => v !== null && typeof v === "object" && !Array.isArray(v);
const whole = (v: unknown, most: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= most;
const HEX8 = /^[0-9a-f]{8}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** A line of print from a file: no control characters, its spaces single, no longer than `most`; null: not text at all. */
function printOf(raw: unknown, most = NAME_MOST): string | null {
  if (typeof raw !== "string") return null;
  let out = "";
  for (const ch of raw) {
    const c = ch.charCodeAt(0);
    out += c < 0x20 || c === 0x7f ? " " : ch;
    if (out.length > most * 2) break;
  }
  return out.replace(/\s+/g, " ").trim().slice(0, most).trim();
}

function cleanPlayer(raw: unknown): TapePlayer | null {
  if (!isRecord(raw)) return null;
  const name = printOf(raw.name);
  if (!whole(raw.id, 0x7fffffff) || name === null || !whole(raw.team, 255) || typeof raw.bot !== "boolean") return null;
  return { id: raw.id, name, team: raw.team, bot: raw.bot };
}

/**
 * `raw` as a header: every field of the shape and within the range a header's is — or null: it is none (nothing of
 * it is taken). What the format or the build is, is for whoever plays it to judge (`tape.ts`): a header of another
 * format is still a header, and says so.
 */
export function cleanHeader(raw: unknown): TapeHeader | null {
  if (!isRecord(raw) || raw.scrim !== "replay") return null;
  if (!whole(raw.format, 0xffff) || !whole(raw.tape, 0xffff)) return null;
  const build = printOf(raw.build);
  const modeName = printOf(raw.modeName);
  const mapName = printOf(raw.mapName);
  const result = printOf(raw.result, 96);
  const ended = printOf(raw.ended, 16);
  if (build === null || modeName === null || mapName === null || result === null || ended === null) return null;
  if (typeof raw.engine !== "string" || !HEX8.test(raw.engine) || typeof raw.content !== "string" || !HEX8.test(raw.content)) return null;
  if (typeof raw.mode !== "string" || !ID.test(raw.mode) || typeof raw.map !== "string" || !ID.test(raw.map)) return null;
  if (!Array.isArray(raw.teams) || raw.teams.length > TAPE_PLAYERS_MOST) return null;
  const teams: string[] = [];
  for (const t of raw.teams as unknown[]) {
    const name = printOf(t);
    if (name === null) return null;
    teams.push(name);
  }
  if (!Array.isArray(raw.players) || raw.players.length > TAPE_PLAYERS_MOST) return null;
  const players: TapePlayer[] = [];
  for (const p of raw.players as unknown[]) {
    const player = cleanPlayer(p);
    if (!player) return null;
    players.push(player);
  }
  if (typeof raw.date !== "string" || !DATE.test(raw.date) || Number.isNaN(Date.parse(raw.date))) return null;
  if (!whole(raw.steps, 0x7fffffff) || !whole(raw.bytes, TAPE_FILE_MOST) || !whole(raw.sum, 0xffffffff)) return null;
  if (typeof raw.winner !== "number" || !Number.isInteger(raw.winner) || raw.winner < -1 || raw.winner > 0x7fffffff) return null;
  if (typeof raw.kept !== "boolean") return null;
  return { scrim: "replay", format: raw.format, tape: raw.tape, build, engine: raw.engine, content: raw.content, mode: raw.mode, modeName, map: raw.map, mapName, teams, players, date: raw.date, steps: raw.steps, ended, winner: raw.winner, result, kept: raw.kept, bytes: raw.bytes, sum: raw.sum };
}

/** A header as the file's first line (no newline in it: JSON writes none). */
export const headerLine = (header: TapeHeader): string => JSON.stringify(header);

/**
 * The header a file's first line is — `head`: the line itself, or the file's first bytes as text (read to the first
 * newline, and no further than `TAPE_HEAD_MOST` characters) — or null: it is none.
 */
export function headerOf(head: string): TapeHeader | null {
  const end = head.indexOf("\n");
  const line = end < 0 ? head : head.slice(0, end);
  if (line.length === 0 || line.length > TAPE_HEAD_MOST || line.charCodeAt(0) !== 0x7b) return null;
  try {
    return cleanHeader(JSON.parse(line) as unknown);
  } catch {
    return null;
  }
}

/** Where a file's body starts: the byte after its first newline, when that comes within the header's most (-1: it has no header's line). */
export function bodyStart(bytes: Uint8Array): number {
  const most = Math.min(bytes.length, TAPE_HEAD_MOST + 1);
  for (let i = 0; i < most; i++) if (bytes[i] === 0x0a) return i + 1;
  return -1;
}

/** A file's first line as text, from its first bytes (what a listing reads of each file); "": it has none. */
export function headText(bytes: Uint8Array): string {
  const start = bodyStart(bytes);
  if (start < 0) return "";
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, start - 1));
  } catch {
    return "";
  }
}

/** A file name the stores make themselves: a date, a time, then ids — lower case letters, digits and hyphens — and the extension. Nothing else is one. */
export const TAPE_NAME = /^[0-9]{8}-[0-9]{6}-[a-z0-9][a-z0-9-]{0,68}\.scrim-replay$/;

/** Is `name` a file name a store made (`tapeName`)? No path, no separator, no dot but the extension's. */
export const isTapeName = (name: unknown): name is string => typeof name === "string" && name.length <= 100 && TAPE_NAME.test(name);

/**
 * The name a file of `header` is kept under: when it began, its mode and its map — "20261002-201345-tdm-dust-yard" —
 * and `n` when that name is taken (2, 3 …). Made of the header's checked fields alone.
 */
export function tapeName(header: Pick<TapeHeader, "date" | "mode" | "map">, n = 1): string {
  const stamp = header.date.replace(/[-:]/g, "").replace(/\.\d+/, "");
  const day = stamp.slice(0, 8);
  const time = stamp.slice(9, 15);
  return `${day}-${time}-${header.mode}-${header.map}${n > 1 ? `-${n}` : ""}${TAPE_EXT}`;
}

/** FNV-1a over `bytes`, 32 bits: a body's sum (a file cut short or changed on the way says so before it is read). */
export function sumOf(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193);
  return h >>> 0;
}

/** How long `steps` steps ran, as print: "4:12", "1:02:07". */
export function lengthText(steps: number, rate = 64): string {
  const seconds = Math.floor(Math.max(0, steps) / rate);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
