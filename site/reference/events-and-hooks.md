# Events & Hooks Catalog

## Simulation Events (`on(type, (e, at) => void)`)

Events fire **after the tick completes**, in strict emission order.

| Event | Key Payload Fields |
| --- | --- |
| `spawn` | `soldierId`, `team`, `x`, `y`, `angle` |
| `death` | `victimId`, `victimKind`, `killerId`, `source`, `x`, `y`, `angle`, `headshot`, `damageType?`, `assisterId?`, `summon?`, `switched?` |
| `hit` | `targetId`, `targetKind`, `attackerId`, `source`, `damage`, `armourDamage`, `hpLeft`, `x`, `y`, `headshot`, `damageType?` |
| `shot` | `soldierId`, `weapon`, `x`, `y`, `angle`, `mag` |
| `reload` | `soldierId`, `weapon`, `stage` (`"start"`, `"done"`, `"cancel"`, etc.) |
| `pickup` / `drop` | `soldierId`, `dropId`, `weapon` (+ `x`, `y` on `drop`) |
| `give` | `soldierId`, `item` |
| `switch` | `soldierId`, `slot`, `from`, `to` |
| `heal` | `targetId`, `targetKind`, `amount`, `hpLeft`, `source` |
| `status` / `statusEnd` | `targetId`, `status`, `amount`, `hold`, `source`, `by` / `reason` |
| `explode` | `grenadeId`, `ownerId`, `x`, `y`, `radius` |
| `entityInteract` | `entityId`, `soldierId`, `tag`, `label`, `x`, `y` — emitted when a player presses/holds `E` on a custom entity |
| `cursorClick` | `soldierId`, `button` (`0` left, `2` right), `x`, `y`, `entityId` (`-1` if none within 1.5 m) |
| `leave` / `presence` | `soldierId` (+ `name`, `team`, `what` on `presence`) |
| `mode` | `mode`, `what`, `winner`, `match` |
| `round` / `roundReset` | `what`, `round`, `team`, `by`, `value`, `note` / `mode`, `cleared`, `restored` |
| `money` / `strike` | `soldierId`, `amount`, `money`, `why`, `item` / Strike round telemetry |
| `reset` | `seed` |

## Intervention & Lifecycle Hooks (`hook(point, fn)`)

Return `undefined` to allow, `null` to cancel, or `{ field: value }` to modify mutable proposal fields.

### Combat & Vitals
- `beforeDamage` — Modify `damage`, or cancel blow
- `beforeHitApply` — After hit zones/resistance, before armour/HP; modify `damage`/`headshot` or cancel
- `beforeHurt` — After armour split; modify `hp`/`armour` or cancel
- `beforeHeal` — Modify `amount` or cancel healing
- `beforeDeath` — Modify `killerId`/`source`/`headshot`, or cancel (victim survives at 1 HP)
- `beforeSuicide` — Set `refusal` or cancel self-kill
- `beforeStatusApply` / `beforeStatusExpire` — Modify `amount`/`hold` or cancel
- `beforeEntityDamage` / `beforeEntityDestroy` — Protect or scale damage on non-soldier bodies

### Weapons, Projectiles & Inventory
- `beforeFire` — Modify `damage`/`spreadScale`, or cancel (misfire)
- `beforeReload` — Cancel reload
- `beforeAmmoChange` — Cancel ammo debit/credit
- `beforeWeaponSwitch` / `beforeSecondaryAction` / `beforeWeaponModeChange`
- `beforePickup` / `beforeDrop` / `beforeInventoryChange` / `beforeItemExpire`
- `beforeProjectileLaunch` / `beforeProjectileImpact` / `beforeExplode` — Modify velocity/fuse/radius/damage or cancel

### Movement, Spawning & World
- `beforeStep` / `afterStep` — Tick start and tick end notifications (`{ tick, time }`)
- `beforeJoin` — Change `team` or refuse join
- `beforeSpawnFinalize` — Override `x`, `y`, `angle`, `protection`, `kit` (cancel respawn to keep down)
- `beforeRespawnDelay` — Override `delay` (`-1` = stay dead until respawned by script)
- `beforeMove` / `beforeStanceChange` / `afterTileChange`
- `beforeInteract` / `beforeDoorStateChange` / `beforeSeatChange`
- `beforeBuildAttempt` / `beforeConstructionComplete` / `beforeBuildingUpgrade`
- `afterZoneEnter` / `afterZoneLeave` / `afterMapTrigger`

### Match, Economy, AI & Server
- `beforeScoreChange` / `beforeAssistCredit` / `beforeMoneyChange` / `beforeBuy`
- `beforeRoundPhase` / `beforeMatchEnd` / `beforeObjectiveStart` / `beforeObjectiveProgress` / `beforeObjectiveComplete`
- `beforeBotAction` / `beforeTargetSelect` / `beforeVisibilityCheck`
- `beforeFootstep` / `beforeNoise`
- `beforeChat` / `beforeTeamChange` / `beforeNameChange` / `beforeRuleChange` / `beforePlayerAction`
- **Server-only**: `beforeConnectAttempt`, `afterClientReady`, `beforeSpectatorTargetChange`, `beforeMapChange`, `beforeServerStop`
