/**
 * Arcana, batch 3 — nature and death: its client systems (own file: edit freely), in draw order. They draw what the
 * frameworks' events say with what the looks say (client/looks/arcana/nature.ts); none names an item.
 *
 * - `calls`: a call as it is seen — the mark where what an item calls would come down, the reading, the cast
 *   (call-fx.ts).
 * - `falls`: what comes down out of the sky burning — its heart and tail of fire, its light, the shadow and the glow
 *   where it will land, its crater (fall-fx.ts).
 */
import type { SystemFactory } from "../../system";
import { callSystem } from "./call-fx";
import { fallSystem } from "./fall-fx";

export const NATURE_SYSTEMS: readonly SystemFactory[] = [callSystem, fallSystem];
