/**
 * Words: commands of the script's own — in chat (`!gg`, `/knife`: SourceMod's way) and in the server's console — and
 * lines to players: their chat, the middle of their screen. (Panels, menus and announcements of the script's own
 * design are SC4's: the widget protocol.)
 */
import { N } from "./_natives";
import { addHandler } from "./_runtime";
import { Player } from "./players";

/**
 * What a command does: `who` said it (null: the server's console), with the words after it. What it returns is
 * said back to whoever said it, alone.
 */
export type CommandFn = (who: Player | null, args: string[]) => string | void;

/**
 * A command of the script's own. Named "!word" or "/word", it is a chat command: a player's line that begins so is
 * not said in chat, it is this. Named "word" (letters, digits, `_`, `.`), it is a command of the server's console
 * (its operator's, rcon's). Given as the script loads.
 */
export function command(name: string, fn: CommandFn, help = ""): void {
  const n = name.trim().toLowerCase();
  N.cmd(n, help);
  const word = n.replace(/^[!/]/, "");
  addHandler(`cmd:${word}`, ((args: [number, ...string[]]) => {
    const [by, ...words] = args;
    const who = by >= 0 ? new Player(by) : null;
    const reply = fn(who, words);
    if (typeof reply === "string" && reply !== "") {
      if (who) who.tell(reply);
      else N.log("info", reply);
    }
  }) as (args: never) => unknown);
}

/** A line in everyone's chat, from the server. */
export function say(text: string): void {
  N.say("chat", -1, -1, String(text));
}

/** A line in the chat of team `team`'s players. */
export function sayTeam(team: number, text: string): void {
  N.say("chat", -1, team, String(text));
}

/** Words in the middle of everyone's screen (of team `team`'s, given one), a moment. */
export function centerPrint(text: string, team = -1): void {
  N.say("center", -1, team, String(text));
}

/** A line of the HUD's feed, for everyone. */
export function announce(text: string): void {
  N.say("feed", -1, -1, String(text));
}
