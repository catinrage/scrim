/**
 * Generic scriptable 3D entity (`kind = "custom"`): a data-driven world object spawned and controlled
 * entirely by server SDK scripts (`world.spawnEntity(...)`).
 *
 * Supports:
 * - Built-in visual shapes ("flag" with real billowing cloth, "beacon", "crate", "orb", "pillar", "pad")
 *   OR any registered 3D SDF model id (`models.define(...)` / package `data/models.json`).
 * - Carrier attachment (`carrier` soldier id + `slot`: "back" | "hand" | "head" | "overhead"), automatically
 *   following the carrier every tick and cleanly detaching when the carrier dies or leaves.
 * - Instant or channeled `E` interaction (`interactable`, `prompt`, `interactRadius`, `interactTime`), emitting
 *   the `"entityInteract"` sim event so scripts handle objectives (flags, terminals, safes, crates, quests) with
 *   zero hardcoded native mode code.
 * - Optional real dynamic light (`lightRadius`, `lightIntensity`, `color`) and map-wide objective visibility (`everywhere`).
 */
import * as smath from "../../core/smath";
import { NO_ITEM } from "../items/inventory";
import { LAYER, PHASE, type Entity, type EntityKindDef } from "./entity";

export const CUSTOM_ENTITY_KIND = "custom";

/** Maximum number of simultaneous script-spawned custom entities in a match. */
export const CUSTOM_ENTITIES_MOST = 128;

export interface CustomEntity extends Entity {
  readonly kind: typeof CUSTOM_ENTITY_KIND;
  /** Built-in shape ("flag" | "beacon" | "crate" | "orb" | "pillar" | "pad") OR registered 3D SDF model id. */
  shape: string;
  /** Script-assigned tag (e.g. "flag-0", "safe-main", "loot-crate"). */
  tag: string;
  /** Optional short display label. */
  label: string;
  /** Hex color tint (e.g. "#e84a3c"). */
  color: string;
  /** Public objective state string ("home", "carried", "dropped", "active", etc.). */
  state: string;
  /** Visual / collider radius in metres. */
  radius: number;
  /** Visual height in metres. */
  height: number;
  /** True when acting as a soft obstacle. */
  solid: boolean;
  /** Soldier id carrying this entity (-1 = free in the world). */
  carrier: number;
  /** Attachment slot when carried ("back" | "hand" | "head" | "overhead"). */
  slot: string;
  /** True when living players can press/hold E to interact with this entity. */
  interactable: boolean;
  /** Prompt shown in HUD when in reach (e.g. "Pick up Flag"). */
  prompt: string;
  /** Maximum interaction distance in metres (0.5..5). */
  interactRadius: number;
  /** Hold duration in seconds (0 = instant E press, > 0 = channeled E hold). */
  interactTime: number;
  /** Dynamic point light radius in metres (0 = no light). */
  lightRadius: number;
  /** Dynamic point light intensity (0..4). */
  lightIntensity: number;
  /** True when the interest filter reveals this entity everywhere (objective marker). */
  everywhere: boolean;
}

const SLOT_OFFSET: Readonly<Record<string, { readonly back: number; readonly z: number }>> = {
  back: { back: 0.22, z: 0.9 },
  hand: { back: -0.35, z: 1.05 },
  head: { back: 0, z: 1.85 },
  overhead: { back: 0, z: 2.3 },
};

export const CUSTOM_ENTITY: EntityKindDef<CustomEntity> = {
  id: CUSTOM_ENTITY_KIND,
  phase: PHASE.Loose,
  layers: LAYER.Interact,
  extent: (e) => Math.max(0.5, e.radius),
  interpolate: true,
  roundScoped: true,
  step(ctx, e) {
    if (e.carrier < 0) return;
    const s = ctx.state.soldiers.find((o) => o.id === e.carrier);
    if (!s || !s.alive) {
      e.carrier = -1;
      e.z = 0;
      if (e.state === "carried") e.state = "dropped";
      ctx.world.moved(e);
      return;
    }
    const off = SLOT_OFFSET[e.slot] ?? SLOT_OFFSET.back!;
    e.x = s.x - smath.cos(s.aim) * off.back;
    e.y = s.y - smath.sin(s.aim) * off.back;
    e.z = off.z;
    e.angle = s.aim;
    ctx.world.moved(e);
  },
  interact: {
    reach: 5,
    hold: 0,
    prompt: "interact",
    can(_ctx, s, e) {
      if (!e.interactable || e.carrier >= 0 || !s.alive) return false;
      return smath.hypot(e.x - s.x, e.y - s.y) <= e.interactRadius;
    },
    channel(_ctx, _s, e) {
      return e.interactTime > 0 ? { what: "custom-interact", tool: NO_ITEM, time: e.interactTime } : null;
    },
    use(ctx, s, e) {
      ctx.emit("entityInteract", { entityId: e.id, soldierId: s.id, tag: e.tag, label: e.label, x: e.x, y: e.y });
    },
    done(ctx, s, e) {
      ctx.emit("entityInteract", { entityId: e.id, soldierId: s.id, tag: e.tag, label: e.label, x: e.x, y: e.y });
    },
  },
};
