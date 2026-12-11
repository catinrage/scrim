# Example: Shadow Ops (Stealth Infiltration)

The shipped `examples/packages/shadow-ops/` package is a complete, standalone stealth infiltration game built on Scrim's blank `"scripted"` runtime using **`"scrim"` v1.19 + `"scrim/std"` + a sandboxed Scrim Surface HUD (`window.ScrimUI`)**.

**Shadow Cell** infiltrators sneak through a misty night Depot to hack and extract glowing **Intel Cores** while neutralizing patrolling **Iron Watch** guards using silent melee backstabs, crouched silence, and suppressed weapons.

## Validate & Run

```bash
# Run full manifest, script, Surface UI, and .scrimpack validation
bun run pack:check examples/packages/shadow-ops

# Host locally on a dedicated server
bun run server --port=4477 --addon=examples/packages/shadow-ops
```

## 1. Package Layout & `scrim.json`

```text
examples/packages/shadow-ops/
├── scrim.json               # Standalone manifest (no baseMode required)
├── data/
│   ├── teams.json           # Shadow Cell (#26e6a8) vs Iron Watch (#ff5c5c)
│   └── attributes.json      # Fog-of-war & zero spawn protection
├── scripts/
│   └── game.ts              # Server-only QuickJS-NG stealth & objective logic
└── ui/
    ├── index.html           # Compact stealth overlay HUD
    ├── style.css            # Emerald / Amber / Crimson alert states
    └── main.ts              # window.ScrimUI SyncTable + takedown feed client
```

Notice `ui.hud: "overlay"` keeps Scrim's default tactical HUD active while hiding the standard `killfeed` so Shadow Ops renders its own silent takedown feed:

```json
{
  "id": "shadow-ops",
  "title": "Shadow Ops",
  "version": "1.0.0",
  "author": "Scrim",
  "teams": ["thieves", "guards"],
  "relations": "versus",
  "map": "depot",
  "defaultHour": 23.0,
  "defaultWeather": "mist",
  "bots": [1, 5],
  "rules": {
    "infiniteAmmo": false,
    "fogOfWar": true,
    "spawnProtection": 0
  },
  "modeOptions": {
    "intelGoal": 2,
    "roundTime": 240,
    "intermission": 8
  },
  "scripts": ["scripts/game.ts"],
  "data": {
    "teams": "data/teams.json",
    "attributes": "data/attributes.json"
  },
  "ui": {
    "entry": "ui/index.html",
    "hud": "overlay",
    "hideHud": ["killfeed"]
  }
}
```

## 2. Silent Melee Backstab Takedown (`beforeDamage` + `on("hit")`)

`beforeDamage` runs synchronously as a pure intervention hook. It checks whether a hostile `knife` or `machete` strike comes from behind the target's facing direction using deterministic `math.cos` / `math.sin` / `math.hypot` from `"scrim"`:

```ts
const MELEE_WEAPONS = new Set(["knife", "machete"]);
const BACKSTAB_DOT_THRESHOLD = -0.35; // ~140 deg rear arc

hook("beforeDamage", (p) => {
  if (!MELEE_WEAPONS.has(p.source) && p.damageType !== "melee") return;
  const attacker = player(p.attackerId);
  const target = player(p.targetId);
  if (!attacker || !target || !attacker.alive || !target.alive) return;
  if (!match.enemies(attacker.team, target.team)) return;

  const dx = attacker.x - target.x;
  const dy = attacker.y - target.y;
  const dist = math.hypot(dx, dy);
  if (dist < 0.001) return;

  // Negative dot product means the attacker stands behind the target's aim vector
  const facingDot = (dx / dist) * math.cos(target.aim) + (dy / dist) * math.sin(target.aim);
  if (facingDot >= BACKSTAB_DOT_THRESHOLD) return;

  pendingBackstab = { attackerId: attacker.id, targetId: target.id, weapon: p.source || "knife", at: seconds() };
  return { damage: Math.max(p.damage * 4, 250) };
});
```

Once the blow lands at tick-end, `on("hit")` records the takedown into SyncTables (`tables.set("shadow_ops", ...)`), spawns a subtle emerald `"shadow-takedown"` smoke puff (`vfx.emit`), plays quiet local feedback (`audio.play`), and broadcasts a `"takedown"` event to the Surface HUD — without raising the sector alert!

::: tip Keep `beforeDamage` Pure
Running state mutations (`store.set`, `tables.set`, `ui.broadcast`, `vfx.emit`) inside `on("hit")` rather than `beforeDamage` guarantees they only fire if no later hook cancels the blow and keeps intervention hooks ultra-fast.
:::

## 3. Crouch Silence, Noise & Guard Patrol (`beforeFootstep`, `beforeNoise`, `bot.*`)

- **Crouched silence**: Returning `null` from `beforeFootstep` cancels footstep sounds completely for crouched infiltrators:
  ```ts
  hook("beforeFootstep", (p) => {
    const who = player(p.soldierId);
    if (who && who.team === SHADOW_TEAM && who.crouch >= 0.5) return null;
  });
  ```
- **Acoustic dampening & alert states**: `beforeNoise` cuts suppressed `usp-s` / `mp5sd` reach by 55% and escalates Iron Watch from `hidden` → `suspicious` → `compromised` when loud gunfire echoes near patrolling guards.
- **Deterministic patrol & investigation**: When `hidden`, guard bots walk calmly (`sprint: false`) between `guard-post` map placements via `bot.moveTo` and `bot.setRole(g.id, "defend")`. On `suspicious` or `compromised`, the nearest guards investigate or sprint toward the last heard coordinate.

## 4. Sandboxed Scrim Surface Stealth HUD (`ui/main.ts`)

The client HUD runs 100% inside the sandboxed Surface iframe, subscribing to `shadow_ops` SyncTables and typed `takedown` / `intel_secured` events:

```ts
ScrimUI.tables.subscribe("shadow_ops", (_table, data) => {
  if (data.status && typeof data.status === "object") renderStatus(data.status);
  if (Array.isArray(data.feed)) renderFeed(data.feed);
});

ScrimUI.on<{ killer?: string; victim?: string }>("takedown", (payload) => {
  showCallout("SILENT TAKEDOWN", `${payload.killer} neutralized ${payload.victim}`);
});
```

Browse the full source in [`examples/packages/shadow-ops/`](https://github.com/catinrage/scrim/tree/main/examples/packages/shadow-ops).
