/**
 * Scrim: Beacon (King of the Hill) — first-party game built 100% on the public SDK ("scrim" + "scrim/std").
 *
 * - Spawns a bright glowing 3D beacon (`world.spawnEntity({ shape: "beacon" })`) that rotates across map
 *   beacon/site spots every 60 seconds (with a 10-second move warning).
 * - Uncontested control awards +1 team point/sec (+2 with 3+ living teammates in the ring); both teams
 *   inside contests the light and pauses scoring.
 * - Deterministic 1 Hz bot AI drives both teams to contest and defend the active beacon.
 */
import { announce, bot, every, match, math, on, players, rules, seconds, store, tables, world } from "scrim";
import { runScoreMatch, scoreEnemyKill, useSandboxLoadout } from "scrim/std";

const TEAM_COLORS = ["#e04c3c", "#3f8de0", "#3ec97a", "#e8b438"] as const;
const NEUTRAL_COLOR = "#f3b63a";
const CONTESTED_COLOR = "#ffffff";
const BEACON_RADIUS = 3.8;
const ROTATE_S = 60;
const WARN_BEFORE_S = 10;

interface Spot {
  readonly name: string;
  readonly x: number;
  readonly y: number;
}

interface BeaconState {
  entityId: number;
  spotIndex: number;
  nextSpotIndex: number;
  rotatesAt: number;
  warned: boolean;
  holder: number; // -1 none, -2 contested, >= 0 team index
}

rules.set("infiniteAmmo", false);
rules.set("respawnDelay", 5);
rules.set("botRespawnDelay", 5);
match.setTimeOfDay(19.5, 0.45);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(true);

useSandboxLoadout();

function beaconSpots(): Spot[] {
  const map = world.map();
  const preferred = map.regions.filter((r) => r.kind === "beacon" || r.kind === "site");
  if (preferred.length > 0) {
    return preferred.map((r, i) => ({ name: r.name || `Beacon ${i + 1}`, x: r.x, y: r.y }));
  }
  const cx = map.width * 0.5;
  const cy = map.height * 0.5;
  const candidates: Spot[] = [
    { name: "Center", x: cx, y: cy },
    { name: "North", x: cx, y: map.height * 0.28 },
    { name: "South", x: cx, y: map.height * 0.72 },
  ];
  const walkable = candidates.filter((c) => world.isWalkable(c.x, c.y));
  return walkable.length > 0 ? walkable : [{ name: "Center", x: cx, y: cy }];
}

function loadBeacon(): BeaconState | null {
  const raw = store.get("beacon:state");
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as unknown as BeaconState) : null;
}

function saveBeacon(b: BeaconState, spot: Spot): void {
  store.set("beacon:state", { ...b });
  tables.set("beacon", "active", {
    name: spot.name,
    x: spot.x,
    y: spot.y,
    holder: b.holder,
    rotatesAt: b.rotatesAt,
  });
}

function spawnBeaconAt(spotIndex: number): void {
  for (const old of world.entitiesByTag("beacon-light")) old.remove();
  const spots = beaconSpots();
  const idx = ((spotIndex % spots.length) + spots.length) % spots.length;
  const spot = spots[idx]!;
  const nextIdx = (idx + 1) % spots.length;
  const ent = world.spawnEntity({
    x: spot.x,
    y: spot.y,
    shape: "beacon",
    tag: "beacon-light",
    label: `Beacon · ${spot.name}`,
    color: NEUTRAL_COLOR,
    state: "open",
    radius: BEACON_RADIUS,
    height: 1.8,
    lightRadius: 12,
    lightIntensity: 1.25,
    everywhere: true,
  });
  if (!ent) return;
  saveBeacon(
    {
      entityId: ent.id,
      spotIndex: idx,
      nextSpotIndex: nextIdx,
      rotatesAt: seconds() + ROTATE_S,
      warned: false,
      holder: -1,
    },
    spot,
  );
  announce(`Beacon lit at ${spot.name}!`);
}

runScoreMatch({
  title: "Beacon",
  scoreLimit: 200,
  timeLimit: 600,
  intermission: 10,
  ffa: false,
  scoreKills: false,
  onStart: () => spawnBeaconAt(0),
});

on("death", (e) => {
  if (match.state().phase === "play") scoreEnemyKill(e, { teamScore: false });
});

// 1 Hz Beacon scoring, rotation, and bot objective AI
every(1, () => {
  if (match.state().phase !== "play") return;
  const b = loadBeacon();
  if (!b) return;
  const spots = beaconSpots();
  const spot = spots[b.spotIndex % spots.length]!;
  const now = seconds();

  // Rotation check
  if (spots.length > 1) {
    const left = b.rotatesAt - now;
    if (!b.warned && left <= WARN_BEFORE_S && left > 0) {
      b.warned = true;
      const nextSpot = spots[b.nextSpotIndex % spots.length]!;
      announce(`Beacon moving to ${nextSpot.name} in ${Math.ceil(left)}s!`);
    }
    if (left <= 0) {
      spawnBeaconAt(b.nextSpotIndex);
      return;
    }
  }

  const ent = world.entity(b.entityId);
  if (!ent) return;

  // Count living soldiers per team inside the beacon ring
  const counts = new Map<number, number>();
  const living = players.all({ alive: true }).filter((p) => !p.isSummon);
  for (const p of living) {
    if (math.hypot(p.x - ent.x, p.y - ent.y) <= BEACON_RADIUS) {
      counts.set(p.team, (counts.get(p.team) ?? 0) + 1);
    }
  }

  const presentTeams = [...counts.keys()];
  if (presentTeams.length === 0) {
    b.holder = -1;
    ent.setState("open");
    ent.setColor(NEUTRAL_COLOR);
  } else if (presentTeams.length === 1) {
    const teamIdx = presentTeams[0]!;
    const n = counts.get(teamIdx) ?? 1;
    b.holder = teamIdx;
    const pts = n >= 3 ? 2 : 1;
    match.setScore(teamIdx, match.score(teamIdx) + pts);
    const teamName = match.teams().find((t) => t.index === teamIdx)?.name ?? `Team ${teamIdx + 1}`;
    ent.setState(`${teamName} +${pts}`);
    ent.setColor(TEAM_COLORS[teamIdx % TEAM_COLORS.length] ?? NEUTRAL_COLOR);
  } else {
    b.holder = -2;
    ent.setState("contested");
    ent.setColor(CONTESTED_COLOR);
  }

  saveBeacon(b, spot);

  // Direct bots to race to & contest the active beacon
  for (const p of living) {
    if (!p.isBot) continue;
    const d = math.hypot(p.x - ent.x, p.y - ent.y);
    if (d > BEACON_RADIUS * 0.85) {
      bot.moveTo(p.id, ent.x, ent.y, { sprint: true });
    } else {
      bot.hold(p.id, p.x, p.y);
    }
  }
});
