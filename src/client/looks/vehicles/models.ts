/**
 * The vehicles' models (FROZEN: each vehicle appends its own file; this one only joins them, in order).
 */
import type { ModelDef } from "../model-types";
import { HUMVEE_MODELS } from "./models-humvee";
import { PICKUP_MODELS } from "./models-pickup";
import { QUAD_MODELS } from "./models-quad";

export const VEHICLE_MODELS: readonly ModelDef[] = [...PICKUP_MODELS, ...HUMVEE_MODELS, ...QUAD_MODELS];
