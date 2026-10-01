/**
 * Perf track systems (M6 performance pass, lead): the benchmark's stress
 * top-up (lights and particles), off unless `__scrim.ext.perf.stress()` asks.
 */
import type { SystemFactory } from "../system";
import { perfStressSystem } from "./perf-stress";

export const PERF_SYSTEMS: readonly SystemFactory[] = [perfStressSystem];
