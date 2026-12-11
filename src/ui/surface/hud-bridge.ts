/**
 * Replica-safe, fog-of-war-safe Tactical HUD snapshot & radar map builder for Scrim Surface (`window.ScrimUI`).
 *
 * Powers BOTH Scrim's 100% Surface Standard HUD (`std/hud`) AND any community custom HUD package
 * through the exact same sandboxed `MessagePort` protocol — zero privileged DOM access.
 */
import { teamCss } from "../../client/looks/team-looks";
import { teamOfGroup } from "../../sim/teams/teams";
import { lookOf } from "../../client/looks";
import type { VisibilityQuery } from "../../client/visibility";
import { glyphSvg } from "../glyphs";
import { safeCssColor } from "../dom";
import { drawPlan, PLAN_PX } from "../radar-map";
import { blindness } from "../../sim/damage/status";
import { rosterOf } from "../../sim/interest/roster";
import { modeHurries, respawnDelayOf } from "../../sim/teams/mode-registry";
import { matchElapsed, matchOf, matchOver, nextMatchIn, timeLeft } from "../../sim/teams/match";
import { scriptedStateOf, type ScriptedHudMode } from "../../sim/teams/mode-scripted";
import { hostile, teamDef, teamRelation, REL } from "../../sim/teams/teams";
import { FLOOR } from "../../sim/map-types";
import { ownSoldier, type SimView } from "../../sim/view";
import type { Known } from "../../sim/known";
import { CUSTOM_ENTITY_KIND, type CustomEntity } from "../../sim/world/custom-entity";
import { channelOf } from "../channel-bar";
import { ammoHint, countText, hudModel, killedBy, respawnModel } from "../format";
import { actionHint } from "../hud-hints";
import { NO_KEY_LABELS, type KeyLabels } from "../key-labels";
import { statusChips, wornChips } from "../status-row";
import { vehicleHullModel } from "../vehicle-hull";
import type { FeedEntry } from "../ui-events";

/** Resolved HUD mode & hidden section list for the active match. */
export interface SurfaceHudConfig {
  readonly mode: ScriptedHudMode;
  readonly hide: readonly string[];
  readonly crosshair: boolean;
}

/** Compact static map wall grid + pre-rendered architectural floorplan sent ONCE on Surface `init`. */
export interface SurfaceRadarMap {
  readonly w: number;
  readonly h: number;
  readonly cols: number;
  readonly rows: number;
  /** Row-major single-char tile classes: "0" open, "1" low cover, "2" wall/tall, "3" water. */
  readonly tiles: string;
  /** Pre-rendered native architectural floorplan PNG data URL (roads, walls, roofs, doors, placements). */
  readonly planUrl?: string;
  readonly nearRange?: number;
}

export interface SurfaceRadarSight {
  readonly x: number;
  readonly y: number;
  readonly reach: readonly number[];
  readonly from: readonly number[];
  readonly to: readonly number[];
}

/** Per-frame fog-of-war-filtered radar contact list. */
export interface SurfaceRadarFrame {
  readonly enabled: boolean;
  readonly zoom: number;
  readonly zoomLabel?: string;
  readonly zoomMode?: "near" | "far" | "map";
  readonly fog?: boolean;
  readonly darkGlare?: boolean;
  readonly playerX: number;
  readonly playerY: number;
  readonly playerAim: number;
  readonly glare: number;
  readonly friends: readonly { readonly x: number; readonly y: number; readonly aim?: number; readonly alive?: boolean; readonly color: string }[];
  readonly enemies: readonly { readonly x: number; readonly y: number; readonly aim?: number; readonly alive?: boolean; readonly color: string }[];
  readonly ghosts: readonly { readonly x: number; readonly y: number; readonly fade: number; readonly color: string }[];
  readonly pings: readonly { readonly x: number; readonly y: number; readonly fade: number; readonly color: string }[];
  readonly soundPings?: readonly { readonly x: number; readonly y: number; readonly kind: string; readonly progress: number; readonly fake: boolean }[];
  readonly sight?: SurfaceRadarSight | null;
  readonly sharedSights?: readonly SurfaceRadarSight[];
}

export interface SurfaceTileItem {
  readonly uid: number;
  readonly kind: string;
  readonly name: string;
  readonly glyphSvg: string;
  readonly countText: string;
  readonly empty: boolean;
  readonly selected: boolean;
}

export interface SurfaceTileGroup {
  readonly slot: number;
  readonly key: string;
  readonly active: boolean;
  readonly owned: boolean;
  readonly tiles: readonly SurfaceTileItem[];
}

export interface SurfaceTileRow {
  readonly row: number;
  readonly groups: readonly SurfaceTileGroup[];
}

export interface SurfaceSlotItem {
  readonly key: string;
  readonly index: number;
  readonly label: string;
  readonly def: string;
  readonly count: number;
  readonly selected: boolean;
  readonly owned: boolean;
}

export interface SurfaceFeedItem {
  readonly killer: string;
  readonly victim: string;
  readonly source: string;
  readonly killerColor: string | null;
  readonly victimColor: string | null;
  readonly assister: string;
  readonly flashAssist: boolean;
  readonly headshot: boolean;
  readonly local: boolean;
  readonly note: string;
  readonly said: string | null;
}

export interface SurfaceTeamSummary {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly score: number;
  readonly mine: boolean;
  readonly lead: boolean;
  readonly alive: number;
  readonly total: number;
  readonly pips?: { readonly lit: number; readonly of: number };
}

export interface SurfaceBanner {
  readonly eyebrow: string;
  readonly title: string;
  readonly color: string | null;
  readonly outcome: "win" | "loss" | "draw";
  readonly detail: string;
  readonly next: number | null;
}

export interface SurfaceObjectiveItem {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly label: string;
  readonly color: string;
  readonly shape: string;
  readonly state: string;
  readonly team: number;
  readonly carrier: number;
}

/** Complete replica-safe tactical HUD snapshot delivered to `window.ScrimUI.hud()`. */
export interface SurfaceHudSnapshot {
  readonly alive: boolean;
  readonly spectating: boolean;
  readonly hp: number;
  readonly hpMax: number;
  readonly hpFill: number;
  readonly armour: number;
  readonly armourFill: number;
  readonly crouch: number;
  readonly mending: boolean;
  readonly glare: number;
  readonly weapon: string;
  readonly weaponName: string;
  readonly weaponGlyph: string;
  readonly weaponMode: string;
  readonly hasAmmo: boolean;
  readonly ammoState: string;
  readonly magText: string;
  readonly reserveText: string;
  readonly reload: number;
  readonly heat: number;
  readonly overheated: boolean;
  readonly spin: number;
  readonly slots: readonly SurfaceSlotItem[];
  readonly tileRows: readonly SurfaceTileRow[];
  readonly statuses: readonly { readonly id: string; readonly label: string; readonly color: string; readonly left: number; readonly stacks: number }[];
  readonly worn: readonly { readonly key: string; readonly label: string; readonly iconSvg: string; readonly on: boolean; readonly battery: number; readonly flat: boolean }[];
  readonly hull: { readonly name: string; readonly seat: string; readonly hull: number; readonly state: string; readonly lights: boolean | null; readonly engine: boolean } | null;
  readonly hint: string;
  readonly channel: { readonly label: string; readonly progress: number } | null;
  readonly respawn: { readonly seconds: number; readonly progress: number; readonly canSkip: boolean; readonly killerName: string; readonly killerSource: string; readonly killerColor: string | null } | null;
  readonly matchTitle: string;
  readonly matchGoal: string;
  readonly phase: string;
  readonly round: number;
  readonly timeLeft: number | null;
  readonly urgent: boolean;
  readonly ffa: boolean;
  readonly teams: readonly SurfaceTeamSummary[];
  readonly banner: SurfaceBanner | null;
  readonly objectives: readonly SurfaceObjectiveItem[];
  readonly statusChips: readonly string[];
  readonly feed: readonly SurfaceFeedItem[];
  readonly radar: SurfaceRadarFrame;
  readonly scoreboardOpen: boolean;
  readonly keysFade: boolean;
  readonly sandboxKey: boolean;
  readonly briefKey: boolean;
  readonly hudScale?: number;
  readonly config: SurfaceHudConfig;
}

const VALID_HUD_MODES = new Set<string>(["default", "replace", "overlay", "none"]);

/** Resolve the effective HUD configuration from script bag `$hud_cfg`, scripted mode state, or package manifest. */
export function resolveHudConfig(
  sim: SimView,
  pkgConfig?: { readonly hud?: ScriptedHudMode; readonly hideHud?: readonly string[]; readonly crosshair?: boolean } | null,
): SurfaceHudConfig {
  // 1. Highest priority: script runtime `match.setHud(...)` stored in public script bag `$hud_cfg`.
  const bags = sim.state.scripts?.bags;
  if (bags) {
    for (const bag of Object.values(bags)) {
      const cfg = bag.data.$hud_cfg as { mode?: unknown; hide?: unknown; crosshair?: unknown } | undefined;
      if (cfg && typeof cfg === "object" && typeof cfg.mode === "string" && VALID_HUD_MODES.has(cfg.mode)) {
        const hide = Array.isArray(cfg.hide) ? cfg.hide.filter((x): x is string => typeof x === "string") : [];
        return {
          mode: cfg.mode as ScriptedHudMode,
          hide,
          crosshair: typeof cfg.crosshair === "boolean" ? cfg.crosshair : true,
        };
      }
    }
  }
  // 2. Scripted mode state defaults (`state.mode.state`).
  const sc = scriptedStateOf(sim.state);
  if (sc) {
    return {
      mode: VALID_HUD_MODES.has(sc.hudMode) ? sc.hudMode : "default",
      hide: Array.isArray(sc.hudHide) ? sc.hudHide : [],
      crosshair: sc.crosshair !== false,
    };
  }
  // 3. Package manifest `ui.hud` settings.
  if (pkgConfig) {
    return {
      mode: pkgConfig.hud && VALID_HUD_MODES.has(pkgConfig.hud) ? pkgConfig.hud : "overlay",
      hide: pkgConfig.hideHud ?? [],
      crosshair: pkgConfig.crosshair !== false,
    };
  }
  return { mode: "default", hide: [], crosshair: true };
}

/** Build a compact static wall grid for Surface canvas radar (sent once on `init`). */
export function buildRadarMap(sim: SimView): SurfaceRadarMap {
  const map = sim.map;
  const maxDim = 128;
  const stepX = Math.max(1, Math.ceil(map.w / maxDim));
  const stepY = Math.max(1, Math.ceil(map.h / maxDim));
  const cols = Math.ceil(map.w / stepX);
  const rows = Math.ceil(map.h / stepY);
  let tiles = "";
  for (let r = 0; r < rows; r++) {
    const ty = Math.min(map.h - 1, r * stepY);
    for (let c = 0; c < cols; c++) {
      const tx = Math.min(map.w - 1, c * stepX);
      const solid = map.isSolid(tx, ty);
      const h = map.heightAt(tx, ty);
      const fl = map.floorAt(tx, ty);
      if (solid && h >= 1.5) tiles += "2";
      else if (solid || h > 0.2) tiles += "1";
      else if (fl === FLOOR.shallow || fl === FLOOR.deep) tiles += "3";
      else tiles += "0";
    }
  }
  const planCanvas = drawPlan(map, PLAN_PX.detail, (group) => teamCss(sim.state, teamOfGroup(sim.state, group)));
  let planUrl: string | undefined;
  if (planCanvas) {
    try {
      planUrl = planCanvas.toDataURL("image/png");
    } catch {
      planUrl = undefined;
    }
  }
  return { w: map.w, h: map.h, cols, rows, tiles, ...(planUrl ? { planUrl } : {}), nearRange: map.data.def.radarRange ?? 22 };
}

/** Additional live client-only HUD inputs passed into `buildHudSnapshot`. */
export interface HudSnapshotInputs {
  readonly sim: SimView;
  readonly visibility: Pick<VisibilityQuery, "canSeeSoldier"> & Partial<Pick<VisibilityQuery, "canSee" | "enabled">>;
  readonly localId: number;
  readonly feed?: readonly FeedEntry[];
  readonly radarZoom?: number;
  readonly radarZoomLabel?: string;
  readonly radarZoomMode?: "near" | "far" | "map";
  readonly radarSight?: SurfaceRadarSight | null;
  readonly radarSharedSights?: readonly SurfaceRadarSight[];
  readonly radarSoundPings?: readonly { readonly x: number; readonly y: number; readonly kind: string; readonly progress: number; readonly fake: boolean }[];
  readonly radarGhosts?: readonly { readonly x: number; readonly y: number; readonly fade: number; readonly team: number }[];
  readonly darkGlare?: boolean;
  readonly hudScale?: number;
  readonly scoreboardOpen?: boolean;
  readonly keysFade?: boolean;
  readonly sandboxKey?: boolean;
  readonly briefKey?: boolean;
  readonly statusChips?: readonly string[];
  readonly keys?: KeyLabels;
  readonly pkgHud?: { readonly hud?: ScriptedHudMode; readonly hideHud?: readonly string[]; readonly crosshair?: boolean } | null;
}

/** Format a hint string replacing `[Key]` tokens with actual rebound key labels. */
function resolveHintKeys(hint: string, keys: KeyLabels): string {
  if (!hint) return "";
  return hint.replace(/\[([^\]]+)\]/g, (_m, key: string) => {
    const mapped = keys.get(key);
    return `[${mapped ?? key}]`;
  });
}

function buildBanner(
  sim: SimView,
  localId: number,
  teams: readonly SurfaceTeamSummary[],
): SurfaceBanner | null {
  const st = sim.state;
  const sc = scriptedStateOf(st);
  const m = sc ? null : matchOf(st);
  const isOver = sc ? (sc.phase === "over" || sc.phase === "end") : m ? matchOver(m) : false;
  if (!isOver) {
    if (sc && sc.banner) {
      return { eyebrow: sc.round > 0 ? `Round ${sc.round}` : sc.title || "Match", title: sc.banner, color: null, outcome: "draw", detail: "", next: null };
    }
    return null;
  }
  const winner = sc ? sc.winner : m!.winner;
  const ffa = sc ? sc.ffa : (st.teams.length === 1 && teamRelation(st, 0, 0) === REL.Enemy);
  const endedBy = sc ? sc.endedBy : m!.endedBy;
  const next = sc
    ? (sc.endedAt >= 0 ? Math.max(0, sc.intermission - (st.time - sc.endedAt)) : null)
    : nextMatchIn(st.time, m!);
  const local = localId >= 0 ? sim.soldier(localId) : undefined;

  let title = "Draw";
  let color: string | null = null;
  let outcome: "win" | "loss" | "draw" = "draw";
  if (winner >= 0) {
    if (ffa) {
      const who = rosterOf(st).find((r) => r.id === winner);
      title = winner === localId ? "You win" : `${who?.name ?? "Winner"} wins`;
      outcome = winner === localId ? "win" : "loss";
    } else {
      const t = teams.find((x) => x.index === winner);
      title = t ? `${t.name} win` : `Team ${winner + 1} wins`;
      color = t?.color ?? null;
      outcome = local ? (local.team === winner ? "win" : "loss") : "draw";
    }
  }
  const detail = sc?.banner || (endedBy === "score" ? "Score limit reached" : endedBy === "time" ? "Time expired" : endedBy === "rounds" ? "Match complete" : "");
  return { eyebrow: "Match over", title, color, outcome, detail, next };
}

/** Build a complete, strictly replica-safe, fog-of-war-safe tactical HUD snapshot for Scrim Surface. */
export function buildHudSnapshot(inp: HudSnapshotInputs): SurfaceHudSnapshot {
  const { sim, visibility, localId } = inp;
  const st = sim.state;
  const keys = inp.keys ?? NO_KEY_LABELS;
  const me = ownSoldier(sim, localId);
  const config = resolveHudConfig(sim, inp.pkgHud);

  const sc = scriptedStateOf(st);
  const m = sc ? null : matchOf(st);
  const ffa = sc ? sc.ffa : (st.teams.length === 1 && teamRelation(st, 0, 0) === REL.Enemy);
  const phase = sc ? sc.phase : (m?.phase ?? (typeof st.mode.state.phase === "string" ? st.mode.state.phase : "play"));
  const round = sc ? sc.round : (typeof st.mode.state.round === "number" ? st.mode.state.round : 0);
  const showPips = round > 0 && (phase === "freeze" || phase === "live" || phase === "roundOver");

  const roster = rosterOf(st);
  const maxScore = Math.max(0, ...st.teams.map((t) => t.score));
  const leadCount = st.teams.filter((t) => t.score === maxScore && maxScore > 0).length;
  const teams: SurfaceTeamSummary[] = st.teams.map((t, index) => {
    const members = roster.filter((r) => r.team === index);
    const aliveCount = members.filter((r) => r.alive).length;
    return {
      index,
      id: t.def,
      name: teamDef(st, index).name,
      color: teamCss(st, index) ?? "#d8ccb8",
      score: t.score,
      mine: me !== undefined && me.team === index,
      lead: leadCount === 1 && t.score === maxScore,
      alive: aliveCount,
      total: members.length,
      ...(showPips && members.length > 0 ? { pips: { lit: aliveCount, of: members.length } } : {}),
    };
  });
  const tLeftRaw = sc
    ? (sc.timeLimit > 0 ? Math.max(0, sc.timeLimit - Math.max(0, st.time - sc.startedAt)) : null)
    : m
      ? (m.timeLimit > 0 ? timeLeft(st.time, m) : null)
      : null;
  const tLeft = tLeftRaw !== null && Number.isFinite(tLeftRaw) ? tLeftRaw : null;

  const banner = buildBanner(sim, localId, teams);

  // Build soldier HUD data (only from local ownSoldier — never leaks enemy internals).
  let alive = false;
  let hp = 0;
  let hpMax = 100;
  let hpFill = 0;
  let armour = 0;
  let armourFill = 0;
  let crouch = 0;
  let mending = false;
  let glare = 0;
  let weapon = "";
  let weaponName = "—";
  let weaponGlyph = "";
  let weaponMode = "";
  let hasAmmo = false;
  let ammoState = "none";
  let magText = "—";
  let reserveText = "";
  let reload = -1;
  let heat = -1;
  let overheated = false;
  let spin = -1;
  const slots: SurfaceSlotItem[] = [];
  const tileRows: SurfaceTileRow[] = [];
  let statuses: SurfaceHudSnapshot["statuses"] = [];
  let worn: SurfaceHudSnapshot["worn"] = [];
  let hull: SurfaceHudSnapshot["hull"] = null;
  let hint = "";
  let channel: SurfaceHudSnapshot["channel"] = null;
  let respawn: SurfaceHudSnapshot["respawn"] = null;

  if (me) {
    const model = hudModel(me, sim.rules);
    alive = model.alive;
    hp = model.hp;
    hpMax = Math.max(1, Math.round(model.hpFill > 0.01 ? model.hp / model.hpFill : 100));
    hpFill = model.hpFill;
    armour = model.armour;
    armourFill = model.armourFill;
    crouch = model.crouch;
    mending = model.mending;
    glare = blindness(me);
    weapon = model.weapon ?? "";
    weaponName = model.weaponName;
    const weaponIcon = model.weapon ? lookOf(model.weapon)?.icon : null;
    weaponGlyph = weaponIcon ? glyphSvg(weaponIcon, "weapon-glyph-svg") : "";
    weaponMode = model.mode;
    hasAmmo = model.hasAmmo;
    ammoState = model.ammo;
    const stack = model.belts.flatMap((b) => b.chips).find((c) => c.selected);
    magText = model.hasAmmo ? String(model.mag) : stack ? countText(stack.count) : "—";
    reserveText = model.hasAmmo
      ? (model.regenerating ? (model.mag === 1 ? "charge" : "charges") : countText(model.reserve))
      : "";
    reload = model.reload;
    heat = model.heat;
    overheated = model.overheated;
    spin = model.spin;

    const rowOrder = [0, 0, 0, 1, 2, 2];
    const rowMap = new Map<number, SurfaceTileGroup[]>();
    for (const sk of model.strip) {
      const mine = model.bar.filter((t) => t.slot === sk.index);
      const tile = mine.find((t) => t.selected) ?? mine[0];
      const keyLabel = keys.get(sk.key) ?? sk.key;
      slots.push({
        key: keyLabel,
        index: sk.index,
        label: tile?.name ?? "",
        def: tile?.kind ?? "",
        count: tile?.count ?? 0,
        selected: model.slot === sk.index,
        owned: sk.owned,
      });
      if (mine.length === 0) continue;
      const rIdx = rowOrder[sk.index] ?? 3;
      const list = rowMap.get(rIdx) ?? [];
      list.push({
        slot: sk.index,
        key: keyLabel,
        active: model.slot === sk.index,
        owned: sk.owned,
        tiles: mine.map((t) => ({
          uid: t.uid,
          kind: t.kind,
          name: t.name,
          glyphSvg: t.glyph ? glyphSvg(t.glyph, "tile-glyph") : "",
          countText: t.count === null ? "" : countText(t.count),
          empty: t.count === 0,
          selected: t.selected,
        })),
      });
      rowMap.set(rIdx, list);
    }
    for (const [row, groups] of [...rowMap.entries()].sort(([a], [b]) => a - b)) {
      tileRows.push({ row, groups });
    }

    statuses = statusChips(me).map((c) => ({ id: c.id, label: c.label, color: c.color, left: c.left, stacks: c.stacks }));
    worn = wornChips(me).map((w) => ({
      key: keys.get(w.key) ?? w.key,
      label: w.label,
      iconSvg: w.icon ? glyphSvg(w.icon, "worn-icon") : "",
      on: w.on,
      battery: w.battery,
      flat: w.flat,
    }));
    const hModel = vehicleHullModel(sim, me);
    if (hModel) {
      hull = {
        name: hModel.name,
        seat: hModel.seat,
        hull: hModel.hull,
        state: hModel.state,
        lights: hModel.switches?.lights ?? null,
        engine: hModel.switches?.engine ?? false,
      };
    }

    const rawHint = actionHint(sim, me, "") || ammoHint(model);
    hint = alive ? resolveHintKeys(rawHint, keys) : "";

    const ch = channelOf(me, 0);
    if (ch) {
      channel = {
        label: ch.label,
        progress: Math.max(0, Math.min(1, ch.progress)),
      };
    }

    const delay = alive || banner ? null : respawnDelayOf(sim, me);
    if (delay !== null) {
      const rm = respawnModel(me, delay, modeHurries(st.mode.id, st.mode.state));
      const killer = killedBy(me, (id) => {
        if (id === localId) return { name: "yourself", team: -1, color: null };
        const row = roster.find((r) => r.id === id);
        return row ? { name: row.name, team: row.team, color: teamCss(st, row.team) } : null;
      });
      respawn = {
        seconds: rm.seconds,
        progress: rm.progress,
        canSkip: rm.canSkip,
        killerName: killer ? (killer.name === "yourself" ? "Your own" : killer.name) : "",
        killerSource: killer?.source ?? "",
        killerColor: killer?.color ?? null,
      };
    }
  }

  // Strictly fog-of-war-filtered radar contacts.
  const friends: { x: number; y: number; aim: number; alive: boolean; color: string }[] = [];
  const enemies: { x: number; y: number; aim: number; alive: boolean; color: string }[] = [];
  if (me && sim.rules.radar) {
    for (const s of st.soldiers) {
      if (s.id === me.id) continue;
      if (!hostile(st, me, s)) {
        friends.push({ x: s.x, y: s.y, aim: s.aim, alive: s.alive, color: teamCss(st, s.team) ?? "#7ac78c" });
      } else if (s.alive && visibility.canSeeSoldier(s.x, s.y, undefined, s.id)) {
        enemies.push({ x: s.x, y: s.y, aim: s.aim, alive: true, color: teamCss(st, s.team) ?? "#e85c4a" });
      }
    }
  }
  const ghosts = (inp.radarGhosts ?? []).map((g) => ({
    x: g.x,
    y: g.y,
    fade: g.fade,
    color: teamCss(st, g.team) ?? "#e85c4a",
  }));
  const pings = st.pings
    .filter((p) => me !== undefined && teamRelation(st, p.team, me.team) === REL.Ally)
    .map((p) => ({
      x: p.x,
      y: p.y,
      fade: Math.max(0, Math.min(1, (p.until - st.time) / Math.max(0.1, p.until - p.at))),
      color: teamCss(st, p.team) ?? "#f0c15a",
    }));

  const feed: SurfaceFeedItem[] = (inp.feed ?? []).slice(-6).map((f) => ({
    killer: f.killer,
    victim: f.victim,
    source: f.source,
    killerColor: f.killerTeam >= 0 ? teamCss(st, f.killerTeam) : null,
    victimColor: f.victimTeam >= 0 ? teamCss(st, f.victimTeam) : null,
    assister: f.assister ?? "",
    flashAssist: f.flashAssist === true,
    headshot: false,
    local: f.local,
    note: f.note ?? "",
    said: f.said ?? null,
  }));

  // Fog-of-war-safe scriptable 3D objective entities (flags, beacons, capture pads, relics).
  const objectives: SurfaceObjectiveItem[] = [];
  for (const e of st.entities) {
    if (e.kind !== CUSTOM_ENTITY_KIND) continue;
    const ce = e as Known<CustomEntity>;
    if (!ce.everywhere && !(visibility as Partial<VisibilityQuery>).canSee?.(ce.x, ce.y, ce.z + 0.35)) continue;
    objectives.push({
      id: ce.id,
      x: ce.x,
      y: ce.y,
      z: ce.z,
      label: ce.label,
      color: safeCssColor(ce.color) ?? "#f3b63a",
      shape: ce.shape,
      state: ce.state,
      team: ce.team,
      carrier: ce.carrier,
    });
  }

  const matchTitle = sc?.title || (st.mode.id === "tdm" ? "Team Deathmatch" : st.mode.id === "dm" ? "Deathmatch" : st.mode.id === "elimination" ? "Elimination" : st.mode.id === "sandbox" ? "Sandbox" : st.mode.id.toUpperCase());
  const matchGoal = sc?.goal || (m && m.scoreLimit > 0 ? `First to ${m.scoreLimit}` : "");

  return {
    alive,
    spectating: me === undefined && localId < 0,
    hp,
    hpMax,
    hpFill,
    armour,
    armourFill,
    crouch,
    mending,
    glare,
    weapon,
    weaponName,
    weaponGlyph,
    weaponMode,
    hasAmmo,
    ammoState,
    magText,
    reserveText,
    reload,
    heat,
    overheated,
    spin,
    slots,
    tileRows,
    statuses,
    worn,
    hull,
    hint,
    channel,
    respawn,
    matchTitle,
    matchGoal,
    phase,
    round,
    timeLeft: tLeft,
    urgent: tLeft !== null && (phase === "freeze" || (tLeft <= 15 && tLeft > 0)),
    ffa,
    teams,
    banner,
    objectives,
    statusChips: inp.statusChips ?? [],
    feed,
    radar: {
      enabled: sim.rules.radar && me !== undefined,
      zoom: inp.radarZoom ?? (sim.map.data.def.radarRange ?? 22),
      zoomLabel: inp.radarZoomLabel ?? `${Math.round(sim.map.data.def.radarRange ?? 22)} m`,
      zoomMode: inp.radarZoomMode ?? "near",
      fog: visibility.enabled !== false,
      darkGlare: inp.darkGlare === true,
      playerX: me?.x ?? 0,
      playerY: me?.y ?? 0,
      playerAim: me?.aim ?? 0,
      glare,
      friends,
      enemies,
      ghosts,
      pings,
      soundPings: inp.radarSoundPings ?? [],
      sight: inp.radarSight ?? null,
      sharedSights: inp.radarSharedSights ?? [],
    },
    scoreboardOpen: inp.scoreboardOpen === true,
    keysFade: inp.keysFade === true,
    sandboxKey: inp.sandboxKey === true,
    briefKey: inp.briefKey === true,
    ...(inp.hudScale !== undefined ? { hudScale: inp.hudScale } : {}),
    config,
  };
}
export { matchElapsed };
