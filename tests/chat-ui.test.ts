/**
 * The chat box (ui/chat/): its model — open, type, send, let go; lines that fade after a while, the history whole
 * while it is open; CS's marks before a name — and the box on a page (a fake DOM, the game's real input): opened, it
 * holds the game's keys, Enter sends its line to the server, Escape lets it go and is no pause, the key that opened it
 * types nothing, and every line is printed as text.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { ChatInbox, type ChatLine } from "../src/client/net/chat-inbox";
import { Input } from "../src/core/input";
import type { ChatMessage, ChatRequest } from "../src/net/protocol";
import { CHAT_TEXT_MOST } from "../src/net/protocol";
import { ChatBox } from "../src/ui/chat/chat-box";
import { cancelChat, CHAT_FADE, CHAT_LIFE, editChat, lineOpacity, lineText, openChat, SHOWN_OPEN, SHOWN_SHUT, shownLines, SHUT, submitChat, type HeldLine } from "../src/ui/chat/chat-model";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

let dom: FakeDom | null = null;
const made: ChatBox[] = [];
afterEach(() => {
  for (const box of made.splice(0)) box.dispose();
  dom?.restore();
  dom = null;
});

const line = (over: Partial<ChatLine> = {}): ChatLine => ({ from: "player", name: "Ada", side: 0, text: "gg", team: false, dead: false, spec: false, ...over });
const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({ t: "chat", n: 1, from: "player", name: "Ada", side: 0, text: "gg", ...over });

describe("the chat box's model", () => {
  test("opened to all or to the side; typed; Enter says the line to whom it was opened to; Escape lets it go", () => {
    const team = editChat(openChat(SHUT, "team"), "  hold mid  ");
    expect(submitChat(team)).toEqual({ state: SHUT, say: { text: "hold mid", team: true } });
    expect(submitChat(editChat(openChat(SHUT, "all"), "gl hf")).say).toEqual({ text: "gl hf", team: false });
    // Nothing typed (or only blanks): nothing said. Shut: nothing typed at all.
    expect([submitChat(openChat(SHUT, "all")).say, submitChat(editChat(openChat(SHUT, "all"), "   ")).say, editChat(SHUT, "x")]).toEqual([null, null, SHUT]);
    expect(cancelChat()).toEqual(SHUT);
    // A line keeps no more than the server would.
    expect(Array.from(editChat(openChat(SHUT, "all"), "é".repeat(400)).draft)).toHaveLength(CHAT_TEXT_MOST);
    // Opened again to the other, the line typed so far stays.
    expect(openChat(editChat(openChat(SHUT, "all"), "wait"), "team")).toEqual({ open: "team", draft: "wait" });
  });

  test("a line stands CHAT_LIFE seconds, then fades; open, the history shows whole whatever its age", () => {
    expect([lineOpacity(0), lineOpacity(CHAT_LIFE), lineOpacity(CHAT_LIFE + CHAT_FADE), lineOpacity(CHAT_LIFE + 9)]).toEqual([1, 1, 0, 0]);
    expect(lineOpacity(CHAT_LIFE + CHAT_FADE / 2)).toBeCloseTo(0.5, 9);
    const lines: HeldLine[] = Array.from({ length: 20 }, (_, i) => ({ line: line({ text: `l${i}` }), at: i }));
    const shut = shownLines(lines, 25, false);
    // Shut: the last few alone; of those, only what has not faded (l19 is 11 s old at 30: on its way out).
    expect(shut.map((l) => l.held.line.text)).toEqual(["l14", "l15", "l16", "l17", "l18", "l19"]);
    expect(shut.length).toBe(SHOWN_SHUT);
    const late = shownLines(lines, 30, false);
    expect([late.map((l) => l.held.line.text), late[0]!.opacity > 0 && late[0]!.opacity < 1]).toEqual([["l19"], true]);
    const open = shownLines(lines, 1000, true);
    expect([open.length, open.every((l) => l.opacity === 1), open.at(-1)?.held.line.text]).toEqual([SHOWN_OPEN, true, "l19"]);
    expect(shownLines(lines, 1000, false)).toEqual([]);
  });

  test("CS's marks: *DEAD*, *SPEC*, (Team) before the name; Console's line; a notice is its words alone", () => {
    expect([
      lineText(line()),
      lineText(line({ dead: true, team: true })),
      lineText(line({ spec: true })),
      lineText(line({ from: "console", name: "Console", text: "restart in 5" })),
      lineText(line({ from: "notice", name: "", text: "too fast" })),
    ]).toEqual(["Ada: gg", "*DEAD* (Team) Ada: gg", "*SPEC* Ada: gg", "Console: restart in 5", "too fast"]);
  });

  test("the inbox keeps what the server sent, held to its shape, and says a line only when there is one", () => {
    const sent: ChatRequest[] = [];
    const inbox = new ChatInbox((m) => void sent.push(m));
    expect([inbox.say("   ", false), inbox.say(" hi ", true), inbox.say("yo", false)]).toEqual([false, true, true]);
    expect(sent).toEqual([{ t: "chat", text: "hi", team: true }, { t: "chat", text: "yo" }]);
    inbox.take(msg({ from: "who" as never, side: 1.5, dead: "yes" as never }));
    expect(inbox.lines[0]).toEqual({ from: "player", name: "Ada", side: -1, text: "gg", team: false, dead: false, spec: false });
    for (let i = 0; i < 60; i++) inbox.take(msg({ text: `m${i}` }));
    expect([inbox.count, inbox.lines.length, inbox.since(inbox.count - 2).map((l) => l.text)]).toEqual([61, 48, ["m58", "m59"]]);
  });
});

describe("the chat box on the page", () => {
  function page() {
    const d = (dom = installFakeDom("?manual"));
    const input = new Input(d.document.getElementById("view") as unknown as HTMLElement);
    const sent: ChatRequest[] = [];
    const inbox = new ChatInbox((m) => void sent.push(m));
    const box = new ChatBox(d.document.body as unknown as HTMLElement, { inbox, colorOf: (side) => (side === 0 ? "#ff7556" : null), hold: () => input.hold() });
    made.push(box);
    const key = (code: string, more: Record<string, unknown> = {}): { defaultPrevented: boolean } => {
      const e = {
        ...fakeEvent("keydown", { code, ...more }),
        defaultPrevented: false,
        preventDefault(): void {
          e.defaultPrevented = true;
        },
      };
      d.window.fire(e);
      if (!more.repeat) d.window.fire(fakeEvent("keyup", { code }));
      return e;
    };
    const field = (): FakeElement => d.document.querySelector<FakeElement>(".chat-input")!;
    const type = (text: string): void => {
      field().value = text;
      field().dispatchEvent(fakeEvent("input"));
    };
    return { d, input, inbox, sent, box, key, field, type, root: () => d.document.querySelector<FakeElement>(".chat")! };
  }

  test("opened, the game's keys are held and the line has the keyboard; Enter sends it to the server", () => {
    const p = page();
    p.d.window.fire(fakeEvent("keydown", { code: "KeyW" }));
    expect(p.input.isDown("up")).toBe(true);
    p.box.open("team");
    expect([p.input.isDown("up"), p.input.held, p.d.document.activeElement === p.field(), p.root().classList.contains("is-open")]).toEqual([false, true, true, true]);
    p.input.endFrame();
    // The key that opened it, still held, types nothing; a fresh key is the line's.
    expect(p.key("KeyU", { repeat: true }).defaultPrevented).toBe(true);
    for (const code of ["Space", "KeyW", "KeyR", "Digit1"]) expect({ code, prevented: p.key(code).defaultPrevented, pressed: p.input.pressed("up") || p.input.pressed("respawn") }).toEqual({ code, prevented: false, pressed: false });
    p.type("rotate b");
    expect(p.key("Enter").defaultPrevented).toBe(true);
    expect(p.sent).toEqual([{ t: "chat", text: "rotate b", team: true }]);
    expect([p.box.mode, p.input.held, p.root().classList.contains("is-open")]).toEqual([null, false, false]);
  });

  test("Escape lets the line go, and is no pause", () => {
    const p = page();
    p.box.open("all");
    p.type("never mind");
    p.key("Escape");
    expect([p.box.mode, p.sent, p.input.pressed("pause"), p.input.held]).toEqual([null, [], false, false]);
  });

  test("lines are drawn as text — markup and all —, the name in its side's colour; they fade, and opening shows them again", () => {
    const p = page();
    p.inbox.take(msg({ name: "<i>Ada</i>", text: "<b>gg</b>", dead: true, team: true }));
    p.inbox.take(msg({ from: "console", name: "Console", side: -1, text: "Round two" }));
    p.box.update(0.016);
    const rows = p.d.document.querySelectorAll<FakeElement>(".chat-line");
    expect((rows as FakeElement[]).map((r) => r.textContent)).toEqual(["*DEAD* (Team)<i>Ada</i>:<b>gg</b>", "Console:Round two"]);
    expect((p.d.document.querySelector(".chat-name") as unknown as HTMLElement).style.getPropertyValue("--team")).toBe("#ff7556");
    expect(p.box.shownText()).toEqual(["*DEAD* (Team) <i>Ada</i>: <b>gg</b>", "Console: Round two"]);
    p.box.update(CHAT_LIFE + CHAT_FADE);
    expect([p.box.shownText(), p.d.document.querySelectorAll(".chat-line").length]).toEqual([[], 0]);
    p.box.open("all");
    expect(p.box.shownText()).toHaveLength(2);
  });
});
