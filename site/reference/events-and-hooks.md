# Events & Hooks Reference

Scrim separates **Events** (post-tick notifications via `on()`) from **Hooks** (synchronous mid-tick interventions via `hook()`).

```ts
import { on, onAny, hook } from "scrim";
```

---

## Event Listeners (`on`, `onAny`)

Event listeners run **after the simulation tick finishes** — the world state is whole and consistent. Every listener receives `(event, stamp)` where `stamp` is `{ tick: number, seq: number }`, and returns an `Off` unsubscribe function.

```ts
const off = on("death", (e, at) => {
  // e is strictly typed to ScrimEvents["death"]
  // at.tick = simulation tick, at.seq = event sequence inside that tick
});
```

### Complete `ScrimEvents` Catalog (All 23 Typed Events)

| Event Name | Payload Fields & Types | When It Fires |
| --- | --- | --- |
| `"spawn"` | `soldierId: number`, `team: number`, `x: number`, `y: number`, `angle: number` | A soldier spawned or respawned. |
| `"death"` | `victimId: number`, `victimKind: string`, `killerId: number` (`-1` world), `source: string`, `x: number`, `y: number`, `angle: number`, `headshot: boolean`, `damageType?: string`, `assisterId?: number`, `summon?: string`, `switched?: true` | A soldier or dummy died. |
| `"hit"` | `targetId: number`, `targetKind: string`, `attackerId: number`, `source: string`, `damage: number`, `armourDamage: number`, `hpLeft: number`, `x: number`, `y: number`, `headshot: boolean`, `damageType?: string` | A damaging blow landed. |
| `"shot"` | `soldierId: number`, `weapon: string`, `x: number`, `y: number`, `angle: number`, `mag: number` | A firearm fired one shot. |
| `"reload"` | `soldierId: number`, `weapon: string`, `stage: string` (`"start"`, `"done"`, `"cancel"`, …) | Reload stage progressed. |
| `"pickup"` | `soldierId: number`, `dropId: number`, `weapon: string` | Soldier picked up a loose weapon or rack item. |
| `"drop"` | `soldierId: number`, `dropId: number`, `weapon: string`, `x: number`, `y: number` | Soldier dropped a weapon. |
| `"give"` | `soldierId: number`, `item: string` | An item was granted to a soldier. |
| `"switch"` | `soldierId: number`, `slot: number`, `from: string \| null`, `to: string` | Soldier switched the item in their hand. |
| `"heal"` | `targetId: number`, `targetKind: string`, `amount: number`, `hpLeft: number`, `source: string` | Hit points were restored. |
| `"status"` | `targetId: number`, `status: string`, `amount: number`, `hold: number`, `source: string`, `by: number` | A status effect (`"burning"`, `"blinded"`, `"stunned"`, …) was applied. |
| `"statusEnd"` | `targetId: number`, `status: string`, `reason: string` | A status effect expired or was cleared. |
| `"explode"` | `grenadeId: number`, `ownerId: number`, `x: number`, `y: number`, `radius: number` | A grenade, rocket, satchel, or blast detonated. |
| `"leave"` | `soldierId: number` | A soldier left the match. |
| `"presence"` | `soldierId: number`, `name: string`, `team: number`, `what: string` | A player went away, returned, or disconnected. |
| `"mode"` | `mode: string`, `what: string`, `winner: number`, `match: number` | Mode lifecycle transition (`"start"`, `"end"`, `"round"`). |
| `"money"` | `soldierId: number`, `amount: number`, `money: number`, `why: string`, `item: string` | A player's money balance changed. |
| `"strike"` | `what: string`, `round: number`, `team: number`, `side: number`, `by: number`, `value: number`, `note: string` | Legacy Strike round/bomb milestone. |
| `"round"` | `what: string`, `round: number`, `team: number`, `by: number`, `value: number`, `note: string` | Round-based match milestone (`"freeze"`, `"live"`, `"won"`, `"match"`). |
| `"roundReset"` | `mode: string`, `cleared: number`, `restored: number` | World was reset for a new round or match. |
| `"reset"` | `seed: number` | The entire match restarted from tick `0`. |
| `"entityInteract"` | `entityId: number`, `soldierId: number`, `tag: string`, `label: string`, `x: number`, `y: number` | A player completed `E` interaction (tap or channel) on a `world.spawnEntity` entity. |
| `"cursorClick"` | `soldierId: number`, `button: number` (`0` LMB, `2` RMB), `x: number`, `y: number`, `entityId: number` (`-1` ground) | A player in `"cursor"` control mode clicked the world. |

> **Tip**: Use `onAny((type, e, at) => { ... })` to inspect every event emitted during a tick (useful for telemetry or debugging).

---

## Intervention & Lifecycle Hooks (`hook`)

`before*` hooks run **synchronously before an action takes effect**. Your callback returns one of three values:
- `undefined` / `void` — allow the proposal unchanged.
- `null` — **cancel** the action (exact cancellation effect listed below).
- `{ field: newValue }` — **modify** one or more mutable fields (unsupported or invalid types are ignored).

`after*` hooks are read-only notifications whose return values are ignored. Multiple hooks on the same point run in registration order, each seeing prior modifications.

```ts
// Example: Double headshot damage, prevent self-explosions
hook("beforeDamage", (p) => {
  if (p.targetId === p.attackerId && p.damageType === "explosive") return null;
  if (p.headshot) return { damage: p.damage * 2 };
});
```

### Combat, Health & Status Hooks

| Hook Point | Proposal Fields | Mutable Fields | Cancel (`null`) Effect |
| --- | --- | --- | --- |
| `beforeDamage` | `targetId`, `attackerId`, `source`, `damageType`, `damage`, `headshot` | `damage` | Cancels the blow entirely before armour/resistance. |
| `beforeHitApply` | `targetId`, `attackerId`, `source`, `damage`, `headshot` | `damage`, `headshot` | Discards hit after resistance, before armour/HP. |
| `beforeHurt` | `targetId`, `attackerId`, `source`, `damageType`, `headshot`, `hp`, `armour` | `hp`, `armour` | Cancels post-armour HP/kevlar loss. |
| `beforeDeath` | `victimId`, `killerId`, `source`, `damageType`, `headshot` | `killerId`, `source`, `headshot` | Victim survives at `1 HP`. |
| `beforeHeal` | `targetId`, `amount`, `source` | `amount` | Heals nothing. |
| `beforeStatusApply` | `targetId`, `status`, `amount`, `hold`, `source`, `by` | `amount`, `hold` | Status is not applied. |
| `beforeStatusExpire` | `targetId`, `status`, `hold` | `hold` | Keeps status active one more tick. |
| `beforeSuicide` | `soldierId`, `refusal` | `refusal` | Keeps player alive and inventory intact. |

### Match, Step & Player Lifecycle Hooks

| Hook Point | Proposal Fields | Mutable Fields | Cancel (`null`) Effect |
| --- | --- | --- | --- |
| `beforeStep` | `tick`, `time` | *(notification)* | Ignored. Runs at start of tick before AI/movement. |
| `afterStep` | `tick`, `time` | *(notification)* | Ignored. Runs at end of tick after event delivery. |
| `beforeJoin` | `name`, `isBot`, `team` | `team` | Refuses soldier join. |
| `beforeSpawnFinalize` | `soldierId`, `team`, `why` (`"join" \| "respawn" \| "round"`), `x`, `y`, `angle`, `protection`, `kit` | `x`, `y`, `angle`, `protection`, `kit` | Cancels a dead-player respawn (stays dead). |
| `beforeRespawnDelay` | `soldierId`, `delay` | `delay` (`-1`: stay dead indefinitely) | Retains mode's default delay. |
| `beforeRoundPhase` | `mode`, `round`, `from`, `to`, `winner`, `reason` | `winner`, `reason` (when `to === "over"`) | Holds current phase (re-asked next tick). |
| `beforeMatchEnd` | `mode`, `winner`, `reason` | `winner` (`-1`: draw) | Prevents match from ending; play continues. |
| `beforeMoneyChange` | `soldierId`, `from`, `to`, `reason` | `to` | Preserves previous balance. |
| `beforeScoreChange` | `team`, `soldierId`, `field`, `from`, `to` | `to` | Preserves previous score/kill/assist counter. |
| `beforeAssistCredit` | `victimId`, `killerId`, `soldierId`, `flash` | `soldierId` | Awards no assist. |
| `beforeNameChange` | `soldierId`, `from`, `to` | `to` | Cancels rename. |
| `beforeTeamChange` | `seatId`, `soldierId`, `side`, `watch`, `refusal` | `side`, `watch`, `refusal` | Refuses team/spectator change. |

### Weapons, Projectiles & Inventory Hooks

| Hook Point | Proposal Fields | Mutable Fields | Cancel (`null`) Effect |
| --- | --- | --- | --- |
| `beforeFire` | `soldierId`, `item`, `uid`, `damage`, `spreadScale` | `damage`, `spreadScale` | Causes a misfire (no shot). |
| `beforeSecondaryAction` | `soldierId`, `item`, `uid` | *(none)* | Suppresses right-click / alt action this tick. |
| `beforeReload` | `soldierId`, `item`, `uid`, `mag`, `reserve` | *(none)* | Prevents reload from starting. |
| `beforeWeaponSwitch` | `soldierId`, `fromUid`, `toUid` | `toUid` (`-1`: holster) | Keeps current weapon in hand. |
| `beforeWeaponModeChange` | `soldierId`, `item`, `uid`, `from`, `to` | *(none)* | Keeps previous fire mode / suppressor / zoom. |
| `beforeAmmoChange` | `soldierId`, `item`, `uid`, `mag`, `reserve`, `count`, `reason` | *(none)* | Preserves ammo/stack counts (cancelling firing debit stops shot). |
| `beforeInventoryChange` | `soldierId`, `item`, `uid`, `operation`, `otherId` | *(none)* | Refuses give, take, transfer, or strip. |
| `beforePickup` | `soldierId`, `entityId`, `item`, `mag`, `reserve`, `auto` | `mag`, `reserve` | Leaves item on the ground. |
| `beforeDrop` | `soldierId`, `item`, `uid`, `speed` | `speed` | Destroys item instead of spawning loose drop. |
| `beforeItemExpire` | `entityId`, `item`, `reason` | *(none)* | Keeps loose item alive (retries next tick). |
| `beforeProjectileLaunch` | `ownerId`, `team`, `def`, `item`, `x`, `y`, `z`, `vx`, `vy`, `vz`, `fuse` | `vx`, `vy`, `vz`, `fuse` | Prevents projectile creation and launch effects. |
| `beforeProjectileImpact` | `projectileId`, `targetId`, `x`, `y`, `z`, `vx`, `vy`, `vz` | `vx`, `vy`, `vz` | Passes through collision this tick. |
| `beforeExplode` | `sourceId`, `ownerId`, `item`, `x`, `y`, `z`, `radius`, `damage` | `radius`, `damage` | Suppresses blast damage, push, sound, and event. |
| `beforeBuy` | `soldierId`, `buy`, `price`, `refusal` | `price`, `refusal` | Refuses purchase. |

### Movement, Controls, Bots & Perception Hooks

| Hook Point | Proposal Fields | Mutable Fields | Cancel (`null`) Effect |
| --- | --- | --- | --- |
| `beforeMove` | `soldierId`, `moveX`, `moveY` | `moveX`, `moveY` (`-1..1`) | Zeroes voluntary movement input (drift remains). |
| `beforeStanceChange` | `soldierId`, `from`, `to` | `to` (`0..1`) | Keeps current crouch amount. |
| `afterTileChange` | `soldierId`, `fromX`, `fromY`, `toX`, `toY` | *(notification)* | Ignored. Fires at tick end when soldier crosses a tile. |
| `beforeFootstep` | `soldierId`, `x`, `y`, `loud`, `far` | `loud`, `far` | Makes step silent. |
| `beforeNoise` | `x`, `y`, `reach`, `by`, `source`, `loud` | `reach`, `loud` (`0..1`) | Suppresses sound wave. |
| `beforeVisibilityCheck` | `viewerId`, `targetId`, `visible` | `visible` | Hides target from perception/bots (**read-only query hook** — cannot mutate world). |
| `beforeBotAction` | `soldierId`, `moveX`, `moveY`, `buttons`, `aimAngle`, `aimDist` | `moveX`, `moveY`, `buttons`, `aimAngle`, `aimDist` | Idles bot for this tick. |
| `beforePlayerAction` | `soldierId`, `action` | *(none)* | Prevents registered script command callback. |

### World, Buildings, Vehicles, Objectives & Zones Hooks

| Hook Point | Proposal Fields | Mutable Fields | Cancel (`null`) Effect |
| --- | --- | --- | --- |
| `beforeInteract` | `soldierId`, `entityId`, `kind` | *(none)* | Prevents `E` interaction (doors, switches, custom entities, bombs). |
| `beforeDoorStateChange` | `entityId`, `soldierId`, `open`, `locked`, `reason` | *(none)* | Keeps current door state (safety reopen cannot be cancelled). |
| `beforeBuildAttempt` | `soldierId`, `def`, `x`, `y`, `angle` | *(none)* | Refuses building site placement. |
| `beforeConstructionComplete` | `entityId`, `def`, `soldierId` | *(none)* | Holds building just below completion. |
| `beforeBuildingUpgrade` | `entityId`, `def`, `soldierId` | *(none)* | Refuses building fitting/upgrade. |
| `beforeEntityDamage` | `entityId`, `kind`, `attackerId`, `source`, `damage` | `damage` | Spares non-player entity (building, vehicle, door, drone). |
| `beforeEntityDestroy` | `entityId`, `kind`, `attackerId`, `source` | *(none)* | Keeps entity at `>= 1 HP` and prevents destruction. |
| `beforeSeatChange` | `soldierId`, `entityId`, `from`, `to` | *(none)* | Keeps current seat (forced eject/death bypasses). |
| `beforeTargetSelect` | `entityId`, `targetId` | `targetId` | Sentry selects no target. |
| `beforeObjectiveStart` | `soldierId`, `entityId`, `objective`, `duration` | `duration` | Prevents objective channel/pickup from starting. |
| `beforeObjectiveProgress` | `soldierId`, `entityId`, `objective`, `from`, `to` | *(none)* | Pauses channel/fuse progress for this tick. |
| `beforeObjectiveComplete` | `soldierId`, `entityId`, `objective`, `team` | *(none)* | Prevents objective outcome & rewards. |
| `afterZoneEnter` | `soldierId`, `zone` (`"site:A"`, `"script:<id>"`, …) | *(notification)* | Ignored. Fires at tick end when soldier enters a zone. |
| `afterZoneLeave` | `soldierId`, `zone` | *(notification)* | Ignored. Fires at tick end when soldier leaves a zone. |
| `afterMapTrigger` | `soldierId`, `trigger`, `phase` | *(notification)* | Ignored. Fires on map/script zone crossing. |

### Rules, Chat & Server-Only Hooks

| Hook Point | Proposal Fields | Mutable Fields | Cancel (`null`) Effect |
| --- | --- | --- | --- |
| `beforeRuleChange` | `name`, `value` (JSON text) | `value` | Keeps old rule value. |
| `beforeChat` | `seatId`, `soldierId`, `name`, `text`, `team` | `text`, `team` | Suppresses chat message. |
| `beforeConnectAttempt` | *(server-only)* `name`, `address`, `operator` | *(none)* | Rejects incoming WebSocket connection. |
| `afterClientReady` | *(server-only)* `seatId`, `soldierId`, `watching` | *(notification)* | Ignored. Fires when client completes handshake. |
| `beforeSpectatorTargetChange` | *(server-only)* `seatId`, `soldierId`, `follow`, `free` | *(none)* | Keeps current spectator camera. |
| `beforeMapChange` | *(server-only)* `from`, `to`, `mode` | *(none)* | Keeps current match/map. |
| `beforeServerStop` | *(server-only)* `reason` | *(notification)* | Ignored. Fires before graceful server shutdown. |
