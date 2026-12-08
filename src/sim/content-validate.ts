/**
 * Comprehensive content integrity validator (`M4.2` — fixes J7, J11):
 *
 * Checks cross-references, numeric invariants, code-registry completeness (action behaviours,
 * building works, bot brains), and engine built-in content ids (`"melee"`, `"explosive"`, `"fire"`,
 * `"dazed"`, `"mending"`) across any `ContentSet` (either `defaultContentSet()` or an isolated
 * `createContentSet(packages)`).
 */
import type { ContentSet } from "./content-set";
import type { ActionDef } from "./items/types";

export interface ContentIssue {
  readonly scope: string;
  readonly id: string;
  readonly message: string;
}

export interface ContentValidationResult {
  readonly ok: boolean;
  readonly errors: readonly ContentIssue[];
}

export interface ValidateSimContentOptions {
  /** Verify the core engine damage/status IDs (`melee`, `explosive`, `fire`, `dazed`, `mending`) resolve. Default: `true`. */
  readonly checkCoreIds?: boolean;
  /** Verify `modes()` team/building references. Default: `true`. */
  readonly checkModes?: boolean;
}

/** Core content IDs referenced by built-in sim mechanics (M4.2). */
export const CORE_DAMAGE_TYPE_IDS = ["melee", "explosive", "fire"] as const;
export const CORE_STATUS_IDS = ["dazed", "mending"] as const;

/**
 * Validate all definitions in `set` for cross-reference integrity, numeric sanity, and code-registry links.
 */
export function validateSimContent(set: ContentSet, opts: ValidateSimContentOptions = {}): ContentValidationResult {
  const errors: ContentIssue[] = [];
  const fail = (scope: string, id: string, message: string): void => {
    errors.push({ scope, id, message });
  };
  const checkPos = (scope: string, id: string, field: string, value: number | undefined): void => {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0)) {
      fail(scope, id, `${field} must be > 0 (got ${String(value)})`);
    }
  };
  const checkNonNeg = (scope: string, id: string, field: string, value: number | undefined): void => {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      fail(scope, id, `${field} must be >= 0 (got ${String(value)})`);
    }
  };

  // 1. Core built-in IDs
  if (opts.checkCoreIds !== false) {
    for (const id of CORE_DAMAGE_TYPE_IDS) {
      if (!set.damageTypes.has(id)) fail("core", id, `Missing required damage type "${id}"`);
    }
    for (const id of CORE_STATUS_IDS) {
      if (!set.statuses.has(id)) fail("core", id, `Missing required status "${id}"`);
    }
  }

  // 2. Ammo -> Projectiles & numeric penetration
  for (const a of set.ammo.all) {
    if (a.projectile && !set.projectiles.has(a.projectile)) {
      fail("ammo", a.id, `Unknown projectile "${a.projectile}"`);
    }
    if (!Number.isFinite(a.penetration) || a.penetration < 0 || a.penetration > 1) {
      fail("ammo", a.id, `penetration must be within [0, 1] (got ${String(a.penetration)})`);
    }
  }

  // 3. Resistance profiles -> DamageTypes
  for (const p of set.profiles.all) {
    for (const [dt, mult] of Object.entries(p.scale ?? {})) {
      if (!set.damageTypes.has(dt)) fail("profile", p.id, `Unknown damageType "${dt}" in scale`);
      if (typeof mult !== "number" || !Number.isFinite(mult) || mult < 0) fail("profile", p.id, `Invalid scale ${String(mult)} for "${dt}"`);
    }
    if (p.armour) {
      for (const dt of p.armour.types) {
        if (!set.damageTypes.has(dt)) fail("profile", p.id, `Unknown damageType "${dt}" in armour.types`);
      }
      if (!Number.isFinite(p.armour.absorb) || p.armour.absorb < 0 || p.armour.absorb > 1) {
        fail("profile", p.id, `armour.absorb must be within [0, 1] (got ${String(p.armour.absorb)})`);
      }
    }
  }

  // 4. Items -> Categories, Ammo, ActionBehaviours, Projectiles, Areas, Statuses, DamageTypes, Deployables, Drones, Actors
  const checkAction = (itemId: string, slot: "fire" | "alt", action: ActionDef): void => {
    if (!set.hasBehaviour(action.kind)) {
      fail("item", itemId, `${slot} action kind "${action.kind}" has no registered behaviour`);
    }
    const raw = action as unknown as Record<string, unknown>;
    if (typeof raw.damageType === "string" && !set.damageTypes.has(raw.damageType)) {
      fail("item", itemId, `${slot} references unknown damageType "${raw.damageType}"`);
    }
    if (typeof raw.projectile === "string" && !set.projectiles.has(raw.projectile)) {
      fail("item", itemId, `${slot} references unknown projectile "${raw.projectile}"`);
    }
    if (typeof raw.area === "string" && !set.areas.has(raw.area)) {
      fail("item", itemId, `${slot} references unknown area "${raw.area}"`);
    }
    if (typeof raw.status === "string" && !set.statuses.has(raw.status)) {
      fail("item", itemId, `${slot} references unknown status "${raw.status}"`);
    }
    if (typeof raw.drone === "string" && !set.drones.has(raw.drone)) {
      fail("item", itemId, `${slot} references unknown drone "${raw.drone}"`);
    }
    if (typeof raw.mine === "string" && !set.mines.has(raw.mine)) {
      fail("item", itemId, `${slot} references unknown mine "${raw.mine}"`);
    }
    if (typeof raw.supply === "string" && !set.supplies.has(raw.supply)) {
      fail("item", itemId, `${slot} references unknown supply "${raw.supply}"`);
    }
    if (typeof raw.actor === "string" && !set.actors.has(raw.actor)) {
      fail("item", itemId, `${slot} references unknown actor "${raw.actor}"`);
    }
  };

  for (const item of set.items.all) {
    if (!set.categories.has(item.category)) {
      fail("item", item.id, `Unknown category "${item.category}"`);
    }
    if (item.ammo) {
      for (const ammoId of item.ammo.types) {
        if (!set.ammo.has(ammoId)) fail("item", item.id, `Unknown ammo "${ammoId}"`);
      }
    }
    checkNonNeg("item", item.id, "weight", item.weight);
    checkPos("item", item.id, "runSpeed", item.runSpeed);
    checkNonNeg("item", item.id, "drawTime", item.drawTime);
    checkPos("item", item.id, "stack", item.stack);
    if (item.fire) checkAction(item.id, "fire", item.fire);
    if (item.alt) checkAction(item.id, "alt", item.alt);
  }

  // 5. Projectiles -> Payloads (DamageType, Area, Status, Mine, Supply)
  for (const proj of set.projectiles.all) {
    checkPos("projectile", proj.id, "radius", proj.radius);
    const payload = proj.payload as unknown as Record<string, unknown> | undefined;
    if (payload) {
      if (typeof payload.damageType === "string" && !set.damageTypes.has(payload.damageType)) {
        fail("projectile", proj.id, `Payload references unknown damageType "${payload.damageType}"`);
      }
      if (typeof payload.area === "string" && !set.areas.has(payload.area)) {
        fail("projectile", proj.id, `Payload references unknown area "${payload.area}"`);
      }
      if (typeof payload.status === "string" && !set.statuses.has(payload.status)) {
        fail("projectile", proj.id, `Payload references unknown status "${payload.status}"`);
      }
      if (typeof payload.mine === "string" && !set.mines.has(payload.mine)) {
        fail("projectile", proj.id, `Payload references unknown mine "${payload.mine}"`);
      }
      if (typeof payload.supply === "string" && !set.supplies.has(payload.supply)) {
        fail("projectile", proj.id, `Payload references unknown supply "${payload.supply}"`);
      }
    }
  }

  // 6. Areas -> DamageType, Status (`duration: -1` is a permanent/infinite mode area like `zone` / `extraction`)
  for (const area of set.areas.all) {
    checkNonNeg("area", area.id, "radius", area.radius);
    if (area.duration !== -1) checkNonNeg("area", area.id, "duration", area.duration);
    const raw = area as unknown as Record<string, unknown>;
    if (typeof raw.damageType === "string" && !set.damageTypes.has(raw.damageType)) {
      fail("area", area.id, `Unknown damageType "${raw.damageType}"`);
    }
    if (typeof raw.status === "string" && !set.statuses.has(raw.status)) {
      fail("area", area.id, `Unknown status "${raw.status}"`);
    }
  }

  // 7. Actors -> Profiles, Brains
  const brainTable = set.brains();
  for (const actor of set.actors.all) {
    if (!set.profiles.has(actor.profile)) {
      fail("actor", actor.id, `Unknown resistance profile "${actor.profile}"`);
    }
    if (Object.keys(brainTable).length > 0 && !Object.hasOwn(brainTable, actor.brain)) {
      fail("actor", actor.id, `Unknown bot brain "${actor.brain}"`);
    }
    checkPos("actor", actor.id, "hp", actor.hp);
    checkPos("actor", actor.id, "radius", actor.radius);
    checkPos("actor", actor.id, "speed", actor.speed);
  }

  // 8. Buildings -> Profiles, Works
  for (const b of set.buildings.all) {
    if (!set.profiles.has(b.profile)) {
      fail("building", b.id, `Unknown resistance profile "${b.profile}"`);
    }
    checkPos("building", b.id, "hp", b.hp);
    checkNonNeg("building", b.id, "buildTime", b.buildTime);
    for (const w of b.works) {
      if (!set.hasWork(w.kind)) {
        fail("building", b.id, `Work kind "${w.kind}" has no registered mechanic`);
      }
    }
  }

  // 9. Vehicles, Drones, Mines, Emplacements, Units
  for (const v of set.vehicles.all) {
    if (!set.profiles.has(v.profile)) fail("vehicle", v.id, `Unknown profile "${v.profile}"`);
    checkPos("vehicle", v.id, "hp", v.hp);
    for (const m of v.mounts ?? []) {
      if (m.item && !set.items.has(m.item)) fail("vehicle", v.id, `Mount references unknown item "${m.item}"`);
    }
  }
  for (const d of set.drones.all) {
    if (!set.profiles.has(d.profile)) fail("drone", d.id, `Unknown profile "${d.profile}"`);
    checkPos("drone", d.id, "hp", d.hp);
  }
  for (const m of set.mines.all) {
    if (!set.profiles.has(m.body.profile)) fail("mine", m.id, `Unknown profile "${m.body.profile}"`);
    checkPos("mine", m.id, "body.hp", m.body.hp);
  }
  for (const e of set.emplacements.all) {
    for (const m of e.mounts) {
      if (m.item && !set.items.has(m.item)) {
        fail("emplacement", e.id, `Mount references unknown item "${m.item}"`);
      }
    }
  }
  for (const u of set.units.all) {
    if (!set.profiles.has(u.profile)) fail("unit", u.id, `Unknown profile "${u.profile}"`);
    if (u.item && !set.items.has(u.item)) fail("unit", u.id, `Unknown item "${u.item}"`);
    checkPos("unit", u.id, "hp", u.hp);
  }

  // 10. Modes -> Teams, Buildings
  if (opts.checkModes !== false) {
    for (const mode of Object.values(set.modes())) {
      for (const teamId of mode.teams) {
        if (!set.teams.has(teamId)) fail("mode", mode.id, `Unknown team "${teamId}"`);
      }
      for (const bId of mode.buildings ?? []) {
        if (!set.buildings.has(bId)) fail("mode", mode.id, `Unknown building "${bId}"`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}
