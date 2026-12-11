# Getting Started

Scrim is a **deterministic 2.5D multiplayer game platform**. Every game — whether it is a shipped mode like Team Deathmatch and Capture the Flag or your own top-down RTS, arena brawler, or horror survival game — is packaged as a folder with a `scrim.json` manifest and server-side TypeScript scripts.

## Prerequisites

- **Scrim** desktop app or repository checkout (`bun install`)
- **TypeScript / VS Code** (recommended for full autocomplete using [`types/scrim.d.ts`](https://github.com/catinrage/scrim/blob/main/types/scrim.d.ts))

## 1. Scaffold or Create a Package Folder

The fastest way to start is the built-in scaffolding CLI (`minimal`, `surface-hud`, `stealth`, or `content-pack`):

```bash
bun run pack:new my-game --template=minimal --author="You"
bun run pack:check addons/my-game
```

See the full [Creator Workflow (CLI, Validation & Scrim Tools)](/guide/creator-workflow) guide for every template and option, or create a folder manually inside your Scrim profile's `addons/` directory (on Windows: `%APPDATA%\Scrim\addons\my-game\`, or in the repository under `addons/my-game/`):

```text
my-game/
├── scrim.json          # Package manifest (teams, map, rules, scripts, UI)
├── tsconfig.json       # Optional: IDE type checking against scrim.d.ts
├── scripts/
│   └── game.ts         # Server-only gameplay script (QuickJS-NG WASM)
├── data/               # Optional: custom items, 3D SDF models, VFX, teams
├── shaders/            # Optional: validated WebGL2 post shaders (*.frag)
└── ui/                 # Optional: sandboxed Scrim Surface HTML/CSS/JS HUD
```

## 2. Write `scrim.json`

Notice there is **no `baseMode` required** — omitting `baseMode` runs your game on Scrim's blank `"scripted"` runtime where your script owns 100% of scoring, objectives, respawns, and HUD presentation:

```json
{
  "id": "king-of-the-orb",
  "title": "King of the Orb",
  "blurb": "Hold the glowing relic in the center of the yard. First team to 30 points wins.",
  "version": "1.0.0",
  "author": "You",
  "teams": ["raiders", "taskforce"],
  "relations": "versus",
  "map": "dust-yard",
  "bots": [3, 3],
  "rules": {
    "infiniteAmmo": false
  },
  "modeOptions": {
    "scoreLimit": 30,
    "timeLimit": 300,
    "intermission": 8
  },
  "scripts": ["scripts/game.ts"],
  "ui": {
    "hud": "default"
  }
}
```

## 3. Write Your Server Script

Create `scripts/game.ts`. This example spawns an interactive glowing 3D relic at the center of the map, lets players claim it with `E`, attaches it to the carrier's back, and awards 1 team point per second while held:

```ts
import { announce, every, match, on, player, rules, world } from "scrim";
import { runScoreMatch, scoreEnemyKill, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
match.setHud("default");
useSandboxLoadout();

function spawnRelic(): void {
  for (const old of world.entitiesByTag("king-orb")) old.remove();
  const map = world.map();
  world.spawnEntity({
    x: map.width * 0.5,
    y: map.height * 0.5,
    shape: "orb",
    tag: "king-orb",
    label: "Solar Relic",
    color: "#ffbb33",
    state: "idle",
    radius: 0.5,
    height: 1.4,
    interactable: true,
    prompt: "Claim Solar Relic",
    interactRadius: 2.0,
    lightRadius: 7,
    lightIntensity: 0.9,
    everywhere: true,
  });
}

runScoreMatch({
  title: "King of the Orb",
  scoreLimit: 30,
  timeLimit: 300,
  intermission: 8,
  scoreKills: false,
  onStart: () => spawnRelic(),
});

// Track personal K/A/D without awarding team points for kills
on("death", (e) => {
  if (match.state().phase === "play") scoreEnemyKill(e, { teamScore: false });
});

// Attach relic when a player presses E on it
on("entityInteract", (e) => {
  if (e.tag !== "king-orb") return;
  const orb = world.entity(e.entityId);
  const holder = player(e.soldierId);
  if (!orb || !holder || !holder.alive) return;
  if (orb.attachTo(holder.id, "back")) {
    orb.setState("carried");
    announce(`${holder.name} claimed the Solar Relic!`);
  }
});

// Score +1 point every second for the carrier's team
every(1, () => {
  if (match.state().phase !== "play") return;
  const orb = world.entitiesByTag("king-orb")[0];
  if (!orb || orb.carrier < 0) return;
  const holder = player(orb.carrier);
  if (!holder || !holder.alive) return;
  match.setScore(holder.team, match.score(holder.team) + 1);
});
```

## 4. Enable TypeScript Autocomplete

Drop a `tsconfig.json` into your package pointing at Scrim's generated [`types/scrim.d.ts`](https://github.com/catinrage/scrim/blob/main/types/scrim.d.ts):

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noEmit": true
  },
  "include": ["scripts/**/*.ts", "scrim.d.ts"]
}
```

## 5. Run & Hot-Reload Locally

::: code-group

```bash [Browser / Dev Server]
# Launch a built-in first-party scripted game:
bun run dev
# Open http://localhost:4433/?game=ctf
# Or ?game=tdm, ?game=dm, ?game=elimination, ?game=sandbox
```

```bash [Dedicated Server]
# Run a first-party scripted game on a headless server:
bun run server --port=4477 --game=ctf --bots=3v3

# Run your custom package folder:
bun run server --port=4477 --addon=my-game
```

```text [In-Game Console Hot Reload]
# Edit scripts/game.ts and reload live without restarting Scrim:
script.reload my-game
```

:::

::: tip Auto-Download `.scrimpack` for Multiplayer
When players join a dedicated server hosting `--addon=my-game`, Scrim automatically packs client-safe assets (map, `data/*.json`, `shaders/*.frag`, `ui/`, icons, audio) into a verified `.scrimpack` download — while **strictly stripping `scripts/`** so your server code never leaves the host.
:::

## Next Steps

- Learn the 3-layer [Platform Architecture](/guide/architecture)
- Explore reusable match loops in [Standard Library (`scrim/std`)](/guide/stdlib)
- Customize or replace the HUD in [Scrim Surface UI & Standard HUD](/guide/surface-ui)
