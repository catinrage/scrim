/**
 * Golden scripts on the range, one gun each (foundation §5.1): held fire,
 * taps faster than its cycle, running and walking, the scope's levels, a
 * reload, a shell reload interrupted, dry fire; the knife's slash and stab on
 * a dummy and a wall; dummies knocked down, standing up and healing.
 *
 * The range (maps.ts): the gunner stands at (3.5, 3.5) with the 10 m dummy
 * due east, or at (3.5, 8.5) with the 6 m one; misses go on to the crates,
 * the east wall or, out of range, the floor.
 */
import type { Sim } from "../../src/sim/sim";
import { GOLDEN_RANGE } from "./maps";
import { BUTTON as B, Plan, rules, sec, taps } from "./plan";
import type { Script, StartSim } from "./recorder";

/** The primary a soldier joins with (a gun id; null: the sidearm only). */
type Primary = Parameters<Sim["addSoldier"]>[0]["primary"];

/** A range sim with one gunner at (x, y) facing east; the plan holds its aim on the lane. */
function gunner(start: StartSim, seed: number, primary: Primary, y = 3.5, x = 3.5) {
  const sim = start(GOLDEN_RANGE, { seed, rules: rules() });
  const s = sim.addSoldier({ name: "gunner", team: 0, x, y, aim: 0, primary });
  const plan = new Plan().rest(s.id, { aimAngle: 0, aimDist: 10 });
  return { sim, id: s.id, plan };
}

export const CARBINE: Script = {
  name: "gun-carbine",
  about: "the Carbine on the 10 m lane: held fire, taps, running and walking, a reload, emptied (dry fire, the automatic reload)",
  ticks: sec(17),
  build(start) {
    const { sim, id, plan } = gunner(start, 101, "carbine");
    let t = plan.at(id, 1, sec(1), { buttons: B.Fire });
    t = plan.at(id, t + sec(0.5), sec(0.5), taps(B.Fire, 2));
    t = plan.at(id, t + sec(0.5), sec(0.5), { moveX: 1, buttons: B.Fire });
    t = plan.at(id, t, sec(0.5), { moveX: -1, buttons: B.Fire | B.Walk });
    t = plan.tap(id, t + sec(0.3), { buttons: B.Reload });
    plan.at(id, t + sec(2.6), sec(6.5), { buttons: B.Fire });
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const SCATTERGUN: Script = {
  name: "gun-scattergun",
  about: "the Scattergun on the 6 m lane: held fire, taps, a shell reload interrupted by the trigger, a full one, running and walking, emptied",
  ticks: sec(18.5),
  build(start) {
    const { sim, id, plan } = gunner(start, 102, "scattergun", 8.5);
    let t = plan.at(id, 1, sec(2), { buttons: B.Fire });
    t = plan.at(id, t + sec(0.5), sec(2), taps(B.Fire, 8));
    t = plan.tap(id, t + sec(0.3), { buttons: B.Reload });
    // The first shell goes in 0.75 s after R; a fresh press with it in the tube fires.
    t = plan.at(id, t + sec(0.9), sec(0.1), { buttons: B.Fire });
    t = plan.tap(id, t + sec(0.5), { buttons: B.Reload });
    t = plan.at(id, t + sec(4), sec(0.6), { moveY: -1, buttons: B.Fire });
    t = plan.at(id, t, sec(1.2), { moveY: 1, buttons: B.Fire | B.Walk });
    plan.at(id, t + sec(0.3), sec(6.5), { buttons: B.Fire });
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const LONGSHOT: Script = {
  name: "gun-longshot",
  about: "the Longshot on the 10 m lane: both scope levels and off, a scoped kill, taps faster than the bolt, a reload, running and walking, emptied",
  ticks: sec(19),
  build(start) {
    const { sim, id, plan } = gunner(start, 103, "longshot");
    let t = 1;
    for (let i = 0; i < 4; i++) t = plan.tap(id, t + sec(0.25), { buttons: B.Alt });
    t = plan.tap(id, t + sec(0.3), { buttons: B.Fire });
    t = plan.at(id, t + sec(0.2), sec(4), taps(B.Fire, 12, 3));
    t = plan.tap(id, t + sec(0.2), { buttons: B.Reload });
    t = plan.at(id, t + sec(3.6), sec(1.6), taps(B.Fire, 6, 3, { moveY: 1 }));
    t = plan.at(id, t, sec(1.6), taps(B.Fire, 6, 3, { moveY: -1, buttons: B.Walk }));
    plan.at(id, t + sec(0.2), sec(6), taps(B.Fire, 10, 5));
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const SIDEARM: Script = {
  name: "gun-sidearm",
  about: "the Sidearm on the 10 m lane: a held trigger (one round), taps faster than its cycle, a reload, running and walking, emptied",
  ticks: sec(11),
  build(start) {
    const { sim, id, plan } = gunner(start, 104, null);
    let t = plan.at(id, 1, sec(1), { buttons: B.Fire });
    t = plan.at(id, t + sec(0.3), sec(1), taps(B.Fire, 4, 2));
    t = plan.tap(id, t + sec(0.3), { buttons: B.Reload });
    t = plan.at(id, t + sec(2), sec(0.8), taps(B.Fire, 5, 2, { moveX: 1 }));
    t = plan.at(id, t, sec(0.8), taps(B.Fire, 5, 2, { moveX: -1, buttons: B.Walk }));
    plan.at(id, t + sec(0.3), sec(4), taps(B.Fire, 8, 4));
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const KNIFE: Script = {
  name: "knife",
  about: "the knife: slashes and stabs on the 6 m lane's dummy (down and up), out of its arc, and on the west wall",
  ticks: sec(16),
  build(start) {
    const { sim, id, plan } = gunner(start, 105, "carbine", 8.5, 8.5);
    let t = plan.tap(id, 1, { slot: 2 });
    t = plan.at(id, t + sec(0.4), sec(1.3), { buttons: B.Fire });
    t = plan.at(id, t + sec(3.2), sec(1.6), { buttons: B.Alt });
    t = plan.at(id, t + sec(0.3), sec(0.8), { aimAngle: Math.PI, buttons: B.Fire });
    t = plan.at(id, t, sec(2.5), { aimAngle: Math.PI, moveX: -1 });
    t = plan.at(id, t, sec(1.2), { aimAngle: Math.PI, buttons: B.Fire });
    t = plan.at(id, t + sec(0.2), sec(1.2), { aimAngle: Math.PI, buttons: B.Alt });
    plan.at(id, t, sec(1), { aimAngle: Math.PI * 0.75, buttons: B.Fire });
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const DUMMIES: Script = {
  name: "dummies",
  about: "a dummy hit, healed after 2.5 s alone, knocked down, shot while down (rounds pass), standing up after 3 s",
  ticks: sec(12),
  build(start) {
    const { sim, id, plan } = gunner(start, 106, null, 8.5);
    let t = plan.at(id, 1, sec(0.6), taps(B.Fire, 16, 8));
    t = plan.tap(id, t + sec(3), { buttons: B.Fire });
    t = plan.at(id, t + sec(0.5), sec(2.5), taps(B.Fire, 12, 6));
    plan.at(id, t + sec(1.8), sec(2.5), taps(B.Fire, 16, 8));
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const GUN_SCRIPTS: readonly Script[] = [CARBINE, SCATTERGUN, LONGSHOT, SIDEARM, KNIFE, DUMMIES];
