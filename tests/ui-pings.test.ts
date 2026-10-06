/**
 * Pinging on the client: the hands (client/pinging.ts: a click pings, a hold opens the wheel, Z opens it at once, a
 * menu drops it; the middle button and Alt + left click ping and never fire: core/input.ts), the command's latch, the
 * markers' model (ui/ping-model.ts: the viewer's side only, "Last seen", the screen's edge), the looks and the chime's
 * side filter.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { PING_LOOKS } from "../src/client/looks/ping-looks";
import { CommandSampler } from "../src/client/controls";
import { PING_HOLD, PingControl, PLAIN_PING, WHEEL, WHEEL_DEAD, wheelChoice } from "../src/client/pinging";
import { Input, type Action, type InputSource } from "../src/core/input";
import { PINGS } from "../src/sim/content";
import type { SimEvent } from "../src/sim/events";
import type { TeamPing } from "../src/sim/ping-types";
import { createState } from "../src/sim/state";
import { markPlace, pingMarks } from "../src/ui/ping-model";
import { shipped } from "./test-defs";

class FakeInput implements InputSource {
  down = new Set<Action>();
  pressedNow = new Set<Action>();
  mouseX = 400;
  mouseY = 300;
  mouseInside = true;
  viewWidth = 800;
  viewHeight = 600;
  isDown = (a: Action) => this.down.has(a);
  pressed = (a: Action) => this.pressedNow.has(a);
  released = () => false;
  moveVector = () => ({ x: 0, y: 0 });
  aimStick = () => null;
  press(a: Action): void {
    this.down.add(a);
    this.pressedNow.add(a);
  }
}

/** Run frames of `dt` s until `frames` are done, collecting the picks. */
function frames(c: PingControl, input: FakeInput, n: number, dt = 1 / 60, live = true) {
  const picks = [];
  for (let i = 0; i < n; i++) {
    const p = c.update(input, dt, live);
    input.pressedNow.clear();
    if (p) picks.push(p);
  }
  return picks;
}

describe("the ping wheel's options", () => {
  test("the middle is the plain ping; clockwise from the top: enemy, go, defend, help, danger", () => {
    expect(wheelChoice(5, -5)).toBe(PLAIN_PING);
    const at = (deg: number) => wheelChoice(Math.cos((deg * Math.PI) / 180) * 80, Math.sin((deg * Math.PI) / 180) * 80);
    expect([at(-90), at(-18), at(54), at(126), at(198)]).toEqual([...WHEEL]);
    expect(at(-60)).toBe("enemy");
    expect(wheelChoice(WHEEL_DEAD + 1, 0)).toBe("go");
  });
});

describe("pinging with the hands", () => {
  test("a click pings the plain ping at once where the pointer is", () => {
    const c = new PingControl();
    const input = new FakeInput();
    input.press("ping");
    input.down.delete("ping");
    expect(frames(c, input, 1)).toEqual([{ kind: PLAIN_PING, x: 400, y: 300, pointer: true }]);
    expect(c.wheel).toBeNull();
  });

  test("held, the wheel opens where it went down; let go over an option, that ping goes there", () => {
    const c = new PingControl();
    const input = new FakeInput();
    input.press("ping");
    expect(frames(c, input, Math.ceil(PING_HOLD * 60) + 1)).toEqual([]);
    expect(c.wheel).toEqual({ x: 400, y: 300 });
    input.mouseX = 400;
    input.mouseY = 220;
    frames(c, input, 1);
    expect(c.choice).toBe("enemy");
    input.mouseX = 470;
    input.down.delete("ping");
    expect(frames(c, input, 1)).toEqual([{ kind: "go", x: 400, y: 300, pointer: true }]);
    expect(c.wheel).toBeNull();
  });

  test("Z opens the wheel at once; let go in the middle, the plain ping; a menu taking the controls drops it", () => {
    const c = new PingControl();
    const input = new FakeInput();
    input.press("pingWheel");
    frames(c, input, 1);
    expect(c.wheel).toEqual({ x: 400, y: 300 });
    input.down.delete("pingWheel");
    expect(frames(c, input, 1)).toEqual([{ kind: PLAIN_PING, x: 400, y: 300, pointer: true }]);
    input.press("pingWheel");
    frames(c, input, 1);
    expect(frames(c, input, 1, 1 / 60, false)).toEqual([]);
    expect(c.wheel).toBeNull();
  });

  test("a gamepad's ping (no pointer) is the plain one at the aim, even held", () => {
    const c = new PingControl();
    const input = new FakeInput();
    input.mouseInside = false;
    input.press("ping");
    frames(c, input, 30);
    expect(c.wheel).toBeNull();
    input.down.delete("ping");
    expect(frames(c, input, 1)).toEqual([expect.objectContaining({ kind: PLAIN_PING, pointer: false })]);
  });
});

describe("the mouse: the middle button and Alt + left click ping, never fire", () => {
  const win = globalThis as unknown as { window?: unknown };
  const before = win.window;
  const listeners = new Map<string, (e: unknown) => void>();
  win.window = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(`window:${type}`, fn) };
  const target = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn), getBoundingClientRect: () => ({ left: 0, top: 0 }), clientWidth: 800, clientHeight: 600 };
  const input = new Input(target as unknown as HTMLElement);
  afterAll(() => {
    // As it was: gone again when it was not there (left as `undefined`, the next file in the same process would find a `window`).
    if (before === undefined) delete win.window;
    else win.window = before;
  });
  const pointer = (type: string, buttons: number, altKey = false) => listeners.get(type === "up" ? "window:pointerup" : "pointermove")!({ clientX: 10, clientY: 20, buttons, altKey });

  test("Alt + left click is a ping held while the button is; a plain left click fires", () => {
    pointer("move", 1, true);
    expect([input.isDown("ping"), input.isDown("fire")]).toEqual([true, false]);
    // Alt let go while the button is still down: still the ping, until it comes up.
    pointer("move", 1, false);
    expect([input.isDown("ping"), input.isDown("fire")]).toEqual([true, false]);
    pointer("up", 0);
    pointer("move", 1, false);
    expect([input.isDown("ping"), input.isDown("fire")]).toEqual([false, true]);
    pointer("up", 0);
    pointer("move", 4);
    expect([input.isDown("ping"), input.isDown("fire")]).toEqual([true, false]);
    pointer("up", 0);
    expect(input.isDown("ping")).toBe(false);
  });
});

describe("the command's ping", () => {
  test("is latched for the next tick only, and never while the controls are off", () => {
    const s = new CommandSampler();
    const input = new FakeInput();
    const aim = { angle: 0, dist: 3 };
    const p = { kind: 2, x: 5, y: 6, target: -1 };
    s.ping(p);
    expect(s.next(input, aim).ping).toEqual(p);
    expect(s.next(input, aim).ping).toBeUndefined();
    s.enabled = false;
    s.ping(p);
    s.enabled = true;
    expect(s.next(input, aim).ping).toBeUndefined();
  });
});

describe("what the markers show", () => {
  const state = createState(1);
  const up = (p: Partial<TeamPing>): TeamPing => ({ id: 1, by: 1, team: 0, kind: "go", x: 10, y: 0, target: -1, seen: false, at: 0, until: 5, ...p });
  state.pings = [up({ id: 1 }), up({ id: 2, by: 7, team: 1, kind: "danger" }), up({ id: 3, by: 2, kind: "spotted", target: 9, seen: false }), up({ id: 4, by: 2, kind: "item", target: 30, seen: true })];

  test("the viewer's side's pings only, with their looks, distances and the last-seen label", () => {
    const marks = pingMarks(state, { id: 1, team: 0 }, { x: 4, y: 0 }, 1, (t) => (t === 30 ? "carbine" : null));
    expect(marks.map((m) => [m.id, m.label, m.dist, m.mine, m.item])).toEqual([
      [1, "Go here", 6, true, null],
      [3, "Last seen", 6, false, null],
      [4, "Item here", 6, false, "carbine"],
    ]);
    expect(marks[0]!.color).toBe(PING_LOOKS.go!.color);
    expect(pingMarks(state, null, { x: 0, y: 0 }, 1, () => null)).toEqual([]);
    // Fading out over its last half second.
    expect(pingMarks(state, { id: 1, team: 0 }, { x: 0, y: 0 }, 4.75, () => null)[0]!.fade).toBeCloseTo(0.5, 6);
  });

  test("a marker off the screen is held at its edge, its arrow pointing the way", () => {
    expect(markPlace(300, 200, 800, 600, 40)).toEqual({ x: 300, y: 200, off: false, angle: 0 });
    expect(markPlace(1400, 300, 800, 600, 40)).toEqual({ x: 760, y: 300, off: true, angle: 0 });
    const corner = markPlace(-400, -300, 800, 600, 40);
    expect(corner.off).toBe(true);
    expect(corner.x).toBeGreaterThanOrEqual(40);
    expect(corner.y).toBeCloseTo(40, 6);
    expect(corner.angle).toBeCloseTo(Math.atan2(-600, -800), 6);
  });

  test("a marker whose tag would lie over the HUD's boxes along the top is held under them, its arrow pointing the way", () => {
    // The mode's bar, and its cards under it (CSS px), on an 800 × 600 view; a tag reaches 20 left, 160 right, 60 over its spot.
    const keepOut = {
      boxes: [
        { left: 300, top: 16, right: 500, bottom: 70 },
        { left: 260, top: 74, right: 540, bottom: 110 },
      ],
      tag: { left: 20, right: 160, above: 60, half: 20 },
    };
    // Clear of them: where it is.
    expect(markPlace(400, 300, 800, 600, 40, keepOut)).toEqual({ x: 400, y: 300, off: false, angle: 0 });
    expect(markPlace(80, 90, 800, 600, 40, keepOut)).toEqual({ x: 80, y: 90, off: false, angle: 0 });
    // Its tag over the cards: held under the lowest box it meets, pointing up to its spot.
    const under = markPlace(400, 120, 800, 600, 40, keepOut);
    expect([under.x, under.y, under.off]).toEqual([400, 134, true]);
    expect(under.angle).toBeCloseTo(-Math.PI / 2, 6);
    // Off the top of the screen, toward the bar: held under the boxes instead of at the edge.
    const above = markPlace(420, -200, 800, 600, 40, keepOut);
    expect([above.y, above.off]).toEqual([134, true]);
    expect(above.angle).toBeLessThan(0);
    // The page could not say where its HUD is: the screen's edge alone.
    expect(markPlace(400, 120, 800, 600, 40, undefined)).toEqual({ x: 400, y: 120, off: false, angle: 0 });
  });
});

describe("pings' looks and chime", () => {
  test("every kind has a look; every kind that rides something falls back to one that does not", () => {
    for (const d of shipped(PINGS.all)) {
      expect({ id: d.id, look: PING_LOOKS[d.id] !== undefined }).toEqual({ id: d.id, look: true });
      if (d.attach) expect(PINGS.get(d.fallback!).attach).toBeUndefined();
    }
  });

  test("a ping's chime is for its side only; too many pings, a blip for the pinger alone", () => {
    const world = (sees: boolean): CueWorld => ({ localId: 1, floorSurface: () => "sand", soldierAt: () => null, dummyAt: () => null, random: () => 0, seesPing: () => sees });
    const ping = { type: "ping" as const, pingId: 1, soldierId: 2, team: 0, kind: "danger", x: 3, y: 4, target: -1 };
    const out = (w: CueWorld, e: SimEvent): Cue[] => {
      const cues: Cue[] = [];
      cuesFor(e, w, cues);
      return cues;
    };
    expect(out(world(true), ping).map((c) => [c.name, c.variant, c.positional])).toEqual([["ping", "danger", true]]);
    expect(out(world(false), ping)).toEqual([]);
    const refused = { type: "pingRefused" as const, soldierId: 1, kind: "spot", x: 3, y: 4 };
    expect(out(world(true), refused).map((c) => [c.variant, c.positional])).toEqual([["refused", false]]);
    expect(out(world(true), { ...refused, soldierId: 2 })).toEqual([]);
  });
});
