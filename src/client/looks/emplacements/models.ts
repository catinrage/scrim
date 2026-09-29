/**
 * The emplacements' models (FROZEN: each emplacement appends to its own file; this one only joins them, in order).
 */
import type { ModelDef } from "../model-types";
import { MG_MODELS } from "./models-mg";

export const EMPLACEMENT_MODELS: readonly ModelDef[] = [...MG_MODELS];
