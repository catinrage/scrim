/**
 * The Phase 3 arsenal's models (the model atlas, P7b): SMGs: MAC-10, MP9, MP7, MP5-SD, UMP-45, P90, PP-Bizon.
 * Built from the part kit (model-kit.ts, model-parts.ts) and the SMGs' own
 * words (smgs-kit.ts), in two files: the compact ones whose magazine goes
 * through the grip (smgs-models-compact.ts) and the full-size ones
 * (smgs-models-full.ts); their looks are smgs.ts. APPEND ONLY.
 */
import type { ModelDef } from "../model-types";
import { COMPACT_SMG_MODELS } from "./smgs-models-compact";
import { FULL_SMG_MODELS } from "./smgs-models-full";

export const SMGS_MODELS: readonly ModelDef[] = [...COMPACT_SMG_MODELS, ...FULL_SMG_MODELS];
