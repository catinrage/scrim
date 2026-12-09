/**
 * Built-in entity kinds wiring (`sim/world/kind-registry.ts` holds the pure leaf registry).
 * Importing this module registers the lazy built-in entity kinds loader and re-exports the registry API.
 */
import { AREA } from "../areas/area";
import { BEACON } from "../beacon/beacon";
import { BUILDING } from "../build/building";
import { RUIN } from "../build/ruin";
import { FLAG } from "../ctf/flag";
import { DECOY_KIND } from "../decoys/decoy";
import { MINE } from "../deployables/mine";
import { DOOR } from "../doors/door";
import { DRONE } from "../drone/drone";
import { DRONE_STATION } from "../drone/station";
import { PICKUP, RACK } from "../drops";
import { DUMMY } from "../dummies";
import { FORCE_KIND } from "../forces/held";
import { CUFFS } from "../heist/cuffs";
import { LOOT } from "../heist/loot";
import { SAFE } from "../heist/safe";
import { WINDOW } from "../heist/security";
import { SWITCH } from "../lamps/switch";
import { PORTAL } from "../portals/portal";
import { PROJECTILE } from "../projectiles/projectile";
import { PULSE_KIND } from "../pulse";
import { EMPLACEMENT } from "../seats/emplacement";
import { BOMB } from "../strike/bomb";
import { SUPPLY } from "../supply/supply";
import { LANE } from "../units/lane";
import { UNIT } from "../units/unit";
import { VEHICLE } from "../vehicles/vehicle";
import { WRECK } from "../vehicles/wreck";
import { CUSTOM_ENTITY } from "./custom-entity";
import { registerEntityKind, setEntityKindLoader } from "./kind-registry";

export { addTestKind, entityKinds, kindOf, registerEntityKind, removeTestKind, setEntityKindLoader } from "./kind-registry";

setEntityKindLoader(() => {
  for (const def of [
    PICKUP,
    RACK,
    DUMMY,
    PROJECTILE,
    AREA,
    PORTAL,
    EMPLACEMENT,
    SUPPLY,
    MINE,
    DRONE,
    DRONE_STATION,
    VEHICLE,
    WRECK,
    SWITCH,
    DOOR,
    LOOT,
    SAFE,
    CUFFS,
    BUILDING,
    RUIN,
    PULSE_KIND,
    DECOY_KIND,
    FORCE_KIND,
    BOMB,
    BEACON,
    FLAG,
    UNIT,
    LANE,
    WINDOW,
    CUSTOM_ENTITY,
  ]) {
    registerEntityKind(def);
  }
});
