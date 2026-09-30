/**
 * world+light track entity shaders (own file): the map's props, drawn as 3D
 * objects by ray-casting on a quad (entity-props*.ts), lit by LIGHTING.
 *  - palm:      palm trees (crown shared with the sun shadow, glsl/palm.ts)
 *  - lamp:      hanging lanterns and the floodlight
 *  - prop:      oil drums, the well, weapon racks, range signs
 *  - roof-prop: domes and vents on the roofs
 *  - awning:    canvas awnings over the arcade openings
 *  - streetlight: street lamps on poles (Dust Valley)
 *  - roof-layer: the faint roof over covered tiles (overhead round, entity-roof.ts)
 */
import { PALM_FS } from "./entity-props";
import { LAMP_FS } from "./entity-props-lamps";
import { AWNING_FS, ROOF_FS } from "./entity-props-roof";
import { STREET_FS } from "./entity-props-street";
import { PROP_FS } from "./entity-props-yard";
import { ROOF_LAYER_FS } from "./entity-roof";

export const WORLD_ENTITY_SHADERS = {
  palm: PALM_FS,
  lamp: LAMP_FS,
  prop: PROP_FS,
  "roof-prop": ROOF_FS,
  awning: AWNING_FS,
  streetlight: STREET_FS,
  "roof-layer": ROOF_LAYER_FS,
} as const;
