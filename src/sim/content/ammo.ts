/**
 * Kinds of round (docs/design/foundation.md §3.5): what a gun loads. Today
 * the type only names the round; its penetration is for the damage model's
 * armour (F2), and a launcher's round will name its projectile (F4).
 */
import type { AmmoDef } from "../items/types";

export const AMMO_DEFS: readonly AmmoDef[] = [
  { id: "556", name: "5.56 × 45 mm", penetration: 0.3 },
  { id: "12g", name: "12 gauge buckshot", penetration: 0.05 },
  { id: "338", name: ".338 Lapua Magnum", penetration: 0.6 },
  { id: "9mm", name: "9 × 19 mm", penetration: 0.1 },
];
