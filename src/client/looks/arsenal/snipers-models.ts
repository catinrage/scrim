/**
 * The Phase 3 arsenal's models (the model atlas, P7b): Snipers: SSG 08, AWP, G3SG1, SCAR-20.
 * Built from the part kit (model-kit.ts, model-parts.ts); their looks are
 * snipers.ts. APPEND ONLY. Each gun's parts are in the file of its kind:
 * snipers-models-bolt.ts (the SSG 08, the AWP) and snipers-models-auto.ts
 * (the G3SG1, the SCAR-20).
 */
import type { ModelDef } from "../model-types";
import { AUTO_SNIPER_MODELS } from "./snipers-models-auto";
import { BOLT_SNIPER_MODELS } from "./snipers-models-bolt";

export const SNIPERS_MODELS: readonly ModelDef[] = [...BOLT_SNIPER_MODELS, ...AUTO_SNIPER_MODELS];
