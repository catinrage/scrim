/**
 * Chat as a client has it (net/protocol.ts "Chat", server/chat.ts): what it says goes to the match's server, which
 * judges who hears it; what comes back — everyone's lines this client may read, the server's console's, a word to it
 * alone — is kept here, the newest last, for the HUD's chat box (ui/chat/). The replica driver of a match on a server
 * makes one (client/replica-driver.ts) — a match against bots in this page too: its server is in the page — and hands
 * it what arrives. Nothing of it is the sim's, nor a replay's.
 */
import { CHAT_TEXT_MOST, type ChatMessage, type ChatRequest } from "../../net/protocol";

/** Lines kept (the chat box shows the last few; opened, a few more). */
export const CHAT_KEPT = 48;

/** A line as the chat box has it: the server's word, and when it came (a number the inbox counts: `count`). */
export interface ChatLine {
  readonly from: ChatMessage["from"];
  readonly name: string;
  readonly side: number;
  readonly text: string;
  readonly team: boolean;
  readonly dead: boolean;
  readonly spec: boolean;
}

export class ChatInbox {
  /** The lines kept, the newest last (at most `CHAT_KEPT`). */
  readonly lines: ChatLine[] = [];
  /** How many lines have come in all (whoever shows them shows those past the count it last saw). */
  count = 0;

  constructor(private readonly send: (message: ChatRequest) => void) {}

  /** Say `text` — to everyone, or (`team`) to the player's side —; the server judges it. False: nothing to say. */
  say(text: string, team: boolean): boolean {
    const said = text.trim().slice(0, CHAT_TEXT_MOST * 2);
    if (said === "") return false;
    this.send({ t: "chat", text: said, ...(team ? { team: true as const } : {}) });
    return true;
  }

  /** Send an authenticated Panorama custom UI event (`!__ui <event> <payloadJson>`) over the server link. */
  sendUi(event: string, payloadJson: string): boolean {
    if (!/^[a-zA-Z0-9_.:-]{1,64}$/.test(event)) return false;
    if (payloadJson.length > 4096) return false;
    this.send({ t: "chat", text: `!__ui ${event} ${payloadJson}` });
    return true;
  }

  /** A line from the server (its shape held to: a server is another build's, or worse). */
  take(message: ChatMessage): void {
    const from = message.from === "console" || message.from === "notice" ? message.from : "player";
    const line: ChatLine = {
      from,
      name: String(message.name ?? ""),
      side: Number.isInteger(message.side) ? message.side : -1,
      text: String(message.text ?? ""),
      team: message.team === true,
      dead: message.dead === true,
      spec: message.spec === true,
    };
    this.lines.push(line);
    if (this.lines.length > CHAT_KEPT) this.lines.shift();
    this.count++;
  }

  /** The lines since `seen` had come (oldest first): what the chat box has not shown yet. */
  since(seen: number): readonly ChatLine[] {
    const fresh = Math.min(this.lines.length, Math.max(0, this.count - seen));
    return fresh === 0 ? [] : this.lines.slice(this.lines.length - fresh);
  }
}
