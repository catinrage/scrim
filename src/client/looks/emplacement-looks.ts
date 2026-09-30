/**
 * EMPLACEMENT_LOOKS (docs/tracks/emplacements.md): each emplacement's look, by its EMPLACEMENTS id — deep-frozen,
 * append-only (sim/registry.ts). The looks themselves are client/looks/emplacements/looks.ts.
 */
import { Registry } from "../../sim/registry";
import { EMPLACEMENT_LOOK_DEFS, type EmplacementLook } from "./emplacements/looks";

export const EMPLACEMENT_LOOKS = new Registry<EmplacementLook>("emplacement look").add(...EMPLACEMENT_LOOK_DEFS);

export type { EmplacementLook, MountLook } from "./emplacements/looks";
