/**
 * The sandbox panel's Vehicles group (docs/tracks/vehicles.md): a button for every vehicle there is (VEHICLES: "Spawn
 * pickup", "Spawn Humvee") — put down ahead of the player, facing the way it aims, where there is room for its hull
 * (the first clear spot 5–12 m out, else nearer) — and "Remove vehicles" (every vehicle and wreck off the map, their
 * crews stepping out). `vehicleSpot` is the pure half (tests), `vehiclesPicker` its DOM.
 */
import { VEHICLES } from "../sim/content";
import type { Sim } from "../sim/sim";
import { roomForHull } from "../sim/vehicles/vehicle";
import { el } from "./dom";
import type { Control } from "./form";

/** How far ahead of the player a vehicle is put down (m): tried in this order. */
const AHEAD = [6, 7.5, 9, 10.5, 12, 4.5];
/** How far to either side is tried at each distance (m). */
const ASIDE = [0, 2.5, -2.5];

/** Where a vehicle of `def` goes for soldier `id` (null: no room anywhere near, or nobody there). */
export function vehicleSpot(sim: Sim, id: number, def: string): { x: number; y: number; angle: number } | null {
  const s = sim.soldier(id);
  const d = VEHICLES.find(def);
  if (!s || !d) return null;
  const angle = s.aim;
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  for (const ahead of AHEAD) {
    for (const aside of ASIDE) {
      const x = s.x + c * ahead - n * aside;
      const y = s.y + n * ahead + c * aside;
      if (roomForHull(sim, d, x, y, angle)) return { x, y, angle };
    }
  }
  return null;
}

/** How long a refused click shows on its button (ms). */
const FLASH_MS = 600;

/** The Vehicles group: `sim()` the game's sim, `me()` the player's soldier id. */
export function vehiclesPicker(sim: () => Sim, me: () => number): Control {
  const node = el("fieldset", "group vehicles");
  node.dataset.ui = "vehicles";
  node.append(el("legend", "group-title", "Vehicles"));
  const buttons = new Map<HTMLButtonElement, string>();
  for (const def of VEHICLES.all) {
    if (def.id.startsWith("test-")) continue;
    const b = el("button", "text-button vehicle-spawn", `Spawn ${def.name}`);
    b.type = "button";
    b.dataset.control = `spawn-${def.id}`;
    buttons.set(b, def.id);
    node.append(b);
  }
  const remove = el("button", "text-button vehicle-remove", "Remove vehicles");
  remove.type = "button";
  remove.dataset.control = "remove-vehicles";
  node.append(remove);
  const flash = (b: HTMLElement, cls: string): void => {
    b.classList.add(cls);
    setTimeout(() => b.classList.remove(cls), FLASH_MS);
  };
  node.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b || !node.contains(b)) return;
    if (b === remove) {
      flash(b, sim().removeVehicles() > 0 ? "is-done" : "is-refused");
      return;
    }
    const def = buttons.get(b);
    const at = def ? vehicleSpot(sim(), me(), def) : null;
    flash(b, at && def && sim().spawnVehicle(def, at.x, at.y, at.angle, true) ? "is-done" : "is-refused");
  });
  return { node, key: "vehicles", sync: () => {} };
}
