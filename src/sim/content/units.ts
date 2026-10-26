/**
 * The units of the base-war mode (UNITS; sim/units/): tier 1 of the design's six spawners and the Barracks' tier 2.
 * Every number is a first guess, there to be tuned in play.
 */
import type { UnitDef } from "../units/types";

/** A soldier's body on foot: the defaults every infantry unit starts from. */
const FOOT = {
  hp: 100,
  profile: "dummy",
  radius: 0.4,
  height: 1.8,
  lift: 0,
  speed: 3.2,
  turn: 6,
  bonus: {},
  heal: 0,
  healRange: 0,
  flies: false,
} as const;

export const UNIT_DEFS: readonly UnitDef[] = [
  { ...FOOT, id: "rifleman", name: "Riflemen", item: "ak47", range: 22, sight: 30, tags: ["infantry"], priority: ["infantry", "vehicle", "building"], bounty: 10, squad: 4 },
  {
    ...FOOT,
    id: "rocket-trooper",
    name: "Rocket troops",
    item: "rpg7",
    range: 28,
    sight: 34,
    tags: ["infantry", "anti-vehicle"],
    priority: ["vehicle", "building", "infantry"],
    bonus: { vehicle: 1.5 },
    bounty: 14,
    squad: 3,
  },
  { ...FOOT, id: "sniper", name: "Snipers", item: "ssg08", hp: 90, range: 45, sight: 50, tags: ["infantry"], priority: ["support", "infantry", "vehicle", "building"], bounty: 14, squad: 2 },
  { ...FOOT, id: "medic", name: "Medics", item: "p2000", hp: 90, range: 18, sight: 24, tags: ["infantry", "support"], priority: ["infantry", "vehicle", "building"], bounty: 12, squad: 2, heal: 6, healRange: 6 },
  {
    ...FOOT,
    id: "pickup-gunner",
    name: "Pickup with a gunner",
    item: "m2",
    hp: 450,
    profile: "light-vehicle",
    radius: 1.3,
    height: 1.6,
    speed: 5,
    turn: 3,
    range: 30,
    sight: 36,
    tags: ["vehicle"],
    priority: ["infantry", "vehicle", "building"],
    bounty: 25,
    squad: 1,
  },
  {
    ...FOOT,
    id: "recon-drone",
    name: "Recon drones",
    item: "",
    hp: 60,
    profile: "drone",
    height: 0.4,
    lift: 6,
    speed: 7,
    range: 0,
    sight: 30,
    tags: ["air", "recon"],
    priority: [],
    bounty: 8,
    squad: 1,
    flies: true,
  },
  { ...FOOT, id: "assault", name: "Assault squad", item: "mp9", hp: 110, speed: 3.6, range: 14, sight: 24, tags: ["infantry"], priority: ["infantry", "vehicle", "building"], bounty: 12, squad: 4 },
  { ...FOOT, id: "marksman", name: "Marksmen", item: "g3sg1", range: 38, sight: 44, tags: ["infantry"], priority: ["infantry", "support", "vehicle", "building"], bounty: 13, squad: 3 },
];
