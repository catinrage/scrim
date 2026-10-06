/**
 * The loading screens' tips (ui/tips): a wait for a mode with tips of its own shows only those, any other the general
 * ones; each pool goes round from where it was left; a key named in a tip prints the player's binding now — a rebound
 * key its new one —; every tip names only keys that exist and modes that exist; and on the fake page a tip line
 * changes while the wait lasts, goes when it ends, and stands still on the shot harness's page — on the curtain too.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { DEFAULT_BINDINGS, type Bindings } from "../src/core/bindings";
import { modes } from "../src/sim/teams/modes";
import { CURTAIN, Curtain } from "../src/ui/shell/curtain";
import { keyOf, poolOf, TIP_MS, TipDeck, tipNames, tipParts, type Tip } from "../src/ui/tips/deck";
import { TIP_SWAP_MS, TipLine } from "../src/ui/tips/tip-line";
import { TIPS } from "../src/ui/tips/tips";
import { installFakeDom, type FakeDom } from "./fake-dom";
import { manualRaf, type ManualRaf } from "./session-fixtures";

const OWN: readonly Tip[] = [
  { id: "a", text: "General A" },
  { id: "b", text: "General B" },
  { id: "c", text: "General C" },
  { id: "h1", text: "Heist one", modes: ["heist"] },
  { id: "h2", text: "Heist two", modes: ["heist"] },
  { id: "s1", text: "Both strikes", modes: ["strike", "strike-practice"] },
];

const rebound = (changes: Partial<Bindings>): Bindings => ({ ...DEFAULT_BINDINGS, ...changes });

describe("which tips a wait shows", () => {
  test("a mode with tips of its own shows only those; the menu, a server not yet answered and any other mode the general ones", () => {
    const ids = (mode: string | null): string[] => poolOf(OWN, mode).tips.map((t) => t.id);
    expect(ids("heist")).toEqual(["h1", "h2"]);
    expect(ids("strike-practice")).toEqual(["s1"]);
    expect(ids(null)).toEqual(["a", "b", "c"]);
    expect(ids("tdm")).toEqual(["a", "b", "c"]);
    expect(ids("no-such-mode")).toEqual(["a", "b", "c"]);
  });

  test("each pool goes round from where it was left, a place of the caller's choosing the first time", () => {
    const deck = new TipDeck(OWN, (n) => n - 1);
    const next = (mode: string | null): string => deck.next(mode)!.tip.id;
    expect([next(null), next(null), next(null), next(null)]).toEqual(["c", "a", "b", "c"]);
    // (Another pool keeps its own place; the general one goes on where it stopped.)
    expect([next("heist"), next("heist"), next("heist")]).toEqual(["h2", "h1", "h2"]);
    expect(next("dm")).toBe("a");
    expect(deck.next("heist")).toMatchObject({ index: 1, count: 2 });
    expect(new TipDeck([]).next(null)).toBeNull();
  });
});

describe("a tip's keys", () => {
  test("print the player's binding now: a rebound key its new one, a key nobody has as such", () => {
    const text = "Crouch with {crouch}, open the console with {Backquote}.";
    expect(tipParts(text, DEFAULT_BINDINGS)).toEqual([{ text: "Crouch with " }, { key: "C" }, { text: ", open the console with " }, { key: "`" }, { text: "." }]);
    expect(tipParts(text, rebound({ crouch: "ControlLeft Pad11" }))[1]).toEqual({ key: "Ctrl" });
    // (The first key of the keyboard's class: a gamepad's button is not one.)
    expect(tipParts("{crouch}", rebound({ crouch: "Pad11 Mouse4" }))).toEqual([{ key: "Mouse 4" }]);
    expect(tipParts("{crouch}", rebound({ crouch: "" }))).toEqual([{ key: "—" }]);
    expect(keyOf("Escape", DEFAULT_BINDINGS)).toBe("Esc");
    // A name that is no action and no fixed key stays as written.
    expect(tipParts("a {Heist} b", DEFAULT_BINDINGS)).toEqual([{ text: "a {Heist} b" }]);
  });
});

describe("the tips themselves", () => {
  test("a few dozen, each with its own id, naming only keys and modes that exist; every pool a wait can show has some", () => {
    expect(TIPS.length).toBeGreaterThanOrEqual(25);
    // (Each game mode brings a handful of its own — Beacon's five, Nightfall's six, Capture the Flag's five: a few dozen a
    // pool, not a few dozen in all.)
    expect(TIPS.length).toBeLessThanOrEqual(80);
    expect(new Set(TIPS.map((t) => t.id)).size).toBe(TIPS.length);
    for (const tip of TIPS) {
      expect({ id: tip.id, keys: tipNames(tip.text).filter((name) => keyOf(name, DEFAULT_BINDINGS) === null) }).toEqual({ id: tip.id, keys: [] });
      for (const mode of tip.modes ?? []) expect({ id: tip.id, mode, known: mode in modes() }).toEqual({ id: tip.id, mode, known: true });
      // (Two lines, three at most, in the margin's width.)
      expect({ id: tip.id, long: tip.text.length > 150 }).toEqual({ id: tip.id, long: false });
    }
    for (const mode of [null, "heist", "strike", "strike-practice", "ctf"]) expect(poolOf(TIPS, mode).tips.length).toBeGreaterThan(1);
  });
});

describe("on the page", () => {
  let dom: FakeDom;
  let raf: ManualRaf;

  beforeEach(() => {
    dom = installFakeDom();
    raf = manualRaf();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    raf.restore();
    dom.restore();
  });

  const body = (): HTMLElement => dom.document.body as unknown as HTMLElement;

  test("a tip line changes every few seconds while the wait lasts, prints the binding as it is, and goes when the wait ends", () => {
    let bindings = DEFAULT_BINDINGS;
    const deck = new TipDeck([...OWN, { id: "h3", text: "Hold {use}", modes: ["heist"] }]);
    const line = new TipLine(body(), { deck, bindings: () => bindings, still: false });
    expect(line.showing).toBe(false);
    line.start("heist");
    expect([line.showing, line.root.dataset.tip]).toEqual([true, "h1"]);
    // The same wait again changes nothing.
    line.start("heist");
    expect(line.root.dataset.tip).toBe("h1");
    jest.advanceTimersByTime(TIP_MS + TIP_SWAP_MS);
    expect(line.root.dataset.tip).toBe("h2");
    bindings = rebound({ use: "KeyF" });
    jest.advanceTimersByTime(TIP_MS + TIP_SWAP_MS);
    expect([line.root.dataset.tip, line.root.querySelector(".tip-key")?.textContent]).toEqual(["h3", "F"]);
    expect(line.root.querySelector(".tip-count")?.textContent).toBe("03 / 03");
    line.stop();
    expect(line.showing).toBe(false);
    jest.advanceTimersByTime(TIP_MS * 3);
    expect(line.root.dataset.tip).toBe("h3");
  });

  test("on the shot harness's page a tip stays as it is", () => {
    const line = new TipLine(body(), { deck: new TipDeck(OWN), bindings: () => DEFAULT_BINDINGS, still: true });
    line.start(null);
    jest.advanceTimersByTime(TIP_MS * 4);
    expect(line.root.dataset.tip).toBe("a");
  });

  test("the curtain shows the tips of the mode being made while it is down, and a new one each time it comes down", () => {
    const curtain = new Curtain(body(), { progress: () => ({ step: "Loading", fraction: 0, detail: "" }), still: false, tips: { deck: new TipDeck(OWN), bindings: () => DEFAULT_BINDINGS } });
    const tip = (): HTMLElement => curtain.root.querySelector<HTMLElement>(".tip")!;
    expect(tip().hidden).toBe(true);
    curtain.close({ title: "Depot", note: "Heist", mode: "heist" }, () => {});
    jest.advanceTimersByTime(CURTAIN.close);
    expect([tip().hidden, tip().dataset.tip]).toEqual([false, "h1"]);
    curtain.open();
    jest.advanceTimersByTime(CURTAIN.hold + CURTAIN.open);
    raf.frames();
    expect(tip().hidden).toBe(true);
    // The menu's backdrop: no mode, the general tips.
    curtain.close({ title: "Main menu", note: "Scrim" }, () => {});
    expect([tip().hidden, tip().dataset.tip]).toEqual([false, "a"]);
  });
});
