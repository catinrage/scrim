# Additional custom-game hooks (SDK 1.9)

Import `hook` from `"scrim"`. Action hooks run **before** the named change. Return nothing to continue,
`null` to cancel, or an object containing the documented replacement fields. Changes are validated; identities and
unknown fields cannot be replaced. Multiple scripts run in attachment order. A thrown/over-budget hook leaves its
proposal unchanged, uses the existing failure budget, and can disable that script.

```ts
import { hook } from "scrim";
hook("weaponSwitch", p => p.toUid === -1 ? null : undefined);
// The existing on("switch", ...) reports the completed switch.
```

Every new hook is listed below; the generated [SDK types](../types/scrim.d.ts) include its exact fields.

| Hook | When it fires and what it controls |
| --- | --- |
| `weaponSwitch` | Before equipping or holstering; change toUid to another usable carried item (-1: hands). Cancel keeps the current hand. |
| `secondaryAction` | Before a held item secondary action; cancel suppresses it for this tick. |
| `weaponModeChange` | Before a fire mode, suppressor or zoom changes; cancel keeps its old mode. |
| `move` | Before applying voluntary movement. Change direction components (-1..1); cancel gives zero movement input, retaining physical drift. |
| `stanceChange` | Before the crouch amount changes; to is clamped to 0..1. Cancel preserves the amount. |
| `tileChanged` | Notification after a living player changes tiles at tick end, including teleports. Return values are ignored. |
| `hitResolve` | After hit zones/resistance are resolved, before soldier armour and health. Change damage/headshot; cancel discards the hit. |
| `projectileLaunch` | Before a projectile is created. Change velocity/fuse; cancel prevents creation and launch effects (the firing action may already spend ammo). |
| `projectileImpact` | Before a detected collision applies bounce/stick/detonation. Change outgoing velocity; cancel passes through this tick. |
| `explode` | Before a blast applies damage, push, sound or its explosion event. Cancel suppresses the blast. |
| `ammoChange` | Before ammunition/stack counts change. Cancel preserves all counts; a cancelled firing debit prevents the round. |
| `inventoryChange` | Before give, take, transfer or strip changes inventory. Cancel refuses that operation. |
| `itemExpire` | Before an aged loose item is removed. Cancel keeps it and retries next tick. |
| `moneyChange` | Before a money balance changes; change to or cancel to preserve the balance. Existing match caps still apply. |
| `scoreChange` | Before team score or a player kills/assists counter changes; cancel preserves it. Match resets are excluded. |
| `assistCredit` | Before assigning an eligible assist; replacement must be a roster identity hostile to the victim and not the killer. Cancel awards none. |
| `buildAttempt` | Before validating and placing a building site, including each dragged line piece. Cancel places nothing. |
| `constructionComplete` | Before a site becomes operational. Cancel holds construction below completion and retries while worked. |
| `buildingUpgrade` | Before a building fitting begins and before it is committed; cancel prevents fitting. |
| `entityDamage` | Before damage is applied to a non-player body, after resistance. Cancel spares it. |
| `entityDestroy` | Before lethal damage is applied to a non-player body. Cancel keeps it at at least one health and prevents destruction effects. |
| `seatChange` | Before voluntary seat entry, exit or transfer. Cancel keeps the current seat; forced ejection/death bypasses this hook. |
| `targetSelect` | Before a sentry commits to a target; replacement must pass the sentry own target checks. Cancel selects nobody. |
| `botAction` | Before a bot command executes; changes are sanitized as normal commands. Cancel idles it for this step. |
| `objectiveStart` | Before a bomb plant/defuse channel starts or a flag is taken. Change channel duration; cancel prevents starting. |
| `objectiveProgress` | Before a bomb plant/defuse channel or bomb fuse advances. Cancel holds progress for this tick. |
| `objectiveComplete` | Before planting, defusing, bomb detonation, flag capture or a beacon score. Cancel prevents its outcome and rewards. |
| `doorStateChange` | Before a door opens, closes or unlocks; cancel keeps its state. Safety reopening for an occupied doorway cannot be cancelled. |
| `mapTrigger` | Notification when a map/script zone is entered or left at tick end. Return values are ignored. |
| `visibilityCheck` | Before soldier visibility is returned to perception/bots. Cancel hides the target. This query hook cannot mutate match state. |
| `ruleChange` | Before changing a built-in or custom rule. value is JSON text; replacements must pass the original rule validator. Cancel keeps the old value. |
| `nameChange` | Before Player.rename changes a name. Change to or cancel; the final name is cleaned and limited to 32 characters. |
| `playerAction` | Before a registered script command executes. Cancel prevents its callback. |
| `connectAttempt` | Server-only: before allocating a client seat. Cancel closes the connection. The address/name are unverified client information. |
| `clientReady` | Server-only notification after a client enters the ready state. Return values are ignored. |
| `spectatorTargetChange` | Server-only: before accepting a spectator camera request; normal camera permissions still apply. Cancel keeps the old request. |
| `mapChange` | Server-only: before an operator changes the map. Cancel keeps the current match. |
| `serverStopping` | Server-only notification before graceful MatchServer.close. Return values are ignored; process crashes cannot fire it. |

## Timing, replay and boundaries

These hooks are available wherever the server simulation runs, including browser single-player, except the
server lifecycle/camera hooks and `mapChange`, which require the corresponding MatchServer/dedicated server path.
`connectAttempt` happens after transport authentication but before a match seat/hello is allocated; it cannot change
operator authentication. Rejected connections receive no match state. `clientReady` follows admission once, including
watchers; clients that connect already admitted fire it after their hello. `serverStopping` describes a graceful
match-server closure (including replacing a match), not an OS crash. These lifecycle hooks cannot write simulation
state, use timers/dice, SQL or HTTP: they return decisions and may log. Their admission/camera decisions are not rerun
in replay; admitted roster changes remain recorded simulation actions. `mapChange` can cancel `changelevel`, but does
not veto ordinary same-map round resets.

`tileChanged`, `mapTrigger`, `clientReady`, and `serverStopping` are notifications: their return values are ignored,
and every listener is called. `tileChanged` compares the tick's initial and final tiles before event delivery and
postStep; a path crossing multiple tiles reports its final change. A teleport performed in postStep is already
past this notification phase. `mapTrigger` unifies entry/exit of existing authored map regions and `world.zone`
regions; arbitrary entity wiring and timer-triggered map outputs are future map-editor work.

`playerAction` currently gates registered script commands, including screen buttons that run them. It is not a raw
keyboard listener; arbitrary bindable input actions still need the client action/binding layer. `nameChange` controls
the new `Player.rename(name)` operation; connection names still enter via join/admission. Renaming changes the roster
body name; it does not change authentication, a held connection identity, or the name used to reconnect.

`visibilityCheck` is a **pure query**, called for soldier body visibility in the per-client filter and `canSee`.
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
a money debit does not cancel a purchase or its inventory changes: use `buy` to refuse purchases. Score resets,
fresh spawn loadouts, forced seat ejection and mandatory scope lowering remain lifecycle operations. Stack-use
cancellation preserves the count; a cancelled firing ammo debit suppresses the round. `inventoryChange` gates explicit
give/take/strip/transfer operations; normal pickup/drop/buy retain their existing specific hooks. Ammo changes cover
firing, reload, SDK ammo/refill, carried/mounted regeneration, batteries, supply/mounted restock and stack use; fresh item creation, loose item movement,
and ammo replacement while moving a whole inventory item are not separate ammo notifications.

`projectileLaunch` gates gameplay launches and throws before creating their entity. It can change velocity/fuse;
changing spawn ownership/definition is not allowed. Ammo may already have been spent by a firing weapon, but a refused
throw spends no stack. `projectileImpact` observes the first bounce-body contact per tick and terminal swept/homing
collisions before bounce/stick/detonation effects. Cancellation ignores that collision and flies onward for that tick;
it is not a new collision-physics implementation and does not intercept every intermediate ricochet/portal traversal.
`explode` controls blast payloads, not flash, smoke, fire or other payload kinds.

`hitResolve` receives the resolved damage/headshot after hit-zone resistance, before armour/HP. Changing the headshot
flag changes credit/feed metadata; change `damage` as well to alter the resolved amount. `entityDamage` covers body
and owned-building-tile damage; `entityDestroy` gates lethal health damage, not explicit scripted removal/cleanup or
the destruction of a non-health object. A refused lethal blow keeps at least one health.

Objective channels report `plant`/`defuse` progress as elapsed seconds; `fuse` is elapsed bomb-fuse time. Cancel holds
that tick's progress. Completion cancellation holds the channel ready for a later tick; a refused bomb detonation
leaves it planted and retries. Flag/beacon hooks gate their actual outcomes and rewards. Hook changes to team score
also update CTF's captures counter, preserving its score invariant.

Run the [control-hooks example](../examples/scripts/control-hooks.ts) using the existing script loader.
