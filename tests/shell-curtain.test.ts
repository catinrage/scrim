/**
 * The curtain between two worlds (ui/shell/curtain.ts; shell.md SH.3), on the
 * fake page and a clock the test moves: it comes down, the worlds are swapped
 * once it is down — never before — it stays down its moment, and it lifts;
 * what it prints is what is really waited for; a still page (the shot
 * harness's) and a player who asked for less motion get no wait at all.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import type { LoadProgress } from "../src/client/session/session";
import { FIRST_TIME } from "../src/ui/loading-screen";
import { CURTAIN, Curtain } from "../src/ui/shell/curtain";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { manualRaf, type ManualRaf } from "./session-fixtures";

const LABEL = { title: "Dust Yard", note: "Team Deathmatch" };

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

interface Rig {
  readonly curtain: Curtain;
  readonly root: FakeElement;
  /** What the session would say of the world being made; the test sets it. */
  progress: LoadProgress;
  /** What happened, in order. */
  readonly log: string[];
  text(part: string): string;
  /** How far the rule is filled (its --progress). */
  filled(): number;
}

function rig(still = false): Rig {
  const log: string[] = [];
  const self = {
    progress: { step: "Loading", fraction: 0, detail: "" } as LoadProgress,
    log,
  };
  const curtain = new Curtain(dom.document.body as unknown as HTMLElement, { progress: () => self.progress, still });
  const root = curtain.root as unknown as FakeElement;
  const part = (name: string): HTMLElement => curtain.root.querySelector<HTMLElement>(`.curtain-${name}`)!;
  return Object.assign(self, {
    curtain,
    root,
    text: (name: string) => part(name).textContent ?? "",
    filled: () => Number(part("fill").style.getPropertyValue("--progress")),
  });
}

describe("the curtain between two worlds", () => {
  test("when what is waited for is the shaders, prepared for the first time on this machine, it says so — and only then", () => {
    const r = rig();
    const first = (): FakeElement => r.root.querySelector(".curtain-first") as unknown as FakeElement;
    expect(first().hidden).toBe(true);
    expect(first().textContent).toBe(`${FIRST_TIME.heading}${FIRST_TIME.text}`);
    r.curtain.close(LABEL, () => {
      r.progress = { step: "Preparing shaders 3/40", fraction: 0.55, detail: "water", first: true };
    });
    jest.advanceTimersByTime(CURTAIN.close);
    raf.frames();
    expect([r.text("step"), first().hidden]).toEqual(["Preparing shaders 3/40", false]);
    // The shaders done, the frame being drawn: the line goes.
    r.progress = { step: "Drawing the first frame", fraction: 1, detail: "" };
    raf.frames();
    expect(first().hidden).toBe(true);
    // A machine that has prepared them before waits without it.
    r.progress = { step: "Preparing shaders 3/40", fraction: 0.55, detail: "water" };
    raf.frames();
    expect(first().hidden).toBe(true);
  });

  test("it is the page's: one element, open, and never the keyboard's", () => {
    const r = rig();
    expect(dom.document.getElementById("curtain")).toBe(r.root);
    expect([r.root.dataset.state, r.curtain.clear, r.root.inert, r.root.getAttribute("role")]).toEqual(["open", true, true, "status"]);
  });

  test("it comes down, and only then are the worlds swapped; it stays down its moment, then lifts", () => {
    const r = rig();
    r.curtain.close(LABEL, () => r.log.push("swap"));
    expect([r.root.dataset.state, r.curtain.clear, r.log]).toEqual(["closing", false, []]);
    expect([r.text("title"), r.text("note"), r.text("step")]).toEqual(["Dust Yard", "Team Deathmatch", "Loading"]);
    jest.advanceTimersByTime(CURTAIN.close - 1);
    expect([r.root.dataset.state, r.log]).toEqual(["closing", []]);
    jest.advanceTimersByTime(1);
    expect([r.root.dataset.state, r.log]).toEqual(["closed", ["swap"]]);

    // The world behind is ready at once: the curtain still stays down its moment, so the card reads.
    r.curtain.open(() => r.log.push("lift"));
    jest.advanceTimersByTime(CURTAIN.hold - 1);
    expect([r.root.dataset.state, r.log]).toEqual(["closed", ["swap"]]);
    jest.advanceTimersByTime(1);
    expect([r.root.dataset.state, r.curtain.clear, r.log]).toEqual(["opening", false, ["swap", "lift"]]);
    jest.advanceTimersByTime(CURTAIN.open);
    expect([r.root.dataset.state, r.curtain.clear]).toEqual(["open", true]);
  });

  test("a world that took longer than the curtain's moment is shown as soon as it is ready", () => {
    const r = rig();
    r.curtain.close(LABEL, () => r.log.push("swap"));
    jest.advanceTimersByTime(CURTAIN.close + CURTAIN.hold + 500);
    r.curtain.open(() => r.log.push("lift"));
    expect([r.root.dataset.state, r.log]).toEqual(["opening", ["swap", "lift"]]);
  });

  test("it prints what is really waited for, once a frame while it is down; the rule never runs backwards", () => {
    const r = rig();
    r.curtain.close(LABEL, () => {
      r.progress = { step: "Building the level", fraction: 0.3, detail: "" };
    });
    expect([r.text("step"), r.filled()]).toEqual(["Loading", 0]);
    jest.advanceTimersByTime(CURTAIN.close);
    raf.frames();
    expect([r.text("step"), r.filled()]).toEqual(["Building the level", 0.3]);
    r.progress = { step: "Preparing shaders 3/9", fraction: 0.66, detail: "water" };
    raf.frames();
    expect([r.text("step"), r.text("detail"), r.filled()]).toEqual(["Preparing shaders 3/9", "water", 0.66]);
    // (A count that grew — more to wait for than was known — does not pull the rule back.)
    r.progress = { step: "Preparing shaders 3/12", fraction: 0.5, detail: "smoke" };
    raf.frames();
    expect([r.text("step"), r.text("detail"), r.filled()]).toEqual(["Preparing shaders 3/12", "smoke", 0.66]);
    r.progress = { step: "Drawing the first frame", fraction: 7, detail: "" };
    raf.frames();
    expect(r.filled()).toBe(1);

    // Lifted: it asks no more.
    r.curtain.open(() => {});
    jest.advanceTimersByTime(CURTAIN.hold + CURTAIN.open);
    r.progress = { step: "never printed", fraction: 0, detail: "" };
    raf.frames(3);
    expect([r.text("step"), raf.pending]).toEqual(["Drawing the first frame", 0]);

    // The next time it comes down the rule starts again.
    r.curtain.close({ title: "Main menu", note: "Scrim" }, () => {});
    expect([r.text("title"), r.text("step"), r.filled()]).toEqual(["Main menu", "never printed", 0]);
  });

  test("a world asked for while it is down already is made at once: the curtain does not come down twice", () => {
    const r = rig();
    r.curtain.close(LABEL, () => r.log.push("first"));
    jest.advanceTimersByTime(CURTAIN.close);
    r.curtain.close({ title: "Dust Valley", note: "Deathmatch" }, () => r.log.push("second"));
    expect([r.root.dataset.state, r.log, r.text("title")]).toEqual(["closed", ["first", "second"], "Dust Valley"]);
    // And one asked for while it is still coming down takes the place of the one before it.
    const again = rig();
    again.curtain.close(LABEL, () => again.log.push("first"));
    jest.advanceTimersByTime(100);
    again.curtain.close({ title: "Dust Valley", note: "Deathmatch" }, () => again.log.push("second"));
    jest.advanceTimersByTime(CURTAIN.close);
    expect(again.log).toEqual(["second"]);
  });

  test("a still page — the shot harness's, or a player who asked for less motion — never waits", () => {
    const r = rig(true);
    r.curtain.close(LABEL, () => r.log.push("swap"));
    expect([r.root.dataset.state, r.log, r.root.classList.contains("is-still")]).toEqual(["closed", ["swap"], true]);
    r.curtain.open(() => r.log.push("lift"));
    expect([r.root.dataset.state, r.curtain.clear, r.log]).toEqual(["open", true, ["swap", "lift"]]);

    const g = globalThis as { matchMedia?: unknown };
    g.matchMedia = () => ({ matches: true });
    try {
      const calm = rig();
      calm.curtain.close(LABEL, () => calm.log.push("swap"));
      calm.curtain.open(() => calm.log.push("lift"));
      expect([calm.root.dataset.state, calm.log]).toEqual(["open", ["swap", "lift"]]);
    } finally {
      delete g.matchMedia;
    }
  });

  test("held (the harness's stills): it stays down, the world behind not swapped, until it is let go", () => {
    const r = rig(true);
    r.curtain.hold(true);
    r.curtain.close(LABEL, () => r.log.push("swap"));
    expect([r.root.dataset.state, r.log, r.text("step")]).toEqual(["closed", [], "Loading"]);
    r.curtain.hold(false);
    expect(r.log).toEqual(["swap"]);
    // Let go with nothing waiting: nothing happens.
    r.curtain.hold(false);
    expect(r.log).toEqual(["swap"]);
  });
});
