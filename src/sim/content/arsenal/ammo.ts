/**
 * The Phase 3 arsenal's calibers (docs/ROADMAP.md), beside today's four in
 * ../ammo.ts. Penetration is 0..1 against armour classes (F2): a pistol 0.1,
 * an AK 0.35, an RPG 0.9. APPEND ONLY.
 */
import type { AmmoDef } from "../../items/types";

export const ARSENAL_AMMO: readonly AmmoDef[] = [
  { id: "45acp", name: ".45 ACP", penetration: 0.12 },
  { id: "357sig", name: ".357 SIG", penetration: 0.18 },
  { id: "57", name: "5.7 × 28 mm", penetration: 0.35 },
  { id: "46", name: "4.6 × 30 mm", penetration: 0.32 },
  { id: "50ae", name: ".50 Action Express", penetration: 0.45 },
  { id: "44mag", name: ".44 Magnum", penetration: 0.4 },
  { id: "762x39", name: "7.62 × 39 mm", penetration: 0.35 },
  { id: "762x51", name: "7.62 × 51 mm NATO", penetration: 0.45 },
  { id: "308", name: ".308 Winchester", penetration: 0.5 },
];
