/**
 * A game's brief (client/looks/mode-briefs.ts, ui/mode-brief.ts): every game the menu lists but the Tutorial has one,
 * its key is F2 and rebindable, it comes up by itself only the first time a game is played (ui/brief-gate.ts,
 * client/brief-memory.ts), and it is a layer that holds the clock and shuts on accept and back.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { BRIEFS_KEY, BriefMemory } from "../src/client/brief-memory";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { briefOf, MODE_BRIEFS } from "../src/client/looks/mode-briefs";
import { conflictsOf, DEFAULT_BINDINGS, isBindable } from "../src/core/bindings";
import { TUTORIAL_MODE } from "../src/sim/tutorial/types";
import { BRIEF_AFTER, BriefGate } from "../src/ui/brief-gate";
import { actionKey } from "../src/ui/key-labels";
import { isPausedLayer, nextLayer } from "../src/ui/layers";
import { briefEyebrow, BriefScreen } from "../src/ui/mode-brief";
import { installFakeDom, type FakeDom } from "./fake-dom";

/** A page's storage, in memory. */
const storage = (init: Record<string, string> = {}) => {
  const items = new Map(Object.entries(init));
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
};

describe("the briefs", () => {
  test("every game the menu lists has one, but the Tutorial; each under its menu name", () => {
    const listed = Object.values(MODE_HUDS).filter((h) => h.menu);
    expect(listed.length).toBeGreaterThan(8);
    for (const hud of listed) {
      if (hud.id === TUTORIAL_MODE) continue;
      expect([hud.id, briefOf(hud.id)?.title]).toEqual([hud.id, hud.menu!.title]);
    }
    expect(briefOf(TUTORIAL_MODE)).toBeNull();
    expect(briefOf("no-such-mode")).toBeNull();
  });

  test("a game in two forms shares one brief, remembered once", () => {
    expect(briefOf("strike-practice")).toBe(briefOf("strike"));
    expect(briefOf("shardfall-demo")).toBe(briefOf("shardfall"));
  });

  test("each is short enough for its card: a few notes, each a line or two; its keys an action or a short label", () => {
    for (const b of Object.values(MODE_BRIEFS)) {
      expect(b.about.length).toBeLessThanOrEqual(240);
      expect(b.goal.length).toBeLessThanOrEqual(190);
      expect(b.notes.length).toBeGreaterThanOrEqual(3);
      expect(b.notes.length).toBeLessThanOrEqual(5);
      for (const n of b.notes) {
        expect(n.text.length).toBeLessThanOrEqual(120);
        for (const k of n.keys ?? []) expect(isBindable(k) || k.length <= 2).toBe(true);
      }
    }
  });

  test("Heist's speaks of the sap, the money, the police and the second way out", () => {
    const text = JSON.stringify(briefOf("heist"));
    for (const word of ["sap", "money", "police", "two"]) expect(text).toContain(word);
  });
});

describe("its key", () => {
  test("F2 by default, held by nothing else, printed as the player has bound it", () => {
    expect(DEFAULT_BINDINGS.brief).toBe("F2");
    expect(conflictsOf(DEFAULT_BINDINGS, "brief", "F2")).toEqual([]);
    expect(actionKey(DEFAULT_BINDINGS, "brief")).toBe("F2");
    expect(actionKey({ ...DEFAULT_BINDINGS, brief: "KeyL" }, "brief")).toBe("L");
    expect(actionKey({ ...DEFAULT_BINDINGS, brief: "" }, "brief")).toBe("—");
  });

  test("it opens the brief over play and over the results, shuts it, and leaves the other menus alone", () => {
    expect(nextLayer("none", "brief")).toBe("brief");
    expect(nextLayer("results", "brief")).toBe("brief");
    expect(nextLayer("brief", "brief")).toBe("none");
    expect(nextLayer("brief", "back")).toBe("none");
    expect(nextLayer("brief", "pause")).toBe("none");
    expect(nextLayer("pause", "brief")).toBe("pause");
    expect(nextLayer("settings", "brief")).toBe("settings");
    expect(isPausedLayer("brief")).toBe(true);
  });
});

describe("the memory of briefs shown", () => {
  test("kept in the page's storage, and read back by the next page", () => {
    const s = storage();
    const m = new BriefMemory(s);
    expect(m.has("heist")).toBe(false);
    m.add("heist");
    m.add("heist");
    expect(JSON.parse(s.items.get(BRIEFS_KEY)!)).toEqual(["heist"]);
    expect(new BriefMemory(s).has("heist")).toBe(true);
  });

  test("what is not a list of ids is nothing shown; storage that throws, or none, remembers for the page's life", () => {
    expect(new BriefMemory(storage({ [BRIEFS_KEY]: "{oops" })).has("tdm")).toBe(false);
    expect(new BriefMemory(storage({ [BRIEFS_KEY]: '{"tdm":1}' })).has("tdm")).toBe(false);
    expect(new BriefMemory(storage({ [BRIEFS_KEY]: '["tdm",3]' })).has("tdm")).toBe(true);
    const throws = { getItem: (): string => { throw new Error("blocked"); }, setItem: (): void => { throw new Error("blocked"); } };
    for (const m of [new BriefMemory(throws), new BriefMemory(null)]) {
      m.add("dm");
      expect(m.has("dm")).toBe(true);
    }
  });
});

describe("when it comes by itself", () => {
  const heist = briefOf("heist")!;

  test("the first time, once the match has been clear a moment; then never again", () => {
    const memory = new BriefMemory(null);
    const gate = new BriefGate(heist, memory, true);
    expect(gate.update(false, 5)).toBe(false);
    expect(gate.update(true, BRIEF_AFTER / 2)).toBe(false);
    // (Something up over the match starts the wait again.)
    expect(gate.update(false, 0.1)).toBe(false);
    expect(gate.update(true, BRIEF_AFTER / 2)).toBe(false);
    expect(gate.update(true, BRIEF_AFTER / 2)).toBe(true);
    gate.shown();
    expect(memory.has("heist")).toBe(true);
    expect(gate.update(true, 10)).toBe(false);
    expect(new BriefGate(heist, memory, true).update(true, 10)).toBe(false);
  });

  test("never on a page that named its match, nor in a mode without a brief", () => {
    expect(new BriefGate(heist, new BriefMemory(null), false).update(true, 10)).toBe(false);
    expect(new BriefGate(null, new BriefMemory(null), true).update(true, 10)).toBe(false);
  });

  test("its key shows it before it came by itself: it does not come again", () => {
    const gate = new BriefGate(heist, new BriefMemory(null), true);
    gate.shown();
    expect(gate.update(true, 10)).toBe(false);
  });
});

describe("the screen", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  test("prints the game, its objective and its notes with their keys, and shuts on accept and back", () => {
    dom = installFakeDom();
    const parent = dom.document.createElement("div") as unknown as HTMLElement;
    const heard = { close: 0, sounds: [] as string[] };
    const screen = new BriefScreen(parent, { close: () => void heard.close++, sound: (s) => void heard.sounds.push(s) });
    expect(screen.root.hidden).toBe(true);
    const brief = briefOf("heist")!;
    screen.show(brief, { first: true, key: (k) => (isBindable(k) ? actionKey({ ...DEFAULT_BINDINGS, use: "KeyF" }, k) : k) });
    expect(screen.root.hidden).toBe(false);
    expect(screen.brief).toBe(brief);
    const text = screen.root.textContent ?? "";
    for (const part of [briefEyebrow(true), brief.title, brief.goal, ...brief.notes.map((n) => n.text), "Shows this again"]) expect(text).toContain(part);
    // (Use is the player's F here.)
    const keys = [...screen.root.querySelectorAll(".brief-note")].map((n) => [...n.querySelectorAll(".k-key")].map((k) => k.textContent));
    expect(keys[1]).toEqual(["F"]);
    expect(keys[4]).toEqual([]);
    screen.act("down");
    expect(heard.close).toBe(0);
    screen.act("accept");
    screen.act("back");
    expect(heard.close).toBe(2);
    expect(heard.sounds).toEqual(["confirm", "confirm"]);
    screen.hide();
    expect([screen.root.hidden, screen.brief]).toEqual([true, null]);
  });
});
