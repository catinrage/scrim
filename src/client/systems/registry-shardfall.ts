/**
 * Shardfall's client systems (own list: edit freely): the ability bar, the shard, the hero pick and the shop
 * (systems/shardfall/shardfall-system.ts).
 */
import type { SystemFactory } from "../system";
import { shardfallSystem } from "./shardfall/shardfall-system";

export const SHARDFALL_SYSTEMS: readonly SystemFactory[] = [shardfallSystem];
