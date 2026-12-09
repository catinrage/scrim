# `"scrim"` Module Reference <span class="scrim-badge">v1.17.0</span>

Complete reference for the server-side `"scrim"` module (`types/scrim.d.ts`). Everything runs deterministically at **64 Hz** inside QuickJS-NG WASM.

## Core, Clock, RNG & Math

| Symbol | Signature | Description |
| --- | --- | --- |
| `API_VERSION` | `"1.17.0"` | SDK semantic version string |
| `TICK_RATE` | `64` | Fixed simulation tick rate (Hz) |
| `tick()` | `() => number` | Current simulation tick counter |
| `seconds()` | `() => number` | Elapsed match seconds (`tick / 64`) |
| `scriptId()` | `() => string` | Active script identifier |
| `dice` | `{ random, range, int, chance, pick, shuffle }` | Deterministic seeded PRNG isolated to this script |
| `math` | `{ sin, cos, tan, asin, acos, atan, atan2, exp, log, pow, cbrt, hypot, hypot3 }` | Bit-exact cross-engine transcendental `smath` |
| `log(...args)` / `warn(...args)` | `(...words: unknown[]) => void` | Output to server log and operator console |

## `match` — Match Lifecycle, Teams, Score & HUD

| Method / Property | Description |
| --- | --- |
| `match.mode` | Active mode id (`"scripted"`, `"tdm"`, etc.) |
| `match.teams()` | Array of `TeamInfo`: `{ index, id, name, score }` |
| `match.score(team)` / `match.setScore(team, n)` | Read or write a team's score |
| `match.enemies(a, b)` | True if team `a` and team `b` are hostile (including self in FFA) |
| `match.setRelation(a, b, rel)` | Set relation (`"ally" \| "enemy" \| "neutral"`) dynamically |
| `match.option(name)` | Read a numeric match knob (`scoreLimit`, `timeLimit`, `rounds`, etc.) |
| `match.defaultKit()` | Base tactical loadout item ids from Scrim's content registry |
| `match.state()` / `match.setState(patch)` | Read/update public `MatchStateInfo` (`phase`, `match`, `round`, `startedAt`, `endedAt`, `scoreLimit`, `timeLimit`, `intermission`, `winner`, `endedBy`, `frozen`, `botsThink`, `dropOnDeath`, `hurry`, `hudMode`, `hudHide`, `crosshair`, `title`, `goal`, `banner`, `ffa`) |
| `match.frozen` / `match.setFrozen(on)` | Freeze or unfreeze all player/bot gameplay |
| `match.setBotsThink(on)` | Pause or resume bot AI thinking |
| `match.setDropOnDeath(on)` | Control whether dead soldiers drop their held weapon |
| `match.setHurry(on)` | Allow dead players to press Space to skip respawn wait |
| `match.setHud(mode, opts?)` | Configure Surface HUD: `mode` (`"default" \| "replace" \| "overlay" \| "none"`), `opts` (`{ hide?, crosshair? }`) |
| `match.clearScores()` | Reset all team scores and player K/A/D to `0` |
| `match.cleanArena()` | Clear round-scoped world entities (drops, projectiles, custom entities) while keeping players & script state |
| `match.resetRound(respawnAll?)` | Clean arena and optionally respawn every player with fresh kits |
| `match.emitMode(what, winner?, matchNum?)` | Emit standard `"mode"` event (`"start"`, `"end"`, `"round"`) for audio, results screen, and replays |
| `match.hour` / `match.setTimeOfDay(hour, moonlight?)` | Read or set map time of day (`0..24`) and moonlight (`0..1`) |
| `match.round` / `match.phase` / `match.over` | Read round number, current phase string, and match-over flag |
| `match.startRound()` / `endRound(team, reason?)` / `nextRound()` / `end(team, reason?)` | Drive round/match transitions on round modes |

## `players` & `Player`

### Queries & Spawning

- `player(id: number): Player | null`
- `players.all(filter?: { team?, alive?, bots? }): Player[]`
- `players.alive(team?): Player[]`, `players.ofTeam(team): Player[]`
- `players.near(x, y, r, filter?): Player[]`
- `players.named(name): Player | null`, `players.count(filter?): number`
- `players.spawn(team, actor, name, x, y): Player | null` (up to 64 script-owned bots)
- `players.remove(who: Player | number): boolean`

### `Player` Properties & Methods

| Category | Members |
| --- | --- |
| **Identity & State** | `id`, `exists`, `name`, `team`, `isBot`, `isSummon`, `alive`, `actor`, `skin`, `radius`, `spawnPrimary` |
| **Vitals & Stats** | `hp`, `hpMax`, `armour`, `kills`, `deaths`, `assists`, `money`, `protection` |
| **Transform & Input** | `x`, `y`, `position`, `aim`, `aimDist`, `aimPoint`, `crouch`, `held`, `controlMode`, `setControlMode("soldier" \| "cursor" \| "raw")` |
| **Combat & Lifecycle** | `heal(amt)`, `damage(amt, by?, type?)`, `kill(by?)`, `respawn()`, `setRespawnTimer(sec)`, `standBy(on)`, `teleport(x, y)`, `applyImpulse(vx, vy)`, `freeze(sec?)`, `unfreeze()`, `status(id, amt?, hold?, by?)`, `clearStatus(id)` |
| **Inventory** | `items()`, `has(item)`, `give(item)`, `take(item)`, `strip(keep?)`, `refill()`, `ammo(item, mag, reserve?)`, `equip(uid)`, `drop(uid)`, `reload()`, `transferTo(other, uid)`, `throwProjectile(def, item?, range?)` |
| **Tuning & Stealth** | `tune(PlayerTune)`, `tuning()`, `hide(within?, stealth?)`, `resize(radius)`, `become(actor)`, `setTeam(team)`, `rename(name)`, `sees(other)`, `order(BotDirective \| null)` |
| **Messaging & Data** | `data` (`get`/`set`/`keys`), `tell(text)`, `centerPrint(text)` |

## `world` & `Entity`

### `world` Methods

| Method | Description |
| --- | --- |
| `world.spawnEntity(spec)` | Spawn a generic scriptable 3D entity (`"flag"`, `"beacon"`, `"orb"`, `"crate"`, `"pillar"`, `"pad"`, or custom 3D SDF model id) |
| `world.entity(id)` / `world.entities(kind?)` | Get one entity by id or all entities (optionally filtered by kind) |
| `world.entitiesByTag(tag)` | Query all custom entities matching `tag` |
| `world.near(x, y, r, kind?)` | Nearest entities within `r` metres |
| `world.map()` | `MapInfo`: `{ id, name, width, height, spawns, zones, regions, placements }` |
| `world.findDmSpawn(playerId)` / `world.findTeamSpawn(playerId, joining?)` | Resolve safe DM or team spawn `{ x, y, angle }` |
| `world.raycast(from, to)` / `world.lineOfSight(ax, ay, bx, by)` | Raycast against world geometry or check eye-height LOS |
| `world.findPath(from, to, maxNodes?)` / `world.isWalkable(x, y)` | Pathfinding & walkability checks |
| `world.tile(x, y)` / `world.setTile(x, y, edit)` | Read or mutate map tiles dynamically |
| `world.spawnItem(item, x, y)` / `world.spawnVehicle(def, x, y, angle?)` | Spawn loose items or vehicles (`"pickup"`, `"humvee"`, `"quad"`) |
| `world.spawnProjectile(def, x, y, opts?)` / `world.spawnBuilding(def, x, y, opts)` | Spawn projectiles or buildings |
| `world.place(kind, x, y, angle?, params?)` | Place map fixtures (`"mg"`, `"mortar"`, `"drone-station"`, `"switch"`, `"door"`, `"safe"`) |
| `world.blast(x, y, radius, damage, owner?)` | Trigger real occluded radial explosion |
| `world.zone(id, shape)` / `world.unzone(id)` | Create or remove script trigger zones |

### `Entity` Properties & Mutators

- **Read**: `id`, `exists`, `kind`, `state`, `tag`, `label`, `color`, `shape`, `carrier`, `interactable`, `prompt`, `x`, `y`, `position`, `owner`, `team`, `def`, `data`
- **Mutate**: `remove()`, `moveTo(x, y)`, `attachTo(playerId, slot?)`, `detach(x?, y?)`, `setState(s)`, `setLabel(l)`, `setColor(hex)`, `setShape(shape)`, `setInteract(opts)`, `setLight(radius, intensity?)`, `setEverywhere(on)`

## `bot`, `rules`, `items`, `actors`, `models`

- **`bot`**: `moveTo(id, x, y, opts?)`, `attack(id, targetId)`, `hold(id, x, y, angle?)`, `follow(id, leaderId, dist?)`, `setRole(id, role)`, `clearOrder(id)`, `getOrder(id)`, `getRole(id)`
- **`rules`**: `get(name)`, `set(name, value)`, `all()`, plus top-level `defineRule(name, { value, help?, min?, max? })`
- **`items`**: `define(name, ItemSpec)`, `list()`, `def(id)`, `tune(id, ItemTune)`, `tuneFor(playerId, id, ItemTune)`, `tuning(id, playerId?)`
- **`actors`**: `define(name, ActorSpec)`, `list()`
- **`models`**: `list()`, `exists(id)`

## `graphics`, `vfx`, `audio`, `effects`

- **`graphics`**: `setPost`, `setPostFor`, `setPostTeam`, `setAtmosphere`, `setCamera`, `setCameraFor`, `shake`, `flash`, `setShader`, `setShaderFor`, `setUniform`
- **`vfx`**: `define`, `emit`, `addLight`, `removeLight`, `addBeam`, `removeBeam`, `addDecal`, `removeDecal`, `clear`
- **`audio.play(soundId, MediaOptions)`** & **`effects.emit(effectId, MediaOptions)`**

## `tables`, `ui`, `screen`, `store`, `saved`, `database`, `fetch`, `command`, `input`

- **`tables`**: `set` / `setFor` / `setTeam`, `get` / `getFor` / `getTeam`, `delete` / `deleteFor` / `deleteTeam`, `keys`, `clear` / `clearFor` / `clearTeam`
- **`ui`**: `send(who, event, payload?)`, `sendTeam(team, event, payload?)`, `broadcast(event, payload?)`, `on(event, (who, payload) => void)`
- **`screen`**: `panel(who, id, spec)`, `menu(who, id, spec)`, `dialog(who, id, spec)`, `set(who, GameScreen | null)`
- **`store`** / **`saved`**: `get`, `set`, `has`, `keys`, plus `show(key, visibility)`
- **`database`**: `query(sql, params?)`, `execute(sql, params?)`, `transaction(statements)`
- **`fetch(url, callbackName, options?, data?)`**, `onFetch(name, fn)`, `cancelFetch(id)`
- **`command(name, fn, help?)`**, `say(text)`, `sayTeam(team, text)`, `centerPrint(text, team?)`, `announce(text)`
- **`input.registerAction(name, ActionSpec, (who) => void)`**
- **Timers**: `after(sec, fnOrName, arg?)`, `every(sec, fnOrName, arg?)`, `timer(name, fn)`
