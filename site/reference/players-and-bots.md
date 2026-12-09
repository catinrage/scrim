# Players & Bots Reference

Import `player`, `players`, and `bot` from `"scrim"`.

```ts
import { player, players, bot } from "scrim";
```

---

## Querying & Spawning Players (`player`, `players`)

| Function | Signature | Parameters | Returns |
| --- | --- | --- | --- |
| `player(id)` | `(id: number) => Player \| null` | `id` — soldier ID | `Player` wrapper, or `null` if no such soldier exists. |
| `players.all(filter?)` | `(filter?: PlayerFilter) => Player[]` | `filter?: { team?: number; alive?: boolean; bots?: boolean }` | All matching soldiers in roster order. |
| `players.alive(team?)` | `(team?: number) => Player[]` | `team` — optional team index | All living soldiers (optionally filtered to `team`). |
| `players.ofTeam(team)` | `(team: number) => Player[]` | `team` — team index | All soldiers currently on `team`. |
| `players.near(x, y, r, filter?)` | `(x: number, y: number, r: number, filter?: PlayerFilter) => Player[]` | `x, y` — centre (m)<br>`r` — radius (m)<br>`filter` — optional `PlayerFilter` | Matching soldiers within `r` metres, **nearest first**. |
| `players.named(name)` | `(name: string) => Player \| null` | `name` — case-insensitive player name | Matching `Player`, or `null`. |
| `players.count(filter?)` | `(filter?: PlayerFilter) => number` | `filter` — optional `PlayerFilter` | Count of matching soldiers. |
| `players.spawn(team, actor, name, x, y)` | `(team: number, actor: string, name: string, x: number, y: number) => Player \| null` | `team` — team index<br>`actor` — `"soldier"` or custom actor ID from `actors.define`<br>`name` — display name<br>`x, y` — world metres | Spawns a script-owned bot (up to **64 per script**). Returns `null` if blocked/invalid. |
| `players.remove(who)` | `(who: Player \| number) => boolean` | `who` — `Player` or soldier ID | Removes a bot spawned by **this script**. Cannot remove human players or other scripts' bots. |

---

## `Player` Class

### Properties (Getters & Setters)

| Property | Type | Access | Description |
| --- | --- | --- | --- |
| `id` | `number` | Read | Unique soldier ID. |
| `exists` | `boolean` | Read | `true` while the soldier is still in the match. |
| `name` | `string` | Read | Current display name (use `rename()` to change). |
| `team` | `number` | Read | Team index into `match.teams()` (use `setTeam()` to change). |
| `isBot` | `boolean` | Read | `true` if AI-controlled. |
| `isSummon` | `boolean` | Read | `true` if a temporary summoned actor with no player seat. |
| `alive` | `boolean` | Read | `true` while living. |
| `hp` | `number` | Read / Write | Current hit points (clamped `0..hpMax`). |
| `hpMax` | `number` | Read | Maximum hit points (from actor def or `tune({ hpMax })`). |
| `armour` | `number` | Read / Write | Kevlar armour points (`0..100`). |
| `x`, `y` | `number` | Read | World position in metres (use `teleport()` to move). |
| `position` | `Vec` | Read | `{ x, y }` snapshot. |
| `aim` | `number` | Read / Write | Aim facing angle in radians (`0` east, `π/2` south). |
| `aimDist` | `number` | Read | Distance in metres to cursor / target point. |
| `aimPoint` | `Vec` | Read | World `{ x, y }` point being aimed at. |
| `kills` | `number` | Read / Write | Scoreboard kill count. |
| `deaths` | `number` | Read / Write | Scoreboard death count. |
| `assists` | `number` | Read / Write | Scoreboard assist count. |
| `money` | `number` | Read / Write | Player's currency balance. |
| `skin` | `number` | Read / Write | Appearance index within the team's look palette. |
| `radius` | `number` | Read | Body collision radius in metres (use `resize()` to change). |
| `held` | `string` | Read | Item ID currently held in hand (`""` if hands empty). |
| `crouch` | `number` | Read | Crouch interpolation (`0` standing .. `1` crouched). |
| `protection` | `number` | Read / Write | Remaining spawn protection in seconds. |
| `spawnPrimary` | `string` | Read | Player's preferred spawn primary weapon ID (e.g. `"m4a4"` or `""` for default). |
| `actor` | `string` | Read | Active actor ID (`"soldier"` or custom `actors.define` ID). |
| `controlMode` | `ControlMode` | Read | `"soldier" \| "cursor" \| "raw"` (use `setControlMode()` to switch). |
| `data` | `PlayerData` | Read | Per-player script key-value store: `get(key)`, `set(key, val)`, `keys()`. Visibility controlled by `show()`. |

### Combat, Life & Status Methods

| Method | Signature | Description |
| --- | --- | --- |
| `heal(amount)` | `(amount: number) => number` | Heals up to `hpMax`. Returns actual HP gained. |
| `damage(amount, by?, type?)` | `(amount: number, by?: number, type?: string) => number` | Deals damage through armour/hooks (`by`: attacker ID or `-1` world; `type`: e.g. `"bullet"`, `"fire"`, `"explosive"`, `"shock"`, `"cold"`, `"gas"`). Returns HP lost. |
| `kill(by?)` | `(by?: number) => boolean` | Kills immediately, crediting `by` (`-1` world). Returns `false` if already dead. |
| `respawn()` | `() => boolean` | Immediately respawns a dead player at their mode spawn. Returns `false` if alive or blocked. |
| `setRespawnTimer(seconds)` | `(seconds: number) => boolean` | Sets respawn countdown in seconds (`< 0`: stays dead until `respawn()` is called). |
| `standBy(on)` | `(on: boolean) => boolean` | Puts a living player into or out of round-freeze standby (locked in place, cannot fire). |
| `freeze(seconds?)` | `(seconds?: number) => void` | Holds player in place with disabled hands for `seconds` (default `Infinity` until `unfreeze()`). |
| `unfreeze()` | `() => void` | Releases a `freeze()`. |
| `status(name, amount?, hold?, by?)` | `(status: string, amount?: number, hold?: number, by?: number) => boolean` | Applies a status effect (`"burning"`, `"blinded"`, `"stunned"`, `"bleeding"`, `"spotted"`, `"chilled"`, etc.). `amount` defaults to `1` (full); `hold` is duration in seconds; `by` credits damage/vision to that soldier's team. |
| `clearStatus(name)` | `(status: string) => boolean` | Immediately removes an active status effect. |

### Movement, Body & Controls

| Method | Signature | Description |
| --- | --- | --- |
| `teleport(x, y)` | `(x: number, y: number) => boolean` | Moves player immediately to `(x, y)` at rest. |
| `applyImpulse(x, y)` | `(x: number, y: number) => boolean` | Adds horizontal velocity in m/s (each component clamped `-30..30`). |
| `setControlMode(mode)` | `(mode: "soldier" \| "cursor" \| "raw") => boolean` | `"soldier"`: tactical shooter controls. `"cursor"`: suppresses gunfire and emits `cursorClick` events on LMB/RMB. `"raw"`: fully script-driven. |
| `setTeam(team)` | `(team: number) => boolean` | Moves soldier to another active team while keeping HP and inventory. |
| `rename(name)` | `(name: string) => boolean` | Changes display name (clamped to 32 chars; passes through `beforeNameChange`). |
| `resize(radius)` | `(radius: number) => boolean` | Changes body radius (`0.2..2.0` m). |
| `become(actor)` | `(actor: string) => boolean` | Switches body to `actor` (look, radius, HP, speed; preserves existing `tune()`). |
| `hide(within?, stealth?)` | `(within?: number \| null, stealth?: number) => void` | Hides player from enemies beyond `within` metres (`0` = touching only) with `stealth` opacity (`0..1`). `hide(null)` restores normal visibility. |
| `tune(t)` | `(t: PlayerTune) => boolean` | Applies per-player stat multipliers (set any field to `null` to reset it). |
| `tuning()` | `() => PlayerTune` | Returns currently active tuning fields. |
| `sees(other)` | `(other: Player) => boolean` | Eye-to-eye line-of-sight check respecting walls and smoke. |
| `is(other)` | `(other: Player \| null \| undefined) => boolean` | Identity comparison by soldier ID. |

#### `PlayerTune` Fields

| Field | Type | Meaning |
| --- | --- | --- |
| `speed` | `number \| null` | Movement speed multiplier (`1` = normal). |
| `accuracy` | `number \| null` | Weapon spread multiplier (`> 1` = wider spread, `< 1` = tighter). |
| `fireRate` | `number \| null` | Rate of fire multiplier (`2` = twice as fast). |
| `reload` | `number \| null` | Reload speed multiplier (`2` = half reload time). |
| `draw` | `number \| null` | Weapon draw time multiplier (`0.5` = twice as fast). |
| `dealt` | `number \| null` | Outgoing damage multiplier. |
| `taken` | `number \| null` | Incoming damage multiplier (`0.5` = 50% damage resistance). |
| `hpMax` | `number \| null` | Absolute maximum hit points (overrides actor default). |
| `hide` | `number \| null` | Enemy visibility distance cap in metres. |
| `stealth` | `number \| null` | Enemy translucency (`0` opaque .. `1` invisible). |

### Inventory, Weapons & Messaging

| Method | Signature | Description |
| --- | --- | --- |
| `items()` | `() => CarriedItem[]` | Returns all carried items: `{ uid, item, mag, reserve, count, held }`. |
| `has(item)` | `(item: string) => boolean` | `true` if carrying at least one instance of `item`. |
| `give(item)` | `(item: string) => boolean` | Grants a fresh `item` and equips it (returns `false` if dead or unknown ID). |
| `take(item)` | `(item: string) => boolean` | Removes one instance/stack entry of `item`. |
| `strip(keep?)` | `(keep?: readonly string[]) => void` | Clears inventory except item IDs listed in `keep`. |
| `equip(uid)` | `(uid: number) => boolean` | Equips exact carried instance `uid` (`-1` holsters) through `beforeWeaponSwitch`. |
| `drop(uid)` | `(uid: number) => boolean` | Drops one exact carried instance `uid`, preserving mag/reserve ammo. |
| `reload()` | `() => boolean` | Starts reloading the held item. |
| `refill()` | `() => void` | Tops up magazines and reserves of all carried items. |
| `ammo(item, mag, reserve?)` | `(item: string, mag: number, reserve?: number) => boolean` | Sets loaded magazine and optional spare reserve count on carried `item`. |
| `transferTo(other, uid)` | `(other: Player, uid: number) => boolean` | Hands exact item `uid` to a nearby friendly soldier with room. |
| `throwProjectile(def, item?, range?)` | `(def: string, item?: string, range?: number) => number \| null` | Throws grenade/projectile `def` along player's aim arc toward `aimPoint` (or `range` m). Returns projectile ID or `null`. |
| `order(directive)` | `(order: BotDirective \| null) => boolean` | Directs a script-spawned bot (`{ kind: "follow", target }` or `{ kind: "defend" \| "hold", x, y, radius?, offset? }`). |
| `tell(text)` | `(text: string) => void` | Sends a private server chat line to this player only. |
| `centerPrint(text)` | `(text: string) => void` | Displays a private center-screen callout to this player only. |

---

## Tactical Bot AI (`bot`)

All `bot.*` orders are **deterministic and perception-fair** (bots still obey line-of-sight, smoke, and darkness rules).

| Method | Signature | Parameters | Description |
| --- | --- | --- | --- |
| `bot.moveTo` | `(soldierId, x, y, options?) => boolean` | `soldierId: number`<br>`x, y: number` — target world metres<br>`options?: { sprint?: boolean; crouch?: boolean }` (`sprint` defaults `true`) | Navigates bot via A* pathfinding to `(x, y)`. |
| `bot.attack` | `(soldierId, targetId) => boolean` | `soldierId: number`<br>`targetId: number` — hostile soldier ID | Prioritizes engaging `targetId` once perceived. |
| `bot.hold` | `(soldierId, x, y, lookAngle?) => boolean` | `soldierId: number`<br>`x, y: number`<br>`lookAngle?: number` (radians) | Moves to `(x, y)` and defends the position watching `lookAngle`. |
| `bot.follow` | `(soldierId, leaderId, distance?) => boolean` | `soldierId: number`<br>`leaderId: number`<br>`distance?: number` (default `3` m) | Escorts friendly `leaderId` at `distance` metres. |
| `bot.setRole` | `(soldierId, role) => boolean` | `role: "assault" \| "defend" \| "flank" \| "support" \| "wander"` | Assigns high-level out-of-combat patrol behaviour. |
| `bot.clearOrder` | `(soldierId) => boolean` | `soldierId: number` | Clears any active script order so the bot returns to autonomous behaviour. |
| `bot.getOrder` | `(soldierId) => BotScriptOrder \| null` | `soldierId: number` | Inspects the active script order (`moveTo`, `attack`, `hold`, or `follow`). |
| `bot.getRole` | `(soldierId) => BotRole \| null` | `soldierId: number` | Reads the bot's current tactical role (`null` for human players). |
