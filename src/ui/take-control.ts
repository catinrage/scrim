/**
 * Take control (the sandbox panel's Bots group: F1 › Bots › Take control): the
 * panel closes and a picker lies over the running world — click any living
 * soldier on screen, enemy or ally (the one under the pointer is ringed and
 * named; only one the player can see: a hidden enemy stays hidden), or pick
 * one from the list of every soldier by team (name, team colour; a fallen one
 * too: its body is taken as it lies, and respawns). The Game hands that body
 * to the player and the one left to the AI (ClientContext.takeControl →
 * Sim.takeControl), and everything local follows. "Back to <your name>" —
 * here, in the panel and on the list — returns to the player's own soldier.
 * Esc cancels; F1 goes back to the panel (ui/layers.ts `pick`).
 *
 * `controlList` and `soldierAt` are the pure halves
 * (tests/sandbox-control.test.ts); `ControlPicker` and `controlButtons` the DOM.
 */
import type { ClientContext, FrameInfo } from "../client/system";
import { teamCss } from "../client/looks/team-looks";
import { rosterOf, rosterRow } from "../sim/interest/roster";
import { eyeHeight } from "../sim/stance";
import { friendly, teamDef } from "../sim/teams/teams";
import { AIM_HEIGHT, type TeamId } from "../sim/types";
import { el } from "./dom";
import type { Control } from "./form";
import type { KnownSoldier, KnownState } from "../sim/known";
import { ownSoldier, type SimView } from "../sim/view";

/** How near the pointer's point (at chest height) must come to a soldier's centre to pick it (m). */
export const PICK_REACH = 0.9;

/** A soldier on the picker's list. */
export interface ControlEntry {
  readonly id: number;
  readonly name: string;
  readonly team: TeamId;
  readonly alive: boolean;
  /** The one the player controls now. */
  readonly local: boolean;
  /** The player's own soldier. */
  readonly home: boolean;
}

/** A team's soldiers on the list: its name and its entries in roster order. */
export interface ControlTeam {
  readonly team: TeamId;
  readonly name: string;
  readonly soldiers: readonly ControlEntry[];
}

/**
 * Every soldier by team (teams in play order, soldiers in roster order): what the picker lists. The match's roster
 * (sim/interest/roster.ts): everyone in it, whether or not the state holds their body.
 */
export function controlList(state: Readonly<KnownState>, localId: number, homeId: number): ControlTeam[] {
  // (Nobody takes control of what a soldier summoned — sim/summons/summon.ts —: it has no row.)
  const roster = rosterOf(state);
  return state.teams
    .map((_, team) => ({
      team,
      name: teamDef(state, team).name,
      soldiers: roster.filter((s) => s.team === team).map((s) => ({ id: s.id, name: s.name, team: s.team, alive: s.alive, local: s.id === localId, home: s.id === homeId })),
    }))
    .filter((t) => t.soldiers.length > 0);
}

/** The living soldier nearest (x, y) within `reach` m of its centre that `shown` accepts (the one under the pointer), or null. */
export function soldierAt(soldiers: readonly KnownSoldier[], x: number, y: number, shown: (s: KnownSoldier) => boolean = () => true, reach = PICK_REACH): KnownSoldier | null {
  let best: KnownSoldier | null = null;
  let bestD = reach * reach;
  for (const s of soldiers) {
    if (!s.alive) continue;
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d <= bestD && shown(s)) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

/** "Back to Player": the player's own soldier's name. */
export const backLabel = (name: string): string => `Back to ${name}`;

/**
 * The player's own soldier's name while it plays another's body (null: it plays its own, or has none): the way back
 * is named off the roster — its own body, left to its team's AI, may stand where the body it plays cannot know of it,
 * and then its client holds none.
 */
export function homeName(view: Pick<SimView, "state" | "soldier">, home: number, localId: number): string | null {
  if (home < 0 || home === localId) return null;
  return (rosterRow(view.state, home) ?? view.soldier(home))?.name ?? null;
}

export interface PickerHandlers {
  /** Take control of soldier `id` (then the picker closes). */
  take(id: number): void;
}

/** The picker over the world: a card with the list, and the ring round the soldier under the pointer. */
export class ControlPicker {
  readonly root: HTMLElement;
  private readonly lists: HTMLElement;
  private readonly back: HTMLButtonElement;
  private readonly ring: HTMLElement;
  private readonly label: HTMLElement;
  /** The pointer over the world (CSS px), or null off it. */
  private pointer: { x: number; y: number } | null = null;
  /** The soldier under the pointer this frame (-1: none). */
  private hovered = -1;

  constructor(
    mount: HTMLElement,
    private readonly ctx: ClientContext,
    private readonly h: PickerHandlers,
  ) {
    this.root = el("div", "kit pick");
    this.root.dataset.ui = "pick";
    this.root.hidden = true;
    this.ring = el("div", "pick-ring");
    this.label = el("span", "pick-name");
    this.ring.append(this.label);
    const card = el("section", "pick-card");
    card.setAttribute("aria-label", "Take control");
    const head = el("header", "pick-head");
    head.append(el("p", "eyebrow", "Take control"), el("p", "pick-note", "Click a soldier, enemy or ally — or pick one below. Esc cancels."));
    this.lists = el("div", "pick-lists");
    this.back = el("button", "text-button pick-back");
    this.back.type = "button";
    this.back.dataset.control = "back-home";
    card.append(head, this.lists, this.back);
    this.root.append(this.ring, card);
    mount.append(this.root);
    this.root.addEventListener("pointermove", (e) => (this.pointer = e.target === this.root ? { x: e.clientX, y: e.clientY } : null));
    this.root.addEventListener("pointerleave", () => (this.pointer = null));
    // A click on the world takes the soldier under it (on release: the press never reaches the game as Fire).
    this.root.addEventListener("click", (e) => {
      if (e.target === this.root && this.hovered >= 0) this.h.take(this.hovered);
    });
    this.lists.addEventListener("click", (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-soldier]")?.dataset.soldier;
      if (id !== undefined) this.h.take(Number(id));
    });
    this.back.addEventListener("click", () => this.h.take(this.ctx.homeId ?? this.ctx.localId));
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(on: boolean): void {
    this.root.hidden = !on;
    this.pointer = null;
    this.hovered = -1;
    this.ring.hidden = true;
    if (on) this.sync();
  }

  /** Rebuild the list (who is in play, who is down, whom the player controls). */
  sync(): void {
    const ctx = this.ctx;
    const st = ctx.sim.state;
    const home = ctx.homeId ?? ctx.localId;
    this.lists.replaceChildren(
      ...controlList(st, ctx.localId, home).map((t) => {
        const box = el("div", "pick-team");
        const color = teamCss(st, t.team);
        if (color) box.style.setProperty("--team", color);
        box.append(el("p", "pick-team-name", t.name));
        const grid = el("div", "pick-grid");
        for (const s of t.soldiers) {
          const b = el("button", "pick-soldier", s.name);
          b.type = "button";
          b.dataset.soldier = String(s.id);
          b.dataset.control = `soldier-${s.id}`;
          b.disabled = s.local;
          const tag = s.local ? "you" : s.home ? "your own" : s.alive ? "" : "down";
          if (tag) b.append(el("span", "pick-tag", tag));
          grid.append(b);
        }
        box.append(grid);
        return box;
      }),
    );
    const own = homeName(ctx.sim, home, ctx.localId);
    this.back.hidden = own === null;
    this.back.textContent = own === null ? "" : backLabel(own);
  }

  /** Each frame while open: the soldier under the pointer (the world moves under it), ringed and named. */
  frame(ctx: ClientContext, frame: FrameInfo, w: number, h: number): void {
    this.hovered = -1;
    const p = this.pointer;
    const aspect = ctx.aspect();
    const target = p ? this.under(ctx, p.x / Math.max(1, w), p.y / Math.max(1, h), aspect) : null;
    this.ring.hidden = !target;
    this.root.classList.toggle("is-over", !!target);
    if (!target) return;
    this.hovered = target.id;
    const pose = frame.interp.pose(target.id, target.x, target.y, 0, target.aim, frame.alpha, POSE);
    const at = ctx.camera.worldToScreen(pose.x, pose.y, aspect, AIM_HEIGHT);
    this.ring.style.transform = `translate(${(at.x * w).toFixed(1)}px, ${(at.y * h).toFixed(1)}px)`;
    const color = teamCss(ctx.sim.state, target.team);
    if (color) this.ring.style.setProperty("--team", color);
    this.label.textContent = `Play as ${target.name}`;
  }

  /** The living soldier under the screen point (u, v), if the player sees it (a friend, or drawn by the fog of war): not itself. */
  private under(ctx: ClientContext, u: number, v: number, aspect: number): KnownSoldier | null {
    const world = ctx.camera.screenToWorld(u, v, aspect, AIM_HEIGHT);
    const st = ctx.sim.state;
    const me = ownSoldier(ctx.sim, ctx.localId);
    const shown = (s: KnownSoldier): boolean => s.id !== ctx.localId && ((me !== undefined && friendly(st, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id));
    return soldierAt(st.soldiers, world.x, world.y, shown);
  }
}

const POSE = { x: 0, y: 0, z: 0, angle: 0 };

/** The panel's row: "Take control" (opens the picker) and "Back to <your name>" (only while controlling another). */
export function controlButtons(open: () => void, back: () => void, homeName: () => string | null): Control {
  const node = el("div", "field field--control");
  const take = el("button", "text-button", "Take control");
  take.type = "button";
  take.dataset.control = "take-control";
  const home = el("button", "text-button", "");
  home.type = "button";
  home.dataset.control = "back-home";
  take.addEventListener("click", open);
  home.addEventListener("click", back);
  node.append(take, home);
  const sync = () => {
    const name = homeName();
    home.hidden = name === null;
    home.textContent = name === null ? "" : backLabel(name);
  };
  sync();
  return { node, key: "take-control", sync };
}
