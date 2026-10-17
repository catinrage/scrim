/**
 * What scripts say to the player (M10 SC3: the sim's `scriptSay`, sim/events-scripts.ts — each client is sent those
 * meant for it: its own, its side's, everyone's), shown where the HUD already says such things: a line of chat
 * ("chat", under the script's name, as the server's console speaks there), the words under the crosshair the mode
 * callout flashes ("center"), a line of the feed ("feed", as the server's `say`). Panels and menus of a script's own
 * design are the widget protocol's (SC4).
 */
import type { ChatInbox } from "../client/net/chat-inbox";
import type { SimEventMap } from "../sim/events";

/** Where the words go. */
export interface ScriptWordsOut {
  readonly chat: ChatInbox | null;
  readonly feed: (text: string) => void;
  readonly center: (text: string) => void;
}

/** Subscribe to the sim's `scriptSay` (its `events.on`). */
type On = (type: "scriptSay", fn: (e: SimEventMap["scriptSay"]) => void) => () => void;

/** A script's words as a line of chat: from the console's place, under the script's name. */
export const chatLineOf = (e: Pick<SimEventMap["scriptSay"], "script" | "text">) => ({ t: "chat" as const, n: 0, from: "console" as const, name: e.script, side: -1, text: e.text });

export class ScriptWords {
  private readonly off: () => void;

  constructor(on: On, out: ScriptWordsOut) {
    this.off = on("scriptSay", (e) => {
      if (e.kind === "chat") out.chat?.take(chatLineOf(e));
      else if (e.kind === "center") out.center(e.text);
      else out.feed(e.text);
    });
  }

  dispose(): void {
    this.off();
  }
}
