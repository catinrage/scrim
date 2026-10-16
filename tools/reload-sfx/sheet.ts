/**
 * The reload sound sheet: which clip plays at which moment of every item's reload. Each item with a reload is in one
 * group, a group names its timeline (tools/reload-sfx/timelines.ts: the rig's keyframes), and every event becomes an
 * offset in seconds from the start of a sim stage event (the `reload` event the client hears per stage), so a clip
 * plays as the animation does its thing on every client.
 *
 *   bun tools/reload-sfx/sheet.ts     writes tools/reload-sfx/sheet.json
 */
import { ITEMS } from "../../src/sim/content";
import { MAG_STAGES, reloadOf, stageDuration } from "../../src/sim/items/reload";
import type { ItemDef, ReloadDef } from "../../src/sim/items/types";
import type { ReloadStage } from "../../src/sim/state";
import { CLIPS, type ClipSpec } from "./clips";
import { BELT, CARTRIDGE, CYLINDER, FLAMETHROWER, M2, magTimeline, MINIGUN, MORTAR, MUZZLE, pumpClose, REFUEL, shellTimeline, type Mark, type StageMark } from "./timelines";

export interface SheetEvent {
  readonly stage: ReloadStage;
  /** Seconds after the stage's event. */
  readonly offset: number;
  readonly clip: string;
  readonly gain?: number;
}

export interface SheetItem {
  readonly item: string;
  readonly kind: "mag" | "shell";
  /** The whole reload (s): a magazine's `time`; a tube's start + one shell + pump. */
  readonly time: number;
  /** The group it sounds as (the clips it shares). */
  readonly group: string;
  readonly events: readonly SheetEvent[];
}

export interface Sheet {
  readonly clips: readonly ClipSpec[];
  readonly items: readonly SheetItem[];
}

interface Group {
  readonly id: string;
  readonly items: readonly string[];
  /** On a magazine-style reload's timeline (fractions of it), or on its stages (seconds). */
  readonly marks?: readonly Mark[];
  readonly stages?: readonly StageMark[];
}

const pistolPoly = { out: "pistol-poly-mag-out", in: "pistol-poly-mag-in", back: "pistol-poly-slide-back", home: "pistol-poly-slide-release", hand: "off" } as const;
const pistolSteel = { out: "pistol-steel-mag-out", in: "pistol-steel-mag-in", back: "pistol-steel-slide-back", home: "pistol-steel-slide-release", hand: "off" } as const;
const smg = { out: "smg-mag-out", in: "smg-mag-in", back: "smg-handle-back", home: "smg-handle-release", hand: "off" } as const;
const ar = { out: "ar-mag-out", in: "ar-mag-in", back: "ar-handle-back", home: "ar-handle-release", hand: "off" } as const;
const battle = { out: "battle-mag-out", in: "battle-mag-in", back: "battle-handle-back", home: "battle-handle-release", hand: "off" } as const;
const sniper = { out: "sniper-mag-out", in: "sniper-mag-in", up: "bolt-up", back: "bolt-back", home: "bolt-forward", down: "bolt-down", hand: "right" } as const;

/** Every item with a reload, by how it sounds. */
export const GROUPS: readonly Group[] = [
  { id: "pistol-polymer", items: ["sidearm", "glock-18", "usp-s", "p2000", "p250", "five-seven"], marks: magTimeline(pistolPoly) },
  { id: "pistol-steel", items: ["cz75-auto"], marks: magTimeline(pistolSteel) },
  { id: "pistol-deagle", items: ["deagle"], marks: magTimeline({ ...pistolSteel, gain: 1.15 }) },
  // The Tec-9: a steel pistol's magazine, an SMG's cocking knob (its look's bolt: "handle").
  { id: "pistol-tec9", items: ["tec-9"], marks: magTimeline({ ...pistolSteel, back: "smg-handle-back", home: "smg-handle-release" }) },
  { id: "revolver", items: ["r8-revolver"], marks: CYLINDER },
  { id: "smg", items: ["mac10", "mp9", "mp7", "mp5sd", "ump45", "bizon"], marks: magTimeline(smg) },
  { id: "smg-p90", items: ["p90"], marks: magTimeline({ ...smg, out: "p90-mag-out", in: "p90-mag-in" }) },
  { id: "rifle-ar", items: ["carbine", "m4a4", "m4a1s", "famas", "aug", "f2000"], marks: magTimeline(ar) },
  { id: "rifle-ak", items: ["ak47", "galil", "sg553"], marks: magTimeline({ out: "ak-mag-out", in: "ak-mag-in", back: "ak-handle-back", home: "ak-handle-release", hand: "right" }) },
  { id: "sniper-auto", items: ["g3sg1", "scar20"], marks: magTimeline(battle) },
  { id: "sniper-bolt", items: ["longshot", "ssg08"], marks: magTimeline(sniper) },
  { id: "sniper-awp", items: ["awp"], marks: magTimeline({ ...sniper, gain: 1.15 }) },
  // The Garand: nothing to release (a part-spent clip is thrown at the start: its own `clip` sound), the op rod by the firing hand.
  { id: "rifle-garand", items: ["garand"], marks: magTimeline({ in: "garand-clip-in", back: "garand-oprod-back", home: "garand-oprod-release", hand: "right" }) },
  { id: "shotgun-pump", items: ["scattergun", "nova", "sawedoff"], stages: shellTimeline("shell-insert", pumpClose("pump-back", "pump-forward")) },
  { id: "shotgun-semi", items: ["xm1014"], stages: shellTimeline("shell-insert", pumpClose("ar-handle-back", "ar-handle-release")) },
  // The MAG-7: a box magazine in its grip, then the pump racked by the off hand (its `handle`).
  { id: "shotgun-mag", items: ["mag7"], marks: magTimeline({ ...battle, back: "pump-back", home: "pump-forward" }) },
  { id: "mg-belt", items: ["m249", "negev"], marks: BELT },
  { id: "minigun", items: ["m134"], marks: MINIGUN },
  { id: "mg-m2", items: ["m2"], stages: M2 },
  { id: "launcher-rpg", items: ["rpg7"], marks: MUZZLE },
  { id: "launcher-m32", items: ["m32"], stages: shellTimeline("m32-round-in", [[0.05, "m32-close"]], "m32-open") },
  { id: "mortar", items: ["m252"], stages: MORTAR },
  { id: "chainsaw", items: ["chainsaw"], marks: REFUEL },
  { id: "flamethrower", items: ["flamethrower"], marks: FLAMETHROWER },
  { id: "taser", items: ["taser"], marks: CARTRIDGE },
  { id: "laser-rifle", items: ["laser-rifle"], marks: magTimeline({ out: "laser-cell-out", in: "laser-cell-in", back: "laser-charge", hand: "off" }) },
  { id: "sunlance", items: ["sunlance"], marks: magTimeline({ out: "sun-cell-out", in: "sun-cell-in", back: "sun-charge", hand: "off" }) },
];

type MagReload = Extract<ReloadDef, { kind: "mag" }>;

/** A fraction of a magazine reload as (stage, seconds into it): the stage whose share holds it. */
function onStage(reload: MagReload, u: number): { stage: ReloadStage; offset: number } {
  const stages = reload.stages ?? MAG_STAGES;
  let at = 0;
  for (const [stage, share] of stages) {
    if (u < at + share - 1e-9) return { stage, offset: (u - at) * reload.time };
    at += share;
  }
  throw new Error(`fraction ${u} lies past the reload's stages`);
}

const round = (x: number): number => Math.round(x * 1000) / 1000;
const withGain = (e: Omit<SheetEvent, "gain">, gain: number | undefined): SheetEvent => (gain === undefined || gain === 1 ? e : { ...e, gain });

function eventsOf(def: ItemDef, g: Group): SheetEvent[] {
  const reload = reloadOf(def);
  if (g.marks) {
    if (reload.kind !== "mag") throw new Error(`${def.id}: a magazine timeline for a ${reload.kind} reload`);
    return g.marks.map((m) => {
      const { stage, offset } = onStage(reload, m.u);
      return withGain({ stage, offset: round(offset), clip: m.clip }, m.gain);
    });
  }
  return (g.stages ?? []).map((m) => withGain({ stage: m.stage, offset: round(m.at ?? (m.share ?? 0) * stageDuration(reload, m.stage)), clip: m.clip }, m.gain));
}

function timeOf(reload: ReloadDef): number {
  if (reload.kind === "mag") return reload.time;
  if (reload.kind === "shell") return round(stageDuration(reload, "start") + reload.perShell + stageDuration(reload, "bolt"));
  return 0;
}

/** The sheet, checked: every item with a reload in exactly one group, every group's item real, every clip known. */
export function buildSheet(): Sheet {
  const clipIds = new Set(CLIPS.map((c) => c.id));
  const seen = new Set<string>();
  const items: SheetItem[] = [];
  for (const g of GROUPS) {
    for (const id of g.items) {
      const def = ITEMS.find(id);
      if (!def) throw new Error(`${g.id}: no item ${id}`);
      if (seen.has(id)) throw new Error(`${id} is in two groups`);
      seen.add(id);
      const reload = reloadOf(def);
      if (reload.kind === "none") throw new Error(`${id} does not reload`);
      const events = eventsOf(def, g);
      for (const e of events) if (!clipIds.has(e.clip)) throw new Error(`${id}: no clip ${e.clip}`);
      items.push({ item: id, kind: reload.kind, time: timeOf(reload), group: g.id, events });
    }
  }
  const missing = ITEMS.all.filter((d) => reloadOf(d).kind !== "none" && !seen.has(d.id)).map((d) => d.id);
  if (missing.length > 0) throw new Error(`no group for ${missing.join(", ")}`);
  const used = new Set(items.flatMap((i) => i.events.map((e) => e.clip)));
  const unused = CLIPS.filter((c) => !used.has(c.id)).map((c) => c.id);
  if (unused.length > 0) throw new Error(`clips nobody plays: ${unused.join(", ")}`);
  return { clips: CLIPS, items };
}

if (import.meta.main) {
  const sheet = buildSheet();
  await Bun.write(new URL("./sheet.json", import.meta.url), `${JSON.stringify(sheet, null, 2)}\n`);
  process.stdout.write(`${sheet.items.length} items, ${sheet.clips.length} clips, ${GROUPS.length} groups\n`);
}
