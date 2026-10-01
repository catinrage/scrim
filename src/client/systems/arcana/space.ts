/**
 * Arcana, batch 1 — space and time: its client systems (own file: edit freely), in draw order. They draw what the
 * frameworks' events say with what the looks say (client/looks/arcana/space.ts); none names an item.
 *
 * - `warp`: jumps as they are seen — a teleport's rift, a swap, a rewind (warp-fx.ts).
 * - `bolts`: bolts of light in flight and as they leave the hand (bolt-fx.ts).
 */
import type { SystemFactory } from "../../system";
import { boltSystem } from "./bolt-fx";
import { warpSystem } from "./warp-fx";

export const SPACE_SYSTEMS: readonly SystemFactory[] = [warpSystem, boltSystem];
