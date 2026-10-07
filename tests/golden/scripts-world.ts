/**
 * Golden scripts on the range for the soldiers' rules (foundation §5.1):
 * switching (keys, the wheel on consecutive ticks, Q, the grenade cycle, G,
 * E: pickups, swaps, a rack refilling), respawns (timed, Space, a bot; a
 * leave and a reset), counted ammo, and friendly fire both ways.
 */
import { GOLDEN_RANGE } from "./maps";
import { BUTTON as B, Plan, rules, sec, taps, toward } from "./plan";
import type { Script } from "./recorder";

const NORTH = -Math.PI / 2;
const SOUTH = Math.PI / 2;

export const SWITCHING: Script = {
  name: "switching",
  about: "keys 1-4, the grenade cycle, wheel impulses on consecutive ticks, Q, the flashlight, G twice, E on loose guns and a rack (swaps), the rack refilling",
  ticks: sec(28),
  build(start) {
    const sim = start(GOLDEN_RANGE, { seed: 201, rules: rules() });
    const s = sim.addSoldier({ name: "switcher", team: 0, x: 3.6, y: 14.5, aim: NORTH, primary: "carbine" });
    const id = s.id;
    const plan = new Plan().rest(id, { aimAngle: NORTH, aimDist: 3 });
    let t = plan.tap(id, 1, { slot: 1 });
    for (const slot of [2, 3, 3, 3, 3, 0] as const) t = plan.tap(id, t + sec(0.6), { slot });
    t = plan.tap(id, t + sec(1), { buttons: B.Next });
    t = plan.tap(id, t, { buttons: B.Next });
    t = plan.tap(id, t + sec(0.5), { buttons: B.Prev });
    t = plan.tap(id, t + sec(0.5), { buttons: B.Last });
    t = plan.tap(id, t + sec(0.5), { buttons: B.Last });
    for (let i = 0; i < 3; i++) t = plan.tap(id, t + (i === 0 ? sec(0.5) : 0), { buttons: B.Next });
    t = plan.tap(id, t + sec(0.5), { buttons: B.Flashlight });
    t = plan.tap(id, t + sec(0.3), { buttons: B.Flashlight });
    // G: the carbine, then the sidearm, then the knife fly north (everything carried can be dropped: sim/drop-hand.ts).
    for (let i = 0; i < 3; i++) t = plan.tap(id, t + sec(i === 0 ? 1 : 0.6), { buttons: B.Drop });
    // E at the rack (its Longshot into the empty primary slot; the rack is empty for 10 s).
    const rackTaken = plan.tap(id, t + sec(0.6), { buttons: B.Use, aimAngle: Math.PI });
    // To the guns: E the sidearm, E the carbine for the Longshot (a swap); back to the rack.
    t = plan.at(id, rackTaken + sec(1.2), sec(0.8), { moveY: -1, buttons: B.Walk });
    t = plan.tap(id, t + sec(0.3), { buttons: B.Use });
    t = plan.tap(id, t + sec(0.5), { buttons: B.Use });
    plan.at(id, t + sec(0.3), sec(0.8), { moveY: 1, buttons: B.Walk });
    // The rack has refilled: E takes its fresh Longshot for the carbine; E with nothing in reach does nothing.
    t = plan.tap(id, rackTaken + sec(10.5), { buttons: B.Use, aimAngle: Math.PI });
    t = plan.at(id, t + sec(1.5), sec(0.6), { moveX: 1 });
    plan.tap(id, t + sec(0.5), { buttons: B.Use });
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const RESPAWNS: Script = {
  name: "respawns",
  about: "a scoped Longshot kills two players and a bot (AI off): a timed respawn, Space too early then in time, the bot's, spawn points taken; a bot leaves; a reset",
  ticks: sec(16),
  build(start) {
    const sim = start(GOLDEN_RANGE, { seed: 202, rules: rules({ botsAi: false }) });
    const h1 = sim.addSoldier({ name: "h1", team: 0, x: 20.5, y: 5.5, aim: 0 });
    const h2 = sim.addSoldier({ name: "h2", team: 0, x: 20.5, y: 9.5, aim: 0, primary: "scattergun" });
    const bot = sim.addSoldier({ name: "bot", team: 0, isBot: true, x: 20.5, y: 7.5, aim: 0, primary: "longshot" });
    const k = sim.addSoldier({ name: "sniper", team: 1, x: 32.5, y: 7.5, aim: Math.PI, primary: "longshot" });
    const at = (v: { x: number; y: number }) => toward(k.x, k.y, v.x, v.y);
    const plan = new Plan().rest(h1.id, { aimAngle: 0 }).rest(h2.id, { aimAngle: 0 }).rest(k.id, { aimAngle: at(h1), aimDist: 12 });
    plan.tap(k.id, 1, { buttons: B.Alt });
    plan.tap(k.id, sec(0.4), { buttons: B.Fire, aimAngle: at(h1) });
    plan.at(k.id, sec(1), sec(1.5), { aimAngle: at(h2) });
    plan.tap(k.id, sec(2.5), { buttons: B.Fire, aimAngle: at(h2) });
    plan.at(k.id, sec(2.6), sec(2.5), { aimAngle: at(bot) });
    plan.tap(k.id, sec(4.2), { buttons: B.Fire, aimAngle: at(bot) });
    // h2 presses Space too early (under MIN_DEAD_TIME), then in time.
    plan.tap(h2.id, sec(2.7), { buttons: B.Respawn });
    plan.tap(h2.id, sec(3.3), { buttons: B.Respawn });
    return {
      sim,
      commands: (t) => {
        if (t === sec(10)) sim.removeSoldier(bot.id);
        if (t === sec(13)) sim.reset();
        return plan.commands(t);
      },
    };
  },
};

export const COUNTED_AMMO: Script = {
  name: "counted-ammo",
  about: "infinite ammo off: a Carbine emptied to the last reserve round (dry fire held and pressed, R with nothing left), the sidearm's reserve; each grenade kind thrown once, then none",
  ticks: sec(29),
  build(start) {
    const sim = start(GOLDEN_RANGE, { seed: 203, rules: rules({ infiniteAmmo: false }) });
    const c = sim.addSoldier({ name: "rifleman", team: 0, x: 3.5, y: 3.5, aim: 0, primary: "carbine" });
    const g = sim.addSoldier({ name: "grenadier", team: 0, x: 3.5, y: 11.5, aim: 0, primary: "carbine" });
    const plan = new Plan().rest(c.id, { aimAngle: 0, aimDist: 10 }).rest(g.id, { aimAngle: 0, aimDist: 7 });
    let t = plan.at(c.id, 1, sec(21.5), { buttons: B.Fire });
    t = plan.at(c.id, t + sec(0.3), sec(0.5), taps(B.Fire, 8, 2));
    t = plan.tap(c.id, t + sec(0.2), { buttons: B.Reload });
    t = plan.tap(c.id, t + sec(0.3), { slot: 1 });
    t = plan.at(c.id, t + sec(0.6), sec(1), taps(B.Fire, 10, 5));
    plan.tap(c.id, t + sec(0.2), { buttons: B.Reload });
    // Grenades: HE, then flash (next when a kind runs out), then smoke, then none: back to the carbine; 4 does nothing.
    let u = plan.tap(g.id, sec(0.5), { slot: 3 });
    for (let i = 0; i < 3; i++) {
      // Hold Fire (the pin), let go (the throw, on the release tick, at this aim).
      const aimAngle = 0.25 * (i - 1);
      u = plan.at(g.id, u + sec(0.8), sec(0.4), (k) => ({ aimAngle, buttons: k < sec(0.3) ? B.Fire : 0 }));
    }
    plan.tap(g.id, u + sec(1.5), { slot: 3 });
    return { sim, commands: (k) => plan.commands(k) };
  },
};

export const FRIENDLY_FIRE: Script = {
  name: "friendly-fire",
  about: "friendly fire off (rounds, a blade and an HE pass a teammate; the thrower is hurt), then on (they hurt, a teamkill scores nothing); enemy fire both ways",
  ticks: sec(16),
  build(start) {
    const sim = start(GOLDEN_RANGE, { seed: 204, rules: rules() });
    const a = sim.addSoldier({ name: "a", team: 0, x: 3.5, y: 5.5, aim: 0 });
    const mate = sim.addSoldier({ name: "mate", team: 0, x: 7.5, y: 5.5, aim: 0 });
    const foe = sim.addSoldier({ name: "foe", team: 1, x: 16.5, y: 5.5, aim: Math.PI, primary: "scattergun" });
    const plan = new Plan().rest(a.id, { aimAngle: 0, aimDist: 12 }).rest(mate.id, { aimAngle: 0 }).rest(foe.id, { aimAngle: Math.PI, aimDist: 12 });
    /** Pin, then let go at `aimDist` (the throw is on the release tick). */
    const lob = (from: number, aimDist: number) => plan.at(a.id, from, sec(0.4), (k) => ({ aimDist, buttons: k < sec(0.3) ? B.Fire : 0 }));
    // Off: a burst through the mate at the foe; the foe's pellets answer (they hit the mate, an enemy of theirs).
    plan.at(a.id, sec(0.2), sec(0.6), { buttons: B.Fire });
    plan.tap(foe.id, sec(1), { buttons: B.Fire, aimAngle: Math.PI + 0.02 });
    // Up to the mate with the knife: slashes pass it. An HE at a's feet hurts a, not the mate.
    plan.tap(a.id, sec(1.5), { slot: 2 });
    plan.at(a.id, sec(1.7), sec(0.6), { moveX: 1 });
    plan.at(a.id, sec(2.5), sec(0.5), { buttons: B.Fire });
    plan.tap(a.id, sec(3.1), { slot: 3 });
    lob(sec(3.7), 0.5);
    // On (at 6 s): the knife hurts the mate, an HE kills both (a teamkill and a suicide score nothing), both respawn;
    // then a (at its spawn, 2.5, 10.5) and the foe trade fire.
    plan.tap(a.id, sec(6.2), { slot: 2 });
    plan.at(a.id, sec(6.6), sec(0.5), { buttons: B.Fire });
    plan.tap(a.id, sec(7.4), { slot: 3 });
    lob(sec(8), 0.8);
    const back = toward(2.5, 10.5, foe.x, foe.y);
    plan.at(a.id, sec(13.4), sec(1.2), { aimAngle: back, buttons: B.Fire });
    plan.at(foe.id, sec(13.2), sec(1.5), { aimAngle: toward(foe.x, foe.y, 2.5, 10.5), buttons: B.Fire });
    return {
      sim,
      commands: (t) => {
        if (t === sec(6)) sim.dispatch({ type: "setRules", rules: { friendlyFire: true } });
        return plan.commands(t);
      },
    };
  },
};

export const WORLD_SCRIPTS: readonly Script[] = [SWITCHING, RESPAWNS, COUNTED_AMMO, FRIENDLY_FIRE];
