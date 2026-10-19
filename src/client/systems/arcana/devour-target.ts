/** Draw ranges of loose objects and fallen bodies; only visible draws become a consumption afterimage. */
import type { DrawLists } from "../../frame-builder";

export interface DevourTarget {
  key: string;
  x: number;
  y: number;
  z: number;
  owner: number;
  team: number;
  first: number;
  count: number;
  consumed: boolean;
}

export function devourTarget(out: DrawLists, key: string, at: { x: number; y: number; z: number }, owner: number, team: number, first: number, consumed = false): void {
  out.devour.push({ key, x: at.x, y: at.y, z: at.z, owner, team, first, count: out.entities.items.length - first, consumed });
}
