# Custom-game hooks (SDK 1.10)

Import `hook` from `"scrim"`. Names beginning with **before** run before the named operation; names beginning with **after** report its completion.
`beforeStep` and `beforeServerStop` are notifications too: their return values are ignored. Return nothing to continue,
`null` to cancel, or an object containing the documented replacement fields. Changes are validated; identities and
unknown fields cannot be replaced. Multiple scripts run in attachment order. A thrown/over-budget hook leaves its
proposal unchanged, uses the existing failure budget, and can disable that script.

```ts
import { hook } from "scrim";
hook("beforeWeaponSwitch", p => p.toUid === -1 ? null : undefined);
// The existing on("switch", ...) reports the completed switch.
```

All 64 preferred names are listed below. The previous names remain deprecated aliases in SDK 1.x;
old and new names share registration order, cancellation, removal and failure behavior. This is a naming change;
it does not add a second callback phase. Completed-event names such as `on("switch", ...)` keep their existing names.
The generated [SDK types](../types/scrim.d.ts) include each hook's exact fields.

| Hook | Deprecated alias | When it fires and what it controls |
| --- | --- | --- |
| `beforeDamage` | `damage` | Before resistance/armour; change damage or cancel the entire blow. |
| `beforeHurt` | `hurt` | After soldier armour calculation, before deducting health/armour; change hp/armour or cancel deductions. |
| `beforeHeal` | `heal` | Before healing; change amount or cancel. |
| `beforeStatusApply` | `statusApply` | Before applying a status dose; change amount/hold or cancel. |
| `beforeStatusExpire` | `statusExpire` | Before removing a faded status; change hold to keep it. Cancel keeps it one more tick. |
| `beforeStep` | `preStep` | At the beginning of a simulation step, after queued actions/time advancement, before thinking and movement. Notification; return values are ignored. |
| `afterStep` | `postStep` | After simulation work and event delivery, before the host finishes its tick callbacks. Notification; return values are ignored. |
| `beforeJoin` | `join` | Before adding a soldier; change team or cancel admission. |
| `beforeSpawnFinalize` | `spawn` | Before spawn finalization and its event. Respawns are proposed before placement; joins/rounds after mode placement. Change position, protection or kit; only a dead-player respawn can be cancelled. |
| `beforeDeath` | `death` | Before a player dies; change killer/source/headshot. Cancel leaves 1 hp (earlier hit/armour effects remain). |
| `beforeRespawnDelay` | `respawnDelay` | Before assigning the dead player's respawn delay. Change delay (-1: kept down); cancellation retains the mode's delay. |
| `beforeFire` | `fire` | Before firing a round/blow; change damage/spreadScale or cancel the shot (trigger cycling may remain). |
| `beforeReload` | `reload` | Before starting a reload; cancel prevents starting. |
| `beforePickup` | `pickup` | Before picking up a loose item; change mag/reserve or cancel. |
| `beforeDrop` | `drop` | Before an item becomes loose; change speed. Cancel discards the item instead of spawning a drop. |
| `beforeInteract` | `interact` | Before E acts on an interactable; cancel prevents the interaction. |
| `beforeBuy` | `buy` | Before purchasing; change price/refusal or cancel the purchase. |
| `beforeFootstep` | `footstep` | Before making a footstep; change loud/far or cancel its sound. |
| `beforeNoise` | `noise` | Before gameplay noise; change reach/loud or cancel. |
| `beforeRoundPhase` | `roundPhase` | Before a round phase transition; change winner/reason when ending. Cancel holds the phase until a later attempt. |
| `beforeMatchEnd` | `matchEnd` | Before ending the match; change winner or cancel the end. |
| `afterZoneEnter` | `zoneEnter` | After a living soldier crosses into a zone at tick end. Notification; return values are ignored. |
| `afterZoneLeave` | `zoneLeave` | After a living soldier crosses out of a zone at tick end. Notification; return values are ignored. |
| `beforeChat` | `chat` | Server-only: before relaying chat; change text/team or cancel delivery. |
| `beforeTeamChange` | `teamChange` | Server-only: before accepting team/spectate selection; change side/watch/refusal or cancel. |
| `beforeSuicide` | `suicide` | Before accepting a suicide request; cancel or set refusal to preserve life and inventory. |
| `beforeWeaponSwitch` | `weaponSwitch` | Before equipping or holstering; change toUid to another usable carried item (-1: hands). Cancel keeps the current hand. |
| `beforeSecondaryAction` | `secondaryAction` | Before a held item secondary action; cancel suppresses it for this tick. |
| `beforeWeaponModeChange` | `weaponModeChange` | Before a fire mode, suppressor or zoom changes; cancel keeps its old mode. |
| `beforeMove` | `move` | Before applying voluntary movement. Change direction components (-1..1); cancel gives zero movement input, retaining physical drift. |
| `beforeStanceChange` | `stanceChange` | Before the crouch amount changes; to is clamped to 0..1. Cancel preserves the amount. |
| `afterTileChange` | `tileChanged` | Notification after a living player changes tiles at tick end, including teleports. Return values are ignored. |
| `beforeHitApply` | `hitResolve` | After hit zones/resistance are resolved, before soldier armour and health. Change damage/headshot; cancel discards the hit. |
| `beforeProjectileLaunch` | `projectileLaunch` | Before a projectile is created. Change velocity/fuse; cancel prevents creation and launch effects (the firing action may already spend ammo). |
| `beforeProjectileImpact` | `projectileImpact` | Before a detected collision applies bounce/stick/detonation. Change outgoing velocity; cancel passes through this tick. |
| `beforeExplode` | `explode` | Before a blast applies damage, push, sound or its explosion event. Cancel suppresses the blast. |
| `beforeAmmoChange` | `ammoChange` | Before ammunition/stack counts change. Cancel preserves all counts; a cancelled firing debit prevents the round. |
| `beforeInventoryChange` | `inventoryChange` | Before give, take, transfer or strip changes inventory. Cancel refuses that operation. |
| `beforeItemExpire` | `itemExpire` | Before an aged loose item is removed. Cancel keeps it and retries next tick. |
| `beforeMoneyChange` | `moneyChange` | Before a money balance changes; change to or cancel to preserve the balance. Existing match caps still apply. |
| `beforeScoreChange` | `scoreChange` | Before team score or a player kills/assists counter changes; cancel preserves it. Match resets are excluded. |
| `beforeAssistCredit` | `assistCredit` | Before assigning an eligible assist; replacement must be a roster identity hostile to the victim and not the killer. Cancel awards none. |
| `beforeBuildAttempt` | `buildAttempt` | Before validating and placing a building site, including each dragged line piece. Cancel places nothing. |
| `beforeConstructionComplete` | `constructionComplete` | Before a site becomes operational. Cancel holds construction below completion and retries while worked. |
| `beforeBuildingUpgrade` | `buildingUpgrade` | Before a building fitting begins and before it is committed; cancel prevents fitting. |
| `beforeEntityDamage` | `entityDamage` | Before damage is applied to a non-player body, after resistance. Cancel spares it. |
| `beforeEntityDestroy` | `entityDestroy` | Before lethal damage is applied to a non-player body. Cancel keeps it at at least one health and prevents destruction effects. |
| `beforeSeatChange` | `seatChange` | Before voluntary seat entry, exit or transfer. Cancel keeps the current seat; forced ejection/death bypasses this hook. |
| `beforeTargetSelect` | `targetSelect` | Before a sentry commits to a target; replacement must pass the sentry own target checks. Cancel selects nobody. |
| `beforeBotAction` | `botAction` | Before a bot command executes; changes are sanitized as normal commands. Cancel idles it for this step. |
| `beforeObjectiveStart` | `objectiveStart` | Before a bomb plant/defuse channel starts or a flag is taken. Change channel duration; cancel prevents starting. |
| `beforeObjectiveProgress` | `objectiveProgress` | Before a bomb plant/defuse channel or bomb fuse advances. Cancel holds progress for this tick. |
| `beforeObjectiveComplete` | `objectiveComplete` | Before planting, defusing, bomb detonation, flag capture or a beacon score. Cancel prevents its outcome and rewards. |
| `beforeDoorStateChange` | `doorStateChange` | Before a door opens, closes or unlocks; cancel keeps its state. Safety reopening for an occupied doorway cannot be cancelled. |
| `afterMapTrigger` | `mapTrigger` | Notification when a map/script zone is entered or left at tick end. Return values are ignored. |
| `beforeVisibilityCheck` | `visibilityCheck` | Before soldier visibility is returned to perception/bots. Cancel hides the target. This query hook cannot mutate match state. |
| `beforeRuleChange` | `ruleChange` | Before changing a built-in or custom rule. value is JSON text; replacements must pass the original rule validator. Cancel keeps the old value. |
| `beforeNameChange` | `nameChange` | Before Player.rename changes a name. Change to or cancel; the final name is cleaned and limited to 32 characters. |
| `beforePlayerAction` | `playerAction` | Before a registered script command executes. Cancel prevents its callback. |
| `beforeConnectAttempt` | `connectAttempt` | Server-only: before allocating a client seat. Cancel closes the connection. The address/name are unverified client information. |
| `afterClientReady` | `clientReady` | Server-only notification after a client enters the ready state. Return values are ignored. |
| `beforeSpectatorTargetChange` | `spectatorTargetChange` | Server-only: before accepting a spectator camera request; normal camera permissions still apply. Cancel keeps the old request. |
| `beforeMapChange` | `mapChange` | Server-only: before an operator changes the map. Cancel keeps the current match. |
| `beforeServerStop` | `serverStopping` | Server-only notification before graceful MatchServer.close. Return values are ignored; process crashes cannot fire it. |

## Timing, replay and boundaries

These hooks are available wherever the server simulation runs, including browser single-player, except the
server lifecycle/camera hooks and `beforeMapChange`, which require the corresponding MatchServer/dedicated server path.
`beforeConnectAttempt` happens after transport authentication but before a match seat/hello is allocated; it cannot change
operator authentication. Rejected connections receive no match state. `afterClientReady` follows admission once, including
watchers; clients that connect already admitted fire it after their hello. `beforeServerStop` describes a graceful
match-server closure (including replacing a match), not an OS crash. These lifecycle hooks cannot write simulation
state, use timers/dice, SQL or HTTP: they return decisions and may log. Their admission/camera decisions are not rerun
in replay; admitted roster changes remain recorded simulation actions. `beforeMapChange` can cancel `changelevel`, but does
not veto ordinary same-map round resets.

`beforeStep`, `afterStep`, `afterZoneEnter`, `afterZoneLeave`, `afterTileChange`, `afterMapTrigger`, `afterClientReady`,
and `beforeServerStop` are notifications: their return values are ignored, and every listener is called.
`afterTileChange` compares the tick's initial and final tiles before event delivery and
`afterStep`; a path crossing multiple tiles reports its final change. A teleport performed in `afterStep` is already
past this notification phase. `afterMapTrigger` unifies entry/exit of existing authored map regions and `world.zone`
regions; arbitrary entity wiring and timer-triggered map outputs are future map-editor work.

`beforePlayerAction` currently gates registered script commands, including screen buttons that run them. It is not a raw
keyboard listener; arbitrary bindable input actions still need the client action/binding layer. `beforeNameChange` controls
the new `Player.rename(name)` operation; connection names still enter via join/admission. Renaming changes the roster
body name; it does not change authentication, a held connection identity, or the name used to reconnect.

`beforeVisibilityCheck` is a **pure query**, called for soldier body visibility in the per-client filter and `canSee`.
It may read player/store/rule data and log. All write natives, dice, SQL/HTTP, and registrations are refused, including
when queried during a tick. Do not mutate JavaScript closure variables or depend on how often it is called: the
number of queries depends on clients, while replay may have no clients. Query calls have independent call budgets
and cannot consume the simulation callbacks' tick budget. Reentrant visibility queries use the base
visibility result. A player's own body and its followed camera remain present. It does not alter terrain fog,
entity visibility, radar history, or every lower-level bot sensor. Read-only-query failures are counted outside the
simulation and a resulting disable is recorded through the existing stop-input mechanism.

Simulation interventions, their storage changes and named timers replay and resume from snapshots with the normal
script runtime. These APIs read no clock or live I/O during playback. For periodic work use existing `every(1, name)`,
`every(60, name)`, and `after(seconds, name)` with top-level `timer(name, callback)` registration.

A cancel affects only the named operation, not unrelated changes a script made earlier in its callback. Cancelling
a money debit does not cancel a purchase or its inventory changes: use `beforeBuy` to refuse purchases. Score resets,
fresh spawn loadouts, forced seat ejection and mandatory scope lowering remain lifecycle operations. Stack-use
cancellation preserves the count; a cancelled firing ammo debit suppresses the round. `beforeInventoryChange` gates explicit
give/take/strip/transfer operations; normal pickup/drop/buy retain their existing specific hooks. Ammo changes cover
firing, reload, SDK ammo/refill, carried/mounted regeneration, batteries, supply/mounted restock and stack use; fresh item creation, loose item movement,
and ammo replacement while moving a whole inventory item are not separate ammo notifications.

`beforeProjectileLaunch` gates gameplay launches and throws before creating their entity. It can change velocity/fuse;
changing spawn ownership/definition is not allowed. Ammo may already have been spent by a firing weapon, but a refused
throw spends no stack. `beforeProjectileImpact` observes the first bounce-body contact per tick and terminal swept/homing
collisions before bounce/stick/detonation effects. Cancellation ignores that collision and flies onward for that tick;
it is not a new collision-physics implementation and does not intercept every intermediate ricochet/portal traversal.
`beforeExplode` controls blast payloads, not flash, smoke, fire or other payload kinds.

`beforeHitApply` receives the resolved damage/headshot after hit-zone resistance, before armour/HP. Changing the headshot
flag changes credit/feed metadata; change `damage` as well to alter the resolved amount. `beforeEntityDamage` covers body
and owned-building-tile damage; `beforeEntityDestroy` gates lethal health damage, not explicit scripted removal/cleanup or
the destruction of a non-health object. A refused lethal blow keeps at least one health.

Objective channels report `plant`/`defuse` progress as elapsed seconds; `fuse` is elapsed bomb-fuse time. Cancel holds
that tick's progress. Completion cancellation holds the channel ready for a later tick; a refused bomb detonation
leaves it planted and retries. Flag/beacon hooks gate their actual outcomes and rewards. Hook changes to team score
also update CTF's captures counter, preserving its score invariant.

Run the [control-hooks example](../examples/scripts/control-hooks.ts) using the existing script loader.
