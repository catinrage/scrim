/**
 * The `switch` entity kind (docs/plan M14: "lamps with switches, and one fuse box"): a box on a wall where the map
 * placed one (`SPAWNERS` "switch", sim/placements.ts), linked by its circuits' names to the lamps it works
 * (sim/lamps/lamps.ts `lampsOn`), configured by its definition (SWITCHES, content/switches.ts).
 *
 * - E at it throws it: its lamps go dark when any of them burned by it, and come back when none did — so two switches
 *   on one circuit both work, and a switch is "on" while any lamp of its is (`switchOn`: nothing is kept on the
 *   entity). A definition that asks for it (a fuse box) takes a held E first (sim/world/interact.ts).
 * - What it drives is its definition's: the lamps' own switch (LAMP.Off), or their power (LAMP.Cut: dark whatever
 *   their switches say, until the box is reset).
 * - A `lamp` event says who threw what, which way, and how many lamps changed; its click is a noise (sim/noise.ts).
 *
 * It never steps. Anyone may use it: a thief to make the dark, a guard to bring the light back.
 */
import * as smath from "../../core/smath";
import { SWITCHES } from "../content";
import type { SimContext, SimRead } from "../context";
import { traceTiles } from "../hitscan";
import { NO_ITEM } from "../items/inventory";
import type { EntityPlacement } from "../map-placements";
import { makeNoise } from "../noise";
import type { Soldier } from "../state";
import { LAYER, type EntityKindDef, type HoldDef } from "../world/entity";
import { allDark, lampsOn, LAMP, setLamps, type LampBit } from "./lamps";
import type { SwitchDef, SwitchEntity } from "./types";
import type { Known } from "../known";

/** How near a soldier's centre must be to throw one (m). */
export const SWITCH_REACH = 1.3;
/** A placement within this of a wall behind it (m, against its facing) is hung on that wall, this far off its face. */
const MOUNT = { reach: 1, off: 0.04 } as const;

/** The bit of its lamps a definition drives. */
const bitOf = (def: SwitchDef): LampBit => (def.drives === "power" ? LAMP.Cut : LAMP.Off);

export const SWITCH: EntityKindDef<SwitchEntity> = {
  id: "switch",
  layers: LAYER.Interact,
  extent: () => SWITCH_REACH,
  interpolate: false,
  roundScoped: false,
  interact: {
    reach: SWITCH_REACH,
    hold: 0,
    prompt: "switch",
    can: (_ctx, s) => s.alive,
    use: throwSwitch,
    channel: holdFor,
    done: throwSwitch,
  },
};

/** Is it on: does any lamp of its burn as far as it is concerned? (One with no lamp at all is on, and stays so.) */
export function switchOn(ctx: Pick<SimRead, "state" | "map">, e: Readonly<Known<SwitchEntity>>): boolean {
  return !allDark(ctx.state, lampsOn(ctx.map, e.circuit), bitOf(SWITCHES.get(e.def)));
}

/** The held E it asks for now — its definition's seconds to turn it off, or back on —, or null: a press. */
function holdFor(ctx: SimContext, _s: Soldier, e: SwitchEntity): HoldDef | null {
  const def = SWITCHES.get(e.def);
  const on = switchOn(ctx, e);
  const time = on ? def.offTime : def.onTime;
  return time > 0 ? { what: `${def.drives}-${on ? "off" : "on"}`, time, tool: NO_ITEM } : null;
}

/** `s` throws it: its lamps dark if any burned by it, else back; `lamp` says so, and its click is heard. */
export function throwSwitch(ctx: SimContext, s: Soldier, e: SwitchEntity): void {
  const def = SWITCHES.get(e.def);
  const dark = switchOn(ctx, e);
  const count = setLamps(ctx, lampsOn(ctx.map, e.circuit), bitOf(def), dark);
  ctx.emit("lamp", { soldierId: s.id, entityId: e.id, def: def.id, on: !dark, circuit: e.circuit, count, x: e.x, y: e.y, z: e.z });
  makeNoise(ctx, { x: e.x, y: e.y, z: e.z, reach: def.noise, by: s.id, source: def.id, sourceId: e.id });
}

/**
 * A switch where placement `p` puts it, facing its angle (out of its wall): of the definition its `params.def` names
 * (the first when it names none), working the circuits its `params.circuit` names (none: every lamp). With a wall
 * within reach behind it, it hangs on that wall's face; its id is from the map's range.
 */
export function placeSwitch(ctx: SimContext, p: EntityPlacement): SwitchEntity {
  const named = p.params?.def;
  const def = (typeof named === "string" ? SWITCHES.find(named) : undefined) ?? SWITCHES.all[0]!;
  const circuit = p.params?.circuit;
  const at = onWall(ctx, p.x, p.y, p.angle);
  return ctx.world.place(SWITCH, {
    x: at.x,
    y: at.y,
    z: def.height,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: p.angle,
    owner: -1,
    team: -1,
    def: def.id,
    circuit: typeof circuit === "string" ? circuit : "",
  });
}

/** Where a thing at (x, y) facing `angle` hangs: on the face of the wall just behind it, or where it is with none. */
export function onWall(ctx: Pick<SimContext, "map">, x: number, y: number, angle: number): { x: number; y: number } {
  const fx = smath.cos(angle);
  const fy = smath.sin(angle);
  const hit = ctx.map.isSolid(Math.floor(x), Math.floor(y)) ? null : traceTiles(ctx.map, x, y, -fx, -fy, MOUNT.reach);
  if (!hit) return { x, y };
  // On the face it struck, out along that face's own normal (a placement turned a little off the wall's still sits flat).
  return { x: hit.x + hit.nx * MOUNT.off, y: hit.y + hit.ny * MOUNT.off };
}
