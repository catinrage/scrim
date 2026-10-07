/**
 * The suits an armour dresses the body in (an armour look's `suit`): kits of the soldier shader's palette, as a team's
 * skins are (client/rig/skins.ts), each one row after the teams' and the actors' (client/looks/team-looks.ts
 * `suitRow`). Worn, a suit takes the place of the team's kit — its cloth on the limbs and the torso, its weave, its
 * gloves and boots, its bulk — while the team's colour stays the side's: it shows where the suit's shoulders take a
 * patch (`patch`) and on the armour's own livery. Its head is the armour's (a suit's armour hoods the head: its
 * helmet or hood), so its headgear is never drawn; the face under it is the suit's.
 *
 * APPEND ONLY (the palette's rows follow this order).
 */
import { Registry } from "../../../sim/registry";
import { CAMO, HEAD, PACK, TORSO, type Rgb, type SkinLook } from "../../rig/skins";

/** A suit: its kit, by its id. */
export interface SuitLook {
  readonly id: string;
  readonly skin: SkinLook;
}

/** What every suit's kit shares: no pack, sleeves down, no knee pads, boots, the headgear hidden under the armour's hood. */
const BASE = { head: HEAD.Helmet, torso: TORSO.Suit, pack: PACK.None, rolled: false, knees: false, camoA: [0, 0, 0] as Rgb, camoB: [0, 0, 0] as Rgb } as const;

const suit = (id: string, name: string, note: string, kit: Omit<SkinLook, "id" | "name" | "note" | keyof typeof BASE> & Partial<Pick<SkinLook, "knees">>): SuitLook => ({ id, skin: { ...BASE, ...kit, id, name, note } });

export const SUIT_LOOKS: readonly SuitLook[] = [
  // The stealth suit: a close charcoal skin of fine hexagonal weave, matte black gloves and soft boots, a smooth hood
  // over the face; the team's colour a thin piping at the shoulders.
  suit("suit-stealth", "Stealth suit", "Charcoal hex weave, a smooth hood", {
    camo: CAMO.Hex,
    legCamo: CAMO.Hex,
    torsoSize: [0.16, 0.245, 0.275],
    cloth: [0.034, 0.038, 0.044],
    pants: [0.03, 0.033, 0.039],
    vest: [0.022, 0.024, 0.028],
    strap: [0.05, 0.055, 0.06],
    boot: [0.018, 0.019, 0.021],
    glove: [0.016, 0.017, 0.019],
    packColor: [0.03, 0.033, 0.039],
    face: [0.02, 0.022, 0.026],
    gear: [0.02, 0.022, 0.026],
    neck: [0.026, 0.029, 0.034],
    patch: 0.12,
    soft: true,
  }),
  // The ghillie's base: a drab field suit under the strips (where they part, at the forearms and the shins), its face
  // painted the same.
  suit("suit-ghillie", "Ghillie suit", "Drab under jute and leaf", {
    camo: CAMO.None,
    legCamo: CAMO.None,
    torsoSize: [0.18, 0.27, 0.29],
    cloth: [0.12, 0.11, 0.075],
    pants: [0.11, 0.1, 0.07],
    vest: [0.09, 0.085, 0.06],
    strap: [0.07, 0.065, 0.045],
    boot: [0.06, 0.05, 0.035],
    glove: [0.09, 0.08, 0.055],
    packColor: [0.1, 0.09, 0.06],
    face: [0.11, 0.1, 0.065],
    gear: [0.11, 0.1, 0.065],
    neck: [0.1, 0.09, 0.06],
    patch: 0,
  }),
  // The bomb suit: olive canvas over thick padding, quilted all over; heavy gloves; puffed out by `bulk`.
  suit("suit-eod", "Bomb suit", "Quilted olive padding, heavy gloves", {
    camo: CAMO.Quilt,
    legCamo: CAMO.Quilt,
    torsoSize: [0.21, 0.3, 0.3],
    cloth: [0.16, 0.17, 0.1],
    pants: [0.15, 0.16, 0.095],
    vest: [0.11, 0.12, 0.07],
    strap: [0.05, 0.05, 0.04],
    boot: [0.05, 0.048, 0.042],
    glove: [0.07, 0.075, 0.045],
    packColor: [0.14, 0.15, 0.09],
    face: [0.1, 0.11, 0.065],
    gear: [0.1, 0.11, 0.065],
    neck: [0.13, 0.14, 0.085],
    patch: 0.5,
    bulk: 1.38,
  }),
  // Riot gear's uniform: dark navy fatigues, black gloves and boots, under its pads and guards.
  suit("suit-riot", "Riot gear", "Dark navy fatigues", {
    camo: CAMO.None,
    legCamo: CAMO.None,
    torsoSize: [0.18, 0.27, 0.285],
    cloth: [0.022, 0.028, 0.048],
    pants: [0.02, 0.025, 0.042],
    vest: [0.018, 0.021, 0.032],
    strap: [0.03, 0.033, 0.04],
    boot: [0.014, 0.014, 0.016],
    glove: [0.016, 0.016, 0.018],
    packColor: [0.02, 0.025, 0.042],
    face: [0.015, 0.016, 0.02],
    gear: [0.015, 0.016, 0.02],
    neck: [0.02, 0.024, 0.04],
    patch: 0.6,
  }),
  // Under a juggernaut's plates: a heavy black undersuit, padded at the joints.
  suit("suit-juggernaut", "Juggernaut", "A padded black undersuit", {
    camo: CAMO.Quilt,
    legCamo: CAMO.Quilt,
    torsoSize: [0.2, 0.29, 0.3],
    cloth: [0.026, 0.026, 0.028],
    pants: [0.024, 0.024, 0.026],
    vest: [0.02, 0.02, 0.022],
    strap: [0.035, 0.035, 0.038],
    boot: [0.02, 0.02, 0.022],
    glove: [0.024, 0.024, 0.026],
    packColor: [0.026, 0.026, 0.028],
    face: [0.02, 0.02, 0.022],
    gear: [0.02, 0.02, 0.022],
    neck: [0.024, 0.024, 0.026],
    patch: 0,
    bulk: 1.16,
  }),
];

export const SUITS = new Registry<SuitLook>("suit look").add(...SUIT_LOOKS);
