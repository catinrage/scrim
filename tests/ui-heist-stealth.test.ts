/**
 * Heist's stealth instruments (docs/plan M14 "HUD"): the HUD model from the sim's state — the gem's thresholds, a mark
 * only for a guard the local eye sees, the job's steps and its marker only once its thing has been seen
 * (client/looks/mode-hud-heist.ts, mode-stealth.ts, client/seen-things.ts) —, and the views' markup and shapes
 * (ui/stealth-hud.ts, ui/watch-marks.ts). The thief's own noise is tests/ui-own-noise.test.ts.
 */
import { describe, expect, test } from "bun:test";
import { GEM_HIDDEN, gemOf, HEIST_REMEMBERS, HEIST_STEPS, heistHud, thiefJob, watchOf } from "../src/client/looks/mode-hud-heist";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { BLIND_EYE, type ModeEye } from "../src/client/looks/mode-stealth";
import { SeenThings, SPOT_RANGE } from "../src/client/seen-things";
import type { VisibilityQuery } from "../src/client/visibility";
import { HEIST_SPOTS } from "../src/maps/heist-test";
import { mapById } from "../src/maps";
import { BUTTON } from "../src/sim/command";
import { applyStatus } from "../src/sim/damage/status";
import { GROUPS } from "../src/sim/field-groups";
import { LOOT } from "../src/sim/heist/loot";
import { SAFE } from "../src/sim/heist/safe";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_SIDE } from "../src/sim/heist/types";
import { bodyCopy } from "../src/sim/interest";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { alertHtml, carryHtml, GEM_FACETS, GEM_STEPS, gemLit, jobHtml } from "../src/ui/stealth-hud";
import { EDGE_HOLD, edgePlace, FAN, FAN_HOT, fanFill, fanPath } from "../src/ui/watch-marks";
import { cmd, runTicks } from "./sim-fixtures";

const MAP = parseMap(mapById("test-heist"));
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function heist(): { sim: Sim; thief: Soldier; yard: Soldier; hall: Soldier } {
  // The guards stand at their posts (their brain is another suite's): what they attend to is set by hand.
  const sim = new Sim(MAP, { seed: 4, mode: "heist", modeOptions: { guardsAi: 0 } });
  const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves });
  const yard = sim.addSoldier({ name: "Mason", team: HEIST_SIDE.Guards, isBot: true });
  const hall = sim.addSoldier({ name: "Ortiz", team: HEIST_SIDE.Guards, isBot: true });
  runTicks(sim, 1);
  return { sim, thief, yard, hall };
}

const put = (s: Soldier, at: { x: number; y: number }): void => {
  s.x = at.x;
  s.y = at.y;
  s.vx = 0;
  s.vy = 0;
};
const use = (sim: Sim, s: Soldier, seconds: number): void => void runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
const press = (sim: Sim, s: Soldier): void => void runTicks(sim, 3, (i) => new Map([[s.id, cmd({ buttons: i === 1 ? BUTTON.Use : 0 })]]));

/** An eye that sees the soldiers in `seen` and has seen the things in `known` where they are now. */
const eyeOn = (sim: Sim, seen: readonly Soldier[], known: readonly number[] = []): ModeEye => ({
  sees: (s) => seen.some((o) => o.id === s.id),
  seen: (id) => {
    const e = known.includes(id) ? sim.state.entities.find((o) => o.id === id) : undefined;
    return e ? { x: e.x, y: e.y } : null;
  },
});

describe("the light gem", () => {
  test("dark while hidden, a word for half light, burning from the moment the dark no longer hides the thief", () => {
    expect(gemOf(0)).toEqual({ light: 0, seen: false, word: "Hidden" });
    expect(gemOf(0.15)).toMatchObject({ seen: false, word: "Hidden" });
    expect(gemOf(GEM_HIDDEN)).toMatchObject({ seen: false, word: "Hidden" });
    expect(gemOf(GEM_HIDDEN + 0.01)).toMatchObject({ seen: false, word: "Half light" });
    // Short of its full, the dark's rule still hides him past a few metres: not seen, however near it is.
    expect(gemOf(0.999)).toMatchObject({ seen: false, word: "Half light" });
    expect(gemOf(1)).toEqual({ light: 1, seen: true, word: "Exposed" });
    // What is not a level of light reads as none; more than all of it as all.
    expect(gemOf(Number.NaN).light).toBe(0);
    expect(gemOf(-3).light).toBe(0);
    expect(gemOf(7)).toMatchObject({ light: 1, seen: true });
  });

  test("it is the local thief's exposure, and only a thief in play has one", () => {
    const { sim, thief, yard } = heist();
    thief.exposure = 0.2;
    expect(heistHud(sim.state, thief.id)!.gem).toEqual({ light: 0.2, seen: false, word: "Hidden" });
    thief.exposure = 1;
    expect(heistHud(sim.state, thief.id)!.gem).toMatchObject({ seen: true });
    expect(heistHud(sim.state, yard.id)!.gem).toBeUndefined();
    heistOf(sim.state)!.caught.push(thief.id);
    expect(heistHud(sim.state, thief.id)!.gem).toBeUndefined();
  });

  test("it is drawn in steps of light, as nine facets that take the light from the top left", () => {
    expect(gemLit(gemOf(0.5))).toBe(0.5);
    expect(gemLit(gemOf(0.1234)) * GEM_STEPS).toBe(Math.round(0.1234 * GEM_STEPS));
    expect(GEM_FACETS.length).toBe(9);
    for (const [points, tone] of GEM_FACETS) {
      expect(points.split(" ").length).toBeGreaterThanOrEqual(4);
      expect(tone).toBeGreaterThan(0);
      expect(tone).toBeLessThanOrEqual(1);
    }
    // The top-left corner facet is the brightest, the bottom-right the darkest: light from the top left.
    const tones = GEM_FACETS.map((f) => f[1]);
    expect(GEM_FACETS[tones.indexOf(Math.max(...tones))]![0]).toContain("1,8 8,1");
    expect(GEM_FACETS[tones.indexOf(Math.min(...tones))]![0]).toContain("63,28 56,35");
  });
});

describe("the guards' attention", () => {
  /** The guards' meters were set by hand: a tick, and the thief knows whose are of him (`Soldier.noticedBy`: sim/guards/noticed.ts). */
  const told = (sim: Sim): void => void runTicks(sim, 1);

  test("a mark only for a guard the local eye sees: nothing leaks one out of sight", () => {
    const { sim, thief, yard, hall } = heist();
    const st = heistOf(sim.state)!;
    yard.alert = 1;
    yard.notice = 0.4;
    hall.alert = 2;
    hall.notice = 1;
    told(sim);
    // An eye that sees nobody: no mark, whatever the guards are doing. The model with no eye at all says the same.
    expect(watchOf(sim.state, st, thief, BLIND_EYE)).toEqual([]);
    expect(heistHud(sim.state, thief.id)!.watch).toEqual([]);
    // The yard's guard in sight: his mark and his notice; the other stays unmarked.
    expect(watchOf(sim.state, st, thief, eyeOn(sim, [yard]))).toEqual([{ id: yard.id, x: yard.x, y: yard.y, mark: "?", notice: 0.4 }]);
    const both = heistHud(sim.state, thief.id, eyeOn(sim, [yard, hall]))!.watch!;
    expect(both.map((w) => [w.id, w.mark, w.notice])).toEqual([[yard.id, "?", 0.4], [hall.id, "!", 1]]);
  });

  test("a calm guard who notices nothing has no mark; one noticing has his fan before any mark; the dead have none", () => {
    const { sim, thief, yard, hall } = heist();
    const st = heistOf(sim.state)!;
    const eye = eyeOn(sim, [yard, hall]);
    expect(watchOf(sim.state, st, thief, eye)).toEqual([]);
    yard.notice = 0.2;
    told(sim);
    expect(watchOf(sim.state, st, thief, eye)).toEqual([{ id: yard.id, x: yard.x, y: yard.y, mark: "", notice: 0.2 }]);
    yard.notice = 3;
    told(sim);
    expect(watchOf(sim.state, st, thief, eye)[0]!.notice).toBe(1);
    yard.alive = false;
    expect(watchOf(sim.state, st, thief, eye)).toEqual([]);
    // A thief who is caught has no instruments left.
    hall.alert = 2;
    st.caught.push(thief.id);
    expect(watchOf(sim.state, st, thief, eye)).toEqual([]);
  });

  test("a guard's notice is of one thief — the nearest, until its mind says which: another thief sees the mark, not the fan", () => {
    const { sim, thief, yard } = heist();
    const st = heistOf(sim.state)!;
    const other = sim.addSoldier({ name: "Second", team: HEIST_SIDE.Thieves });
    put(thief, { x: yard.x - 3, y: yard.y });
    put(other, { x: yard.x - 9, y: yard.y });
    yard.alert = 1;
    yard.notice = 0.6;
    told(sim);
    const eye = eyeOn(sim, [yard]);
    expect(watchOf(sim.state, st, thief, eye)[0]).toMatchObject({ mark: "?", notice: 0.6 });
    expect(watchOf(sim.state, st, other, eye)[0]).toMatchObject({ mark: "?", notice: 0 });
    // A guard that thinks says whom it notices itself (its mind's `thief`): the farther thief, if that is the one.
    yard.bot!.guard = { thief: other.id } as NonNullable<NonNullable<Soldier["bot"]>["guard"]>;
    told(sim);
    expect(watchOf(sim.state, st, thief, eye)[0]).toMatchObject({ mark: "?", notice: 0 });
    expect(watchOf(sim.state, st, other, eye)[0]).toMatchObject({ mark: "?", notice: 0.6 });
  });

  test("the fan is read off the thief's own soldier: a state that holds no guard's mind shows the same", () => {
    const { sim, thief, yard } = heist();
    const st = heistOf(sim.state)!;
    put(thief, { x: yard.x - 3, y: yard.y });
    yard.notice = 0.6;
    told(sim);
    // The state as a server sends it to the thief's client: the guard's body as an onlooker knows it — no mind in it.
    const sent = { ...sim.state, soldiers: sim.state.soldiers.map((s) => (s.id === thief.id ? s : bodyCopy(s, GROUPS.public | GROUPS.presence))) };
    expect(sent.soldiers.find((s) => s.id === yard.id)!.bot).toBeNull();
    const eye = eyeOn(sim, [yard]);
    expect(watchOf(sent, st, thief, eye)).toEqual(watchOf(sim.state, st, thief, eye));
    expect(watchOf(sent, st, thief, eye)).toEqual([{ id: yard.id, x: yard.x, y: yard.y, mark: "", notice: 0.6 }]);
  });

  test("the fan: a wedge from the guard toward the thief that fills from his end; its last quarter burns", () => {
    expect(fanFill(0) * FAN.outer).toBeCloseTo(FAN.inner, 9);
    expect(fanFill(1)).toBe(1);
    expect(fanFill(0.5) * FAN.outer).toBeCloseTo((FAN.inner + FAN.outer) / 2, 9);
    expect(fanFill(9)).toBe(1);
    expect(FAN_HOT).toBeGreaterThan(0.5);
    expect(FAN_HOT).toBeLessThan(1);
    // Its outline: out along +x, as wide as its half angle either side, closed.
    const d = fanPath();
    expect(d.startsWith(`M${(FAN.inner * Math.cos(FAN.half)).toFixed(1)} ${(-FAN.inner * Math.sin(FAN.half)).toFixed(1)}`)).toBe(true);
    expect(d).toContain(`A${FAN.outer} ${FAN.outer} 0 0 1`);
    expect(d.endsWith("Z")).toBe(true);
  });
});

describe("a mark beyond the screen's edge", () => {
  const [W, H, REM] = [1280, 720, 16];

  test("on the screen it stands on its spot — under the gem too; off it, it is held inside a box clear of the HUD's top and bottom, toward the spot", () => {
    expect(edgePlace(640, 360, W, H, REM)).toEqual({ x: 640, y: 360, off: false, angle: 0 });
    // A guard low on the screen is still on it: his mark is his.
    expect(edgePlace(640, 690, W, H, REM)).toMatchObject({ x: 640, y: 690, off: false });
    // Far below the screen: held above the gem and the hint line, its arrow down.
    const below = edgePlace(640, 1400, W, H, REM);
    expect(below.off).toBe(true);
    expect(below.y).toBeCloseTo(H - EDGE_HOLD.bottom * REM, 6);
    expect(below.angle).toBeCloseTo(Math.PI / 2, 2);
    // Far above: under the job and the alert strip.
    expect(edgePlace(640, -900, W, H, REM).y).toBeCloseTo(EDGE_HOLD.top * REM, 6);
    // To the right: inside the screen's side, at the height of the way to it.
    const right = edgePlace(3000, 360, W, H, REM);
    expect(right.x).toBeCloseTo(W - EDGE_HOLD.side * REM, 6);
    expect(Math.abs(right.angle)).toBeLessThan(0.1);
    // A corner: on the box's edge, never outside it.
    const corner = edgePlace(-4000, -4000, W, H, REM);
    expect(corner.x).toBeGreaterThanOrEqual(EDGE_HOLD.side * REM - 1e-6);
    expect(corner.y).toBeGreaterThanOrEqual(EDGE_HOLD.top * REM - 1e-6);
    // A window too small for the box: the marks keep to its middle line, never thrown outside.
    const tiny = edgePlace(100, 900, 200, 120, REM);
    expect(tiny.y).toBeGreaterThanOrEqual(0);
    expect(tiny.y).toBeLessThanOrEqual(120);
  });
});

describe("the job and its marker", () => {
  test("the safe is to be found until the local eye has seen it; then it is marked and to be cracked", () => {
    const { sim, thief } = heist();
    const st = heistOf(sim.state)!;
    const safe = sim.world.all(SAFE)[0]!;
    expect(thiefJob(sim.state, st, thief, BLIND_EYE)).toEqual({ step: 0, marker: null });
    const first = heistHud(sim.state, thief.id)!.objective!;
    expect(first.line).toBe("Find the safe");
    expect(first.steps.map((s) => s.state)).toEqual(["now", "todo", "todo", "todo"]);
    expect(first.steps.map((s) => s.label)).toEqual([...HEIST_STEPS]);
    const seen = heistHud(sim.state, thief.id, eyeOn(sim, [], [safe.id]))!.objective!;
    expect(seen.line).toBe("Crack the safe");
    expect(seen.steps.map((s) => s.state)).toEqual(["done", "now", "todo", "todo"]);
    expect(seen.marker).toEqual({ kind: "safe", label: "Safe", x: safe.x, y: safe.y });
  });

  test("the loot is marked where it was last seen lying; on his back, the way out is — known from the start", () => {
    const { sim, thief } = heist();
    const safe = sim.world.all(SAFE)[0]!;
    put(thief, HEIST_SPOTS.atSafe);
    use(sim, thief, 8.1);
    const bag = sim.world.all(LOOT)[0]!;
    // Out of the safe, not seen yet (an eye that has only the safe): no marker; seen, it is marked.
    const blind = heistHud(sim.state, thief.id, eyeOn(sim, [], [safe.id]))!.objective!;
    expect([blind.line, blind.marker]).toEqual(["Take the loot", null]);
    expect(blind.steps.map((s) => s.state)).toEqual(["done", "done", "now", "todo"]);
    const taking = heistHud(sim.state, thief.id, eyeOn(sim, [], [safe.id, bag.id]))!.objective!;
    expect(taking.marker).toEqual({ kind: "loot", label: "Loot", x: bag.x, y: bag.y });
    press(sim, thief);
    // Carried: the way out, with no eye at all.
    const out = heistHud(sim.state, thief.id)!.objective!;
    expect(out.line).toBe("Get to the way out");
    expect(out.steps.map((s) => s.state)).toEqual(["done", "done", "done", "now"]);
    expect(out.marker).toEqual({ kind: "exit", label: "Way out", x: HEIST_SPOTS.wayOut.x, y: HEIST_SPOTS.wayOut.y });
  });

  test("caught, the line says so and nothing is pointed at", () => {
    const { sim, thief, yard } = heist();
    const safe = sim.world.all(SAFE)[0]!;
    applyStatus(sim, thief, "cuffed", 1, { source: "cuffs", by: yard.id, hold: 1e6 });
    heistOf(sim.state)!.caught.push(thief.id);
    const o = heistHud(sim.state, thief.id, eyeOn(sim, [], [safe.id]))!.objective!;
    expect([o.line, o.marker]).toEqual(["Caught", null]);
  });

  test("the mode's HUD says what its eye remembers; the player's own noise is drawn in no mode", () => {
    expect(MODE_HUDS.heist).toMatchObject({ remembers: HEIST_REMEMBERS });
    for (const hud of Object.values(MODE_HUDS)) expect(hud.ownNoise).toBeUndefined();
    expect(HEIST_REMEMBERS).toEqual([SAFE.id, LOOT.id]);
    // The modes that came before ask for neither.
    for (const id of ["sandbox", "tdm", "dm"]) expect([MODE_HUDS[id]!.remembers, MODE_HUDS[id]!.ownNoise]).toEqual([undefined, undefined]);
  });
});

describe("what the local eye has seen", () => {
  /** A fog of war that sees what `sees` says, from (x, y). */
  const fog = (at: { x: number; y: number }, sees: (x: number, y: number) => boolean): VisibilityQuery => ({ enabled: true, eyeX: at.x, eyeY: at.y, eyeZ: 1.6, canSee: (x, y) => sees(x, y), canSeeSoldier: (x, y) => sees(x, y) });

  test("a thing is seen when it is near and in a clear line; from then on its place is known, as it was last seen", () => {
    const { sim, thief, yard } = heist();
    const safe = sim.world.all(SAFE)[0]!;
    const seen = new SeenThings();
    // Far off, even in a clear line: not made out.
    seen.update(sim, fog(thief, () => true), HEIST_REMEMBERS, thief);
    expect(seen.seen(safe.id)).toBeNull();
    // Near, the line blocked: not seen.
    put(thief, HEIST_SPOTS.atSafe);
    seen.update(sim, fog(thief, () => false), HEIST_REMEMBERS, thief);
    expect(seen.seen(safe.id)).toBeNull();
    // Near and clear: seen, and kept once he has walked away.
    seen.update(sim, fog(thief, () => true), HEIST_REMEMBERS, thief);
    expect(seen.seen(safe.id)).toEqual({ x: safe.x, y: safe.y });
    put(thief, HEIST_SPOTS.start);
    seen.update(sim, fog(thief, () => false), HEIST_REMEMBERS, thief);
    expect(seen.seen(safe.id)).toEqual({ x: safe.x, y: safe.y });
    expect(Math.hypot(safe.x - thief.x, safe.y - thief.y)).toBeGreaterThan(SPOT_RANGE);
    // It sees a soldier by the fog of war's own rule.
    expect(seen.sees(yard)).toBe(false);
    seen.update(sim, fog(thief, () => true), HEIST_REMEMBERS, thief);
    expect(seen.sees(yard)).toBe(true);
    // No local soldier: nothing new is seen. A restart, or a mode that remembers nothing: all forgotten.
    seen.clear();
    seen.update(sim, fog(HEIST_SPOTS.atSafe, () => true), HEIST_REMEMBERS, null);
    expect(seen.seen(safe.id)).toBeNull();
    seen.update(sim, fog(HEIST_SPOTS.atSafe, () => true), HEIST_REMEMBERS, HEIST_SPOTS.atSafe);
    expect(seen.seen(safe.id)).not.toBeNull();
    seen.update(sim, fog(HEIST_SPOTS.atSafe, () => true), undefined, HEIST_SPOTS.atSafe);
    expect(seen.seen(safe.id)).toBeNull();
  });

  test("a bag carried off out of sight stays marked where it lay", () => {
    const { sim, thief } = heist();
    put(thief, HEIST_SPOTS.atSafe);
    use(sim, thief, 8.1);
    const bag = sim.world.all(LOOT)[0]!;
    const seen = new SeenThings();
    seen.update(sim, fog(thief, () => true), HEIST_REMEMBERS, thief);
    const lay = { ...seen.seen(bag.id)! };
    bag.x += 20;
    seen.update(sim, fog(thief, () => false), HEIST_REMEMBERS, thief);
    expect(seen.seen(bag.id)).toEqual(lay);
  });
});

describe("the instruments' markup", () => {
  test("the job: which step of how many, the step in hand, a tick per step", () => {
    const html = jobHtml({ eyebrow: "Objective", line: "Crack the safe", marker: null, steps: [{ label: "Find the safe", state: "done" }, { label: "Crack the safe", state: "now" }, { label: "Take the loot", state: "todo" }, { label: "Get to the way out", state: "todo" }] });
    expect(html).toContain('<span class="st-job-count">02 / 04</span>');
    expect(html).toContain('<p class="st-job-line">Crack the safe</p>');
    expect(html.match(/class="st-step is-(done|now|todo)"/g)).toEqual(['class="st-step is-done"', 'class="st-step is-now"', 'class="st-step is-todo"', 'class="st-step is-todo"']);
    // A line alone (a guard's watch): no count, no ticks. Text is escaped.
    const alone = jobHtml({ eyebrow: "Watch", line: "Guard <the> safe", steps: [], marker: null });
    expect(alone).not.toContain("st-job-count");
    expect(alone).not.toContain("st-steps");
    expect(alone).toContain("Guard &lt;the&gt; safe");
    // A job done reads as all of it.
    expect(jobHtml({ eyebrow: "Heist", line: "Out with the loot", marker: null, steps: [{ label: "a", state: "done" }, { label: "b", state: "done" }] })).toContain("02 / 02");
  });

  test("the alert strip and the loot carried", () => {
    expect(alertHtml({ tone: "alarm", title: "Alarm", line: "They know you are here", seconds: 46.2 })).toBe(
      '<span class="st-alert-title">Alarm</span><span class="st-alert-clock">0:47</span><span class="k-label st-alert-line">They know you are here</span>',
    );
    expect(alertHtml({ tone: "caution", title: "Caution", line: "The guards are wary", seconds: null })).not.toContain("clock");
    const carry = carryHtml({ label: "Loot", count: 2 });
    expect(carry).toContain('<span class="st-carry-count">2</span>');
    expect(carry).toContain("Loot");
    expect(carry).toContain("<svg");
  });
});
