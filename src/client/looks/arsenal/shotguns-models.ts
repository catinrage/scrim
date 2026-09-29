/**
 * The Phase 3 arsenal's models (the model atlas, P7b): Shotguns: Nova, XM1014, Sawed-Off, MAG-7.
 * Built from the part kit (model-kit.ts, model-parts.ts); their looks are
 * shotguns.ts. APPEND ONLY. Each gun's parts are in the file of its kind:
 * shotguns-models-pump.ts (the Nova, the Sawed-Off, the MAG-7) and
 * shotguns-models-auto.ts (the XM1014); here they are joined in the items' order.
 */
import type { ModelDef } from "../model-types";
import { AUTO_SHOTGUN_MODELS } from "./shotguns-models-auto";
import { PUMP_SHOTGUN_MODELS } from "./shotguns-models-pump";

const [NOVA, SAWED_OFF, MAG7] = PUMP_SHOTGUN_MODELS;
const [XM1014] = AUTO_SHOTGUN_MODELS;

export const SHOTGUNS_MODELS: readonly ModelDef[] = [NOVA!, XM1014!, SAWED_OFF!, MAG7!];
