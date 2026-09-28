/**
 * Golden scripts with grenades on Dust Yard (foundation §5.1): each kind
 * thrown at 4, 8 and 16 m in the grenade yard, a bank shot and one landing
 * on a crate; HEs among loose weapons, a flashbang and another HE in flight
 * (pushes; armour; racked guns stay put); smoke carved by bullets and a
 * blast, drifting on a strong wind into a wall, and the cap on clouds.
 */
import { DUST_YARD } from "./maps";
import { BUTTON as B, Plan, rules, sec, toward } from "./plan";
import type { Script } from "./recorder";

/** Pin (hold Fire), then let go: the throw leaves on the release tick, at this aim. */
function throwAt(plan: Plan, id: number, from: number, aimAngle: number, aimDist: number): number {
  return plan.at(id, from, sec(0.4), (k) => ({ aimAngle, aimDist, buttons: k < sec(0.3) ? B.Fire : 0 }));
}

export const GRENADE_YARD: Script = {
  name: "grenade-yard",
  about: "HE, flash and smoke thrown at 4, 8 and 16 m (off the east wall) in Dust Yard's grenade yard, a bank shot off a wall block, an HE landing on a crate",
  ticks: sec(30),
  build(start) {
    const sim = start(DUST_YARD, { seed: 301, rules: rules({ godMode: true }) });
    const a = sim.addSoldier({ name: "thrower", team: 0, x: 48.5, y: 36.5, aim: 0 });
    const b = sim.addSoldier({ name: "lobber", team: 0, x: 60.5, y: 35.5, aim: Math.PI / 2 });
    const plan = new Plan().rest(a.id, { aimAngle: 0 }).rest(b.id, { aimAngle: Math.PI / 2 });
    let t = plan.tap(a.id, 1, { slot: 3 });
    for (let kind = 0; kind < 3; kind++) {
      if (kind > 0) t = plan.tap(a.id, t + sec(0.3), { slot: 3 });
      for (const dist of [4, 8, 16]) t = throwAt(plan, a.id, t + sec(0.7), 0, dist) + sec(1.6);
    }
    // Back to HE; a bank shot off the wall block south-east (x 52-55, y 39).
    t = plan.tap(a.id, t + sec(0.3), { slot: 3 });
    throwAt(plan, a.id, t + sec(0.7), toward(48.5, 36.5, 53.5, 39), 9);
    // The lobber drops an HE onto the low crate at (60.5, 37.5), 2 m south of it (it rests on the top).
    plan.tap(b.id, sec(0.5), { slot: 3 });
    throwAt(plan, b.id, sec(1.2), Math.PI / 2, 3);
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const HE_PUSHES: Script = {
  name: "he-pushes",
  about: "two HEs among two dropped guns, a rolling flashbang and each other at Dust Yard's west spawn: pushes, armour, a racked gun left alone",
  ticks: sec(8),
  build(start) {
    const sim = start(DUST_YARD, { seed: 302, rules: rules({ armour: true }) });
    // Two of team 0 on their spawn points (armoured), two of team 1 throwing from the east.
    const v1 = sim.addSoldier({ name: "v1", team: 0 });
    const v2 = sim.addSoldier({ name: "v2", team: 0 });
    const t1 = sim.addSoldier({ name: "t1", team: 1, x: 10.5, y: 18.5, aim: Math.PI });
    const t2 = sim.addSoldier({ name: "t2", team: 1, x: 10.5, y: 16.5, aim: Math.PI });
    const plan = new Plan()
      .rest(v1.id, { aimAngle: 0 })
      .rest(v2.id, { aimAngle: 0 })
      .rest(t1.id, { aimAngle: Math.PI })
      .rest(t2.id, { aimAngle: Math.PI });
    // v1 drops its carbine, then its sidearm, a pace east.
    plan.tap(v1.id, sec(0.2), { buttons: B.Drop });
    plan.tap(v1.id, sec(0.6), { buttons: B.Drop });
    // t1: an HE among them, then another that is still flying when the first goes off.
    plan.tap(t1.id, sec(0.1), { slot: 3 });
    throwAt(plan, t1.id, sec(1), toward(10.5, 18.5, 6, 18), 4.5);
    throwAt(plan, t1.id, sec(2.1), toward(10.5, 18.5, 5.5, 17.5), 5);
    // t2: a flashbang that lands among them and is still rolling at the first blast.
    plan.tap(t2.id, sec(0.1), { slot: 3 });
    plan.tap(t2.id, sec(0.8), { slot: 3 });
    throwAt(plan, t2.id, sec(1.6), toward(10.5, 16.5, 6.5, 17.5), 4);
    return { sim, commands: (k) => plan.commands(k) };
  },
};

/** The smoke's wind: a gale east-south-east, so the cloud drifts at its cap and runs into the wall at x 42. */
const GALE = { windX: 6, windY: 3 };

export const SMOKE: Script = {
  name: "smoke",
  about: "a smoke cloud in Dust Yard's courtyard carved by rounds and an HE, drifting on a gale into a wall and sliding along it; seventeen clouds end the oldest",
  ticks: sec(22),
  build(start) {
    const sim = start(DUST_YARD, { seed: 303, rules: rules(GALE) });
    const t = sim.addSoldier({ name: "smoker", team: 0, x: 33.5, y: 21.5, aim: 0 });
    const g = sim.addSoldier({ name: "gunner", team: 0, x: 33.5, y: 26.5, aim: 0, primary: "carbine" });
    const m = sim.addSoldier({ name: "many", team: 0, x: 26.5, y: 13.5, aim: Math.PI });
    const cloud = { x: 39.5, y: 23.5 };
    const plan = new Plan().rest(t.id, { aimAngle: 0 }).rest(g.id, { aimAngle: toward(33.5, 26.5, 44, 22), aimDist: 12 }).rest(m.id, { aimAngle: Math.PI });
    // Sixteen clouds, the first one oldest of all: with the smoker's, the seventeenth ends it.
    plan.tap(m.id, 1, { slot: 3 });
    plan.tap(m.id, sec(0.3), { slot: 3 });
    plan.tap(m.id, sec(0.6), { slot: 3 });
    for (let i = 0; i < 16; i++) throwAt(plan, m.id, sec(1.2) + i * sec(0.9), Math.PI + 0.35 * ((i % 5) - 2), 5);
    // The smoker's cloud, the one that drifts.
    plan.tap(t.id, 1, { slot: 3 });
    plan.tap(t.id, sec(0.3), { slot: 3 });
    plan.tap(t.id, sec(0.6), { slot: 3 });
    throwAt(plan, t.id, sec(1.5), toward(33.5, 21.5, cloud.x, cloud.y), 6.3);
    // Bursts through it as it swells and after; then an HE into it.
    plan.at(g.id, sec(3.5), sec(0.5), { buttons: B.Fire });
    plan.at(g.id, sec(5), sec(0.8), { buttons: B.Fire });
    plan.tap(t.id, sec(6), { slot: 3 });
    throwAt(plan, t.id, sec(6.8), toward(33.5, 21.5, cloud.x, cloud.y), 6.3);
    plan.at(g.id, sec(9.5), sec(0.6), { buttons: B.Fire });
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const GRENADE_SCRIPTS: readonly Script[] = [GRENADE_YARD, HE_PUSHES, SMOKE];
