/**
 * Scrim Engine public surface (`M4.4` / `D9`):
 *
 * Game-agnostic core subsystems: deterministic maths & RNG, event emitter, registries, per-match
 * `ContentSet` & `GamePackage` composition, content validation, pure leaf code registries, map
 * parser, authoritative `Sim`, WebGL2 `Renderer` & render contracts, delta netcode, replay tape
 * I/O, and authoritative `MatchServer`.
 *
 * Dependency rule (enforced in CI by `tests/conventions.test.ts`):
 * `src/engine/` NEVER imports from `src/kits/`, `src/games/`, `src/maps/`, `src/custom-games/`,
 * `src/client/`, or `src/ui/`.
 */

// Pure deterministic core
export { Emitter, type EventStamp } from "../core/events";
export { clamp, damp, lerp, smoothstep, type RGB } from "../core/math";
export { Rng } from "../core/rng";
export * as smath from "../core/smath";

// Data & code registries, content sets, packages, and validation
export { contentHash as hashRegistries, deepFreeze, notPlainData, Registry, TEST_PREFIX, type Def } from "../sim/registry";
export { createContentSet, defaultContentSet, resolvePackageOrder, type ContentSet, type GamePackage, type PackageContentEntries } from "../sim/content-set";
export { CORE_DAMAGE_TYPE_IDS, CORE_STATUS_IDS, validateSimContent, type ContentIssue, type ContentValidationResult, type ValidateSimContentOptions } from "../sim/content-validate";

// Leaf code registries (pluggable by kits and games)
export { brainOf, brains, registerBrain, setBrainsLoader, type BrainDef } from "../sim/brain-registry";
export { behaviourOf, behaviourOfKind, hasBehaviour, registerBehaviour, setBehavioursLoader, type ActionBehaviour, type ButtonState } from "../sim/items/behaviour-registry";
export { eachWork, hasWork, initWorks, mountIndexOf, mountsOf, registerWork, setWorksLoader, stateOf, workOf, type Fitting, type WorkBehaviour } from "../sim/build/work-registry";
export {
  addTestMode,
  DEFAULT_MODE,
  modeById,
  modeOf,
  modes,
  registerMode,
  removeTestMode,
  setModesLoader,
  type GameModeDef,
  type JsonValue,
  type ModeInPlay,
  type ModeOptions,
  type ModeState,
} from "../sim/teams/mode-registry";
export { addTestKind, entityKinds, kindOf, registerEntityKind, removeTestKind, setEntityKindLoader } from "../sim/world/kind-registry";

// Simulation engine & maps
export { BUTTON, idleCommand, type Command } from "../sim/command";
export type { SimContext, SimRead, SimWhole } from "../sim/context";
export type { SimEvent, SimEventMap, SimEventType } from "../sim/events";
export { GameMap } from "../sim/game-map";
export { parseMap } from "../sim/map-parser";
export type { MapData, MapDef, SpawnPoint } from "../sim/map-types";
export { DEFAULT_SEED, Sim, type CommandSet, type SimOptions } from "../sim/sim";
export type { SimRules, SimState, Soldier } from "../sim/state";
export type { AnyKindDef, Entity, EntityKindDef, EntityKindId } from "../sim/world/entity";

// WebGL2 renderer & game-agnostic render contracts
export type { CameraView, EntityDraw, FrameView, LightView, ParticleBatch, PostParams } from "../render/frame";
export { attachModelAtlasTarget, getActiveMaterials, getActiveModels, getModelAtlasVersion, notifyModelAtlasTargets, registerModelAtlasProvider, type ModelAtlasProvider, type ModelAtlasTarget } from "../render/model-source";
export { ANIM, DETAIL, FINISH, PART_FLAG, SHAPE, type MaterialDef, type ModelDef, type PartDef, type Point3, type Turn, type WeaponGeometry } from "../render/model-types";
export { Renderer, type ContextRecoveryHooks, type RendererOptions } from "../render/renderer";
export { BONE_THIN, CAMO, getPaletteRows, HEAD, PACK, registerPaletteProvider, TORSO, type PaletteRow, type Rgb, type SkinLook } from "../render/skin-codes";
export { BOX_ASPECT, playBoxScissor } from "../render/view-box";

// Networking, replays, and server authority
export { applyPatch, diffInto, plainOf, shadowOf, type PatchNode, type Shadow, type StatePatch } from "../net/delta";
export { PROTOCOL } from "../net/protocol";
export { MatchServer } from "../server/match-server";
export { decodeTape, encodeTape, type Tape, type TapeMeta } from "../replay/tape";
