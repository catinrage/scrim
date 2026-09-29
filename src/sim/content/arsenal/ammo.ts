/**
 * The Phase 3 arsenal's calibers (docs/ROADMAP.md), beside today's four in
 * ../ammo.ts. Penetration is 0..1 against armour classes (F2): a pistol 0.1,
 * an AK 0.35, an RPG 0.9. The aim punch per point of damage (sim/punch.ts):
 * a handgun's or an SMG's round 0.045°, a rifle's 0.07°, a sniper's 0.08°.
 * APPEND ONLY.
 */
import type { AmmoDef } from "../../items/types";
import { punchDeg } from "../../punch";

/** A handgun's or an SMG's round, a rifle's, a sniper's: the aim punch per point of damage. */
const HANDGUN = punchDeg(0.045);
const RIFLE = punchDeg(0.07);
const SNIPER = punchDeg(0.08);

export const ARSENAL_AMMO: readonly AmmoDef[] = [
  { id: "45acp", name: ".45 ACP", penetration: 0.12, punch: HANDGUN },
  { id: "357sig", name: ".357 SIG", penetration: 0.18, punch: HANDGUN },
  { id: "57", name: "5.7 × 28 mm", penetration: 0.35, punch: HANDGUN },
  { id: "46", name: "4.6 × 30 mm", penetration: 0.32, punch: HANDGUN },
  { id: "50ae", name: ".50 Action Express", penetration: 0.45, punch: HANDGUN },
  { id: "44mag", name: ".44 Magnum", penetration: 0.4, punch: HANDGUN },
  { id: "762x39", name: "7.62 × 39 mm", penetration: 0.35, punch: RIFLE },
  { id: "762x51", name: "7.62 × 51 mm NATO", penetration: 0.45, punch: SNIPER },
  { id: "308", name: ".308 Winchester", penetration: 0.5, punch: SNIPER },
];
