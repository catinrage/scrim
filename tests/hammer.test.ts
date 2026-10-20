import { expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { isHeld, statusOf } from "../src/sim/damage/status";
import { TICK_DT } from "../src/sim/types";
import { serve } from "./interest-fixtures";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

function duel(distance = 1, ally = false) {
  const sim = rangeSim({ rules: { botsAi: false, botsFire: false, spawnProtection: 0, friendlyFire: false } });
  const me = addAt(sim, 10.5, 4.5), foe = addAt(sim, 10.5 + distance, 4.5, { team: ally ? 0 : 1, aim: Math.PI });
  arm(sim, me, "hammer"); me.drawTimer = 0;
  return { sim, me, foe };
}

function stun(t: ReturnType<typeof duel>) {
  const log = runTicks(t.sim, 1, () => new Map([[t.me.id, cmd({ buttons: BUTTON.Alt })]]));
  for (let i = 0; i < 20 && !statusOf(t.foe, "concussed"); i++) log.push(...runTicks(t.sim, 1));
  return log;
}

test("Hammer left-click deals blunt damage without stunning or bleeding", () => {
  const t = duel(), log = runTicks(t.sim, 1, () => new Map([[t.me.id, cmd({ buttons: BUTTON.Fire })]]));
  expect(t.foe.hp).toBe(35);
  expect(of(log, "hit")).toEqual([expect.objectContaining({ source: "hammer", targetId: t.foe.id, damage: 65, damageType: "melee" })]);
  expect(t.foe.status).toEqual([]);
});

test("right-click winds up, stuns without damage, blocks movement and attacks for exactly one second", () => {
  const t = duel(); arm(t.sim, t.foe, "carbine"); t.foe.drawTimer = 0;
  const log = stun(t);
  expect(of(log, "status").find(e => e.status === "concussed")).toMatchObject({ targetId: t.foe.id, hold: 1 });
  expect(t.foe.hp).toBe(100); expect(isHeld(t.foe)).toBe(true);
  expect(statusOf(t.foe, "concussed")!.hold).toBeCloseTo(1 - TICK_DT, 9);
  const startY = t.foe.y, startAim = t.foe.aim;
  const moveAndFire = () => new Map([[t.foe.id, cmd({ moveY: 1, aimAngle: 1, buttons: BUTTON.Fire })]]);
  const held = runTicks(t.sim, 62, moveAndFire);
  expect(isHeld(t.foe)).toBe(true); expect(t.foe.y).toBe(startY); expect(t.foe.aim).toBe(startAim);
  expect(of(held, "shot").filter(e => e.soldierId === t.foe.id)).toHaveLength(0);
  runTicks(t.sim, 2, moveAndFire); expect(isHeld(t.foe)).toBe(false);
  const released = runTicks(t.sim, 4, moveAndFire);
  expect(t.foe.y).toBeGreaterThan(startY); expect(of(released, "shot").some(e => e.soldierId === t.foe.id)).toBe(true);
});

test("Hammer hits only the nearest target inside its reach and forward arc", () => {
  const t = duel(), rear = addAt(t.sim, 9.7, 4.5, { team: 1 }), farther = addAt(t.sim, 11.8, 4.5, { team: 1 });
  stun(t);
  expect(isHeld(t.foe)).toBe(true); expect(isHeld(rear)).toBe(false); expect(isHeld(farther)).toBe(false);
  const distant = duel(3); stun(distant); expect(isHeld(distant.foe)).toBe(false);
});

test("a facing riot shield, friendly-fire protection and spawn protection stop the contact stun", () => {
  const shield = duel(); arm(shield.sim, shield.foe, "riot-shield"); shield.foe.drawTimer = 0; stun(shield); expect(isHeld(shield.foe)).toBe(false);
  const friend = duel(1, true); stun(friend); expect(isHeld(friend.foe)).toBe(false); expect(friend.foe.hp).toBe(100);
  const protectedBody = duel(); protectedBody.foe.spawnGuard = 3; stun(protectedBody); expect(isHeld(protectedBody.foe)).toBe(false);
});

test("an ongoing stun survives a snapshot and reaches another co-op client's replica", () => {
  const t = duel(), ally = addAt(t.sim, 10.5, 5.5), served = serve(t.sim, [t.me.id, ally.id]);
  stun(t); served.step();
  expect(served.frame(ally.id).state.soldiers.find(s => s.id === t.foe.id)?.status.some(s => s.id === "concussed")).toBe(true);
  const copy = rangeSim(); copy.loadState(t.sim.snapshot());
  for (let i = 0; i < 70; i++) { runTicks(t.sim, 1); runTicks(copy, 1); expect(copy.stateHash()).toBe(t.sim.stateHash()); }
});

test("the right-click cooldown prevents holding the button from extending one stun indefinitely", () => {
  const t = duel(); stun(t);
  const log = runTicks(t.sim, 80, () => new Map([[t.me.id, cmd({ buttons: BUTTON.Alt })]]));
  expect(of(log, "status").filter(e => e.status === "concussed")).toHaveLength(0);
  expect(isHeld(t.foe)).toBe(false);
});
