/**
 * The Phase 3 arsenal's models, family by family (FROZEN: each family appends
 * to its own file; this one only joins them, in a fixed order).
 */
import type { ModelDef } from "../model-types";
import { PISTOLS_MODELS } from "./pistols-models";
import { SMGS_MODELS } from "./smgs-models";
import { RIFLES_MODELS } from "./rifles-models";
import { SHOTGUNS_MODELS } from "./shotguns-models";
import { SNIPERS_MODELS } from "./snipers-models";
import { HEAVY_MODELS } from "./heavy-models";
import { LAUNCHERS_MODELS } from "./launchers-models";

export const ARSENAL_MODELS: readonly ModelDef[] = [...PISTOLS_MODELS, ...SMGS_MODELS, ...RIFLES_MODELS, ...SHOTGUNS_MODELS, ...SNIPERS_MODELS, ...HEAVY_MODELS, ...LAUNCHERS_MODELS];
