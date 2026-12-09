# Example: Capture the Flag (Generic 3D Entities)

`games/ctf` is a complete, bit-exact deterministic **Capture the Flag** game built **100% on the public SDK (`v1.17.0`)** — using generic scriptable 3D entities (`world.spawnEntity({ shape: "flag" })`), carrier attachment, `SyncTables`, and the 100% Scrim Surface Standard HUD.

<div class="scrim-hero-shot">
  <img src="/scripted-ctf-showcase.png" alt="Scripted Capture the Flag running in Scrim" />
  <div class="scrim-hero-caption">
    <span>Launched with <code>?game=ctf</code> or <code>bun run server --game=ctf</code></span>
    <span>Full 3D pedestal, pole, billowing cloth shader & dynamic point light</span>
  </div>
</div>

## How It Works

1. **Flag Spawning**: On match start (`runScoreMatch({ onStart: () => spawnAllFlags() })`), reads map flag regions (falling back to team spawn centroids) and spawns one `"flag"` entity per team with `everywhere: true` and a warm dynamic light.
2. **Kill Tracking Without Team Points**: Passes `scoreKills: false` to `runScoreMatch` and calls `scoreEnemyKill(e, { teamScore: false })` on `"death"` so K/A/D updates normally while only flag captures score team points.
3. **Pickup, Carry, Drop, Return & Capture**:
   - Enemy touches home/dropped flag → `ent.attachTo(p.id, "back")` and `ent.setState("carried")`.
   - Carrier dies → `"death"` handler detaches the flag at the body and starts a 20-second return timer.
   - Ally touches dropped flag (or 20 s passes) → `ent.detach(homeX, homeY)` and `ent.setState("home")`.
   - Carrier reaches own home base while own flag is `"home"` → increments team score (`match.setScore`), announces capture, and returns flag home!
4. **Live UI Telemetry**: Writes flag status to `tables.set("ctf", "flag_0", ...)` so any custom Surface UI can render live flag indicators.

## Complete Source (`games/ctf/scripts/game.ts`)

```ts
import { announce, hook, match, math, on, players, rules, seconds, store, tables, world } from "scrim";
import { runScoreMatch, scoreEnemyKill, useSandboxLoadout } from "scrim/std";

const TEAM_COLORS = ["#e04c3c", "#3f8de0", "#3ec97a", "#e8b438"] as const;
const TOUCH_DIST = 1.45;
const RETURN_AFTER_S = 20;

interface FlagRecord {
  team: number;
  entityId: number;
  homeX: number;
  homeY: number;
  state: "home" | "carried" | "dropped";
  carrierId: number;
  droppedAt: number;
}

rules.set("infiniteAmmo", false);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(true);
useSandboxLoadout();

function findFlagHome(teamIndex: number): { x: number; y: number } {
  const map = world.map();
  const region = map.regions.find((r) => r.kind === "flag" && r.team === teamIndex);
  if (region) return { x: region.x, y: region.y };
  const spawns = map.spawns[teamIndex] ?? map.spawns[0] ?? [];
  if (spawns.length > 0) {
    let sx = 0, sy = 0;
    for (const p of spawns) { sx += p.x; sy += p.y; }
    return { x: sx / spawns.length, y: sy / spawns.length };
  }
  return { x: map.width * (teamIndex === 0 ? 0.25 : 0.75), y: map.height * 0.5 };
}

function loadFlags(): FlagRecord[] {
  const raw = store.get("ctf:flags");
  return Array.isArray(raw) ? (raw as unknown as FlagRecord[]) : [];
}

function saveFlags(flags: FlagRecord[]): void {
  store.set("ctf:flags", flags.map((f) => ({ ...f })));
  for (const f of flags) {
    tables.set("ctf", `flag_${f.team}`, {
      team: f.team,
      state: f.state,
      carrierId: f.carrierId,
      homeX: f.homeX,
      homeY: f.homeY,
    });
  }
}

function spawnAllFlags(): void {
  for (const old of world.entities("custom")) {
    if (old.tag.startsWith("ctf-flag-")) old.remove();
  }
  const flags: FlagRecord[] = [];
  for (const t of match.teams()) {
    const home = findFlagHome(t.index);
    const ent = world.spawnEntity({
      x: home.x,
      y: home.y,
      shape: "flag",
      tag: `ctf-flag-${t.index}`,
      label: `${t.name} Flag`,
      color: TEAM_COLORS[t.index % TEAM_COLORS.length]!,
      state: "home",
      team: t.index,
      radius: 0.45,
      height: 1.6,
      lightRadius: 5.5,
      lightIntensity: 0.65,
      everywhere: true,
    });
    if (ent) {
      flags.push({
        team: t.index,
        entityId: ent.id,
        homeX: home.x,
        homeY: home.y,
        state: "home",
        carrierId: -1,
        droppedAt: -1,
      });
    }
  }
  saveFlags(flags);
}

function returnFlagHome(f: FlagRecord): void {
  const ent = world.entity(f.entityId);
  if (ent) {
    ent.detach(f.homeX, f.homeY);
    ent.moveTo(f.homeX, f.homeY);
    ent.setState("home");
  }
  f.state = "home";
  f.carrierId = -1;
  f.droppedAt = -1;
}

function teamName(teamIndex: number): string {
  return match.teams().find((t) => t.index === teamIndex)?.name ?? `Team ${teamIndex + 1}`;
}

runScoreMatch({
  title: "Capture the Flag",
  scoreLimit: 3,
  timeLimit: 600,
  intermission: 10,
  ffa: false,
  scoreKills: false,
  onStart: () => spawnAllFlags(),
});

on("death", (e) => {
  if (match.state().phase === "play") scoreEnemyKill(e, { teamScore: false });
  const flags = loadFlags();
  let changed = false;
  for (const f of flags) {
    if (f.state === "carried" && f.carrierId === e.victimId) {
      const ent = world.entity(f.entityId);
      if (ent) { ent.detach(); ent.setState("dropped"); }
      f.state = "dropped";
      f.carrierId = -1;
      f.droppedAt = seconds();
      announce(`${teamName(f.team)} flag dropped!`);
      changed = true;
    }
  }
  if (changed) saveFlags(flags);
});

hook("postStep", (step) => {
  if (match.state().phase !== "play") return;
  const flags = loadFlags();
  if (flags.length === 0) return;
  const living = players.all({ alive: true }).filter((p) => !p.isSummon);
  let changed = false;

  for (const f of flags) {
    const ent = world.entity(f.entityId);
    if (!ent) continue;

    if (f.state === "carried") {
      const carrier = living.find((p) => p.id === f.carrierId);
      if (!carrier) {
        ent.detach();
        ent.setState("dropped");
        f.state = "dropped";
        f.carrierId = -1;
        f.droppedAt = step.time;
        changed = true;
        continue;
      }
      const carrierTeam = carrier.team;
      const ownFlag = flags.find((o) => o.team === carrierTeam);
      if (ownFlag && ownFlag.state === "home") {
        if (math.hypot(carrier.x - ownFlag.homeX, carrier.y - ownFlag.homeY) <= TOUCH_DIST) {
          match.setScore(carrier.team, match.score(carrier.team) + 1);
          announce(`${carrier.name} captured the ${teamName(f.team)} flag!`);
          returnFlagHome(f);
          changed = true;
        }
      }
      continue;
    }

    if (f.state === "dropped" && f.droppedAt >= 0 && step.time - f.droppedAt >= RETURN_AFTER_S) {
      returnFlagHome(f);
      announce(`${teamName(f.team)} flag returned!`);
      changed = true;
      continue;
    }

    for (const p of living) {
      if (math.hypot(p.x - ent.x, p.y - ent.y) > TOUCH_DIST) continue;
      if (!match.enemies(p.team, f.team)) {
        if (f.state === "dropped") {
          returnFlagHome(f);
          announce(`${p.name} returned the ${teamName(f.team)} flag!`);
          changed = true;
          break;
        }
      } else {
        if (flags.some((o) => o.carrierId === p.id)) continue;
        if (ent.attachTo(p.id, "back")) {
          ent.setState("carried");
          f.state = "carried";
          f.carrierId = p.id;
          f.droppedAt = -1;
          announce(`${p.name} took the ${teamName(f.team)} flag!`);
          changed = true;
          break;
        }
      }
    }
  }
  if (changed) saveFlags(flags);
});
```
