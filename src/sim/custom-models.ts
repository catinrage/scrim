/**
 * Pure simulation registry of active match-scoped custom 3D model IDs (`data/models.json`).
 *
 * Keeps `src/sim/` strictly isolated from client/WebGL/package modules while allowing
 * server-side `script-content.ts` (`items.define` / `actors.define`) and the guest `models`
 * query API to validate and inspect custom model IDs without mutating built-in registries
 * or `contentHash()`.
 */

export type CustomModelKind = "item" | "prop" | "actor" | "building";

export interface CustomModelMeta {
  readonly id: string;
  readonly kind: CustomModelKind;
}

const activeStack: ReadonlyMap<string, CustomModelKind>[] = [];
const activeKinds = new Map<string, CustomModelKind>();

function rebuildActiveKinds(): void {
  activeKinds.clear();
  for (const frame of activeStack) {
    for (const [id, kind] of frame) activeKinds.set(id, kind);
  }
}

/**
 * Install match-scoped custom model IDs into the pure sim lookup table.
 * Returns an idempotent cleanup function that removes this registration on match end.
 */
export function installCustomModelIds(entries: readonly CustomModelMeta[]): () => void {
  if (entries.length === 0) return () => {};
  const frame = new Map<string, CustomModelKind>();
  for (const e of entries) frame.set(e.id, e.kind);
  activeStack.push(frame);
  rebuildActiveKinds();

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    const idx = activeStack.lastIndexOf(frame);
    if (idx >= 0) activeStack.splice(idx, 1);
    rebuildActiveKinds();
  };
}

/** True when `id` is a custom 3D model currently registered by an active package. */
export function hasCustomModelId(id: string): boolean {
  return activeKinds.has(id);
}

/** Return the declared kind of an active custom 3D model, or undefined if not registered. */
export function customModelKindOf(id: string): CustomModelKind | undefined {
  return activeKinds.get(id);
}

/** Sorted list of all active custom 3D model IDs for the current match. */
export function listCustomModelIds(): string[] {
  return [...activeKinds.keys()].sort();
}

/** Clear all active custom model ID registrations (used by `clearCustomModels`). */
export function clearCustomModelIds(): void {
  activeStack.length = 0;
  activeKinds.clear();
}
