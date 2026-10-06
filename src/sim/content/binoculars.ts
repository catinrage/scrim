/**
 * Binoculars (the owner's ask: "a Binoculars item that lets its holder see far, like how sniper scopes work"). They
 * are a scope with nothing to shoot: Alt raises them to the eyes through the scopes' two levels and off
 * (sim/items/zoom.ts), so the view is pushed far along the aim exactly as a scope pushes it — the same screen, the same
 * sight and fog rules (sim/perception/screen.ts) — and a soldier looking through them walks slowly (their zoom's
 * `speed`: sim/items/scoped-speed.ts); a switch, a drop or death lowers them. Both hands hold them, so there is no
 * Fire. Carried in the kit pouch (key 7); dropped with G, flung at death when in hand. Bots never pick them to fight
 * with (no `bot` hints). Their look: client/looks/equipment/binoculars.ts. APPEND ONLY.
 */
import type { ItemDef } from "../items/types";

export const BINOCULARS: ItemDef = {
  id: "binoculars",
  name: "Binoculars",
  category: "consumable",
  tags: ["gear", "optics"],
  // A 7 × 50 field pair, rubber-armoured: under a kilogram.
  weight: 0.9,
  runSpeed: 5.0,
  drawTime: 0.45,
  stack: 1,
  droppable: true,
  aim: "chest",
  // Two levels, as the snipers' scopes; looking through them keeps 0.4 of the run speed (2 m/s: a slow walk, the AWP's scoped pace).
  alt: { kind: "zoom", levels: 2, speed: 0.4 },
};

export const BINOCULAR_ITEMS: readonly ItemDef[] = [BINOCULARS];
