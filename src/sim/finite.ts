/**
 * Finite guards (docs/plan M3.9, completing defect A10): every number in the
 * sim's state is finite. Where one is not — a NaN speed, a position at
 * infinity — a blow does nothing for ever, a tile loop never ends, and a
 * state no longer survives a wire (JSON writes it as null).
 *
 * The sim keeps them out at its doors: a blow and a heal that are not numbers
 * are refused (sim/damage/), an action is checked before it is logged
 * (sim/actions.ts), and every loop over the tiles round a body ends whatever
 * it is given (sim/collision.ts `tileRange`). `assertFinite(state)` is the
 * net under all of that: a test's soak, and a server after each step (debug)
 * or each second, find the first number that got through and say where it is
 * — a third of a tick's cost for a 5 v 5 state.
 */
import type { SimState } from "./state";

/** Is every number in a plain value finite? */
function allFinite(v: unknown): boolean {
  if (typeof v === "number") return v - v === 0;
  if (v === null || typeof v !== "object") return true;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) if (!allFinite(v[i])) return false;
    return true;
  }
  const o = v as Record<string, unknown>;
  for (const k in o) if (!allFinite(o[k])) return false;
  return true;
}

/** Where the first number that is not finite is: "soldiers[2] (id 5).vx is NaN". */
function locate(v: unknown, path: string): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? null : `${path} is ${v}`;
  if (v === null || typeof v !== "object") return null;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const item: unknown = v[i];
      const id = item !== null && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
      const bad = locate(item, `${path}[${i}]${typeof id === "number" ? ` (id ${id})` : ""}`);
      if (bad) return bad;
    }
    return null;
  }
  const o = v as Record<string, unknown>;
  for (const k in o) {
    const bad = locate(o[k], path === "" ? k : `${path}.${k}`);
    if (bad) return bad;
  }
  return null;
}

/** The first number in a plain value that is not finite, by its path, or null when every one is. */
export function nonFinite(v: unknown, path = ""): string | null {
  return allFinite(v) ? null : locate(v, path);
}

/** Throws, naming it, when a number in the state is NaN or ±Infinity. */
export function assertFinite(state: SimState): void {
  if (allFinite(state)) return;
  throw new Error(`The sim's state holds a number that is none at tick ${state.tick}: ${locate(state, "")}`);
}
