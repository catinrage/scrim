# Creator Workflow: CLI, Validation & Scrim Tools

Scrim ships a zero-dependency creator toolchain so you can scaffold, validate, pack, and test-play custom games in seconds — from either the terminal (`pack:new` / `pack:check`) or the visual **Scrim Tools Workshop Studio**.

## 1. Scaffold a New Package (`bun run pack:new`)

Create a complete, ready-to-run package from one of four curated starter templates:

```bash
# List available templates
bun run pack:new --list

# Minimal standalone mode ("scrim" v1.19 + "scrim/std")
bun run pack:new neon-skirmish

# Custom mode with a sandboxed Scrim Surface HUD (window.ScrimUI)
bun run pack:new cyber-arena --template=surface-hud --author="Ada"

# Tactical stealth & melee backstab starter (beforeDamage + beforeFootstep + bot.*)
bun run pack:new night-raid --template=stealth --map=depot

# Custom 3D SDF weapon + custom .scrimmap.json arena + teams/attributes
bun run pack:new pulse-foundry --template=content-pack
```

### Curated Starter Templates

| Template | What It Includes | Default Map |
| --- | --- | --- |
| `minimal` | Clean standalone `"scripted"` mode with `runScoreMatch` + `useSandboxLoadout` + streak announcements | `dust-yard` |
| `surface-hud` | Sandboxed Scrim Surface HUD (`ui/index.html`, `ui/style.css`, `ui/main.ts`) wired to `tables.*`, `ui.send`, and `ui.on` | `dust-yard` |
| `stealth` | `beforeDamage` rear-arc silent backstab takedowns, `beforeFootstep` crouch silence, `beforeNoise` dampening, and `bot.*` patrol loop | `depot` |
| `content-pack` | Custom 3D SDF weapon (`data/items.json` + `data/models.json`), custom `maps/arena.scrimmap.json`, team & attribute overrides | `maps/arena.scrimmap.json` |

### CLI Options

- `-t, --template <id>` — `minimal` (default), `surface-hud`, `stealth`, or `content-pack`
- `-d, --dir <path>` — Parent folder where `<id>/` is created (default: `addons/`)
- `-o, --out <path>` — Write directly into an explicit target directory
- `--title <text>` / `--author <text>` / `--map <id>` — Override `scrim.json` metadata
- `-f, --force` — Overwrite an existing directory
- `--no-types` — Skip copying `scrim.d.ts` (and `scrim-ui.d.ts`) into the package

::: tip Standalone TypeScript IntelliSense
By default `pack:new` copies `types/scrim.d.ts` (and `types/scrim-ui.d.ts` for Surface UI packs) beside `tsconfig.json` so VS Code gives full autocomplete anywhere on disk. Scrim's packer automatically excludes `tsconfig.json` and `*.d.ts` from `.scrimpack` bundles.
:::

## 2. Validate Before Shipping (`bun run pack:check`)

Run the package validator on any custom game directory (or via `bun run pack:new --validate <dir>`):

```bash
bun run pack:check addons/night-raid
bun run pack:check examples/packages/shadow-ops
bun run pack:check addons/night-raid --json
```

`pack:check` runs seven automated checks with actionable fix hints:

1. **Manifest schema (`scrim.json`)** — Required fields, safe relative paths, valid ranges, and author/blurb warnings.
2. **Server scripts (`scripts/*.ts`)** — File existence, TypeScript syntax check, SDK import allowlist (`"scrim"`, `"scrim/std"`, or relative package modules), and determinism lint (warns on `Math.random`, `Date`, `performance.now`, or transcendental `Math.*` instead of `dice.*`, `seconds()`, and `math.*`).
3. **Maps** — Verifies built-in map IDs or parses custom `maps/*.scrimmap.json` files.
4. **Data tables (`data/*.json`)** — Validates `attributes`, `teams`, `items`, `models`, and `vfx` against Scrim's exact runtime schemas.
5. **Client assets & GLSL shaders** — Confirms declared icons, covers, sounds, and `shaders/*.frag` pass static validation.
6. **Scrim Surface UI (`ui/`)** — Checks `ui.entry`, transpiles `ui/*.ts` → `ui/*.js`, verifies local `<script src>` / `<link href>` targets exist, and warns on external CDN URLs blocked by Surface's offline CSP.
7. **Dry-run `.scrimpack` pack & unpack** — Compresses the client bundle, checks SHA-256 round-trip, enforces size/file caps (16 MB gzip / 32 MB raw / 128 files), and confirms **0 server scripts** were included.

## 3. Visual Workflow in Scrim Tools

Launch **Scrim Tools Workshop Studio** from the desktop app (`--tools`) or browser (`http://localhost:4433/?tools=1`):

1. **Create with a Starter Template** — Click **+ Create New Custom Game** and pick *Minimal Mode*, *Scrim Surface HUD*, *Stealth & Backstab*, or *Custom 3D Content Pack* alongside your starting map (or *Blank Arena*).
2. **Author Visually Across Four Tabs**:
   - **Hammer (Map)** — Live WebGL2 tile, prop, lighting, and spawn editor.
   - **Manifest & Rules** — Form editor for metadata, time-of-day, weather, bots, and match rules.
   - **Attributes & Teams** — Tune player/weapon stats, custom 3D SDF models, and team colors.
   - **Scripts & Pack** — Inspect server-only scripts, scaffold `ui/` in one click, review the live **Pre-Export Validation Checklist**, inspect SHA-256 + file table, and export `.scrimpack`.
3. **Test Play Instantly** — Click **▶ Launch in Scrim** to boot your addon on a local server and jump straight in.

## 4. Host & Share

```bash
# Host your validated package for multiplayer
bun run server --port=4477 --addon=addons/night-raid
```

Joining clients automatically download the verified `.scrimpack` over HTTP while your `scripts/` stay strictly on the server.

## Next Steps

- Walk through a full stealth infiltration package in [Example: Shadow Ops (Stealth & Surface HUD)](/examples/shadow-ops)
- Review every `scrim.json` option in [scrim.json Schema Reference](/reference/manifest)
