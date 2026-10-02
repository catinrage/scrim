/**
 * What the HUD prints (not a test file itself): the real HUD (ui/game-ui.ts), built in the fake DOM (tests/fake-dom.ts),
 * read back as text — what a player would read off the screen, part by part — so two runs of one match can be held
 * against each other (tests/interest-whole.test.ts: a client sent the whole, and one sent what its player may know).
 */
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game } from "../src/client/game";
import type { Sim } from "../src/sim/sim";
import type { SimView } from "../src/sim/view";
import { FakeElement } from "./fake-dom";

/** One frame of the HUD, as print. */
export interface HudPrint {
  /** The player's own: vitals, arms, the hint and status lines, the respawn prompt, the channel dial, the gun's mode, the mortar's and the drone's views. */
  readonly own: string;
  /** The match's: the mode's bar, board and banner, the scoreboard (while it is held open), a heist's alert, job and carry. */
  readonly match: string;
  /**
   * What depends on the eye: whose name tag shows and how full its bar is, the hit numbers, the mark over each guard
   * the eye sees — its glyph, whether its fan is open, how far it has filled, whether it burns —, the job's marker,
   * the radar's contacts and its last-seen marks. Where each stands on the screen is in `places`.
   */
  readonly eye: string;
  /**
   * Where the things of `eye` stand (CSS px), and which way each fan opens (rad), by what they are: a camera is
   * kicked by its own dice (client/systems/effects-guns.ts), so two runs of one match place them a hair apart.
   */
  readonly places: ReadonlyMap<string, readonly number[]>;
  /** The kill feed's rows, as they stand. */
  readonly feed: readonly string[];
  /** How many guards are marked, and how many of them with a fan open (noticing the player). */
  readonly marks: number;
  readonly fans: number;
}

/** What an element shows as text: its own and its children's, in order — nothing of what is hidden. */
export function shown(el: FakeElement | null): string {
  if (!el || el.hidden) return "";
  const out: string[] = [];
  const walk = (node: FakeElement): void => {
    for (const child of node.childNodes) {
      if (child instanceof FakeElement) {
        if (!child.hidden) walk(child);
      } else {
        const text = child.textContent.replace(/\s+/g, " ").trim();
        if (text !== "") out.push(text);
      }
    }
  };
  walk(el);
  return out.join("|");
}

const OWN = [".hud-vitals", ".hud-arms", ".hud-hint", ".hud-status", ".respawn", ".channel", ".mode-callout", ".targeting", ".drone-feed", ".air-lock"] as const;
const MATCH = [".mode-bar", ".mode-banner", ".scoreboard", ".stealth"] as const;

const style = (el: FakeElement | null, name: string): string => String((el?.style as Record<string, unknown> | undefined)?.[name] ?? "");
/** The numbers of a transform ("translate3d(12.5px, 40px, 0)", "rotate(1.2rad) scale(3)"), in order. */
const numbers = (transform: string): number[] => [...transform.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

interface RadarPrint {
  readonly enemies: readonly { x: number; y: number; team: number }[];
  readonly ghosts: readonly { x: number; y: number; fade: number; team: number }[];
  readonly friends: number;
  readonly friendTeams: readonly number[];
}
const at = (p: { x: number; y: number; team: number }): string => `${p.x.toFixed(2)},${p.y.toFixed(2)}/${p.team}`;

/**
 * Reads the HUD under `ui` (the page's match layer) as print, frame after frame. (Its parts are found once: they are
 * the HUD's for as long as its match lasts.)
 */
export function hudReader(ui: FakeElement): () => HudPrint {
  const find = (selector: string): FakeElement | null => ui.querySelector<FakeElement>(selector);
  const own = OWN.map((selector) => ({ selector, el: find(selector) }));
  const match = MATCH.map((selector) => ({ selector, el: find(selector) }));
  const floaters = find(".floaters");
  const watch = find(".watch");
  const job = find(".watch .om");
  const feed = find(".killfeed");
  const part = (p: { selector: string; el: FakeElement | null }): string => `${p.selector}: ${shown(p.el)}`;
  return () => {
    const eye: string[] = [];
    const places = new Map<string, number[]>();
    for (const node of floaters?.children ?? []) {
      if (!node.classList.contains("nametag")) {
        eye.push(`number ${shown(node)}${style(node, "opacity") === "0" ? " (hidden)" : ""}`);
        continue;
      }
      const bar = node.children.map((c) => (c.style as { getPropertyValue(name: string): string }).getPropertyValue("--fill")).find((v) => v !== "") ?? "";
      eye.push(`tag ${shown(node)} hp ${bar}`);
      places.set(`tag ${shown(node)}`, numbers(style(node, "transform")));
    }
    // A guard's mark as drawn: its glyph, whether it is held at the edge, and its fan — how far it has filled, whether it burns.
    const marks = (watch?.children ?? []).filter((c) => c.classList.contains("wm"));
    marks.forEach((wm, i) => {
      const flags = ["is-off", "is-noticing", "is-hot"].filter((c) => wm.classList.contains(c)).join(" ");
      const noticing = wm.classList.contains("is-noticing");
      eye.push(`mark ${i} "${wm.dataset.mark ?? ""}" [${flags}]${noticing ? ` fan filled ${style(wm.querySelector(".wm-fan-fill"), "transform")}` : ""}`);
      places.set(`mark ${i}`, numbers(style(wm, "transform")));
      if (noticing) places.set(`fan ${i}`, numbers(style(wm.querySelector(".wm-fan"), "transform")));
    });
    eye.push(job && !job.hidden ? `job ${shown(job)}` : "job -");
    if (job && !job.hidden) places.set("job", numbers(style(job, "transform")));
    // The radar: who is on it, and each last-seen mark (how far it has faded is a frame's matter: the frame it was last seen in).
    const radar = (DEBUG_EXT.ui?.radarContacts as (() => RadarPrint | null) | undefined)?.() ?? null;
    eye.push(radar ? `radar enemies ${radar.enemies.map(at).join(" ")} ghosts ${radar.ghosts.map(at).join(" ")} friends ${radar.friendTeams.join()}` : "radar -");
    return {
      own: own.map(part).join("\n"),
      match: match.map(part).join("\n"),
      eye: eye.join("\n"),
      places,
      feed: (feed?.children ?? []).map((row) => shown(row)),
      marks: marks.length,
      fans: marks.filter((m) => m.classList.contains("is-noticing")).length,
    };
  };
}

/** How far apart two prints of one frame place what they both show (CSS px; a fan's turn: in rad, as px), at most; 0: nowhere. */
export function placedApart(a: HudPrint, b: HudPrint): number {
  let most = 0;
  for (const [key, p] of a.places) {
    const q = b.places.get(key);
    if (!q || q.length !== p.length) continue;
    for (let i = 0; i < p.length; i++) most = Math.max(most, Math.abs(p[i]! - q[i]!) * (key.startsWith("fan") ? 100 : 1));
  }
  return most;
}

interface UiExt {
  key(k: "pause" | "panel" | "back"): void;
  layer(): string;
}

/**
 * The sandbox panel's roster and the take-control picker, opened as the player would — F1, a bot more for the last
 * team listed, then "Take control" — and read: how many bots each team has, who is in the match by team, and who is
 * down. Closed again.
 */
export function menusPrint(ui: FakeElement, game: Game, add = true): string {
  const ext = DEBUG_EXT.ui as unknown as UiExt;
  ext.key("panel");
  game.advance(1 / 60, true);
  const out = [`layer ${ext.layer()}`];
  const panel = ui.querySelector<FakeElement>(".sandbox");
  const teams = (): string => (panel?.querySelectorAll<FakeElement>(".field--stepper") ?? []).map((row) => shown(row)).join(" ; ");
  // The way back to the player's own soldier, while another's body is played: in the panel, and under the picker's list.
  const back = (within: string): string => shown(ui.querySelector<FakeElement>(`${within} [data-control="back-home"]`)) || "-";
  out.push(`bots ${teams()}`, `panel's way back: ${back(".sandbox")}`);
  if (add) {
    // (Its "+": counted off the roster, wherever the new one stands.)
    panel?.querySelectorAll<FakeElement>('.field--stepper [data-dir="1"]').at(-1)?.click();
    game.advance(1 / 60, true);
    game.advance(1 / 60, true);
    out.push(`bots ${teams()}`);
  }
  panel?.querySelector<FakeElement>('[data-control="take-control"]')?.click();
  game.advance(1 / 60, true);
  out.push(`layer ${ext.layer()}`, `picker's way back: ${back(".pick")}`);
  for (const b of ui.querySelectorAll<FakeElement>(".pick [data-soldier]")) out.push(`pick ${b.dataset.soldier} ${shown(b)}${b.disabled ? " (the one played)" : ""}`);
  ext.key("back");
  game.advance(1 / 60, true);
  out.push(`layer ${ext.layer()}`);
  return out.join("\n");
}

interface SoldierExt {
  stats(): { drawn: number; hidden: number; corpses: number; flashlights: number };
  fallen(id: number): boolean;
  fading(): { id: number; seen: number }[];
}

/**
 * What is amiss in a frame of a replica with holes (docs/plan M7: "nothing on the client may throw or draw a ghost"),
 * if anything: the replica is what was sent and nothing else; what still shows of a body gone from it is on its way
 * out, or lies dead; nobody stands who is dead (a fall may wait a moment for its tracer), nobody lies who is alive.
 * `deadSince`: since which frame each soldier has been dead (kept from frame to frame).
 */
export function ghosts(replica: SimView, truth: Sim, f: number, deadSince: Map<number, number>): string[] {
  const ext = DEBUG_EXT.soldier as unknown as SoldierExt;
  const st = replica.state;
  const out: string[] = [];
  if (st.tick !== truth.state.tick) out.push(`frame ${f}: the replica is at tick ${st.tick}, the match at ${truth.state.tick}`);
  const rows = truth.state.soldiers.filter((s) => !s.summon).length;
  if (st.roster?.length !== rows) out.push(`frame ${f}: ${st.roster?.length} rows in the roster for ${rows} players`);
  const held = new Set(st.soldiers.map((s) => s.id));
  for (const fd of ext.fading()) {
    if (held.has(fd.id)) out.push(`frame ${f}: soldier ${fd.id} fades as one gone, and is in the state`);
    else if (!ext.fallen(fd.id) && !(fd.seen < 1)) out.push(`frame ${f}: soldier ${fd.id} is out of the state and shows whole`);
  }
  for (const s of st.soldiers) {
    if (s.alive) {
      deadSince.delete(s.id);
      if (ext.fallen(s.id)) out.push(`frame ${f}: soldier ${s.id} lies, and is alive`);
      continue;
    }
    const since = deadSince.get(s.id) ?? f;
    deadSince.set(s.id, since);
    if (f - since > 30 && !ext.fallen(s.id)) out.push(`frame ${f}: soldier ${s.id} stands, dead for ${f - since} frames`);
  }
  const stats = ext.stats();
  if (stats.drawn + stats.hidden > st.soldiers.length + ext.fading().length) out.push(`frame ${f}: ${stats.drawn + stats.hidden} bodies drawn or hidden, of ${st.soldiers.length} in the state and ${ext.fading().length} fading`);
  return out;
}

/** `Math.random` as the same throws every time it is made (mulberry32): the audio's dice, alike for each run. */
export function sameThrows(): () => number {
  let state = 0x5eed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
