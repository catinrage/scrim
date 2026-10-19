/**
 * Arcana, batch 1 — space and time: its client systems (own file: edit freely), in draw order. They draw what the
 * frameworks' events say with what the looks say (client/looks/arcana/space.ts); none names an item.
 *
 * - `warp`: jumps as they are seen — a teleport's rift, a swap (warp-fx.ts).
 * - `bolts`: bolts of light in flight and as they leave the hand (bolt-fx.ts).
 * - `rewind`: a rewind as it is seen, and what whoever went back saw before fading over what it sees now
 *   (rewind-fx.ts; the ghosts along its way are the soldier system's).
 * - `fields`: a field that holds, as it is seen — the picture bent in toward it, its black heart, what it draws in —
 *   and its end (void-fx.ts; the fallen it drags are the soldier system's).
 */
import type { SystemFactory } from "../../system";
import { boltSystem } from "./bolt-fx";
import { rewindSystem } from "./rewind-fx";
import { fieldSystem } from "./void-fx";
import { warpSystem } from "./warp-fx";
import { devourSystem } from "./devour-fx";

export const SPACE_SYSTEMS: readonly SystemFactory[] = [warpSystem, boltSystem, rewindSystem, fieldSystem, devourSystem];
