/**
 * Render-owned model atlas provider & live-target subscription hub (`render/renderer.ts`,
 * `render/renderer-gpu.ts`).
 *
 * Breaks the upward dependency from `src/render/` into `src/client/looks/models.ts` and
 * `src/client/looks/custom-models.ts`: client/game packages register their model/material
 * registries via `registerModelAtlasProvider` and push dynamic custom-model updates through
 * `notifyModelAtlasTargets`.
 */
import type { AtlasData } from "./model-atlas";
import type { MaterialDef, ModelDef } from "./model-types";

/** Minimal renderer contract for live model atlas re-upload (headless/null renderers simply omit it). */
export interface ModelAtlasTarget {
  updateModelAtlas(atlasData: AtlasData): void;
}

/** Provider supplying the active models, materials, and monotonic version to the renderer. */
export interface ModelAtlasProvider {
  models(): readonly ModelDef[];
  materials(): readonly MaterialDef[];
  version(): number;
}

const EMPTY_MODELS: readonly ModelDef[] = [];
const EMPTY_MATERIALS: readonly MaterialDef[] = [];

let provider: ModelAtlasProvider | null = null;
const liveRenderers = new Set<WeakRef<ModelAtlasTarget>>();
const rendererRefs = new WeakMap<ModelAtlasTarget, WeakRef<ModelAtlasTarget>>();

/** Register the active model/material provider used by `Renderer` and `createRendererGpu`. */
export function registerModelAtlasProvider(next: ModelAtlasProvider): void {
  provider = next;
}

/** Active models for GPU atlas packing (empty if no client/game model provider has been registered). */
export const getActiveModels = (): readonly ModelDef[] => (provider ? provider.models() : EMPTY_MODELS);

/** Active materials for GPU atlas packing (empty if no client/game model provider has been registered). */
export const getActiveMaterials = (): readonly MaterialDef[] => (provider ? provider.materials() : EMPTY_MATERIALS);

/** Monotonic version counter bumped whenever dynamic custom models/materials change. */
export const getModelAtlasVersion = (): number => (provider ? provider.version() : 0);

/** Attach a live `Renderer` weakly so dynamic custom-model packages push atlas updates automatically. */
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

/** Push a freshly packed `AtlasData` to `explicit` (if any) and every attached live renderer. */
export function notifyModelAtlasTargets(atlasData: AtlasData, explicit?: ModelAtlasTarget | null): void {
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
