/**
 * The `areas` client system (foundation P5, F5): what the world's areas show
 * — smoke clouds are the effects' (effects-blasts.ts); the rest come with
 * their looks.
 *
 * Debug (`__echo.ext.areas`, for scenarios and the console): `add(o)` puts an
 * area straight into the world as it would be `o.age` s after it started (a
 * sandbox action, as a debug teleport is: no events but the world's), `start`
 * starts one as play does (its events), `clear(def?)` ends them (all, or one
 * definition's), `list()` and `get(id)` read them; `blast(x, y, item?)` sets
 * an item's blast off there (an HE by default: the walls scenario).
 */
import { AREA, endArea, spawnArea, startArea, type AreaEntity, type AreaFields } from "../../sim/areas/area";
import { AREAS, PROJECTILES } from "../../sim/content";
import { blast } from "../../sim/projectiles/blast";
import { registerDebug } from "../debug-ext";
import type { ClientContext, ClientSystem } from "../system";

/** What `__echo.ext.areas.add` takes: where, which definition (default: a smoke cloud), whose, and any of the record's fields. */
export interface AreaSpec extends AreaFields {
  readonly x: number;
  readonly y: number;
  readonly def?: string;
  readonly owner?: number;
  readonly team?: number;
  readonly item?: string;
}

export function areasSystem(): ClientSystem {
  return {
    name: "areas",
    attach(ctx: ClientContext) {
      const sim = ctx.sim;
      registerDebug("areas", {
        add: (o: AreaSpec): number => {
          // A cloud unless it says: the first area that hides what is behind it.
          const def = o.def !== undefined ? AREAS.get(o.def) : AREAS.all.find((d) => d.sight !== undefined)!;
          return spawnArea(sim, def, { x: o.x, y: o.y, owner: o.owner ?? -1, team: o.team ?? -1, item: o.item ?? def.id, source: -1 }, o).id;
        },
        start: (def: string, x: number, y: number, owner = -1): number => {
          const s = sim.soldier(owner);
          return startArea(sim, def, { x, y, owner, team: s?.team ?? -1, item: def, source: -1 }).id;
        },
        clear: (def?: string): number => {
          const ending = sim.world.all(AREA).filter((a) => def === undefined || a.def === def);
          for (const a of ending) endArea(sim, a, "removed");
          return ending.length;
        },
        list: (): AreaEntity[] => sim.world.all(AREA).map((a) => JSON.parse(JSON.stringify(a)) as AreaEntity),
        get: (id: number): AreaEntity | null => {
          const e = sim.world.get(id);
          return e?.kind === AREA.id ? (e as AreaEntity) : null;
        },
        blast: (x: number, y: number, item?: string, z = 0): boolean => {
          // The first projectile whose payload is a blast unless one is named (content, not an id in code).
          const def = item !== undefined ? PROJECTILES.find(item) : PROJECTILES.all.find((p) => p.payload.kind === "blast");
          if (def?.payload.kind !== "blast") return false;
          blast(sim, { id: -1, owner: -1, team: -1, item: def.id, x, y, z }, def.payload);
          return true;
        },
      });
    },
  };
}
