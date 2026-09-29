import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { heldItem } from "../src/sim/loadout";
import { TICK_DT } from "../src/sim/types";
import { fireInterval, WEAPONS } from "../src/sim/weapons-data";
import { addAt, arm, cmd, handSlot, hold, of, rangeSim, runTicks, seconds, slotItem, tapping } from "./sim-fixtures";

const FIRE = cmd({ buttons: BUTTON.Fire });
/** Aim straight up at the near wall so nobody is ever hit. */
const UP = -Math.PI / 2;

function shooter(gun: Parameters<typeof arm>[2] = "carbine", rules = {}) {
  const sim = rangeSim({ rules });
  const s = addAt(sim, 5.5, 4.5, { aim: UP });
  arm(sim, s, gun);
  return { sim, s };
}

const gaps = (ticks: number[]): number[] => ticks.slice(1).map((t, i) => seconds(t - ticks[i]!));

describe("fire rates", () => {
  test("the Carbine fires 600 rpm while the trigger is held, then its magazine runs dry", () => {
    const { sim, s } = shooter("carbine");
    const log = hold(sim, s.id, { ...FIRE, aimAngle: UP }, 3);
    const shots = of(log, "shot");
    expect(shots).toHaveLength(30);
    expect(shots.filter((e) => e.at <= 64)).toHaveLength(10);
    // Average rate is exact; single gaps are quantised to ticks.
    expect(seconds(shots[29]!.at - shots[0]!.at)).toBeCloseTo(2.9, 1);
    for (const g of gaps(shots.map((e) => e.at))) expect(g).toBeGreaterThanOrEqual(0.1 - TICK_DT - 1e-9);
    expect(shots.map((e) => e.mag)).toEqual([...Array(30).keys()].map((i) => 29 - i));
    expect(shots.every((e) => e.weapon === "carbine")).toBe(true);
  });

  test("the Sidearm is semi-automatic: one shot per press, never faster than 400 rpm", () => {
    const { sim, s } = shooter("sidearm");
    expect(of(hold(sim, s.id, { ...FIRE, aimAngle: UP }, 1), "shot")).toHaveLength(1);
    const spam = of(runTicks(sim, 96, tapping(s.id, BUTTON.Fire, { aimAngle: UP })), "shot");
    expect(spam.length).toBeGreaterThanOrEqual(9);
    expect(spam.length).toBeLessThanOrEqual(1 + Math.floor(1.5 / fireInterval(WEAPONS.sidearm)));
    for (const g of gaps(spam.map((e) => e.at))) expect(g).toBeGreaterThanOrEqual(60 / 400 - 1e-9);
  });

  test("the Scattergun pumps 70 rpm and throws 12 pellets per shot", () => {
    const { sim, s } = shooter("scattergun");
    const log = hold(sim, s.id, { ...FIRE, aimAngle: UP }, 3);
    const shots = of(log, "shot");
    expect(shots).toHaveLength(4);
    for (const g of gaps(shots.map((e) => e.at))) expect(g).toBeCloseTo(60 / 70, 1);
    expect(of(log, "bullet")).toHaveLength(4 * 12);
  });

  test("the Longshot is a bolt action: 40 rpm, a fresh press per shot", () => {
    const { sim, s } = shooter("longshot");
    expect(of(hold(sim, s.id, { ...FIRE, aimAngle: UP }, 2), "shot")).toHaveLength(1);
    const { sim: sim2, s: s2 } = shooter("longshot");
    const shots = of(runTicks(sim2, 200, tapping(s2.id, BUTTON.Fire, { aimAngle: UP })), "shot");
    expect(shots).toHaveLength(3);
    for (const g of gaps(shots.map((e) => e.at))) expect(g).toBeGreaterThanOrEqual(1.5 - 1e-9);
  });

  test("every Nth round is a bright tracer, on the shot and on its bullets", () => {
    const { sim, s } = shooter("carbine");
    const log = hold(sim, s.id, { ...FIRE, aimAngle: UP }, 0.6);
    expect(of(log, "shot").map((e) => e.tracer)).toEqual([true, false, false, true, false, false]);
    expect(of(log, "bullet").map((e) => e.tracer)).toEqual([true, false, false, true, false, false]);
  });
});

describe("reloads", () => {
  test("a magazine reload takes the weapon's reload time, with keyframes, and moves ammo at the end", () => {
    for (const gun of ["carbine", "sidearm", "longshot"] as const) {
      const { sim, s } = shooter(gun);
      runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
      const def = WEAPONS[gun];
      expect(heldItem(s)!.mag).toBe(def.magazine - 1);
      const start = sim.state.tick + 1;
      const log = runTicks(sim, Math.ceil(def.reloadTime / TICK_DT) + 4, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Reload : 0 })]]));
      const stages = of(log, "reload");
      expect(stages.map((e) => e.stage)).toEqual(["start", "magOut", "magIn", "bolt", "done"]);
      expect(stages[0]!.at).toBe(start);
      expect(seconds(stages[4]!.at - start)).toBeCloseTo(def.reloadTime, 1);
      expect(Math.abs(seconds(stages[4]!.at - start) - def.reloadTime)).toBeLessThanOrEqual(TICK_DT + 1e-9);
      expect(heldItem(s)).toMatchObject({ mag: def.magazine, reserve: def.reserve - 1 });
      expect(s.reloadStage).toBe("idle");
    }
  });

  test("no shots while reloading a magazine, and no reload when full or out of reserve", () => {
    const { sim, s } = shooter("carbine");
    expect(of(hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Reload }), 0.2), "reload")).toHaveLength(0);
    runTicks(sim, 1);
    slotItem(s, 0)!.mag = 10;
    const log = runTicks(sim, 64, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Reload : BUTTON.Fire })]]));
    expect(of(log, "shot")).toHaveLength(0);
    slotItem(s, 0)!.mag = 3;
    slotItem(s, 0)!.reserve = 0;
    runTicks(sim, 200);
    expect(of(hold(sim, s.id, cmd({ aimAngle: UP, buttons: BUTTON.Reload }), 0.2), "reload")).toHaveLength(0);
  });

  test("the Scattergun loads shell by shell, and firing interrupts it", () => {
    const { sim, s } = shooter("scattergun");
    slotItem(s, 0)!.mag = 4;
    const log = runTicks(sim, 200, (i) => new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Reload : 0 })]]));
    const shells = of(log, "reload").filter((e) => e.stage === "shell");
    expect(shells).toHaveLength(3);
    for (const g of gaps(shells.map((e) => e.at))) expect(g).toBeCloseTo(WEAPONS.scattergun.reloadTime, 1);
    expect(of(log, "reload").at(-1)!.stage).toBe("done");
    expect(slotItem(s, 0)).toMatchObject({ mag: 7, reserve: 25 });

    slotItem(s, 0)!.mag = 1;
    const shellTicks = Math.ceil(0.9 / TICK_DT);
    const log2 = runTicks(sim, shellTicks + 3, (i) =>
      new Map([[s.id, cmd({ aimAngle: UP, buttons: i === 0 ? BUTTON.Reload : i === shellTicks ? BUTTON.Fire : 0 })]]),
    );
    expect(of(log2, "reload").filter((e) => e.stage === "shell")).toHaveLength(1);
    expect(of(log2, "reload").at(-1)!.stage).toBe("cancel");
    const shot = of(log2, "shot");
    expect(shot).toHaveLength(1);
    expect(shot[0]!.mag).toBe(1);
    expect(s.reloadStage).toBe("idle");
  });

  test("an empty trigger pull clicks (dry fire) and starts a reload when there is reserve", () => {
    const { sim, s } = shooter("carbine");
    slotItem(s, 0)!.mag = 0;
    const log = hold(sim, s.id, { ...FIRE, aimAngle: UP }, 0.1);
    expect(of(log, "dryfire")).toHaveLength(1);
    expect(of(log, "reload")[0]!.stage).toBe("start");

    const { sim: sim2, s: s2 } = shooter("carbine");
    slotItem(s2, 0)!.mag = 0;
    slotItem(s2, 0)!.reserve = 0;
    const log2 = runTicks(sim2, 40, tapping(s2.id, BUTTON.Fire, { aimAngle: UP }));
    expect(of(log2, "dryfire")).toHaveLength(20);
    expect(of(log2, "reload")).toHaveLength(0);
    expect(of(log2, "shot")).toHaveLength(0);
  });

  test("infinite ammo: reserves never run down, reloads always work", () => {
    const { sim, s } = shooter("carbine", { infiniteAmmo: true });
    slotItem(s, 0)!.reserve = 0;
    hold(sim, s.id, { ...FIRE, aimAngle: UP }, 6);
    expect(slotItem(s, 0)!.reserve).toBe(0);
    expect(slotItem(s, 0)!.mag).toBeGreaterThan(0);
  });
});

describe("switching", () => {
  test("keys 1–4 switch slots, and the drawn weapon fires only after its draw time", () => {
    const { sim, s } = shooter("sidearm");
    const log = runTicks(sim, 64, (i) => new Map([[s.id, cmd({ aimAngle: UP, slot: i === 0 ? 0 : -1, buttons: BUTTON.Fire })]]));
    const sw = of(log, "switch");
    expect(sw).toHaveLength(1);
    expect(sw[0]).toMatchObject({ slot: 0, from: "sidearm", to: "carbine", drawTime: WEAPONS.carbine.drawTime });
    const shots = of(log, "shot");
    expect(shots).toHaveLength(1);
    const wait = seconds(shots[0]!.at - sw[0]!.at);
    expect(wait).toBeGreaterThanOrEqual(WEAPONS.carbine.drawTime);
    expect(wait).toBeLessThan(WEAPONS.carbine.drawTime + 2 * TICK_DT);
    expect(shots[0]!.weapon).toBe("carbine");
  });

  test("a semi-automatic trigger held through the draw does not fire", () => {
    const { sim, s } = shooter("carbine");
    const log = runTicks(sim, 64, (i) => new Map([[s.id, cmd({ aimAngle: UP, slot: i === 0 ? 1 : -1, buttons: BUTTON.Fire })]]));
    expect(of(log, "switch")[0]!.to).toBe("sidearm");
    expect(of(log, "shot")).toHaveLength(0);
  });

  test("each weapon has its own draw time (the Longshot is slowest to raise)", () => {
    const { sim, s } = shooter("carbine");
    const order = [1, 2, 0] as const;
    const log = runTicks(sim, 3, (i) => new Map([[s.id, cmd({ slot: order[i]! })]]));
    expect(of(log, "switch").map((e) => [e.to, e.drawTime])).toEqual([
      ["sidearm", WEAPONS.sidearm.drawTime],
      ["knife", WEAPONS.knife.drawTime],
      ["carbine", WEAPONS.carbine.drawTime],
    ]);
    expect(s.drawTimer).toBeCloseTo(WEAPONS.carbine.drawTime, 9);
    expect(WEAPONS.longshot.drawTime).toBeGreaterThan(WEAPONS.carbine.drawTime);
    expect(WEAPONS.sidearm.drawTime).toBeLessThan(WEAPONS.carbine.drawTime);
  });

  test("wheel impulses on consecutive ticks are two switches; Q goes back to the last weapon", () => {
    const { sim, s } = shooter("carbine");
    const seq = [BUTTON.Next, BUTTON.Next, 0, BUTTON.Last, 0, BUTTON.Prev];
    const log = runTicks(sim, seq.length, (i) => new Map([[s.id, cmd({ buttons: seq[i]! })]]));
    expect(of(log, "switch").map((e) => e.to)).toEqual(["sidearm", "knife", "sidearm", "carbine"]);
    expect(handSlot(s)).toBe(0);
  });

  test("the wheel skips an empty primary slot and wraps round", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5, { primary: null });
    expect(handSlot(s)).toBe(1);
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Prev : 0, slot: -1 })]]));
    expect(of(log, "switch")[0]!.slot).toBe(3);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Next })]]));
    expect(handSlot(s)).toBe(1);
    expect(of(runTicks(sim, 1, () => new Map([[s.id, cmd({ slot: 0 })]])), "switch")).toHaveLength(0);
  });

  test("pressing 4 again cycles HE → flash → smoke → HE", () => {
    const { sim, s } = shooter("carbine");
    const log = runTicks(sim, 8, (i) => new Map([[s.id, cmd({ slot: i % 2 === 0 ? 3 : -1 })]]));
    expect(of(log, "switch").map((e) => e.to)).toEqual(["he", "flash", "smoke", "he"]);
  });

  test("switching cancels a reload without touching the ammo", () => {
    const { sim, s } = shooter("carbine");
    slotItem(s, 0)!.mag = 5;
    const log = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Reload : 0, slot: i === 30 ? 1 : -1 })]]));
    expect(of(log, "reload").map((e) => e.stage)).toEqual(["start", "magOut", "cancel"]);
    expect(slotItem(s, 0)).toMatchObject({ mag: 5, reserve: 90 });
    expect(s.reloadStage).toBe("idle");
  });
});

describe("scope", () => {
  test("Alt cycles the Longshot's scope levels; switching away drops it", () => {
    const { sim, s } = shooter("longshot");
    const log = runTicks(sim, 8, (i) => new Map([[s.id, cmd({ buttons: i % 2 === 0 && i < 6 ? BUTTON.Alt : 0, slot: i === 7 ? 1 : -1 })]]));
    expect(of(log, "scope").map((e) => e.level)).toEqual([1, 2, 0]);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ slot: 0 })]]));
    runTicks(sim, 80, () => new Map());
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Alt })]]));
    expect(s.scope).toBe(1);
    const off = runTicks(sim, 1, () => new Map([[s.id, cmd({ slot: 1 })]]));
    expect(of(off, "scope").map((e) => e.level)).toEqual([0]);
    expect(s.scope).toBe(0);
  });

  test("Alt does nothing on guns without a scope", () => {
    const { sim, s } = shooter("carbine");
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 0.2), "scope")).toHaveLength(0);
  });
});
