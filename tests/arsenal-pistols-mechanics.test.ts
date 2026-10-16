/**
 * The pistols' mechanics in the whole sim (foundation P3c's triggers, modes
 * and toggles, as the Phase 3 items use them) and what the client makes of
 * them: the Glock-18's selector and three-round bursts; the R8's hammer (a
 * charge that goes off as it fills) and its fan on Alt; the USP-S's can
 * screwed off and on over 1.5 s, its shots saying which mode they were fired
 * in, its look, model, muzzle and voice following; the recoil patterns
 * reproducible shot for shot; the hammer's, the selector's, the thread's and
 * the dumped empties' sounds.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { anchorsOf, lookOf } from "../src/client/looks";
import { itemModel, itemModelRow } from "../src/client/looks/model-items";
import { modelRow } from "../src/client/looks/models";
import { hearEvent, SENSES } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import type { SimEvent } from "../src/sim/events";
import { held } from "../src/sim/items/inventory";
import { tagsOf } from "../src/sim/items/modes";
import { recoilAt } from "../src/sim/items/spread";
import type { HitscanAction, ToggleAction } from "../src/sim/items/types";
import { TICK_DT } from "../src/sim/types";
import { hudModel } from "../src/ui/format";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, tapping, type Logged } from "./sim-fixtures";

const FIRE = cmd({ buttons: BUTTON.Fire });
const ALT = cmd({ buttons: BUTTON.Alt });
const ticks = (s: number): number => Math.round(s / TICK_DT);

/** A soldier on the range with `id` in hand, infinite ammo. */
function range(id: string) {
  const sim = rangeSim({ rules: { infiniteAmmo: true } });
  const s = addAt(sim, 5.5, 4.5);
  const it = arm(sim, s, id);
  return { sim, s, it };
}

/** Tap Alt once (a press on one tick, let go the next). */
const tapAlt = (sim: ReturnType<typeof rangeSim>, id: number): Logged[] => runTicks(sim, 2, tapping(id, BUTTON.Alt));

describe("the Glock-18's selector", () => {
  test("Alt moves it to bursts at once; a press then fires three rounds 1/1100 min apart; Alt again, singles", () => {
    const { sim, s, it } = range("glock-18");
    const toggles = of(tapAlt(sim, s.id), "toggle");
    expect(toggles.map((e) => [e.what, e.mode])).toEqual([["mode", 1]]);
    expect(tagsOf(ITEMS.get("glock-18"), it)).toContain("burst");
    const shots = of(runTicks(sim, ticks(0.4), tapping(s.id, BUTTON.Fire)), "shot");
    expect(shots.length).toBe(3);
    const gaps = shots.slice(1).map((e, i) => e.at - shots[i]!.at);
    for (const g of gaps) expect(g * TICK_DT).toBeCloseTo(60 / 1100, 1);
    // The next burst only after the half-second rest.
    const next = of(runTicks(sim, ticks(0.8), tapping(s.id, BUTTON.Fire)), "shot");
    expect(next.length).toBeGreaterThanOrEqual(3);
    expect((next[0]!.at - shots[2]!.at) * TICK_DT).toBeGreaterThanOrEqual(0.5 - 1e-9);
    hold(sim, s.id, cmd(), 0.6);
    tapAlt(sim, s.id);
    expect(it.mode).toBe(0);
    expect(of(runTicks(sim, ticks(0.3), () => new Map([[s.id, FIRE]])), "shot").length).toBe(1);
  });

  test("the HUD names the mode it is in, in the chip after the gun's name (its label)", () => {
    const { sim, s } = range("glock-18");
    expect(hudModel(s, sim.state.rules)).toMatchObject({ weaponName: "Glock-18", mode: "Semi" });
    tapAlt(sim, s.id);
    expect(hudModel(s, sim.state.rules)).toMatchObject({ weaponName: "Glock-18", mode: "Burst" });
    const usp = range("usp-s");
    // It comes bare (sim/items/modes.ts startMode); screwed on:
    expect(hudModel(usp.s, usp.sim.state.rules)).toMatchObject({ weaponName: "USP-S", mode: "Suppressor off" });
    usp.it.mode = 0;
    expect(hudModel(usp.s, usp.sim.state.rules)).toMatchObject({ weaponName: "USP-S", mode: "Suppressor on" });
    usp.it.mode = 1;
    expect(hudModel(usp.s, usp.sim.state.rules)).toMatchObject({ weaponName: "USP-S", mode: "Suppressor off" });
    const p250 = range("p250");
    expect(hudModel(p250.s, p250.sim.state.rules)).toMatchObject({ weaponName: "P250", mode: "" });
  });

  test("a burst is wider than a single shot", () => {
    const { sim, s } = range("glock-18");
    const single = of(hold(sim, s.id, FIRE, 0.05), "shot")[0]!;
    hold(sim, s.id, cmd(), 1);
    tapAlt(sim, s.id);
    const burst = of(hold(sim, s.id, FIRE, 0.05), "shot")[0]!;
    expect(burst.spread!).toBeGreaterThan(single.spread! * 2);
  });
});

describe("the R8 Revolver", () => {
  test("its hammer comes back for 0.4 s while Fire is held, and falls as it is full: half a second a round held on", () => {
    const { sim, s } = range("r8-revolver");
    const log = hold(sim, s.id, FIRE, 1.2);
    const shots = of(log, "shot");
    const charges = of(log, "charge");
    expect(charges[0]!.stage).toBe("start");
    expect(charges[0]!.at).toBe(1);
    expect((shots[0]!.at - charges[0]!.at) * TICK_DT).toBeCloseTo(0.4, 1);
    expect(shots.length).toBe(2);
    expect((shots[1]!.at - shots[0]!.at) * TICK_DT).toBeCloseTo(0.5, 1);
  });

  test("let go before it is full, the hammer is eased down: no round", () => {
    const { sim, s } = range("r8-revolver");
    const log = [...hold(sim, s.id, FIRE, 0.25), ...hold(sim, s.id, cmd(), 0.3)];
    expect(of(log, "shot").length).toBe(0);
    expect(of(log, "charge").map((e) => e.stage)).toEqual(["start", "cancel"]);
  });

  test("Alt fans the hammer: a round every quarter second, straight away, in a wide cone", () => {
    const { sim, s } = range("r8-revolver");
    const fan = of(hold(sim, s.id, ALT, 1.05), "shot");
    expect(fan[0]!.at).toBe(1);
    expect(fan.length).toBe(5);
    for (let i = 1; i < fan.length; i++) expect((fan[i]!.at - fan[i - 1]!.at) * TICK_DT).toBeCloseTo(0.25, 1);
    const aimed = range("r8-revolver");
    const first = of(hold(aimed.sim, aimed.s.id, FIRE, 0.5), "shot")[0]!;
    expect(fan[0]!.spread!).toBeGreaterThan(first.spread! * 10);
  });

  test("its eight rounds, then the cylinder: the reload's stages as a magazine's", () => {
    const { sim, s, it } = range("r8-revolver");
    it.mag = 1;
    const log = [...hold(sim, s.id, ALT, 0.1), ...hold(sim, s.id, cmd(), 0.3), ...runTicks(sim, 2, tapping(s.id, BUTTON.Reload)), ...hold(sim, s.id, cmd(), 3)];
    expect(of(log, "reload").map((e) => e.stage)).toEqual(["start", "magOut", "magIn", "bolt", "done"]);
    expect(held(s)!.mag).toBe(8);
  });
});

describe("the USP-S's suppressor", () => {
  test("Alt screws it off over 1.5 s (a channel: no round meanwhile), and on again; the shots say their mode", () => {
    const { sim, s, it } = range("usp-s");
    // It comes bare (sim/items/modes.ts startMode): screwed on first.
    expect(it.mode).toBe(1);
    it.mode = 0;
    const first = of(hold(sim, s.id, FIRE, 0.05), "shot")[0]!;
    expect(first.mode).toBe(0);
    expect(tagsOf(ITEMS.get("usp-s"), it)).toContain("silenced");
    hold(sim, s.id, cmd(), 0.4);
    const log = [...tapAlt(sim, s.id), ...runTicks(sim, ticks(1.3), tapping(s.id, BUTTON.Fire))];
    expect(of(log, "busy").map((e) => [e.what, e.state, e.time])).toEqual([["toggle", "start", 1.5]]);
    expect(of(log, "shot").length).toBe(0);
    const done = hold(sim, s.id, cmd(), 0.3);
    expect(of(done, "toggle").map((e) => e.mode)).toEqual([1]);
    expect(tagsOf(ITEMS.get("usp-s"), it)).not.toContain("silenced");
    const bare = of(hold(sim, s.id, FIRE, 0.05), "shot")[0]!;
    expect(bare.mode).toBe(1);
    expect(bare.spread!).toBeGreaterThan(first.spread!);
    // Every bullet of a shot carries the shot's mode.
    expect(of(hold(sim, s.id, cmd(), 0.5), "bullet").length).toBe(0);
  });

  test("its can and the M4A1-S's screw off and on in the same time: 1.5 s", () => {
    const time = (id: string) => (ITEMS.get(id).alt as ToggleAction).time;
    expect([time("usp-s"), time("m4a1s")]).toEqual([1.5, 1.5]);
  });

  test("its look follows the mode: the model without the can, a pistol's flash and light, the bare voice", () => {
    const suppressed = lookOf("usp-s", 0)!;
    const bare = lookOf("usp-s", 1)!;
    expect([suppressed.model, suppressed.fire, bare.model, bare.fire]).toEqual(["usp-s", "suppressed", "usp-s-bare", "gun"]);
    expect(suppressed.gun!.light).toBe(0);
    expect(bare.gun!.light).toBeGreaterThan(0);
    expect(bare.gun!.flash).toBeGreaterThan(suppressed.gun!.flash * 2);
    expect(bare.sound.shot).not.toEqual(suppressed.sound.shot);
    // The muzzle moves back to the barrel's end without the can; the grips stay.
    expect(anchorsOf("usp-s")!.muzzle).toBeGreaterThan(anchorsOf("usp-s-bare")!.muzzle + 0.12);
    expect(anchorsOf("usp-s")!.support).toEqual(anchorsOf("usp-s-bare")!.support);
    expect([itemModel("usp-s", 1), itemModelRow("usp-s", 1), itemModelRow("usp-s")]).toEqual(["usp-s-bare", modelRow("usp-s-bare"), modelRow("usp-s")]);
    // An item without modes, asked for in one, looks as it does.
    expect(lookOf("glock-18", 1)).toBe(lookOf("glock-18"));
  });
});

describe("hearing a suppressed shot", () => {
  test("bots hear a pistol 20 m off, but a suppressed USP-S only within 12 m (bare, as far as any)", () => {
    const heard = (weapon: string, mode: number | undefined, dist: number): boolean => {
      const sim = rangeSim({ rules: { botsAi: true } });
      const shooter = addAt(sim, 3, 4.5, { team: 0 });
      const bot = addAt(sim, 3 + dist, 4.5, { team: 1, isBot: true, aim: 0 });
      hearEvent(sim, { type: "shot", soldierId: shooter.id, weapon, x: 3, y: 4.5, z: 1.2, angle: 0, burst: 0, mag: 5, ...(mode !== undefined ? { mode } : {}) });
      return bot.bot!.mode === "search";
    };
    expect([heard("glock-18", 0, 20), heard("usp-s", 0, 20), heard("usp-s", 0, 10), heard("usp-s", 1, 20)]).toEqual([true, false, true, true]);
    expect(SENSES.hearSilenced).toBeLessThan(SENSES.hearShot / 2);
  });
});

describe("recoil", () => {
  test("each pistol walks its pattern, jittered by the shooter's seed: the same soldier and shot, the same rounds", () => {
    for (const id of ["glock-18", "p250", "five-seven", "tec-9", "cz75-auto", "deagle"]) {
      const fire = (): SimEvent[] => {
        const { sim, s } = range(id);
        const auto = (ITEMS.get(id).fire as HitscanAction).trigger.press === "hold";
        return of(runTicks(sim, ticks(0.6), auto ? () => new Map([[s.id, FIRE]]) : tapping(s.id, BUTTON.Fire)), "bullet");
      };
      const a = fire();
      const b = fire();
      expect(a.length).toBeGreaterThanOrEqual(3);
      expect(b).toEqual(a);
    }
  });

  test("the shots follow the pattern within its jitter; the Five-SeveN kicks the other way", () => {
    for (const id of ["glock-18", "five-seven", "deagle"]) {
      const { sim, s } = range(id);
      const def = ITEMS.get(id).fire as HitscanAction;
      const shots = of(runTicks(sim, ticks(1.2), tapping(s.id, BUTTON.Fire)), "shot");
      // A round's place in the burst (its shot's `burst`) picks its offset in the pattern.
      for (const e of shots.slice(0, 4)) expect(Math.abs(e.angle - recoilAt(def, e.burst))).toBeLessThanOrEqual(def.recoilJitter + 1e-9);
      expect(shots.length).toBeGreaterThanOrEqual(3);
    }
    expect(recoilAt(ITEMS.get("five-seven").fire as HitscanAction, 2)).toBeLessThan(0);
    expect(recoilAt(ITEMS.get("glock-18").fire as HitscanAction, 2)).toBeGreaterThan(0);
  });
});

describe("what the mechanics sound like", () => {
  const world: CueWorld = { localId: 0, floorSurface: () => "stone", soldierAt: () => ({ x: 1, y: 2 }), dummyAt: () => null, random: () => 0.5 };
  const cues = (e: SimEvent): Cue[] => {
    const out: Cue[] = [];
    cuesFor(e, world, out);
    return out;
  };

  test("the R8's hammer as its charge starts; nothing as it is let go", () => {
    expect(cues({ type: "charge", soldierId: 3, item: "r8-revolver", stage: "start" }).map((c) => [c.name, c.variant])).toEqual([["charge", "hammer"]]);
    expect(cues({ type: "charge", soldierId: 3, item: "r8-revolver", stage: "cancel" })).toEqual([]);
  });

  test("the Glock's selector clicks; the USP's thread turns through the channel and the can seats", () => {
    expect(cues({ type: "toggle", soldierId: 3, item: "glock-18", what: "mode", mode: 1, on: false }).map((c) => c.variant)).toEqual(["click"]);
    expect(cues({ type: "busy", soldierId: 3, what: "toggle", item: "usp-s", state: "start", time: 1.5 }).map((c) => [c.name, c.variant, c.amount])).toEqual([["toggle", "turn", 1.5]]);
    expect(cues({ type: "toggle", soldierId: 3, item: "usp-s", what: "mode", mode: 1, on: false }).map((c) => c.variant)).toEqual(["seat"]);
    expect(cues({ type: "busy", soldierId: 3, what: "toggle", item: "usp-s", state: "done", time: 1.5 })).toEqual([]);
  });

  test("a shot's cue carries its mode (its voice); the R8 drops no brass, but spills eight empties from its cylinder", () => {
    const shot = { type: "shot", soldierId: 0, weapon: "usp-s", x: 0, y: 0, z: 1.2, angle: 0, burst: 0, mag: 11, mode: 1 } as const;
    expect(cues(shot)[0]!.mode).toBe(1);
    expect(cues({ ...shot, weapon: "r8-revolver", mode: undefined }).map((c) => c.name)).toEqual(["shot"]);
    const out = cues({ type: "reload", soldierId: 3, weapon: "r8-revolver", stage: "magOut" });
    expect(out.map((c) => c.name as string)).toEqual(["reload", ...Array<string>(8).fill("casing")]);
    expect(cues({ type: "reload", soldierId: 3, weapon: "glock-18", stage: "magOut" }).map((c) => c.name)).toEqual(["reload"]);
  });
});
