/**
 * The crouch round, the stance itself (sim/stance.ts): holding Crouch takes a
 * soldier down over CROUCH.time and letting go brings it back up; the eye,
 * chest and top follow; crouched it moves at about a third of its run speed
 * with short, silent steps; a respawn stands it up. Nothing changes for a
 * soldier who never crouches (the golden master holds that to the bit).
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { MOVE } from "../src/sim/soldiers";
import { BODY_TOP, bodyTop, chestAt, chestHeight, CROUCH, crouchOf, eyeAt, eyeHeight, isCrouched, steadiness, strideOf } from "../src/sim/stance";
import { AIM_HEIGHT, EYE_HEIGHT, TICK_DT } from "../src/sim/types";
import { WEAPONS } from "./weapons-view";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";

const TICKS_DOWN = Math.ceil(CROUCH.time / TICK_DT - 1e-9);

describe("stance: going down and coming up", () => {
  test("holding Crouch takes a soldier all the way down in CROUCH.time; letting go brings it up as fast", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const amounts: number[] = [];
    runTicks(sim, TICKS_DOWN + 4, () => {
      amounts.push(s.crouch);
      return new Map([[s.id, cmd({ buttons: BUTTON.Crouch })]]);
    });
    expect(amounts[0]).toBe(0);
    for (let i = 1; i < amounts.length; i++) expect(amounts[i]!).toBeGreaterThanOrEqual(amounts[i - 1]!);
    expect(s.crouch).toBe(1);
    // It got there on the tick CROUCH.time says, not before.
    expect(amounts[TICKS_DOWN - 1]!).toBeLessThan(1);
    expect(amounts[TICKS_DOWN]!).toBe(1);
    hold(sim, s.id, cmd(), TICKS_DOWN * TICK_DT);
    expect(s.crouch).toBe(0);
  });

  test("the button going down or up emits `stance` (with where), and nothing while it is held", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const log = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ buttons: i >= 5 && i < 25 ? BUTTON.Crouch : 0 })]]));
    const st = of(log, "stance");
    expect(st.map((e) => [e.soldierId, e.crouch])).toEqual([
      [s.id, true],
      [s.id, false],
    ]);
    expect(st[0]!.at).toBe(6);
    expect(st[1]!.at).toBe(26);
    expect(st[0]!.x).toBe(s.x);
    expect(st[0]!.y).toBe(s.y);
  });

  test("a quick tap dips it only a little: every tick of the transition costs the same", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    runTicks(sim, 2, () => new Map([[s.id, cmd({ buttons: BUTTON.Crouch })]]));
    expect(s.crouch).toBeCloseTo(2 / (CROUCH.time / TICK_DT), 12);
    runTicks(sim, 1, () => new Map([[s.id, cmd()]]));
    expect(s.crouch).toBeCloseTo(1 / (CROUCH.time / TICK_DT), 12);
  });

  test("a respawn stands it up, however it died", () => {
    const sim = rangeSim({ rules: { respawnDelay: 0.5 } });
    const s = addAt(sim, 10.5, 4.5);
    hold(sim, s.id, cmd({ buttons: BUTTON.Crouch }), 0.5);
    expect(s.crouch).toBe(1);
    s.hp = 0;
    s.alive = false;
    s.respawnTimer = 0.2;
    hold(sim, s.id, cmd(), 1);
    expect(s.alive).toBe(true);
    expect(s.crouch).toBe(0);
  });
});

describe("stance: heights", () => {
  test("standing is exactly today's eye, chest and top; crouched is 0.75, 0.65 and 0.9 m", () => {
    expect(eyeAt(0)).toBe(EYE_HEIGHT);
    expect(chestAt(0)).toBe(AIM_HEIGHT);
    expect(eyeHeight({ crouch: 0 })).toBe(EYE_HEIGHT);
    expect(chestHeight({ crouch: 0 })).toBe(AIM_HEIGHT);
    expect(bodyTop({ crouch: 0 })).toBe(BODY_TOP);
    expect(eyeHeight({ crouch: 1 })).toBeCloseTo(0.75, 12);
    expect(chestHeight({ crouch: 1 })).toBeCloseTo(0.65, 12);
    expect(bodyTop({ crouch: 1 })).toBeCloseTo(0.9, 12);
    // The heights that matter against the map (crouch cover): crouched, the eye, the chest and the top are all under
    // a low solid's top (0.95 m); standing, all over it.
    for (const h of [eyeHeight({ crouch: 1 }), chestHeight({ crouch: 1 }), bodyTop({ crouch: 1 })]) expect(h).toBeLessThan(0.95);
    for (const h of [eyeHeight({ crouch: 0 }), chestHeight({ crouch: 0 }), bodyTop({ crouch: 0 })]) expect(h).toBeGreaterThan(0.95);
    // Half way down, half way in between.
    expect(eyeHeight({ crouch: 0.5 })).toBeCloseTo(1.175, 12);
    expect(isCrouched({ crouch: 0.49 })).toBe(false);
    expect(isCrouched({ crouch: 0.5 })).toBe(true);
    expect(crouchOf({ crouch: 0.25 })).toBe(0.25);
  });

  test("steadiness: 1 standing (exactly), CROUCH.spread crouched", () => {
    expect(steadiness({ crouch: 0 })).toBe(1);
    expect(steadiness({ crouch: 1 })).toBeCloseTo(CROUCH.spread, 12);
    expect(strideOf({ crouch: 0 }, MOVE.stride)).toBe(MOVE.stride);
    expect(strideOf({ crouch: 1 }, MOVE.stride)).toBeCloseTo(CROUCH.stride, 12);
  });
});

describe("stance: moving crouched", () => {
  const RUN = WEAPONS.carbine.runSpeed;

  test("crouched it moves at CROUCH.speed of its run speed, walking or not", () => {
    for (const walk of [0, BUTTON.Walk]) {
      const sim = rangeSim();
      const s = addAt(sim, 5.5, 4.5);
      arm(sim, s, "carbine");
      hold(sim, s.id, cmd({ buttons: BUTTON.Crouch | walk }), 0.3);
      hold(sim, s.id, cmd({ moveX: 1, buttons: BUTTON.Crouch | walk }), 1);
      expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(RUN * CROUCH.speed, 9);
    }
  });

  test("going down mid-run slows it within the transition; standing up lets it run again", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    arm(sim, s, "carbine");
    hold(sim, s.id, cmd({ moveX: 1 }), 0.5);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(RUN, 9);
    hold(sim, s.id, cmd({ moveX: 1, buttons: BUTTON.Crouch }), 0.25);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(RUN * CROUCH.speed, 6);
    hold(sim, s.id, cmd({ moveX: 1 }), 0.4);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(RUN, 9);
  });

  test("crouched steps are short and silent: bots never hear them", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    arm(sim, s, "carbine");
    hold(sim, s.id, cmd({ buttons: BUTTON.Crouch }), 0.3);
    const log = hold(sim, s.id, cmd({ moveX: 1, buttons: BUTTON.Crouch }), 4);
    const steps = of(log, "step");
    expect(steps.length).toBeGreaterThan(8);
    expect(steps.every((e) => !e.loud)).toBe(true);
    // CROUCH.stride apart once at speed (each within a tick's move of it).
    const tick = CROUCH.speed * WEAPONS.carbine.runSpeed * TICK_DT;
    for (let i = 3; i < steps.length; i++) expect(Math.abs(steps[i]!.x - steps[i - 1]!.x - CROUCH.stride)).toBeLessThanOrEqual(tick);
  });

  test("spamming Crouch buys no silent running: a soldier fast enough to be heard is heard", () => {
    const sim = rangeSim();
    const s = addAt(sim, 2.5, 4.5);
    arm(sim, s, "carbine");
    let fastest = 0;
    const log = runTicks(sim, 256, (i) => {
      fastest = Math.max(fastest, Math.hypot(s.vx, s.vy));
      return new Map([[s.id, cmd({ moveX: i % 16 < 8 ? 1 : -1, buttons: i % 4 < 2 ? BUTTON.Crouch : 0 })]]);
    });
    expect(fastest).toBeLessThanOrEqual(RUN + 1e-9);
    for (const e of of(log, "step")) expect(e.loud).toBe(e.speed > MOVE.quietSpeed);
  });
});
