/**
 * Client presentation completeness & atlas integrity validator (`M4.2`):
 *
 * Verifies every shipped content definition resolves a valid look/icon (no silently invisible items,
 * vehicles, drones, mines, emplacements, buildings, units, areas, teams, or pings), and verifies the
 * packed 3D model atlas stays within binary field widths (`render/model-atlas.ts`).
 */
import { packAtlas } from "../../render/model-atlas";
import type { ContentSet } from "../../sim/content-set";
import type { ContentIssue, ContentValidationResult } from "../../sim/content-validate";
import { TEST_PREFIX } from "../../sim/registry";
import { AREA_LOOKS } from "./area-looks";
import { BUILDING_LOOKS } from "./buildings";
import { DRONE_LOOKS } from "./drone-looks";
import { EMPLACEMENT_LOOKS } from "./emplacement-looks";
import { ICONS, ITEM_LOOKS, MINE_LOOKS, PROJECTILE_LOOKS } from "./index";
import { activeMaterials, activeModels, MODELS } from "./models";
import { PING_LOOKS } from "./ping-looks";
import { TEAM_LOOKS } from "./team-looks";
import { UNIT_LOOKS } from "./unit-looks";
import { VEHICLE_LOOKS } from "./vehicle-looks";

/** Validate presentation completeness and model atlas field widths against `set`. */
export function validateClientLooks(set: ContentSet): ContentValidationResult {
  const errors: ContentIssue[] = [];
  const fail = (scope: string, id: string, message: string): void => {
    errors.push({ scope, id, message });
  };

  const isTest = (id: string): boolean => id.startsWith(TEST_PREFIX);

  for (const item of set.items.all) {
    if (isTest(item.id)) continue;
    const look = ITEM_LOOKS.find(item.id);
    if (!look) {
      fail("item-look", item.id, "Missing ItemLook in ITEM_LOOKS");
      continue;
    }
    if (look.icon && !ICONS.has(look.icon)) {
      fail("item-look", item.id, `References missing icon "${look.icon}"`);
    }
    if (look.model && !MODELS.has(look.model)) {
      fail("item-look", item.id, `References missing model "${look.model}"`);
    }
  }

  for (const proj of set.projectiles.all) {
    const look = PROJECTILE_LOOKS.find(proj.id);
    if (look?.model && !MODELS.has(look.model)) {
      fail("projectile-look", proj.id, `References missing model "${look.model}"`);
    }
  }

  for (const area of set.areas.all) {
    if (!Object.hasOwn(AREA_LOOKS, area.id)) {
      fail("area-look", area.id, "Missing AreaLook in AREA_LOOKS");
    }
  }

  for (const mine of set.mines.all) {
    if (!MINE_LOOKS.has(mine.id)) fail("mine-look", mine.id, "Missing MineLook in MINE_LOOKS");
  }

  for (const emp of set.emplacements.all) {
    if (!EMPLACEMENT_LOOKS.has(emp.id)) fail("emplacement-look", emp.id, "Missing EmplacementLook in EMPLACEMENT_LOOKS");
  }

  for (const drone of set.drones.all) {
    if (!DRONE_LOOKS.has(drone.id)) fail("drone-look", drone.id, "Missing DroneLook in DRONE_LOOKS");
  }

  for (const vehicle of set.vehicles.all) {
    if (!VEHICLE_LOOKS.has(vehicle.id)) fail("vehicle-look", vehicle.id, "Missing VehicleLook in VEHICLE_LOOKS");
  }

  for (const building of set.buildings.all) {
    if (!BUILDING_LOOKS.has(building.id)) fail("building-look", building.id, "Missing BuildingLook in BUILDING_LOOKS");
  }

  for (const unit of set.units.all) {
    if (isTest(unit.id)) continue;
    const look = UNIT_LOOKS.find(unit.id);
    if (unit.flies && !look?.drone) fail("unit-look", unit.id, "Flying unit missing drone look in UNIT_LOOKS");
    if (look?.vehicle && !VEHICLE_LOOKS.has(look.vehicle.look)) {
      fail("unit-look", unit.id, `References missing vehicle look "${look.vehicle.look}"`);
    }
    if (look?.drone && !DRONE_LOOKS.has(look.drone.look)) {
      fail("unit-look", unit.id, `References missing drone look "${look.drone.look}"`);
    }
  }

  for (const team of set.teams.all) {
    if (isTest(team.id)) continue;
    if (!TEAM_LOOKS.has(team.id)) fail("team-look", team.id, "Missing TeamLook in TEAM_LOOKS");
  }

  for (const ping of set.pings.all) {
    if (!Object.hasOwn(PING_LOOKS, ping.id)) fail("ping-look", ping.id, "Missing PingLook in PING_LOOKS");
  }

  // Verify the entire model + material atlas packs cleanly within binary field widths (`CODE` limits).
  try {
    packAtlas(activeModels(), activeMaterials());
  } catch (err) {
    fail("model-atlas", "atlas", err instanceof Error ? err.message : String(err));
  }

  return { ok: errors.length === 0, errors };
}
