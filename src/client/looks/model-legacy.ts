/**
 * Today's five weapons and three grenades as models of one custom part each
 * (P7b.1): the hand-written GLSL of render/glsl/entity-weapon.ts
 * (drawCarbine … drawGrenade), drawn through the atlas and the model loop
 * pixel for pixel as before. Their custom numbers are the old weapon kinds
 * (CUSTOM_PART in model-custom.ts). A port to plain parts is a separate
 * model (model-guns.ts, model-grenades.ts); an item keeps its legacy model wherever the
 * port looks worse (its look's `model`, client/looks item-looks-*.ts).
 */
import { LEGACY_ANCHORS } from "./anchors-legacy";
import type { WeaponId } from "../../sim/types";
import { custom, P } from "./model-parts";
import type { HeldMag, ModelDef } from "./model-types";

/** The old shader's colours, as float32 products (W_TAN * 0.7, W_BLACK), so the held magazine is the same to the bit. */
const f32 = Math.fround;
const TAN_MAG: HeldMag["color"] = [f32(f32(0.4) * f32(0.7)), f32(f32(0.31) * f32(0.7)), f32(f32(0.19) * f32(0.7))];
const BLACK: HeldMag["color"] = [0.03, 0.032, 0.035];

/** The old weapon kinds: the custom part numbers of the legacy looks. */
export const LEGACY_PART: Readonly<Record<WeaponId, number>> = { carbine: 1, scattergun: 2, longshot: 3, sidearm: 4, knife: 5, he: 6, flash: 7, smoke: 8 };

/**
 * A gun's extent as the old shader culled it (the weapon plane at its bore:
 * |y| ≤ 0.12, −0.45 ≤ x ≤ 0.9), with room above and below for its parts'
 * heights and pitch; the custom part keeps the old test inside.
 */
const GUN_MIN = P(-0.45, -0.12, -0.12);
const GUN_MAX = P(0.9, 0.12, 0.2);
/** A grenade in hand: the HE's sphere and lever, the canisters' capsule (±0.082 along the aim) and cap. */
const NADE_MIN = P(-0.09, -0.05, -0.05);
const NADE_MAX = P(0.09, 0.05, 0.05);

function legacyGun(id: WeaponId, mid: number, shadow: number, held: HeldMag | null): ModelDef {
  const grenade = LEGACY_PART[id] >= 6;
  const def: ModelDef = {
    id: `legacy-${id}`,
    parts: [grenade ? custom(LEGACY_PART[id], NADE_MIN, NADE_MAX) : custom(LEGACY_PART[id], GUN_MIN, GUN_MAX)],
    anchors: LEGACY_ANCHORS[id],
    rest: { roll: 0, legacy: { mid, shadow: [shadow, 0.035] } },
  };
  return held ? { ...def, held } : def;
}

/** In the old kinds' order (their rows: 1 carbine … 8 smoke, as WEAPON_KIND numbered them). */
export const LEGACY_MODELS: readonly ModelDef[] = [
  legacyGun("carbine", 0.11, 0.45, { len: 0.07, color: TAN_MAG }),
  legacyGun("scattergun", 0.15, 0.5, { len: 0.07, color: BLACK }),
  legacyGun("longshot", 0.2, 0.62, { len: 0.05, color: BLACK }),
  legacyGun("sidearm", 0.06, 0.14, { len: 0.035, color: BLACK }),
  legacyGun("knife", 0.05, 0.14, null),
  legacyGun("he", 0.05, 0.14, null),
  legacyGun("flash", 0.05, 0.14, null),
  legacyGun("smoke", 0.05, 0.14, null),
];
