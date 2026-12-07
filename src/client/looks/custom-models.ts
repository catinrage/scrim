/**
 * Dynamic match-scoped Custom 3D Model registration & atlas upload (`data/models.json`).
 *
 * Keeps built-in `MODELS.all` and `MATERIALS.all` immutable: custom package models and materials
 * are installed via `Registry.installPackage`, layered onto the atlas tail (`setCustomModelLayer`),
 * packed via `packAtlas`, and uploaded to any attached WebGL2 `Renderer` (gracefully no-oping
 * in headless/server environments). Cleanup restores the exact base model atlas cleanly.
 */
import type { CameraView } from "../../render/frame";
import { packAtlas, type AtlasData } from "../../render/model-atlas";
import { compileCustomModels, type PackageModelsData } from "../../packages/models";
import { ACTORS } from "../../sim/content";
import { clearCustomModelIds, hasCustomModelId, installCustomModelIds } from "../../sim/custom-models";
import type { DrawLists } from "../frame-builder";
import { ACTOR_LOOKS } from "./actor-looks";
import { drawModel, placeOf } from "./model-draw";
import {
  activeMaterials,
  activeModels,
  MATERIALS,
  modelRow,
  MODELS,
  setCustomModelLayer,
  type MaterialDef,
  type ModelDef,
} from "./models";

/** Minimal renderer contract for live model atlas re-upload (headless/null renderers simply omit it). */
export interface ModelAtlasTarget {
  updateModelAtlas(atlasData: AtlasData): void;
}

interface CustomModelRegistration {
  readonly models: readonly ModelDef[];
  readonly materials: readonly MaterialDef[];
  readonly releaseRegistries: () => void;
}

const registrations: CustomModelRegistration[] = [];
const liveRenderers = new Set<WeakRef<ModelAtlasTarget>>();
const rendererRefs = new WeakMap<ModelAtlasTarget, WeakRef<ModelAtlasTarget>>();

/** Attach a live `Renderer` weakly so `registerCustomModels` / `clearCustomModels` push atlas updates automatically. */
export function attachModelAtlasTarget(target: ModelAtlasTarget): () => void {
  let ref = rendererRefs.get(target);
  if (!ref) {
    ref = new WeakRef(target);
    rendererRefs.set(target, ref);
    liveRenderers.add(ref);
  }
  return () => {
    const cur = rendererRefs.get(target);
    if (cur) {
      liveRenderers.delete(cur);
      rendererRefs.delete(target);
    }
  };
}

function collectLayer(
  stack: readonly CustomModelRegistration[],
  extra?: { readonly models: readonly ModelDef[]; readonly materials: readonly MaterialDef[] },
): { readonly models: ModelDef[]; readonly materials: MaterialDef[] } {
  const modelMap = new Map<string, ModelDef>();
  const matMap = new Map<string, MaterialDef>();
  for (const reg of stack) {
    for (const m of reg.materials) matMap.set(m.id, m);
    for (const m of reg.models) modelMap.set(m.id, m);
  }
  if (extra) {
    for (const m of extra.materials) matMap.set(m.id, m);
    for (const m of extra.models) modelMap.set(m.id, m);
  }
  return { models: [...modelMap.values()], materials: [...matMap.values()] };
}

function notifyTargets(atlasData: AtlasData, explicit?: ModelAtlasTarget | null): void {
  const seen = new Set<ModelAtlasTarget>();
  if (explicit) {
    seen.add(explicit);
    explicit.updateModelAtlas(atlasData);
  }
  for (const ref of [...liveRenderers]) {
    const target = ref.deref();
    if (!target) {
      liveRenderers.delete(ref);
      continue;
    }
    if (seen.has(target)) continue;
    seen.add(target);
    target.updateModelAtlas(atlasData);
  }
}

/**
 * Register a validated `PackageModelsData` bundle (`data/models.json`) for the lifetime of a match.
 * Compiles all custom materials & models, verifies `packAtlas` succeeds atomically before mutating
 * any registry, uploads the repacked atlas to `renderer` (if provided) and any live renderers,
 * and returns an idempotent cleanup function that restores the exact prior/base atlas.
 */
export function registerCustomModels(bundle: PackageModelsData, renderer?: ModelAtlasTarget | null): () => void {
  const compiled = compileCustomModels(bundle);
  if (compiled.models.length === 0 && compiled.materials.length === 0) return () => {};

  // Atomically validate and pack the combined atlas before touching any registry.
  const preview = collectLayer(registrations, compiled);
  const atlasData = packAtlas([...MODELS.all, ...preview.models], [...MATERIALS.all, ...preview.materials]);

  const cleanups: (() => void)[] = [];
  try {
    for (const mat of compiled.materials) cleanups.push(MATERIALS.installPackage(mat));
    for (const model of compiled.models) cleanups.push(MODELS.installPackage(model));
    cleanups.push(
      installCustomModelIds(
        compiled.models.map((m) => ({ id: m.id, kind: compiled.kinds[m.id] ?? "item" })),
      ),
    );
  } catch (err) {
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!();
    throw err;
  }

  const releaseRegistries = (): void => {
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]!();
  };
  const entry: CustomModelRegistration = {
    models: compiled.models,
    materials: compiled.materials,
    releaseRegistries,
  };
  registrations.push(entry);
  setCustomModelLayer(preview.models, preview.materials);
  notifyTargets(atlasData, renderer);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const idx = registrations.lastIndexOf(entry);
    if (idx >= 0) registrations.splice(idx, 1);
    releaseRegistries();
    const next = collectLayer(registrations);
    setCustomModelLayer(next.models, next.materials);
    const restored = packAtlas(activeModels(), activeMaterials());
    notifyTargets(restored, renderer);
  };
}

/**
 * Remove every active custom package model and material registration and restore the exact base atlas.
 */
export function clearCustomModels(renderer?: ModelAtlasTarget | null): void {
  const hadAny = registrations.length > 0;
  for (let i = registrations.length - 1; i >= 0; i--) {
    registrations[i]!.releaseRegistries();
  }
  registrations.length = 0;
  clearCustomModelIds();
  setCustomModelLayer([], []);
  if (hadAny || renderer) {
    const baseAtlas = packAtlas(MODELS.all, MATERIALS.all);
    notifyTargets(baseAtlas, renderer);
  }
}

/**
 * Resolve an actor's custom 3D model atlas row when `ACTORS.find(actorId)?.look` names a registered
 * custom model (and not a built-in soldier skin in `ACTOR_LOOKS`). Returns 0 when none applies.
 */
export function actorCustomModelRow(actorId: string): number {
  const lookId = ACTORS.find(actorId)?.look ?? actorId;
  if (!lookId || ACTOR_LOOKS.find(lookId)) return 0;
  if (!hasCustomModelId(lookId) || !MODELS.has(lookId)) return 0;
  return modelRow(lookId);
}

const actorPlace = placeOf();

/**
 * Draw an actor whose `look` points to a registered custom 3D SDF model (`actors.define({ look: "<id>" })`).
 * Returns true if a custom 3D model was drawn, false to fall back to the standard soldier renderer.
 */
export function drawCustomActorModel(
  out: DrawLists,
  cam: CameraView,
  actorId: string,
  x: number,
  y: number,
  floor: number,
  yaw: number,
  order: number,
): boolean {
  const row = actorCustomModelRow(actorId);
  if (row <= 0) return false;
  actorPlace.x = x;
  actorPlace.y = y;
  actorPlace.z = floor;
  actorPlace.yaw = yaw;
  actorPlace.pitch = 0;
  actorPlace.roll = 0;
  actorPlace.scale = 1;
  actorPlace.baseX = x;
  actorPlace.baseY = y;
  actorPlace.floor = floor;
  actorPlace.shadow = 0.4;
  return drawModel(out, cam, row, actorPlace, order) !== null;
}
