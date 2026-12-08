/**
 * Scrim Gameplay Kits public surface (`M4.4` / `M5` / `D9`):
 *
 * Reusable gameplay building blocks extracted from shipped games (Strike, Heist, Battle Royale,
 * CTF, Beacon, Nightfall, Base War) that sit between `src/engine/` and `src/games/`:
 * - Teams & Actors
 * - Rounds & Phases
 * - Objectives (bombs, flags, beacons, areas)
 * - Construction / Buildings
 * - Vehicles, Drones & Crewed Emplacements
 * - Autonomous Units & Lanes
 * - Perception, Fog of War & Bot AI
 *
 * Dependency rule (enforced in CI by `tests/conventions.test.ts`):
 * `src/kits/` depends downward on `src/engine/` and `src/sim/`, NEVER on `src/games/`,
 * `src/maps/`, `src/custom-games/`, `src/client/`, or `src/ui/`.
 */

// Teams & Actors kit
export { actorOf } from "../sim/teams/actors";
export { friendly, teamStates, versus } from "../sim/teams/teams";
export { REL, type ActorDef, type Relation, type TeamDef } from "../sim/teams/types";

// Rounds & Phases kit
export { afterRound, endRound, endRounds, firstRound, goLive, phaseDue, tickRounds } from "../sim/rounds/machine";
export type { RoundCall, RoundSpec, RoundsState } from "../sim/rounds/types";

// Objectives & Areas kit
export type { AreaDef, AreaEntity } from "../sim/areas/types";
export type { BeaconDef, BeaconEntity } from "../sim/beacon/types";
export type { FlagDef, FlagEntity } from "../sim/ctf/types";
export type { BombDef, BombEntity } from "../sim/strike/bomb-types";

// Construction / Buildings kit
export { BUILDING } from "../sim/build/building";
export type { BuildingDef, BuildingEntity, WorkDef, WorkKind, WorkState } from "../sim/build/types";

// Vehicles, Drones & Emplacements kit
export { DRONE } from "../sim/drone/drone";
export type { DroneDef, DroneEntity } from "../sim/drone/types";
export { EMPLACEMENT } from "../sim/seats/emplacement";
export type { EmplacementDef, EmplacementEntity, MountDef } from "../sim/seats/types";
export { VEHICLE } from "../sim/vehicles/vehicle";
export type { VehicleDef, VehicleEntity } from "../sim/vehicles/types";

// Units & Lanes kit
export { LANE } from "../sim/units/lane";
export { UNIT } from "../sim/units/unit";
export type { LaneEntity, UnitDef, UnitEntity } from "../sim/units/types";

// Perception & Bot AI kit
export type { BotBrain } from "../sim/bot-brain";
export { playerView } from "../sim/perception/player";
export { canSee, canSeePoint } from "../sim/perception/sight";
