/**
 * Entity shader registry. Each track owns its own list file (a new entity
 * look = a new entity-*.ts exporting a fragment shader built on
 * ENTITY_PRELUDE, plus one line in that track's list); this file only merges
 * them and should not need to change. The renderer builds a program for every
 * entry; systems draw by id. Ids must be unique across tracks
 * (tests/registries.test.ts).
 */
import { ENTITY_VS } from "./entity-common";
import { BODY_LIGHT_FS } from "./body-light";
import { MODEL_CUSTOM_FS, MODEL_CUSTOM_SURFACE_FS, MODEL_FS, MODEL_PAGED_FS, MODEL_PAGED_SURFACE_FS, MODEL_SURFACE_FS } from "./entity-model";
import { SOLDIER_CUSTOM_FS, SOLDIER_CUSTOM_PASS_FS, SOLDIER_PASS_FS, SOLDIER_WHOLE_FS } from "./entity-soldier";
import { EFFECTS_ENTITY_SHADERS } from "./entities-effects";
import { LOOKS_ENTITY_SHADERS } from "./entities-looks";
import { PORTAL_ENTITY_SHADERS } from "./entities-portal";
import { SOLDIER_ENTITY_SHADERS } from "./entities-soldier";
import { WORLD_ENTITY_SHADERS } from "./entities-world";
import { DRONE_ENTITY_SHADERS } from "./entities-drone";
import { BUILDING_ENTITY_SHADERS } from "./entities-buildings";
import { CTF_ENTITY_SHADERS } from "./entities-ctf";

export const ENTITY_SHADERS = {
  ...WORLD_ENTITY_SHADERS,
  ...SOLDIER_ENTITY_SHADERS,
  ...EFFECTS_ENTITY_SHADERS,
  ...LOOKS_ENTITY_SHADERS,
  ...PORTAL_ENTITY_SHADERS,
  ...DRONE_ENTITY_SHADERS,
  ...BUILDING_ENTITY_SHADERS,
  ...CTF_ENTITY_SHADERS,
} as const;

export type EntityShaderId = keyof typeof ENTITY_SHADERS;

/**
 * Entity looks drawn in passes (render/body-scratch.ts): the passes before the look's own, each handing the body's
 * surface on to the next through the body scratch (load performance: the whole soldier in one program took minutes
 * to compile on Windows). The look's own program is the last pass: for these, the bodies' lighting (body-light.ts).
 * A pass two looks share (the same source: a legacy look's soldier and the soldier, all but the pass that draws what
 * is carried) is built once (render/renderer-programs.ts).
 */
export const ENTITY_PRE_PASSES: Readonly<Partial<Record<EntityShaderId, readonly string[]>>> = {
  soldier: SOLDIER_PASS_FS,
  "soldier-custom": SOLDIER_CUSTOM_PASS_FS,
  model: [MODEL_SURFACE_FS],
  "model-custom": [MODEL_CUSTOM_SURFACE_FS],
  "model-paged": [MODEL_PAGED_SURFACE_FS],
};

/**
 * The looks drawn in passes on FXC's backend (ENTITY_PRE_PASSES: FXC's time grows nearly with the square of a
 * program's size) drawn by one program on every other backend (render/backend.ts), where compiling takes a fraction
 * of a second whatever the size: the whole soldier and the whole model, each lighting itself — no scratch passes on
 * the GPU, and the picture exactly as before the passes.
 */
export const UNIFIED_ENTITY_SHADERS: Readonly<Partial<Record<EntityShaderId, string>>> = {
  soldier: SOLDIER_WHOLE_FS,
  "soldier-custom": SOLDIER_CUSTOM_FS,
  model: MODEL_FS,
  "model-custom": MODEL_CUSTOM_FS,
  "model-paged": MODEL_PAGED_FS,
};

/**
 * Programs several looks share (the same source): built once, under this label (render/renderer-programs.ts). The
 * bodies' lighting pass is the soldier's and the model's own program (FXC's backend).
 */
export const SHARED_ENTITY_PROGRAMS: ReadonlyMap<string, string> = new Map([[BODY_LIGHT_FS, "body-light"]]);

/**
 * Entity looks built only when first drawn, never pre-warmed in the background (render/renderer-programs.ts): the
 * programs with the model atlas's custom parts, which no shipped item is drawn with, and the one for a model of
 * more than a page of the atlas, which no shipped model is yet (client/looks/model-custom.ts). The day one ships,
 * take `model-paged` out of this list: its first sight would wait for the program.
 */
export const ON_DEMAND_ENTITY_SHADERS: ReadonlySet<string> = new Set<EntityShaderId>(["soldier-custom", "model-custom", "model-paged"]);

/**
 * The cosmetic looks (render/renderer-programs.ts, defect E2), each with the player's words for what it draws: if
 * one's program fails to build or to draw, what it draws is left out and the game goes on — with a line in the
 * console and the boot report, and a notice on screen that names it (ui/skipped-notice.ts).
 *
 * Every look not listed here is **required**: its absence would hide gameplay information from the player — a
 * soldier, a weapon, vehicle, mine, deployable or drone (the models), a grenade or shell in flight, fire, a frozen
 * body, a portal, a trunk or a pole that blocks the way and the line of fire, a drum, a rack. If such a look's
 * program fails (with its weather-free copy, and on FXC's backend its passes), the game stops on the error screen. A
 * new look is required unless it is listed here.
 */
export const COSMETIC_ENTITY_SHADERS: ReadonlyMap<string, string> = new Map<EntityShaderId, string>([
  // On the roofs and over the arcades: nothing stands behind them, nothing is hidden without them.
  ["roof-prop", "roof domes and vents"],
  ["awning", "awnings"],
  ["roof-layer", "the roofs over covered ground"],
  // A tent's cloth: its frame, and whoever stands under it, are drawn without it.
  ["tent", "tents' canvas"],
  // A flag's cloth: its pole and stand are models, and its marker and the HUD say where it is and whose.
  ["flag-cloth", "flags' cloth"],
  // A body's shadow and a pool still spreading (the pool's mark stays in the decal map, cosmetic too).
  ["soldier-shadow", "soldiers' shadows"],
  ["light-shadow", "soldiers' shadows from a light"],
  ["pool", "spreading blood pools"],
  // The legacy looks: no shipped item is drawn with them (ON_DEMAND_ENTITY_SHADERS).
  ["soldier-custom", "the legacy weapon looks"],
  ["model-custom", "the legacy weapon looks"],
  // A model of more than a page of the atlas: no shipped model is one (ON_DEMAND_ENTITY_SHADERS). The day one ships
  // it shows gameplay information: take this line out with the other.
  ["model-paged", "models of more than 64 parts"],
]);

export { ENTITY_VS };
