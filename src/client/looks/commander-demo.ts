/**
 * The commander's stand-in battle's roster (client/commander/demo.ts, `?commander=demo`): the design doc's six
 * spawners at tier 1 — what each sends, with what, how often, how many — and the names of their two branches a tier
 * up. Data, as a look is: it goes once the mode's own spawners and the unit core's UNITS stand in its place.
 */
import type { UnitRole } from "../commander/port";

export interface DemoSpawner {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  readonly price: number;
  readonly role: UnitRole;
  readonly item: string;
  readonly every: number;
  readonly squad: number;
}

/** The design's first roster (tier 1), as the demo's defs. */
export const DEMO_ROSTER: readonly DemoSpawner[] = [
  { id: "demo-barracks", name: "Barracks", blurb: "Riflemen · AK-47 and M4", price: 300, role: "infantry", item: "ak47", every: 9, squad: 5 },
  { id: "demo-rocket-range", name: "Rocket Range", blurb: "Rocket troops · RPG-7", price: 450, role: "infantry", item: "rpg7", every: 13, squad: 3 },
  { id: "demo-sniper-lodge", name: "Sniper Lodge", blurb: "Snipers · SSG 08", price: 400, role: "infantry", item: "ssg08", every: 14, squad: 2 },
  { id: "demo-field-hospital", name: "Field Hospital", blurb: "Medics · heal nearby squads", price: 350, role: "support", item: "sidearm", every: 15, squad: 2 },
  { id: "demo-motor-pool", name: "Motor Pool", blurb: "Pickups with a gunner", price: 700, role: "vehicle", item: "m249", every: 20, squad: 1 },
  { id: "demo-airfield", name: "Airfield", blurb: "Recon drones · mark targets", price: 900, role: "air", item: "scout-drone", every: 18, squad: 2 },
];

export const DEMO_BRANCHES: Readonly<Record<string, readonly [string, string]>> = {
  "demo-barracks": ["Assault squad", "Marksmen"],
  "demo-rocket-range": ["Tank hunters", "Grenadiers"],
  "demo-sniper-lodge": ["AWP snipers", "Spotters"],
  "demo-field-hospital": ["Combat medics", "Field engineers"],
  "demo-motor-pool": ["Humvees", "Troop trucks"],
  "demo-airfield": ["HE drones", "Interceptors"],
};
