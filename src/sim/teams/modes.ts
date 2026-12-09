/**
 * Built-in game modes wiring (`sim/teams/mode-registry.ts` holds the pure leaf registry).
 * Importing this module registers all built-in modes lazily and re-exports the full mode registry API.
 */
import { BASEWAR } from "./mode-basewar";
import { BEACON } from "./mode-beacon";
import { BATTLE_ROYALE } from "./mode-br";
import { CTF } from "./mode-ctf";
import { DEADWATCH } from "./mode-deadwatch";
import { DM } from "./mode-dm";
import { ELIMINATION } from "./mode-elimination";
import { HEIST } from "./mode-heist";
import { NIGHTFALL } from "./mode-nightfall";
import { SANDBOX } from "./mode-sandbox";
import { SCRIPTED } from "./mode-scripted";
import { SHARDFALL_DEMO_MODE, SHARDFALL_MODE } from "./mode-shardfall";
import { STRIKE, STRIKE_PRACTICE } from "./mode-strike";
import { TDM } from "./mode-tdm";
import { TUTORIAL } from "./mode-tutorial";
import { WILDCARD_MODE } from "./mode-wildcard";
import { registerMode, setModesLoader } from "./mode-registry";

export {
  addTestMode,
  botLampsOn,
  botThinks,
  brainFor,
  comesLate,
  DEFAULT_MODE,
  homeOf,
  isFrozen,
  joinedMode,
  knobTakes,
  loadoutFor,
  modeById,
  modeHasTools,
  modeHurries,
  modeLinks,
  modeOf,
  modes,
  NO_SHOP,
  orderOf,
  registerMode,
  relationsOf,
  removeTestMode,
  respawnDelayOf,
  retuneMode,
  seatOf,
  setModesLoader,
  shopOf,
  spawnFor,
  stepMode,
  toolsOn,
  unitDiedFor,
  watchersOf,
  type GameModeDef,
  type JsonValue,
  type ModeInPlay,
  type ModeOptions,
  type ModeState,
  type UnitDeath,
} from "./mode-registry";

setModesLoader(() => {
  for (const m of [
    SANDBOX,
    TDM,
    DM,
    ELIMINATION,
    HEIST,
    STRIKE,
    STRIKE_PRACTICE,
    BEACON,
    NIGHTFALL,
    CTF,
    DEADWATCH,
    WILDCARD_MODE,
    SHARDFALL_MODE,
    SHARDFALL_DEMO_MODE,
    TUTORIAL,
    BASEWAR,
    BATTLE_ROYALE,
    SCRIPTED,
  ]) {
    registerMode(m);
  }
});
