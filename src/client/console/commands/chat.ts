/**
 * Chat from the console (CS's `say` and `say_team`): the line goes the chat box's way (client/net/chat-inbox.ts) to
 * the match's server, which judges it as any line of chat (server/chat.ts: the budget, the cleaning, who may hear the
 * dead and the spectators) and relays it; it shows in the chat box as it comes back.
 */
import { define, type ConsoleContext, type DefinedCommand } from "../defs";

/** Say `text` to everyone, or (`team`) to the player's side. */
function sayLine(c: ConsoleContext, text: string, team: boolean): void {
  const match = c.match();
  if (!match) return;
  if (!match.chat) return c.fail("Nobody to talk to: this match has no server to hear chat (a replay only plays what was recorded).");
  if (!match.chat.say(text, team)) c.fail(`${team ? "say_team" : "say"} needs something to say.`);
}

export const CHAT_COMMANDS: readonly DefinedCommand[] = [
  define({ id: "say", group: "session", may: "anyone", match: true, args: [{ name: "text", type: "text", rest: true }], help: "A line of chat to everyone, as the chat box sends it (CS's say)." }, (c, [text]) =>
    sayLine(c, String(text), false),
  ),
  define({ id: "say_team", group: "session", may: "anyone", match: true, args: [{ name: "text", type: "text", rest: true }], help: "A line of chat to your side alone, as the team chat sends it (CS's say_team)." }, (c, [text]) =>
    sayLine(c, String(text), true),
  ),
];
