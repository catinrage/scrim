/**
 * First-party Scrim game packages (`M4.8`): modular descriptors grouping Scrim's built-in modes,
 * kits, and content sets cleanly under `src/games/`.
 */
import type { GamePackage } from "../engine";
import { ACTOR_DEFS } from "../sim/content/actors";
import { AMMO_DEFS } from "../sim/content/ammo";
import { AREA_DEFS } from "../sim/content/areas";
import { CATEGORY_DEFS } from "../sim/content/categories";
import { DAMAGE_TYPE_DEFS } from "../sim/content/damage-types";
import { DIFFICULTY_DEFS } from "../sim/content/difficulties";
import { LEGACY_ITEMS } from "../sim/content/items-legacy";
import { MATERIAL_DEFS } from "../sim/content/materials";
import { PING_DEFS } from "../sim/content/pings";
import { PROFILE_DEFS } from "../sim/content/profiles";
import { GRENADE_PROJECTILES } from "../sim/content/projectiles";
import { STATUS_DEFS } from "../sim/content/statuses";
import { TEAM_DEFS } from "../sim/content/teams";
import { SANDBOX } from "../sim/teams/mode-sandbox";
import { TDM } from "../sim/teams/mode-tdm";
import { DM } from "../sim/teams/mode-dm";
import { ELIMINATION } from "../sim/teams/mode-elimination";
import { STRIKE, STRIKE_PRACTICE } from "../sim/teams/mode-strike";
import { HEIST } from "../sim/teams/mode-heist";
import { BATTLE_ROYALE } from "../sim/teams/mode-br";
import { NIGHTFALL } from "../sim/teams/mode-nightfall";
import { CTF } from "../sim/teams/mode-ctf";
import { BEACON } from "../sim/teams/mode-beacon";
import { BASEWAR } from "../sim/teams/mode-basewar";
import { TUTORIAL } from "../sim/teams/mode-tutorial";

/** Core Scrim soldier & tactical base package (required by first-party Scrim shooter modes). */
export const SCRIM_CORE_PACKAGE: GamePackage = {
  id: "scrim-core",
  name: "Scrim Core Tactical",
  content: {
    categories: CATEGORY_DEFS,
    ammo: AMMO_DEFS,
    items: LEGACY_ITEMS,
    damageTypes: DAMAGE_TYPE_DEFS,
    profiles: PROFILE_DEFS,
    statuses: STATUS_DEFS,
    materials: MATERIAL_DEFS,
    teams: TEAM_DEFS,
    projectiles: GRENADE_PROJECTILES,
    areas: AREA_DEFS,
    botDifficulties: DIFFICULTY_DEFS,
    actors: ACTOR_DEFS,
    pings: PING_DEFS,
  },
};

/** First-party Scrim game catalogue (each built on `src/engine/` + `src/kits/`). */
export const SCRIM_FIRST_PARTY_MODES = {
  sandbox: SANDBOX,
  tdm: TDM,
  dm: DM,
  elimination: ELIMINATION,
  strike: STRIKE,
  "strike-practice": STRIKE_PRACTICE,
  heist: HEIST,
  "battle-royale": BATTLE_ROYALE,
  nightfall: NIGHTFALL,
  ctf: CTF,
  beacon: BEACON,
  basewar: BASEWAR,
  tutorial: TUTORIAL,
} as const;
