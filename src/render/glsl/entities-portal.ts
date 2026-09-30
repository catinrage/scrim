/**
 * The portal gun's entity shaders (own list: edit freely):
 *  - portal: a portal's glowing oval on its wall's face and its foot's glow (entity-portal.ts).
 */
import { PORTAL_FS } from "./entity-portal";

export const PORTAL_ENTITY_SHADERS = {
  portal: PORTAL_FS,
} as const;
