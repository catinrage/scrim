/**
 * The trigger gate on its own (sim/items/trigger.ts, foundation P3a.2): a
 * bare hand state and today's guns' definitions, one tick at a time the way
 * stepHands drives it (the timers run down, then the gate; a tick without a
 * round clamps the cooldown at 0). The golden master holds the same rules
 * inside the whole sim; this names them.
 */
import { describe, expect, test } from "bun:test";
import { ITEMS } from "../src/sim/content";
import type { SimContext } from "../src/sim/context";
import type { SimEvent } from "../src/sim/events";
import type { ButtonState } from "../src/sim/items/behaviours";
import { pullTrigger, TRIGGER_BUFFER } from "../src/sim/items/trigger";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import type { HandState, Wielder } from "../src/sim/items/wielder";
import { newItem } from "../src/sim/items/inventory";
import { DEFAULT_RULES } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** One gun in bare hands (ammunition counted), and the ticks it is pulled on. */
function gun(id: string, mag: number, reserve: number) {
  const events: SimEvent[] = [];
  const ctx = {
    state: { rules: { ...DEFAULT_RULES, infiniteAmmo: false } },
    emit: (type: string, payload: object) => events.push({ type, ...payload } as SimEvent),
  } as unknown as SimContext;
  const h: HandState = {
    drawTimer: 0,
    fireCooldown: 0,
    reloadTimer: 0,
    reloadStage: "idle",
    burst: 0,
    spread: 0,
    recoil: 0,
    shotCount: 0,
    sinceShot: 0,
    scope: 0,
    actionTimer: 0,
    triggerArmed: false,
    grenadeHold: 0,
  };
  const w: Wielder = { hands: h, id: 7, mountId: -1, jitterId: 7, team: 0, x: 0, y: 0, vx: 0, vy: 0, aim: 0, aimDist: 4, aimZ: 1.2, muzzleZ: 1.2, reach: 0.55, soldier: null, steady: 1 };
  const def: ItemDef = ITEMS.get(id);
  const action = def.fire as HitscanAction;
  // An item instance of any item, today's or a test's: no cast (foundation P3b).
  const item = { ...newItem({ nextItemUid: 1 }, id), mag, reserve };
  /** Ticks (1-based) a round went off on. */
  const rounds: number[] = [];
  let t = 0;
  const round = (): void => {
    rounds.push(t);
    item.mag--;
  };
  let was = false;
  /** One tick with the button `held` (pressed when it was up last tick). */
  const tick = (held: boolean): boolean => {
    t++;
    const cycling = h.fireCooldown > 0;
    h.fireCooldown -= TICK_DT;
    h.drawTimer = Math.max(0, h.drawTimer - TICK_DT);
    const button: ButtonState = { held, pressed: held && !was, cycling };
    was = held;
    const fired = pullTrigger(ctx, w, item, def, action, button, round);
    if (!fired) h.fireCooldown = Math.max(0, h.fireCooldown);
    return fired;
  };
  const run = (n: number, held: (i: number) => boolean): void => {
    for (let i = 0; i < n; i++) tick(held(i));
  };
  return { h, w, item, events, rounds, tick, run, ofType: (type: string) => events.filter((e) => e.type === type) };
}

describe("the trigger gate", () => {
  test("a hold trigger fires every cycle while held, the remainder carried: exact on average", () => {
    // The Carbine: 600 rpm, 6.4 ticks a round.
    const g = gun("carbine", 30, 0);
    g.run(ticks(1), () => true);
    expect(g.rounds.length).toBe(10);
    const gaps = g.rounds.slice(1).map((r, i) => r - g.rounds[i]!);
    expect(new Set(gaps)).toEqual(new Set([6, 7]));
    // The k-th round after the first goes off at k × 6.4 ticks or within the tick after: never early, and no drift.
    for (let k = 1; k < g.rounds.length; k++) {
      const late = g.rounds[k]! - g.rounds[0]! - k * 6.4;
      expect(late).toBeGreaterThan(-1e-9);
      expect(late).toBeLessThan(1 + 1e-9);
    }
  });

  test("a press trigger fires once per press, however long it is held", () => {
    const g = gun("sidearm", 12, 0);
    g.run(ticks(1), () => true);
    expect(g.rounds).toEqual([1]);
  });

  test("a press made while it cycles is kept, and fires as the cycle ends while still held", () => {
    // The Sidearm: 400 rpm, a 0.15 s cycle.
    const g = gun("sidearm", 12, 0);
    g.tick(true);
    g.tick(false);
    g.run(ticks(0.5), () => true);
    expect(g.rounds).toEqual([1, 1 + Math.ceil(0.15 / TICK_DT)]);
  });

  test("let go early in the cycle, the kept press is spent; let go within TRIGGER_BUFFER of its end, it still fires", () => {
    // The Longshot: 40 rpm, a 1.5 s bolt.
    const early = gun("longshot", 5, 0);
    early.tick(true);
    early.run(9, () => false);
    early.tick(true);
    early.run(ticks(2), () => false);
    expect(early.rounds).toEqual([1]);

    const late = gun("longshot", 5, 0);
    late.tick(true);
    const lastMoment = ticks(1.5 - TRIGGER_BUFFER) + 2;
    late.run(lastMoment - 1, () => false);
    late.tick(true);
    late.run(ticks(1), () => false);
    expect(late.rounds).toEqual([1, 1 + Math.ceil(1.5 / TICK_DT)]);
  });

  test("a press held through a draw is spent; a held automatic fires once the gun is up", () => {
    const pistol = gun("sidearm", 12, 0);
    pistol.h.drawTimer = 0.4;
    pistol.run(ticks(1), () => true);
    expect(pistol.rounds).toEqual([]);

    const carbine = gun("carbine", 30, 0);
    carbine.h.drawTimer = 0.4;
    carbine.run(ticks(0.5), () => true);
    expect(carbine.rounds[0]).toBe(Math.ceil(0.4 / TICK_DT - 1e-9));
  });

  test("an empty gun clicks and starts a reload when it has rounds to load", () => {
    const g = gun("carbine", 0, 30);
    g.tick(true);
    expect(g.rounds).toEqual([]);
    expect(g.events.map((e) => e.type)).toEqual(["dryfire", "reload"]);
    expect(g.ofType("reload")[0]).toMatchObject({ soldierId: 7, weapon: "carbine", stage: "start" });
    expect(g.h.reloadStage).toBe("start");
  });

  test("with nothing to load it clicks only on a fresh pull, never while held", () => {
    const g = gun("sidearm", 0, 0);
    g.run(ticks(0.5), () => true);
    g.tick(false);
    g.tick(true);
    expect(g.ofType("dryfire")).toHaveLength(2);
    expect(g.ofType("reload")).toHaveLength(0);
  });

  test("a trigger kind with no rule yet is refused, not fired as a hold", () => {
    const g = gun("carbine", 30, 0);
    const burst: HitscanAction = { ...(ITEMS.get("carbine").fire as HitscanAction), trigger: { press: "burst", rpm: 900, burst: { count: 3, rpm: 900 } } };
    expect(() => pullTrigger({} as SimContext, g.w, g.item, ITEMS.get("carbine"), burst, { held: true, pressed: true, cycling: false }, () => {})).toThrow(/burst/);
  });

  test("a fresh press with a shell in the tube cuts a shell reload short and fires; a magazine reload spends the press", () => {
    const shotgun = gun("scattergun", 3, 20);
    shotgun.h.reloadStage = "shell";
    shotgun.h.reloadTimer = 0.4;
    shotgun.tick(true);
    expect(shotgun.rounds).toEqual([1]);
    expect(shotgun.ofType("reload")).toEqual([{ type: "reload", soldierId: 7, weapon: "scattergun", stage: "cancel" }]);

    const rifle = gun("carbine", 3, 20);
    rifle.h.reloadStage = "magOut";
    rifle.h.reloadTimer = 1;
    rifle.tick(true);
    expect(rifle.rounds).toEqual([]);
    expect(rifle.h.reloadStage).toBe("magOut");
    expect(rifle.h.triggerArmed).toBe(false);
  });
});
