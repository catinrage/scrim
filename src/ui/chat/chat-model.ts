/**
 * The chat box's model (ui/chat/chat-box.ts draws it; client/net/chat-inbox.ts brings the lines): CS's — the recent
 * lines bottom-left, each fading once it has stood `CHAT_LIFE` seconds; opened (I to everyone, U to the side) the
 * line being typed, and the history behind it whatever its age. Pure: the time is handed in (seconds of real time).
 */
import { CHAT_TEXT_MOST } from "../../net/protocol";
import type { ChatLine } from "../../client/net/chat-inbox";

/** Seconds a line stands before it fades (CS's hud_saytext_time 12, near enough). */
export const CHAT_LIFE = 10;
/** Seconds its fade takes. */
export const CHAT_FADE = 1.2;
/** Lines shown while the box is shut, and while it is open (the history). */
export const SHOWN_SHUT = 6;
export const SHOWN_OPEN = 12;

/** To whom the line being typed goes. */
export type ChatMode = "all" | "team";

/** The box: shut, or open to `mode` with the line being typed. */
export interface ChatState {
  readonly open: ChatMode | null;
  readonly draft: string;
}

export const SHUT: ChatState = { open: null, draft: "" };

/** A line as the box holds it: the line, and when it came (s). */
export interface HeldLine {
  readonly line: ChatLine;
  readonly at: number;
}

/** A line to draw, and how much of it shows (1 whole … 0 gone). */
export interface ShownLine {
  readonly held: HeldLine;
  readonly opacity: number;
}

/** Open the box to `mode`: an empty line (opened again to the other, the line typed so far stays). */
export const openChat = (s: ChatState, mode: ChatMode): ChatState => ({ open: mode, draft: s.open ? s.draft : "" });

/** The line being typed is now `text` (cut at what a line keeps). */
export const editChat = (s: ChatState, text: string): ChatState => (s.open ? { ...s, draft: Array.from(text).slice(0, CHAT_TEXT_MOST).join("") } : s);

/** Enter: the box shuts, and what was typed — if anything — is said, to whom it was opened to. */
export function submitChat(s: ChatState): { readonly state: ChatState; readonly say: { readonly text: string; readonly team: boolean } | null } {
  const text = s.draft.trim();
  return { state: SHUT, say: s.open && text !== "" ? { text, team: s.open === "team" } : null };
}

/** Escape: the box shuts, the line let go. */
export const cancelChat = (): ChatState => SHUT;

/** How much of a line `age` seconds old shows while the box is shut. */
export function lineOpacity(age: number): number {
  if (age <= CHAT_LIFE) return 1;
  if (age >= CHAT_LIFE + CHAT_FADE) return 0;
  return 1 - (age - CHAT_LIFE) / CHAT_FADE;
}

/** The lines to draw at `now` (oldest first): shut, the last few that have not faded; open, the history whole. */
export function shownLines(lines: readonly HeldLine[], now: number, open: boolean): ShownLine[] {
  const last = lines.slice(-(open ? SHOWN_OPEN : SHOWN_SHUT));
  if (open) return last.map((held) => ({ held, opacity: 1 }));
  return last.map((held) => ({ held, opacity: lineOpacity(now - held.at) })).filter((l) => l.opacity > 0);
}

/** What stands before a line's name, as CS prints it: "*DEAD* ", "*SPEC* ", "(Team) " — or nothing. */
export function linePrefix(l: ChatLine): string {
  if (l.from !== "player") return "";
  return `${l.spec ? "*SPEC* " : l.dead ? "*DEAD* " : ""}${l.team ? "(Team) " : ""}`;
}

/** The line as plain text ("*DEAD* (Team) Ada: gg"): a notice is its words alone. */
export const lineText = (l: ChatLine): string => (l.from === "notice" ? l.text : `${linePrefix(l)}${l.name}: ${l.text}`);
