/**
 * The units' API (sim/units/README.md): what the base-war mode, its map and its commander client use.
 */
export { UNIT, unitDef } from "./unit";
export { LANE, spawnLane, lanesIn, laneOf, setRally, setStance, laneGoal, alongLane, pointOf, pointsOf, type LaneSpec, type LaneGoal } from "./lane";
export { spawnSquad, unitCount, unitsNear, unitsIn, bountyOf, squadOf, type SquadSpec } from "./squad";
export { flowField, flowStep, goalTile, fieldsCached } from "./flow";
export { LOOK_TICKS, mountOf } from "./fight";
export { STANCE, STANCES, UNIT_KIND, LANE_KIND, type Stance, type UnitDef, type UnitEntity, type LaneEntity } from "./types";
