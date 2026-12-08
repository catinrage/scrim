/**
 * Standalone non-shooter reference game package built strictly on `src/engine/` (`M4.1` / `M4.3` / `M4.4`):
 *
 * Imports NOTHING from Scrim's shooter arsenal, vehicles, buildings, or tactical modes — proves a
 * second game (unarmed exploration & waypoint tagging) can be authored cleanly against `src/engine/`
 * alone, validated via `validateSimContent`, and stepped on the engine's `Sim`.
 */
import { createContentSet, idleCommand, validateSimContent, type ContentSet, type GameModeDef, type GamePackage } from "../engine";

export interface ExplorerState {
  ticks: number;
  discovered: number;
  [key: string]: number;
}

export const EXPLORER_TEAM_DEF = {
  id: "test-explorer-guild",
  name: "Explorers",
  skins: 1,
  spawns: 0,
  roster: { names: ["Pathfinder", "Surveyor"], primaries: [] },
  actor: "soldier",
} as const;

export const EXPLORER_MODE: GameModeDef<ExplorerState> = {
  id: "test-explorer-demo",
  name: "Explorer Demo",
  teams: [EXPLORER_TEAM_DEF.id],
  setup: () => ({ ticks: 0, discovered: 0 }),
  loadout: () => [],
  spawnAt: () => ({ x: 4.5, y: 4.5, angle: 0, index: 0, spawn: { x: 4.5, y: 4.5, angle: 0, team: 0 } }),
  respawnDelay: () => 1,
  onKill: () => {},
  tick: (ctx, st) => {
    st.ticks++;
    if (ctx.state.soldiers.some((s) => s.alive && s.x > 5.0)) st.discovered = 1;
  },
};

export const EXPLORER_DEMO_PACKAGE: GamePackage = {
  id: "explorer-demo",
  name: "Explorer Demo (Non-Shooter Reference Game)",
  content: {
    damageTypes: [
      { id: "melee", name: "Contact", armour: 0 },
      { id: "explosive", name: "Force", armour: 0 },
      { id: "fire", name: "Heat", armour: 0 },
    ] as any,
    profiles: [{ id: "explorer", scale: {} }],
    statuses: [
      { id: "dazed", name: "Dazed", duration: 1 },
      { id: "mending", name: "Mending", duration: 1 },
    ] as any,
    teams: [EXPLORER_TEAM_DEF],
    actors: [
      {
        id: "explorer",
        name: "Explorer",
        radius: 0.35,
        crowdRadius: 0.35,
        hp: 100,
        profile: "explorer",
        speed: 4.5,
        stance: { walk: 0.5, crouch: 0.5 },
        carries: false,
        brain: "explorer-idle",
      } as any,
    ],
  },
  brains: [
    {
      id: "explorer-idle",
      think: () => idleCommand(),
      heard: () => {},
    },
  ],
  modes: [EXPLORER_MODE],
};

/** Build and validate the standalone Explorer Demo content set. */
export function buildExplorerContentSet(): ContentSet {
  const set = createContentSet([EXPLORER_DEMO_PACKAGE]);
  const check = validateSimContent(set);
  if (!check.ok) {
    throw new Error(`Explorer demo content invalid: ${check.errors.map((e) => e.message).join("; ")}`);
  }
  return set;
}
