/**
 * Buildings' client systems (docs/plan/milestones/buildings.md; own list: edit freely): the builder's plan, its menu
 * and its ghost (systems/build/plan-system.ts), and what buildings show round them — a builder's blows, hits,
 * break-ups, the smoke and fire of the hurt and the wrecked (systems/build/fx.ts) —, where a shell of theirs will
 * land (systems/build/shell-warning.ts), what the walls-and-ground batch's show of their own
 * (systems/build/ground-fx.ts), and what is shot out of the air (systems/build/intercept-fx.ts). Buildings
 * themselves are entity renderers (client/renderers/renderers-buildings.ts).
 */
import type { SystemFactory } from "../system";
import { buildFxSystem } from "./build/fx";
import { groundFxSystem } from "./build/ground-fx";
import { interceptFxSystem } from "./build/intercept-fx";
import { buildPlanSystem } from "./build/plan-system";
import { shellWarningSystem } from "./build/shell-warning";

export const BUILD_SYSTEMS: readonly SystemFactory[] = [buildPlanSystem, buildFxSystem, shellWarningSystem, groundFxSystem, interceptFxSystem];
