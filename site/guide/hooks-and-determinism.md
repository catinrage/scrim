# Hooks, Events & Determinism

Understanding the difference between **Hooks (`hook`)** and **Events (`on`)** — and respecting Scrim's determinism contract — is the key to writing rock-solid multiplayer games.

## Hooks vs. Events

| Feature | `hook(point, fn)` | `on(event, fn)` |
| --- | --- | --- |
| **When it runs** | Synchronously **during** the simulation step (`before*` / `after*`) | **After** the tick finishes whole, in strict emission order |
| **Can cancel or modify?** | **Yes** (for `before*` hooks): return `null` to cancel, `{ field: newValue }` to mutate, or `undefined` to allow | **No** — read-only notification (though you can trigger follow-up state changes for the next tick) |
| **Use cases** | Damage multipliers, custom loadouts, vampire healing, banning drops, blocking deaths, custom bot orders | Scoring kills, updating UI/SyncTables, spawning VFX on explosions, handling `entityInteract` & `cursorClick` |

### Hook Example: Headshot-Only Mode + Death Save

```ts
import { announce, hook, player } from "scrim";

// Ignore non-headshot bullet damage:
hook("beforeDamage", (p) => {
  if (p.damageType === "bullet" && !p.headshot) {
    return null; // Cancel the blow completely
  }
  if (p.headshot) {
    return { damage: p.damage * 1.5 };
  }
});

// "Second Wind": save a player once per life at 1 HP instead of dying:
hook("beforeDeath", (p) => {
  const victim = player(p.victimId);
  if (!victim || victim.data.get("secondWindUsed")) return;
  victim.data.set("secondWindUsed", true);
  announce(`${victim.name} cheated death!`);
  return null; // Victim survives at 1 HP
});
```

### Event Example: Killstreak Callouts

```ts
import { announce, on, player } from "scrim";

on("death", (e, at) => {
  const victim = player(e.victimId);
  if (victim) victim.data.set("streak", 0);
  if (e.killerId < 0 || e.killerId === e.victimId) return;

  const killer = player(e.killerId);
  if (!killer) return;
  const streak = ((killer.data.get("streak") as number) || 0) + 1;
  killer.data.set("streak", streak);
  if (streak === 5) announce(`${killer.name} is UNSTOPPABLE (5 streak) at tick ${at.tick}!`);
});
```

## The Determinism Rules

Scrim replays matches by re-running your script inside QuickJS-NG with the exact same seed and player inputs. Follow these four rules so your game is always **100% deterministic**:

1. **Use `dice.*` instead of `Math.random()`** — `dice.random()`, `dice.int(min, max)`, `dice.pick(arr)`, `dice.shuffle(arr)` draw from a seeded deterministic stream isolated to your script id.
2. **Use `math.*` for transcendental math** — `math.sin`, `math.cos`, `math.atan2`, `math.pow`, `math.hypot`, `math.exp`, `math.log` call Scrim's bit-exact `smath` implementation so Bun, V8, and QuickJS produce identical bits. (`Math.abs`, `Math.floor`, `Math.ceil`, `Math.min`, `Math.max`, `Math.sqrt` are exact everywhere.)
3. **Use `tick()` and `seconds()` instead of wall-clock time** — Never rely on `Date.now()` or `performance.now()` for gameplay decisions; use `seconds()`, `after(sec, fn)`, and `every(sec, fn)`.
4. **Keep match state in `store` or `player.data`** — Plain JSON stored in `store` / `player.data` is automatically snapshotted, replicated (when `show()` is called), and preserved across `script.reload`.

::: warning Reserved Store Keys
Never prefix `store.set(...)` keys with `$` — keys starting with `$` are reserved for internal engine/SDK namespaces (such as `$hud_cfg`, `$gfx:*`, `$ctrl_mode`). Use a package prefix like `"ctf:flags"` or `"rpg:wave"`.
:::

## Timers (`after`, `every`, `timer`)

```ts
import { after, every, timer, announce } from "scrim";

// Named timer (safe across snapshots & hot reloads):
timer("supply-drop", (arg) => {
  announce(`Supply drop incoming at sector ${String(arg)}!`);
});

after(15, "supply-drop", "North");

// Repeating interval (returns an Off handle with .cancel()):
const ticker = every(5, () => {
  // Runs every 5.0 simulation seconds
});
// ticker.cancel();
```
