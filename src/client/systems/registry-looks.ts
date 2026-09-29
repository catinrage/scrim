/**
 * looks systems (foundation F7: the presentation packages P7a–d; own file): models on display and
 * `__echo.ext.looks` (systems/looks.ts, P7b). The entity renderers (P7c) join them here.
 */
import type { SystemFactory } from "../system";
import { looksSystem } from "./looks";

export const LOOKS_SYSTEMS: readonly SystemFactory[] = [looksSystem];
