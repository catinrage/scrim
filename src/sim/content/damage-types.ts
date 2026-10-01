/**
 * The kinds of damage (docs/design/foundation.md §3.4, F2). Today's blows are
 * bullets and pellets (the guns), melee (the knife) and explosive (HE); the
 * rest are for what the roadmap brings: fire (Molotov, flamethrower, burning),
 * gas, a laser, a vehicle's crush, a fall, bleeding's own pulses.
 * APPEND-ONLY: a new type goes at the end.
 */
import type { DamageTypeDef } from "../damage/types";

export const DAMAGE_TYPE_DEFS: readonly DamageTypeDef[] = [
  { id: "bullet", armour: true, blood: true },
  { id: "pellet", armour: true, blood: true },
  { id: "explosive", armour: true, blood: true },
  { id: "fire", armour: false, blood: false },
  { id: "gas", armour: false, blood: false },
  { id: "melee", armour: true, blood: true },
  { id: "laser", armour: true, blood: false },
  { id: "crush", armour: false, blood: true },
  { id: "fall", armour: false, blood: false },
  { id: "bleed", armour: false, blood: false },
  // appended (Phase 4: melee) A long blade's cut or a chain's teeth: kevlar takes its share, and the wound bleeds —
  // 0.02 stacks of bleeding a point (a machete's slash, 55, about one stack: 1.5 a second for 10 s).
  { id: "blade", armour: true, blood: true, status: { id: "bleeding", perDamage: 0.02, chance: 1 } },
  // appended (Phase 4: the taser) A current through the body (a taser's probes, its drive stun): kevlar does not stop
  // it, and it draws no blood. The stun itself is the taser's own dose (sim/damage/stun.ts).
  { id: "shock", armour: false, blood: false },
  // appended (the freeze grenade, content/cryo.ts) Cold: frostbite under a shell of ice (the `frozen` status's own
  // pulses) — no kevlar keeps it out, and it draws no blood.
  { id: "cold", armour: false, blood: false },
];
