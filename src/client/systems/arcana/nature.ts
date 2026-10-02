/**
 * Arcana, batch 3 — nature and death: its client systems (own file: edit freely), in draw order. They draw what the
 * frameworks' events say with what the looks say (client/looks/arcana/nature.ts); none names an item.
 *
 * - `calls`: a call as it is seen — the mark where what an item calls would come down, the reading, the cast
 *   (call-fx.ts).
 * - `falls`: what comes down out of the sky burning — its heart and tail of fire, its light, the shadow and the glow
 *   where it will land, its crater (fall-fx.ts).
 * - `leeches`: a blade that drinks — the motes of life from the wound to its wielder, the pulse as they arrive
 *   (leech-fx.ts).
 * - `mirrors`: a plate that reflects — the glint where it throws a round or a rocket back, the sparks down the way
 *   that leaves, its shards when it is worn through (mirror-fx.ts).
 * - `raises`: the dead raised — the mark on the body the holder's aim means, the wisps of the call, the rising, and
 *   what was raised falling apart (raise-fx.ts).
 * - `hedges`: what an area raises — a hedge growing tile by tile, its sprigs, its leaves cut, fallen or burning
 *   (hedge-fx.ts).
 */
import type { SystemFactory } from "../../system";
import { callSystem } from "./call-fx";
import { fallSystem } from "./fall-fx";
import { leechSystem } from "./leech-fx";
import { mirrorSystem } from "./mirror-fx";
import { hedgeSystem } from "./hedge-fx";
import { raiseSystem } from "./raise-fx";

export const NATURE_SYSTEMS: readonly SystemFactory[] = [callSystem, fallSystem, leechSystem, mirrorSystem, raiseSystem, hedgeSystem];
