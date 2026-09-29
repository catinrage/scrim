/**
 * The Phase 3 arsenal's models (the model atlas, P7b): Pistols: Glock-18, USP-S, P2000, P250, Five-SeveN, Tec-9, CZ75-Auto, Desert Eagle, R8 Revolver.
 * Built from the part kit (model-kit.ts, model-parts.ts) and the pistols'
 * own words (pistol-kit.ts), in two files: the service pistols
 * (pistols-models-a.ts: the USP-S twice, with its suppressor and without)
 * and the characters (pistols-models-b.ts). Their looks are pistols.ts.
 * APPEND ONLY.
 */
import type { ModelDef } from "../model-types";
import { PISTOL_MODELS_A } from "./pistols-models-a";
import { PISTOL_MODELS_B } from "./pistols-models-b";

export const PISTOLS_MODELS: readonly ModelDef[] = [...PISTOL_MODELS_A, ...PISTOL_MODELS_B];
