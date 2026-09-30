/**
 * world+light track systems (own file: edit freely), in draw order: the sky
 * first (later systems read out.sky), the weather on it (wind, overcast:
 * the weather round), then fog of war, lamps, props (which
 * also fill the sun-shadow casters), the roofs' faint layer (the overhead
 * round) and the idle ambience (dust, moths); the map's lookouts lean the
 * camera far (the range's platform). After the weather: the heat melting its
 * snow (the fix round).
 */
import type { SystemFactory } from "../system";
import { ambienceSystem } from "./ambience";
import { fogSystem } from "./fog";
import { lookoutSystem } from "./lookout";
import { mapLightsSystem } from "./map-lights";
import { propsSystem } from "./props";
import { roofsSystem } from "./roofs";
import { skySystem } from "./sky";
import { snowMeltSystem } from "./snow-melt";
import { weatherSystem } from "./weather";

export const WORLD_SYSTEMS: readonly SystemFactory[] = [skySystem, weatherSystem, snowMeltSystem, fogSystem, mapLightsSystem, propsSystem, roofsSystem, ambienceSystem, lookoutSystem];
