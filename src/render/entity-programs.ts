/**
 * Which programs the entity looks are drawn with (glsl/entities.ts), by backend — the plan the renderer builds from
 * (render/renderer-programs.ts), as data: no GL here.
 *
 * Where FXC compiles (render/backend.ts) a look drawn in passes has its passes (ENTITY_PRE_PASSES) and the program
 * that lights them; everywhere else one program draws it whole (UNIFIED_ENTITY_SHADERS). A program several looks
 * share — the bodies' lighting (SHARED_ENTITY_PROGRAMS), a pass of the soldier's that a legacy look's soldier draws
 * with too — is in the plan once, under the label of the first look that has it, and built as the most demanding of
 * its looks needs: required unless every one of them is cosmetic (COSMETIC_ENTITY_SHADERS), pre-warmed unless every
 * one of them is built on demand (ON_DEMAND_ENTITY_SHADERS).
 */
import { COSMETIC_ENTITY_SHADERS, ENTITY_PRE_PASSES, ENTITY_SHADERS, ON_DEMAND_ENTITY_SHADERS, SHARED_ENTITY_PROGRAMS, UNIFIED_ENTITY_SHADERS, type EntityShaderId } from "./glsl/entities";

/** One program of the plan: its label and its fragment shader (the vertex shader is the entities' own). */
export interface PlannedProgram {
  readonly label: string;
  readonly fs: string;
  /** Built in the background after the first frame ("use"), or only when first drawn ("demand"). */
  readonly when: "use" | "demand";
  /** The game cannot go on without it (render/renderer-programs.ts ProgramNeed). */
  readonly required: boolean;
  /** An optional program's name for the player (what the notice says is off without it). */
  readonly effect: string | undefined;
}

/** A look's programs: its own (with a weather-free copy), and the passes drawn before it, in order. */
export interface PlannedLook {
  readonly id: EntityShaderId;
  readonly own: PlannedProgram;
  readonly passes: readonly PlannedProgram[];
}

/** Every entity look's programs on a backend (`fxc`: FXC compiles there), in the registry's order. */
export function entityPlan(fxc: boolean): PlannedLook[] {
  const sourceOf = (id: string, look: string): string => (!fxc && UNIFIED_ENTITY_SHADERS[id as EntityShaderId]) || look;
  const passesOf = (id: string): readonly string[] => (fxc ? (ENTITY_PRE_PASSES[id as EntityShaderId] ?? []) : []);
  const looks = Object.entries(ENTITY_SHADERS);
  // Each source once: named by the first look that draws with it, built as the most demanding of them needs.
  const programs = new Map<string, { label: string; fs: string; when: "use" | "demand"; required: boolean; effect: string | undefined }>();
  const note = (label: string, fs: string, id: string): void => {
    const when = ON_DEMAND_ENTITY_SHADERS.has(id) ? "demand" : "use";
    const effect = COSMETIC_ENTITY_SHADERS.get(id);
    const p = programs.get(fs);
    if (!p) {
      programs.set(fs, { label, fs, when, required: effect === undefined, effect });
      return;
    }
    if (when === "use") p.when = "use";
    if (effect === undefined) {
      p.required = true;
      p.effect = undefined;
    }
  };
  for (const [id, look] of looks) {
    const fs = sourceOf(id, look);
    note(`entity:${SHARED_ENTITY_PROGRAMS.get(fs) ?? id}`, fs, id);
    passesOf(id).forEach((pfs, k) => note(`entity:${id}#${k}`, pfs, id));
  }
  return looks.map(([id, look]) => ({
    id: id as EntityShaderId,
    own: programs.get(sourceOf(id, look))!,
    passes: passesOf(id).map((pfs) => programs.get(pfs)!),
  }));
}
