/**
 * Scrim's script API, v1 — module "scrim": what a script of the server's imports (`import { on, players } from
 * "scrim"`), or finds as the global `scrim`. Layer 1, every number (`rules`, `items`, `Player.tune`); layer 2, every
 * event and every intervention (`on`, `hook`); layer 3, every thing (`players`, `world`, `match`, timers, stores,
 * commands, words to players). The screen (panels, menus), content of the script's own and maps come in later
 * versions of the API, as additions.
 *
 * A script runs on the server only, inside the match's tick, in an engine of its own: no clock, no `Math.random`, no
 * timers or I/O of the host's — the match's time, its own dice and the match's maths instead (`tick`, `dice`,
 * `math`), so that a match with scripts replays exactly. What must outlive a snapshot is kept in `store`, `saved`,
 * `player.data`. A script that throws, or runs past its budget, changes nothing that time and is told so in the
 * server's log; one that keeps doing it is stopped, and the match goes on.
 *
 * This file is the API: scrim.d.ts is made from it (tools/script-api.ts), and tests/script-api-compat.test.ts pins it.
 */
export { API_VERSION, TICK_RATE, dice, log, math, scriptId, seconds, tick, warn, type Dice, type ScrimMath } from "./core";
export { on, onAny, type ScrimEventType, type ScrimEvents } from "./events";
export {
  hook,
  type BuyProposal,
  type ChatProposal,
  type DamageProposal,
  type DeathProposal,
  type DropProposal,
  type FireProposal,
  type FootstepProposal,
  type HealProposal,
  type HookAnswer,
  type HookPoint,
  type HurtProposal,
  type InteractProposal,
  type JoinProposal,
  type MatchEndProposal,
  type NoiseProposal,
  type PickupProposal,
  type ReloadProposal,
  type RespawnProposal,
  type RoundPhaseProposal,
  type ScrimHooks,
  type SpawnProposal,
  type StatusApplyProposal,
  type StatusExpireProposal,
  type StepInfo,
  type TeamChangeProposal,
  type TimedHooks,
  type ZoneCrossing,
} from "./hooks";
export { Player, player, players, type CarriedItem, type ControlMode, type PlayerData, type PlayerFilter, type PlayerTune, type BotDirective } from "./players";
export { Entity, world, type CustomEntitySpec, type EntityAttachSlot, type EntityInteractOptions, type MapInfo, type MapRegion, type SpawnPoint, type ZoneShape } from "./world";
export { match, type HudMode, type HudOptions, type MatchStateInfo, type MatchStatePatch, type TeamInfo, type TeamRelation } from "./match";
export { defineRule, items, rules, type ItemTune, type RuleSpec, type ScriptRule } from "./rules";
export { fetch, onFetch, cancelFetch, type FetchOptions, type FetchResult, type FetchResponse } from "./fetch";
export { database, type SqlValue, type SqlParams, type SqlStatement, type SqlResult } from "./database";
export { saved, show, store, type Store } from "./store";
export { after, every, timer, type Timer } from "./timers";
export { announce, centerPrint, command, say, sayTeam, type CommandFn } from "./chat";
export type { Json, Off, RuleValue, Stamp, Vec, Visibility } from "./types";

export { screen, type GameScreen, type ScreenOffer, type ScreenAction, type ScreenMarker, type ScreenCreature, type ScreenSquad, type ScreenSquadItem } from "./screen";

export type { ControlProposals } from "./control-hooks";

export type { RayPoint, RayHit, TileInfo, TileEdit, ProjectileOptions, BuildingOptions } from "./world-tools";

export { input, type ActionSpec } from "./input";
export { audio, effects, type SoundId, type EffectId, type MediaOptions } from "./media";
export {
  vfx,
  type VfxParticleShape,
  type VfxDecalStyle,
  type VfxParticleLayerSpec,
  type VfxShockLayerSpec,
  type VfxLightLayerSpec,
  type VfxBeamLayerSpec,
  type VfxDecalLayerSpec,
  type VfxLayerSpec,
  type VfxRecipeSpec,
  type VfxEmitOptions,
  type DynamicLightSpec,
  type PersistentBeamSpec,
  type PersistentDecalSpec,
} from "./vfx";
export type { PanelSpec, MenuSpec, DialogSpec, WidgetBar, WidgetButton } from "./widgets";

export { actors, models, type ActorSpec, type ItemSpec } from "./content";
export { bot, type BotApi, type BotMoveOptions, type BotRole, type BotScriptOrder } from "./bot";
export { graphics, type PostOverride, type AtmosphereOverride, type CameraOverride, type ShaderUniformValue, type ShaderUniforms } from "./graphics";
export { tables, ui, type SyncTables, type UiApi, type UiEventFn } from "./ui";
