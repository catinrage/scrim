/**
 * The teams' looks (docs/design/foundation.md §3.10 "Team, status and mode
 * looks"; P6a.2): everything a player sees of a team, by its definition's id
 * (sim/content/teams.ts TEAMS) — its colour on the HUD (name tags, the kill
 * feed, the scoreboard, the radar, the sandbox panel, the kit picker), on
 * the bodies (the soldier shader's team colour: headgear, shoulders, ID
 * panels, the rim at night; the ring on the ground; the sleeves' shade) and
 * its skins (client/rig/skins.ts kits), which are the soldier palette's rows:
 * every look's skins in registry order, so a soldier is drawn with its team
 * look's first row + its skin, and N teams draw with one program
 * (render/glsl/entity-soldier-skins.ts). The client never compares teams: it
 * finds a soldier's look through the state (`teamLook`) and asks the sim's
 * relations who is a friend (sim/teams/teams.ts).
 *
 * APPEND ONLY (the palette's rows follow this order). Looks under `test-` ids
 * dress the test-only teams: the N-team proofs' third team, whose definition
 * is in TEAMS only for a test or a `?testdefs` page — its look stays here, as
 * its kits are four of the soldier shader's palette rows.
 */
import { registerPaletteProvider } from "../../render/skin-codes";
import { Registry } from "../../sim/registry";
import { ACTORS } from "../../sim/content";
import type { TeamsView } from "../../sim/teams/teams";
import { ACTOR_LOOKS } from "./actor-looks";
import { FREE_COLOR, FREE_FOR_ALL, GUARDS, GUARDS_COLOR, MILITIA, MILITIA_COLOR, RAIDERS, RAIDERS_COLOR, TASK_FORCE, TASK_FORCE_COLOR, THIEVES, THIEVES_COLOR, type Rgb, type SkinLook } from "../rig/skins";
import type { BearingId, WornLook } from "./manner-types";
import { NIGHTFALL_TEAM_LOOKS } from "./nightfall/sides";
import { SUITS } from "./armour/suits";

/** The settings fields that remember the kit a player picks on a team (Settings › Kit; client/settings.ts). */
export type KitPick = "skinRaiders" | "skinTaskForce";

export interface TeamLook {
  /** The team definition it dresses (TEAMS). */
  readonly id: string;
  /** Its colour on the HUD (CSS): name tags, the kill feed, the scoreboard, the radar, the panel, the kit picker. */
  readonly css: string;
  /** Its colour on the bodies (linear): the soldier shader's TEAM — headgear, shoulders, ID panels, the rim at night. */
  readonly color: Rgb;
  /** The ring's paint on the ground round its soldiers' feet (linear; lit like the floor). */
  readonly ring: Rgb;
  /** Its sleeves' shade against the cloth (the raiders' a shade darker, the task force's lighter). */
  readonly sleeve: number;
  /** The kits its soldiers wear, in `Soldier.skin`'s order (as many as its definition's `skins`): its palette rows. */
  readonly skins: readonly SkinLook[];
  /** The settings field that remembers the kit the player picks on it (none: its classic look, no row in the picker). */
  readonly pick?: KitPick;
  // appended (Settings › Accessibility › Team colours)
  /**
   * Its colour on the HUD and its ring on the ground in the palette told apart without red and green (Okabe and Ito's:
   * orange, sky blue, bluish green, yellow, reddish purple). Absent: its own colours in every palette.
   */
  readonly safe?: { readonly css: string; readonly ring: Rgb };
  // appended (Heist: the thief and the guard as characters)
  /** How its members carry themselves (client/rig/bearing.ts BEARINGS); absent: as soldiers do. */
  readonly bearing?: BearingId;
  /** What they wear and carry that their hands do not hold (client/systems/worn-kit.ts), in draw order. */
  readonly wears?: readonly WornLook[];
  /**
   * Their rim light, as a share of a soldier's (absent: 1): dark clothes on dark ground at night are an outline or
   * nothing, so a side dressed in black takes a stronger one.
   */
  readonly rim?: number;
  /** The announcer clip for this side's victory (audio/announcer-clips.ts). */
  readonly victory?: string;
}

const LOOKS: readonly TeamLook[] = [
  { id: "raiders", css: "#ff7556", color: RAIDERS_COLOR, ring: [0.8, 0.03, 0.07], sleeve: 0.9, skins: RAIDERS, pick: "skinRaiders", safe: { css: "#ffb000", ring: [0.9, 0.42, 0] }, victory: "raiders-win" },
  { id: "taskforce", css: "#7eaaff", color: TASK_FORCE_COLOR, ring: [0.04, 0.2, 0.95], sleeve: 1.1, skins: TASK_FORCE, pick: "skinTaskForce", safe: { css: "#56b4e9", ring: [0.09, 0.45, 0.82] }, victory: "taskforce-win" },
];

/** The N-team proofs' third team (sim/content/teams.ts TEST_TEAM_DEFS): the raiders' kits in emerald. */
const TEST_LOOKS: readonly TeamLook[] = [{ id: "test-militia", css: "#6fdc84", color: MILITIA_COLOR, ring: [0.04, 0.62, 0.14], sleeve: 0.9, skins: MILITIA }];

/**
 * The deathmatch's one team (foundation P6b: `everyone`, hostile to itself): violet, both sides' kits. Appended after
 * the test team's look, so no palette row moves.
 */
const FREE_LOOKS: readonly TeamLook[] = [{ id: "everyone", css: "#c890ff", color: FREE_COLOR, ring: [0.42, 0.04, 0.78], sleeve: 1, skins: FREE_FOR_ALL, safe: { css: "#e58fc0", ring: [0.6, 0.19, 0.39] } }];

/**
 * The heist's sides (sim/content/teams.ts `thieves`, `guards`; appended after the deathmatch's, so no palette row
 * moves): the thieves in teal, a cool colour that keeps to the dark — on their bodies only the band round a balaclava
 * and a sling's stitching (client/rig/skins.ts THIEVES) —, and the guards in a night watch's amber.
 */
const HEIST_LOOKS: readonly TeamLook[] = [
  {
    id: "thieves",
    css: "#5fe0d0",
    color: THIEVES_COLOR,
    ring: [0.04, 0.6, 0.55],
    sleeve: 0.92,
    skins: THIEVES,
    safe: { css: "#56b4e9", ring: [0.09, 0.45, 0.82] },
    bearing: "prowler",
    rim: 1.6,
    victory: "thieves-win",
    wears: [
      // (Their light is the flashlight on the shoulder strap, as everyone's: client/looks/equipment/flashlight.ts.)
      // The noise makers, in a row across the back of the belt, each on its end with its bell up (from above: three
      // small brass rings, not three red sticks): one tin fewer for each one thrown.
      { on: "belt", at: { x: -0.15, y: -0.075, z: -0.03 }, pitch: Math.PI / 2, tag: "noise", nth: 1, scale: 0.85 },
      { on: "belt", at: { x: -0.162, y: 0, z: -0.03 }, pitch: Math.PI / 2, tag: "noise", nth: 2, scale: 0.85 },
      { on: "belt", at: { x: -0.15, y: 0.075, z: -0.03 }, pitch: Math.PI / 2, tag: "noise", nth: 3, scale: 0.85 },
    ],
  },
  {
    id: "guards",
    css: "#ffb648",
    color: GUARDS_COLOR,
    ring: [0.95, 0.5, 0.04],
    sleeve: 1.06,
    skins: GUARDS,
    safe: { css: "#f0e442", ring: [0.86, 0.77, 0.05] },
    bearing: "watchman",
    victory: "guards-win",
    wears: [
      // (Their light is the flashlight on the shoulder strap, as everyone's: client/looks/equipment/flashlight.ts.)
      // The duty belt: the sidearm in its holster on the right hip, muzzle down; the keys hanging at the left; the
      // cuffs in their case at the back.
      { on: "belt", at: { x: 0.02, y: 0.225, z: 0.0 }, pitch: -1.3, tag: "pistol", scale: 1.1 },
      { on: "belt", at: { x: 0.07, y: -0.2, z: -0.06 }, yaw: 0.5, pitch: -1.2, tag: "keys", scale: 1.5 },
      { on: "belt", at: { x: -0.185, y: 0.07, z: 0.02 }, yaw: Math.PI / 2, pitch: -0.5, tag: "cuffs", scale: 0.9 },
    ],
  },
];

export const TEAM_LOOKS = new Registry<TeamLook>("team look").add(...LOOKS).add(...TEST_LOOKS).add(...FREE_LOOKS).add(...HEIST_LOOKS);
// appended (Nightfall: the survivors and the Hollow, client/looks/nightfall/sides.ts)
TEAM_LOOKS.add(...NIGHTFALL_TEAM_LOOKS);

/** The look of team `team` in play (its definition's): null for no team, one not in play, or a definition nobody dressed. */
export function teamLook(t: TeamsView, team: number): TeamLook | null {
  const s = team >= 0 ? t.teams[team] : undefined;
  return s ? (TEAM_LOOKS.find(s.def) ?? null) : null;
}

/** The palette in use (Settings › Accessibility › Team colours; the game sets it as its settings apply: client/game.ts). */
let palette: "standard" | "safe" = "standard";

/** The teams' colours on the HUD and on the ground from now on: the standard ones, or those told apart without red and green. */
export function setTeamPalette(to: "standard" | "safe"): void {
  palette = to;
}

/** A look's colour on the HUD (CSS), in the palette in use. */
export const lookCss = (look: TeamLook): string => (palette === "safe" ? (look.safe?.css ?? look.css) : look.css);

/** A look's ring on the ground (linear), in the palette in use. */
export const lookRing = (look: TeamLook): Rgb => (palette === "safe" ? (look.safe?.ring ?? look.ring) : look.ring);

/** Team `team`'s colour on the HUD (null: no team — a dummy, the world, a soldier who left). */
export function teamCss(t: TeamsView, team: number): string | null {
  const look = teamLook(t, team);
  return look ? lookCss(look) : null;
}

/** Team `team`'s ring on the ground (null: no team). */
export function teamRing(t: TeamsView, team: number): Rgb | null {
  const look = teamLook(t, team);
  return look ? lookRing(look) : null;
}

/** The kit a look's soldiers wear for skin `skin` (an unknown one: its classic look). */
export const skinOf = (look: TeamLook, skin: number): SkinLook => look.skins[skin] ?? look.skins[0]!;

/** The index in a look's kits of the one with settings id `id`, or −1. */
export const skinIndex = (look: TeamLook, id: string): number => look.skins.findIndex((s) => s.id === id);

/** The kits a settings field may name (its definition's choices: client/config): the ids of the kits of the look it remembers. */
export const kitChoices = (pick: KitPick): readonly string[] => TEAM_LOOKS.all.find((l) => l.pick === pick)?.skins.map((s) => s.id) ?? [];

/** The skin (index) the player picked for a team (Settings › Kit, its look's `pick` field): the classic look without one, or for an unknown id. */
export function pickedSkin(picks: Readonly<Record<KitPick, string>>, look: TeamLook | null): number {
  return look?.pick ? Math.max(0, skinIndex(look, picks[look.pick])) : 0;
}

// --------------------------------------------------------------- the palette

/**
 * What a palette row takes from its look: whose it is, its colour on the body, its sleeves' shade — and, a team
 * look's own, how its members carry themselves, what they wear and their rim (an actor's look has none of these).
 */
export type PaletteLook = Pick<TeamLook, "id" | "color" | "sleeve"> & Partial<Pick<TeamLook, "bearing" | "wears" | "rim">>;

/** One row of the soldier palette: a team look and one of its kits — or an actor's look and its own (client/looks/actor-looks.ts). */
export interface PaletteRow {
  readonly look: PaletteLook;
  readonly skin: SkinLook;
}

/** Each look's first row, by id (rebuilt when a look is added: tests add `test-` ones); each actor look's row; each suit's. */
const bases = new Map<string, number>();
const actorRows = new Map<string, number>();
const suitRows = new Map<string, number>();
let rows: PaletteRow[] = [];

/** A suit's row has no side of its own: the body's team colour is read from its team's row (glsl `palette`). */
const NO_SIDE: Rgb = [0, 0, 0];

function paletteOf(): readonly PaletteRow[] {
  if (bases.size !== TEAM_LOOKS.all.length || actorRows.size !== ACTOR_LOOKS.all.length || suitRows.size !== SUITS.all.length) {
    rows = [];
    bases.clear();
    actorRows.clear();
    suitRows.clear();
    for (const look of TEAM_LOOKS.all) {
      bases.set(look.id, rows.length);
      for (const skin of look.skins) rows.push({ look, skin });
    }
    // The actors' own looks after the teams' rows: a team look added later would move them, so the tables are made
    // once every look is registered (the shader's are: render/glsl/entity-soldier-skins.ts).
    for (const look of ACTOR_LOOKS.all) {
      actorRows.set(look.id, rows.length);
      rows.push({ look, skin: look.skin });
    }
    // The armours' suits after them (client/looks/armour/suits.ts): a body wears one over its own row.
    for (const suit of SUITS.all) {
      suitRows.set(suit.id, rows.length);
      rows.push({ look: { id: suit.id, color: NO_SIDE, sleeve: 1 }, skin: suit.skin });
    }
  }
  return rows;
}

/** The palette row of suit `id` (client/looks/armour/suits.ts), or 0: none — the body wears its own kit. */
export function suitRow(id: string | undefined): number {
  if (id === undefined) return 0;
  paletteOf();
  return suitRows.get(id) ?? 0;
}

/** Every palette row in order — each team look's kits, looks in registry order, then each actor look's, then each suit's: what the soldier shader's tables hold. */
export const paletteRows = (): readonly PaletteRow[] => paletteOf();

registerPaletteProvider(paletteRows);

/** The palette row of actor `actor`'s own look, or -1: it has none (its team dresses it). */
export function actorRow(actor: string): number {
  paletteOf();
  return actorRows.get(ACTORS.find(actor)?.look ?? actor) ?? -1;
}

/** The palette row a body is drawn with: its actor's own look's, else its team look's first row + its skin (`paletteRow`). */
export function bodyRow(t: TeamsView, s: { readonly team: number; readonly skin: number; readonly actor: string }): number {
  const own = actorRow(s.actor);
  return own >= 0 ? own : paletteRow(t, s.team, s.skin);
}

/** The first palette row of a look (its kits' rows follow). */
export function paletteBase(look: TeamLook): number {
  paletteOf();
  return bases.get(look.id) ?? 0;
}

/** The palette row a soldier of team `team` in skin `skin` is drawn with: its look's first row + the skin (row 0 with no look). */
export function paletteRow(t: TeamsView, team: number, skin: number): number {
  const look = teamLook(t, team);
  if (!look) return 0;
  return paletteBase(look) + (Number.isInteger(skin) && skin >= 0 && skin < look.skins.length ? skin : 0);
}
