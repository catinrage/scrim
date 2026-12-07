/**
 * Chat, as CS has it (net/protocol.ts: "Chat"): a client's line to everyone or to its side, cleaned, held to its
 * budget and relayed by the server to whoever may hear it. Not the sim's: nothing here is stepped, recorded or hashed.
 *
 * **Who hears a line** (`hears`), by how its speaker and each client stand as it is said (`standingOf`: living, dead
 * — a player down, or one held back until its mode lets it in, with its side — or a spectator with no side):
 *
 * - **to everyone**: the living's reach everyone; the dead's and the spectators' reach only the dead and the
 *   spectators — unless the match's rule lets the dead talk (`rules.deadTalk`: CS's sv_deadtalk), then everyone;
 * - **to the side** (`team`): its side's players and those who watch with it — a dead player's only its dead, unless
 *   the dead talk; a spectator's only the spectators. In a free-for-all a side is one soldier: the line is its own.
 *
 * Whoever said a line always sees it. A client that waits to be let in, or is away, is sent nothing.
 *
 * **What a line may be** (`cleanChat`): a string of at most `CHAT_TEXT_MOST` characters once its control characters
 * — and the marks that turn text around or hide it — are out and its ends are trimmed; nothing left, nothing said.
 */
import { CHAT_TEXT_MOST, type ChatMessage, type ChatRequest } from "../net/protocol";
import { cleanJson } from "../sim/scripts/store";
import type { SimState } from "../sim/state";
import { teamRelation } from "../sim/teams/teams";
import { REL } from "../sim/teams/types";
import type { Seat } from "./seat";
import type { Sim } from "../sim/sim";
import { askChat, askCommand, askUiCommand, type ServerHooks } from "./hooks";

/** Reserved internal chat-command prefix for Panorama custom UI client -> server events. */
export const UI_EVENT_PREFIX = "!__ui ";
/** Maximum UTF-8 byte length of a client -> server custom UI event JSON payload (4 KB). */
export const UI_CLIENT_PAYLOAD_MAX = 4096;
/** Valid custom UI event name shape. */
export const UI_EVENT_NAME_RE = /^[a-zA-Z0-9_.:-]{1,64}$/;

/** Pure UTF-8 byte length of a string (no Node/Bun globals — `src/server/` stays runtime-agnostic). */
function utf8Length(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/** Parse and strictly validate an internal `!__ui <event> <payloadJson>` message (4 KB cap, safe JSON). */
export function parseUiCommandLine(raw: unknown): { readonly event: string; readonly payloadJson: string } | null {
  if (typeof raw !== "string" || !raw.startsWith(UI_EVENT_PREFIX)) return null;
  if (raw.length > UI_EVENT_PREFIX.length + 65 + UI_CLIENT_PAYLOAD_MAX * 2) return null;
  const rest = raw.slice(UI_EVENT_PREFIX.length);
  const space = rest.indexOf(" ");
  const event = space < 0 ? rest : rest.slice(0, space);
  if (!UI_EVENT_NAME_RE.test(event)) return null;
  const payloadRaw = space < 0 ? "null" : rest.slice(space + 1).trim();
  const body = payloadRaw === "" ? "null" : payloadRaw;
  if (utf8Length(body) > UI_CLIENT_PAYLOAD_MAX) return null;
  try {
    const parsed = JSON.parse(body, (key, value) => {
      if (key === "__proto__" || key === "constructor" || key === "prototype") throw new Error("reserved key");
      return value;
    }) as unknown;
    const cleaned = cleanJson(parsed);
    const canonical = JSON.stringify(cleaned);
    if (utf8Length(canonical) > UI_CLIENT_PAYLOAD_MAX) return null;
    return { event, payloadJson: canonical };
  } catch {
    return null;
  }
}

/** The longest text a client's line may come with (characters): more is no line of chat at all, not one cut short. */
export const CHAT_RAW_MOST = CHAT_TEXT_MOST * 4;

/** What a client is told, alone, when its lines come faster than its budget (server/seat.ts `chat`). */
export const CHAT_FLOOD = "You are typing too fast: that line was not sent.";

/**
 * Control characters (C0, DEL, C1), the line and paragraph separators, the marks that turn text's direction
 * (embeddings, overrides, isolates) and the invisible ones (zero-width, word joiner, the byte-order mark).
 */
const UNSAID = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff\\ufff9-\\ufffb]", "g");

/** `text` as a line of chat (see the header), or null: it is no line — not a string, too long, nothing left of it. */
export function cleanChat(text: unknown): string | null {
  if (typeof text !== "string" || text.length > CHAT_RAW_MOST) return null;
  // (Cut by code points, so that no character is split in two.)
  const kept = Array.from(text.replace(UNSAID, " ").replace(/\s+/g, " ").trim()).slice(0, CHAT_TEXT_MOST).join("").trimEnd();
  return kept === "" ? null : kept;
}

/** How a client stands as a line is said or heard: alive, dead (with a side), or a spectator (no side). */
export interface ChatStanding {
  readonly living: boolean;
  /** It watches with no side (CS's spectator team). */
  readonly spec: boolean;
  /** Its side: a team in play (-1: none). */
  readonly side: number;
}

/** How client `seat` stands in the match `state` (see the header). */
export function standingOf(seat: Seat, state: Readonly<SimState>): ChatStanding {
  if (seat.soldier >= 0) {
    const s = state.soldiers.find((x) => x.id === seat.soldier);
    return { living: s?.alive === true, spec: false, side: s?.team ?? -1 };
  }
  // One who watches: with a side (held back until its mode lets it in, or watching as that side does) as that side's
  // dead; with none, a spectator.
  if (seat.watcher && seat.side >= 0) return { living: false, spec: false, side: seat.side };
  return { living: false, spec: true, side: -1 };
}

/** Does a client standing `to` hear a line said by one standing `from` (see the header)? Not asked of the speaker itself. */
export function hears(from: ChatStanding, to: ChatStanding, team: boolean, deadTalk: boolean, state: Readonly<Pick<SimState, "teams" | "relations">>): boolean {
  // The dead and the spectators are heard by their own, or by everyone where the dead talk.
  const reaches = from.living || deadTalk || !to.living;
  if (!team) return reaches;
  if (from.spec) return to.spec;
  // (A side hostile to itself is a free-for-all: each soldier its own side.)
  return reaches && !to.spec && to.side === from.side && from.side >= 0 && teamRelation(state, from.side, from.side) === REL.Ally;
}

/** The name a client's lines go under: the one it joined with, else its soldier's. */
function nameOf(seat: Seat, state: Readonly<SimState>): string {
  if (seat.name) return seat.name;
  return state.soldiers.find((x) => x.id === seat.soldier)?.name ?? "Player";
}

/** What `relay` takes of its server. */
export interface Relaying {
  /** Every client of the match. */
  readonly seats: Iterable<Seat>;
  /** The match as it stands (its soldiers, its teams, its rules). */
  readonly state: Readonly<SimState>;
  /** The server's time, ms (the budget's). */
  readonly now: number;
  /** Send a client a line (the server numbers it). */
  readonly send: (seat: Seat, line: Omit<ChatMessage, "n">) => void;
  // appended (M10 SC2: server/hooks.ts)
  /** The match, and the server's hooks a line is put to (absent: none). */
  readonly sim?: Sim;
  readonly hooks?: ServerHooks;
}

/** A line the server says to one client alone (a flood's notice, a command's reply). */
/** A script action's command line (`!act_…`). */
const ACTION_LINE = /^!act_[0-9a-f]+_/i;

const notice = (text: string): Omit<ChatMessage, "n"> => ({ t: "chat", from: "notice", name: "", side: -1, text });

/**
 * `text` (to the side alone: `team`) as the server's hooks leave it (server/hooks.ts): a command's reply sent to its
 * speaker, the line itself changed — or null: nobody hears it.
 */
function hooked(seat: Seat, text: string, team: boolean, o: Relaying): { readonly text: string; readonly team: boolean } | null {
  // A script action's key press (script/host/natives/presentation.ts names them `!act_<script>_<name>`) is never chat:
  // whether a script took it or none did (its script stopped, the match between scripts), nobody hears it.
  if (ACTION_LINE.test(text)) {
    if (o.sim && o.hooks) askCommand(o.sim, o.hooks, { seatId: seat.id, soldierId: seat.soldier, name: nameOf(seat, o.state) }, text);
    return null;
  }
  if (!o.sim || !o.hooks) return { text, team };
  const who = { seatId: seat.id, soldierId: seat.soldier, name: nameOf(seat, o.state) };
  const command = askCommand(o.sim, o.hooks, who, text);
  const reply = command ? cleanChat(command.reply) : null;
  if (reply) o.send(seat, notice(reply));
  if (command && !command.show) return null;
  const p = askChat(o.sim, o.hooks, { ...who, text, team });
  const said = p ? cleanChat(p.text) : null;
  return p && said !== null ? { text: said, team: p.team } : null;
}

/**
 * Client `seat`'s line (never trusted: its shape is checked here): cleaned, held to its budget — past it, the client
 * is told once, alone — and sent to whoever hears it. The line as it was relayed, or null: nothing was.
 */
export function relay(seat: Seat, message: ChatRequest, o: Relaying): Omit<ChatMessage, "n"> | null {
  if (typeof message.text === "string" && message.text.startsWith(UI_EVENT_PREFIX)) {
    if (seat.waiting || !seat.uiEvents.take(o.now)) return null;
    const parsed = parseUiCommandLine(message.text);
    if (!parsed) return null;
    if (o.sim && o.hooks) {
      askUiCommand(o.sim, o.hooks, { seatId: seat.id, soldierId: seat.soldier, name: nameOf(seat, o.state) }, parsed.event, parsed.payloadJson);
    }
    return null;
  }
  const text = cleanChat(message.text);
  if (text === null || seat.waiting) return null;
  if (!seat.chat.take(o.now)) {
    if (!seat.chatDropped) o.send(seat, notice(CHAT_FLOOD));
    seat.chatDropped = true;
    return null;
  }
  seat.chatDropped = false;
  const said = hooked(seat, text, message.team === true, o);
  if (!said) return null;
  const team = said.team;
  const from = standingOf(seat, o.state);
  const line: Omit<ChatMessage, "n"> = {
    t: "chat",
    from: "player",
    name: nameOf(seat, o.state),
    side: from.side,
    text: said.text,
    ...(team ? { team: true as const } : {}),
    ...(from.spec ? { spec: true as const } : !from.living ? { dead: true as const } : {}),
  };
  const deadTalk = o.state.rules.deadTalk;
  for (const to of o.seats) {
    if (to.waiting || to.away) continue;
    if (to === seat || hears(from, standingOf(to, o.state), team, deadTalk, o.state)) o.send(to, line);
  }
  return line;
}

/** The server's console says `text` in everyone's chat (its `say`): "Console: …". */
export function consoleChat(text: string): Omit<ChatMessage, "n"> {
  return { t: "chat", from: "console", name: "Console", side: -1, text: cleanChat(text) ?? "" };
}
