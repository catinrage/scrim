/**
 * Golden scripts with bots thinking: the 90 s 3 v 3 on Dust Yard, and a
 * flashbang on two bots (panic, spray, recovery).
 */
import { DUST_YARD } from "./maps";
import { BUTTON as B, Plan, rules, sec, toward } from "./plan";
import type { Script } from "./recorder";

/**
 * Two bots (AI on, lights on as at night) fighting a player in god mode in
 * Dust Yard's courtyard; he throws a flashbang at their feet: both are
 * blinded past the limit and panic (with this seed one sprays blind, one
 * does not), turn away and stagger back, recover dazed, search, and fight
 * again.
 */
export const FLASH_BOTS: Script = {
  name: "flash-bots",
  about: "a flashbang at the feet of two bots fighting a player in god mode: panic, spray, staggering back, recovery, the fight again",
  ticks: sec(10),
  build(start) {
    const sim = start(DUST_YARD, { seed: 0xf1a7, rules: rules({ godMode: true, botFlashlights: true }) });
    const h = sim.addSoldier({ name: "player", team: 0, x: 26.5, y: 19.5, aim: 0 });
    const b1 = sim.addSoldier({ name: "b1", team: 1, isBot: true, x: 34.5, y: 22.5, aim: toward(34.5, 22.5, 26.5, 19.5) });
    const b2 = sim.addSoldier({ name: "b2", team: 1, isBot: true, x: 35.5, y: 20.5, aim: toward(35.5, 20.5, 26.5, 19.5) });
    const at = toward(26.5, 19.5, (b1.x + b2.x) / 2, (b1.y + b2.y) / 2);
    const plan = new Plan().rest(h.id, { aimAngle: at, aimDist: 6.5 });
    plan.tap(h.id, 1, { slot: 3 });
    plan.tap(h.id, sec(0.3), { slot: 3 });
    plan.at(h.id, sec(0.8), sec(0.4), (k) => ({ buttons: k < sec(0.3) ? B.Fire : 0 }));
    return { sim, commands: (t) => plan.commands(t) };
  },
};

const GUNS = ["carbine", "scattergun", "longshot"] as const;

/** 90 s of three bots a side on Dust Yard, AI on: patrols, fights, deaths, respawns — nobody given a command. */
export const FIGHT: Script = {
  name: "fight",
  about: "a 90 s 3 v 3 bot fight on Dust Yard, AI on (seed 0xd057)",
  ticks: sec(90),
  build(start) {
    const sim = start(DUST_YARD, { seed: 0xd057, rules: rules() });
    for (let i = 0; i < 3; i++) {
      sim.addSoldier({ name: `a${i}`, team: 0, isBot: true, primary: GUNS[i % 3]! });
      sim.addSoldier({ name: `b${i}`, team: 1, isBot: true, primary: GUNS[(i + 1) % 3]! });
    }
    const none = new Map();
    return { sim, commands: () => none };
  },
};
