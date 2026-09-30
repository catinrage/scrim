/**
 * fire and gas systems (Phases 4–5; own file): the throwables' wick, shatter and vent (throwables-fx.ts) and the
 * flamethrower's stream and pilot light (stream-fx.ts).
 */
import type { SystemFactory } from "../system";
import { streamsSystem } from "./stream-fx";
import { throwablesSystem } from "./throwables-fx";

export const FIRE_GAS_SYSTEMS: readonly SystemFactory[] = [throwablesSystem, streamsSystem];
