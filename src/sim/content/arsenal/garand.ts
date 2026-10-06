/**
 * The M1 Garand (the owner's ask: "the old M1 Garand rifle"), on real numbers at the rifles' scale (./cs2.ts), and its
 * round. Not one of CS2's guns, so no family of the Phase 3 arsenal holds it: content/index.ts appends it to the
 * registries after everything else (an index never moves). Its look, model, icon and sounds:
 * client/looks/arsenal/garand.ts and garand-model.ts. APPEND ONLY.
 *
 * - **The round**: .30-06 Springfield (M2 ball), whose energy is the 7.62 × 51 mm NATO's within a few per cent — so
 *   its base damage is the 7.62 × 51 semi-automatics' (CS2's G3SG1 and SCAR-20: 80), with the same falloff
 *   (CS2's 0.98) and a sniper round's punch and penetration. Two body hits kill, armoured or not, out to
 *   any range it is fought at; a hit through the centre (×1.25) is 100 only at the muzzle, so it never kills alone.
 * - **The action**: semi-automatic, one round a press, 240 a minute (the auto-snipers' quarter second); open
 *   sights, no scope: its first round is near a rifle's best (base spread between the M4s' and the AK's) and the
 *   kick climbs with every quick shot — tap it.
 * - **The clip**: eight rounds in an en-bloc clip (`ReloadDef.clip`, sim/items/clip.ts), ten more in the pouches.
 *   It reloads only with a whole clip (2.2 s): the last round throws the empty clip out with its ping; a reload
 *   while rounds are left throws the part-spent clip out first, its rounds with it (Day of Defeat's).
 * - **The rifle**: 4.3 kg empty, 4.4 loaded — as heavy as the AK, so it runs at the AK's 215 units (4.58 m/s).
 */
import type { AmmoDef, ItemDef } from "../../items/types";
import { punchDeg } from "../../punch";
import { falloff, speed } from "./cs2";

/** .30-06 Springfield: a full-power rifle round, the 7.62 × 51's equal (its penetration, a sniper round's punch). */
export const AMMO_3006: AmmoDef = { id: "3006", name: ".30-06 Springfield", penetration: 0.48, punch: punchDeg(0.08) };

/** Each quick shot throws the aim a little further (a heavy rifle with no brake: a touch more than the auto-snipers'). */
const KICK = [0, 0.009, 0.016, 0.022, 0.026, 0.029, 0.031, 0.032] as const;

export const GARAND: ItemDef = {
  id: "garand",
  name: "M1 Garand",
  category: "primary",
  tags: ["rifle", "semi-auto"],
  weight: 4.4,
  runSpeed: speed(215),
  drawTime: 1.1,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: [AMMO_3006.id], magazine: 8, reserve: 80, reload: { kind: "mag", time: 2.2, clip: true } },
  fire: {
    kind: "hitscan",
    trigger: { press: "press", rpm: 240 },
    damage: 80,
    damageType: "bullet",
    pellets: 1,
    range: 100,
    falloff: falloff(0.98),
    falloffStart: 0,
    spread: { base: 0.004, moving: 0.12, perShot: 0.018, max: 0.06, recovery: 0.32 },
    recoil: [...KICK],
    recoilJitter: 0.003,
    tracerEvery: 2,
    armourPierce: 0.8,
  },
  // Aimed taps at a rifle's ranges.
  bot: { range: 24, fireRange: 65, burst: [1, 2], role: "fight" },
};

export const GARAND_ITEMS: readonly ItemDef[] = [GARAND];
export const GARAND_AMMO: readonly AmmoDef[] = [AMMO_3006];
